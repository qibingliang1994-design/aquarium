/* 「ADA 岩组」：青龙石三尊石组。主石立在左侧黄金分割处、向右上挑，副石与添石顺着它的势低下去；
 * 右岸一组小石隔谷呼应。整片矮草随坡起伏，中间一道化妆砂谷由前向后收窄，右上大面积留白
 * 字段说明见 scenes/schema.js。纯数据 + 小函数，不许引用 three 或 DOM */
import { vnoise, sstep } from '../../../src/utils.js';
import { HX, HZ } from '../dims.js';

const valley = z => { const t = (HZ-z)/(2*HZ); return { t, cx:0.62-0.34*sstep(0,0.62,t)+0.20*sstep(0.55,1,t), w:0.50*Math.max(0,1-t)**1.25+0.055 }; };
/** 砂谷权重：谷缘有大小两层起伏，草和砂互相咬进去 */
const path = (x, z) => { const { cx, w } = valley(z), d = Math.abs(x-cx)+(vnoise(x*5+3, z*5)-0.5)*0.13+(vnoise(x*19, z*19+9)-0.5)*0.05; return 1-sstep(w*0.80, w*1.08, d); };

/** 整片草皮：错开的六角格上每格一块迷你矮珍珠，让开砂谷。间距按块径的一半多一点，不漏底 */
function lawn(step, h, z0=-HZ+0.12, k=0){
  const out = /** @type {[string,number,number,number,number,number][]} */ ([]); let j = 0;
  for(let z=z0;z<HZ-0.125;z+=step*0.87, j++) for(let x=-HX+0.11+(j%2)*step/2;x<HX-0.10;x+=step){
    const u = x+(vnoise(x*9+1+k,z*9)-0.5)*step*0.7, v = Math.min(HZ-0.135, z+(vnoise(x*9,z*9+7+k)-0.5)*step*0.7); if(path(u,v)>0.10) continue;
    out.push(['carpet', u, v, h*(0.86+0.40*vnoise(u*1.7+4, v*1.7)), 1, 0.045]);
  }
  return out;
}

/** 贴侧玻璃的一溜小块草皮：一半叶子压在玻璃上，不补就会在镜像里露一道土沟 */
const rim = () => Array.from({ length:92 }, (_,i)=>/** @type {[string,number,number,number,number,number]} */ (['carpet', (i%2 ? 1 : -1)*(HX-(i%4<2 ? 0.026 : 0.095)), -HZ+0.08+Math.floor(i/4)*0.068+(i%4<2 ? 0 : 0.034), 0.050+0.014*vnoise(i*1.7,3.1), 1, 0.012]));

