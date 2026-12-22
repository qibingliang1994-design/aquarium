/* 「睡莲池塘」：林间一汪两米宽的浅池，俯身往下看。两片睡莲对角切进来，中间留一条水道给锦鲤；左后岸陡、压着青苔石，右前岸是缓下去的碎石滩
 * 纯数据 + 小函数，不许引用 three 或 DOM。坐标范围 x ±4.2、z ±3，水面 1.84 */
import { vnoise, sstep } from '../../../src/utils.js';
import { WY } from '../dims.js';

/** 离岸线多远：正 = 岸上，负 = 水里。岸线是扭过的椭圆，再叠两层碎边 */
export const shore = (x, z) => {
  const a = Math.atan2(z/2.18, x/3.30), w = 1+0.085*Math.sin(a*2+0.5)+0.060*Math.sin(a*3+2.2)+0.035*Math.sin(a*5+4.1);
  return (Math.hypot(x/3.30, z/2.18)/w-1)*2.5+(vnoise(x*1.7+5, z*1.7+2)-0.5)*0.32+(vnoise(x*5.3, z*5.3+3)-0.5)*0.12;
};
/** 右前一段是缓滩，其余陡 */
const beach = (x, z) => sstep(0.35, 0.95, (x*0.62+z*0.95)/Math.hypot(x*0.62, z*0.95, 0.6)*sstep(0.4, 1.6, Math.hypot(x,z)));

