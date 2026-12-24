/* ================================================================
 * 庭院里的几样：造型松、红枫、修圆的灌木和雪见石灯。都在岸上，按缸外物件画
 *   树是先长骨架再披叶：干和枝是顺着曲线扫出来的管子，针叶和枫叶是一小簇一小簇的实例
 *   松：主干拐两道弯，枝条平伸，枝头一片片剪平的云片；枫：低处就分叉，越往外越平，叶子一层层摊开
 * 全由种子算出来，同一个场景每次一样
 * ================================================================ */
import { BoxGeometry, SphereGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, mix, normalWorldGeometry, positionGeometry, smoothstep, uv, varying, vec3 } from 'three/tsl';
import { makeRng } from '../../../src/systems/random.js';
import { vnoise } from '../../../src/utils.js';
import { gMaterial, scanned } from '../gbuffer.js';
import { aged, noise3, rooted, sunk } from '../build/kit.js';
import { coarse } from './coarse.js';
import { breeze, mesh, outside, phase } from './scatter.js';

const TAU = Math.PI*2, V = (x=0, y=0, z=0) => new Vector3(x,y,z), mixv = (a, b, t) => a.clone().lerp(b, t);
/** 顺着一串点扫出一根管子，粗细逐点给。uv = (绕一圈, 沿长度) @param {Vector3[]} P @param {number[]} R @param {number} [seg] */
export function tube(P, R, seg=7){
  const p = [], n = [], t = [], id = [], m = P.length, up = V(), a = V(), b = V(), d = V(), q = V(); let len = 0; a.set(1,0,0.31).normalize();
  for(let i=0;i<m;i++){
    d.subVectors(P[Math.min(m-1,i+1)], P[Math.max(0,i-1)]).normalize(); a.addScaledVector(d, -a.dot(d)); if(a.lengthSq()<1e-6) a.set(0,0,1).addScaledVector(d, -d.z); a.normalize(); b.crossVectors(d, a); if(i) len += P[i].distanceTo(P[i-1]);
    for(let k=0;k<=seg;k++){ const w = k/seg*TAU; up.copy(a).multiplyScalar(Math.cos(w)).addScaledVector(b, Math.sin(w)); q.copy(P[i]).addScaledVector(up, R[i]); p.push(q.x,q.y,q.z); n.push(up.x,up.y,up.z); t.push(k/seg, len); if(i<m-1 && k<seg){ const o = i*(seg+1)+k; id.push(o,o+1,o+seg+1,o+1,o+seg+2,o+seg+1); } }
  }
  return mesh(p, n, t, id);
}
/** 从 from 到 to 的一段弯枝：sag 中段往下坠多少，wob 左右扭多少 */
function bough(rng, from, to, sag, wob, n=6){ const P = [], d = V().subVectors(to, from), l = d.length(), s = V(-d.z,0,d.x).normalize(), a = rng()*TAU; for(let i=0;i<=n;i++){ const u = i/n; P.push(mixv(from, to, u).addScaledVector(s, Math.sin(u*Math.PI*1.6+a)*wob*l*u*(1.2-u)).add(V(0, -sag*l*Math.sin(u*Math.PI), 0))); } return P; }
const taper = (r0, r1, n, k=1) => Array.from({ length:n }, (_,i)=>r0+(r1-r0)*(i/(n-1))**k);

