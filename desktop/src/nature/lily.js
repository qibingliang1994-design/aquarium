/* ================================================================
 * 睡莲：浮叶、花和水下的叶柄。叶与花在水面以上几毫米，按缸外物件画；叶柄在水里，要折射
 * 浮叶的脉、斑、红边都按极坐标算（uv.x = 半径，uv.y = 方位），一片叶一张图也不用
 * ================================================================ */
import { CatmullRomCurve3, Matrix4, TubeGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, attribute, cross, dFdx, dFdy, dot, float, fract, max, mix, normalize, normalWorldGeometry, positionGeometry, positionWorld, sign, sin, smoothstep, uv, varying, vec3 } from 'three/tsl';
import { makeRng } from '../../../src/systems/random.js';
import { WY } from '../dims.js';
import { F } from '../frame.js';
import { gMaterial } from '../gbuffer.js';
import { noise3 } from '../build/kit.js';
import { mesh, outside, phase, pose } from './scatter.js';

const TAU = Math.PI*2;
/** 浮叶：半径 1 的圆盘，缺口从叶柄裂到边，边缘微翘、起伏 */
function pad(rng){
  const R = 14, S = 84, p = [], t = [], id = [], gap = 0.05+0.10*rng(), open = 0.10+0.16*rng(), a1 = rng()*TAU, a2 = rng()*TAU, lift = 0.010+0.026*rng(), wave = 0.006+0.010*rng();
  for(let i=0;i<=R;i++) for(let k=0;k<=S;k++){
    const u = (i/R)**0.85, half = gap+open*u, a = half+(TAU-2*half)*k/S, rim = 1+0.012*Math.sin(a*5+a1)+0.016*Math.sin(a*3+a2), corner = 1-0.10*Math.exp(-Math.min(k,S-k)/2.2)*u, r = u*rim*corner;
    const y = 0.004+lift*u**9*(0.55+0.45*Math.sin(a*2+a2))+wave*u*u*Math.sin(a*4+a1)*0.7+0.010*u*u*Math.sin(a*7+a2)-0.012*Math.exp(-u*u*60);
    p.push(Math.cos(a)*r, y, Math.sin(a)*r); t.push(u, a/TAU); if(i<R && k<S){ const o = i*(S+1)+k; id.push(o,o+1,o+S+1,o+1,o+S+2,o+S+1); }
  }
  return mesh(p, null, t, id);
}
/** 高度 → 扰动后的世界法线（屏幕导数） */
export const bumped = h => { const N = normalize(normalWorldGeometry), a = dFdx(positionWorld), b = dFdy(positionWorld), r1 = cross(b,N), r2 = cross(N,a), det = dot(a,r1); return normalize(N.mul(abs(det).max(1e-12)).sub(r1.mul(dFdx(h)).add(r2.mul(dFdy(h))).mul(sign(det)))); };

/** 花瓣：长 1，中间宽、尖端收拢，向内凹 */
function petal(w, cup){ const p = [], t = [], id = [], n = 11, m = 4; for(let i=0;i<=n;i++){ const u = i/n, h = w*Math.sin(Math.PI*(0.10+0.90*u)**0.80)**0.62; for(let k=0;k<=m;k++){ const s = k/m*2-1; p.push(s*h, cup*(u*u*0.9-u*0.25)+cup*0.5*s*s*h/w*Math.sin(Math.PI*u), u); t.push(u, k/m); if(i<n && k<m){ const o = i*(m+1)+k; id.push(o,o+1,o+m+1,o+1,o+m+2,o+m+1); } } } return mesh(p, null, t, id); }
/** 一朵花：五轮花瓣由外到内渐立，中间一丛花药。uv.y 的整数位记第几轮（5 = 花药） @param {()=>number} rng @param {number} shut 0 盛开，1 半开 */
function bloom(rng, shut){
  const parts = [], m = new Matrix4(), r = new Matrix4(), put = (g, k, yaw, up, len) => { const c = g.clone(), T = c.attributes.uv; for(let i=0;i<T.count;i++) T.setY(i, k+0.05+T.getY(i)*0.9); parts.push(c.applyMatrix4(m.makeRotationY(yaw).multiply(r.makeRotationX(-up)).multiply(new Matrix4().makeScale(len,len,len)))); };
  [[6,0.12,1.00,0.205],[9,0.34,1.00,0.180],[9,0.60,0.92,0.160],[8,0.86,0.80,0.140],[7,1.10,0.66,0.120]].forEach(([n,up,len,w],k)=>{ for(let i=0;i<n;i++) put(petal(w*(0.92+0.16*rng()), 0.24+0.10*rng()), k, (i+k*0.5+(rng()-0.5)*0.22)/n*TAU, up+(1.30-up)*shut+(rng()-0.5)*0.10, len*(0.94+0.1*rng())); });
  const s = petal(0.050, 0.45); for(let i=0;i<70;i++) put(s, 5, i*2.39996, 0.72+0.80*Math.sqrt(i/70)+(rng()-0.5)*0.12, 0.40-0.12*(i/70));
  const g = mergeGeometries(parts); g.computeBoundingBox(); return g;
}

