/* 「山间溪流」：林线以上一段敞亮的石溪。上下两道急滩，水薄流急，绕着露石翻白；中间是一汪清潭，深色的槽子弯过去，一群小鱼排着队顶流
 * 两岸是水退下去留下的灰卵石滩，再往外才有草。纯数据 + 小函数，不许引用 three 或 DOM。坐标范围 x ±13、z ±7，水面 1.84。水往 +x 流 */
import { vnoise, sstep } from '../../../src/utils.js';
import { WY } from '../dims.js';

const END = 12.4, bump = (/** @type {number} */ x, /** @type {number} */ c, /** @type {number} */ w) => Math.exp(-(((x-c)/w)**2));
/** 河心线的 z @param {number} x */
export const mid = x => 0.85*Math.sin(x*0.30+0.5)-0.15+0.18*Math.sin(x*0.83+2.0);
/** 半宽：急滩处收窄，潭里放宽 @param {number} x */
export const half = x => 3.55+0.45*bump(x,0.4,2.8)-0.25*bump(x,-5.1,1.6)-0.25*bump(x,5.4,1.6)+0.22*Math.sin(x*0.61+1.0);
/** 沿溪的位置 → 世界坐标：n 是横向，-1 = 后岸，1 = 前岸 @returns {[number,number]} */
export const at = (/** @type {number} */ x, /** @type {number} */ n) => [x, mid(x)+n*half(x)];
/** 横向位置 -1..1 @param {number} x @param {number} z */
export const across = (x, z) => (z-mid(x))/half(x);
/** 急滩有多急，0 = 潭里 @param {number} x */
export const riffle = x => Math.min(1, bump(x,-5.1,1.65)+bump(x,5.4,1.65));
/** 深槽在哪：从后岸一侧进潭，弯向前岸，再回到后岸一侧出去 @param {number} x */
export const thalweg = x => 0.30*Math.sin(x*0.42+0.15)-0.04;
/** 离岸线多远：正 = 岸上，负 = 水里。两端在画面外收口 */
export const shore = (x, z) => {
  const e = 0.05, k = (mid(x+e)-mid(x-e))/(2*e), d = (Math.abs(z-mid(x))-half(x))/Math.hypot(1,k), end = Math.abs(x)-END, h = Math.max(0.8-Math.abs(d-end),0)/0.8;
  return Math.max(d,end)+h*h*0.2+(vnoise(x*0.50+11, z*0.50+24)-0.5)*1.00+(vnoise(x*1.5+5, z*1.5+12)-0.5)*0.46+(vnoise(x*4.9, z*4.9+3)-0.5)*0.16;
};
/** 卵石滩：左前、右后最宽，别处也留一条 0..1 */
const beach = (x, z) => { const n = across(x,z), wide = n>0 ? bump(x,-4.5,5.5) : bump(x,4.8,5.5); return sstep(2.0+3.2*wide, 0.5+1.6*wide, shore(x,z)+0.9*(vnoise(x*0.8+3,z*0.8)-0.5)); };
/** 细砂积在哪：潭底深槽里、石头背后，顺流拉长 */
const silt = (x, z) => 0.55*vnoise(x*0.24+7, across(x,z)*4.2+3)+0.25*vnoise(x*0.62+2, across(x,z)*10+6)+0.20*vnoise(x*2.3, z*2.3+7);
/** 深槽 0..1：水把石子都冲走了，只剩一条暗色的细砾，边上参差不齐 */
const slot = (/** @type {number} */ x, /** @type {number} */ z) => sstep(0.16,0.36, bump(across(x,z)-thalweg(x),0,0.27)*(1-riffle(x))+0.34*(vnoise(x*2.1+4, z*2.1)-0.5)-0.18);
const W = (/** @type {number} */ x, /** @type {number} */ n, /** @type {any} */ o) => { const [a,b] = at(x,n); return { x:a, z:b, ...o }; };
/** 石头不是同一批来的：青灰、灰白、暖灰、深灰 */
const TINT = [[0.66,0.67,0.66],[0.86,0.84,0.79],[0.74,0.67,0.58],[0.47,0.48,0.49]];
/** 一块花岗岩：s 是大小，r 按大小换算，up 露出多少 */
const B = (/** @type {string} */ id, /** @type {number} */ x, /** @type {number} */ n, /** @type {number} */ s, /** @type {number} */ yaw, up=1, sink=0.16) => W(x, n, { a:'namaqualand_boulder_05', s:[s*(0.94+0.12*vnoise(x*3,n*7)), s*up, s*(0.94+0.20*vnoise(n*5,x*2))], rot:[0.22*Math.sin(yaw*3), yaw, 0.18*Math.cos(yaw*5)], sink:sink*s*up*0.5, r:s*0.40, id, lite:s<0.95, tint:TINT[Math.floor(Math.abs(Math.sin(yaw*12.9+x*7.1))*997)%4] });

