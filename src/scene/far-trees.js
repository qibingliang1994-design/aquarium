// @ts-check
import * as THREE from 'three';
import { makeRng, rrange, vnoise } from '../utils.js';

/* ================================================================
 * 远林：自然水域地平线上的一圈阔叶树轮廓，挡住草场直接切到天际的那道线，水面也有东西可倒映。
 * 每棵 = 一根干 + 几团叶片云（单片三角面，法线按树冠外形给，受光连续），三种树形各一个 InstancedMesh。
 * 不投影（离太阳光锥远），按画质档减棵数（userData.shellFull，见 natural-shells 的 applyShellDensity）。
 * ================================================================ */

const DARK=new THREE.Color(0x26351d), MID=new THREE.Color(0x55703a), LIT=new THREE.Color(0x93a457), BARK=new THREE.Color(0x3a3027);

/** 一棵树（高约 1，落地点在原点） @param {() => number} rng */
function treeGeo(rng){
  /** @type {number[][]} */ const [pos, nor, col]=[[], [], []];
  const p=new THREE.Vector3(), n=new THREE.Vector3(), u=new THREE.Vector3(), v=new THREE.Vector3(), c=new THREE.Color();
  const tri=(/** @type {THREE.Vector3[]} */ pts, /** @type {THREE.Vector3} */ nn, /** @type {THREE.Color} */ cc)=>{
    for(const q of pts){ pos.push(q.x,q.y,q.z); nor.push(nn.x,nn.y,nn.z); col.push(cc.r,cc.g,cc.b); }
  };
  for(let i=0;i<5;i++){                                   // 干：五棱细锥
    const a=i/5*6.283, b=(i+1)/5*6.283;
    n.set(Math.cos((a+b)/2),0,Math.sin((a+b)/2));
    tri([new THREE.Vector3(Math.cos(b)*0.032,0,Math.sin(b)*0.032), new THREE.Vector3(Math.cos(a)*0.032,0,Math.sin(a)*0.032), new THREE.Vector3(0,0.6,0)], n, BARK);
  }
  const blobs=Array.from({ length:7 }, (_, i)=>{
    const a=i*2.4+rng(), k=i/6;
    return { x:Math.cos(a)*0.2*(1-k*0.8), y:0.26+0.54*k, z:Math.sin(a)*0.2*(1-k*0.8), r:rrange(rng,0.16,0.23)*(1-k*0.25) };
  });
  for(const b of blobs) for(let i=0;i<190;i++){
    const h=1-2*(i+0.5)/190, th=i*2.39996, r=Math.sqrt(1-h*h);
    n.set(Math.cos(th)*r, h, Math.sin(th)*r);
    p.copy(n).multiplyScalar(b.r*(0.72+0.4*rng())); p.y*=0.8; p.x+=b.x; p.y+=b.y; p.z+=b.z;
    u.set(rng()-0.5, rng()-0.5, rng()-0.5).normalize(); v.crossVectors(u, n).normalize();
    const s=rrange(rng,0.028,0.05);
    const lit=Math.max(0, Math.min(1, (p.y-0.3)/0.55+0.25*h+rrange(rng,-0.2,0.2)));
    c.copy(DARK).lerp(MID, Math.min(1, lit*1.6)).lerp(LIT, Math.max(0, lit-0.6)*1.4);
    n.y+=0.35; n.normalize();
    tri([p.clone().addScaledVector(u,s), p.clone().addScaledVector(u,-0.6*s).addScaledVector(v,s*0.8), p.clone().addScaledVector(u,-0.6*s).addScaledVector(v,-s*0.8)], n, c);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor,3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col,3));
  return g;
}

/**
 * @param {{ seed:number, n:number, r:[number,number], cz?:number, height:[number,number], arc:[number,number], ground:(x:number,z:number)=>number }} o
 * r 离中心的距离区间；arc 方位角区间（弧度，-π/2 = 正后方）；cz 圆心 z
 */
export function createFarTrees({ seed, n, r, cz=0, height, arc, ground }){
  const rng=makeRng(seed), group=new THREE.Group();
  group.name='far-trees';
  const mat=new THREE.MeshStandardMaterial({ vertexColors:true, roughness:1, side:THREE.DoubleSide, envMapIntensity:0.5 });
  // 叶片法线按树冠外形给出，背面不翻转
  mat.onBeforeCompile=sh=>{
    sh.fragmentShader=sh.fragmentShader.replace('#include <normal_fragment_begin>',
      THREE.ShaderChunk.normal_fragment_begin.replace('gl_FrontFacing ? 1.0 : - 1.0', '1.0'));
  };
  mat.customProgramCacheKey=()=>'needle';
  const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), v=new THREE.Vector3(), up=new THREE.Vector3(0,1,0), c=new THREE.Color();
  for(let k=0;k<3;k++){
    const cnt=Math.ceil(n/3), im=new THREE.InstancedMesh(treeGeo(rng), mat, cnt);
    for(let i=0;i<cnt;i++){
      const a=arc[0]+(arc[1]-arc[0])*((i*3+k+rrange(rng,-0.9,0.9))/n);
      const bush=i%4===0, back=bush ? rng()*0.3 : 0.15+0.85*rng()**1.3, d=     // 每四棵里一棵是林缘的矮灌木，补住树干之间的空
        r[0]+(r[1]-r[0])*back, x=Math.cos(a)*d, z=cz+Math.sin(a)*d;
      const h=rrange(rng,height[0],height[1])*(0.7+0.6*vnoise(a*3.1+seed,k*2.7))*(bush ? 0.42 : 1), w=h*rrange(rng,0.85,1.25)*(bush ? 1.7 : 1);
      im.setMatrixAt(i, m.compose(v.set(x, ground(x,z)-(bush ? h*0.2 : 0.06), z), q.setFromAxisAngle(up, rng()*6.283), s.set(w,h,w)));
      const t=rrange(rng,0.8,1.12);
      im.setColorAt(i, c.setRGB(t*rrange(rng,0.92,1.15), t, t*0.92));
    }
    im.frustumCulled=false;
    im.userData.shellFull=cnt;
    group.add(im);
  }
  return group;
}