/** @type {import('./schema.js').SceneDef} */
export default {
  id:'lotus', name:'睡莲池塘', shell:'bank', seed:29,
  lamp:{ col:[1.0,0.935,0.82], k:1.05 }, room:{ k:0.95, yaw:0 }, exposure:1.75, grade:{ sat:1.30, con:1.27 },
  water:{ sigma:[0.150,0.070,0.100], haze:0.0060 },
  backdrop:{ kind:'film', bottom:[0.05,0.06,0.04], top:[0.05,0.06,0.04] },
  land:{
    tone:[0.075,0.090,0.038], edge:shore, beach,
    pads:[ { x:-1.72, z:0.62, rx:1.18, rz:0.62, yaw:0.42, n:19, r:[0.19,0.40], root:[0.1,0.05] }, { x:1.62, z:-1.12, rx:1.02, rz:0.46, yaw:0.22, n:14, r:[0.17,0.36], root:[0.1,0.1] }, { x:-0.55, z:-1.35, rx:0.42, rz:0.26, n:3, r:[0.16,0.26] } ],
    blooms:[ { x:-1.36, z:0.42, s:0.28, g:0, pink:0.80 }, { x:-2.08, z:0.98, s:0.22, g:0, pink:0.9, shut:true, y:0.07 }, { x:1.30, z:-0.98, s:0.25, g:1, pink:0.08 } ],
    grass:[
      { n:4600, h:[0.07,0.17], band:[0.10,8], fade:7, gap:0.12, blades:7, w:0.055, spread:0.45, lean:0.55, bend:0.45, dead:0.06, beach:0.96, lo:[0.070,0.095,0.026], hi:[0.115,0.200,0.044], amp:0.02 },
      { n:3600, h:[0.18,0.50], band:[0.0,8.0], fade:3.2, gap:0.34, lo:[0.080,0.090,0.028], hi:[0.105,0.180,0.036] },
      { n:260, h:[0.45,0.95], band:[0.02,0.9], fade:0.5, gap:0.52, blades:16, w:0.013, lean:0.38, bend:0.75, dead:0.18, lo:[0.085,0.095,0.034], hi:[0.090,0.155,0.040] },
    ],
    herbs:[
      { a:'fern_02', h:[0.55,0.95], at:[[-3.55,-1.98,1.1],[-1.55,-2.72,0.9],[2.55,-2.45,1.0],[4.25,-1.55,0.9],[-4.55,-0.55,0.9],[-3.35,2.35,0.8]], tint:[0.95,1.10,0.58], young:[1.35,1.45,0.62], amp:0.030, sink:0.04 },
      { a:'weed_plant_02', h:[0.12,0.26], n:150, band:[0.08,6], gap:0.42, tint:[1.05,1.15,0.62], young:[1.35,1.42,0.70], amp:0.012, lay:0.8 },
      { a:'periwinkle_plant', h:[0.30,0.60], n:56, band:[0.12,2.2], gap:0.50, tint:[0.88,1.08,0.60], young:[1.02,1.35,0.66], amp:0.030 },
    ],
    iris:[ [2.72,-1.42,0.30,7,1.55], [-3.02,0.88,0.26,5,1.35] ],
    shingle:{ a:'namaqualand_stones_01', n:1150, s:[0.10,0.80], band:[-2.3,0.75], tint:[0.62,0.62,0.60] },
    litter:{ n:760, afloat:14 },
  },
  swim:{ x:2.55, z:1.45 },
  bed:{
    soil:{ a:'gravel_stones', size:0.95, tint:[0.70,0.65,0.52] }, sand:{ a:'gravel_floor_02', size:0.80, tint:[0.40,0.36,0.27], gamma:1 },
    grain:{ n:0, soil:[[0.060,0.050,0.034],[0.130,0.112,0.080]], sand:[[0.20,0.17,0.12],[0.36,0.31,0.22]] },
    path:(x, z) => 0.85*sstep(0.46, 1.0, 0.50*vnoise(x*0.85+11, z*0.85+4)+0.30*vnoise(x*2.3, z*2.3+7)+0.20*vnoise(x*7, z*7)+0.30*beach(x, z)),
    height(x, z){
      const d = shore(x, z), lump = vnoise(x*1.35+3, z*1.35)-0.5; if(d>0) return WY+0.035+0.19*sstep(0,0.9,d)+0.13*lump*sstep(0.05,0.7,d)+0.035*(vnoise(x*4.1, z*4.1+6)-0.5)+0.15*Math.max(0,d-1.3);
      const t = -d, g = beach(x, z), steep = 0.46*sstep(0,0.15,t)+1.16*sstep(0.08,1.15,t), easy = 0.30*sstep(0,0.55,t)+1.32*sstep(0.35,1.75,t);
      return WY+0.035-(steep+(easy-steep)*g)+(0.17*lump+0.06*(vnoise(x*3.1+8, z*3.1)-0.5))*sstep(0.2,1.0,t);
    },
  },
  rocks:[
    { a:'namaqualand_boulder_05', x:-2.62, z:-1.62, s:[1.35,1.45,1.35], rot:[0.06,0.55,0.04], sink:0.34, r:0.50, id:'main' },
    { a:'namaqualand_boulder_05', x:-3.46, z:-0.88, s:[0.92,1.10,1.00], rot:[-0.05,2.5,0.06], sink:0.26, r:0.38, id:'m1' },
    { a:'stone_moss_3', x:-1.72, z:-2.08, s:[3.2,2.3,3.0], rot:[0.04,0.8,-0.04], sink:0.18, r:0.24, id:'m2' },
    { a:'namaqualand_boulder_05', x: 3.46, z:-0.92, s:[0.86,1.05,0.90], rot:[0.05,3.6,0.03], sink:0.24, r:0.36, id:'right' },
    { a:'stone_moss_4', x: 3.02, z:-1.62, s:[3.1,2.3,2.9], rot:[0.03,1.7,0.05], sink:0.18, r:0.24, id:'m3' },
    { a:'stone_moss_4', x:-2.78, z: 1.74, s:[3.0,2.0,2.8], rot:[0.02,2.9,0.04], sink:0.16, r:0.22, id:'m4' },
    { a:'namaqualand_boulder_05', x: 1.12, z: 2.20, s:[0.46,0.58,0.48], rot:[0.04,0.6,0.05], sink:0.13, r:0.19, id:'m5' },
    { a:'namaqualand_boulder_05', x:-0.62, z:-0.92, s:[0.52,0.62,0.55], rot:[0.04,1.9,0.06], sink:0.12, r:0.22, id:'deep' },
  ],
  styles:{
    stone_moss_3:{ aoMin:0.55, tint:[0.33,0.60,0.62], film:0.4, grime:0.55, moss:0.72, mossTint:[1.35,1.60,0.80] }, stone_moss_4:{ aoMin:0.55, tint:[0.42,0.76,0.70], film:0.4, grime:0.55, moss:0.72, mossTint:[1.35,1.60,0.80] },
    namaqualand_boulder_05:{ tint:[0.56,0.55,0.51], film:0.35, grime:0.6, moss:0.42, aoMin:0.55, mossUV:5, mossTint:[1.35,1.55,0.78] },
  },
  moss:[{ a:'moss_tuft', on:['m2','m3','m4'], n:150, s:1.0, tint:[1.35,1.50,0.90], spread:true }],
  fish:{ koi:7 }, size:{ koi:1.9 },
  cam:{ pos:[0.95,6.35,5.35], tgt:[0.10,1.15,-0.22], fov:34 },
};
