/* 「苔石山」：致敬 2008 年 IAPLC 冠军作品的构图意境。主峰偏左、直抵水面，次峰隔谷错开半个身位，山势向右一级级落下去；
 * 谷口碎石一路铺进深处，越远越小越密，靠大小递减和水的雾化拉开远近
 * 字段说明见 scenes/schema.js。纯数据 + 小函数，不许引用 three 或 DOM */
import { vnoise, sstep } from '../../../src/utils.js';
import { HX, HZ } from '../dims.js';

/** 谷底中线：前口偏右，绕过主峰山脚，再折向两峰之间 */
const gorge = z => { const t = Math.min(1, Math.max(0, (HZ-z)/(2*HZ))); return { t, cx:0.10+0.11*Math.sin(t*4.4)*(1-t)+0.07*t, w:0.42*(1-t)**1.3+0.135 }; };
const path = (x, z) => { const { cx, w } = gorge(z), d = Math.abs(x-cx)+(vnoise(x*5+3, z*5)-0.5)*0.12+(vnoise(x*19, z*19+9)-0.5)*0.05; return 1-sstep(w*0.78, w*1.10, d); };

/** 碎石沿谷底铺：由前向后倍率从大到小、间距从疏到密。整组顺着谷底的坡仰起，不会前排悬空、后排埋没 */
function scree(){
  const n = 13, pitch = 0.17;
  return Array.from({ length:n }, (_,i)=>{
    const u = i/(n-1), z = HZ-0.32-(2*HZ-0.42)*u**0.88, { cx, w } = gorge(z), q = vnoise(i*3.7+1, 5.3), side = i%3-1+0.5*(q-0.5), yaw = i*2.4, s = (3.9*(1-u)**1.1+1.35)*(0.85+0.3*q);
    return { a:'stone_rubble', x:cx+side*w*0.62, z, s, rot:[pitch*Math.cos(yaw), yaw, pitch*Math.sin(yaw)], sink:0.003*s+0.032, r:0, lite:u>0.35 };
  });
}
/** 山脚草皮：只在两侧缓坡，块大小随远近递减 */
function lawn(step, h, z0=-HZ+0.10, k=0){
  const out = /** @type {[string,number,number,number,number,number][]} */ ([]); let j = 0;
  for(let z=z0;z<HZ-0.125;z+=step*0.87, j++) for(let x=-HX+0.11+(j%2)*step/2;x<HX-0.10;x+=step){
    const u = x+(vnoise(x*9+1+k,z*9)-0.5)*step*0.7, v = Math.min(HZ-0.135, z+(vnoise(x*9,z*9+7+k)-0.5)*step*0.7); if(path(u,v)>0.08) continue;
    out.push(['carpet', u, v, h*(0.82+0.40*vnoise(u*1.7+4, v*1.7)), 1, 0.08]);
  }
  return out;
}
/** 贴侧玻璃的一溜小块草皮：一半叶子压在玻璃上，不补就会在镜像里露一道土沟 */
const rim = () => Array.from({ length:92 }, (_,i)=>/** @type {[string,number,number,number,number,number]} */ (['carpet', (i%2 ? 1 : -1)*(HX-(i%4<2 ? 0.026 : 0.095)), -HZ+0.08+Math.floor(i/4)*0.068+(i%4<2 ? 0 : 0.034), 0.050+0.014*vnoise(i*1.7,3.1), 1, 0.012]));

