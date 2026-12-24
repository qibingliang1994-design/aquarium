/* 无框超白缸：低铁玻璃切边（倒角亮线 + 芯部青绿）、细硅胶缝、天花吊线灯、浅橡木柜 */
import { CylinderGeometry } from 'three/webgpu';
import { float, vec3, positionWorld, mix, smoothstep } from 'three/tsl';
import { HW, HD, HX, HZ, TH, WY, GLASS } from '../dims.js';
import { LAMP_Y, LAYER } from '../lamps.js';
import { noise3 } from '../build/kit.js';
import { outer, wet } from './filter.js';

/** 单鱼观察和光学校准也用这个缸型，那里不装管子，量具的画面才干净 @type {import('./filter.js').Filter} */
const FILTER = { kind:'steel', side:-0.76 };
const bare = (/** @type {{ id:string }} */ def) => def.id.startsWith('gym');
/** @param {any} c */
export const inside = c => { if(!bare(c.def)) wet(c, FILTER); };

export const surfaces = ['wood_oak', 'metal_brushed_silver'];

/** 玻璃切口（GLASS 约 9 mm）：横过厚度方向，两侧磨边受光发亮，中间是沿板面透过来的青绿；顺长边有缓慢明暗，来自板里映出的周围
 * @param {any} k @param {'x'|'y'|'z'} across 厚度方向 @param {number} mid 板中心到缸中心的距离 */
function cutEdge(k, across, mid){
  const t = positionWorld[across].abs().sub(mid).abs().div(GLASS/2), rim = smoothstep(0.72, 0.94, t), slow = noise3(positionWorld.mul(vec3(1.7,2.3,1.7))).mul(0.5).add(0.72);
  return k.plain([0,0,0], 0.1, { albedo:mix(vec3(0.052,0.165,0.140).mul(slow), vec3(0.34,0.47,0.44), rim.mul(0.8)), rough:mix(float(0.06), float(0.30), rim), trans:float(0.22) });
}
function glass(k){
  const back = k.plain(k.def.backdrop.bottom.map((v,i)=>(v+k.def.backdrop.top[i])*1.5), 0.45), ex = cutEdge(k, 'x', HW-GLASS/2), ez = cutEdge(k, 'z', HD-GLASS/2), sil = k.plain([0.27,0.31,0.30], 0.32), s0 = 0.010;
  // 缸底：隔着立板看到的底板切口。下半是深青绿，上沿被底床的影子压暗，和泥层之间没有硬边
  const y = positionWorld.y, foot = k.plain([0,0,0], 0.16, { albedo:mix(vec3(0.034,0.078,0.068), vec3(0.020,0.018,0.015), smoothstep(0.006, 0.019, y)).mul(noise3(positionWorld.mul(vec3(9,60,9))).mul(0.5).add(0.75)) });
  for(const s of [-1,1]){
    k.box(ez, HW*2, 0.006, GLASS, 0, TH, s*(HD-GLASS/2), 0.0025); k.box(ex, GLASS, 0.006, HD*2-GLASS*2-0.004, s*(HW-GLASS/2), TH, 0, 0.0025);        // 顶边：前后板通长，侧板夹在中间，接缝处留一道胶
    for(const z of [-1,1]){
      k.box(ex, GLASS+0.002, TH, 0.004, s*(HW-GLASS/2), TH/2, z*(HD+0.001), 0.0018); k.box(ez, 0.004, TH, GLASS+0.002, s*(HW+0.001), TH/2, z*(HD-GLASS/2), 0.0018);   // 正面看到侧板端面，侧面看到前后板端面
      k.box(sil, s0, TH-WY-0.02, s0, s*(HX-s0/2), (TH+WY)/2-0.005, z*(HZ-s0/2), 0.004);
    }
    k.box(back, 0.003, WY-0.02, 0.036, s*(HW+0.0005), WY/2+0.008, -HZ+0.014, 0.001);                          // 侧面看后角：背膜与胶缝收口，不露出后墙
    k.box(foot, HW*2-0.004, 0.024, 0.004, 0, 0.011, s*(HD+0.001), 0.0018); k.box(foot, 0.004, 0.024, HD*2-0.004, s*(HW+0.001), 0.011, 0, 0.0018);
  }
}
export function build(k){
  const oak = { size:2.6, rough:0.9, tint:[0.94,0.93,0.92] }, alu = k.surface('metal_brushed_silver', { size:1.6, metal:0.35, k:0.6 }), steel = k.plain([0.42,0.42,0.42], 0.3, { metal:float(0.8) });
  k.cabinet({ body:k.surface('wood_oak', oak), top:k.surface('wood_oak', { ...oak, grain:'v' }), doors:3 });      // 这张橡木的木纹本来就是竖的：门板竖纹、顶板顺长边
  k.box(k.plain([0.020,0.021,0.022], 0.92), HW*2-0.02, 0.020, HD*2-0.02, 0, -0.011, 0, 0.004);                  // 缸底调平垫
  glass(k); k.lamp(alu, { mount:'wires' }); if(!bare(k.def)) outer(k, FILTER); k.backStrip();
  // 吊线下端的锁线器 + 沿左后吊线走的电源线
  const up = (r, h, x, y, z, m) => k.add(new CylinderGeometry(r,r,h,12), m, x, y, z).layers.set(LAYER);
  for(const sx of [-1,1]) for(const sz of [-1,1]) up(0.013, 0.05, sx*(4.02/2-0.25), LAMP_Y+0.107, sz*0.1+0.02, steel);
  up(0.0065, 4, -4.02/2+0.32, LAMP_Y+2.08, -0.08, k.plain([0.05,0.05,0.052], 0.6));
}
