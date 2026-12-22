/* ================================================================
 * 缸灯状态的唯一写入口：总亮度、三区、通道、背光屏、室内光 → 一组 uniform，全部 pass 读同一份
 * 三区共用同一种混合灯色，着色器只需混合灯色、三段光强 lamps.K、荧光比例 F.blue，多一条通道不多一分开销
 * ================================================================ */
import { F } from '../frame.js';
import { SEG } from '../lamps.js';
import { describe, LEDS, SEE } from './spectrum.js';

/** 各通道开到顶时的亮度（白 = 场景白光）。窄带光没有现成的亮度依据，按画面标定：紫光人眼几乎看不见；红绿蓝三路自己就能合成白光，水草灯正是这样用的 */
export const GAIN = { white:1, royal:1, blue:0.8, violet:0.25, red:0.70, green:0.75, moon:0.06 };
/** 室内光全开时，缸里的照度约为缸灯全开的 7%（三口缸水中五处实测 5%–9%） */
const AMBIENT = 0.07;
/** 月光相对白光的颜色，与改版前的夜灯一致 */
const MOON = [0.35,0.55,1];
/** @typedef {{ day?:number, master:number, zones:number[], ch:Record<string,number>, screen:{ k:number, tint?:number[], own?:number }|null, tint:number[], room:number, fluor:number }} LightState
 *   zones 左、中、右；screen 为 null 时背光屏跟随主灯，own 是独立的程度（渐变时在 0..1 之间，缺省 1）；room 室内光相对该缸默认值的倍率；fluor 诊断用，0 = 剥掉荧光 */

/** 自然水域只有太阳和月亮 @param {{ shell:string, corals?:any[] }} def */
export const channelsOf = def => def.shell==='bank' ? ['white','moon'] : def.corals?.length || def.shell==='reef' ? ['white','blue','royal','violet','moon'] : ['white','red','green','blue','moon'];
/** 通道表：color 最大分量为 1 的灯色（白与月光按场景白光），gain 亮度，excite 激发荧光的本领（与 color 同一尺度，皇家蓝 = 1）。
 * 白光不计激发：珊瑚底色是在白光下扫描的，白光激发的那部分已经在里面。月光同样不计
 * @param {string[]} names @param {number[]} white @returns {Record<string,{ color:number[], gain:number, excite:number }>} */
export const channelTable = (names, white) => Object.fromEntries(names.map(c=>{ const d = c==='white' || c==='moon' ? { color:white.map((v,i)=>c==='moon' ? v*MOON[i] : v), excite:0 } : describe(LEDS[c]); return [c, { color:d.color, gain:GAIN[c], excite:d.excite }]; }));
/** 状态 → 混合灯色，以及其中的蓝光有多少能激发荧光。色温滤片（tint）把激发光一起滤掉，所以不进比例
 * @param {ReturnType<typeof channelTable>} table @param {Pick<LightState,'ch'|'tint'|'fluor'>} s */
export function mixLight(table, { ch, tint, fluor }){
  const sum = [0,0,0]; let hot = 0;
  for(const [c,{ color, gain, excite }] of Object.entries(table)){ const k = gain*(ch[c] ?? 0); for(let i=0;i<3;i++) sum[i] += color[i]*k; hot += excite*k; }
  return { color:sum.map((v,i)=>v*tint[i]), blue:sum[2]>0 ? fluor*hot/sum[2] : 0 };
}
/** 窄带灯让物体显出的颜色和白光不同：红绿蓝灯缺黄光与青光，红草更红、绿草更绿，灰的不变。只按灯色相乘算不出来，所以给底色乘一个 3×3（按行）。
 * 每条通道：没加白光前的灯色 × 物体在那个波长的反射率，加上折进色域时补的那份白光 × 底色。各通道相加再除以总灯色，于是每行合计 1，通道之间仍然可加。
 * 白光与月光是宽谱，单位矩阵。礁缸不用：它的蓝紫光由荧光和逐物种的底色修正管着，已按那个样子签收
 * @param {ReturnType<typeof channelTable>} table @param {Pick<LightState,'ch'|'master'|'room'>} s @returns {number[][]} */
