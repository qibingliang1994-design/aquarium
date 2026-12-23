/* 「林间小河」：林子里一段两米来宽的清水河，从左后方流过来，拐两道缓弯往右前方去，两头都流出画面
 * 弯道外侧水深岸陡，内侧是缓下去的卵石滩（左前、右后）；中段水浅，几块青石露出水面，把水流分开。水底长着顺流飘的长水草，鱼迎着水停在石头后面和草边上
 * 纯数据 + 小函数，不许引用 three 或 DOM。坐标范围 x ±15、z ±8，水面 1.84。水往 +x 流 */
import { vnoise, sstep } from '../../../src/utils.js';
import { WY } from '../dims.js';

const BEND = 0.215, END = 14.35;
/** 河心线的 z @param {number} x */
export const mid = x => 2.25*Math.sin(x*BEND)+0.28*Math.sin(x*0.58+1.3);
/** 半宽 @param {number} x */
export const half = x => 4.0+0.42*Math.sin(x*0.40+0.7)-0.35*Math.exp(-(((x+0.4)/2.2)**2));
/** 沿河的位置 → 世界坐标：x 就是沿河的位置，n 是横向，-1 = 后岸，1 = 前岸 @returns {[number,number]} */
export const at = (/** @type {number} */ x, /** @type {number} */ n) => [x, mid(x)+n*half(x)];
/** 横向位置 -1..1 @param {number} x @param {number} z */
const across = (x, z) => (z-mid(x))/half(x);
/** 离岸线多远：正 = 岸上，负 = 水里。两端在画面外收口 */
export const shore = (x, z) => {
  const e = 0.05, k = (mid(x+e)-mid(x-e))/(2*e), d = (Math.abs(z-mid(x))-half(x))/Math.hypot(1,k), end = Math.abs(x)-END, h = Math.max(0.8-Math.abs(d-end),0)/0.8;
  return Math.max(d,end)+h*h*0.2+(vnoise(x*0.55+31, z*0.55+4)-0.5)*0.80+(vnoise(x*1.7+5, z*1.7+12)-0.5)*0.34+(vnoise(x*5.3, z*5.3+3)-0.5)*0.12;
};
/** 弯道内侧是卵石滩 */
const beach = (x, z) => sstep(0.10, 0.62, -Math.sin(x*BEND)*across(x,z)+0.10*(vnoise(x*0.8+3,z*0.8)-0.5));
/** 沿着水流拉长的噪声：砂带、草带都顺着河走 */
const along = (x, z, k, s) => vnoise(x*k*0.22+s, across(x,z)*4.2*k+s*3);
/** 哪里积着砂：顺流拉长的砂带，卵石铺在砂带之间 */
const bar = (x, z) => 0.50*along(x,z,1,7)+0.24*along(x,z,2.6,2)+0.20*vnoise(x*2.3, z*2.3+7);
/** 水草带：[x, 横向位置, 半长, 半宽] */
const BEDS = [[-7.2,-0.02,1.7,0.20],[-3.9,-0.64,1.4,0.16],[-2.6,0.20,1.2,0.13],[3.0,-0.02,1.6,0.17],[5.9,0.24,1.8,0.17],[7.2,-0.34,1.5,0.16],[-10.2,0.30,1.6,0.22],[10.4,0.10,1.7,0.24]];
const W = (/** @type {number} */ x, /** @type {number} */ n, /** @type {any} */ o) => { const [a,b] = at(x,n); return { x:a, z:b, ...o }; };

