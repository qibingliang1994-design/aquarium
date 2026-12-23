/* ================================================================
 * 岸上的草木：草丛、阔叶草、蕨、落叶（缸外物件），鸢尾、香蒲和滩石（跨水线，缸内物件）
 * 全按离岸线的距离撒，岸边最密、越往外越疏；草丛贴着水边往水面上弯，岸线因此不是一条光溜溜的边
 * ================================================================ */
import { CylinderGeometry, Matrix4, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, clamp, float, fract, mix, positionGeometry, pow, smoothstep, uv, varying, vec3 } from 'three/tsl';
import { vnoise } from '../../../src/utils.js';
import { makeRng } from '../../../src/systems/random.js';
import { batch, bins } from '../batch.js';
import { HX, HZ, WY } from '../dims.js';
import { gMaterial, scanned } from '../gbuffer.js';
import { DYN_LAYER } from '../lamps.js';
import { aged, noise3, rooted, sunk } from '../build/kit.js';
import { coarse } from './coarse.js';
import { curbMat, curbOf } from './garden.js';
import { blade, breeze, leaf, outside, phase, pose, strew } from './scatter.js';

const TAU = Math.PI*2, tall = g => { const r = rooted(g), k = 1/r.boundingBox.max.y; r.scale(k,k,k); r.computeBoundingBox(); return r; };
/** 离石头多远：负 = 压在石头底下 */
const rocksAway = def => (x, z, gap=0) => def.rocks.every(o=>Math.hypot(o.x-x, o.z-z)>(o.r ?? 0.2)*0.92+gap);

/** 一丛草：叶片从中心散开，uv.x 的整数位记这片是青的还是枯的 */
function tuft(rng, { n, w, spread, lean, bend, dead, seg=6 }){
  const parts = []; for(let i=0;i<n;i++){
    const g = blade(rng, { w:w*(0.7+0.6*rng()), bend:bend*(0.5+rng()), n:seg }), T = g.attributes.uv, old = rng()<dead ? 1 : 0; for(let k=0;k<T.count;k++) T.setX(k, old+0.02+T.getX(k)*0.96);
    const a = rng()*TAU, r = Math.sqrt(rng())*spread, h = 0.55+0.45*rng(); parts.push(g.applyMatrix4(new Matrix4().makeScale(h,h,h)).applyMatrix4(new Matrix4().makeRotationZ(-lean*(0.3+0.9*rng()))).applyMatrix4(new Matrix4().makeRotationY(a)).applyMatrix4(new Matrix4().makeTranslation(Math.cos(a)*r, 0, -Math.sin(a)*r)));
  }
  const g = mergeGeometries(parts); g.computeBoundingBox(); return g;
}
/** 香蒲的花葶：高 1 的细秆，顶上一截褐色蒲棒，再探出一根细尖。uv.x 的整数位 1 = 蒲棒 */
function cattail(rng){
  const top = 0.80+0.05*rng(), len = 0.13+0.04*rng(), parts = [[0,top+0.01,0.0055,0.0045,0], [top,top+len,0.0165,0.0150,1], [top+len,1.04,0.0035,0.0015,0]].map(([y0,y1,r0,r1,k])=>{
    const g = new CylinderGeometry(r1, r0, y1-y0, 7, 3, false).translate(0,(y0+y1)/2,0), T = g.attributes.uv; for(let i=0;i<T.count;i++) T.setX(i, k+0.02+T.getX(i)*0.96); return g;
  });
  const g = mergeGeometries(parts); g.computeBoundingBox(); return g;
}
/** 草叶着色：根部黄白、往上转绿，叶尖微枯；枯叶是稻草色 */
function grassMat({ lo, hi, interior=false, amp=0.05, dry=[0.30,0.235,0.11] }){
  const ph = varying(attribute('aPh','vec4')), u = uv(), x = fract(u.x), old = smoothstep(0.98, 1.0, u.x), rib = smoothstep(0.0, 0.22, x.sub(0.5).abs()), fleck = noise3(vec3(x.mul(3), u.y.mul(24), ph.x.mul(90)));
  const green = mix(vec3(...lo), vec3(...hi), smoothstep(0.05, 0.8, u.y)).mul(mix(vec3(0.78,0.86,0.80), vec3(1.22,1.10,0.86), ph.z)), tip = mix(green, vec3(...dry), smoothstep(0.86, 1.0, u.y).mul(ph.w.mul(0.7)));
  return gMaterial({ interior, twoSided:true, albedo:mix(tip, vec3(...dry).mul(mix(float(0.55), float(1.1), u.y)), old).mul(fleck.mul(0.3).add(0.85)).clamp(0.02,0.8), rough:mix(float(0.62), float(0.40), u.y).mul(fleck.mul(0.4).add(0.8)), ao:smoothstep(-0.1, 0.45, positionGeometry.y).mul(0.65).add(0.35), trans:mix(float(0.35), float(0.75), rib), sway:breeze(amp) });
}
/** 扫描的阔叶草：高归一，色调随高度变 */
function leafMat(A, { tint, young, amp=0.03 }){
  const s = scanned(A), ph = varying(attribute('aPh','vec4')), up = varying(clamp(positionGeometry.y,0,1));
  return gMaterial({ interior:false, twoSided:true, albedo:clamp(s.albedo.mul(mix(vec3(...tint), vec3(...young), pow(up,float(1.6)))).mul(mix(vec3(0.82,0.90,0.92), vec3(1.16,1.06,0.90), ph.z)), 0.02, 0.8), alpha:s.alpha, normal:s.normal, rough:s.rough.mul(0.8).add(0.12).clamp(0.25,0.95), ao:s.ao, cavity:s.third, trans:mix(float(0.75), float(0.10), smoothstep(0.12,0.75,s.third)), sway:breeze(amp) });
}
const life = (rng, amp=1) => [rng(), amp*(0.7+0.6*rng()), rng(), rng()];