/** 一簇松针：几十根细针从一点张开，长 1 */
function brush(rng){
  const p = [], n = [], t = [], id = [], N = 30; for(let i=0;i<N;i++){
    const a = i*2.39996+rng()*0.5, e = 0.12+1.40*((i+0.5)/N)**0.75, l = 0.72+0.28*rng(), d = V(Math.sin(e)*Math.cos(a), Math.cos(e), Math.sin(e)*Math.sin(a)), s = V(-Math.sin(a),0.2*(rng()-0.5),Math.cos(a)), w = 0.024, tip = d.clone().multiplyScalar(l).add(V(0,0.10*l*l,0)), o = i*4;
    for(const [k,q,u] of /** @type {[number,Vector3,number][]} */ ([[-1,V(),0],[1,V(),0],[-0.45,tip,1],[0.45,tip,1]])){ p.push(q.x+s.x*w*k, q.y+s.y*w*k, q.z+s.z*w*k); n.push(d.x*0.55, 0.62+0.4*d.y, d.z*0.55); t.push(k*0.5+0.5, u); } id.push(o,o+1,o+2,o+1,o+3,o+2);
  }
  return mesh(p, n, t, id);
}
/** 一枝枫叶：十来片掌状七裂的叶子大致摊平在一层里，叶尖微垂，直径约 2 */
function spray(rng){
  const p = [], n = [], t = [], id = [], N = 13; for(let i=0;i<N;i++){
    const a = i*2.39996+rng(), r = Math.sqrt((i+0.4)/N)*0.86, c = V(Math.cos(a)*r, (rng()-0.5)*0.30-0.12*r*r, Math.sin(a)*r), yaw = a+(rng()-0.5)*1.3, s = 0.27+0.12*rng(), tx = (rng()-0.5)*0.9, tz = (rng()-0.5)*0.9, o = p.length/3, up = V(tx,1,tz).normalize();
    const put = (x, y, u) => { const q = V(Math.cos(yaw)*x-Math.sin(yaw)*y, 0, Math.sin(yaw)*x+Math.cos(yaw)*y); q.y = -(q.x*up.x+q.z*up.z)/up.y-0.35*(x*x+y*y)/s; q.add(c); p.push(q.x,q.y,q.z); n.push(up.x,up.y,up.z); t.push(u, i/N); };
    put(0,0,0); const M = 14; for(let k=0;k<=M;k++){ const w = (k/M-0.5)*TAU*0.86, tip = k%2, L = s*(tip ? 1-0.34*Math.abs(w)/2.7 : 0.42-0.10*Math.abs(w)/2.7); put(Math.cos(w)*L, Math.sin(w)*L, tip ? 1 : 0.4); if(k<M) id.push(o, o+k+2, o+k+1); }
  }
  return mesh(p, n, t, id);
}
/** 灌木的一小枝：七八片小椭圆叶，朝外张 */
function sprig(rng){
  const p = [], n = [], t = [], id = []; for(let i=0;i<9;i++){ const a = i*2.39996+rng()*0.6, e = 0.25+0.95*(i/9), d = V(Math.sin(e)*Math.cos(a), Math.cos(e), Math.sin(e)*Math.sin(a)), s = V(-Math.sin(a),0,Math.cos(a)), f = V().crossVectors(s, d).normalize(), l = 0.75+0.25*rng(), o = p.length/3;
    for(const [u,w] of [[0.18,0],[0.55,-0.19],[0.55,0.19],[1,0]]){ const q = d.clone().multiplyScalar(u*l).addScaledVector(s, w).addScaledVector(f, Math.abs(w)*0.3); p.push(q.x,q.y,q.z); n.push(f.x*0.6+d.x*0.4, Math.abs(f.y)*0.6+0.4, f.z*0.6+d.z*0.4); t.push(w*2.6+0.5, u); } id.push(o,o+1,o+2,o+1,o+3,o+2); }
  return mesh(p, n, t, id);
}

