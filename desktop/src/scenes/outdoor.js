/* 「大户外池塘」：庭院草坪里一口六米来长的石砌池塘。灰石一块挨一块围着池边，后岸伸出一座小半岛，立着石灯、红枫和造型松
 * 池子敞亮，树荫只来自岸上那几棵树。纯数据 + 小函数，不许引用 three 或 DOM。坐标范围 x ±14.5、z ±10，水面 1.84 */
import { vnoise, sstep } from '../../../src/utils.js';
import { WY } from '../dims.js';

/** 四段粗线并起来：[x0, z0, x1, z1, 半宽]。左后一湾伸得远，右边一湾圆，两湾之间就是半岛 */
const BAYS = [[-5.2,1.6,3.6,2.3,4.9], [-8.6,-4.4,-5.2,-1.2,3.0], [7.2,0.2,7.9,1.6,3.7], [-3.6,-2.6,-1.8,-1.4,2.2]];
const meet = (a, b, k) => { const h = Math.max(k-Math.abs(a-b),0)/k; return Math.min(a,b)-h*h*k*0.25; };
/** 离岸线多远：正 = 岸上，负 = 水里。石头砌的边，比野塘整齐 */
export const shore = (x, z) => {
  let d = 99; for(const [a,b,c,e,r] of BAYS){ const u = c-a, v = e-b, t = Math.min(1, Math.max(0, ((x-a)*u+(z-b)*v)/(u*u+v*v))); d = meet(d, Math.hypot(x-a-u*t, z-b-v*t)-r, 1.6); }
  return d+(vnoise(x*0.42+9, z*0.42+4)-0.5)*0.80+(vnoise(x*1.5+5, z*1.5+2)-0.5)*0.22;
};
/** 三段不砌石的岸 0..1：草坡缓缓入水，鱼和鸟都从这里靠边 [x, z, 半径] */
const LAWNS = [[-4.4,6.8,1.45], [10.9,-0.9,1.15], [-11.5,-2.6,1.15]];
export const lawn = (/** @type {number} */ x, /** @type {number} */ z) => Math.max(...LAWNS.map(([a,b,r])=>sstep(1.35, 0.75, Math.hypot(x-a,z-b)/r)));
/** 半岛 0..1：不剪草，铺苔 */
const cape = (/** @type {number} */ x, /** @type {number} */ z) => sstep(5.6, 3.0, Math.hypot((x-3.4)*0.72, (z+5.5)*1.05));