/** @type {import('./schema.js').SceneDef} */
export default {
  id:'iwagumi', name:'ADA 岩组', shell:'ada', seed:11, edge:{ w:0.010, col:[0.36,0.42,0.40] },
  lamp:{ col:[0.985,0.985,0.96], k:1.14 }, room:{ k:0.55, yaw:0.47 }, exposure:2.5,
  water:{ sigma:[0.090,0.030,0.032], haze:0.012 },
  backdrop:{ kind:'screen', bottom:[0.48,0.61,0.67], top:[0.80,0.84,0.84], glow:0.82 },
  bed:{
    soil:{ a:'gravel_stones', size:0.95, tint:[0.80,0.62,0.46] }, sand:{ a:'gravel_floor_02', size:0.50, tint:[1.16,1.04,0.86], gamma:0.9 },
    grain:{ n:46000, fill:false, soil:[[0.026,0.019,0.013],[0.060,0.042,0.028]], sand:[[0.34,0.29,0.21],[0.58,0.51,0.40]] },
    path,
    height(x, z, p){
      const rear = sstep(HZ,-HZ,z), L = sstep(0.35,-1.75,x), R = sstep(0.65,2.15,x), n = 0.09*(0.6*vnoise(x*0.9+8.3, z*0.9+2.1)+0.3*vnoise(x*2.4, z*2.4+3)+0.1*vnoise(x*7, z*7)-0.5);
      return 0.17+n+0.25*rear+L*(0.07+0.28*rear)+R*(0.05+0.22*rear)-0.035*p;
    },
  },
  rocks:[
    // 左岸主石组：主石最高最宽，两块副石贴在脚下，走势一律向右上
    { id:'main', a:'stone_seiryu_1', x:-0.66, z:-0.16, s:4.5, rot:[0.02,0.30,-0.30], sink:0.26, r:0.44 },
    { a:'stone_seiryu_2', x:-1.30, z:-0.10, s:3.1, rot:[0.04,0.35,-0.12], sink:0.16, r:0.27 },
    { a:'stone_seiryu_4', x:-0.10, z: 0.10, s:3.2, rot:[0.02,0.12,-0.04], sink:0.09, r:0.27 },
    { a:'stone_seiryu_5', x:-1.02, z: 0.30, s:2.9, rot:[0.05,0.55,-0.10], sink:0.08, r:0.20 },
    { a:'stone_seiryu_5', x:-1.74, z: 0.12, s:2.2, rot:[0.02,2.5,-0.08],  sink:0.06, r:0.16 },
    { a:'stone_seiryu_4', x:-0.46, z: 0.46, s:1.5, rot:[0.04,0.7,-0.06],  sink:0.05, r:0.12 },
    // 右岸：受石略向左回应，矮一半
    { a:'stone_seiryu_2', x: 1.28, z:-0.34, s:2.6, rot:[0.02,3.5,0.06],   sink:0.14, r:0.23 },
    { a:'stone_seiryu_4', x: 1.60, z:-0.10, s:2.4, rot:[0.03,3.0,0.05],   sink:0.08, r:0.21 },
    { a:'stone_seiryu_5', x: 0.98, z:-0.06, s:1.7, rot:[0.04,4.4,0.04],   sink:0.05, r:0.13 },
    { a:'stone_seiryu_5', x: 1.42, z: 0.34, s:1.2, rot:[0.03,1.3,0.0],    sink:0.04, r:0.10 },
  ],
  styles:{ stone_seiryu_1:{ tint:[0.84,0.79,0.72] }, stone_seiryu_2:{ tint:[0.80,0.75,0.68] }, stone_seiryu_4:{ tint:[0.80,0.75,0.68] }, stone_seiryu_5:{ tint:[0.84,0.79,0.72] } },
  pebbles:{ a:'namaqualand_stones_01', n:60, s:[0.25,0.95], tint:[0.50,0.53,0.56] },
  plants:[...lawn(0.116, 0.061), ...lawn(0.150, 0.046, -HZ+0.16, 31), ...rim()],             // 第二遍块小一号，补前一遍留下的空当
  // 牛毛毡只在石背、后坡和石脚长高一点，把石头"种"进草里
  grass:[
    { x:-1.72, z:-0.66, rx:0.62, rz:0.20, n:1700, h:0.17 }, { x:-1.80, z:-0.40, rx:0.46, rz:0.20, n:1000, h:0.10 }, { x:-0.55, z:-0.66, rx:0.72, rz:0.18, n:1400, h:0.14 }, { x:1.66, z:-0.68, rx:0.66, rz:0.18, n:1500, h:0.145 }, { x:1.86, z:-0.42, rx:0.40, rz:0.20, n:900, h:0.095 },
    { x:-0.95, z:0.10, rx:0.50, rz:0.14, n:700, h:0.11 }, { x:1.35, z:0.02, rx:0.45, rz:0.14, n:600, h:0.10 },
    { x:-1.35, z:0.30, rx:1.00, rz:0.58, n:3600, h:0.075 }, { x:1.60, z:0.26, rx:0.80, rz:0.62, n:2600, h:0.075 },      // 草皮里零星混生的短针叶，打散块与块的边界
    { x:-2.18, z:0.02, rx:0.09, rz:0.90, n:1300, h:0.055 }, { x:2.18, z:0.02, rx:0.09, rz:0.90, n:1300, h:0.055 }, { x:-1.10, z:0.79, rx:1.15, rz:0.06, n:900, h:0.062 }, { x:1.75, z:0.79, rx:0.60, rz:0.06, n:500, h:0.062 },      // 贴玻璃的一圈：镜像里不露裸土
  ],
  air:null,
  fish:{ medaka:16, medakaF:12 },          // 规格 2.2：岩组只放青鳉一种（雌雄两个模型），小精灵已退役
  cam:{ pos:[0,1.02,12.2], tgt:[0,1.02,0], fov:13.4 },
};