/** 造型松的骨架和云片 @param {any} rng @param {number} h 高 @param {number} lean 往 +x 一侧歪多少 */
export function pineFrame(rng, h, lean){
  const n = 16, wood = [], tufts = /** @type {{ p:Vector3, tilt:[number,number], s:number, k:number }[]} */ ([]), T = [], R = [], r0 = h*0.040;
  for(let i=0;i<=n;i++){ const u = i/n; T.push(V(h*(lean*u*u+0.10*Math.sin(u*5.0)*u**0.6*(1-0.45*u)), h*0.80*u, h*0.075*Math.sin(u*4.1+1.2)*u)); R.push(r0*0.86*(1-0.78*u**0.9)*(1+0.45*Math.exp(-u*18))); } wood.push(tube(T, R, 9));
  const on = (/** @type {number} */ u) => { const k = Math.min(n-1e-6, u*n), i = Math.floor(k); return mixv(T[i], T[i+1], k-i); };
  /** 一片云片：中间厚、边上薄，针簇朝外歪 */
  const pad = (/** @type {Vector3} */ c, /** @type {number} */ r) => { const m = Math.round(20+230*(r/h)**2*16); for(let i=0;i<m;i++){ const a = i*2.39996, q = Math.sqrt((i+0.5)/m), e = 1+0.16*Math.sin(a*3+c.x*5); tufts.push({ p:V(c.x+Math.cos(a)*q*r*e, c.y+0.34*r*(1-q*q)+(rng()-0.6)*0.26*r, c.z+Math.sin(a)*q*r*e*0.86), tilt:[Math.sin(a)*q*0.75+(rng()-0.5)*0.5, -Math.cos(a)*q*0.75+(rng()-0.5)*0.5], s:h*0.046*(0.7+0.6*rng()), k:q }); } };
  const B = 10; for(let b=0;b<B;b++){
    const u = 0.34+0.60*b/(B-1), a = b*2.55+0.7+(rng()-0.5)*0.6, l = h*(0.62-0.44*u)*(0.85+0.35*rng()), from = on(u), to = from.clone().add(V(Math.cos(a)*l, l*(0.10+0.12*rng()), Math.sin(a)*l)), P = bough(rng, from, to, 0.10, 0.16, 7), r = R[Math.round(u*n)]*0.52; wood.push(tube(P, taper(r, r*0.28, P.length), 6)); pad(to, h*(0.175-0.060*u));
    for(const [t,s] of [[0.52,1],[0.72,-1]]){ const o = P[Math.round(t*7)], e = o.clone().add(V(-Math.sin(a)*s*l*0.34+Math.cos(a)*l*0.12, l*(0.05+0.07*rng()), Math.cos(a)*s*l*0.34+Math.sin(a)*l*0.12)); const Q = bough(rng, o, e, 0.05, 0.15, 4); wood.push(tube(Q, taper(r*0.42, r*0.16, Q.length), 5)); pad(e, h*(0.112-0.045*u)*(0.85+0.3*rng())); }
  }
  pad(T[n].clone(), h*0.085); return { wood:mergeGeometries(wood), tufts };
}
/** 红枫的骨架和叶层 @param {any} rng @param {number} h */
export function mapleFrame(rng, h){
  const wood = [], tufts = /** @type {{ p:Vector3, tilt:[number,number], s:number, k:number }[]} */ ([]);
  const grow = (/** @type {Vector3} */ p, /** @type {Vector3} */ d, /** @type {number} */ l, /** @type {number} */ r, /** @type {number} */ g) => {
    const e = p.clone().addScaledVector(d, l), P = bough(rng, p, e, g>1 ? 0.03 : -0.02, 0.16, 5); wood.push(tube(P, taper(r*(g ? 1 : 1.35), r*0.62, P.length, 0.8), g<2 ? 8 : 5));
    if(g>=2) for(let k=0;k<(g===4 ? 5 : 3);k++){ const q = P[2+Math.floor(rng()*4)]; tufts.push({ p:q.clone().add(V((rng()-0.5)*h*0.13, h*(0.004+0.030*rng()), (rng()-0.5)*h*0.13)), tilt:[(rng()-0.5)*0.35+d.z*0.18, (rng()-0.5)*0.35-d.x*0.18], s:h*0.046*(0.75+0.5*rng()), k:rng() }); }
    if(g===4) return; const m = g<2 ? 3 : 2+(rng()<0.60 ? 1 : 0), a0 = rng()*TAU, s = V(-d.z,0,d.x); if(s.lengthSq()<1e-4) s.set(1,0,0); s.normalize(); const f = V().crossVectors(d, s);
    for(let k=0;k<m;k++){ const a = a0+k*TAU/m+(rng()-0.5)*0.7, w = 0.42+0.30*rng(), c = d.clone().multiplyScalar(Math.cos(w)).addScaledVector(s, Math.sin(w)*Math.cos(a)).addScaledVector(f, Math.sin(w)*Math.sin(a)); c.y = c.y*(g<1 ? 0.92 : 0.70)+(g<2 ? 0.10 : 0.02); grow(e, c.normalize(), l*(0.66+0.18*rng()), r*0.60, g+1); }
  };
  grow(V(), V(0.10,1,0.04).normalize(), h*0.24, h*0.030, 0); return { wood:mergeGeometries(wood), tufts };
}
/** 凿出来的六角石件：顺着剖面转一圈，边是直的，棱角磨圆，面上有凿痕和磕碰。lift 六个角往上翘多少 @param {[number,number][]} P 剖面 (半径, 高) @param {{ lift?:number, round?:boolean, seg?:number, seed?:number }} [o] */
function hewn(P, { lift=0, round=false, seg=72, seed=0 }={}){
  const Q = []; for(let i=0;i<P.length-1;i++){ const [a,b] = [P[i],P[i+1]], n = Math.max(1, Math.ceil(Math.hypot(b[0]-a[0], b[1]-a[1])/0.022)); for(let k=0;k<n;k++) Q.push([a[0]+(b[0]-a[0])*k/n, a[1]+(b[1]-a[1])*k/n]); } Q.push(P[P.length-1]);
  const p = [], t = [], id = [], big = Math.max(...P.map(v=>v[0])); for(let i=0;i<Q.length;i++) for(let k=0;k<seg;k++){
    const a = k/seg*TAU, w = ((a+Math.PI/6)%(Math.PI/3))-Math.PI/6, [r0,y] = Q[i], hex = round ? 1 : Math.min(Math.cos(Math.PI/6)/Math.cos(Math.PI/6-Math.abs(w)), 0.985), r = r0*hex, far = r0/big, c = Math.max(0, 1-Math.abs(w)/(Math.PI/6))**3;
    const chip = (vnoise(a*4.5+seed, y*16+r0*13)-0.5)*0.014+(vnoise(a*14+seed*3, y*48+r0*40)-0.5)*0.007-0.030*Math.max(0, vnoise(a*3.1+seed*7+5, y*9+2)-0.80)*far; p.push(Math.cos(a)*(r+chip*Math.min(1,r0*9)), y+lift*c*far**3+chip*0.55, Math.sin(a)*(r+chip*Math.min(1,r0*9))); t.push(0,0);
    if(i<Q.length-1){ const o = i*seg+k, q = i*seg+(k+1)%seg; id.push(o,q,o+seg,q,q+seg,o+seg); }
  }
  return mesh(p, null, t, id);
}
/** 雪见灯：四条外撇的矮脚、六角的台、透空的火袋、宽檐起翘的笠、宝珠。脚底在 0，高约 1 */
export function lanternShape(){
  const parts = [];
  for(let i=0;i<4;i++){ const a = (i+0.5)*Math.PI/2, P = [], R = []; for(let k=0;k<=9;k++){ const u = k/9, r = 0.20+0.17*Math.sin(u*Math.PI*0.60)+0.03*u; P.push(V(Math.cos(a)*r, 0.36*(1-u), Math.sin(a)*r)); R.push(0.088-0.016*Math.sin(u*Math.PI)+0.018*u+0.006*Math.sin(u*17+i*2)); } parts.push(tube(P, R, 14)); }
  parts.push(hewn([[0,0.455],[0.20,0.455],[0.325,0.448],[0.346,0.434],[0.352,0.420],[0.350,0.385],[0.330,0.350],[0.25,0.31],[0,0.31]], { seed:3 }));
  for(let i=0;i<6;i++){ const a = i*Math.PI/3; parts.push(new BoxGeometry(0.070,0.20,0.080).rotateY(-a).translate(Math.cos(a)*0.185, 0.55, Math.sin(a)*0.185)); }
  parts.push(hewn([[0,0.665],[0.215,0.665],[0.228,0.655],[0.215,0.640],[0,0.640]], { seed:9 }), hewn([[0,0.880],[0.105,0.875],[0.16,0.832],[0.25,0.790],[0.36,0.762],[0.460,0.748],[0.488,0.738],[0.497,0.722],[0.494,0.698],[0.480,0.684],[0.30,0.658],[0,0.655]], { lift:0.055, seed:5 }), hewn([[0,1.015],[0.035,1.000],[0.078,0.970],[0.088,0.930],[0.060,0.895],[0.085,0.875],[0,0.870]], { round:true, seg:28, seed:2 }));
  const g = mergeGeometries(parts); g.computeBoundingBox(); return g;
}