/** @type {import('./schema.js').SceneDef} */
export default {
  id:'outdoor', name:'大户外池塘', shell:'bank', seed:83,
  lamp:{ col:[1.0,0.945,0.85], k:1.10 }, room:{ k:1.0, yaw:0 }, exposure:2.25, grade:{ sat:1.26, con:1.28 },
  water:{ sigma:[0.105,0.056,0.092], haze:0.0036, slope:0.085 },
  backdrop:{ kind:'film', bottom:[0.05,0.06,0.04], top:[0.05,0.06,0.04] },
  land:{
    tone:[0.095,0.125,0.045], turf:[[0.72,0.98,0.36],[1.32,1.62,0.56]], silt:0.22, edge:shore, beach:() => 0, area:[-24,24,-28,16], canopy:{ y:14, cover:-0.50, dark:0.32, clear:[0.2,2.0,15.0,8.0] },
    pads:[
      { x:-8.90, z:-4.60, rx:1.60, rz:1.05, yaw:0.5, n:40, r:[0.20,0.42], root:[0.1,0.05] }, { x:-6.60, z:-5.35, rx:0.95, rz:0.45, yaw:-0.2, n:13, r:[0.18,0.36] },
      { x: 9.10, z:-0.90, rx:1.45, rz:0.95, yaw:0.3, n:34, r:[0.20,0.42], root:[0.1,0.1] },
    ],
    blooms:[ { x:-8.40, z:-4.35, s:0.27, g:0, pink:0.10 }, { x:-9.40, z:-5.00, s:0.22, g:0, pink:0.06, shut:true, y:0.08 }, { x:8.75, z:-0.70, s:0.27, g:2, pink:0.75 } ],
    grass:[
      { n:25500, h:[0.12,0.25], band:[0.28,7.6], area:[-20.5,20.5,-14,10], fade:40, gap:0.0, blades:7, seg:2, w:0.050, spread:0.52, lean:0.65, bend:0.42, dead:0.08, lo:[0.090,0.120,0.032], hi:[0.165,0.250,0.060], amp:0.012, still:true },
      { n:1500, h:[0.14,0.40], band:[0.18,0.75], area:[-14,14,-10,10], fade:0.5, gap:0.40, blades:9, seg:4, w:0.022, dead:0.14, lo:[0.085,0.098,0.030], hi:[0.130,0.190,0.044], still:true },
      { n:10500, h:[0.16,0.32], band:[7.0,24], area:[-22,22,-24,12], fade:60, gap:0.0, blades:7, seg:2, w:0.075, spread:0.55, lean:0.65, bend:0.45, dead:0.10, lo:[0.090,0.120,0.032], hi:[0.160,0.240,0.058], amp:0.012, still:true },
      ...LAWNS.map(([x,z,r])=>({ n:Math.round(260*r), h:[0.10,0.26], band:[-0.10,0.42], area:[x-r*1.2,x+r*1.2,z-r*1.2,z+r*1.2], fade:9, gap:0.0, blades:9, seg:3, w:0.030, spread:0.40, lean:0.55, bend:0.45, dead:0.10, lo:[0.085,0.110,0.030], hi:[0.150,0.225,0.055], still:true })),      // 草坡一直长到水里
    ],
    herbs:[
      { a:'fern_02', h:[0.55,1.00], n:0, at:[[2.05,-3.45,0.8],[5.75,-3.55,0.9],[-0.60,-4.20,0.9],[6.90,-4.40,0.9],[3.30,-6.00,1.0]], tint:[0.95,1.10,0.58], young:[1.35,1.45,0.62], amp:0.030, sink:0.04 },
      { a:'weed_plant_02', h:[0.09,0.20], n:150, still:true, band:[0.3,8], area:[-16,16,-13,12], gap:0.50, fade:6, tint:[1.05,1.15,0.62], young:[1.35,1.42,0.70], amp:0.012, lay:0.8 },
      { a:'periwinkle_plant', h:[0.26,0.50], n:60, still:true, band:[0.3,4], area:[-2,9,-8,-3], gap:0.44, fade:3, tint:[0.88,1.08,0.60], young:[1.02,1.35,0.66], amp:0.030 },
    ],
    iris:[ [6.40,-3.30,0.50,18,1.55], [-10.05,0.90,0.45,14,1.25], [10.80,3.05,0.34,9,1.20], [-9.55,3.70,0.34,9,1.15], [-3.05,6.55,0.30,9,0.95], [-11.75,-3.75,0.30,8,1.05] ],
    reeds:[ [-4.60,-4.75,0.50,20,2.5], [-3.95,-4.70,0.36,10,2.2] ],
    curb:{ a:'namaqualand_boulder_05', len:[0.55,2.35], high:[0.40,0.98], off:0.12, top:1.92, sunk:[0.66,0.60,0.42], stack:0.62, chock:0.45, skip:(x, z) => lawn(x,z)>0.5 },
    garden:{
      pines:[ { x:0.10, z:-5.20, h:4.5, lean:-0.30, yaw:0.3 }, { x:11.20, z:-5.80, h:4.1, lean:0.14, yaw:2.1 } ],
      maples:[ { x:5.90, z:-6.30, h:5.6, yaw:0.6 } ],
      lanterns:[ { x:3.05, z:-3.95, s:1.95, yaw:0.35 } ],
      shrubs:[ { x:2.50, z:-7.30, r:1.05 }, { x:4.00, z:-6.90, r:0.80 }, { x:-2.70, z:-6.60, r:1.15 }, { x:8.20, z:-6.10, r:0.85 }, { x:-1.30, z:-7.50, r:0.90 } ],
    },
    shingle:{ a:'namaqualand_stones_01', n:8500, s:[0.20,1.9], band:[-5.4,-0.15], deep:0.85, tris:[260,90], tint:[0.60,0.57,0.49], sunk:[0.84,0.72,0.48] },
    cobble:{ a:'stone_river', n:380, s:[3.2,7.6], band:[-5.4,-0.35], tris:[1500,700], small:6.2, tip:0.10, tint:[0.62,0.58,0.48], sunk:[0.82,0.70,0.46], where:(x, z) => 0.15+0.85*sstep(0.30,0.62, vnoise(x*0.36+7, z*0.36+2)*0.6+vnoise(x*0.9, z*0.9+5)*0.4) },
    litter:{ n:1500, afloat:26 },
  },
  swim:{ x:8.6, z:5.0, pan:[10.0,5.8], tour:[[-7.4,-3.2],[-5.0,-0.8],[-2.4,0.4],[0.6,1.2],[3.4,0.6],[6.6,-0.4],[8.0,1.4],[5.4,2.9],[2.0,3.8],[-1.6,3.6],[-5.0,3.4],[-7.0,1.4]] },
  bed:{
    soil:{ a:'gravel_stones', size:0.95, tint:[0.86,0.72,0.48] }, sand:{ a:'gravel_floor_02', size:0.80, tint:[0.34,0.28,0.18], gamma:1 },
    grain:{ n:0, soil:[[0.060,0.050,0.034],[0.130,0.112,0.080]], sand:[[0.14,0.12,0.09],[0.26,0.23,0.17]] },
    path:(x, z) => 0.80*sstep(0.66, 1.05, 0.40*vnoise(x*0.42+11, z*0.42+4)+0.28*vnoise(x*0.95+3, z*0.95+6)+0.20*vnoise(x*2.3, z*2.3+7)+0.18*vnoise(x*7, z*7)),
    height(x, z){
      const d = shore(x, z), lump = vnoise(x*1.35+3, z*1.35)-0.5, roll = vnoise(x*0.30+7, z*0.30+2)-0.5, c = cape(x,z);
      const g = lawn(x,z); if(d>0) return WY+0.05-0.035*g*(1-sstep(0,0.5,d))+0.10*sstep(0,0.7,d)+0.035*lump*sstep(0.05,0.7,d)+0.30*roll*sstep(1.2,5,d)+0.030*Math.max(0,d-1.0)+c*0.55*sstep(0.2,2.2,d);
      const t = -d; return WY+0.05-0.035*g-0.42*sstep(0,0.22+1.1*g,t)-0.98*sstep(0.10+0.5*g,2.6,t)-0.22*sstep(2.4,4.6,t)+(0.15*lump+0.18*roll+0.05*(vnoise(x*3.1+8, z*3.1)-0.5))*sstep(0.3,1.2,t);
    },
  },
  rocks:[
    // 半岛上一组大石压住脚
    { a:'namaqualand_boulder_05', x: 1.10, z:-3.75, s:[1.75,1.70,1.45], rot:[0.05,0.6,0.04], sink:0.42, r:0.62, id:'c1' }, { a:'namaqualand_boulder_05', x: 4.70, z:-3.75, s:[1.60,1.45,1.35], rot:[-0.05,2.4,0.06], sink:0.38, r:0.56, id:'c2' },
    { a:'namaqualand_boulder_05', x: 1.70, z:-6.20, s:[1.35,2.30,1.25], rot:[0.04,3.9,-0.05], sink:0.30, r:0.50, id:'c3' }, { a:'namaqualand_boulder_05', x: 7.90, z:-4.55, s:[1.90,1.80,1.50], rot:[0.03,1.2,0.05], sink:0.42, r:0.66, id:'c4' }, { a:'namaqualand_boulder_05', x:12.40, z:-4.30, s:[1.30,1.10,1.10], rot:[0.05,5.0,0.03], sink:0.28, r:0.46, id:'c5' },
    // 水下的
    { a:'namaqualand_boulder_05', x:-3.55, z: 4.35, s:[1.45,1.35,1.25], rot:[0.05,1.1,0.05], sink:0.30, r:0.52, id:'u1' }, { a:'namaqualand_boulder_05', x: 3.65, z: 4.75, s:[1.35,1.10,1.20], rot:[0.04,2.9,0.03], sink:0.26, r:0.48, id:'u2' },
    { a:'namaqualand_boulder_05', x:-1.05, z: 5.35, s:[0.95,0.70,0.85], rot:[0.04,0.4,0.06], sink:0.18, r:0.34, id:'u3' }, { a:'namaqualand_boulder_05', x: 9.05, z: 2.85, s:[1.05,0.90,0.95], rot:[0.04,4.2,0.04], sink:0.22, r:0.38, id:'u4' },
    { a:'namaqualand_boulder_05', x: 7.20, z: 3.95, s:[0.70,0.60,0.66], rot:[0.05,5.4,0.02], sink:0.15, r:0.25, id:'u5' }, { a:'namaqualand_boulder_05', x:-8.60, z: 0.85, s:[0.85,0.75,0.80], rot:[0.05,2.2,0.02], sink:0.18, r:0.31, id:'u6' },
  ],
  wood:[],
  styles:{ namaqualand_boulder_05:{ tint:[0.68,0.67,0.63], sunk:[0.62,0.56,0.38], tris:26000, film:0.28, grime:0.55, moss:0.30, aoMin:0.55, mossUV:5, mossTint:[1.35,1.55,0.78] } },
  fish:{ koi:22 }, size:{ koi:2.1 },
  cam:{ pos:[0.60,13.00,17.40], tgt:[0.10,1.15,-0.30], fov:36, far:23 },
};
