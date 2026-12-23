/* ================================================================
 * 白水：水又浅又急的地方、绕过露石的两侧、漫过暗石的背后，空气被卷进去，翻出白沫，再被水带着往下游拖成条，边漂边散
 *   在流速图上算一遍就定下来，水面着色时只查图；沫子的花纹跟着碎波一起漂，见 riffle.js
 * 纯计算，单测直接跑
 * ================================================================ */
import { Vector3 } from 'three';
import { vnoise } from '../../../src/utils.js';

const clamp = (v, a=0, b=1) => v<a ? a : v>b ? b : v, step = (a, b, v) => { const t = clamp((v-a)/(b-a)); return t*t*(3-2*t); }, hill = (/** @type {number} */ v, /** @type {number} */ c, /** @type {number} */ w) => Math.exp(-(((v-c)/w)**2));
/** 沫子散掉的快慢（秒）；往上游找多久 */
const FADE = 0.75, BACK = 2.4;

/** 把白沫写进流速图的第 4 个数（原来那个数并进第 3 个），原地改
 * @param {import('./current.js').Current} current @param {{ depth:(x:number,z:number)=>number, drowned:import('./current.js').Stone[], HX:number, HZ:number, amount?:number }} o drowned 离水面不到一掌、水从上面漫过去的石头 */
export function aerate(current, { depth, drowned, HX, HZ, amount=1 }){
  const { nx, nz, data, at, stones } = current, N = nx*nz, src = new Float32Array(N), q = new Vector3(), X = (/** @type {number} */ i) => -HX+(i+0.5)*HX*2/nx, Z = (/** @type {number} */ j) => -HZ+(j+0.5)*HZ*2/nz;
  const over = drowned.map(o=>{ at(o.x, o.z, q); const u = q.length(); return { ...o, u, fx:u>1e-3 ? q.x/u : 1, fz:u>1e-3 ? q.z/u : 0 }; });
  for(let j=0;j<nz;j++) for(let i=0;i<nx;i++){
    const o = j*nx+i, x = X(i), z = Z(j), u = Math.hypot(data[o*4], data[o*4+1]); if(u<0.02) continue; const d = depth(x,z);
    // 急滩：一道一道的，不是整片白
    let s = 0.80*step(0.72,0.34,d)*step(0.42,0.80,u)*step(0.40,0.66, 0.60*vnoise(x*1.3+3, z*2.9+8)+0.40*vnoise(x*3.1, z*6.3+2));
    for(const h of stones){ const vx = x-h.x, vz = z-h.z; if(Math.abs(vx)+Math.abs(vz)>h.r*3+0.6) continue; const a = vx*h.fx+vz*h.fz, b = Math.abs(vx*h.fz-vz*h.fx), k = step(0.25,0.75,h.u); s = Math.max(s, 0.85*k*hill(b, h.r*1.02, 0.07+0.09*h.r)*step(-0.5*h.r,0.1*h.r,a)*step(1.5*h.r,0.7*h.r,a), 0.45*k*hill(a, h.r*1.12, 0.10+0.16*h.r)*step(1.05*h.r,0.6*h.r,b)); }
    for(const h of over){ const vx = x-h.x, vz = z-h.z, a = vx*h.fx+vz*h.fz, b = Math.abs(vx*h.fz-vz*h.fx); if(a<-h.r || a>h.r*2+0.4 || b>h.r*1.4) continue; s = Math.max(s, step(0.35,0.8,h.u)*step(-0.1,0.25,a)*step(h.r*1.6+0.3,h.r*0.6,a)*step(h.r*1.25,h.r*0.6,b)); }
    src[o] = s;
  }
  const cell = (/** @type {number} */ x, /** @type {number} */ z) => { const a = Math.round((x+HX)/(HX*2)*nx-0.5), b = Math.round((z+HZ)/(HZ*2)*nz-0.5); return a<0||b<0||a>=nx||b>=nz ? -1 : b*nx+a; };
  for(let j=0;j<nz;j++) for(let i=0;i<nx;i++){
    const o = j*nx+i; data[o*4+2] = clamp(data[o*4+2]+0.36*Math.min(data[o*4+3],2)); let x = X(i), z = Z(j), w = 0;
    if(Math.hypot(data[o*4], data[o*4+1])>0.02) for(let t=0;t<BACK;t+=0.06){ const c = cell(x,z); if(c<0) break; w = Math.max(w, src[c]*Math.exp(-t/FADE)); const vx = data[c*4], vz = data[c*4+1]; if(Math.abs(vx)+Math.abs(vz)<0.02) break; x -= vx*0.06; z -= vz*0.06; }
    data[o*4+3] = clamp(w*0.62*amount); data[o*4+2] = clamp(data[o*4+2]+0.65*w);
  }
  return current;
}
