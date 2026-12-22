/* 灯光预设与存档清洗（纯数据、纯函数）。预设 id 的 day / dusk / night 与旧存档一致，含义不变 */
import { DAY_ROOM, DUSK_ROOM, makePlan } from './schedule.js';

const num = v => typeof v==='number' && Number.isFinite(v), unit = v => num(v) ? Math.max(0, Math.min(1, v)) : null;
/** @typedef {{ name:string, ch:Record<string,number>, master?:number, day?:number, room:number, tint?:number[] }} Preset */
/** @type {Record<string,Preset>} */
/** 空地上的月光比缸里那盏夜灯亮得多，天也不全黑 */
const MOONLIT = [0.50,0.70,1], COMMON = {
  day:  { name:'日光', ch:{ white:1 }, day:1, room:DAY_ROOM },
  dusk: { name:'黄昏', ch:{ white:1 }, master:0.45, room:DUSK_ROOM, tint:[1,0.80,0.58] },
  night:{ name:'夜灯', ch:{ moon:1 }, room:0.035 },
};
/** @typedef {'reef'|'fresh'|'wild'} Kind 礁缸灯、水草灯、自然水域的天光 */
/** @type {Record<Kind, Record<string,Preset>>} */
export const PRESETS = {
  reef: { day:{ ...COMMON.day, tint:[0.80,0.92,1] }, coral:{ name:'珊瑚', ch:{ white:0.55, blue:0.35, royal:0.50, violet:0.30 }, day:1, room:0.32 }, deep:{ name:'深海蓝', ch:{ white:0.03, blue:0.35, royal:1, violet:0.80 }, room:0.06 }, dusk:COMMON.dusk, night:COMMON.night },
  fresh:{ day:COMMON.day, plant:{ name:'水草', ch:{ white:0.30, red:0.90, green:0.84, blue:0.51 }, day:1, room:0.36 }, dusk:COMMON.dusk, night:COMMON.night },
  wild: { day:{ ...COMMON.day, name:'白天' }, dusk:{ ...COMMON.dusk, name:'傍晚', master:0.85, room:0.26, tint:[1,0.72,0.45] }, night:{ name:'月夜', ch:{ white:0.16, moon:1 }, room:0.14, tint:MOONLIT } },
};
const LOOK = {
  reef: { noon:{ white:0.8, blue:0.30, royal:0.40, violet:0.25 }, dawn:{ white:0.03, blue:0.18, royal:0.45, violet:0.35 } },
  fresh:{ noon:{ white:1, red:0.07, green:0.05, blue:0.1 }, dawn:{ white:0.22, red:0.064, green:0, blue:0 }, dawnTint:[1,0.80,0.58] },
  wild: { noon:{ white:1 }, dawn:{ white:0.55 }, dawnTint:[1,0.70,0.42], moon:{ ch:{ white:0.16 }, room:0.14, tint:MOONLIT }, dark:0.10 },
};
export const DEFAULT_TIMES = { on:'10:00', off:'20:00', ramp:60, moon:120 };
/** 太阳不按开关灯的钟点走 */
const SUN_TIMES = { on:'06:00', off:'18:30', ramp:100, moon:600 };
/** @param {string[]} channels @returns {Kind} */
export const kindOf = channels => channels.includes('royal') ? 'reef' : channels.includes('red') ? 'fresh' : 'wild';
const timesOf = kind => kind==='wild' ? SUN_TIMES : DEFAULT_TIMES;
/** @param {Kind} kind @param {typeof DEFAULT_TIMES} [times] */
export const planFor = (kind, times=timesOf(kind)) => makePlan(times, LOOK[kind]);

/** 预设 / 存档 → 交给灯的完整状态 @param {Partial<Preset>&{ zones?:number[] }} p @param {string[]} channels */
export const toState = (p, channels) => ({ day:p.day ?? 0, master:p.master ?? 1, zones:p.zones ?? [1,1,1], ch:Object.fromEntries(channels.map(c=>[c, p.ch?.[c] ?? 0])), room:p.room ?? 1, tint:p.tint ?? [1,1,1] });

/** 一口缸的灯光存档：mode = preset 用预设原样，custom 用调整过的预设，plan 跟随本地时间。
 * 调整只跟着当前预设，换走就丢，换回来是原样。dim 跟随时间时的总亮度。
 * screen 背光板：null 跟随主灯；0..1 独立，换预设、调主灯、走作息都不动它
 * @typedef {{ mode:'preset'|'custom'|'plan', preset:string, ch:Record<string,number>, master:number, zones:number[], room:number, tint:number[], times:typeof DEFAULT_TIMES, dim:number, screen:number|null }} Saved */
/** 清洗存档。认不出的通道、预设、时间一律回默认；old 是旧版全局的预设名 @param {any} raw @param {string[]} channels @param {string|null} [old] @returns {Saved} */
export function cleanSaved(raw, channels, old=null){
  const kind = kindOf(channels), set = PRESETS[kind], d = raw && typeof raw==='object' ? raw : {}, own = k => typeof k==='string' && Object.hasOwn(set, k), preset = own(d.preset) ? d.preset : own(old) ? /** @type {string} */ (old) : 'day';
  const base = toState(set[preset], channels), t = d.times && typeof d.times==='object' ? d.times : {}, plain = timesOf(kind), times = { ...plain };
  for(const k of ['on','off']) if(typeof t[k]==='string' && /^\d{1,2}:\d{2}$/.test(t[k])) times[k] = t[k];
  if(num(t.ramp)) times.ramp = Math.max(5, Math.min(240, t.ramp)); if(num(t.moon)) times.moon = Math.max(0, Math.min(600, t.moon));
  if(!planFor(kind, times).length){ times.on = plain.on; times.off = plain.off; }
  const look = (v, b) => ({ ch:Object.fromEntries(channels.map(c=>[c, unit(v.ch?.[c]) ?? b.ch[c]])), master:unit(v.master) ?? b.master, room:unit(v.room) ?? b.room, tint:Array.isArray(v.tint) && v.tint.length===3 ? v.tint.map(x=>unit(x) ?? 1) : b.tint });
  const mode = ['preset','custom','plan'].includes(d.mode) ? d.mode : 'preset', mine = look(d.mode==='preset' ? base : d, base);
  return { mode, preset, ...mine, dim:unit(d.dim) ?? 1, screen:unit(d.screen),
    zones:Array.isArray(d.zones) && d.zones.length===3 ? d.zones.map(v=>unit(v) ?? 1) : [1,1,1], times };
}
