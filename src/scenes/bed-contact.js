// @ts-check
import * as THREE from 'three';
import { makeRng, rrange } from '../utils.js';
import { groundY } from '../scene/ground.js';
import { ITEM_META, MAX_ITEMS } from './item-meta.js';

/** 与造景生成器的扎根点一致。长沉木不能把整条包围盒当成石块压进沙床。
 * @param {{type:string,x:number,z:number,s:number,rot:number,seed:number}} it
 * @returns {import('../scene/bed.js').Foot[]} */
export function contactFeet(it){
  const meta=ITEM_META[it.type];
  const c=Math.cos(it.rot), sn=Math.sin(it.rot);
  const foot=(x=0,z=0,r=meta.radius,stone=true)=>({
    x:it.x+(x*c+z*sn)*it.s, z:it.z+(z*c-x*sn)*it.s, r:r*it.s, seed:it.seed, stone,
  });
  switch(it.type){
    case 'wood': return [foot(-0.74,0.03,0.135,false),foot(0.76,0.04,0.096,false)];
    case 'branchWood': case 'logWood': return [foot(-0.42,0,0.105,false)];
    case 'reefArch': return [foot(-0.31,0,0.16),foot(0.31,0,0.16)];
    case 'fallenWood': return [foot(-1,0,0.2,false),foot(1,0,0.12,false)];
    case 'rootWood': case 'crownWood': return [foot(0,0,0.19)];
    case 'rock': case 'rockTall': case 'rockLow': case 'liveRock': case 'mossRock': case 'slate': case 'taihu': return [foot()];
    default: return [];
  }
}

const BASE=56, PER_ROCK=24;

/** 复用一个实例池。碎石用物件种子散布，越远越小，切画质或移动其他物件不会重新洗牌。
 * @param {THREE.Group} parent */
export function createGravel(parent){
  const mesh=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,1),
    new THREE.MeshStandardMaterial({roughness:0.88}),BASE+MAX_ITEMS*PER_ROCK);
  mesh.name='bed-gravel';
  mesh.count=0;
  mesh.receiveShadow=true;
  parent.add(mesh);
  const m=new THREE.Matrix4(), q=new THREE.Quaternion(), sc=new THREE.Vector3(), pos=new THREE.Vector3();
  const color=new THREE.Color(), rot=new THREE.Euler();
  /** @param {import('../scene/bed.js').Foot[]} feet @param {number[]} palette
   * @param {{x:number,z:number}} bounds @param {boolean} outdoor */
  return function scatter(feet,palette,bounds,outdoor){
    let n=0;
    function add(/** @type {()=>number} */ rng,/** @type {number} */ x,/** @type {number} */ z,/** @type {number} */ size){
      if(Math.abs(x)+size*1.4>=bounds.x || Math.abs(z)+size*1.4>=bounds.z) return;
      const y=groundY(x,z);
      sc.set(size*rrange(rng,0.85,1.32),size*rrange(rng,0.46,0.77),size);
      q.setFromEuler(rot.set(rng()*0.45,rng()*6.283,rng()*0.45));
      pos.set(x,y+sc.y*0.18,z);
      mesh.setMatrixAt(n,m.compose(pos,q,sc));
      mesh.setColorAt(n++,color.setHex(palette[Math.floor(rng()*palette.length)]).multiplyScalar(rrange(rng,0.44,0.87)));
    }
    const rng=makeRng(7);
    if(!outdoor) for(let i=0;i<BASE;i++) add(rng,rrange(rng,-2.1,2.1),rrange(rng,-0.78,0.78),rrange(rng,0.009,0.026));
    for(const f of feet){
      if(!f.stone || f.r<0.13) continue;
      const rnd=makeRng(f.seed), count=Math.min(PER_ROCK,Math.ceil(f.r*62));
      for(let i=0;i<count;i++){
        const a=(i+rnd())*Math.PI*2/count, t=rnd()**1.6, radius=f.r*(0.86+0.58*t);
        const size=Math.min(0.037,f.r*0.13)*(1-0.72*t)*rrange(rnd,0.6,1.2);
        add(rnd,f.x+Math.cos(a)*radius,f.z+Math.sin(a)*radius,size);
      }
    }
    mesh.count=n;
    mesh.instanceMatrix.needsUpdate=true;
    if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    mesh.computeBoundingSphere();
  };
}
