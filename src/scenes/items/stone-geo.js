// @ts-check
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, rrange, fbm3, vnoise, vnoise3, sstep, clamp } from '../../utils.js';

/* ================================================================
 * 棱角石材几何（纯几何，Node 可测）
 *  - 岩峰 cragGeo：一组切面围成的多面体，面是真平面、棱是真棱；竖裂和横裂把它分成错开的岩块
 *  - 板岩 slateGeo：多边形石板，侧面一层层薄片进退不齐，顶面有揭掉一层的台阶
 * natural-geo 的 makeRockGeo 是"球面压平"，适合圆润的河石与礁石；这里适合要看得出断口的石头
 * ================================================================ */

const _v=new THREE.Vector3(), _n=new THREE.Vector3(), _c=new THREE.Color();
/** 0..1 的格子哈希 @param {number} a @param {number} b @param {number} c */
const cellHash=(a, b, c)=>{ const s=Math.sin(a*127.1+b*311.7+c*74.7)*43758.5453; return s-Math.floor(s); };

/** @typedef {{ base:number, dark:number, light:number }} StoneTint */

/**
 * 岩峰：底在 y=0（埋进砂里一小截），高 h，底部半宽约 w
 * @param {number} seed @param {{ w:number, h:number, tint:StoneTint, taper?:number, detail?:number }} o taper 顶部收窄 0..1
 */