/** 全部浮叶与花的摆位，画面、体素、叶柄用同一份 @param {any} def */
export function lilies(def){
  const rng = makeRng(def.seed*17+3), pads = [], blooms = [], roots = [], { edge } = def.land;
  for(const [g,c] of (def.land.pads ?? []).entries()){
    roots.push([c.x+(c.root?.[0] ?? 0), c.z+(c.root?.[1] ?? 0)]); let made = 0;
    for(let i=0;i<c.n*40 && made<c.n;i++){
      const a = rng()*TAU, d = Math.sqrt(rng()), ca = Math.cos(c.yaw ?? 0), sa = Math.sin(c.yaw ?? 0), u = Math.cos(a)*d*c.rx, w = Math.sin(a)*d*c.rz, x = c.x+u*ca-w*sa, z = c.z+u*sa+w*ca, r = c.r[0]+(c.r[1]-c.r[0])*(1-0.45*d)*(0.45+0.55*rng());
      if(edge(x,z)>-0.05-r*0.72 || def.rocks.some(o=>Math.hypot(o.x-x,o.z-z)<(o.r ?? 0.2)*0.9+r*0.6)) continue;
      const over = pads.filter(p=>Math.hypot(p.x-x,p.z-z)<p.s[0]+r), tight = over.some(p=>Math.hypot(p.x-x,p.z-z)<(p.s[0]+r)*(c.pack ?? 0.80)); if(tight && i<c.n*34) continue;
      const lay = over.reduce((m,p)=>Math.max(m,p.lay+1),0); if(lay>2) continue;
      pads.push({ x, z, g, lay, y:WY+0.004+lay*0.019, e:[(rng()-0.5)*0.05, rng()*TAU, (rng()-0.5)*0.05], s:[r,0.35+r*0.5,r], ph:[rng(), rng(), rng(), rng()**2.2] }); made++;
    }
  }
  for(const [i,b] of (def.land.blooms ?? []).entries()) blooms.push({ x:b.x, z:b.z, y:WY+(b.y ?? 0.03), e:[(rng()-0.5)*0.24, rng()*TAU, (rng()-0.5)*0.24], s:b.s, k:b.shut ? 1 : 0, g:b.g ?? 0, ph:[rng(), 1, b.pink ?? 0.5, i] });
  return { pads, blooms, roots };
}