const life = (/** @type {any} */ rng, k=rng()) => [rng(), 0.7+0.6*rng(), k, rng()];
/** 树皮：竖着开裂，缝里暗，朝上的一面沾一点苔 @param {number[]} lo @param {number[]} hi @param {number} crack */
function bark(lo, hi, crack){
  const p = positionGeometry, u = uv(), plate = noise3(vec3(u.x.mul(crack), u.y.mul(3.2), u.x.mul(3))).mul(0.65).add(noise3(p.mul(13)).mul(0.35)), k = smoothstep(0.30, 0.62, plate), up = varying(normalWorldGeometry.y), moss = smoothstep(0.35, 0.8, up).mul(smoothstep(0.45, 0.7, varying(noise3(p.mul(2.7))))).mul(0.5);
  return gMaterial({ interior:false, twoSided:false, albedo:mix(mix(vec3(...lo), vec3(...hi), k), vec3(0.075,0.095,0.030), moss).mul(noise3(p.mul(41)).mul(0.5).add(0.75)).clamp(0.015,0.8), rough:float(0.88), ao:k.mul(0.5).add(0.5) });
}
/** 花岗岩：细颗粒，背阴处发黑，朝上的面长地衣 */
function granite(){
  const p = positionGeometry, grain = noise3(p.mul(95)).mul(0.6).add(noise3(p.mul(38)).mul(0.4)), stain = varying(noise3(p.mul(vec3(9,3,9))).mul(0.6).add(noise3(p.mul(21)).mul(0.4))), up = varying(normalWorldGeometry.y), lichen = smoothstep(0.50, 0.66, noise3(p.mul(13)).mul(0.6).add(noise3(p.mul(34)).mul(0.4))).mul(smoothstep(-0.1, 0.7, up));
  const stone = mix(vec3(0.10,0.097,0.088), vec3(0.29,0.275,0.245), grain).mul(mix(float(0.42), float(1.10), smoothstep(0.32, 0.62, stain)));
  return gMaterial({ interior:false, twoSided:false, albedo:mix(mix(stone, vec3(0.115,0.135,0.052), lichen.mul(0.80)), vec3(0.070,0.090,0.030), smoothstep(0.35,0.0,varying(p.y)).mul(smoothstep(0.4,0.7,stain)).mul(0.7)).clamp(0.02,0.8), rough:float(0.86), ao:smoothstep(-0.95, 0.1, up).mul(0.5).add(0.5) });
}

