/* ================================================================
 * 河里的水流：载入时解一张俯视的流速图。水面波纹、鱼、鱼食、水草都读它，所以大家往同一个方向走，也一起绕开石头
 *   按浅水的连续性解势流：窄处、浅处快，宽处、深处慢，遇到石头自己分开；石头背后再压出一段缓水
 * 纯计算，不碰画面，单测直接跑
 * ================================================================ */
import { Vector3 } from 'three';

const clamp = (v, a=0, b=1) => v<a ? a : v>b ? b : v, step = (a, b, v) => { const t = clamp((v-a)/(b-a)); return t*t*(3-2*t); };
/** @typedef {{ x:number, z:number, r:number }} Stone 露出水面的一段石木：水线处的圆心和半径 */
/** @typedef {{ nx:number, nz:number, data:Float32Array, at:(x:number, z:number, out:Vector3)=>Vector3, stir:(x:number, z:number)=>number, stones:(Stone & { fx:number, fz:number, u:number })[] }} Current data 每格 4 个数：流速 x、z，搅动程度，相对平均流速的倍数 */

/** 石木在水线处切出来的轮廓，长条的切成几段圆 @param {{ geometry:any, matrix:import('three').Matrix4 }[]} solids @param {number} y 水面高 @returns {Stone[]} */
export function waterline(solids, y){
  const out = /** @type {Stone[]} */ ([]), v = [new Vector3(), new Vector3(), new Vector3()];
  for(const { geometry, matrix } of solids){
    const P = geometry.attributes.position, id = geometry.index, n = id ? id.count : P.count, pts = /** @type {number[][]} */ ([]);
    for(let t=0;t<n;t+=3){
      for(let k=0;k<3;k++) v[k].fromBufferAttribute(P, id ? id.getX(t+k) : t+k).applyMatrix4(matrix);
      for(let k=0;k<3;k++){ const a = v[k], b = v[(k+1)%3]; if((a.y<y)===(b.y<y)) continue; const w = (y-a.y)/(b.y-a.y); pts.push([a.x+(b.x-a.x)*w, a.z+(b.z-a.z)*w]); }
    }
    if(pts.length<6) continue;
    // 主轴方向，长宽差得多就沿长轴切段
    let cx = 0, cz = 0; for(const [x,z] of pts){ cx += x; cz += z; } cx /= pts.length; cz /= pts.length;
    let xx = 0, zz = 0, xz = 0; for(const [x,z] of pts){ xx += (x-cx)**2; zz += (z-cz)**2; xz += (x-cx)*(z-cz); } const a = 0.5*Math.atan2(2*xz, xx-zz), c = Math.cos(a), s = Math.sin(a);
    let u0 = 9e9, u1 = -9e9, w0 = 9e9, w1 = -9e9; const uv = pts.map(([x,z])=>{ const u = (x-cx)*c+(z-cz)*s, w = -(x-cx)*s+(z-cz)*c; u0 = Math.min(u0,u); u1 = Math.max(u1,u); w0 = Math.min(w0,w); w1 = Math.max(w1,w); return [u,w]; });
    const len = u1-u0, wide = Math.max(w1-w0, 0.02), parts = Math.min(6, Math.max(1, Math.round(len/wide/1.15)));
    for(let k=0;k<parts;k++){
      const lo = u0+len*k/parts, hi = u0+len*(k+1)/parts, own = uv.filter(([u])=>u>=lo-1e-6 && u<=hi+1e-6); if(own.length<3) continue;
      const u = (lo+hi)/2, ws = own.map(q=>q[1]), w = (Math.min(...ws)+Math.max(...ws))/2, r = Math.max((hi-lo)/2, (Math.max(...ws)-Math.min(...ws))/2)*(parts>1 ? 0.9 : 0.5)+(parts>1 ? 0 : 0.25*(len/2+wide/2)); if(r>0.05) out.push({ x:cx+u*c-w*s, z:cz+u*s+w*c, r });
    }
  }
  return out.sort((p,q)=>q.r-p.r);
}