/** 浮在水面上的部分 @param {{ def:any, terrain:any }} c */
export function floating({ def }){
  const { pads, blooms } = lilies(def), rng = makeRng(def.seed+401), G = Array.from({ length:5 }, ()=>pad(rng)), by = G.map(()=>/** @type {any[]} */ ([])); pads.forEach((o,i)=>by[i%5].push(o));
  const ph = varying(attribute('aPh','vec4')), P = uv(), r = P.x, a = P.y, bob = k => t => { const q = attribute('aPh','vec4').x.mul(6.28); return vec3(sin(t.mul(0.31).add(q)).mul(0.012), sin(t.mul(0.83).add(q.mul(3))).mul(0.006), sin(t.mul(0.27).add(q.mul(2))).mul(0.012)).mul(k).mul(F.flow); };
  // 掌状主脉从叶柄射出，过半径一半分叉；脉间是细网
  const warp = sin(r.mul(9).add(ph.x.mul(40))).mul(0.004), ray = n => abs(fract(a.add(warp).mul(n)).sub(0.5)).mul(2).oneMinus().mul(r).mul(TAU/2).div(n), line = (d, w) => smoothstep(float(w), float(w*0.25), d);
  const main = line(ray(19), 0.020).mul(smoothstep(0.98, 0.72, r)), fork = line(ray(38), 0.012).mul(smoothstep(0.34, 0.52, r)).mul(smoothstep(1.0, 0.86, r)), vein = max(main, fork.mul(0.7));
  const net = noise3(positionGeometry.mul(vec3(46,1,46)).add(ph.x.mul(70))), blot = varying(noise3(positionGeometry.mul(vec3(3.1,1,3.1)).add(ph.z.mul(50)))), old = ph.w;
  const green = mix(vec3(0.045,0.108,0.020), vec3(0.098,0.180,0.030), smoothstep(0.75, 0.0, r).mul(0.55).add(ph.z.mul(0.45))), aged = mix(vec3(0.27,0.24,0.045), vec3(0.20,0.095,0.030), smoothstep(0.4,0.75,blot));
  const spot = smoothstep(0.70, 0.80, noise3(positionGeometry.mul(vec3(11,1,11)).add(ph.y.mul(90)))).mul(0.65), rim = smoothstep(0.90, 1.0, r.add(net.sub(0.5).mul(0.05)));
  let col = mix(green, aged, old.mul(smoothstep(0.30,0.85, blot.mul(0.6).add(r.mul(0.55))))); col = mix(col, vec3(0.165,0.060,0.030), rim.mul(0.55).add(spot.mul(old.mul(0.6).add(0.12)))); col = mix(col, vec3(0.21,0.27,0.085), vein.mul(0.42)).mul(net.mul(0.22).add(0.89));
  const padMat = gMaterial({ interior:false, twoSided:true, albedo:col.clamp(0.015,0.8), rough:mix(float(0.40), float(0.58), net).add(spot.mul(0.2)), trans:float(0.28).mul(vein.oneMinus()), normal:bumped(blot.mul(0.012).add(ray(19).smoothstep(0,0.09).mul(0.0016))), sway:bob(1) });
  const lay = fract(P.y), ring = P.y.floor(), pollen = smoothstep(4.97, 5.0, P.y), hue = mix(vec3(0.80,0.79,0.72), vec3(0.86,0.05,0.13), ph.z), petalC = mix(mix(hue, mix(vec3(0.83,0.82,0.77), vec3(0.93,0.21,0.26), ph.z), smoothstep(0.10,0.95,r)), vec3(0.42,0.44,0.14), smoothstep(0.12,0.0,r).mul(0.5));
  const streak = sin(lay.mul(44)).mul(0.05).mul(smoothstep(0,0.3,r)).add(0.95), bloomMat = gMaterial({ interior:false, twoSided:true, albedo:mix(petalC.mul(streak).mul(ring.mul(0.02).add(0.94)), mix(vec3(0.72,0.40,0.035), vec3(0.80,0.58,0.09), r), pollen).clamp(0.02,0.85), rough:float(0.52), trans:mix(float(0.55), float(0.15), pollen), sway:bob(1.5) });
  const F1 = [bloom(rng, 0), bloom(rng, 0.62)];
  return [...outside(G, by, padMat, phase, null, true), ...outside(F1, F1.map((_,k)=>blooms.filter(b=>b.k===k)), bloomMat, phase, null, true)];
}
/** 水下的叶柄：从各自的根状茎弯上来 @param {{ def:any, terrain:any }} c @param {(g:any, m:any, M:any, name:string)=>any} put */
export function petioles({ def, terrain }, put){
  const { pads, blooms, roots } = lilies(def), rng = makeRng(def.seed+77), tubes = [...pads, ...blooms].map((o,i)=>{
    const [rx,rz] = roots[o.g], x0 = rx+(rng()-0.5)*0.30, z0 = rz+(rng()-0.5)*0.30, y0 = terrain.bedY(x0,z0)-0.02, top = WY-0.004, s = 0.35+0.3*rng();
    const c = new CatmullRomCurve3([new Vector3(x0,y0,z0), new Vector3(x0+(o.x-x0)*0.18, y0+(top-y0)*0.42, z0+(o.z-z0)*0.18), new Vector3(x0+(o.x-x0)*(0.45+s*0.3), y0+(top-y0)*0.80, z0+(o.z-z0)*(0.45+s*0.3)), new Vector3(o.x,top,o.z)]);
    const g = new TubeGeometry(c, 22, i<pads.length ? 0.0105 : 0.0135, 6); const T = g.attributes.uv; for(let k=0;k<T.count;k++) T.setY(k, i*0.137%1); return g;
  });
  if(!tubes.length) return; const n = noise3(positionWorld.mul(26));
  put(mergeGeometries(tubes), gMaterial({ albedo:mix(vec3(0.085,0.095,0.030), vec3(0.19,0.085,0.045), uv().y).mul(n.mul(0.5).add(0.75)), rough:float(0.5) }), new Matrix4(), 'stem');
}
/** 体素：叶子挡住天光，水底叶影里才暗 @param {any} def */
export const lilyVoxels = def => { const g = pad(makeRng(5)); return lilies(def).pads.map(o=>({ position:g.attributes.position.array, index:g.index.array, matrix:pose(o).toArray(), albedo:[0.09,0.15,0.035], coverage:1, leaf:true })); };
