/* 经典黑框：阳极氧化黑铝包边 + 支脚灯架 + 深色橡木柜 */
import { HW, HD, TH } from '../dims.js';
import { outer, wet } from './filter.js';

/** @type {import('./filter.js').Filter} */ const FILTER = { kind:'black', intake:-2.10, bar:[1.02,2.06], clear:0.060 };
/** @param {any} c */
export const inside = c => wet(c, FILTER);

export const surfaces = ['black_oak_veneer', 'metal_brushed_dark'];
export function build(k){
  const wood = k.surface('black_oak_veneer', { grain:'v', tint:[0.42,0.37,0.33], rough:0.85 }), alu = k.surface('metal_brushed_dark', { size:1.6, metal:0.3, k:0.8 });
  k.cabinet({ body:wood, top:k.surface('black_oak_veneer', { tint:[0.42,0.37,0.33], rough:0.85 }) });                   // 顶板顺着长边走纹
  const T = 0.055;
  for(const y of [0.02, TH+0.005]) for(const s of [-1,1]){ k.box(alu, HW*2+0.05, T, 0.05, 0, y, s*(HD+0.002), 0.008); k.box(alu, 0.05, T, HD*2-0.04, s*(HW+0.002), y, 0, 0.008); }
  for(const sx of [-1,1]) for(const sz of [-1,1]) k.box(alu, 0.045, TH, 0.045, sx*(HW+0.002), TH/2, sz*(HD+0.002), 0.008);
  k.lamp(alu, { mount:'legs' }); outer(k, FILTER); k.backStrip();
}