/** @type {import('./schema.js').SceneDef} */
export default {
  id:'donha', name:'苔石山', shell:'ada', seed:29, edge:{ w:0.010, col:[0.36,0.42,0.40] },
  lamp:{ col:[0.97,0.985,0.97], k:1.14 }, room:{ k:0.55, yaw:0.47 }, exposure:2.5,
  water:{ sigma:[0.135,0.042,0.034], haze:0.034 },
  backdrop:{ kind:'screen', bottom:[0.34,0.50,0.60], top:[0.72,0.81,0.84], glow:0.80 },
  bed:{
    soil:{ a:'gravel_stones', size:0.95, tint:[0.80,0.62,0.46] }, sand:{ a:'gravel_floor_02', size:0.50, tint:[0.62,0.57,0.48], gamma:0.95 },
    grain:{ n:46000, fill:false, soil:[[0.026,0.019,0.013],[0.060,0.042,0.028]], sand:[[0.17,0.15,0.115],[0.34,0.30,0.235]] },
    path,
    height(x, z, p){                                                              // 谷底一路抬高，尽头略低于两岸，背光从山口透出来
      const rear = sstep(HZ,-HZ,z), L = sstep(0.10,-1.50,x), R = sstep(0.30,1.90,x), n = 0.08*(0.6*vnoise(x*0.9+3.3, z*0.9+6.1)+0.3*vnoise(x*2.4, z*2.4+3)+0.1*vnoise(x*7, z*7)-0.5);
      return 0.16+n+0.30*rear+L*(0.06+0.16*rear)+R*(0.05+0.10*rear)-0.04*p;
    },
  },
  rocks:[
    // 左峰群：主峰 + 紧靠的肩峰，互相咬住连成一道山梁；横向倍率略大，山才有山脚而不是一根根石柱
    { id:'p1', a:'stone_moss_1', x:-0.64, z:-0.30, s:[4.75,4.25,4.4], rot:[0.0,2.2,0.03],   sink:0.16, r:0.38 },
    { id:'p2', a:'stone_moss_2', x:-1.02, z:-0.24, s:[4.50,3.75,4.2], rot:[0.03,2.9,0.06],   sink:0.14, r:0.30 },
    { id:'p3', a:'stone_moss_3', x:-0.30, z:-0.44, s:[4.10,4.15,4.1], rot:[0.02,0.7,-0.05],  sink:0.14, r:0.30 },
    { id:'p4', a:'stone_moss_4', x:-1.38, z:-0.42, s:[5.00,4.30,4.6], rot:[0.0,1.7,0.04],    sink:0.14, r:0.30 },
    { id:'p5', a:'stone_moss_3', x:-1.82, z:-0.40, s:[4.00,2.75,3.4], rot:[0.03,3.4,0.07],   sink:0.12, r:0.26 },
    // 右峰群：次峰隔谷、退后半个身位，再一级级落下去
    { id:'q1', a:'stone_moss_1', x: 0.72, z:-0.44, s:[4.00,3.30,3.8], rot:[0.0,1.6,-0.03],   sink:0.14, r:0.31 },
    { id:'q2', a:'stone_moss_2', x: 1.06, z:-0.40, s:[3.70,2.70,3.4], rot:[0.02,0.5,-0.06],  sink:0.12, r:0.24 },
    { id:'q3', a:'stone_moss_4', x: 1.40, z:-0.46, s:[4.10,3.05,3.6], rot:[0.02,4.6,-0.03],  sink:0.12, r:0.25 },
    { id:'q4', a:'stone_moss_3', x: 1.76, z:-0.42, s:[3.10,2.10,2.7], rot:[0.02,1.9,-0.06],  sink:0.10, r:0.21 },
    { id:'q5', a:'stone_moss_4', x: 2.04, z:-0.58, s:[2.30,1.35,2.0], rot:[0.03,0.4,-0.06],  sink:0.07, r:0.14 },
    // 前景山脚：压住峰脚的接缝，也把谷口夹窄
    { id:'f1', a:'stone_moss_4', x:-0.86, z: 0.10, s:[3.30,2.40,2.8], rot:[0.04,0.5,0.08],   sink:0.12, r:0.22 },
    { id:'f2', a:'stone_moss_3', x:-0.40, z:-0.02, s:[2.60,2.10,2.4], rot:[0.05,2.6,-0.08],  sink:0.11, r:0.19 },
    { id:'f3', a:'stone_moss_3', x:-1.40, z: 0.00, s:[3.00,1.90,2.5], rot:[0.02,5.2,0.06],   sink:0.10, r:0.21 },
    { id:'f4', a:'stone_moss_4', x: 0.66, z:-0.02, s:[2.70,1.95,2.3], rot:[0.04,5.1,-0.05],  sink:0.10, r:0.19 },
    { id:'f5', a:'stone_moss_3', x: 1.16, z:-0.06, s:[2.50,1.50,2.1], rot:[0.03,2.4,-0.06],  sink:0.08, r:0.18 },
    { id:'f6', a:'stone_moss_4', x:-0.62, z: 0.42, s:[1.45,1.00,1.3], rot:[0.06,4.4,0.12],   sink:0.07, r:0.11 },
    ...scree(),
  ],
  // 四件苔石原色从橙到米白，统一压成浸水后的灰橄榄褐；film 是石面上贴着长的那层藓膜，绒簇之间才不露光石头
  styles:{
    stone_moss_1:{ tint:[0.31,0.68,0.98], film:1, grime:0.65, moss:0.80, mossTint:[1.18,1.42,0.80] }, stone_moss_2:{ tint:[0.24,0.36,0.29], film:1, grime:0.65, moss:0.80, mossTint:[1.18,1.42,0.80] },
    stone_moss_3:{ tint:[0.235,0.44,0.46], film:1, grime:0.65, moss:0.80, mossTint:[1.18,1.42,0.80] }, stone_moss_4:{ tint:[0.33,0.61,0.57], film:1, grime:0.65, moss:0.80, mossTint:[1.18,1.42,0.80] }, stone_rubble:{ tint:[0.50,0.82,1.30], film:0.25, grime:0.50 },
  },
  pebbles:{ a:'namaqualand_stones_01', n:210, s:[0.20,0.95], tint:[0.46,0.50,0.50] },
  // 主峰与次峰苔最厚，往两侧和远处递减；石面先铺苔毯（styles 的 moss），绒簇只负责冒头
  moss:[
    { a:'moss_tuft', on:['p1','q1'], n:300, s:0.92, tint:[1.25,1.42,0.95], spread:true }, { a:'moss_tuft', on:['p2','p3','p4'], n:230, s:0.90, tint:[1.20,1.36,0.95], spread:true },
    { a:'moss_tuft', on:['f1','f2','f4','q2','q3'], n:150, s:0.86, tint:[1.28,1.42,0.95], spread:true }, { a:'moss_tuft', on:['p5','q4','q5','f3','f5','f6'], n:90, s:0.82, tint:[1.25,1.40,0.95], spread:true },
  ],
  plants:[
    ...lawn(0.122, 0.056), ...lawn(0.150, 0.044, -HZ+0.16, 31), ...rim(),                      // 第二遍块小一号，补前一遍留下的空当
    // 山脚灌丛：细叶小丛只有峰高的十分之一，山因此显得高
    ['pearl',-1.62,0.06,0.15,4,0.10], ['pearl',-1.14,0.22,0.12,3,0.07], ['pearl',-0.66,0.26,0.11,3,0.07], ['pearl',-2.06,-0.34,0.17,4,0.09], ['pearl',0.94,0.14,0.11,3,0.07], ['pearl',1.40,-0.10,0.13,4,0.10], ['pearl',2.04,-0.30,0.14,3,0.08],
  ],
  grass:[
    { x:-0.86, z:0.34, rx:0.60, rz:0.30, n:1500, h:0.062 }, { x:0.98, z:0.20, rx:0.46, rz:0.34, n:1300, h:0.062 }, { x:-1.30, z:-0.70, rx:0.80, rz:0.12, n:700, h:0.10 }, { x:1.50, z:-0.72, rx:0.70, rz:0.11, n:700, h:0.09 },
    { x:-1.62, z:0.34, rx:0.66, rz:0.48, n:2000, h:0.080 }, { x:1.52, z:0.32, rx:0.74, rz:0.50, n:2200, h:0.080 },
    { x:-2.18, z:0.02, rx:0.09, rz:0.90, n:1300, h:0.055 }, { x:2.18, z:0.02, rx:0.09, rz:0.90, n:1300, h:0.055 }, { x:-1.35, z:0.79, rx:0.90, rz:0.06, n:700, h:0.062 }, { x:1.40, z:0.79, rx:0.88, rz:0.06, n:700, h:0.062 },
    { x:1.75, z:-0.12, rx:0.45, rz:0.18, n:700, h:0.11 }, { x:-1.75, z:-0.06, rx:0.40, rz:0.18, n:700, h:0.12 },
  ],
  air:null,
  fish:{ tanichthys:32, oto:3 },   // 唐鱼替换旧霓虹灯替身 tetra（规格 2.2）
  cam:{ pos:[0,1.02,12.2], tgt:[0,1.02,0], fov:13.4 },
};