/** @param {{ depth:(x:number,z:number)=>number, stones?:Stone[], speed:number, HX:number, HZ:number, cell?:number }} o depth 水深，岸上为负；speed 深水处的平均流速。水从 -x 端进、+x 端出 @returns {Current} */
export function solveCurrent({ depth, stones=[], speed, HX, HZ, cell=0.1 }){
  const nx = Math.round(HX*2/cell), nz = Math.round(HZ*2/cell), N = nx*nz, X = (/** @type {number} */ i) => -HX+(i+0.5)*HX*2/nx, Z = (/** @type {number} */ j) => -HZ+(j+0.5)*HZ*2/nz;
  const D = new Float32Array(N), phi = new Float64Array(N), hard = (/** @type {number} */ x, /** @type {number} */ z, k=1) => stones.find(o=>(o.x-x)**2+(o.z-z)**2<(o.r*k)**2);
  let x0 = HX, x1 = -HX; for(let j=0;j<nz;j++) for(let i=0;i<nx;i++){ const x = X(i), z = Z(j), d = depth(x,z); phi[j*nx+i] = x; if(d>0.03 && !hard(x,z)){ D[j*nx+i] = d; x0 = Math.min(x0,x); x1 = Math.max(x1,x); } }
  // 两端各留一段定值，中间逐点松弛。面上的通量按两侧水深的调和平均
  const g = (/** @type {number} */ a, /** @type {number} */ b) => D[a]>0 && D[b]>0 ? 2*D[a]*D[b]/(D[a]+D[b]) : 0, inner = /** @type {number[]} */ ([]); for(let j=1;j<nz-1;j++) for(let i=1;i<nx-1;i++) if(D[j*nx+i]>0 && X(i)>x0+0.6 && X(i)<x1-0.6) inner.push(j*nx+i);
  const G = new Float32Array(inner.length*4), S = new Float32Array(inner.length); inner.forEach((o,k)=>{ const q = [g(o,o-1),g(o,o+1),g(o,o-nx),g(o,o+nx)]; G.set(q, k*4); S[k] = q[0]+q[1]+q[2]+q[3]; });
  for(let it=0;it<900;it++){ let big = 0; for(let k=0;k<inner.length;k++){ if(!S[k]) continue; const o = inner[k], q = k*4, d = (G[q]*phi[o-1]+G[q+1]*phi[o+1]+G[q+2]*phi[o-nx]+G[q+3]*phi[o+nx])/S[k]-phi[o]; phi[o] += d*1.96; big = Math.max(big, Math.abs(d)); } if(big<2e-5) break; }
  const raw = new Float32Array(N*2); let sum = 0, m = 0;
  for(let j=1;j<nz-1;j++) for(let i=1;i<nx-1;i++){
    const o = j*nx+i; if(!D[o]) continue; const f = (/** @type {number} */ a, /** @type {number} */ b) => D[a]>0 && D[b]>0 ? (phi[b]-phi[a])/cell : 0, ux = (f(o-1,o)+f(o,o+1))/2, uz = (f(o-nx,o)+f(o,o+nx))/2; raw[o*2] = ux; raw[o*2+1] = uz;
    if(D[o]>0.9 && Math.abs(X(i))<HX*0.7){ sum += Math.hypot(ux,uz); m++; }
  }
  const k = m ? speed*m/Math.max(sum,1e-9) : speed, data = new Float32Array(N*4), cellOf = (/** @type {number} */ x, /** @type {number} */ z) => { const a = Math.round((x+HX)/(HX*2)*nx-0.5), b = Math.round((z+HZ)/(HZ*2)*nz-0.5); return a<0||b<0||a>=nx||b>=nz ? -1 : b*nx+a; };
  /** 每块石头周围水往哪边走 */
  const past = stones.map(h=>{ let x = 0, z = 0; for(let a=0;a<8;a++){ const o = cellOf(h.x+Math.cos(a*Math.PI/4)*(h.r+0.5), h.z+Math.sin(a*Math.PI/4)*(h.r+0.5)); if(o>=0){ x += raw[o*2]; z += raw[o*2+1]; } } const l = Math.hypot(x,z) || 1; return { ...h, dx:x/l, dz:z/l }; });
  /** 石头背后：顺着水流往回找，3 个多单位以内贴着石头绕过来的就是缓水。离得越近越缓，缓水往下游慢慢变宽 */
  const lee = (/** @type {number} */ x0, /** @type {number} */ z0) => {
    const near = past.filter(h=>{ const a = (x0-h.x)*h.dx+(z0-h.z)*h.dz; return a>0 && a<h.r+4 && Math.abs((x0-h.x)*h.dz-(z0-h.z)*h.dx)<h.r*1.6+0.4; }); let x = x0, z = z0, dx = 1, dz = 0, w = 0; if(!near.length) return 0;
    for(let t=0;t<3.8;t+=0.1){
      for(const h of near){ const e = Math.hypot(h.x-x,h.z-z)/(h.r*(1.42+0.08*t)); if(e<1) w = Math.max(w, Math.exp(-t/(2.6*h.r+0.25))*(1-step(0.76,1,e))*step(0,0.7*h.r,(x0-h.x)*h.dx+(z0-h.z)*h.dz)); }
      const o = cellOf(x,z); if(o<0) break; const l = Math.hypot(raw[o*2],raw[o*2+1]); if(l>1e-6){ dx = raw[o*2]/l; dz = raw[o*2+1]/l; } x -= dx*0.1; z -= dz*0.1;
    } return w;
  };
  for(let j=0;j<nz;j++) for(let i=0;i<nx;i++){
    const o = j*nx+i, d = D[o]; if(!d) continue; const ux = raw[o*2]*k, uz = raw[o*2+1]*k, s = Math.hypot(ux,uz), rel = Math.min(s/speed, 2.1), w = lee(X(i),Z(j)), fast = rel>1 ? 1+(rel-1)*0.45 : rel, slow = (s>1e-9 ? fast*speed/s : 0)*step(0,0.45,d)*(1-0.8*w);      // 贴着岸慢下来；窄处的快劲只留一半，不然鱼顶不过去
    data[o*4] = ux*slow; data[o*4+1] = uz*slow; data[o*4+2] = clamp(w*0.9+0.55*step(1.15,2.0,rel)+0.30*step(0.55,0.15,d)); data[o*4+3] = rel;
  }
  const pick = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ c) => { const u = clamp((x+HX)/(HX*2)*nx-0.5, 0, nx-1.001), w = clamp((z+HZ)/(HZ*2)*nz-0.5, 0, nz-1.001), i = u|0, j = w|0, a = u-i, b = w-j, o = (j*nx+i)*4+c; return (data[o]*(1-a)+data[o+4]*a)*(1-b)+(data[o+nx*4]*(1-a)+data[o+nx*4+4]*a)*b; };
  const at = (/** @type {number} */ x, /** @type {number} */ z, /** @type {Vector3} */ out) => out.set(pick(x,z,0), 0, pick(x,z,1)), q = new Vector3();
  return { nx, nz, data, at, stir:(x,z)=>pick(x,z,2), stones:stones.map(o=>{ let fx = 1, fz = 0, u = 0; for(let n=0;n<3;n++){ at(o.x-fx*(o.r+0.45), o.z-fz*(o.r+0.45), q); u = q.length(); if(u<0.02) break; fx = q.x/u; fz = q.z/u; } return { ...o, fx, fz, u }; }) };
}
