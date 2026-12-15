// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rrange, vnoise } from '../../utils.js';
import { shared, castAll, injectSway, injectTranslucency, UP } from './common.js';
import { coralMat, tentacleMat, pick } from './corals.js';

/* ================================================================
 * 团块与片状珊瑚：花椰珊瑚（密集短指的半球）/ 叶片珊瑚（层叠的卷边薄片）/ 皮革珊瑚（蘑菇伞 + 一层短触手）
 * 都带 meta.perch：可附着在礁石上（见 scene-runtime 的 perchOn）
 * ================================================================ */

const _c=new THREE.Color(), _v=new THREE.Vector3();

/** 给几何刷顶点色：f(x,y,z) 返回 0..1，在 a→b 之间取色 @param {THREE.BufferGeometry} g @param {THREE.Color} a @param {THREE.Color} b @param {(v:THREE.Vector3)=>number} f */
function shade(g, a, b, f){
  const p=g.attributes.position, col=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++){ _c.copy(a).lerp(b, Math.min(1, Math.max(0, f(_v.fromBufferAttribute(p, i))))); _c.toArray(col, i*3); }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/** 花椰珊瑚（鹿角杯形珊瑚）：短而圆头的指状枝从中心密密地向外长成半球 @param {any} rng */
export function buildCoralDome(rng){
  const [c0,c1]=pick(rng, [[0x8a4352,0xf2b9bd],[0x64508a,0xcdb8e6],[0x8a6238,0xeccfa0],[0x4a7a6c,0xc2e6d2]]).map((/** @type {number} */ h)=>new THREE.Color(h));
  /** @type {THREE.BufferGeometry[]} */ const parts=[];
  const n=92, q=new THREE.Quaternion(), d=new THREE.Vector3();
  for(let i=0;i<n;i++){
    const y=1-1.08*(i+0.5)/n, r=Math.sqrt(Math.max(0, 1-y*y)), a=i*2.39996+rrange(rng,-0.12,0.12);
    d.set(Math.cos(a)*r, y, Math.sin(a)*r).normalize();
    const len=rrange(rng,0.062,0.088)*(0.8+0.25*y), w=rrange(rng,0.0105,0.0145), split=rng()<0.4;
    for(let k=0;k<(split ? 2 : 1);k++){
      const g=new THREE.CapsuleGeometry(w*(k ? 0.8 : 1), len, 2, 8).translate(0, len*0.5+0.045, 0);
      const p=g.attributes.position;
      for(let j=0;j<p.count;j++){ const t=p.getY(j)/(len+0.06), s=0.72+0.42*t+0.14*(vnoise(p.getX(j)*420+i*3, p.getY(j)*160+p.getZ(j)*420)-0.5); p.setX(j, p.getX(j)*s); p.setZ(j, p.getZ(j)*s); }
      g.computeVertexNormals(); g.deleteAttribute('uv');
      shade(g, c0, c1, v=>Math.pow(v.y/(len+0.06), 2.2));
      if(k) g.rotateZ(0.3).rotateY(rng()*6.283);
      parts.push(g.applyQuaternion(q.setFromUnitVectors(UP, d)));
    }
  }
  const core=new THREE.SphereGeometry(0.06, 14, 8); core.deleteAttribute('uv'); parts.push(shade(core, c0, c1, ()=>0));
  const g=mergeGeometries(parts); parts.forEach(x=>x.dispose());
  g.scale(1, 0.86, 1).translate(0, 0.012, 0);
  return { object:castAll(new THREE.Mesh(g, coralMat())), obstacles:[{ c:new THREE.Vector3(0,0.06,0), r:0.13 }] };
}

/** 叶片珊瑚（表孔珊瑚）：两三层卷边薄片错开层叠，边缘新生组织发白 @param {any} rng */
export function buildCoralPlate(rng){
  const mat=shared('mat:coralPlate', ()=>{ const m=coralMat().clone(); m.onBeforeCompile=coralMat().onBeforeCompile; m.customProgramCacheKey=()=>coralMat().customProgramCacheKey()+'_plate'; m.side=THREE.DoubleSide; return m; });
  const [c0,c1]=pick(rng, [[0x8c3f3a,0xf0a890],[0x5c6a34,0xd2dc9a],[0x6a4a80,0xd6bce8],[0x8a6a3a,0xf0d8a8]]).map((/** @type {number} */ h)=>new THREE.Color(h));
  const SEG=72, RINGS=10, tiers=2+Math.floor(rng()*2);
  /** @type {THREE.BufferGeometry[]} */ const parts=[];
  for(let k=0;k<tiers;k++){
    const R=0.155*(1-k*0.22)*rrange(rng,0.9,1.1), o=rng()*50, lobes=3+Math.floor(rng()*2), ph=rng()*6.283, open=rrange(rng,4.6,5.9);
    /** @type {number[]} */ const pos=[];
    /** @type {number[]} */ const idx=[];
    for(let i=0;i<=RINGS;i++) for(let j=0;j<=SEG;j++){
      const t=i/RINGS, a=(j/SEG-0.5)*open, side=1-Math.pow(Math.abs(j/SEG-0.5)*2, 4)*0.45;
      const rr=R*t*side*(1+0.13*Math.sin(a*lobes+ph)*t+0.1*(vnoise(Math.cos(a)*3+o, Math.sin(a)*3)-0.5));
      const up=0.02+0.045*t*t+0.013*t*t*(Math.sin(a*lobes*1.7+ph*2)+0.5*Math.sin(a*lobes*3.1+ph))+0.0016*Math.sin(t*38);   // 往上翘、边缘起皱，面上一圈圈生长纹
      pos.push(Math.cos(a)*rr, up, Math.sin(a)*rr);
    }
    const W=SEG+1;
    for(let i=0;i<RINGS;i++) for(let j=0;j<SEG;j++){ const a=i*W+j, b=a+1, c=a+W, d=c+1; idx.push(a, b, c, b, d, c); }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    shade(g, c0, c1, v=>{ const t=Math.hypot(v.x, v.z)/R; return 0.15+0.3*t+0.6*Math.pow(t, 7); });
    g.rotateX(rrange(rng,-0.16,0.16)).rotateY(ph+k*2.1).translate(rrange(rng,-0.035,0.035), k*0.042, rrange(rng,-0.035,0.035));
    parts.push(g);
  }
  const g=mergeGeometries(parts); parts.forEach(x=>x.dispose());
  return { object:castAll(new THREE.Mesh(g, mat)), obstacles:[{ c:new THREE.Vector3(0,0.05,0), r:0.12 }] };
}

