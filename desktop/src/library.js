/* ================================================================
 * 资产登记：场景数据里的资产名 → 怎么加载、默认怎么着色；水草物种 → 用哪件资产、叶色、摆幅
 * ================================================================ */
import { fishModels } from './fish/species.js';

/** role 决定加载哪些贴图与默认着色。lod：有减面版 @type {Record<string, { role:'stone'|'wood'|'leaf'|'coral'|'prop', lod?:boolean, tint?:number[], k?:number, film?:number, grime?:number, vdown?:boolean }>} */
export const ASSETS = {
  boulder_01:             { role:'stone', lod:true, tint:[0.56,0.58,0.60], k:1.1, grime:0.6 },
  namaqualand_boulder_05: { role:'stone', lod:true, tint:[0.60,0.62,0.64], k:1.1, grime:0.6 },
  namaqualand_stones_01:  { role:'stone', lod:true, tint:[0.72,0.75,0.78], k:1, film:0.08 },
  dry_branches_medium_01: { role:'wood', tint:[0.92,0.70,0.52], k:1.2, film:0.22, grime:0.3 },
  weed_plant_02:{ role:'leaf' }, anthurium_botany_01:{ role:'leaf' }, fern_02:{ role:'leaf' }, nettle_plant:{ role:'leaf' }, periwinkle_plant:{ role:'leaf' },
};
/** 资产所属类别的默认值：子任务交付的新资产按命名前缀归类，不必逐件登记 */
export function assetInfo(name){
  if(ASSETS[name]) return ASSETS[name];
  if(/^moss_/.test(name)) return { role:'leaf' };
  if(/^plant_/.test(name)) return { role:'leaf', lod:true };
  if(/^stone_seiryu/.test(name)) return { role:'stone', lod:true, vdown:true, tint:[1.0,0.93,0.84], grime:0.45 };   // 扫描石面偏蓝，压回实物的冷灰
  if(/^wood_/.test(name)) return { role:'wood', lod:true, k:1.1, film:0.2, grime:0.3 };
  if(/^coral_rock/.test(name)) return { role:'stone', lod:true, film:0.1, grime:0.45 };
  if(/^coral_/.test(name)) return { role:'coral', lod:true };
  if(/^prop_/.test(name)) return { role:'prop', lod:true, vdown:true, film:0.06, grime:0.2 };
  return { role:'stone', lod:true, vdown:/^stone_/.test(name), grime:0.5 };
}
/**
 * 水草物种。tint 成叶色调、young 顶芽色调（都是对贴图反照率的乘数）；wide 株幅上限 = 高度 × wide；amp 摆幅；
 * lay 基座顺坡倾斜的程度（横走根茎、铺地的草才给，直立的草只下沉不歪）；clash 允许扎进硬景的叶片比例（附生种可以高一点）；mirror：扫描件不足 6 件独立形态时用镜像补
 * @type {Record<string, { a:string, tint:number[], young:number[], wide:number, amp:number, mirror?:boolean, lay?:number, stiff?:number, clash?:number, edge?:number, side?:number }>}
 */
