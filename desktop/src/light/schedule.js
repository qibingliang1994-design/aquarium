/* ================================================================
 * 光周期（纯函数）：一天 = 若干时间点，每点写明各通道、室内光与色调，点与点之间平滑过渡
 * 某时刻的灯只由时刻决定：随时开关页面、休眠唤醒、改系统时间，结果都一样
 * ================================================================ */
import { parseClock } from '../../../src/systems/light-timer.js';

export const DAY = 1440;
export const DAY_ROOM = 0.42, DUSK_ROOM = 0.18;     // 预设与作息共用室内光，缸灯光谱各自独立
/** t 分钟 0..1440；ch 各通道 0..1；room 室内光 0..1；day 白天曝光和背光板调节权重；tint 整灯色调
 * @typedef {{ t:number, ch:Record<string,number>, room:number, day?:number, tint?:number[] }} Point */

/** 当天第几分钟（带小数） @param {Date} d */
export const minuteOf = d => d.getHours()*60+d.getMinutes()+d.getSeconds()/60+d.getMilliseconds()/6e4;
const ease = t => t*t*(3-2*t), WHITE = [1,1,1];

/** 时刻 m 的灯。只有一个点时全天不变；没有点时返回 null @param {Point[]} points 按 t 升序 @param {number} m */
export function lightAt(points, m){
  if(!points.length) return null;
  const q = ((m%DAY)+DAY)%DAY, n = points.length; let i = points.findLastIndex(p=>p.t<=q); if(i<0) i = n-1;
  const a = points[i], b = points[(i+1)%n], span = ((b.t-a.t)%DAY+DAY)%DAY, k = span ? ease((((q-a.t)%DAY+DAY)%DAY)/span) : 0, mix = (x,y) => x+(y-x)*k;
  const ch = /** @type {Record<string,number>} */ ({}); for(const c of new Set([...Object.keys(a.ch), ...Object.keys(b.ch)])) ch[c] = mix(a.ch[c] ?? 0, b.ch[c] ?? 0);
  return { ch, day:mix(a.day ?? 0, b.day ?? 0), room:mix(a.room, b.room), tint:WHITE.map((w,j)=>mix(a.tint?.[j] ?? w, b.tint?.[j] ?? w)) };
}

/** 由作息生成时间点：日出先蓝后白，正午全开，日落反过来，之后月光，到点熄灯。熄灯后留一点室内光，能看出缸的轮廓，不是一块黑屏
 * @param {{ on:string, off:string, ramp:number, moon:number }} o ramp 日出 / 日落各几分钟，moon 日落后月光亮几分钟（0 = 不要）
 * @param {{ noon:Record<string,number>, dawn:Record<string,number>, dawnTint?:number[], moon?:{ ch:Record<string,number>, room:number, tint:number[] }, dark?:number }} look moon 月光那一段另配的光，dark 熄灯后留的环境光 @returns {Point[]} 时间写错或首尾相同时返回空 */
export function makePlan({ on, off, ramp, moon }, look){
  const a = parseClock(on), b = parseClock(off); if(!Number.isFinite(a) || !Number.isFinite(b) || a===b) return [];
  const span = (b-a+DAY)%DAY, r = Math.max(1, Math.min(ramp, span/2-1)), dark = DAY-span, hold = Math.max(0, Math.min(moon, dark-2)), at = t => ((a+t)%DAY+DAY)%DAY;
  const zero = Object.fromEntries(Object.keys(look.noon).map(k=>[k,0])), night = { ch:{ ...zero, moon:0 }, room:look.dark ?? 0.05 }, glow = { ch:{ ...zero, ...look.moon?.ch, moon:1 }, room:look.moon?.room ?? 0.05, tint:look.moon?.tint }, dawn = { ch:{ ...zero, ...look.dawn, moon:0 }, room:DUSK_ROOM, tint:look.dawnTint }, noon = { ch:{ ...look.noon, moon:0 }, room:DAY_ROOM, day:1 };
  const list = [{ t:at(0), ...night }, { t:at(r*0.45), ...dawn }, { t:at(r), ...noon }, { t:at(span-r), ...noon }, { t:at(span-r*0.45), ...dawn }];
  if(hold>1) list.push({ t:at(span), ...glow }, { t:at(span+hold-Math.min(20,hold/2)), ...glow }, { t:at(span+hold), ...night }); else list.push({ t:at(span), ...night });
  return list.sort((x,y)=>x.t-y.t);
}

/** 此刻走到作息的哪一段，与 makePlan 同一套边界 @param {{ on:string, off:string, ramp:number, moon:number }} o @param {number} m @returns {'日出'|'白天'|'日落'|'月光'|'熄灯'} */
export function phaseOf({ on, off, ramp, moon }, m){
  const a = parseClock(on), span = (parseClock(off)-a+DAY)%DAY, r = Math.max(1, Math.min(ramp, span/2-1)), hold = Math.max(0, Math.min(moon, DAY-span-2)), q = ((m-a)%DAY+DAY)%DAY;
  return q<r ? '日出' : q<span-r ? '白天' : q<span ? '日落' : hold>1 && q<span+hold ? '月光' : '熄灯';
}

/** 60 秒看完一天：从 from 起算，过了 sec 秒是几点 */
export const previewMinute = (from, sec, total=60) => (from+sec/total*DAY)%DAY;
/** 分钟 → "8:05" @param {number} m */
export const clockText = m => { const q = Math.floor(((m%DAY)+DAY)%DAY+1e-6); return `${Math.floor(q/60)}:${String(q%60).padStart(2,'0')}`; };
