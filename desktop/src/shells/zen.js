/* 和风胡桃木：立柱穿榫木框 + 木灯檐（灯条藏在檐下，暖光）+ 竖格栅柜门。木作件全部按真实断面挤出，木纹一律顺着构件长边 */
import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Path, Shape, ShapeUtils, Vector2, Vector3 } from 'three/webgpu';
import { HW, HD, TH, FLOOR_Y } from '../dims.js';
import { LAMP_Y, LAYER } from '../lamps.js';
import { outer, wet } from './filter.js';

/* ---- 木作：断面沿轴挤出（ming.js 共用） ----
 * 轴 → 断面两轴：x → (z, y)，y → (x, z)，z → (x, y)。断面是逆时针点列；夹角小于 50° 的相邻边法线连成圆面，其余保持硬棱 */
const MAP = { x:(s,a,b)=>[s,b,a], y:(s,a,b)=>[a,s,b], z:(s,a,b)=>[a,b,s] };
/** 倒圆矩形断面 */
export function rect(w, h, r=0.006, n=3){
  r = Math.min(r, w/2.05, h/2.05); const p = [];
  for(const [cx,cy,a0] of [[w/2-r,h/2-r,0],[-w/2+r,h/2-r,1],[-w/2+r,-h/2+r,2],[w/2-r,-h/2+r,3]]) for(let i=0;i<=n;i++){ const a = (a0+i/n)*Math.PI/2; p.push([cx+Math.cos(a)*r, cy+Math.sin(a)*r]); }
  return p;
}
/**
 * 收集构件，最后按木纹走向合成两个网格。共用件库的 surface 只有横 / 竖两种投影：沿 z 走的构件，侧面用横纹、顶底面用竖纹，纹理才顺着长边
 * @param {any} k shellKit @param {{ h:any, v:any, along:'u'|'v', pieces?:number }} mat h / v = surface(…grain h / v)；along = 贴图里木纹沿哪个轴
 * pieces = 贴图边长（场景单位）：给了就把每根构件的取料位置写进顶点属性 shift（vec2），材质用 attribute('shift') 平移纹理，件件不同料
 */
