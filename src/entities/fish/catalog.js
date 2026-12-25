// @ts-check
import { SPECIES } from './species.js';
import { SPECIES_META } from './species-meta.js';
import { ECOLOGY } from './ecology.js';

/* ================================================================
 * 物种目录：鱼种 ID / 顺序 / 上限 / 模型文件 / 编辑选项的唯一出处
 * ID 与顺序取自 SPECIES（存档、学校索引、调试接口都依赖这个顺序，不可改）；
 * 其余表按 ID 关联，tests/catalog.test.js 校验每张表都与 FISH_IDS 一一对应
 * 纯数据 + 纯函数，不碰 DOM / GLTFLoader，Node 单测可直接加载
 * ================================================================ */

/** 全部鱼种 ID，顺序 = SPECIES 顺序 @type {readonly string[]} */
export const FISH_IDS = Object.freeze(SPECIES.map(s => s.id));

/** 每种鱼单缸上限（School 按它预分配实例与状态数组） @type {Readonly<Record<string, number>>} */
export const FISH_MAX = Object.freeze({ tetra:40, gold:10, angel:8, cory:12, koi:6, clown:10, mandarin:6, ytang:6, btang:6, idol:4, guppy:10, betta:2, harlequin:24,
  rummy:30, ember:40, oto:10, ram:4, scalare:6, gourami:4 });

/** 物种 → GLB（public/ 下的相对路径）。两类：
 *  照片皮模型（淡水鱼来自 aquarium-editor，MIT；海水鱼 *-photo.glb 由 scripts/photo-fish 从照片生成）：
 *    单网格 + 照片贴图 + 鳍分区与游动参数，走 fish/photo-fish.js 的实例化游动着色器
 *  骨骼动画模型（锦鲤为用户提供）：走 fish-vat.js 的实例化蒙皮
 * 目录里另有 3 个 Quaternius 旧模型已不再引用（见 README），单测守住清单
 * @type {Readonly<Record<string, string>>} */
export const MODEL_FILES = Object.freeze({
  tetra: 'fish-models/species/species-neon.glb',
  gold:  'fish-models/species/species-ryukin.glb',
  angel: 'fish-models/species/species-butterfly-photo.glb',
  cory:  'fish-models/species/species-panda.glb',
  koi:   'fish-models/species/species-koi.glb',
  clown: 'fish-models/species/species-clown-photo.glb',
  mandarin: 'fish-models/species/species-mandarin-photo.glb',
  ytang: 'fish-models/species/species-ytang-photo.glb',
  btang: 'fish-models/species/species-btang-photo.glb',
  idol:  'fish-models/species/species-idol-photo.glb',
  guppy: 'fish-models/species/species-guppy.glb',
  betta: 'fish-models/species/species-betta.glb',
  harlequin: 'fish-models/species/species-harlequin.glb',
  rummy: 'fish-models/species/species-rummy.glb',
  ember: 'fish-models/species/species-ember.glb',
  oto:   'fish-models/species/species-oto.glb',
  ram:   'fish-models/species/species-ram.glb',
  scalare: 'fish-models/species/species-scalare.glb',
  gourami: 'fish-models/species/species-gourami.glb',
});

/** 不挡首帧的大模型：先用程序化身体，后台到位后原位换上（锦鲤单文件 2.5 MB） */
export const DEFER_MODELS = Object.freeze(['koi']);

/** 物种模型路径（图鉴预览与加载共用；没有模型的物种返回 null） @param {string} id */
export const speciesModelPath = id => Object.hasOwn(MODEL_FILES, id) ? MODEL_FILES[id] : null;

/** 首访小样路径（照片皮鱼都有，scripts/samples/build.mjs 生成；锦鲤没有） @param {string} id */
export const speciesSamplePath = id => Object.hasOwn(MODEL_FILES, id) && !DEFER_MODELS.includes(id) ? `samples/fish/${id}.bin` : null;

/** 启动加载计划：当前场景在场且有模型、又不在延后名单里的物种先等（挡首帧），其余全部后台补载
 * @param {Record<string, number>} fish 当前场景文档的鱼数
 * @param {readonly string[]} [defer]
 * @returns {{ blocking:string[], background:string[] }} 两组都按 FISH_IDS 顺序，互不重叠 */
export function modelLoadPlan(fish, defer = DEFER_MODELS){
  const blocking = FISH_IDS.filter(id => (fish[id] ?? 0) > 0 && speciesModelPath(id) && !defer.includes(id));
  const background = FISH_IDS.filter(id => speciesModelPath(id) && !blocking.includes(id));
  return { blocking, background };
}

/** 编辑器“放养数量”一行一种：显示名 + 栖层 + 上限，按 FISH_IDS 顺序
 * @returns {{ id:string, name:string, zone:string, max:number }[]} */
export function fishOptions(){
  return FISH_IDS.map(id => ({ id, name:SPECIES_META[id]?.name ?? id, zone:SPECIES_META[id]?.zone ?? '', max:FISH_MAX[id] }));
}

/** 目录自检：各关联表与 FISH_IDS 是否一一对应（单测用；返回缺漏/多余的描述，空数组 = 完整） */
export function catalogGaps(){
  /** @type {[string, Record<string, unknown>][]} */
  const tables = [['FISH_MAX', FISH_MAX], ['MODEL_FILES', MODEL_FILES], ['SPECIES_META', SPECIES_META], ['ECOLOGY', ECOLOGY]];
  const gaps = [];
  for(const [name, t] of tables){
    for(const id of FISH_IDS) if(!Object.hasOwn(t, id)) gaps.push(`${name} 缺 ${id}`);
    for(const id of Object.keys(t)) if(!FISH_IDS.includes(id)) gaps.push(`${name} 多出 ${id}`);
  }
  return gaps;
}
