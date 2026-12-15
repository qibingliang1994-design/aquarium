// @ts-check
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, rrange, fbm3, vnoise3, sstep, clamp } from '../../utils.js';
import { marchPositions } from './implicit.js';

/* ================================================================
 * 礁拱几何（Node 可测）：两条粗细不一的礁柱托着一道厚顶，中间是鱼能穿过去的洞，侧旁偶有小窗
 * 场按局部单位写：x 跨度约 ±0.46，y 0（砂面）~ 0.5，z 进深 ±0.24；柱脚埋进砂下 0.1
 * ================================================================ */

const RES=48, SX=0.54, SY=0.36, SZ=0.32, CY=0.23;

/** @param {number} seed @returns {{ geometry:THREE.BufferGeometry, obstacles:{c:THREE.Vector3, r:number}[], gap:{ c:THREE.Vector3, w:number, h:number } }} gap 洞口中心与净宽净高 */
export function reefArchGeo(seed){
  const rng=makeRng(seed*13+29), o=(seed%883)*0.47;
  const gx=rrange(rng,-0.05,0.05), side=rng()<0.5 ? -1 : 1;                         // 洞偏一点；side = 粗的那条腿
  const w=rrange(rng,0.17,0.2), h=rrange(rng,0.25,0.29);                             // 洞：半宽、拱顶高
  const top=h+rrange(rng,0.12,0.15), bow=rrange(rng,-0.05,0.05);
  const legs=[-1,1].map(s=>({ x:gx+s*(w+(s===side ? 0.15 : 0.115)), r:s===side ? 0.165 : 0.12, z:rrange(rng,-0.03,0.03) }));
  const win={ x:legs[side<0 ? 0 : 1].x+rrange(rng,-0.02,0.02), y:rrange(rng,0.17,0.24), r:rrange(rng,0.034,0.048), a:rrange(rng,-0.5,0.5) };
  const smax=(/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ k)=>{ const q=Math.max(0, k-Math.abs(a-b))/k; return Math.max(a, b)+q*q*k*0.25; };
  /** 局部坐标下的场 */
  const F=(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z)=>{
    // 厚顶：两头略垂的扁梁
    const bx=clamp(x, legs[0].x, legs[1].x), by=top-0.06-0.55*(bx-gx)**2, dy=(y-by)/0.8, dz=(z-bow*Math.cos(bx*5))/1.35;
    let d=0.112-Math.hypot(x-bx, dy, dz);
    for(const l of legs){                                                              // 柱：脚粗腰细
      const r=l.r*(0.92+0.5*Math.max(0, (0.1-y)/0.2)**1.5);
      d=smax(d, r-Math.hypot(x-l.x, (z-l.z)/1.15, Math.max(0, y-top+0.06)*1.2), 0.1);
    }
    if(d<-0.16 || d>0.2) return d<0 ? d : Math.min(d, (Math.hypot((x-gx)/w, Math.max(0, y-(h-w*0.8))/(w*0.8))-1.1)*w, y+0.1);   // 离表面远：只要正负号，省掉噪声
    d+=(fbm3(x*5.5+o, y*5.5, z*5.5-o, 3)-0.5)*0.15;                                    // 大的鼓包凹陷
    const p1=fbm3(x*11+o, y*11+3, z*11, 2), p2=vnoise3(x*25, y*25+o, z*25);
    d-=0.04*sstep(0.45,0.28,p1)+0.016*sstep(0.36,0.16,p2);                             // 凹窝与小孔
    // 主洞：前后贯通的拱形（下半直、上半圆），留出净空，噪声堵不上
    const hx=(x-gx)/w, hy=Math.max(0, y-(h-w*0.8))/(w*0.8);
    d=Math.min(d, (Math.hypot(hx, hy)-1)*w+(vnoise3(x*9+o, y*9, z*7)-0.35)*0.035);
    d=Math.min(d, Math.hypot(x-win.x-win.a*z, y-win.y)-win.r);                          // 粗腿上的小窗
    return Math.min(d, y+0.1);
  };
  let g=new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(marchPositions((x, y, z)=>F(x*SX, y*SY+CY, z*SZ), RES, 900), 3));
  g=mergeVertices(g, 1e-4);                                                             // 与活石同材质合批，需要索引几何；先合并，法线与颜色只算一遍
  const pos=g.attributes.position.array, n=g.attributes.position.count, nrm=new Float32Array(n*3), col=new Float32Array(n*3);
  const e=0.006, N=new THREE.Vector3(), c=new THREE.Color();
  const base=new THREE.Color(0xc4b4ca), light=new THREE.Color(0xe0d2e2), dark=new THREE.Color(0x52465c), algae=new THREE.Color(0x9a5f96);
  for(let i=0;i<n;i++){
    const x=pos[i*3]*SX, y=pos[i*3+1]*SY+CY, z=pos[i*3+2]*SZ;
    N.set(F(x-e,y,z)-F(x+e,y,z), F(x,y-e,z)-F(x,y+e,z), F(x,y,z-e)-F(x,y,z+e));          // 各轴缩放不同：法线在局部空间重算
    if(N.lengthSq()<1e-14) N.set(0,1,0);
    N.normalize().toArray(nrm, i*3);
    pos[i*3]=x; pos[i*3+1]=y; pos[i*3+2]=z;
    const cav=clamp(F(x+N.x*0.035, y+N.y*0.035, z+N.z*0.035)*28+0.75, 0, 1);             // 沿法线外探仍贴着石头 = 凹处
    c.copy(base).lerp(light, fbm3(x*9+o, y*9, z*9, 2)*0.8).lerp(algae, sstep(0.5,0.68,vnoise3(x*8, y*8+o, z*8))*0.55);
    c.lerp(dark, Math.max(cav*0.8, N.y<-0.2 ? 0.5 : 0));
    c.toArray(col, i*3);
  }
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // 避障球只放在柱和顶上，洞里不放：鱼能从中间穿过
  const obstacles=[...legs.flatMap(l=>[0.06,0.22].map(y=>({ c:new THREE.Vector3(l.x, y, l.z), r:l.r*0.95 }))),
    { c:new THREE.Vector3(gx, top, bow), r:0.1 }];
  return { geometry:g, obstacles, gap:{ c:new THREE.Vector3(gx, h*0.5, 0), w:w*2, h } };
}