/** @type {import('./schema.js').SceneDef} */
export default {
  id:'stream', name:'山间溪流', shell:'bank', seed:67,
  lamp:{ col:[1.0,0.965,0.90], k:1.10 }, room:{ k:1.0, yaw:0 }, exposure:2.1, grade:{ sat:1.12, con:1.25 },
  water:{ sigma:[0.085,0.050,0.090], haze:0.0030 },
  backdrop:{ kind:'film', bottom:[0.05,0.06,0.04], top:[0.05,0.06,0.04] },
  land:{
    tone:[0.150,0.145,0.125], edge:shore, beach, area:[-22,22,-24,13], canopy:{ y:14, cover:-0.16, dark:0.25, clear:[0.4,0.2,7.5,4.6] },
    /** 露土露石的程度：石滩上不长苔，越往外越被草和苔盖住 */
    bare:(x, z) => { const d = shore(x,z); return Math.max(beach(x,z), sstep(3.4,0.3,d)*0.8, 0.55*sstep(0.45,0.7,vnoise(x*0.5+9,z*0.5))); },
    flow:{ speed:0.62, mid, foam:1 },
    grass:[
      { n:5200, h:[0.07,0.20], band:[0.9,6.0], area:[-15,15,-12,11], fade:6, gap:0.36, blades:6, seg:3, w:0.055, spread:0.42, lean:0.55, bend:0.45, dead:0.16, beach:1, lo:[0.080,0.095,0.032], hi:[0.130,0.185,0.052], amp:0.02, still:true },
      { n:3800, h:[0.20,0.60], band:[0.7,7.0], area:[-15,15,-12,11], fade:5, gap:0.46, blades:10, seg:4, w:0.022, beach:1, dead:0.22, lo:[0.095,0.095,0.036], hi:[0.130,0.170,0.046], still:true },
      { n:130, h:[0.45,0.90], band:[0.0,1.1], area:[-13,13,-9,9], fade:1.2, gap:0.44, blades:18, w:0.012, lean:0.42, bend:0.75, dead:0.20, beach:0.55, lo:[0.090,0.095,0.034], hi:[0.115,0.160,0.044] },
      { n:6200, h:[0.20,0.55], band:[3.0,24], fade:22, gap:0.22, blades:7, seg:3, w:0.070, spread:0.42, lean:0.55, bend:0.50, dead:0.20, lo:[0.080,0.090,0.030], hi:[0.120,0.165,0.046], amp:0.02, still:true },
    ],
    herbs:[
      { a:'fern_02', h:[0.55,1.10], n:26, band:[2.6,16], gap:0.52, fade:9, tint:[1.00,1.10,0.60], young:[1.35,1.42,0.64], amp:0.030, sink:0.04 },
      { a:'weed_plant_02', h:[0.10,0.26], n:260, still:true, band:[0.25,7], area:[-16,16,-13,12], gap:0.46, fade:4, tint:[1.05,1.10,0.62], young:[1.35,1.38,0.70], amp:0.012, lay:0.8 },
    ],
    iris:[],
    shingle:{ a:'namaqualand_stones_01', n:11500, s:[0.24,2.6], band:[-4.6,3.0], deep:0.70, tris:[220,80], tint:[0.56,0.58,0.57], sunk:[0.72,0.62,0.42], thin:(x, z) => 1-0.92*slot(x,z) },
    cobble:{ a:'stone_river', n:640, s:[3.4,9.5], band:[-4.6,2.8], tris:[1500,700], small:6.2, tip:0.10, tint:[0.66,0.67,0.65], sunk:[0.74,0.62,0.42], where:(x, z, d) => d>-0.2 ? beach(x,z)*sstep(0.22,0.55,vnoise(x*0.9+4, z*0.9)) : (0.25+0.75*Math.max(riffle(x), 1-sstep(0.42,0.60,silt(x,z))))*(1-slot(x,z)) },
    weed:{ n:95, len:[0.45,1.0], blades:22, w:0.0075, rise:0.13, where:(x, z) => { const n = across(x,z); return n>-0.9 && n<0.92 && Math.abs(n-thalweg(x))>0.22 ? sstep(0.60,0.74,vnoise(x*0.9+19, z*0.9+2))*(1-0.8*riffle(x)) : 0; } },
    litter:{ n:420, afloat:0, drift:7 },
  },
  swim:{ x:4.1, z:3.8, pan:[5.4,3.0],
    tour:[ at(-2.6,-0.24), at(-1.2,-0.14), at(0.4,0.08), at(1.8,0.22), at(3.2,0.24), at(2.0,0.02), at(0.0,-0.14), at(-1.6,-0.30) ],
    shoals:{
      // 主群沿深槽排成一条长队；小的两群在两侧的缓水里
      bitterling:{ groups:1, long:1.9, wide:0.62, tour:[ at(0.6,0.10), at(2.0,0.20), at(-0.6,-0.04) ] },
      tanichthys:{ groups:2, long:0.9, wide:0.45, tour:[ at(-1.8,0.42), at(0.6,-0.42), at(3.0,-0.26), at(1.2,0.58) ] },
    } },
  bed:{
    soil:{ a:'gravel_stones', size:0.95, tint:[0.62,0.56,0.45] }, sand:{ a:'gravel_floor_02', size:0.80, tint:[0.080,0.076,0.064], gamma:1 },
    grain:{ n:0, soil:[[0.060,0.052,0.038],[0.130,0.115,0.085]], sand:[[0.09,0.08,0.06],[0.18,0.16,0.12]] },
    /** 深槽里是一条暗色的细砾 */
    path:(x, z) => { const d = shore(x,z); return d>0 ? 0.25*sstep(0.5,0.8,vnoise(x*1.1,z*1.1+30)) : 0.97*Math.max(slot(x,z), sstep(0.70,0.90,silt(x,z))*sstep(0.30,0.55,0.55+0.6*(vnoise(x*2.7+4,z*2.7)-0.5)+0.4*(vnoise(x*7,z*7)-0.5))); },
    height(x, z){
      const d = shore(x, z), lump = vnoise(x*1.45+3, z*1.45)-0.5, roll = vnoise(x*0.36+7, z*0.36+2)-0.5, fine = vnoise(x*4.1, z*4.1+6)-0.5;
      if(d>0){ const b = beach(x,z); return WY+0.030+(0.16-0.07*b)*sstep(0,1.0,d)+0.10*lump*sstep(0.05,0.7,d)+0.045*fine+0.42*roll*sstep(0.8,3.5,d)+(0.115-0.05*b)*Math.max(0,d-1.2); }
      // 边上一圈薄水慢慢深下去；潭中间一条深槽，两道急滩把河床顶到离水面一掌宽
      const t = -d, r = riffle(x), n = across(x,z)-thalweg(x), pool = 1-r;
      const down = 0.22*sstep(0,0.7,t)+0.30*sstep(0.5,2.4,t)*(0.45+0.55*pool)+0.86*bump(n,0,0.40)*pool*sstep(0.3,1.5,t);
      return WY+0.030-down+(0.13*lump+0.07*fine+0.10*roll*pool)*sstep(0.1,0.9,t);
    },
  },
  rocks:[
    // 上滩：大大小小错开，水从缝里挤过去；小的没在水面下，水从上面漫过
    B('a1',-5.7,-0.52,1.35,0.6), B('a2',-5.0, 0.12,1.25,2.2), B('a3',-4.4,-0.82,1.00,4.1), B('a4',-4.3,-0.20,0.78,1.3), B('a5',-4.7, 0.60,1.05,5.2), B('a6',-5.8,-0.08,0.85,3.3),
    B('a7',-6.6, 0.42,1.25,0.2), B('a8',-3.9, 0.34,0.62,2.8), B('a9',-3.6,-0.46,0.58,5.8), B('a10',-6.8,-0.34,1.55,1.9), B('a11',-5.4, 0.92,0.95,4.6,1,0.24), B('a12',-3.9, 0.02,0.48,3.9),
    // 下滩
    B('b1', 4.6,-0.44,1.10,1.7), B('b2', 5.6, 0.12,1.45,4.6), B('b3', 6.2,-0.70,1.20,0.4), B('b4', 4.9, 0.62,0.98,3.0), B('b5', 5.1,-0.14,0.64,5.5), B('b6', 6.5, 0.58,1.05,2.1),
    B('b7', 4.3, 0.18,0.52,0.9), B('b8', 7.1,-0.14,1.15,3.7), B('b9', 6.0,-0.32,0.72,2.6), B('b10', 4.2,-0.74,0.62,5.0),
    // 后岸一组大的压住画面，前岸一块
    B('big1',-1.5,-1.10,1.75,0.9,1.15,0.30), B('big2', 0.2,-1.16,2.25,3.9,1.20,0.30), B('big3',-2.6,-1.02,1.05,2.4,1.00,0.26), B('big4', 1.6,-1.02,0.90,5.3,1.00,0.26),
    B('f1', 3.4, 1.08,1.50,2.6,1.05,0.30), B('f2', 2.4, 1.02,0.85,0.7,1.00,0.24), B('f3',-3.0, 1.04,1.05,4.9,1.00,0.24),
    // 潭里没入水的
    B('d1',-0.9, 0.50,0.80,1.9,0.85,0.22), B('d2', 1.4,-0.50,0.90,0.3,0.80,0.22), B('d3', 2.6, 0.62,0.66,2.7,0.85,0.20), B('d4',-2.2,-0.60,0.70,4.4,0.85,0.20), B('d5', 0.9, 0.68,0.50,3.6,0.90,0.18), B('d6', 3.2,-0.34,0.62,5.0,0.85,0.20),
    // 两头收口
    B('e1',-11.4,-0.30,2.4,1.1,1.05,0.4), B('e2', 11.4, 0.20,2.4,4.0,1.05,0.4), B('e3',-9.2, 0.30,1.6,2.0), B('e4',-8.4,-0.50,1.2,5.1), B('e5', 9.0,-0.40,1.5,0.7), B('e6', 8.6, 0.46,1.1,3.2),
  ],
  wood:[],
  styles:{
    namaqualand_boulder_05:{ sunk:[0.66,0.56,0.38], tris:22000, film:0.22, grime:0.50, moss:0.10, aoMin:0.55, mossUV:5, mossTint:[1.35,1.50,0.78] },
  },
  fish:{ bitterling:34, tanichthys:22 }, size:{ bitterling:1.55, tanichthys:1.25 },
  cam:{ pos:[0.90,9.40,10.60], tgt:[0.10,1.15,-0.25], fov:36 },
};
