/* ================================================================
 * 只换一种鱼的贴图与网格，不重开页面。开发用（tools/live.py 经 __dt.swapFish 调），正式界面不调用
 * 贴图写进原来那张压缩纹理，网格换掉原几何体的属性 → 材质、折射像代理都不用动
 * 牵动模拟或着色常量的改动换不了：返回原因，由调用方整页刷新
 * ================================================================ */
import { loadFishAsset } from '../assets.js';
import { checkReal } from './check.js';
import { photoShape } from './body.js';

const MAPS = /** @type {const} */ (['alb','nor','orm']), same = (a, b) => JSON.stringify(a)===JSON.stringify(b);

/** @param {{ fish:any, fishes:any[], bc:any }} ctx fishes 是 main.js 载入的鱼资产 @returns {(names:string[])=>Promise<string>} 空串 = 换好了 */
export function createSwap({ fish, fishes, bc }){
  return async names => {
    if(!bc) return '没有贴图压缩'; const jobs = [];
    for(const name of names){
      const old = fishes.find(a=>a.name===name), i = fish.schools.findIndex(s=>!s.spec.legacy && `fish_${s.spec.model}`===name); if(!old || i<0) continue;          // 这一页没有这种鱼
      if(old.meta.slice) return `${name} 前向索引需要重建`;
      const now = await loadFishAsset(name); checkReal(fish.schools[i].spec, now);
      if(!same(now.meta, old.meta)) return `${name} 步态或尺寸参数变了`;
      if(MAPS.some(k=>now[k].image.width!==old[k].image.width || now[k].image.height!==old[k].image.height)) return `${name} 图集尺寸变了`;
      if(!same(photoShape(now.geometry, now.meta.swim), photoShape(old.geometry, old.meta.swim))) return `${name} 体形变了，碰撞要重算`;
      jobs.push({ old, now, geo:fish.meshes[i].geometry });
    }
    for(const { old, now, geo } of jobs){
      for(const k of MAPS) bc(now[k], k==='nor' ? 'normal' : 'color', old[k]);
      geo.dispose(); geo.setIndex(now.geometry.index); geo.index.needsUpdate = true;                        // 先释放再换：缓存的旧缓冲随之作废
      for(const n of Object.keys(geo.attributes)){ geo.setAttribute(n, now.geometry.attributes[n]); geo.attributes[n].needsUpdate = true; }
      old.geometry = now.geometry;
    }
    return '';
  };
}
