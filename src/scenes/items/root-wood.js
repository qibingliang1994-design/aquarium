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

// 旧版苔藓按融合后的 G 选点、定尺寸。保留中间字节，显示用的 G 在 dress 里按红蓝之间的比例还原。
const TONES={
  ashy:{ base:0xa58d7f, dark:0x393020, light:0xdec8c2, green:0.38 },    // 磨浅的暖银灰褐
  crown:{ base:0x885441, dark:0x2a1811, light:0xc38c82, green:0.28 },   // 深栗褐，板根腋窝留暗
  bank:{ base:0x7b5a48, dark:0x2c1713, light:0xb4847b, green:0.39 },    // 岸边老木褐
  warm:{ base:0x804036, dark:0x311114, light:0xb46065, green:0.22 },    // 红褐
};

/** 老根沉木：种子决定形状与色调（偶数灰褐、奇数栗褐） @param {() => number} rng @param {number} seed */
export function buildRootWood(rng, seed){
  const tone=seed%2 ? TONES.warm : TONES.ashy;
  return dress(growStump(rng, seed, tone), seed, tone.green, 'crevice');
}

/** 伸枝沉木：与老根沉木同一套根盘，大枝高高地往一侧伸远 @param {() => number} rng @param {number} seed */
export function buildCrownWood(rng, seed){ return dress(growStump(rng, seed, TONES.crown, true), seed, TONES.crown.green, 'crevice'); }

/** 倒木：一头根盘抓着岸土，枝干斜伸进水里；种子奇数带皮褐、偶数灰白 @param {() => number} rng @param {number} seed */
export function buildFallenWood(rng, seed){
  const tone=seed%2 ? TONES.bank : TONES.ashy;
  return dress(growFallen(rng, seed, tone), seed, tone.green, 'none');
}

/** 配材质与苔藓 @param {ReturnType<typeof growStump>} wood @param {number} seed @param {number} green @param {'none'|'crevice'} mossMode */
function dress({ geometry, girth, crease, obstacles }, seed, green, mossMode){
  const group=new THREE.Group();
  group.add(new THREE.Mesh(geometry, woodMat()));
  // 所有木头都还原显示色，只有树桩下部朝上的深腋窝留一层贴木暗绒。
  const p=geometry.attributes.position, nr=geometry.attributes.normal, cl=geometry.attributes.color, pr=makeRng(seed*3+11), o=(seed%389)*0.61;
  /** @type {{ i:number, v:number }[]} */ const pick=[];
  for(let i=0;i<p.count;i++){
    const y=p.getY(i), up=nr.getY(i), mossG=cl.getY(i);
    cl.setY(i, cl.getZ(i)+(cl.getX(i)-cl.getZ(i))*green);
    if(mossMode==='none' || crease[i]<=0.42 || up<=0.48 || y<=0.06 || y>=0.42 || girth[i]<0.035) continue;
    const damp=0.16*crease[i]+0.1*Math.max(0, 0.22-mossG)/0.22;   // 腋窝 + 沟底（顶点色暗）
    const v=vnoise3(p.getX(i)*6+o, y*6, p.getZ(i)*6)+damp+0.08*(up-0.6)+(vnoise3(p.getX(i)*31, y*31, p.getZ(i)*31+o)-0.5)*0.12-0.7;
    if(v>0) pick.push({ i, v:Math.min(1, v/0.16) });
  }
  const N=Math.min(55, pick.length);
  if(N){
    const tuft=new THREE.InstancedMesh(tuftGeo(), mossTuftMat(), N);
    const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), v=new THREE.Vector3(), c=new THREE.Color();
    for(let k=0;k<N;k++){
      const j=Math.floor(pr()*pick.length), { i, v:d }=pick[j], z=0.0035+0.0075*d*rrange(pr,0.6,1);
      pick[j]=pick[pick.length-1]; pick.pop();
      _n.fromBufferAttribute(nr, i);
      v.fromBufferAttribute(p, i).addScaledVector(_n, -z*0.03);
      q.setFromUnitVectors(UP, _n);
      tuft.setMatrixAt(k, m.compose(v, q, s.set(z*rrange(pr,1.5,2.5), z*rrange(pr,0.06,0.11), z*rrange(pr,1.5,2.5))));
      const g=rrange(pr,0.22,0.38);
      tuft.setColorAt(k, c.setRGB(g*rrange(pr,0.72,0.82), g*0.72, g*rrange(pr,0.42,0.54)));
    }
    group.add(tuft);
    castAll(group);
    addMossShells(tuft, 'mossTuftWood', makeMossTuftMat, { len:0.12, freq:16 });
  }else castAll(group);
  return { object:group, obstacles };
}
