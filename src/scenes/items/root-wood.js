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
function dress({ geometry, girth, crease, obstacles }, seed){
  const group=new THREE.Group();
  group.add(new THREE.Mesh(geometry, woodMat()));
  // 苔藓：先在存得住水的地方（腋窝、宽沟、朝上的面）定下几处，团子围着中心长——中间大而厚、越往外越小越薄，长棱大段裸着
  const p=geometry.attributes.position, nr=geometry.attributes.normal, cl=geometry.attributes.color, pr=makeRng(seed*3+11), o=(seed%389)*0.61;
  /** @type {{ i:number, v:number }[]} */ const pick=[];
  for(let i=0;i<p.count;i++){
    const y=p.getY(i), up=nr.getY(i);
    if(y<0.05 || up<0.3 || girth[i]<0.026) continue;
    const damp=0.16*crease[i]+0.1*Math.max(0, 0.22-cl.getY(i))/0.22;   // 腋窝 + 沟底（顶点色暗）
    const v=vnoise3(p.getX(i)*6+o, y*6, p.getZ(i)*6)+damp+0.08*(up-0.6)+(vnoise3(p.getX(i)*31, y*31, p.getZ(i)*31+o)-0.5)*0.12-0.7;
    if(v>0) pick.push({ i, v:Math.min(1, v/0.16) });
  }
  const N=Math.min(460, pick.length);
  if(N){
    const tuft=new THREE.InstancedMesh(tuftGeo(), mossTuftMat(), N);
    const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), v=new THREE.Vector3(), c=new THREE.Color();
    for(let k=0;k<N;k++){
      const { i, v:d }=pick[Math.floor(pr()*pick.length)], z=0.0035+0.0075*d*rrange(pr,0.6,1);
      _n.fromBufferAttribute(nr, i);
      v.fromBufferAttribute(p, i).addScaledVector(_n, z*0.02);
      v.x+=rrange(pr,-0.007,0.007); v.z+=rrange(pr,-0.007,0.007);
      q.setFromUnitVectors(UP, _n);
      tuft.setMatrixAt(k, m.compose(v, q, s.set(z*rrange(pr,1,1.9), z*rrange(pr,0.3,0.5+0.2*d), z*rrange(pr,1,1.9))));
      const g=rrange(pr,0.42,0.7)+0.14*d;                            // 边缘小团偏暗偏橄榄，中间新梢亮一点
      tuft.setColorAt(k, c.setRGB(g*rrange(pr,0.95,1.1), g, g*rrange(pr,0.55,0.75)));
    }
    group.add(tuft);
    castAll(group);
    addMossShells(tuft, 'mossTuft', makeMossTuftMat, { len:0.32, freq:16 });
  }else castAll(group);
  return { object:group, obstacles };
}