export function shiftOf(table, { ch, master, room }){
  const one = [0,1,2].map(i=>[0,1,2].map(j=>+(i===j))); if(!('red' in table)) return one;
  const T = one.map(r=>r.map(()=>0));
  for(const [c,{ color, gain }] of Object.entries(table)){
    const k = gain*(ch[c] ?? 0), see = SEE[c], raw = see ? describe(LEDS[c]).raw : null; if(!k) continue;
    for(let i=0;i<3;i++) for(let j=0;j<3;j++) T[i][j] += k*(raw ? raw[i]*see[j] + (i===j ? color[i]-raw[i] : 0) : i===j ? color[i] : 0);
  }
  const L = T.map(r=>r[0]+r[1]+r[2]), lum = master*(0.2126*L[0]+0.7152*L[1]+0.0722*L[2]), t = lum>0 ? lum/(lum+AMBIENT*room) : 0;      // 室内光是宽谱白光，灯越暗它占得越多
  return one.map((r,i)=>r.map((v,j)=>L[i]>1e-6 && Object.keys(SEE).some(c=>ch[c]>0) ? v+(T[i][j]/L[i]-v)*t : v));
}
/** 分区倍率 → 三段光强（中、左、右，次序同 lamps.js 的 SEG） @param {number[]} zones */
export const segments = ([l,m,r]) => [m,l,r].map((z,i)=>SEG[i].k*z);
/** 背光屏灯色 [r,g,b,独立]。跟随时按主灯的色偏和三区光量调节，白天按原光量的 72% 输出 @param {LightState} s @param {number[]} color 混合灯色 @param {number[]} white */
export function screenOf(s, color, white){
  const own = s.screen ? s.screen.own ?? 1 : 0, k = segments(s.zones).reduce((a,b)=>a+b)/SEG.reduce((a,o)=>a+o.k,0);
  return [...color.map((v,i)=>v/white[i]*k*(1-0.28*(s.day ?? 0))*(1-own)+(s.screen ? (s.screen.tint?.[i] ?? 1)*s.screen.k*own : 0)), own];
}

/** @param {{ def:any, lamps:ReturnType<typeof import('../lamps.js').createLamps> }} o */
export function createLight({ def, lamps }){
  const channels = channelsOf(def), white = def.lamp.col, table = channelTable(channels, white);
  /** @returns {LightState} */
  const fresh = () => ({ day:0, master:1, zones:[1,1,1], ch:Object.fromEntries(channels.map(c=>[c, c==='white' ? 1 : 0])), screen:null, tint:[1,1,1], room:1, fluor:1 });
  let s = fresh();
  const write = () => {
    const { color, blue } = mixLight(table, s), [r,g,b] = color, [x,y,z] = segments(s.zones), [sr,sg,sb,own] = screenOf(s, color, white);
    lamps.color.value.setRGB(r,g,b); lamps.K.value.set(x,y,z); F.screen.value.set(sr,sg,sb,own); F.day.value = s.day ?? 0; F.lamp.value = s.master; F.blue.value = blue;
    shiftOf(table, s).forEach((row,i)=>F.see[i].value.set(...row));
  };
  const room = () => { F.room.value = def.room.k*s.room; };
  write(); room();
  return {
    channels,
    /** 合并后当场写 uniform，下一帧生效。ch 按键合并，其余整项替换。没提到 room 就不碰室内光：量具先把 F.room 关掉再调灯 @param {Partial<LightState>} o */
    set(o){ s = { ...s, ...o, ch:{ ...s.ch, ...o.ch } }; write(); if(o.room!=null) room(); },
    state:() => /** @type {LightState} */ (structuredClone(s)),
    /** 回到测光基准：白光、室内光全开 */
    reset(){ s = fresh(); write(); room(); },
    /** 背光屏此刻的亮度 0..1，1 = 背光板满功率 */
    backlight(){ const { x, y, z, w } = F.screen.value; return Math.min(1, (0.2126*x+0.7152*y+0.0722*z)*(F.lamp.value+(1-F.lamp.value)*w)); },
    table:() => table,
  };
}
