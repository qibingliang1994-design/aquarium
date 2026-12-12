// @ts-check
import * as THREE from 'three';
import { THEMES } from './themes.js';
import { TANK_STYLES, isNatural } from './tank-styles.js';
import { boundsFor } from './tank-bounds.js';

/* ================================================================
 * 场景会话的环境部分：缸型（外壳 + 玻璃裁剪面）与水体主题（沙色 / 背景）
 * 从 scene-runtime.js 拆出；物件材质挂的是这里同一组四个裁剪面，换缸只改面的位置
 *
 * 玻璃裁剪面：水草按包络 55% 让开、还会摆，叶尖难免越过玻璃；硬物按轮廓摆放后也可能有摆动的触手、浮叶探出一点。
 * 所有物件材质挂同一组四个裁剪面（玻璃内壁，往里 2 mm）：越界的部分被切掉，从缸外看就是叶子顶在玻璃上。
 * 材质是按类型共享的，挂一次全场景生效；自然水域没有玻璃，四个面推到远处
 * ================================================================ */

/** @param {{ tank:any, renderer:{ localClippingEnabled:boolean }, onTheme?:(t:any)=>void, onTank?:(style:any, id:string)=>void }} deps */
export function createSceneEnv({ tank, renderer, onTheme, onTank }){
  renderer.localClippingEnabled=true;
  const clip=[new THREE.Plane(), new THREE.Plane(), new THREE.Plane(), new THREE.Plane()];

  /** @param {string} id 缸型 */
  function setClip(id){
    const g=boundsFor(id).glassInner, far=isNatural(id);
    const gx=far ? 1e4 : g.x-0.002, gz=far ? 1e4 : g.z-0.002;
    clip[0].set(new THREE.Vector3(-1,0,0), gx); clip[1].set(new THREE.Vector3(1,0,0), gx);
    clip[2].set(new THREE.Vector3(0,0,-1), gz); clip[3].set(new THREE.Vector3(0,0,1), gz);
  }

  return {
    clip,
    /** 换缸：裁剪面 → 外壳 → 通知主程序（光照、饲料边界、相机……） @param {string} id */
    setTank(id){
      setClip(id);
      tank.setShell(id);
      onTank?.(TANK_STYLES[id] ?? TANK_STYLES.classic, id);
    },
    /** @param {string} id 主题 */
    setTheme(id){
      const t=THEMES[id] ?? THEMES.fresh;
      tank.setSandColors(t.sand[0], t.sand[1], t.sandTex, t.skirt);
      tank.setBackdrop(t.backdrop, t.art, t.screen);
      onTheme?.(t);
    },
    /** 物件材质挂上玻璃裁剪面（材质按类型共享，已挂过的跳过） @param {THREE.Object3D} object */
    clipMaterials(object){
      object.traverse((/** @type {any} */ o)=>{
        if(!o.material) return;
        for(const m of Array.isArray(o.material) ? o.material : [o.material]) if(m.clippingPlanes!==clip){ m.clippingPlanes=clip; m.needsUpdate=true; }
      });
    },
  };
}
