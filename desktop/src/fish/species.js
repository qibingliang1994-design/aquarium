/* ================================================================
 * 桌面版鱼种表（规格 docs/desktop-fish-realism-spec.md）：与网页版各存一份，互不影响
 * 字段沿用网页版 FishSpec 里仿真要读的部分；行为全部复用现有的几种，只填参数。长度都按实物厘米写，1 单位 = 26 cm
 * REAL：重做过的鱼，模型在 assets/models/fish_<model>/；LEGACY：还没重做的，暂用网页版的数据与模型，做完一种挪走一种
 * ================================================================ */
import { SPECIES as WEB } from '../../../src/entities/fish/species.js';
import { cm } from '../dims.js';

/** @typedef {{ id:string, name:string, model:string, sl:number, ratio:number, count:number, L:number, H:number, max:{ v:number, of:'SL'|'TL' }, cv:number, temp:number[], skin:Record<string,any> } & Record<string,any>} DeskSpec
 *  sl 设计体长（不含尾鳍，cm）；ratio = 全长 / 体长；max 文献最大值；cv 同种个体体长的变异系数；temp 适宜水温（℃）；skin 着色参数（见 skin-real.js） */

/** 体轴波形，拟合 51 段硬骨鱼稳定巡游（0.5–2 全长/秒）的实测中线：头约晃 2.8% 全长，最稳处 2%，尾尖最大。三项之和与旧模型相同（0.105），只换形状不改幅度的口径
 *  数据 Di Santo 等 2021，CC0，zenodo.org/records/5646507。lambda = 波长 / 全长，实测四分位 0.81–1.13 */
const WAVE = [0.018,-0.057,0.144];
/** 转弯时身体哪一段弯（占全长，见 body.js 的 spineAt）：头骨不弯，弯曲从 46% 处起，再往尾巴传。实测日常转身的弯曲起点在 46.4 ± 10.5%（Howe & Astley 2020，大斑马鱼） */
const HINGE = [0.15,0.46,0.46,0.8];

/** 体长换算：仿真与缩放都用全长 @returns {DeskSpec} */
const real = o => { const L = cm(o.sl*o.ratio); return { ...o, L, H:L*o.deep, minSpeed:L*o.pace[0], maxSpeed:L*o.pace[1], schoolRad:L*o.near, senseR:2.2, hunts:true }; };

/** 同一种鱼按体长放大 k 倍：游速、间距跟着体长走 @param {DeskSpec} spec @param {number} k @returns {DeskSpec} */
export const sized = (spec, k) => real({ ...spec, sl:spec.sl*k });