export function joiner(k, { h, v, along, pieces=0 }){
  let count = 0, cur = [0,0];
  const mk = () => ({ p:/** @type {number[]} */ ([]), n:/** @type {number[]} */ ([]), s:/** @type {number[]} */ ([]) }), buf = [mk(), mk()], e1 = new Vector3(), e2 = new Vector3(), fn = new Vector3(), A = new Vector3(), B = new Vector3(), C = new Vector3();
  const tri = (axis, P, N) => {
    A.fromArray(P[0]); B.fromArray(P[1]); C.fromArray(P[2]); fn.crossVectors(e1.subVectors(B,A), e2.subVectors(C,A)); if(fn.lengthSq()<1e-16) return;
    const m = N[0].map((_,i)=>N[0][i]+N[1][i]+N[2][i]), o = fn.x*m[0]+fn.y*m[1]+fn.z*m[2]<0 ? [0,2,1] : [0,1,2], ay = Math.abs(m[1]), top = ay>Math.abs(m[0]) && ay>Math.abs(m[2]);
    const t = buf[+(axis==='y' || (axis==='z' && top))^+(along==='v')]; for(const i of o){ t.p.push(...P[i]); t.n.push(...N[i]); if(pieces) t.s.push(cur[0],cur[1]); }
  };
  return {
    /** @param {{ axis?:'x'|'y'|'z', len:number, prof:number[][], at:number[], c?:number, ends?:[(a:number,b:number)=>number, (a:number,b:number)=>number], warp?:(s:number,a:number,b:number)=>number[], cuts?:number, shift?:number[] }} o
     *  c 端头倒角；ends 斜接：端面位置随断面坐标的偏移；warp 沿长度改断面（s 从 0 到 1），cuts 为此沿长度分几段；shift 指定取料位置，不给就按低差异序列自动错开 */
    bar({ axis='x', len, prof, at, c=0.004, ends, warp, cuts=1, shift }){
      count++; cur = shift ?? [count*0.754878%1*pieces, count*0.569840%1*pieces];
      const M = MAP[axis], n = prof.length, mn = [Infinity,Infinity], mx = [-Infinity,-Infinity]; for(const q of prof) for(let i=0;i<2;i++){ mn[i] = Math.min(mn[i],q[i]); mx[i] = Math.max(mx[i],q[i]); }
      const mid = [(mn[0]+mx[0])/2,(mn[1]+mx[1])/2], half = [(mx[0]-mn[0])/2,(mx[1]-mn[1])/2], E = prof.map((p,i)=>{ const q = prof[(i+1)%n], x = q[0]-p[0], y = q[1]-p[1], l = Math.hypot(x,y) || 1e-9; return { n:[y/l,-x/l], l }; });
      const vn = (i, side) => { const a = E[(i+n-1)%n], b = E[i], me = side ? a : b; if(a.n[0]*b.n[0]+a.n[1]*b.n[1]<0.64) return me.n; const x = a.n[0]*a.l+b.n[0]*b.l, y = a.n[1]*a.l+b.n[1]*b.l, l = Math.hypot(x,y) || 1; return [x/l,y/l]; };
      const ring = (s, inset, side) => prof.map(([a,b])=>{ let u = mid[0]+(a-mid[0])*(1-inset/half[0]), w = mid[1]+(b-mid[1])*(1-inset/half[1]); if(warp) [u,w] = warp(s/len+0.5, u, w); const S = s+(ends ? ends[side](u,w) : 0); return M(S,u,w).map((v,i)=>v+at[i]); });
      const R = [[-len/2,c,0],[-len/2+c,0,0]]; for(let i=1;i<cuts;i++) R.push([-len/2+c+(len-2*c)*i/cuts,0,i/cuts<0.5 ? 0 : 1]); R.push([len/2-c,0,1],[len/2,c,1]);
      const rings = R.map(r=>ring(...r)), capN = [M(-1,0,0), M(1,0,0)];
      for(let r=0;r<R.length-1;r++){
        const cap = r===0 ? 0 : r===R.length-2 ? 1 : -1; if(c===0 && cap>=0) continue;
        for(let i=0;i<n;i++){
          const j = (i+1)%n, P = [rings[r][i],rings[r][j],rings[r+1][j],rings[r+1][i]]; let N;
          if(cap>=0){ const q = M(0,...E[i].n), v = q.map((x,t)=>x*0.7+capN[cap][t]*0.7); N = [v,v,v,v]; }
          else if(warp){                                                            // 沿长度有起伏：法线取前后断面的差分，长边上连续
            const at2 = (r, i, t) => { const a = rings[Math.max(1,r-1)][i], b = rings[Math.min(R.length-2,r+1)][i], q = M(0,...t); A.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]).cross(B.fromArray(M(0,-t[1],t[0]))).normalize(); if(A.x*q[0]+A.y*q[1]+A.z*q[2]<0) A.negate(); return A.toArray(); };
            N = [at2(r,i,vn(i,0)), at2(r,j,vn(j,1)), at2(r+1,j,vn(j,1)), at2(r+1,i,vn(i,0))];
          }
          else { const a = M(0,...vn(i,0)), b = M(0,...vn(j,1)); N = [a,b,b,a]; }
          tri(axis, [P[0],P[1],P[2]], [N[0],N[1],N[2]]); tri(axis, [P[0],P[2],P[3]], [N[0],N[2],N[3]]);
        }
      }
      const F = ShapeUtils.triangulateShape(prof.map(p=>new Vector2(...p)), []);
      for(const s of [0,1]) for(const f of F){ const G = rings[s ? rings.length-1 : 0]; tri(axis, f.map(i=>G[i]), [capN[s],capN[s],capN[s]]); }
    },
    /** 合成网格并清空。y0 给定时把它记成网格自身的高度（验收脚本按它认柜体） */
    flush({ layer=null, y0=0 }={}){
      return buf.map((t,i)=>{ if(!t.p.length) return null; const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(t.p,3)); g.setAttribute('normal', new Float32BufferAttribute(t.n,3)); if(pieces) g.setAttribute('shift', new Float32BufferAttribute(t.s,2)); if(y0) g.translate(0,-y0,0); t.p = []; t.n = []; t.s = []; const m = k.add(g, i ? v : h, 0, y0, 0); if(layer!==null) m.layers.set(layer); return m; }).filter(Boolean);
    },
  };
}