/** 岸上的庭院 @param {{ def:any, terrain:any }} c */
export function garden({ def, terrain }){
  const G = def.land.garden; if(!G) return []; const out = [], rng = makeRng(def.seed*31+3), one = { aPh:phase.aPh }, still = (/** @type {any} */ o, /** @type {number} */ y) => ({ x:o.x, z:o.z, y, e:[0,o.yaw ?? 0,0], s:1, ph:[0,0,0,0] });
  /** 骨架转过 yaw 以后落到世界里 */
  const leaves = (/** @type {any} */ o, /** @type {number} */ y0, /** @type {any[]} */ l, /** @type {any[][]} */ by) => { const c = Math.cos(o.yaw ?? 0), s = Math.sin(o.yaw ?? 0); for(const q of l) by[Math.floor(rng()*by.length)].push({ x:o.x+q.p.x*c+q.p.z*s, y:y0+q.p.y, z:o.z-q.p.x*s+q.p.z*c, e:[0,rng()*TAU,0], tilt:[q.tilt[0]*c-q.tilt[1]*-s, q.tilt[1]*c+q.tilt[0]*-s], s:q.s, ph:life(rng, q.k) }); };
  if(G.pines?.length){
    const B = Array.from({ length:5 }, ()=>brush(rng)), by = B.map(()=>/** @type {any[]} */ ([])), W = [], at = []; for(const o of G.pines){ const f = pineFrame(makeRng(def.seed*37+Math.round(o.x*97+o.z*13)), o.h, o.lean ?? 0.2), y = terrain.bedY(o.x,o.z)-0.06; W.push(f.wood); at.push([still(o,y)]); leaves(o, y, f.tufts, by); }
    const ph = varying(attribute('aPh','vec4')), u = uv(), tone = mix(vec3(0.020,0.044,0.014), vec3(0.075,0.128,0.030), u.y.mul(0.55).add(ph.w.mul(0.45)));
    out.push(...outside(W, at, bark([0.040,0.028,0.020],[0.185,0.130,0.090],9), one, terrain), ...outside(B, by, gMaterial({ interior:false, twoSided:true, albedo:tone.mul(mix(vec3(0.82,0.86,0.90), vec3(1.14,1.10,0.86), ph.x)).clamp(0.015,0.8), rough:float(0.80), ao:mix(float(0.30), float(1), u.y).mul(mix(float(1), float(0.82), ph.z)), trans:float(0.22), sway:breeze(0.030) }), phase, terrain));
  }
  if(G.maples?.length){
    const B = Array.from({ length:6 }, ()=>spray(rng)), by = B.map(()=>/** @type {any[]} */ ([])), W = [], at = []; for(const o of G.maples){ const f = mapleFrame(makeRng(def.seed*41+Math.round(o.x*89+o.z*17)), o.h), y = terrain.bedY(o.x,o.z)-0.05; W.push(f.wood); at.push([still(o,y)]); leaves(o, y, f.tufts, by); }
    const ph = varying(attribute('aPh','vec4')), u = uv(), each = noise3(vec3(u.y.mul(31), ph.x.mul(50), 0)), tone = mix(mix(vec3(0.085,0.006,0.008), vec3(0.260,0.018,0.012), each), vec3(0.40,0.070,0.016), smoothstep(0.62,0.95,each.mul(0.6).add(ph.w.mul(0.4))));
    out.push(...outside(W, at, bark([0.060,0.050,0.040],[0.205,0.180,0.145],5), one, terrain), ...outside(B, by, gMaterial({ interior:false, twoSided:true, albedo:tone.mul(mix(float(0.80), float(1.12), u.x)).clamp(0.01,0.8), rough:float(0.62), trans:float(0.42), sway:breeze(0.05) }), phase, terrain));
  }
  if(G.shrubs?.length){
    const B = Array.from({ length:5 }, ()=>sprig(rng)), by = B.map(()=>/** @type {any[]} */ ([])), core = new SphereGeometry(1, 20, 12), cores = []; for(const o of G.shrubs){
      const y = terrain.bedY(o.x,o.z)-0.05, h = o.h ?? o.r*0.95, n = Math.round(1250*o.r*o.r); cores.push({ x:o.x, y:y+h*0.42, z:o.z, e:[0,0,0], s:[o.r*0.88,h*0.52,o.r*0.88], ph:[0,0,0,0] });
      for(let i=0;i<n;i++){ const t = 1-1.35*(i+0.5)/n, a = i*2.39996, q = Math.sqrt(Math.max(0,1-t*t)), b = 1+0.07*Math.sin(a*2+o.x*3)+0.05*(rng()-0.5); by[i%5].push({ x:o.x+Math.cos(a)*q*o.r*b, y:y+h*0.44+t*h*0.56*b, z:o.z+Math.sin(a)*q*o.r*b, e:[0,rng()*TAU,0], tilt:[Math.sin(a)*q*0.9, -Math.cos(a)*q*0.9], s:0.125*(0.8+0.4*rng()), ph:life(rng, Math.max(0,t)) }); } }
    const ph = varying(attribute('aPh','vec4')), u = uv(); out.push(...outside([core], [cores], gMaterial({ interior:false, twoSided:false, albedo:vec3(0.018,0.024,0.010), rough:float(0.95) }), phase, terrain), ...outside(B, by, gMaterial({ interior:false, twoSided:true, albedo:mix(vec3(0.024,0.048,0.012), vec3(0.082,0.135,0.030), ph.w.mul(0.6).add(ph.z.mul(0.4))).mul(mix(float(0.75), float(1.1), u.y)).clamp(0.015,0.8), rough:float(0.78), ao:mix(float(0.55), float(1), ph.z).mul(mix(float(0.45), float(1), u.y)), trans:float(0.25), sway:breeze(0.015) }), phase, terrain));
  }
  if(G.lanterns?.length) out.push(...outside([lanternShape()], [G.lanterns.map((/** @type {any} */ o)=>({ x:o.x, z:o.z, y:terrain.bedY(o.x,o.z)-0.03*o.s, e:[0,o.yaw ?? 0,0], s:o.s, ph:[0,0,0,0] }))], granite(), phase, terrain));
  return out;
}

