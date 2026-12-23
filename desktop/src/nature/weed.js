/* ================================================================
 * 河里的长水草：根扎在卵石缝里，叶带贴着河床顺流铺开，像梳过的头发
 * 摆动是从根往梢传的波，水快的地方传得快；整丛再慢慢左右扫。只在画面里动，不挡鱼
 * ================================================================ */
import { Vector3 } from 'three';
import { attribute, float, floor, fract, mix, pow, sin, smoothstep, uv, varying, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from '../../../src/systems/random.js';
import { vnoise } from '../../../src/utils.js';
import { batch } from '../batch.js';
import { noise3 } from '../build/kit.js';
import { HX, HZ, WY } from '../dims.js';
import { F } from '../frame.js';
import { gMaterial } from '../gbuffer.js';
import { DYN_LAYER } from '../lamps.js';
import { mesh, phase, pose, strew } from './scatter.js';

/** 沿一条叶带有几个波 */
const WAVES = 1.25;
/** 一条叶带：从根往上拱一点，随即顺着 +x 铺开，长 1。uv.x 的整数位是第几条 @param {() => number} rng @param {number} k @param {{ w:number, rise:number, fan:number }} o */
function ribbon(rng, k, { w, rise, fan }, n=13){
  const p = [], t = [], id = [], len = 0.55+0.45*rng(), top = rise*(0.35+0.9*rng()), a = (rng()-0.5)*fan, x0 = (rng()-0.5)*0.07, z0 = (rng()-0.5)*0.09, curl = (rng()-0.5)*0.10, tw = (rng()-0.5)*1.1;
  for(let i=0;i<=n;i++){
    const u = i/n, x = x0+u*len*Math.cos(a), z = z0+u*len*Math.sin(a)*(1-0.45*u)+curl*Math.sin(u*4), y = top*(1-Math.exp(-6*u))*(1-0.55*u*u)+0.012*Math.sin(u*9+k), h = w*(0.55+0.6*Math.min(1,u*5))*(1-u**5)*(0.8+0.4*rng()), c = Math.cos(tw*u), s = Math.sin(tw*u);
    for(const q of [-1,1]){ p.push(x, y+q*h*s, z+q*h*c); t.push(k+0.5+q*0.48, u); } if(i<n){ const o = i*2; id.push(o,o+1,o+2,o+1,o+3,o+2); }
  }
  return mesh(p, null, t, id);
}
const clump = (/** @type {() => number} */ rng, /** @type {{ n:number, w:number, rise:number, fan:number }} */ o) => { const g = mergeGeometries(Array.from({ length:o.n }, (_,k)=>ribbon(rng, k, o))); g.computeBoundingBox(); return g; };

/** 撒草丛：只种在够深、下游几处都不压石头、不顶出水面的地方，朝向取当地的流向 @param {{ def:any, terrain:any, current:import('./current.js').Current }} c */
export function weedSpots({ def, terrain, current }){
  const { edge, weed } = def.land, rng = makeRng(def.seed*31+11), q = new Vector3(), clear = (/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ gap) => def.rocks.every((/** @type {any} */ o)=>Math.hypot(o.x-x, o.z-z)>(o.r ?? 0.2)+gap), out = [];
  for(const o of strew({ rng, edge, n:weed.n, band:[-9,-0.5], area:[-HX+0.3,HX-0.3,-HZ+0.3,HZ-0.3], keep:(/** @type {number} */ x, /** @type {number} */ z)=>weed.where(x,z), clear:(/** @type {number} */ x, /** @type {number} */ z)=>clear(x,z,0.04) })){
    const s = weed.len[0]+(weed.len[1]-weed.len[0])*rng()**1.2; let x = o.x, z = o.z, fx = 0, fz = 0, ok = true; const y0 = terrain.bedY(x,z);
    for(let k=1;k<=4;k++){ current.at(x, z, q); const u = q.length(); if(u<0.05){ ok = false; break; } x += q.x/u*s*0.24; z += q.z/u*s*0.24; if(k<=3){ fx += q.x; fz += q.z; } if(WY-terrain.bedY(x,z)<0.42 || !clear(x,z,0.05)){ ok = false; break; } }
    if(!ok) continue; const pitch = Math.atan2(terrain.bedY(x,z)-y0, s*0.96); if(Math.abs(pitch)>0.32) continue;
    const u = Math.hypot(fx,fz)/3; out.push({ x:o.x, z:o.z, y:y0-0.02, e:[0, Math.atan2(-fz,fx), pitch], s, ph:[(((o.x*WAVES/1.5+0.28*rng())%1)+1)%1, 0.75+0.5*rng(), vnoise(o.x*0.45+3, o.z*0.6)*0.8+0.2*rng(), Math.max(0.15,u)/s] });      // 相位按上下游排：波接着波传过整片草
  }
  return out;
}
/** @param {{ def:any, terrain:any, current:import('./current.js').Current }} c */
export function buildWeed({ def, terrain, current }){
  const { weed } = def.land, rng = makeRng(def.seed*37+3), G = Array.from({ length:6 }, ()=>clump(rng, { n:weed.blades ?? 17, w:weed.w ?? 0.0085, rise:weed.rise ?? 0.17, fan:0.42 })), by = G.map(()=>/** @type {any[]} */ ([]));
  for(const o of weedSpots({ def, terrain, current })) by[Math.floor(rng()*G.length)].push(o);
  const ph = varying(attribute('aPh','vec4')), t = uv(), k = varying(floor(t.x)), v = t.y, x = fract(t.x), rib = smoothstep(0.0, 0.16, x.sub(0.5).abs()), fleck = noise3(vec3(k.mul(3.1).add(ph.x.mul(40)), v.mul(16), ph.z.mul(30))), own = fract(k.mul(0.618).add(ph.z));
  const green = mix(vec3(0.050,0.072,0.020), vec3(0.090,0.150,0.030), smoothstep(0.05,0.75,v)).mul(mix(vec3(0.80,0.88,0.80), vec3(1.30,1.12,0.85), own)), worn = mix(green, vec3(0.120,0.095,0.040), smoothstep(0.55,1.0,v.add(fleck.sub(0.5).mul(0.7))).mul(own.mul(0.55)));
  const wave = (/** @type {any} */ time) => {
    const a = attribute('aPh','vec4'), w = uv(), i = floor(w.x), u = w.y, amp = a.y.mul(F.flow), run = u.mul(WAVES*6.2832).sub(time.mul(a.w).mul(WAVES*6.2832)).add(a.x.mul(6.2832)).add(i.mul(0.22)), sweep = sin(time.mul(0.42).add(a.z.mul(8))).mul(0.6).add(sin(time.mul(0.97).add(a.z.mul(13))).mul(0.4));
    const side = pow(u,float(1.15)).mul(sin(run)).mul(0.042).add(pow(u,float(1.5)).mul(sweep).mul(0.080)), up = u.mul(sin(run.mul(0.83).add(1.7))).mul(0.013); return vec3(0, up, side).mul(amp);
  };
  const mat = gMaterial({ interior:true, twoSided:true, albedo:worn.mul(fleck.mul(0.35).add(0.82)).clamp(0.02,0.8), rough:mix(float(0.50), float(0.36), v), ao:smoothstep(-0.12,0.35,v).mul(0.6).add(0.4), trans:mix(float(0.45), float(0.80), rib), sway:wave });
  const b = batch(G, by, mat, phase, (/** @type {any} */ o)=>pose(o)); if(!b) return []; const m = b.mesh; m.matrixAutoUpdate = false; m.name = 'plant'; m.layers.set(DYN_LAYER); return [m];
}
