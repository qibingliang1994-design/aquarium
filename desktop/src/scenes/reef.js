/* 「珊瑚礁」：左侧大礁 = 双腿 + 横梁搭出的拱洞，右端伸出悬台；右侧低矮小礁；中间白砂水道自前左绕向右后（意图取自 src/scenes/presets.js 的 reef）
 * 字段说明见 schema.js。rock_3 是斜片，rot.x ≈ -0.65 时放平成平台 */
import { vnoise, sstep } from '../../../src/utils.js';
import { HZ } from '../dims.js';

// 全缸都是白珊瑚砂：两层用同一张贴图；下层不走 gamma，色调单独配平到颗粒的平均色，远处颗粒被剔掉时剖面不变色
const SAND = { a:'gravel_floor_02', size:0.62, tint:[1.29,1.24,1.17], gamma:0.9 }, DEEP = { ...SAND, tint:[1.44,1.41,1.42] }, GRAIN = [[0.50,0.47,0.41],[0.76,0.72,0.64]];

/** @type {import('./schema.js').SceneDef} */
export default {
  id:'reef', name:'珊瑚礁', shell:'reef', seed:11, edge:{ w:0.016, col:[0.018,0.018,0.020] },
  lamp:{ col:[0.90,0.96,1.0], k:1.22 }, room:{ k:0.55, yaw:0.47 }, exposure:2.5,
  water:{ sigma:[0.10,0.030,0.020], haze:0.012, scatter:[0.70,1.0,1.6] },
  backdrop:{ kind:'film', bottom:[0.010,0.035,0.070], top:[0.030,0.085,0.140] },
  bed:{
    soil:DEEP, sand:SAND, grain:{ shape:'chip', n:52000, soil:GRAIN, sand:GRAIN, rs:[0.0026,0.0072], rd:[0.0048,0.0098] }, path:()=>1,
    height(x, z){
      const rear = sstep(HZ,-HZ,z), ch = Math.exp(-(((x-0.62+0.25*Math.sin(z*2.2))/0.42)**2));                        // 水道略低，两侧礁脚下堆高
      return 0.15+0.07*rear+0.05*(1-ch)+0.05*(0.6*vnoise(x*1.3+2, z*1.3+5)+0.4*vnoise(x*4, z*4)-0.5);
    },
  },
  rocks:[
    { id:'legL',  a:'coral_rock_2', x:-1.56, z:-0.24, s:6.6, rot:[0,-0.55,0.05],  sink:0.24, r:0.46 },
    { id:'shoulderL', a:'coral_rock_1', x:-1.72, z:-0.10, s:5.2, rot:[0.1,1.2,0.25], y:0.34 },
    { id:'legR',  a:'coral_rock_2', x:-0.30, z:-0.24, s:5.2, rot:[0,2.5,0.06],  sink:0.18, r:0.36 },
    { id:'beam',  a:'coral_rock_1', x:-0.98, z:-0.26, s:7.0, rot:[0.05,3.3,-0.10], y:0.68 },
    { id:'beamB', a:'coral_rock_1', x:-0.40, z:-0.36, s:4.6, rot:[0.2,0.4,0.1], y:0.62 },
    { id:'ledgeR',a:'coral_rock_3', x:-0.06, z:-0.10, s:8.0, rot:[-0.56,1.9,0.12], y:0.62 },
    { id:'ledgeL',a:'coral_rock_3', x:-1.64, z: 0.20, s:7.4, rot:[-0.5,0.35,-0.1], y:0.32 },
    { id:'peak',  a:'coral_rock_1', x:-1.38, z:-0.28, s:5.0, rot:[0.1,0.5,0.15],  y:0.96 },
    { id:'footR', a:'coral_rock_1', x:-0.22, z: 0.18, s:4.8, rot:[0.1,0.4,0],   sink:0.12, r:0.32 },
    { id:'footL', a:'coral_rock_1', x:-1.70, z: 0.40, s:4.9, rot:[0.05,3.7,0],  sink:0.12, r:0.34 },
    { id:'footM', a:'coral_rock_3', x:-1.26, z: 0.10, s:5.0, rot:[-0.2,5.6,0],  sink:0.20, r:0.22 },
    { id:'isle',  a:'coral_rock_1', x: 1.50, z:-0.16, s:6.0, rot:[0,0.25,0],  sink:0.12, r:0.46 },
    { id:'isleB', a:'coral_rock_2', x: 1.58, z:-0.34, s:4.4, rot:[0,-0.9,0.05], sink:0.40, r:0.30 },
    { id:'isleT', a:'coral_rock_3', x: 1.22, z:-0.08, s:5.8, rot:[-0.5,2.6,0.08], y:0.33 },
    { id:'isleF', a:'coral_rock_1', x: 1.22, z: 0.20, s:3.8, rot:[0.05,2.2,0],  sink:0.10, r:0.26 },
    { id:'isleR', a:'coral_rock_3', x: 1.82, z: 0.14, s:5.0, rot:[-0.3,5.2,0], sink:0.16, r:0.26 },
  ],
  corals:[
    { a:'coral_acropora_valenciennesi', x:-1.58, z:-0.3, s:3.4, rot:[-0.057,0.599,0.022], sink:0.072, on:true },   // 左礁顶：长枝鹿角成丛，指形、丛球状依次下坡
    { a:'coral_acropora_valenciennesi', x:-1.76, z:-0.28, s:2.7, rot:[0.211,2.413,0.126], sink:0.027, on:true },
    { a:'coral_acropora_valenciennesi', x:-1.4, z:-0.4, s:2.6, rot:[-0.11,-2.081,-0.048], sink:0.037, on:true },
    { a:'coral_acropora_table', x:-0.56, z:-0.22, s:2.1, rot:[-0.031,0.499,0.05], sink:0.084, on:true },   // 桌面鹿角：横梁右肩，盖住拱顶
    { a:'coral_acropora_humilis', x:-1.142, z:-0.05, s:3.7, rot:[-0.144,0.403,-0.047], sink:0.064, on:true, tint:[0.72,0.84,1.42] },
    { a:'coral_acropora_retusa', x:-0.942, z:0.09, s:3.0, rot:[0.146,1.211,0.147], sink:0.066, on:true },
    { a:'coral_pocillopora_damicornis', x:-1.445, z:0.058, s:2.9, rot:[0.553,0.448,0.511], sink:0.088, on:true },
    { a:'coral_acropora_humilis', x:-1.248, z:-0.471, s:2.8, rot:[0.068,2.197,-0.08], sink:0.040, on:true },
    { id:'anemone-1', a:'coral_anemone', x:0.133, z:-0.066, s:3.8, rot:[-0.0,2.6,-0.024], sink:0.125, on:true },   // 右悬台：台沿的海葵正对水道，高度在小丑鱼的活动层里
    { a:'coral_acropora_cervicornis', x:-0.445, z:0.115, s:2.6, rot:[-0.134,3.0,-0.005], sink:0.080, on:true },
    { a:'coral_pocillopora_damicornis', x:-0.110, z:0.123, s:2.4, rot:[0.243,2.038,0.325], sink:0.072, on:true },
    { a:'coral_leather', x:-1.885, z:0.246, s:4.2, rot:[0.079,0.402,0.06], sink:0.059, on:true },   // 左肩台与坡脚
    { a:'coral_pavona_cactus', x:-1.889, z:-0.169, s:3.2, rot:[0.056,0.806,0.205], sink:0.140, on:true },
    { id:'anemone-2', a:'coral_anemone', x:-1.531, z:0.311, s:3.6, rot:[0.084,0.501,0.015], sink:0.119, on:true },
    { a:'coral_favites', x:-1.521, z:0.565, s:4.2, rot:[0.06,-0.75,0.05], sink:0.085 },
    { a:'coral_goniastrea', x:-1.945, z:0.486, s:2.6, rot:[-0.113,1.207,-0.131], sink:0.052, on:true },
    { a:'coral_lobophyllia', x:-1.115, z:0.438, s:2.1, rot:[-0.0,0.3,0.0], sink:0.055 },
    { a:'coral_favites', x:-0.489, z:0.412, s:4.4, rot:[0.074,-1.002,-0.06], y:0.166 },   // 右腿坡脚与悬台下的背阴处
    { a:'coral_goniastrea', x:-0.034, z:0.303, s:2.8, rot:[-0.0,0.6,-0.168], y:0.287 },
    { a:'coral_turbinaria', x:0.24, z:0.06, s:1.05, rot:[-0.0,-0.3,0.0], sink:0.041 },
    { a:'coral_leather', x:-0.04, z:0.58, s:3.0, rot:[-0.0,1.0,0.0], sink:0.024 },
    { a:'coral_favites', x:-0.294, z:0.005, s:[2.9,1.218,2.9], rot:[-0.747,1.47,1.387], y:0.596 },   // 贴壁的包壳状团块，压扁
    { a:'coral_goniastrea', x:-1.232, z:0.045, s:[2.4,1.08,2.4], rot:[0.033,1.932,1.542], y:0.854 },
    { a:'coral_goniastrea', x:-0.092, z:-0.102, s:[2.5,0.95,2.5], rot:[1.116,-0.483,-0.751], y:0.576 },   // 拱洞右壁：背阴处照样长包壳珊瑚，蓝光下由漫射蓝光激发，洞壁因此有层次
    { a:'coral_favites', x:-0.110, z:0.010, s:[1.5,0.75,1.5], rot:[0.866,-0.586,-1.156], y:0.439, tint:[0.80,1.10,0.80] },
    { a:'coral_seafan', x:-1.935, z:-0.502, s:5.0, rot:[-0.0,0.2,0.0], sink:0.078, on:true },   // 海扇：扇面朝前，立在侧后
    { a:'coral_seafan', x:0.14, z:-0.5, s:5.2, rot:[-0.0,-0.2,0.0], sink:0.031 },
    { a:'coral_pocillopora_grandis', x:1.6, z:-0.26, s:2.0, rot:[-0.044,0.6,-0.005], sink:0.098, on:true },   // 右礁：低矮，黄绿为主，只点一丛粉
    { id:'anemone-3', a:'coral_anemone', x:1.12, z:0.02, s:3.5, rot:[0.068,1.798,-0.061], sink:0.116, on:true },
    { a:'coral_acropora_retusa', x:1.62, z:0.1, s:2.6, rot:[0.274,0.389,-0.082], sink:0.048, on:true },
    { a:'coral_acropora_valenciennesi', x:1.92, z:-0.24, s:2.6, rot:[0.159,0.983,-0.211], sink:0.116, on:true },
    { a:'coral_goniastrea', x:1.08, z:0.42, s:3.8, rot:[0.042,0.699,-0.056], sink:0.054, on:true },
    { a:'coral_leather', x:1.832, z:0.209, s:3.6, rot:[-0.105,1.494,0.114], sink:0.076, on:true },
    { a:'coral_pocillopora_damicornis', x:1.401, z:0.359, s:2.3, rot:[0.261,1.975,-0.191], sink:0.108, on:true },
    { a:'coral_lobophyllia', x:1.562, z:0.565, s:1.9, rot:[-0.0,0.2,0.0], sink:0.049 },
    { a:'coral_seafan', x:1.96, z:-0.52, s:4.6, rot:[-0.0,0.25,0.0], sink:0.028 },
  ],
  pebbles:{ a:'namaqualand_stones_01', n:90, s:[0.28,1.15], tint:[1.95,2.15,2.35] },
  styles:{                                                        // 活体色：资产是博物馆标本配的保守色，按同种活体的常见色相各推一步
    coral_rock_1:{ tint:[0.92,0.92,0.80], film:0.34, grime:0.5 }, coral_rock_2:{ tint:[0.84,0.84,0.74], film:0.45, grime:0.5 }, coral_rock_3:{ tint:[0.92,0.90,0.80], film:0.34, grime:0.5 },
    coral_acropora_humilis:{ tint:[0.74,0.80,1.42], vivid:1.7, glow:0.65 }, coral_acropora_valenciennesi:{ tint:[1.02,0.70,1.46], vivid:1.8, glow:0.5 }, coral_acropora_cervicornis:{ tint:[0.68,1.12,0.74], vivid:1.6, glow:1.4 }, coral_acropora_retusa:{ tint:[0.70,1.22,0.68], vivid:1.6, glow:1.3 }, coral_acropora_table:{ tint:[1.18,0.76,1.14], vivid:1.8, glow:0.65 },
    coral_pocillopora_damicornis:{ tint:[1.42,0.64,0.98], vivid:1.6, glow:1.3 }, coral_pocillopora_grandis:{ tint:[0.84,1.12,0.66], vivid:1.5, glow:1.4 }, coral_pavona_cactus:{ tint:[0.80,1.14,0.70], vivid:1.5, glow:1.4 }, coral_turbinaria:{ tint:[1.10,0.98,0.56], vivid:1.4, glow:1.3 },
    coral_goniastrea:{ tint:[0.74,1.20,0.84], vivid:1.6, glow:1.2 }, coral_favites:{ tint:[1.32,0.84,0.78], vivid:1.5, glow:1.2 }, coral_lobophyllia:{ tint:[1.38,0.70,0.72], vivid:1.4, glow:1.1 }, coral_seafan:{ tint:[1.05,0.62,0.80], vivid:1.3 }, coral_anemone:{ tint:[0.98,1.06,0.80], vivid:1.2 }, coral_leather:{ tint:[0.98,0.98,0.82] },
  },
  passages:[{ c:[-0.90,0.56,-0.16], n:[0,0,1], w:0.36, h:0.36, len:0.45 }],                  // 大礁拱洞，按三角网格实测的净空
  air:null, fish:{ clown:6, chromis:12, ytang:1, btang:1, mandarin:2 },
  cam:{ pos:[0,1.15,9.0], tgt:[0,0.80,0], fov:30 },
};