/** @type {DeskSpec[]} */
export const REAL = [
  real({ id:'cardinal', name:'宝莲灯', model:'cardinal', sl:2.7, ratio:1.26, deep:0.26, count:24, max:{ v:3.0, of:'SL' }, cv:0.055, temp:[23,27],
    pace:[0.9,3.6], near:3.6, wSep:2.4, wAli:1.15, wCoh:1.0, wander:0.35, pectSwim:0.35, burst:0.75, band:[0.6,1.45], wave:{ env:WAVE, lambda:0.95, hinge:HINGE }, skin:{ shift:0.35, hue:0.12, deep:0.075, neon:1 } }),
  real({ id:'bitterling', name:'高体鳑鲏', model:'bitterling', sl:5.5, ratio:1.28, deep:0.36, count:12, max:{ v:9.2, of:'SL' }, cv:0.08, temp:[18,24],
    pace:[0.45,2.1], near:2.6, wSep:2.2, wAli:0.75, wCoh:0.7, wander:0.36, pectSwim:0.6, burst:0.5, band:[0.5,1.35], skin:{ shift:0.4, hue:0.12, deep:0.05, iris:0.04, irisRough:0.12, hen:0.45, henFat:-0.07, henKeep:0.12, buck:1.45 } }),
  real({ id:'swordtail', name:'剑尾鱼', model:'swordtail', sl:6.5, ratio:1.85, deep:0.14, count:3, max:{ v:14, of:'TL' }, cv:0.07, temp:[22,28],
    pace:[0.5,2.4], near:3.4, wSep:2.4, wAli:0.5, wCoh:0.45, wander:0.45, pectSwim:0.5, burst:0.6, band:[0.7,1.5], skin:{ shift:0.4, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 雄鱼：ratio 含剑；max 按含剑的全长从严算
  real({ id:'swordtailF', name:'剑尾鱼（雌）', model:'swordtailF', sl:7.5, ratio:1.38, deep:0.22, count:2, max:{ v:16, of:'TL' }, cv:0.07, temp:[22,28],
    pace:[0.45,2.2], near:3.4, wSep:2.4, wAli:0.5, wCoh:0.45, wander:0.4, pectSwim:0.5, burst:0.55, band:[0.6,1.4], skin:{ shift:0.4, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12, hen:1, henKeep:0.75, henFat:0.06 } }),   // 雌鱼：同一件雄鱼扫描去掉剑、换掉生殖足（scripts/fish/species/swordtailF.json）
  real({ id:'medaka', name:'青鳉', model:'medaka', sl:3.2, ratio:1.2, deep:0.22, count:16, max:{ v:4.0, of:'SL' }, cv:0.07, temp:[18,24],
    pace:[0.7,3.2], near:3.4, wSep:2.3, wAli:0.9, wCoh:0.8, wander:0.4, pectSwim:0.5, burst:0.7, band:[1.32,1.64], skin:{ shift:0.35, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12, morph:{ n:3, rgb:[0.60,0.23,0.055] } } }),   // 贴水面游；末尾 3 条是橙色品系（规格 2.2）
  real({ id:'medakaF', name:'青鳉（雌）', model:'medakaF', sl:3.3, ratio:1.2, deep:0.26, count:12, max:{ v:4.0, of:'SL' }, cv:0.07, temp:[18,24],
    pace:[0.65,3.0], near:3.4, wSep:2.3, wAli:0.9, wCoh:0.8, wander:0.4, pectSwim:0.5, burst:0.65, band:[1.32,1.64], skin:{ shift:0.35, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12, morph:{ n:2, rgb:[0.64,0.28,0.075] } } }),   // 雌鱼：另一件扫描（medaka-f），背鳍小、无缺刻，腹部饱满
  real({ id:'goby', name:'子陵吻虾虎', model:'goby', sl:5.3, ratio:1.23, deep:0.18, count:3, max:{ v:10, of:'TL' }, cv:0.08, temp:[15,25],
    pace:[0.25,2.0], near:4.0, wSep:2.6, wAli:0.1, wCoh:0.2, wander:0.3, pectSwim:0.8, burst:0.7, band:[0.3,0.8], hug:0.02, bottomRest:true, skin:{ shift:0.4, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 雄鱼（goby-m 扫描）；底栖：贴沙、趴停，不成群
  real({ id:'angelfish', name:'神仙鱼', model:'angelfish', sl:6.6, ratio:1.36, deep:0.68, count:5, max:{ v:10.5, of:'TL' }, cv:0.06, temp:[24,28],
    pace:[0.15,0.8], near:3.2, wSep:2.0, wAli:0.3, wCoh:0.45, wander:0.1, turn:1.8, pectSwim:0.9, burst:0.4, band:[0.7,1.3], skin:{ shift:0, hue:0.08, deep:0.05, iris:0.14, irisRough:0.12 } }),   // 照片路线（野生型，左右翻转的侧面照）；缓缓巡游
  real({ id:'pearl', name:'珍珠马甲', model:'pearl', sl:7.2, ratio:1.25, deep:0.31, count:3, max:{ v:12, of:'TL' }, cv:0.06, temp:[24,28],
    pace:[0.2,1.1], near:3.2, wSep:2.2, wAli:0.3, wCoh:0.4, wander:0.2, turn:1.6, pectSwim:0.9, burst:0.45, band:[0.9,1.45], breathe:true, gulpOffset:0.2, skin:{ shift:0, hue:0.08, deep:0.05, iris:0.04, irisRough:0.12, iridescence:0.42 } }),   // 三条鱼分别取实拍珠纹；中上层慢游，腹鳍是两根长丝
  real({ id:'harlequin', name:'三角灯', model:'harlequin', sl:2.8, ratio:1.37, deep:0.26, count:24, max:{ v:5.0, of:'TL' }, cv:0.07, temp:[22,27],
    pace:[0.8,3.4], near:3.4, wSep:2.3, wAli:1.1, wCoh:1.0, wander:0.35, pectSwim:0.4, burst:0.7, band:[0.5,1.3], wave:{ env:WAVE, lambda:0.95, hinge:HINGE }, skin:{ shift:0.35, hue:0.10, deep:0.06, iris:0.04, irisRough:0.12 } }),   // 照片路线（转正 18°、左右翻转）；成群慢游
  real({ id:'tanichthys', name:'唐鱼', model:'tanichthys', sl:2.5, ratio:1.22, deep:0.22, count:28, max:{ v:4.0, of:'TL' }, cv:0.06, temp:[18,22],
    pace:[0.9,3.6], near:3.4, wSep:2.3, wAli:1.1, wCoh:0.95, wander:0.35, pectSwim:0.4, burst:0.75, band:[0.75,1.45], wave:{ env:WAVE, lambda:0.95, hinge:HINGE }, skin:{ shift:0.35, hue:0.10, deep:0.05, iris:0.04, irisRough:0.12 } }),   // 照片路线（影棚黑底侧面照）；中上层成群
  real({ id:'rummy', name:'红鼻剪刀', model:'rummy', sl:3.2, ratio:1.32, deep:0.21, count:18, max:{ v:3.6, of:'SL' }, cv:0.06, temp:[23,26],
    pace:[0.9,3.6], near:3.6, wSep:2.4, wAli:1.2, wCoh:1.05, wander:0.32, pectSwim:0.35, burst:0.75, band:[0.6,1.45], wave:{ env:WAVE, lambda:0.95, hinge:HINGE }, skin:{ shift:0.35, hue:0.10, deep:0.06, iris:0.04, irisRough:0.12, iridescence:0.42, silver:1.2, darkFins:true } }),   // 照片路线（Petitellab.jpg，左右翻转，CC BY-SA）；紧密成群，替网页版的 tetra
  real({ id:'panda', name:'熊猫鼠', model:'panda', sl:3.4, ratio:1.27, deep:0.30, count:6, max:{ v:3.8, of:'SL' }, cv:0.05, temp:[22,25],
    pace:[0.25,2.2], near:3.0, wSep:2.6, wAli:0.35, wCoh:0.3, wander:0.3, turn:2.1, pectSwim:0.35, burst:0.6, band:[0.35,0.85], hug:0.03, bottomRest:true, skin:{ shift:0, hue:0.08, deep:0.05, iris:0.04, irisRough:0.12, darkFins:true } }),   // 照片路线（侧面照，口须另做细管）；底栖，三五成群贴沙找食
  real({ id:'stiphodon', name:'苏门答腊吸盘虾虎', model:'stiphodon', sl:4.0, ratio:1.29, deep:0.13, count:3, max:{ v:7.0, of:'SL' }, cv:0.07, temp:[20,28],
    pace:[0.2,1.6], near:4.0, wSep:2.6, wAli:0.1, wCoh:0.2, wander:0.3, pectSwim:0.6, burst:0.6, band:[0.45,1.1], hug:0.025, bottomRest:true, cling:true, skin:{ shift:0.4, hue:0.10, deep:0.05, iris:0.14, irisRough:0.12, iridescence:0.55 } }),   // 雄鱼，照片路线（Stiphodon ornatus.jpg，沿脊线摊直，CC BY 3.0）；接替小精灵：吸玻璃、趴石面啃藻
  real({ id:'chromis', name:'蓝绿光鳃雀鲷', model:'chromis', sl:3.676, ratio:1.36018, deep:0.345, count:12, max:{ v:10, of:'TL' }, cv:0.07, temp:[24,27],
    pace:[0.55,2.8], near:3.6, wSep:2.4, wAli:1.12, wCoh:1.05, wander:0.32, pectSwim:0.58, burst:0.7, band:[0.95,1.55], skin:{ shift:0.32, hue:0.12, deep:0.06, iris:0.04, irisRough:0.12, iridescence:0.52, silver:1.06 } }),
  real({ id:'ytang', name:'黄金吊', model:'ytang', sl:7.150092, ratio:1.258725, deep:0.446, count:2, max:{ v:20, of:'TL' }, cv:0.06, temp:[24,27],
    pace:[0.29,1.50], near:3.75, wSep:2.0, wAli:0.35, wCoh:0.35, wander:0.22, turn:2.2, pectSwim:0.6, burst:0.52, band:[0.68,1.48], skin:{ shift:0.35, hue:0.065, deep:0.05, iris:0.04, irisRough:0.12, iridescence:0.23, silver:0.55 } }),
  real({ id:'btang', name:'蓝吊', model:'btang', sl:7.057791, ratio:1.275187, deep:0.391, count:2, max:{ v:31, of:'TL' }, cv:0.06, temp:[24,27],
    pace:[0.27,1.46], near:3.46, wSep:2.0, wAli:0.35, wCoh:0.35, wander:0.24, turn:2.3, pectSwim:0.6, burst:0.56, band:[0.68,1.48], skin:{ shift:0.42, hue:0.055, deep:0.05, iris:0.04, irisRough:0.12, iridescence:0.75, silver:0.62, darkFins:true } }),
  real({ id:'clown', name:'公子小丑', model:'clown', sl:4.299, ratio:1.28168, deep:0.37, count:6, max:{ v:11, of:'TL' }, cv:0.15, temp:[24,27],
    pace:[0.5,2.25], near:3.5, wSep:2.0, wAli:0.6, wCoh:0.5, wander:0.22, turn:2.6, pectSwim:0.85, burst:0.55, band:[0.73,1.53], skin:{ shift:4.5, hue:0.08, deep:0.055, iris:0.036, irisRough:0.12, iridescence:0.35, darkFins:true } }),
  real({ id:'mandarin', name:'青麒麟', model:'mandarin', sl:3.906746, ratio:1.407821, deep:0.22, count:2, max:{ v:7, of:'TL' }, cv:0.06, temp:[24,27],
    pace:[0.19,1.13], near:3.13, wSep:2.2, wAli:0.2, wCoh:0.3, wander:0.12, turn:2.2, pectSwim:0.75, burst:0.52, band:[0.5,1.05], hug:0.05, bottomRest:true, skin:{ shift:0, hue:0.06, deep:0.05, iris:0.04, irisRough:0.12, iridescence:0.22, silver:0.48, darkFins:true } }),
  real({ id:'bannerfish', name:'马夫鱼', model:'bannerfish', sl:8.091684, ratio:1.235837, deep:0.581, count:2, max:{ v:21, of:'TL' }, cv:0.06, temp:[24,27],
    pace:[0.30,1.45], near:3.55, wSep:2.2, wAli:0.68, wCoh:0.66, wander:0.27, turn:2.3, pectSwim:0.64, burst:0.56, band:[0.7,1.39], skin:{ shift:0, hue:0.055, deep:0.052, iris:0.14, irisRough:0.12, iridescence:0.56, filmAtSilver:0.50, silver:0.86, darkFins:true } }),
  real({ id:'koi', name:'锦鲤', model:'koi', sl:10.115823, ratio:1.235688, deep:0.261, count:5, max:{ v:28, of:'SL' }, cv:0.075, temp:[18,24],
    pace:[0.14,0.90], near:3.1, wSep:2.1, wAli:0.25, wCoh:0.46, wander:0.18, turn:1.7, pectSwim:0.73, burst:0.45, band:[0.63,1.53], wave:{ env:WAVE, lambda:1.0, hinge:HINGE }, skin:{ shift:1.3, iridescence:0.85, hue:0.05, deep:0.046, iris:0.14, irisRough:0.12 } }),
  real({ id:'gold', name:'琉金', model:'gold', sl:5.750645, ratio:1.478095, deep:0.56, count:6, max:{ v:48, of:'TL' }, cv:0.051, temp:[18,24],
    lengths:[8.05,9,8.16,8,8.95,8.84], pace:[0.22,1.03], near:2.95, wSep:2.55, wAli:0.55, wCoh:0.39, wander:0.21, turn:1.55, pectSwim:0.9, burst:0.40, band:[0.67,1.38], skin:{ shift:1.3, iridescence:1, hue:0.06, deep:0.038, iris:0.08, irisRough:0.10 } }),
  real({ id:'ranchu', name:'兰寿', model:'ranchu', sl:5.9, ratio:1.27, deep:0.52, count:2, max:{ v:48, of:'TL' }, cv:0.07, temp:[18,24],
    pace:[0.16,0.88], near:2.9, wSep:2.55, wAli:0.32, wCoh:0.28, wander:0.17, turn:1.4, pectSwim:0.95, burst:0.34, band:[0.52,1.17], skin:{ shift:0, iridescence:0.65, hue:0.04, deep:0.038, iris:0.08, irisRough:0.10 } }),
  real({ id:'guppy', name:'孔雀鱼（雄）', model:'guppy', sl:2.45, ratio:1.55, deep:0.17, count:10, max:{ v:5, of:'TL' }, cv:0.075, temp:[22,26],
    pace:[0.55,2.6], near:3.1, wSep:2.2, wAli:0.46, wCoh:0.48, wander:0.42, turn:3, pectSwim:0.62, burst:0.74, band:[0.83,1.5], skin:{ shift:0, iridescence:0.4, hue:0.06, deep:0.05, iris:0.1, irisRough:0.12, darkFins:true } }),
];
const LEGACY = WEB.map(s=>REAL.find(r=>r.id===s.id) ?? ({ ...s, legacy:true }));   // 与网页版同名的重做鱼（三角灯、红鼻剪刀）就地顶替旧版：网页版的顺序不变，同一个名字也不会出两群
/** 全部能放进缸里的鱼，顺序固定（模拟按这个顺序算，换序会改轨迹） @type {any[]} */
export const SPECIES = [...LEGACY, ...REAL.filter(r=>!WEB.some(s=>s.id===r.id))];
/** 查一种鱼；写错名字立刻报错，不再悄悄少一种 @param {string} id */
export function speciesOf(id){ const s = SPECIES.find(o=>o.id===id); if(!s) throw new Error(`没有这种鱼：${id}（桌面版鱼种表 src/fish/species.js）`); return s; }
/** 同一群里每条的大小（1 = 设计体长）：按正态分布均匀取分位，再按编号打散，变异系数正好是 cv，最大最小不超过两倍标准差；没写 cv 的鱼全是 1。逐尾定了全长的个体按花色顺序取值 @param {{ count:number, cv?:number, lengths?:number[] }} spec @returns {number[]} */
export function sizes({ count:n, cv=0, lengths }){
  if(lengths && n===lengths.length){
    const avg = lengths.reduce((a,b)=>a+b,0)/n;
    return lengths.map(v=>v/avg);
  }
  const z = Array.from({ length:n }, (_,i)=>{ const p = ((i*0.6180340+0.37)%1)*0.96+0.02; return 4.91*(p**0.14-(1-p)**0.14); }), mean = z.reduce((a,b)=>a+b,0)/n, sd = Math.sqrt(z.reduce((a,b)=>a+(b-mean)**2,0)/n) || 1;
  return z.map(v=>1+cv*Math.max(-2, Math.min(2, (v-mean)/sd)));
}
/** 鱼单 → 要加载的资产目录 @param {Record<string,number>} counts */
export const fishModels = counts => Object.entries(counts).filter(([,n])=>n>0).map(([id])=>speciesOf(id)).filter(s=>!s.legacy).map(s=>`fish_${s.model}`);
