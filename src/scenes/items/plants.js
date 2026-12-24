// @ts-check
import * as THREE from 'three';
import { makeRng, rrange } from '../../utils.js';
import { shared, UP } from './common.js';
import { HD_PLANTS, TIERS } from './plant-hd-geo.js';
import { bladeHdMat, bladeHdDepth } from './plant-hd-mat.js';

/* ================================================================
 * 水草丛：一丛 = 一个 InstancedMesh，实例 = 一小撮草（几何与各类型配方见 plant-hd-geo.js，着色见 plant-hd-mat.js）
 * 每种几个变体，固定种子；局部坐标：原点在丛心沙面，根部略埋入沙
 * 面数按画质档分四档（plantDetail）：换档只换几何，实例的位置、大小、朝向都不动
 * ================================================================ */

export const PLANT_TYPES = Object.keys(HD_PLANTS);
const VARIANTS=3;
/** 软硬档位（写进 aPhase 的整圈数，见 common.injectSway）：1 硬叶（宽厚的莲座）/ 2 有茎草 / 3 细软的长叶；没列的按默认
 * @type {Record<string, number>} */
const SOFT={ fern:1, crown:1, bush:1, carpet:1, red:2, stemGreen:2, rotala:2, pearl:2, star:2, kelp:3, seagrass:3, hairgrass:3 };

/** 现在用哪一档面数（0 最细 → 3 最省）。tier 由画质档定（scene-runtime applyShore）；pin 不为空时钉住，测试缸用 */
export const plantDetail={ tier:0, pin:/** @type {number|null} */ (null) };

/** 植株模板：按 类型 × 变体 × 面数档 懒生成并缓存（全部水草丛共享，不释放）
 * @param {string} type @param {number} v @param {number} tier @returns {THREE.BufferGeometry} */
const template=(type, v, tier)=>shared(`geo:${type}:${v}:${tier}`, ()=>{
  const g=HD_PLANTS[type].unit(makeRng(5201+v*131+type.length*17), tier);
  g.computeBoundingBox(); g.computeBoundingSphere();
  return g;
});

/** 引用模板顶点数据的几何，外加本丛自己的 aPhase。释放时先摘掉共享的部分：
 * three 释放几何会连带删掉它名下所有缓冲，不摘的话别的丛也会丢数据
 * @param {THREE.BufferGeometry} from @param {THREE.BufferAttribute} phases */
function borrow(from, phases){
  const g=new THREE.BufferGeometry(), names=Object.keys(from.attributes);
  for(const k of names) g.setAttribute(k, from.attributes[k]);
  g.setIndex(from.index); g.setAttribute('aPhase', phases);
  g.boundingBox=from.boundingBox; g.boundingSphere=from.boundingSphere;
  g.addEventListener('dispose', ()=>{ for(const k of names) g.deleteAttribute(k); g.setIndex(null); });   // 先于渲染器自己的监听执行
  return g;
}

/** 把一丛草换到当前的面数档；已经是就不动 @param {any} mesh */
export function fitPlant(mesh){
  const pl=mesh.userData.plant, tier=plantDetail.pin ?? plantDetail.tier;
  if(pl.tier===tier) return;
  const old=mesh.geometry;
  mesh.geometry=borrow(template(pl.type, pl.variant, tier), old.attributes.aPhase);
  pl.tier=tier;
  old.dispose();
}

/** @param {string} type @param {()=>number} rng */
export function buildPlant(type, rng){
  const spec=HD_PLANTS[type], n=spec.n, tier=plantDetail.pin ?? plantDetail.tier, variant=Math.floor(rng()*VARIANTS);
  const phases=new Float32Array(n), heights=new Float32Array(n);
  const mesh=new THREE.InstancedMesh(borrow(template(type, variant, tier), new THREE.InstancedBufferAttribute(phases,1)), bladeHdMat(), n);
  mesh.customDepthMaterial=bladeHdDepth();
  mesh.castShadow=!spec.noCast; mesh.receiveShadow=true;
  mesh.frustumCulled=false;          // 摆动会超出包围盒
  // 编辑器悬停时逐三角形求交：拿最省的一档去碰，轮廓一样，快得多
  mesh.raycast=(/** @type {any} */ ray, /** @type {any} */ hits)=>{
    const shown=mesh.geometry;
    mesh.geometry=/** @type {any} */ (template(type, variant, TIERS-1));
    THREE.InstancedMesh.prototype.raycast.call(mesh, ray, hits);
    mesh.geometry=shown;
  };
  mesh.userData.plant={ type, variant, tier, full:n, heights };    // 画质档减株、换几何（scene-runtime applyShore）
  const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), pv=new THREE.Vector3(), col=new THREE.Color();
  for(let i=0;i<n;i++){
    // 丛内分布：中心密、边缘疏（两次随机取均值）；中心株略高
    const x=(rng()+rng()-1)*spec.spread[0], z=(rng()+rng()-1)*spec.spread[1];
    const centre=1-Math.min(1,Math.hypot(x/spec.spread[0], z/spec.spread[1]))*0.25;
    phases[i]=rng()*6.283+6.2832*(SOFT[type] ?? 0);
    q.setFromAxisAngle(UP, rng()*6.283);
    const k=rrange(rng,spec.s[0],spec.s[1]);
    s.set(k, k*centre*rrange(rng,0.9,1.1), k);
    heights[i]=s.y;
    pv.set(x, -0.025, z);
    mesh.setMatrixAt(i, m.compose(pv,q,s));
    const tint=rrange(rng,0.86,1.1);
    col.setRGB(tint*rrange(rng,0.95,1.05), tint, tint*rrange(rng,0.92,1.04));
    mesh.setColorAt(i,col);
  }
  if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
  return { object:mesh, obstacles:[] };
}
