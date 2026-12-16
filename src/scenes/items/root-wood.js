// @ts-check
import * as THREE from 'three';
import { makeRng, rrange, vnoise3 } from '../../utils.js';
import { castAll, UP } from './common.js';
import { woodMat } from './decor.js';
import { mossTuftMat, makeMossTuftMat, tuftGeo } from './hardscape.js';
import { addMossShells } from './moss-shell.js';
import { growStump, growFallen } from './root-wood-geo.js';

/* 老根沉木（全缸主景用的整棵树桩）与倒木（根盘在岸、枝干入水）：几何见 root-wood-geo.js，这里配材质、色调与苔藓 */

const _n=new THREE.Vector3();

const TONES={
  ashy:{ base:0x9a8d80, dark:0x3a3029, light:0xd2c8bb },      // 水泡褪色的灰褐
  crown:{ base:0x7d543d, dark:0x2a1810, light:0xb08c70 },     // 伸枝主木：栗褐提亮一档，在深背景前读得出轮廓
  bank:{ base:0x6e5a45, dark:0x21170f, light:0x9a8468 },      // 带皮的岸边倒木
  warm:{ base:0x634031, dark:0x1f110b, light:0x7d6050 },      // 栗褐
};

/** 老根沉木：种子决定形状与色调（偶数灰褐、奇数栗褐） @param {() => number} rng @param {number} seed */
export function buildRootWood(rng, seed){
  return dress(growStump(rng, seed, seed%2 ? TONES.warm : TONES.ashy), seed);
}

/** 伸枝沉木：与老根沉木同一套根盘，大枝高高地往一侧伸远 @param {() => number} rng @param {number} seed */
export function buildCrownWood(rng, seed){ return dress(growStump(rng, seed, TONES.crown, true), seed); }

/** 倒木：一头根盘抓着岸土，枝干斜伸进水里；种子奇数带皮褐、偶数灰白 @param {() => number} rng @param {number} seed */
export function buildFallenWood(rng, seed){ return dress(growFallen(rng, seed, seed%2 ? TONES.bank : TONES.ashy), seed); }

/** 配材质与苔藓 @param {ReturnType<typeof growStump>} wood @param {number} seed */
function dress({ geometry, girth, obstacles }, seed){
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