export function cragGeo(seed, { w, h, tint, taper=0.5, detail=15 }){
  const rng=makeRng(seed*11+5), o=(seed%991)*0.41;
  // 以底面上方一点为中心的单位空间：x/z 以 w 为单位，y 以 h 为单位
  /** @type {{ n:THREE.Vector3, d:number }[]} */ const planes=[{ n:new THREE.Vector3(0,-1,0), d:0.36 }];
  const sides=5+Math.floor(rng()*2), a0=rng()*6.283;
  for(let i=0;i<sides;i++){
    const a=a0+(i+rrange(rng,-0.32,0.32))*6.283/sides, up=taper*rrange(rng,0.2,1.2);
    planes.push({ n:new THREE.Vector3(Math.cos(a), up, Math.sin(a)).normalize(), d:rrange(rng,0.66,0.9) });
  }
  // 峰顶是斜劈的断面，不收成尖；肩部再削一两刀，一侧高一侧低
  const ta=rng()*6.283;
  planes.push({ n:new THREE.Vector3(Math.cos(ta)*0.62, 1, Math.sin(ta)*0.62).normalize(), d:rrange(rng,0.62,0.74) });
  planes.push({ n:new THREE.Vector3(Math.cos(ta+2.6)*0.5, 1, Math.sin(ta+2.6)*0.5).normalize(), d:rrange(rng,0.7,0.8) });
  for(let i=0;i<2;i++){
    const a=ta+rrange(rng,-1.2,1.2)+i*2.2;
    planes.push({ n:new THREE.Vector3(Math.cos(a), rrange(rng,0.55,0.95), Math.sin(a)).normalize(), d:rrange(rng,0.68,0.84) });
  }
  // 小断口：再削一圈浅面，大面之间多一级棱角
  const chips=Array.from({ length:9 }, ()=>({ n:new THREE.Vector3(rng()*2-1, rrange(rng,-0.1,0.6), rng()*2-1).normalize(), d:rrange(rng,0.7,0.84) }));
  // 竖裂：近乎竖直的面，裂缝两侧的岩块进退不同
  const cracks=Array.from({ length:3+Math.floor(rng()*2) }, ()=>{ const a=rng()*6.283; return { n:new THREE.Vector3(Math.cos(a), rrange(rng,-0.16,0.16), Math.sin(a)), c:rrange(rng,-0.42,0.42) }; });
  const tall=h/w*0.8, beds=rrange(rng,1.5,2.4), tiltX=rrange(rng,-0.35,0.35), tiltZ=rrange(rng,-0.35,0.35);

  let g=/** @type {THREE.BufferGeometry} */ (new THREE.IcosahedronGeometry(1, detail));
  g.deleteAttribute('normal'); g.deleteAttribute('uv');
  g=mergeVertices(g);
  const p=g.attributes.position, N=p.count, face=new Float32Array(N*3), gap=new Float32Array(N), edge=new Float32Array(N);
  for(let i=0;i<N;i++){
    _v.fromBufferAttribute(p, i).normalize();
    // 射线与各切面求交，最近的那一面就是表面；第二近的差值 = 离棱的远近
    let t=9, t2=9, k=0;
    for(let j=0;j<planes.length;j++){
      const q=planes[j], c=_v.dot(q.n);
      if(c<=1e-4) continue;
      const s=q.d/c;
      if(s<t){ t2=t; t=s; k=j; } else if(s<t2) t2=s;
    }
    planes[k].n.toArray(face, i*3);
    edge[i]=1-sstep(0, 0.09, t2-t);
    _v.multiplyScalar(t);
    for(const c of chips){ const ex=_v.dot(c.n)-c.d; if(ex>0){ _v.addScaledVector(c.n, -ex*0.97); if(ex>0.012) c.n.toArray(face, i*3); } }
    const yy=_v.y*tall;                                             // 噪声按真实高宽比取样，不然全被拉成竖条
    // 岩块：竖裂分左右、横裂分上下，每块沿自己的面进退一截；裂缝本身是一道窄沟
    let id=0, crack=0;
    cracks.forEach((c, j)=>{
      const d=_v.dot(c.n)-c.c+(vnoise3(_v.x*2.2+o, yy*1.6, _v.z*2.2+j*7)-0.5)*0.3;
      if(d>0) id+=1<<j;
      crack=Math.max(crack, 1-sstep(0.01, 0.06, Math.abs(d)));
    });
    const lay=(_v.y+_v.x*tiltX+_v.z*tiltZ)*beds+id*0.37+(vnoise3(_v.x*2+o, yy*1.4, _v.z*2)-0.5)*0.3, fl=Math.floor(lay);
    crack=Math.max(crack, (1-sstep(0.03, 0.12, Math.min(lay-fl, 1-lay+fl)))*0.75*sstep(0.35, 0.6, cellHash(fl, id, 3)));
    const step=(cellHash(id, fl, seed%97)-0.5)*0.17*sstep(0.95, 0.6, _v.y);
    const rough=(fbm3(_v.x*4+o, yy*4, _v.z*4, 3)-0.5)*0.035;
    _n.copy(_v).setY(_v.y*0.35).normalize();
    _v.addScaledVector(_n, step+rough-crack*0.07);
    gap[i]=crack;
    p.setXYZ(i, _v.x*w, (_v.y+0.34)*h*0.8, _v.z*w);
  }
  g.computeBoundingBox();
  const top=/** @type {THREE.Box3} */ (g.boundingBox).max.y, ky=h/top;
  for(let i=0;i<N;i++) p.setY(i, p.getY(i)*ky);
  g.computeVertexNormals();
  facet(g, face, 1/w, 1/(h*0.8*ky), 0.9, gap);
  const nr=g.attributes.normal, col=new Float32Array(N*3);
  const base=new THREE.Color(tint.base), dark=new THREE.Color(tint.dark), light=new THREE.Color(tint.light);
  for(let i=0;i<N;i++){
    const x=p.getX(i)/w, y=p.getY(i)/h, z=p.getZ(i)/w;
    _c.copy(base).lerp(light, clamp((fbm3(x*1.4+o, y*1.6, z*1.4, 3)-0.42)*1.5, 0, 0.6)+edge[i]*0.22);
    _c.lerp(dark, clamp(gap[i]*0.85+sstep(0.5, 0.3, fbm3(x*4+o, y*5, z*4+2, 2))*0.35+sstep(0.12, -0.02, y)*0.45, 0, 1));
    if(nr.getY(i)<-0.1) _c.lerp(dark, 0.4);
    col[i*3]=_c.r; col[i*3+1]=_c.g; col[i*3+2]=_c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** 法线往所在切面收：面上平、棱上硬；裂缝里保留真实起伏
 * @param {THREE.BufferGeometry} g @param {Float32Array} face 单位空间的面法线 @param {number} kx @param {number} ky 单位空间 → 局部的法线缩放
 * @param {number} k @param {Float32Array} gap */
function facet(g, face, kx, ky, k, gap){
  const nr=g.attributes.normal;
  for(let i=0;i<nr.count;i++){
    _v.fromArray(face, i*3); _v.set(_v.x*kx, _v.y*ky, _v.z*kx).normalize();
    _n.fromBufferAttribute(nr, i).lerp(_v, k*(1-gap[i])).normalize();
    nr.setXYZ(i, _n.x, _n.y, _n.z);
  }
}

/**
 * 一片板岩：底在 y=0，半径约 r、厚 h。顶面中心一圈圈铺到边，侧面每层两行顶点，层与层之间是硬台阶
 * @param {number} seed @param {{ r:number, h:number, tint:StoneTint, long?:number }} o long 长宽比
 */
export function slateGeo(seed, { r, h, tint, long=1.5 }){
  const rng=makeRng(seed*17+9), o=(seed%877)*0.53, SEG=72, RINGS=9, layers=clamp(Math.round(h/0.013), 3, 8);
  const sides=6+Math.floor(rng()*3), a0=rng()*6.283;
  const cuts=Array.from({ length:sides }, (_, i)=>({ a:a0+(i+rrange(rng,-0.36,0.36))*6.283/sides, d:rrange(rng,0.68,1) }));
  /** 多边形轮廓 + 边上的小崩口 @param {number} th */
  const outline=th=>{
    let t=1.25;
    for(const c of cuts){ const k=Math.cos(th-c.a); if(k>0.05) t=Math.min(t, c.d/k); }
    return t*(1+(vnoise(Math.cos(th)*5+o, Math.sin(th)*5)-0.5)*0.12+(vnoise(Math.cos(th)*17+o, Math.sin(th)*17)-0.5)*0.05);
  };
  const ring=Array.from({ length:SEG }, (_, j)=>outline(j/SEG*6.283));
  const flakeA=rng()*6.283, flakeAt=rrange(rng,0.1,0.55), th1=h/layers;
  /** 顶面高度：一侧揭掉一两层，其余微微起伏 @param {number} x @param {number} z */
  const topY=(x, z)=>{
    const d=x*Math.cos(flakeA)+z*Math.sin(flakeA)+(vnoise(x*3+o, z*3)-0.5)*0.5;
    return h-th1*(sstep(flakeAt, flakeAt+0.05, d)+sstep(flakeAt+0.3, flakeAt+0.35, d))+(vnoise(x*4+o, z*4)-0.5)*th1*0.5;
  };
  /** @type {number[]} */ const pos=[];
  /** @type {number[]} */ const col=[];
  /** @type {number[]} */ const idx=[];
  const base=new THREE.Color(tint.base), dark=new THREE.Color(tint.dark), light=new THREE.Color(tint.light);
  const sx=r*Math.sqrt(long), sz=r/Math.sqrt(long);
  const push=(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, /** @type {number} */ shade)=>{
    pos.push(x*sx, y, z*sz);
    _c.copy(base).lerp(light, clamp((vnoise(x*2.2+o, z*2.2+y*40)-0.35)*0.9, 0, 0.6)).lerp(dark, shade);
    col.push(_c.r, _c.g, _c.b);
    return pos.length/3-1;
  };
  const quadRow=(/** @type {number} */ a, /** @type {number} */ b)=>{ for(let j=0;j<SEG;j++){ const k=(j+1)%SEG; idx.push(a+j, a+k, b+j, a+k, b+k, b+j); } };
  // 顶面
  const ctr=push(0, topY(0,0), 0, 0);
  let prev=-1;
  for(let i=1;i<=RINGS;i++){
    const t=Math.pow(i/RINGS, 0.85), at=pos.length/3;
    for(let j=0;j<SEG;j++){ const a=j/SEG*6.283, R=ring[j]*t, x=Math.cos(a)*R, z=Math.sin(a)*R; push(x, topY(x, z), z, 0); }
    if(i===1) for(let j=0;j<SEG;j++) idx.push(ctr, at+(j+1)%SEG, at+j); else quadRow(prev, at);
    prev=at;
  }
  // 侧面：自上而下一层层薄片；上层取顶面边缘的高度，缺了角的地方薄片跟着收进去
  for(let l=0;l<layers;l++){
    const y1=h-l*th1, y0=y1-th1*0.94;
    for(const [y, bot] of [[y1, 0], [y0, 1]]){
      const at=pos.length/3;
      for(let j=0;j<SEG;j++){
        const a=j/SEG*6.283, c=Math.cos(a), s=Math.sin(a);
        const lip=(vnoise(c*2.6+l*5.3+o, s*2.6)-0.5)*0.17+(cellHash(l, Math.floor(vnoise(c*3+o, s*3+l)*6), 1)-0.5)*0.07;
        const R=ring[j]*(l ? 1+lip-0.015*bot : 1), edgeY=topY(c*ring[j], s*ring[j]);
        push(c*R, Math.min(y, edgeY-(bot ? th1*0.3 : 0)), s*R, bot ? 0.62 : 0.12);
      }
      // 行与行各自独立的顶点：侧壁平、台阶硬
      if(bot) quadRow(at-SEG, at);
      else if(l){ const up=prev, dup=pos.length/3; for(let j=0;j<SEG;j++){ const k=(up+j)*3; pos.push(pos[k], pos[k+1], pos[k+2]); col.push(col[k]*0.7, col[k+1]*0.7, col[k+2]*0.7); }
        const dn=pos.length/3; for(let j=0;j<SEG;j++){ const k=(at+j)*3; pos.push(pos[k], pos[k+1], pos[k+2]); col.push(col[k], col[k+1], col[k+2]); }
        quadRow(dup, dn); }
      prev=at;
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
