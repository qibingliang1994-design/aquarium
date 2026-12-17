/* 屏幕点 → 缸内：视线先按斯涅尔折进水里再求交，点到的才是眼睛看见的那件东西 */
import { HD, HW, HX, HZ, IOR, WY } from './dims.js';
import { entryPane } from './optics.js';

const AXIS = { 1:[2,1,HD], 2:[0,1,HW], 3:[0,-1,HW], 4:[1,1,WY] };
/** @param {number[]} cam @param {number[]} dir 单位向量 @returns {{ o:number[], d:number[] }|null} 水里的射线；没碰到水体返回 null */
export function waterRay(cam, dir){
  const p = entryPane(cam, dir); if(p===5) return { o:[...cam], d:[...dir] };
  const f = AXIS[p]; if(!f) return null;
  const [ax, s, pl] = f, t = (s*pl-cam[ax])/dir[ax], c = -dir[ax]*s, e = 1/IOR, k = e*c-Math.sqrt(1-e*e*(1-c*c));
  return { o:cam.map((v,i)=>v+dir[i]*t), d:dir.map((v,i)=>v*e+(i===ax ? s*k : 0)) };
}
/** 射线与水平面 y = h 的交点（x, z），不相交返回 null */
export function onPlane({ o, d }, h){ if(Math.abs(d[1])<1e-4) return null; const t = (h-o[1])/d[1]; return t>0 ? [o[0]+d[0]*t, o[2]+d[2]*t] : null; }
/** 射线落到底床上的点：步进再二分 @param {(x:number,z:number)=>number} bedY */
export function onBed({ o, d }, bedY){
  let a = 0; for(let t=0.02;t<8;t+=0.02){
    const x = o[0]+d[0]*t, y = o[1]+d[1]*t, z = o[2]+d[2]*t; if(Math.abs(x)>HX || Math.abs(z)>HZ+0.04) { if(t>0.1) return null; a = t; continue; }
    if(y<bedY(x,z)){ let b = t; for(let i=0;i<12;i++){ const m = (a+b)/2; if(o[1]+d[1]*m<bedY(o[0]+d[0]*m, o[2]+d[2]*m)) b = m; else a = m; } return [o[0]+d[0]*b, o[2]+d[2]*b]; } a = t;
  }
  return null;
}