/** 沿岸线走一圈：先从池心往外找到岸，再贴着等距线一步步走，走回起点为止。碎边抹平了再走，不然石头会跟着锯齿乱转 @param {(x:number,z:number)=>number} edge @param {number} off 离岸线多远 @param {[number,number]} from */
export function rim(edge, off, from){
  const soft = (/** @type {number} */ x, /** @type {number} */ z) => { let s = edge(x,z)*2; for(let k=0;k<6;k++) s += edge(x+Math.cos(k*TAU/6)*0.45, z+Math.sin(k*TAU/6)*0.45); return s/8-off; }, ds = 0.06, out = []; let [x,z] = from; while(soft(x,z)<0 && z<40) z += 0.02;
  for(let k=0;k<4000;k++){ const e = 0.12, gx = soft(x+e,z)-soft(x-e,z), gz = soft(x,z+e)-soft(x,z-e), l = Math.hypot(gx,gz)||1, nx = gx/l, nz = gz/l, d = soft(x,z); x -= nx*d*0.6; z -= nz*d*0.6; out.push([x,z,nx,nz]); if(k>200 && Math.hypot(x-out[0][0], z-out[0][1])<ds*0.8) break; x += -nz*ds; z += nx*ds; }
  return out;
}
/** 压岸石：一块挨一块围着池边，长边顺着岸。大小成组，局部叠两层，接缝处塞小石；skip 的几段不放，草坡直接入水。画面和鱼的避让读同一份 @param {{ def:any, lib:any, terrain:any }} c */
export function curbOf({ def, lib, terrain }){
  const o = def.land.curb, rng = makeRng(def.seed*43+7), A = lib.models[o.a], base = rooted((A.lods.length ? A.lods : A.geos)[0]), G = [[0,0,0],[0,0,1.2],[0.10,-0.06,2.3],[-0.08,0.10,3.6],[Math.PI,0,0.5],[Math.PI,0.1,1.9]].map(([a,b,c])=>{ const g = coarse(rooted(base.clone().rotateX(a).rotateZ(b).rotateY(c)), o.tris ?? 7000), q = g.boundingBox; return g.scale(1/(q.max.x-q.min.x), 1/q.max.y, 1/(q.max.z-q.min.z)); }); for(const g of G) g.computeBoundingBox();
  const by = G.map(()=>/** @type {any[]} */ ([])), path = rim(def.land.edge, o.off ?? 0.10, o.from ?? [0,0]), step = 0.06, mix = (/** @type {number[]} */ r, k=rng()) => r[0]+(r[1]-r[0])*k; let at = 0, run = 0;
  /** back 往岸上退多少，sit 坐在多高的地方，bury 埋多深 @param {number} i @param {number} len @param {number} high @param {{ back:number, wide:number, sit?:number, bury?:number, turn?:number, d?:number }} q */
  const lay = (i, len, high, { back, wide, sit, bury=0.45, turn=0.24, d=0 }) => {
    const [x,z,nx,nz] = path[Math.max(0, Math.min(path.length-1, Math.round(i)))]; if(o.skip?.(x,z)) return; const px = x+nx*back, pz = z+nz*back, ph = life(rng);
    by[Math.floor(rng()*G.length)].push({ x:px, z:pz, d, y:(sit ?? Math.min(terrain.bedY(px,pz), o.top ?? 9))-high*bury, e:[(rng()-0.5)*0.16, Math.atan2(-nx,-nz)+(rng()-0.5)*turn+(rng()<0.5 ? Math.PI : 0), (rng()-0.5)*0.12], s:[len*1.04, high, wide], ph });
  };
  while(at<path.length-4){
    // 一两块大石后面跟两三块小的，再来一块大的：垒岸的人就是这么挑石头的。一样大的挨着放，远看像一串珠子
    const big = run<=0; if(big) run = 1+Math.floor(rng()*3.4); else run--;
    const len = big ? mix([o.len[0]+(o.len[1]-o.len[0])*0.55, o.len[1]]) : mix([o.len[0], o.len[0]+(o.len[1]-o.len[0])*0.35], rng()**1.5), n = len/step, mid = at+n/2, high = big ? mix([o.high[0]+(o.high[1]-o.high[0])*0.45, o.high[1]]) : mix([o.high[0], o.high[0]+(o.high[1]-o.high[0])*0.45]), wide = Math.min(len*(big ? 0.50+0.25*rng() : 0.75+0.35*rng()), 1.25); at += n*(rng()<0.10 ? 1.12 : 0.90);
    lay(mid, len, high, { back:(rng()-0.35)*(big ? 0.16 : 0.30), wide });
    if(big && rng()<(o.stack ?? 0)){ // 叠一层：退到大石后肩上，盖住它和旁边那块的接缝。底要埋进土里，悬着就穿帮
      const l2 = len*(0.55+0.30*rng()), h2 = high*(0.95+0.25*rng()), b = 0.32+0.14*rng(), [x,z,nx,nz] = path[Math.min(path.length-1, Math.round(mid+n*0.38))]; lay(mid+n*0.38, l2, h2, { back:b, wide:l2*(0.60+0.25*rng()), sit:Math.min(terrain.bedY(x+nx*b,z+nz*b), (o.top ?? 9)+0.06)+high*0.10, bury:0.42, turn:0.60, d:1 });
    }
    if(rng()<(o.chock ?? 0)){ const l3 = 0.24+0.34*rng(), i = Math.min(path.length-1, Math.round(at)), [x,z,nx,nz] = path[i], b = -0.34-0.22*rng(); lay(i, l3, l3*(0.55+0.3*rng()), { back:b, wide:l3*(0.7+0.3*rng()), sit:Math.max(terrain.bedY(x+nx*b,z+nz*b), (o.top ?? 9)-0.42), bury:0.40, turn:3 }); }      // 塞缝的小石，半浸在水里
  }
  return { G, by };
}
/** 压岸石的着色：四种灰里挑，朝上的一面有苔，泡着的部分带藻色 @param {any} A @param {any} o */
export function curbMat(A, o){
  const ph = varying(attribute('aPh','vec4')), c = aged(sunk(scanned(A, {}), o.sunk), { film:0.25, grime:0.5 }), tone = mix(mix(vec3(0.50,0.48,0.44), vec3(0.80,0.75,0.65), smoothstep(0.30,0.80,ph.z)), vec3(0.60,0.50,0.40), smoothstep(0.75,0.95,ph.w));
  const moss = smoothstep(0.25,0.85,varying(normalWorldGeometry.y)).mul(smoothstep(0.50,0.66,varying(noise3(positionGeometry.mul(vec3(3,3,3)).add(ph.x.mul(40)))).mul(0.6).add(noise3(positionGeometry.mul(17)).mul(0.4))));
  return gMaterial({ ...c, albedo:mix(c.albedo.mul(tone), vec3(0.085,0.115,0.032).mul(noise3(positionGeometry.mul(60)).mul(0.8).add(0.6)), moss.mul(0.75)).clamp(0.040,0.8), rough:mix(c.rough, float(0.9), moss), ao:mix(float(0.62), float(1), c.ao), twoSided:false });
}