/** 后柱的裁口压边：盖住背膜与玻璃的收边，斜看不露白缝。它比玻璃内壁还靠里几毫米，所以放到灯的图层，不往缸里投影 */
export function rebate(J){
  for(const s of [-1,1]) J.bar({ axis:'y', len:TH-0.13, prof:rect(0.050,0.066,0.005), at:[s*(HW+0.018),TH/2+0.03,-(HD-0.018)], c:0 });
  J.flush({ layer:LAYER });
}
/** @type {import('./filter.js').Filter} */ const FILTER = { kind:'smoke', intake:-2.08, bar:[0.98,2.04], sponge:true, clear:0.075 };
/** @param {any} c */
export const inside = c => wet(c, FILTER);
export const surfaces = ['wood_walnut', 'metal_brushed_dark'];
export function build(k){
  const W = (grain, o={}) => k.surface('wood_walnut', { grain, size:2.6, rough:0.80, tint:[1.02,0.95,0.86], ...o });
  const J = joiner(k, { h:W('h'), v:W('v'), along:'u' }), dark = joiner(k, { h:W('h',{ tint:[0.44,0.38,0.33] }), v:W('v',{ tint:[0.44,0.38,0.33] }), along:'u' });
  const steel = k.surface('metal_brushed_dark', { size:1.6, metal:0.3, k:0.8 }), ink = k.cavity([0.020,0.014,0.010], 0.8);
  tank(k, J, ink); J.flush(); rebate(J); canopy(k, J, steel); J.flush({ layer:LAYER }); cabinet(k, J, dark, steel, ink);
  outer(k, FILTER); k.backStrip();
}