/** 岸上的一切 @param {{ def:any, lib:any, terrain:any }} c */
export function shoreline({ def, lib, terrain }){
  const { edge, area, grass=[], herbs=[], litter } = def.land, away = rocksAway(def), out = [], y = (x, z, sink) => terrain.bedY(x,z)-sink;
  for(const [i,r] of grass.entries()){
    const rng = makeRng(def.seed*7+i*131), G = Array.from({ length:7 }, ()=>tuft(rng, { n:r.blades ?? 13, w:r.w ?? 0.020, spread:r.spread ?? 0.16, lean:r.lean ?? 0.45, bend:r.bend ?? 0.55, dead:r.dead ?? 0.12, seg:r.seg })), by = G.map(()=>/** @type {any[]} */ ([]));
    const keep = (x, z, d) => { const m = vnoise(x*1.15+i*9+20, z*1.15+7)*0.65+vnoise(x*3.4, z*3.4+i*5)*0.35, near = Math.exp(-Math.max(0,d-0.05)/(r.fade ?? 1.2)); return Math.max(0, Math.min(1, (m-(r.gap ?? 0.42))*4))*(0.18+0.82*near)*(1-(r.beach ?? 0.85)*(def.land.beach?.(x,z) ?? 0)*(d<0.75 ? 1 : 0)); };
    for(const o of strew({ rng, edge, area:r.area ?? area, n:r.n, band:r.band ?? [0.0,4.5], keep, clear:(x,z)=>away(x,z,-0.04) })){
      const s = (r.h[0]+(r.h[1]-r.h[0])*rng()**1.5)*(o.d<0.35 ? 1.12 : 1); const yaw = rng()*TAU; let tx = (rng()-0.5)*0.2, tz = (rng()-0.5)*0.2;
      if(o.d<0.30){ const e = 0.06, gx = edge(o.x+e,o.z)-edge(o.x-e,o.z), gz = edge(o.x,o.z+e)-edge(o.x,o.z-e), l = Math.hypot(gx,gz)||1, k = 0.42*(1-o.d/0.30); tz += k*gx/l; tx -= k*gz/l;  }      // 贴着水边的往水面上倒
      by[Math.floor(rng()*7)].push({ ...o, y:y(o.x,o.z,0.012), e:[0,yaw,0], tilt:[tx,tz], s:[s*(0.9+0.3*rng()), s, s*(0.9+0.3*rng())], ph:life(rng) });
    }
    out.push(...outside(G, by, grassMat({ lo:r.lo ?? [0.075,0.085,0.026], hi:r.hi ?? [0.100,0.175,0.034], amp:r.amp ?? 0.05 }), phase, terrain, !r.still));
  }
  for(const [i,r] of herbs.entries()){
    const rng = makeRng(def.seed*11+i*97), A = lib.models[r.a], G = A.geos.map(tall), by = G.map(()=>/** @type {any[]} */ ([])), put = (x, z, s) => by[Math.floor(rng()*G.length)].push({ x, z, y:y(x,z,(r.sink ?? 0.05)*s), e:[(rng()-0.5)*0.24, rng()*TAU, (rng()-0.5)*0.24], lean:r.lay ?? 0, s, ph:life(rng) }), size = () => r.h[0]+(r.h[1]-r.h[0])*rng()**1.4;
    for(const [x,z,k=1] of r.at ?? []) put(x, z, size()*k);
    if(r.n) for(const o of strew({ rng, edge, area:r.area ?? area, n:r.n, band:r.band ?? [0.10,3.5], keep:(x,z,d)=>Math.max(0, Math.min(1, (vnoise(x*0.95+i*17, z*0.95+31)-(r.gap ?? 0.45))*5))*(0.25+0.75*Math.exp(-d/(r.fade ?? 1.3))), clear:(x,z)=>away(x,z,0.02) })) put(o.x, o.z, size());
    out.push(...outside(G, by, leafMat(A, r), phase, terrain, !r.still));
  }
  if(litter){
    const rng = makeRng(def.seed*13+5), G = Array.from({ length:6 }, ()=>leaf(rng)), land = G.map(()=>/** @type {any[]} */ ([])), pond = G.map(()=>/** @type {any[]} */ ([])), size = () => 0.075+0.115*rng()**1.4;
    for(const o of strew({ rng, edge, area, n:litter.n, band:[0.06,5], keep:(x,z)=>0.10+0.90*vnoise(x*1.1+3, z*1.1+50)**2, clear:(x,z)=>away(x,z,0) })) land[Math.floor(rng()*6)].push({ ...o, y:y(o.x,o.z,-0.012), e:[(rng()-0.5)*0.34, rng()*TAU, (rng()-0.5)*0.34], lean:1, s:size(), ph:life(rng) });
    for(const o of strew({ rng, edge, area, n:litter.afloat ?? 0, band:[-2.4,-0.12], keep:(x,z,d)=>0.10+0.9*Math.exp(d/0.4) })) pond[Math.floor(rng()*6)].push({ ...o, y:WY+0.003, e:[(rng()-0.5)*0.06, rng()*TAU, (rng()-0.5)*0.06], s:size()*1.1, ph:life(rng) });
    const ph = varying(attribute('aPh','vec4')), u = uv(), mid = smoothstep(0.045, 0.0, u.x.sub(0.5).abs()), side = smoothstep(0.10, 0.0, fract(u.y.mul(7).sub(u.x.sub(0.5).abs().mul(3))).sub(0.5).abs()), n = noise3(positionGeometry.mul(14).add(ph.x.mul(60)));
    const c = mix(mix(vec3(0.165,0.080,0.034), vec3(0.33,0.215,0.080), ph.z.mul(ph.z)), vec3(0.085,0.046,0.026), ph.w.mul(0.85).add(n.sub(0.5).mul(0.5)).clamp(0,1)), mat = gMaterial({ interior:false, twoSided:true, albedo:mix(c, vec3(0.36,0.27,0.14), mid.max(side.mul(0.35)).mul(0.4)).mul(n.mul(0.4).add(0.8)).clamp(0.02,0.8), rough:float(0.62), trans:float(0.35) });
    out.push(...outside(G, land, mat, phase, terrain), ...outside(G, pond, mat, phase, null));
  }
  return out;
}
/** 石子的几何与摆位；画面和鱼的避让读同一份 @param {{ def:any, lib:any, terrain:any }} c */
export function shingleOf({ def, lib, terrain }, shingle=def.land.shingle){
  const thin = shingle.thin ?? (()=>1);
  const { edge } = def.land, away = rocksAway(def), rng = makeRng(def.seed*23+9+(shingle.where ? 5 : 0)), A = lib.models[shingle.a], [near, far] = shingle.tris ?? [0,150], big = (A.lods.length ? A.lods : A.geos).map(rooted).map((/** @type {any} */ g)=>near ? coarse(g, near) : g), G = [...big, ...big.map((/** @type {any} */ g)=>coarse(g, far))], by = G.map(()=>/** @type {any[]} */ ([])), high = G.map(g=>g.boundingBox.max.y);
  for(const o of strew({ rng, edge, n:shingle.n, band:shingle.band, area:[-HX+0.05,HX-0.05,-HZ+0.05,HZ-0.05], keep:shingle.where ?? ((x,z,d)=>(0.14+0.86*(def.land.beach?.(x,z) ?? 0))*(d>-0.25 ? 1 : (shingle.deep ?? 0.16)+(1-(shingle.deep ?? 0.16))*Math.exp(-(((d+0.25)/0.45)**2)))*Math.min(1, 0.2+1.6*vnoise(x*2.3+8, z*2.3))*thin(x,z)), clear:(x,z)=>away(x,z,-0.05) })){
    const v = Math.floor(rng()*big.length), s = shingle.s[0]+(shingle.s[1]-shingle.s[0])*rng()**3, k = s<(shingle.small ?? 0.48) ? v+big.length : v; by[k].push({ ...o, k, y:terrain.bedY(o.x,o.z)-high[k]*s*(0.22+0.25*rng()), e:[(rng()-0.5)*(shingle.tip ?? 0.5), rng()*TAU, (rng()-0.5)*(shingle.tip ?? 0.5)], lean:0.9, s, ph:life(rng) });
  }
  return { G, by };
}
/** 验收按整条鱼最粗处的直筒量，比求解用的一串球略胖：再让出半厘米 */
const SPARE = 0.02;
/** 鱼能贴多近：水底连同石子的高度，再按鱼身的半粗 round 滚一遍圆球。陡岸和石子棱上只看正下方的高度会蹭到 @param {{ def:any, lib:any, terrain:any }} c */
export function swimFloor({ def, lib, terrain }, round=0.16, step=0.045){
  const nx = Math.ceil(HX*2/step)+1, nz = Math.ceil(HZ*2/step)+1, h = new Float32Array(nx*nz), out = new Float32Array(nx*nz), K = Math.ceil(round/step), v = new Vector3(); for(let j=0;j<nz;j++) for(let i=0;i<nx;i++) h[j*nx+i] = terrain.bedY(-HX+i*step, -HZ+j*step);
  for(const one of [def.land.shingle, def.land.cobble, def.land.curb]){ if(!one) continue; const { G, by } = one===def.land.curb ? curbOf({ def, lib, terrain }) : shingleOf({ def, lib, terrain }, one); by.forEach((l,k)=>{ const P = G[k].attributes.position; for(const o of l){ if(o.d>0) continue; const m = pose(o, terrain); for(let t=0;t<P.count;t+=2){ v.fromBufferAttribute(P,t).applyMatrix4(m); const i = Math.round((v.x+HX)/step), j = Math.round((v.z+HZ)/step); if(i>=0 && j>=0 && i<nx && j<nz) h[j*nx+i] = Math.max(h[j*nx+i], v.y); } } }); }
  const ball = []; for(let b=-K;b<=K;b++) for(let a=-K;a<=K;a++){ const d = Math.hypot(a,b)*step; if(d<=round) ball.push([a,b,Math.sqrt(round*round-d*d)-round]); }
  for(let j=0;j<nz;j++) for(let i=0;i<nx;i++){ let m = -1e9; for(const [a,b,y] of ball){ const x = i+a, z = j+b; if(x>=0 && z>=0 && x<nx && z<nz) m = Math.max(m, h[z*nx+x]+y); } out[j*nx+i] = m+SPARE; }
  return (x, z) => { const u = Math.min(nx-1.001, Math.max(0,(x+HX)/step)), w = Math.min(nz-1.001, Math.max(0,(z+HZ)/step)), i = u|0, j = w|0, a = u-i, b = w-j, o = j*nx+i; return (out[o]*(1-a)+out[o+1]*a)*(1-b)+(out[o+nx]*(1-a)+out[o+nx+1]*a)*b; };
}
/** 跨水线的：鸢尾丛、香蒲和滩石 @param {{ def:any, lib:any, terrain:any, group:any }} c */
export function margin({ def, lib, terrain, group }){
  const { iris=[], reeds=[] } = def.land, away = rocksAway(def), put = (b, name, layer) => { if(!b) return; const m = b.mesh; m.matrixAutoUpdate = false; m.name = name; if(layer) m.layers.set(layer); group.add(m); };
  if(iris.length){
    const rng = makeRng(def.seed*19+2), G = Array.from({ length:6 }, ()=>tuft(rng, { n:9, w:0.021, spread:0.055, lean:0.20, bend:0.26, dead:0.10 })), by = G.map(()=>/** @type {any[]} */ ([]));
    for(const [x0,z0,r,n,h] of iris) for(let i=0;i<n;i++){ const a = rng()*TAU, d = Math.sqrt(rng())*r, x = x0+Math.cos(a)*d, z = z0+Math.sin(a)*d; if(!away(x,z,-0.05)) continue; by[i%6].push({ x, z, y:terrain.bedY(x,z)-0.03, e:[(rng()-0.5)*0.24, rng()*TAU, (rng()-0.5)*0.24], s:h*(0.7+0.45*rng()), ph:life(rng) }); }
    put(batch(G, by, grassMat({ lo:[0.090,0.105,0.045], hi:[0.095,0.165,0.052], interior:true, amp:0.030 }), phase, o=>pose(o)), 'plant', DYN_LAYER);
  }
  if(reeds.length){
    const rng = makeRng(def.seed*29+4), leafy = Array.from({ length:5 }, ()=>tuft(rng, { n:6, w:0.013, spread:0.030, lean:0.10, bend:0.20, dead:0.16 })), spike = Array.from({ length:4 }, ()=>cattail(rng)), a = leafy.map(()=>/** @type {any[]} */ ([])), b = spike.map(()=>/** @type {any[]} */ ([]));
    for(const [x0,z0,r,n,h] of reeds) for(let i=0;i<n;i++){
      const t = rng()*TAU, d = Math.sqrt(rng())*r, x = x0+Math.cos(t)*d, z = z0+Math.sin(t)*d; if(!away(x,z,-0.05)) continue; const o = { x, z, y:terrain.bedY(x,z)-0.03, e:[(rng()-0.5)*0.16, rng()*TAU, (rng()-0.5)*0.16], s:h*(0.75+0.35*rng()), ph:life(rng) };
      a[i%5].push(o); if(rng()<0.42) b[i%4].push({ ...o, e:[(rng()-0.5)*0.12, rng()*TAU, (rng()-0.5)*0.12], s:o.s*(0.86+0.22*rng()) });
    }
    put(batch(leafy, a, grassMat({ lo:[0.095,0.110,0.050], hi:[0.110,0.175,0.066], interior:true, amp:0.045 }), phase, o=>pose(o)), 'plant', DYN_LAYER);
    const k = uv().x.floor(), ph = varying(attribute('aPh','vec4')), n = noise3(positionGeometry.mul(vec3(90,60,90)).add(ph.x.mul(50)));
    put(batch(spike, b, gMaterial({ albedo:mix(vec3(0.135,0.165,0.060), mix(vec3(0.090,0.042,0.018), vec3(0.150,0.078,0.034), ph.z), smoothstep(0.5,1.0,k)).mul(n.mul(0.5).add(0.75)), rough:mix(float(0.55), float(0.92), smoothstep(0.5,1.0,k)), sway:breeze(0.045) }), phase, o=>pose(o)), 'plant', DYN_LAYER);
  }
  if(def.land.curb){ const { G, by } = curbOf({ def, lib, terrain }), cut = bins(G, by, HX, HZ, 6, 4); put(batch(cut.variants, cut.by, curbMat(lib.models[def.land.curb.a], def.land.curb), phase, o=>pose(o)), 'pebble'); }
  for(const shingle of [def.land.shingle, def.land.cobble]){
    if(!shingle) continue; const A = lib.models[shingle.a], { G, by } = shingleOf({ def, lib, terrain }, shingle), cut = bins(G, by, HX, HZ, Math.round(HX*0.4), 3);
    const ph = varying(attribute('aPh','vec4')), c = aged(sunk(scanned(A, { tint:vec3(...(shingle.tint ?? [1,1,1])) }), shingle.sunk), { film:0.25, grime:0.45 }); put(batch(cut.variants, cut.by, gMaterial({ ...c, albedo:c.albedo.mul(mix(vec3(0.62,0.60,0.58), vec3(1.30,1.22,1.06), ph.z)).clamp(0.02,0.8), twoSided:false }), phase, o=>pose(o, terrain)), 'pebble');
  }
}
