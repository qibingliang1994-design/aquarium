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
  real({ id:'swordtail', name:'剑尾鱼', model:'swordtail', sl:6.5, ratio:1.85, deep:0.14, count:3, max:{ v:14, of:'TL' }, cv:0.07, temp:[22,28],
    pace:[0.5,2.4], near:3.4, wSep:2.4, wAli:0.5, wCoh:0.45, wander:0.45, pectSwim:0.5, burst:0.6, band:[0.7,1.5], skin:{ shift:0.4, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 雄鱼：ratio 含剑；max 按含剑的全长从严算
  real({ id:'swordtailF', name:'剑尾鱼（雌）', model:'swordtailF', sl:7.5, ratio:1.38, deep:0.22, count:2, max:{ v:16, of:'TL' }, cv:0.07, temp:[22,28],
    pace:[0.45,2.2], near:3.4, wSep:2.4, wAli:0.5, wCoh:0.45, wander:0.4, pectSwim:0.5, burst:0.55, band:[0.6,1.4], skin:{ shift:0.4, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12, hen:1, henKeep:0.75, henFat:0.06 } }),   // 雌鱼：同一件雄鱼扫描去掉剑、换掉生殖足（scripts/fish/species/swordtailF.json）
  real({ id:'medaka', name:'青鳉', model:'medaka', sl:3.2, ratio:1.2, deep:0.22, count:16, max:{ v:4.0, of:'SL' }, cv:0.07, temp:[18,24],
    pace:[0.7,3.2], near:3.4, wSep:2.3, wAli:0.9, wCoh:0.8, wander:0.4, pectSwim:0.5, burst:0.7, band:[1.05,1.5], skin:{ shift:0.35, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 贴水面游
  real({ id:'medakaF', name:'青鳉（雌）', model:'medakaF', sl:3.3, ratio:1.2, deep:0.26, count:12, max:{ v:4.0, of:'SL' }, cv:0.07, temp:[18,24],
    pace:[0.65,3.0], near:3.4, wSep:2.3, wAli:0.9, wCoh:0.8, wander:0.4, pectSwim:0.5, burst:0.65, band:[1.05,1.5], skin:{ shift:0.35, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 雌鱼：另一件扫描（medaka-f），背鳍小、无缺刻，腹部饱满
  real({ id:'goby', name:'子陵吻虾虎', model:'goby', sl:5.3, ratio:1.23, deep:0.18, count:3, max:{ v:10, of:'TL' }, cv:0.08, temp:[15,25],
    pace:[0.25,2.0], near:4.0, wSep:2.6, wAli:0.1, wCoh:0.2, wander:0.3, pectSwim:0.8, burst:0.7, band:[0.3,0.8], hug:0.02, bottomRest:true, skin:{ shift:0.4, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 雄鱼（goby-m 扫描）；底栖：贴沙、趴停，不成群
  real({ id:'angelfish', name:'神仙鱼', model:'angelfish', sl:6.6, ratio:1.36, deep:0.68, count:5, max:{ v:10.5, of:'TL' }, cv:0.06, temp:[24,28],
    pace:[0.15,0.8], near:3.2, wSep:2.0, wAli:0.3, wCoh:0.45, wander:0.1, turn:1.8, pectSwim:0.9, burst:0.4, band:[0.7,1.3], skin:{ shift:0.35, hue:0.08, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 照片路线（野生型，左右翻转的侧面照）；缓缓巡游
  real({ id:'pearl', name:'珍珠马甲', model:'pearl', sl:7.2, ratio:1.25, deep:0.31, count:3, max:{ v:12, of:'TL' }, cv:0.06, temp:[24,28],
    pace:[0.2,1.1], near:3.2, wSep:2.2, wAli:0.3, wCoh:0.4, wander:0.2, turn:1.6, pectSwim:0.9, burst:0.45, band:[0.9,1.45], skin:{ shift:0.35, hue:0.08, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 照片路线（左右翻转）；中上层慢游，腹鳍是两根长丝
  real({ id:'harlequin', name:'三角灯', model:'harlequin', sl:2.8, ratio:1.37, deep:0.26, count:20, max:{ v:5.0, of:'TL' }, cv:0.07, temp:[22,27],
    pace:[0.8,3.4], near:3.4, wSep:2.3, wAli:1.1, wCoh:1.0, wander:0.35, pectSwim:0.4, burst:0.7, band:[0.5,1.3], skin:{ shift:0.35, hue:0.10, deep:0.06, iris:0.14, irisRough:0.12 } }),   // 照片路线（转正 18°、左右翻转）；成群慢游
  real({ id:'tanichthys', name:'唐鱼', model:'tanichthys', sl:2.5, ratio:1.22, deep:0.22, count:32, max:{ v:4.0, of:'TL' }, cv:0.06, temp:[18,22],
    pace:[0.9,3.6], near:3.4, wSep:2.3, wAli:1.1, wCoh:0.95, wander:0.35, pectSwim:0.4, burst:0.75, band:[0.75,1.45], skin:{ shift:0.35, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 照片路线（影棚黑底侧面照）；中上层成群
  real({ id:'rummy', name:'红鼻剪刀', model:'rummy', sl:3.2, ratio:1.32, deep:0.21, count:24, max:{ v:3.6, of:'SL' }, cv:0.06, temp:[23,26],
    pace:[0.9,3.6], near:3.6, wSep:2.4, wAli:1.2, wCoh:1.05, wander:0.32, pectSwim:0.35, burst:0.75, band:[0.6,1.45], skin:{ shift:0.35, hue:0.10, deep:0.06, iris:0.14, irisRough:0.12 } }),   // 照片路线（Petitellab.jpg，左右翻转，CC BY-SA）；紧密成群，替网页版的 tetra
  real({ id:'panda', name:'熊猫鼠', model:'panda', sl:3.4, ratio:1.27, deep:0.30, count:6, max:{ v:3.8, of:'SL' }, cv:0.05, temp:[22,25],
    pace:[0.25,2.2], near:3.0, wSep:2.6, wAli:0.35, wCoh:0.3, wander:0.5, pectSwim:0.35, burst:0.6, band:[0.35,0.85], hug:0.03, bottomRest:true, skin:{ shift:0.35, hue:0.08, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 照片路线（侧面照，口须另做细管）；底栖，三五成群贴沙找食
  real({ id:'stiphodon', name:'苏门答腊吸盘虾虎', model:'stiphodon', sl:4.0, ratio:1.29, deep:0.13, count:3, max:{ v:7.0, of:'SL' }, cv:0.07, temp:[20,28],
    pace:[0.2,1.6], near:4.0, wSep:2.6, wAli:0.1, wCoh:0.2, wander:0.3, pectSwim:0.6, burst:0.6, band:[0.45,1.1], hug:0.025, bottomRest:true, cling:true, skin:{ shift:0.4, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 雄鱼，照片路线（Stiphodon ornatus.jpg，沿脊线摊直，CC BY 3.0）；接替小精灵：吸玻璃、趴石面啃藻
];
const LEGACY = WEB.map(s=>REAL.find(r=>r.id===s.id) ?? ({ ...s, legacy:true }));   // 与网页版同名的重做鱼（三角灯、红鼻剪刀）就地顶替旧版：网页版的顺序不变，同一个名字也不会出两群
/** 全部能放进缸里的鱼，顺序固定（模拟按这个顺序算，换序会改轨迹） @type {any[]} */
export const SPECIES = [...LEGACY, ...REAL.filter(r=>!WEB.some(s=>s.id===r.id))];
/** 查一种鱼；写错名字立刻报错，不再悄悄少一种 @param {string} id */
export function speciesOf(id){ const s = SPECIES.find(o=>o.id===id); if(!s) throw new Error(`没有这种鱼：${id}（桌面版鱼种表 src/fish/species.js）`); return s; }
/** 同一群里每条的大小（1 = 设计体长）：按正态分布均匀取分位，再按编号打散，变异系数正好是 cv，最大最小不超过两倍标准差；没写 cv 的鱼全是 1 @param {{ count:number, cv?:number }} spec @returns {number[]} */
export function sizes({ count:n, cv=0 }){
  const z = Array.from({ length:n }, (_,i)=>{ const p = ((i*0.6180340+0.37)%1)*0.96+0.02; return 4.91*(p**0.14-(1-p)**0.14); }), mean = z.reduce((a,b)=>a+b,0)/n, sd = Math.sqrt(z.reduce((a,b)=>a+(b-mean)**2,0)/n) || 1;
  return z.map(v=>1+cv*Math.max(-2, Math.min(2, (v-mean)/sd)));
}
/** 鱼单 → 要加载的资产目录 @param {Record<string,number>} counts */
export const fishModels = counts => Object.entries(counts).filter(([,n])=>n>0).map(([id])=>speciesOf(id)).filter(s=>!s.legacy).map(s=>`fish_${s.model}`);