/** 缸框：四根立柱通高，上下横枨入柱，横枨的榫头穿出柱面 1.5 mm，带两道木楔 */
const O = 0.008, P = 0.088;
function tank(k, J, ink){
  const X = HW+O, Z = HD+O, y0 = -0.02, y1 = TH+0.034;
  for(const sx of [-1,1]) for(const sz of [-1,1]) J.bar({ axis:'y', len:y1-y0, prof:rect(P,P,0.009), at:[sx*X,(y0+y1)/2,sz*Z], c:0.007 });
  for(const [y,h,d] of [[0.036,0.112,0.072],[TH-0.012,0.070,0.072]]){
    for(const s of [-1,1]){ J.bar({ axis:'x', len:X*2-P+0.004, prof:rect(d,h,0.006), at:[0,y,s*Z], c:0 }); J.bar({ axis:'z', len:Z*2-P+0.004, prof:rect(d,h,0.006), at:[s*X,y,0], c:0 }); }
    const th = h*0.56, tw = 0.026;
    for(const sx of [-1,1]){                                                                         // 穿榫：正面露侧枨的榫头，侧面露前枨的榫头，上下错开
      J.bar({ axis:'z', len:0.02, prof:rect(tw,th,0.002,1), at:[sx*X,y+h*0.10,Z+P/2-0.004], c:0.002 }); for(const t of [-1,1]) k.box(ink, tw-0.002, 0.0022, 0.004, sx*X, y+h*0.10+t*th*0.26, Z+P/2+0.0047, 0);
      J.bar({ axis:'x', len:0.02, prof:rect(tw,th,0.002,1), at:[sx*(X+P/2-0.004),y-h*0.10,Z], c:0.002 }); for(const t of [-1,1]) k.box(ink, 0.004, 0.0022, tw-0.002, sx*(X+P/2+0.0047), y-h*0.10+t*th*0.26, Z, 0);
    }
  }
}
/** 灯檐：两副小立架落在侧枨上，托一块底面斜削的檐板；灯条装在前后檐枋之间 */
function canopy(k, J, steel){
  const X = HW+O, y0 = TH+0.023, yb = LAMP_Y-0.024, zc = 0.02, L = X*2+0.36;
  k.lamp(steel, { mount:'none', w:4.0, d:0.29, h:0.045 });
  for(const sx of [-1,1]){
    for(const sz of [-1,1]) J.bar({ axis:'y', len:LAMP_Y+0.10-y0, prof:rect(0.048,0.048,0.006), at:[sx*X,(LAMP_Y+0.10+y0)/2,zc+sz*0.165], c:0.003 });
    J.bar({ axis:'z', len:0.30, prof:rect(0.026,0.034,0.004), at:[sx*X,y0+0.17,zc], c:0 });
    J.bar({ axis:'z', len:0.46, prof:rect(0.056,0.036,0.006), at:[sx*X,y0+0.013,zc], c:0.005 });             // 落在侧枨上的托木
  }
  for(const s of [-1,1]) J.bar({ axis:'x', len:L-0.14, prof:rect(0.028,0.105,0.005), at:[0,yb+0.0525,zc+s*0.172], c:0.004 });
  J.bar({ axis:'x', len:L, prof:[[0.245,0.004],[0.245,0.026],[0.241,0.030],[-0.241,0.030],[-0.245,0.026],[-0.245,0.004],[-0.185,-0.024],[0.185,-0.024]], at:[0,yb+0.129,zc], c:0.004 });
}
/** 柜体：面板两端拍抹头，落地侧板，四扇格栅门。门框真有厚度，格栅后面留出 4 cm 的暗腔 */
function cabinet(k, J, dark, steel, ink){
  const CW = HW*2+0.22, CD = HD*2+0.20, top = -0.02, T = 0.070, yT = top-T, zc = 0.01, base = FLOOR_Y;
  const edge = [[CD/2,-T/2+0.028],[CD/2,T/2-0.006],[CD/2-0.006,T/2],[-CD/2+0.006,T/2],[-CD/2,T/2-0.006],[-CD/2,-T/2+0.028],[-CD/2+0.040,-T/2],[CD/2-0.040,-T/2]];
  J.bar({ axis:'x', len:CW-0.34, prof:edge, at:[0,top-T/2,zc], c:0.0015 });
  for(const s of [-1,1]) J.bar({ axis:'z', len:CD+0.004, prof:rect(0.17,T+0.002,0.007), at:[s*(CW/2-0.085),top-T/2,zc], c:0.006 });
  J.flush({ y0:top-T/2 });
  const gap = 0.030, yb = yT-gap, sideX = CW/2-0.085, D = CD-0.11, zs = zc-0.005, ff = zs+D/2;       // ff = 门面所在平面
  for(const s of [-1,1]){ J.bar({ axis:'y', len:yb-base, prof:rect(0.066,D,0.007), at:[s*sideX,(yb+base)/2,zs], c:0.005 }); }
  const inX = sideX-0.033, kick = 0.17, y0 = base+kick, hR = 0.060;
  for(const [y,h] of [[yb-hR/2,hR],[y0+hR/2,hR]]) J.bar({ axis:'x', len:inX*2, prof:rect(D-0.02,h,0.005), at:[0,y,zs-0.004], c:0 });
  k.box(ink, inX*2, kick, 0.03, 0, base+kick/2, ff-0.12, 0); k.box(ink, CW-0.30, gap+0.02, CD-0.28, 0, yT-gap/2, zs, 0);
  dark.bar({ axis:'y', len:yb-y0-0.02, prof:rect(inX*2,0.03,0.002,1), at:[0,(yb+y0)/2,ff-0.115], c:0 }); dark.flush({ y0:FLOOR_Y/2 });
  const n = 4, w = inX*2/n, d0 = y0+hR+0.008, d1 = yb-hR-0.008, dh = d1-d0, ym = (d0+d1)/2, st = 0.074, rl = 0.090, zd = ff-0.030, th = 0.050;
  for(let i=0;i<n;i++){
    const cx = -inX+w*(i+0.5), dw = w-0.012;
    for(const s of [-1,1]){ J.bar({ axis:'y', len:dh, prof:rect(st,th,0.005), at:[cx+s*(dw/2-st/2),ym,zd], c:0.004 }); J.bar({ axis:'x', len:dw-st*2+0.002, prof:rect(th-0.003,rl,0.004), at:[cx,s>0 ? d1-rl/2 : d0+rl/2,zd-0.001], c:0 }); }
    const in0 = dw-st*2, m = 17, pitch = in0/m, hs = dh-rl*2;
    for(let j=0;j<m;j++) J.bar({ axis:'y', len:hs+0.002, prof:rect(0.030,0.026,0.003,2), at:[cx-in0/2+pitch*(j+0.5),ym,zd+0.006], c:0 });
    for(const t of [-0.28,0.28]) J.bar({ axis:'x', len:in0, prof:rect(0.016,0.034,0.002,1), at:[cx,ym+t*dh,zd-0.014], c:0 });       // 格栅背后的横撑
    pull(k, steel, ink, cx+(i%2 ? -1 : 1)*(dw/2-st/2), ym+0.20, zd+th/2);
  }
  for(let i=0;i<=n;i++) J.bar({ axis:'y', len:dh, prof:rect(0.022,0.010,0.002,1), at:[-inX+w*i,ym,zd+th/2-0.014], c:0 });                   // 门边裁口：缝里看到的是木头
  J.flush({ y0:FLOOR_Y/2 });
}
/** 嵌入式长圆引手：一圈倒角金属边，里面是暗槽 */
function pull(k, steel, ink, x, y, z){
  const r = 0.017, l = 0.060, cap = (S, q) => { S.moveTo(q,-l); S.absarc(0,l,q,0,Math.PI,false); S.absarc(0,-l,q,Math.PI,Math.PI*2,false); return S; }, s = cap(new Shape(), r); s.holes.push(cap(new Path(), r-0.005));
  k.add(new ExtrudeGeometry(s, { depth:0.003, bevelEnabled:true, bevelThickness:0.0015, bevelSize:0.0012, bevelSegments:2, curveSegments:14 }), steel, x, y, z-0.001); k.add(new ExtrudeGeometry(cap(new Shape(), r-0.004), { depth:0.001, bevelEnabled:false, curveSegments:14 }), ink, x, y, z-0.0002);
}