export const SPECIES = {
  nettle:{ a:'nettle_plant',        wide:0.75, tint:[1.05,1.25,0.62], young:[1.55,1.6,0.7],  amp:0.085, mirror:true },
  stem:  { a:'periwinkle_plant',    wide:0.8,  tint:[1.55,0.62,0.50], young:[2.5,0.80,0.62], amp:0.075, mirror:true },
  sword: { a:'anthurium_botany_01', wide:1.5,  tint:[1.5,1.75,0.85],  young:[2.1,2.2,1.0],   amp:0.05,  mirror:true },
  fern:  { a:'fern_02',             wide:1.7,  tint:[1.1,1.3,0.75],   young:[1.6,1.75,0.8],  amp:0.045, mirror:true, clash:0.12 },
  // 沉水叶实种（scripts/plants）：叶色、叶龄已烘进图集，色调只做高度上的轻微偏移；株高按资产原大 ÷ 0.26 m
  rotala:    { a:'plant_rotala',     wide:0.62, tint:[0.74,0.80,0.60], young:[1.08,0.82,0.66], amp:0.05,  stiff:1.8 },
  ludwigia:  { a:'plant_ludwigia',   wide:0.62, tint:[0.80,0.70,0.56], young:[0.98,0.44,0.35], amp:0.045, stiff:1.8 },
  stemgreen: { a:'plant_stemgreen',  wide:0.55, tint:[0.68,0.80,0.56], young:[0.78,0.90,0.50], amp:0.05,  stiff:1.8 },
  pearl:     { a:'plant_pearl',      wide:1.15, tint:[0.66,0.80,0.56], young:[0.78,0.90,0.54], amp:0.07,  stiff:1.5 },
  stellata:  { a:'plant_stellata',   wide:0.80, tint:[0.80,0.82,0.64], young:[1.02,0.74,0.62], amp:0.04,  stiff:1.8 },
  // side：贴侧玻璃的叶片允许被玻璃压平（切掉）的比例。地毯草本来就长到玻璃边，不放宽就会留一条露土的沟
  carpet:    { a:'plant_montecarlo', wide:6.0,  tint:[0.66,0.80,0.56], young:[0.78,0.90,0.52], amp:0.012, stiff:1.5, lay:0.9, clash:0.02, edge:0.13, side:0.5 },
  java:      { a:'plant_java',       wide:2.6,  tint:[0.84,0.94,0.80], young:[1.10,1.04,0.82], amp:0.03,  stiff:2.0, lay:0.9, clash:0.05 },
  amazon:    { a:'plant_crown',      wide:1.9,  tint:[0.62,0.78,0.52], young:[0.80,0.84,0.52], amp:0.035, stiff:1.9 },
  vallis:    { a:'plant_vallis',     wide:0.7,  tint:[0.76,0.88,0.66], young:[0.94,0.98,0.70], amp:0.10,  stiff:1.5 },
  crypt:     { a:'plant_crypt',      wide:2.7,  tint:[0.84,0.92,0.70], young:[1.04,0.92,0.68], amp:0.025, stiff:2.0, clash:0.03 },
};
/** 随水流轻摆的软体：尖端摆幅（米，模型空间）与快慢 @type {Record<string,[number,number]>} */
export const SOFT = { coral_anemone:[0.0075,0.85], coral_leather:[0.0016,0.55], coral_seafan:[0.0050,0.60] };

/** 一个场景要加载的全部模型与平铺材质 @param {import('./scenes/schema.js').SceneDef} def */
export function sceneAssets(def){
  const m = new Set(), s = new Set([def.bed.soil.a, def.bed.sand.a]);
  for(const l of [def.rocks, def.props, def.wood, def.corals, def.moss]) for(const o of l ?? []) m.add(o.a);
  if(def.pebbles) m.add(def.pebbles.a);
  if(def.land?.shingle) m.add(def.land.shingle.a); if(def.land?.cobble) m.add(def.land.cobble.a); if(def.land?.curb) m.add(def.land.curb.a); for(const h of def.land?.herbs ?? []) m.add(h.a);
  for(const [sp] of def.plants ?? []){ if(!SPECIES[sp]) throw new Error(`未登记的水草物种：${sp}`); m.add(SPECIES[sp].a); }
  // 要长苔的宿主：连同撒布点一起加载（沉木 *_moss.json，苔石 *_anchors.json）
  const all = [...(def.rocks ?? []).map((o,i)=>[o.id ?? `rock-${i}`,o.a]), ...(def.wood ?? []).map((o,i)=>[o.id ?? `wood-${i}`,o.a])], hosts = new Map((def.moss ?? []).flatMap(M=>M.on).map(id=>all.find(v=>v[0]===id)?.[1]).filter(Boolean).map(a=>[a, a.startsWith('wood_') ? 'moss' : 'anchors']));
  return { models:[...m], surfaces:[...s], hosts, fish:fishModels(def.fish ?? {}) };
}
