// @ts-check
import * as THREE from 'three';
import { makeRng, rrange, vnoise3 } from '../../utils.js';
import { castAll, UP } from './common.js';
import { woodMat } from './decor.js';
import { mossTuftMat, makeMossTuftMat, tuftGeo } from './hardscape.js';
import { addMossShells } from './moss-shell.js';
import { growStump } from './root-wood-geo.js';

/* 老根沉木（全缸主景用的整棵树桩）：几何见 root-wood-geo.js，这里配材质、色调与苔藓 */

const _n=new THREE.Vector3();

const TONES={
  ashy:{ base:0x75695e, dark:0x241d18, light:0xb5aca1 },      // 水泡褪色的灰褐
  warm:{ base:0x634031, dark:0x1f110b, light:0x7d6050 },      // 栗褐
};

/** 老根沉木：种子决定形状与色调（偶数灰褐、奇数栗褐） @param {() => number} rng @param {number} seed */
export function buildRootWood(rng, seed){
  const { geometry, girth, obstacles }=growStump(rng, seed, seed%2 ? TONES.warm : TONES.ashy);
  const group=new THREE.Group();
  group.add(new THREE.Mesh(geometry, woodMat()));
  // 苔藓：只长在干、粗枝和板根朝上的一面，成片
  const p=geometry.attributes.position, nr=geometry.attributes.normal, pr=makeRng(seed*3+11), o=(seed%389)*0.61;
  /** @type {number[]} */ const pick=[];
  for(let i=0;i<p.count;i++){
    const y=p.getY(i);
    if(y<0.05 || nr.getY(i)<0.6 || girth[i]<0.026) continue;
    if(vnoise3(p.getX(i)*4.5+o, y*4.5, p.getZ(i)*4.5)>0.6) pick.push(i);
  }
  const N=Math.min(320, pick.length*2);
  if(N){
    const tuft=new THREE.InstancedMesh(tuftGeo(), mossTuftMat(), N);
    const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), v=new THREE.Vector3(), c=new THREE.Color();
    for(let k=0;k<N;k++){
      const i=pick[Math.floor(pr()*pick.length)], z=rrange(pr, 0.006, 0.013);
      _n.fromBufferAttribute(nr, i);
      v.fromBufferAttribute(p, i).addScaledVector(_n, z*0.05);
      v.x+=rrange(pr,-0.009,0.009); v.z+=rrange(pr,-0.009,0.009);
      q.setFromUnitVectors(UP, _n);
      tuft.setMatrixAt(k, m.compose(v, q, s.set(z*rrange(pr,1,1.6), z*rrange(pr,0.35,0.6), z*rrange(pr,1,1.6))));
      tuft.setColorAt(k, c.setRGB(rrange(pr,0.6,0.85), rrange(pr,0.68,0.88), rrange(pr,0.42,0.6)));
    }
    group.add(tuft);
    castAll(group);
    addMossShells(tuft, 'mossTuft', makeMossTuftMat, { len:0.32, freq:16 });
  }else castAll(group);
  return { object:group, obstacles };
}
