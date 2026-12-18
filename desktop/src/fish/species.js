/* ================================================================
 * 桌面版鱼种表（规格 docs/desktop-fish-realism-spec.md）：与网页版各存一份，互不影响
 * 字段沿用网页版 FishSpec 里仿真要读的部分；行为全部复用现有的几种，只填参数。长度都按实物厘米写，1 单位 = 26 cm
 * REAL：重做过的鱼，模型在 assets/models/fish_<model>/；LEGACY：还没重做的，暂用网页版的数据与模型，做完一种挪走一种
 * ================================================================ */
import { SPECIES as WEB } from '../../../src/entities/fish/species.js';
import { cm } from '../dims.js';

/** @typedef {{ id:string, name:string, model:string, sl:number, ratio:number, count:number, L:number, H:number, max:{ v:number, of:'SL'|'TL' }, cv:number, temp:number[], skin:Record<string,any> } & Record<string,any>} DeskSpec
 *  sl 设计体长（不含尾鳍，cm）；ratio = 全长 / 体长；max 文献最大值；cv 同种个体体长的变异系数；temp 适宜水温（℃）；skin 着色参数（见 skin-real.js） */

/** 体长换算：仿真与缩放都用全长 @returns {DeskSpec} */
const real = o => { const L = cm(o.sl*o.ratio); return { ...o, L, H:L*o.deep, minSpeed:L*o.pace[0], maxSpeed:L*o.pace[1], schoolRad:L*o.near, senseR:2.2, hunts:true }; };

/** @type {DeskSpec[]} */
export const REAL = [
  real({ id:'cardinal', name:'宝莲灯', model:'cardinal', sl:2.7, ratio:1.26, deep:0.26, count:24, max:{ v:3.0, of:'SL' }, cv:0.055, temp:[23,27],
    pace:[0.9,3.6], near:3.6, wSep:2.4, wAli:1.15, wCoh:1.0, wander:0.35, pectSwim:0.35, burst:0.75, band:[0.6,1.45], skin:{ shift:0.35, hue:0.12, deep:0.075, neon:1 } }),
  real({ id:'bitterling', name:'高体鳑鲏', model:'bitterling', sl:5.5, ratio:1.28, deep:0.36, count:14, max:{ v:9.2, of:'SL' }, cv:0.08, temp:[18,24],
    pace:[0.45,2.1], near:2.6, wSep:2.2, wAli:0.75, wCoh:0.7, wander:0.36, pectSwim:0.6, burst:0.5, band:[0.5,1.35], skin:{ shift:0.4, hue:0.12, deep:0.05, hen:0.45, henFat:-0.07, henKeep:0.12, buck:1.45 } }),
];
const LEGACY = WEB.map(s=>({ ...s, legacy:true }));
/** 全部能放进缸里的鱼，顺序固定（模拟按这个顺序算，换序会改轨迹） @type {any[]} */
export const SPECIES = [...LEGACY, ...REAL];
/** 查一种鱼；写错名字立刻报错，不再悄悄少一种 @param {string} id */
export function speciesOf(id){ const s = SPECIES.find(o=>o.id===id); if(!s) throw new Error(`没有这种鱼：${id}（桌面版鱼种表 src/fish/species.js）`); return s; }
/** 同一群里每条的大小（1 = 设计体长）：按正态分布均匀取分位，再按编号打散，变异系数正好是 cv，最大最小不超过两倍标准差；没写 cv 的鱼全是 1 @param {{ count:number, cv?:number }} spec @returns {number[]} */
export function sizes({ count:n, cv=0 }){
  const z = Array.from({ length:n }, (_,i)=>{ const p = ((i*0.6180340+0.37)%1)*0.96+0.02; return 4.91*(p**0.14-(1-p)**0.14); }), mean = z.reduce((a,b)=>a+b,0)/n, sd = Math.sqrt(z.reduce((a,b)=>a+(b-mean)**2,0)/n) || 1;
  return z.map(v=>1+cv*Math.max(-2, Math.min(2, (v-mean)/sd)));
}
/** 鱼单 → 要加载的资产目录 @param {Record<string,number>} counts */
export const fishModels = counts => Object.entries(counts).filter(([,n])=>n>0).map(([id])=>speciesOf(id)).filter(s=>!s.legacy).map(s=>`fish_${s.model}`);
