// @ts-check
import * as THREE from 'three';
import { makeRng } from '../utils.js';

/* ================================================================
 * 光合作用的细气泡线：强光下从几丛水草的草尖断断续续冒出一串极细的气泡
 * （附在叶面上的小气泡画在叶片材质里，见 items/blade-mat.js 的 LEAF_BUBBLE_GLSL）
 * 用自己的随机源，不动鱼群模拟的随机序列
 * ================================================================ */

const N=110;

/** @param {{ parent:THREE.Object3D, material:THREE.Material, waterY:number }} o material 与气石气泡共用 */
export function createPearling({ parent, material, waterY }){
  const rng=makeRng(4711), rand=(/** @type {number} */ a, /** @type {number} */ b)=>a+(b-a)*rng();
  const mesh=new THREE.InstancedMesh(new THREE.SphereGeometry(1,8,6), material, N);
  mesh.frustumCulled=false; mesh.name='pearling';
  parent.add(mesh);
  const m=new THREE.Matrix4();
  /** @type {({ x:number, y:number, z:number, r:number, ph:number, v:number }|null)[]} */
  const items=new Array(N).fill(null);
  /** @type {{ p:THREE.Vector3, gap:number, t:number, on:number }[]} */
  let spots=[];
  let head=0;
  const hide=(/** @type {number} */ i)=>mesh.setMatrixAt(i, m.makeScale(0,0,0));
  function reset(){ items.fill(null); for(let i=0;i<N;i++) hide(i); mesh.instanceMatrix.needsUpdate=true; }
  reset();
  return {
    mesh, reset,
    /** 换景 / 改布景后更新出泡点 @param {THREE.Vector3[]} list */
    setSpots(list){ spots=list.map(p=>({ p, gap:rand(0.16,0.5), t:rand(0,1), on:rand(2,9) })); },
    /** @param {number} dt @param {number} t @param {number} light 光照 0..1：夜里不出泡 */
    update(dt, t, light){
      for(const s of spots){
        s.on-=dt;                                        // 冒一阵、歇一阵
        if(s.on<-rand(3,9)) s.on=rand(4,14);
        if(s.on<0 || light<0.35) continue;
        s.t-=dt*light;
        if(s.t>0) continue;
        s.t=s.gap*rand(0.7,1.5);
        items[head]={ x:s.p.x+rand(-0.004,0.004), y:s.p.y, z:s.p.z+rand(-0.004,0.004), r:rand(0.0022,0.0046), ph:rand(0,6.283), v:rand(0.85,1.15) };
        head=(head+1)%N;
      }
      for(let i=0;i<N;i++){
        const b=items[i];
        if(!b) continue;
        b.y+=dt*(0.11+b.r*26)*b.v;
        if(b.y>waterY-0.012){ items[i]=null; hide(i); continue; }
        m.makeScale(b.r,b.r,b.r).setPosition(b.x+Math.sin(t*3.4+b.ph)*0.004, b.y, b.z+Math.cos(t*2.9+b.ph)*0.004);
        mesh.setMatrixAt(i, m);
      }
      mesh.instanceMatrix.needsUpdate=true;
    },
  };
}