/** @type {import('./schema.js').SceneDef} */
export default {
  id:'river', name:'林间小河', shell:'bank', seed:41,
  lamp:{ col:[1.0,0.945,0.84], k:1.05 }, room:{ k:0.95, yaw:0 }, exposure:2.0, grade:{ sat:1.26, con:1.25 },
  water:{ sigma:[0.120,0.050,0.066], haze:0.0036 },
  backdrop:{ kind:'film', bottom:[0.05,0.06,0.04], top:[0.05,0.06,0.04] },
  land:{
    tone:[0.075,0.090,0.038], edge:shore, beach, area:[-23,23,-27,14], canopy:{ y:14, cover:0.00, dark:0.20, clear:[0.2,0.2,6.8,4.4] },
    flow:{ speed:0.52, mid },
    grass:[
      { n:8600, h:[0.07,0.18], band:[0.10,4.0], area:[-15,15,-11,11], fade:5, gap:0.10, blades:6, seg:3, w:0.062, spread:0.45, lean:0.55, bend:0.45, dead:0.06, beach:0.97, lo:[0.070,0.095,0.026], hi:[0.115,0.200,0.044], amp:0.02, still:true },
      { n:7600, h:[0.18,0.52], band:[0.0,5.0], area:[-15,15,-11,11], fade:2.2, gap:0.34, blades:9, seg:4, w:0.025, beach:0.95, lo:[0.080,0.090,0.028], hi:[0.105,0.180,0.036], still:true },
      { n:620, h:[0.50,1.05], band:[0.02,0.9], area:[-13,13,-9,9], fade:0.5, gap:0.50, blades:16, w:0.013, lean:0.38, bend:0.75, dead:0.18, beach:0.96, lo:[0.085,0.095,0.034], hi:[0.090,0.155,0.040] },
      { n:8200, h:[0.20,0.56], band:[3.2,26], fade:22, gap:0.10, blades:7, seg:3, w:0.075, spread:0.42, lean:0.55, bend:0.50, dead:0.10, lo:[0.068,0.086,0.026], hi:[0.100,0.172,0.040], amp:0.02, still:true },
    ],
    herbs:[
      { a:'fern_02', h:[0.60,1.20], n:64, band:[0.7,16], gap:0.48, fade:8, at:[[...at(-9.2,-1.20),1.2],[...at(-5.6,-1.18),1.1],[...at(-2.6,-1.20),1.2],[...at(0.4,-1.22),1.0],[...at(2.2,1.17),1.0],[...at(5.6,1.16),1.1],[...at(8.8,1.18),1.1],[...at(-1.0,1.22),0.9],[...at(3.0,-1.24),1.1]], tint:[0.95,1.10,0.58], young:[1.35,1.45,0.62], amp:0.030, sink:0.04 },
      { a:'weed_plant_02', h:[0.12,0.28], n:380, still:true, band:[0.08,7], area:[-16,16,-13,12], gap:0.42, fade:3, tint:[1.05,1.15,0.62], young:[1.35,1.42,0.70], amp:0.012, lay:0.8 },
      { a:'periwinkle_plant', h:[0.30,0.66], n:120, still:true, band:[0.12,5], area:[-15,15,-12,11], gap:0.50, fade:2.5, tint:[0.88,1.08,0.60], young:[1.02,1.35,0.66], amp:0.030 },
    ],
    iris:[ [...at(-8.6,-0.98),0.36,10,1.55], [...at(-1.4,-1.0),0.42,12,1.60], [...at(3.6,1.0),0.34,8,1.35], [...at(8.4,1.0),0.36,9,1.45] ],
    reeds:[ [...at(-13.6,-0.7),0.9,26,2.4], [...at(-13.6,0.5),0.9,22,2.3], [...at(13.6,-0.6),0.9,24,2.4], [...at(13.6,0.6),0.8,20,2.2] ],
    shingle:{ a:'namaqualand_stones_01', n:6400, s:[0.18,1.9], band:[-5.0,0.95], deep:0.55, tris:[520,130], tint:[0.52,0.52,0.47] },
    cobble:{ a:'stone_river', n:175, s:[4.5,9.5], band:[-5.0,0.55], tris:[2400,2400], tip:0.10, tint:[0.62,0.63,0.58], where:(x, z, d) => d>-0.25 ? 0.75*beach(x,z)*vnoise(x*1.3+4, z*1.3) : 0.05+0.95*(1-sstep(0.40,0.56, bar(x,z))) },
    weed:{ n:420, len:[0.9,2.1], where:(x, z) => { let w = 0; for(const [a,n,lx,ln] of BEDS){ const e = ((x-a)/lx)**2+((across(x,z)-n)/ln)**2; w = Math.max(w, 1-e); } return w>0 ? Math.min(1,w*2.2)*(0.35+0.65*vnoise(x*1.6+9, z*1.6)) : 0; } },
    litter:{ n:2300, afloat:0, drift:26 },
  },
  swim:{ x:8.6, z:5.4, pan:[6.2,3.2], tour:[ at(-7.4,-0.38), at(-5.4,-0.48), at(-3.6,0.0), at(-0.6,-0.05), at(2.3,-0.34), at(4.4,-0.10), at(6.8,-0.04), at(7.4,0.42), at(5.0,0.52), at(2.6,0.38), at(-0.9,0.54), at(-3.2,0.30), at(-5.6,0.02) ] },
  bed:{
    soil:{ a:'gravel_stones', size:0.95, tint:[0.74,0.68,0.55] }, sand:{ a:'gravel_floor_02', size:0.80, tint:[0.46,0.41,0.31], gamma:1 },
    grain:{ n:0, soil:[[0.060,0.050,0.034],[0.130,0.112,0.080]], sand:[[0.20,0.17,0.12],[0.36,0.31,0.22]] },
    path:(x, z) => 0.9*sstep(0.50, 0.92, bar(x,z)+0.18*vnoise(x*7, z*7)+0.14*beach(x,z)),
    height(x, z){
      const d = shore(x, z), lump = vnoise(x*1.35+3, z*1.35)-0.5, roll = vnoise(x*0.34+7, z*0.34+2)-0.5; if(d>0) return WY+0.035+0.17*sstep(0,0.9,d)+0.10*lump*sstep(0.05,0.7,d)+0.035*(vnoise(x*4.1, z*4.1+6)-0.5)+0.36*roll*sstep(0.6,3,d)+0.085*Math.max(0,d-1.3);
      // 外弯陡、深，内弯缓、浅；中段整个抬高，水从石头间急一点流过去
      const t = -d, g = beach(x, z), shoal = 0.30*Math.exp(-(((x+0.4)/2.0)**2)), steep = 0.46*sstep(0,0.15,t)+1.04*sstep(0.08,1.5,t), easy = 0.20*sstep(0,0.7,t)+1.16*sstep(0.45,3.4,t);
      return WY+0.035-(steep+(easy-steep)*g)*(1-shoal)+(0.15*lump+0.12*roll+0.16*(along(x,z,1.4,5)-0.5)+0.05*(vnoise(x*3.1+8, z*3.1)-0.5))*sstep(0.2,1.0,t);
    },
  },
  rocks:[
    // 后岸：大石压着弯道外侧
    W(-6.6,-1.02,{ a:'namaqualand_boulder_05', s:[2.30,2.70,2.20], rot:[0.06,0.55,0.04], sink:0.36, r:0.86, id:'main' }),
    W(-7.9,-0.98,{ a:'stone_moss_3', s:[4.2,3.2,4.0], rot:[0.04,0.8,-0.04], sink:0.26, r:0.33, id:'m1' }),
    W(-5.3,-0.96,{ a:'stone_moss_4', s:[3.8,2.8,3.6], rot:[0.02,1.9,0.04], sink:0.30, r:0.30, id:'m2' }),
    // 中段露出水面的几块
    W(-1.7,-0.34,{ a:'namaqualand_boulder_05', s:[2.50,2.80,2.20], rot:[0.05,3.6,0.03], sink:0.12, r:0.78, id:'mid1' }),
    W(-0.4,-0.72,{ a:'namaqualand_boulder_05', s:[1.90,2.50,1.70], rot:[0.04,1.2,0.05], sink:0.12, r:0.60, id:'mid2' }),
    W( 0.6, 0.19,{ a:'namaqualand_boulder_05', s:[2.20,2.70,2.00], rot:[0.03,5.1,0.04], sink:0.12, r:0.70, id:'mid3' }),
    W( 1.5, 0.62,{ a:'stone_moss_4', s:[4.6,4.6,4.2], rot:[0.03,1.7,0.05], sink:0.16, r:0.36, id:'mid4' }),
    // 前岸
    W( 6.2, 1.00,{ a:'namaqualand_boulder_05', s:[1.50,1.55,1.45], rot:[0.05,2.5,0.06], sink:0.42, r:0.58, id:'f1' }),
    W( 7.4, 0.98,{ a:'stone_moss_3', s:[3.8,2.8,3.6], rot:[0.02,2.9,0.04], sink:0.24, r:0.30, id:'f2' }),
    W(-3.4, 1.02,{ a:'namaqualand_boulder_05', s:[1.05,1.15,1.05], rot:[0.04,0.6,0.05], sink:0.28, r:0.40, id:'f3' }),
    W( 4.6,-1.00,{ a:'namaqualand_boulder_05', s:[1.10,1.25,1.10], rot:[0.05,4.4,0.03], sink:0.30, r:0.42, id:'b1' }),
    // 水底
    W(-4.2, 0.10,{ a:'namaqualand_boulder_05', s:[0.80,0.86,0.80], rot:[0.04,1.9,0.06], sink:0.20, r:0.32, id:'d1' }),
    W(-4.55,0.19,{ a:'namaqualand_boulder_05', s:[0.46,0.52,0.48], rot:[0.04,0.4,0.06], sink:0.14, r:0.19, id:'d2' }),
    W(-6.4, 0.34,{ a:'namaqualand_boulder_05', s:[0.56,0.60,0.56], rot:[0.04,2.9,0.03], sink:0.14, r:0.22, id:'d3' }),
    W( 3.3, 0.02,{ a:'namaqualand_boulder_05', s:[0.72,0.80,0.74], rot:[0.05,1.2,0.04], sink:0.18, r:0.29, id:'d4' }),
    W( 5.4, 0.18,{ a:'namaqualand_boulder_05', s:[0.52,0.60,0.56], rot:[0.04,3.4,0.05], sink:0.14, r:0.21, id:'d5' }),
    W( 5.0,-0.42,{ a:'namaqualand_boulder_05', s:[0.44,0.50,0.46], rot:[0.05,0.9,0.02], sink:0.12, r:0.18, id:'d6' }),
    W( 7.9, 0.46,{ a:'stone_moss_3', s:[3.0,2.2,2.8], rot:[0.04,2.4,-0.04], sink:0.16, r:0.25, id:'d7' }),
    W(-8.6, 0.05,{ a:'namaqualand_boulder_05', s:[0.90,0.96,0.90], rot:[0.03,2.2,0.05], sink:0.22, r:0.35, id:'d8' }),
    // 两头收口处压住岸
    W(-13.2,-0.2,{ a:'namaqualand_boulder_05', s:[2.0,2.1,2.0], rot:[0.05,1.1,0.05], sink:0.50, r:0.78, id:'e1' }),
    W( 13.2, 0.1,{ a:'namaqualand_boulder_05', s:[1.9,2.1,1.9], rot:[0.05,4.0,0.05], sink:0.50, r:0.74, id:'e2' }),
  ],
  wood:[ { id:'log', a:'wood_fallen', x:9.0, z:-1.55, y:1.55, s:8.0, rot:[0.10,2.35,0.08], tint:[1.5,1.9,2.4] } ],
  styles:{
    stone_moss_3:{ aoMin:0.55, tint:[0.33,0.60,0.62], film:0.4, grime:0.55, moss:0.72, mossTint:[1.35,1.60,0.80] }, stone_moss_4:{ aoMin:0.55, tint:[0.42,0.76,0.70], film:0.4, grime:0.55, moss:0.72, mossTint:[1.35,1.60,0.80] },
    namaqualand_boulder_05:{ tint:[0.58,0.57,0.53], film:0.30, grime:0.55, moss:0.40, aoMin:0.55, mossUV:5, mossTint:[1.35,1.55,0.78] },
    wood_fallen:{ film:0.4, grime:0.6, moss:0.45, mossTint:[1.35,1.60,0.80] },
  },
  moss:[{ a:'moss_tuft', on:['m1','m2','mid4','f2'], n:130, s:1.3, tint:[1.35,1.50,0.90], spread:true }],
  fish:{ koi:9, bitterling:16 }, size:{ koi:2.1, bitterling:1.35 },
  cam:{ pos:[1.40,10.20,12.60], tgt:[0.00,1.15,-0.40], fov:36 },
};