/** 皮革珊瑚：粗短的柄撑开一顶波浪边的伞，伞面密布短触手（随水流摆） @param {any} rng */
export function buildCoralLeather(rng){
  const [cs,cb,ct]=pick(rng, [[0x7d6a52,0xa8906c,0xf2e2c0],[0x6e5f6c,0x9c86a0,0xeed8ee],[0x5e6a50,0x8ea07a,0xdcecc4]]);
  const mat=shared('mat:leather', ()=>{ const m=new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.78, side:THREE.DoubleSide }); injectTranslucency(m, { k:0.3, tint:[1.1,1,0.85] }); injectSway(m, 0.006, 5, 'leather', false, 0.2); return m; });
  const group=new THREE.Group(), SEG=64, o=rng()*40, folds=5+Math.floor(rng()*3), ph=rng()*6.283, H=rrange(rng,0.085,0.12), R=rrange(rng,0.115,0.14);
  /** 伞面上一点：t 半径 0..1，a 方位 @param {number} t @param {number} a @param {THREE.Vector3} out */
  const cap=(t, a, out)=>{
    const w=Math.sin(a*folds+ph)+0.5*Math.sin(a*(folds*2+1)+ph*1.7), rr=R*t*(1+0.1*w*t);
    return out.set(Math.cos(a)*rr, H+0.02*(1-t*t)+0.026*w*Math.pow(t, 3)-0.02*Math.pow(t, 4), Math.sin(a)*rr);
  };
  /** @type {number[]} */ const pos=[];
  /** @type {number[]} */ const idx=[];
  // 自下而上：柄脚 → 柄颈 → 伞底 → 伞缘 → 伞面中心
  const rows=[[0.052,-0.02],[0.044,0.02],[0.036,H*0.55],[0.04,H*0.86]], W=SEG+1;
  for(const [r, y] of rows) for(let j=0;j<=SEG;j++){ const a=j/SEG*6.283, k=1+0.12*Math.sin(a*7+ph)+0.1*(vnoise(a*2+o, y*30)-0.5); pos.push(Math.cos(a)*r*k, y, Math.sin(a)*r*k); }
  for(const t of [0.6,0.9]) for(let j=0;j<=SEG;j++){ cap(t, j/SEG*6.283, _v); pos.push(_v.x, _v.y-0.016*(1.15-t)*2, _v.z); }
  for(const t of [1,0.88,0.7,0.5,0.3,0.12,0.001]) for(let j=0;j<=SEG;j++){ cap(t, j/SEG*6.283, _v); pos.push(_v.x, _v.y, _v.z); }
  const nr=pos.length/3/W;
  for(let i=0;i<nr-1;i++) for(let j=0;j<SEG;j++){ const a=i*W+j, b=a+1, c=a+W, d=c+1; idx.push(a, c, b, b, c, d); }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  shade(g, new THREE.Color(cs), new THREE.Color(cb), v=>0.15+0.85*Math.min(1, v.y/H)*(0.8+0.3*vnoise(v.x*60+o, v.z*60)));
  g.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(ph), 1));
  group.add(new THREE.Mesh(g, mat));
  // 触手：每根一截短柄加星状小口，外圈外翻
  const stalk=new THREE.CapsuleGeometry(0.0026, 0.02, 2, 5).translate(0, 0.012, 0); stalk.deleteAttribute('uv');
  shade(stalk, new THREE.Color(cb), new THREE.Color(ct), v=>v.y/0.024);
  const N=230, mesh=new THREE.InstancedMesh(stalk, tentacleMat(), N), phase=new Float32Array(N);
  mesh.frustumCulled=false;
  const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), d=new THREE.Vector3();
  for(let i=0;i<N;i++){
    const t=Math.sqrt((i+0.5)/N)*0.97, a=i*2.39996+rng()*0.2;
    cap(t, a, _v);
    d.set(Math.cos(a)*t*0.8, 1, Math.sin(a)*t*0.8).normalize();
    mesh.setMatrixAt(i, m.compose(_v, q.setFromUnitVectors(UP, d), s.setScalar(rrange(rng,0.75,1.25))));
    mesh.setColorAt(i, _c.setScalar(rrange(rng,0.85,1.1)));
    phase[i]=a+rng();
  }
  stalk.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phase, 1));
  group.add(mesh);
  castAll(group);
  return { object:group, obstacles:[{ c:new THREE.Vector3(0,H*0.7,0), r:0.12 }] };
}
