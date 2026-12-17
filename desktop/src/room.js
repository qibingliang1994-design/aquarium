/* 室内空间（缸外）：背墙、木地板、踢脚线 + 当前缸型的外壳。墙和地上的光只来自缸灯直射、水面焦散与 GI 探针，没有加法贴片 */
import { PlaneGeometry } from 'three/webgpu';
import { float, vec3, positionWorld, mix } from 'three/tsl';
import { FLOOR_Y, SKIRT, WALL_Z } from './dims.js';
import { gMaterial } from './gbuffer.js';
import { planar } from './surface.js';
import { shellKit } from './shells/kit.js';

/** 住家客厅（沙发、窗帘、壁炉），朝向取深色电视柜正对鱼缸：前玻璃映不出亮块，也不发白。
 * 原片是暖光下拍的：先降饱和度，再按照到背墙上的光做白平衡（留两成暖意），平均亮度取旧环境的 1.4 倍左右：住家没有摄影棚的顶灯，朝上的面受光少，靠它补回一部分 */
export const ROOM_ENV = { name:'lythwood_room', sat:0.55, gain:[0.830,1.015,1.275] };
export const ROOM_SURFACES = ['wood_floor', 'painted_plaster_wall'];
/** @param {import('./shells/index.js').Shell} shell */
export function buildRoom(def, surfaces, lampCol, shell){
  const k = shellKit({ def, lampCol, surfaces });
  const ws = planar(surfaces.painted_plaster_wall, positionWorld.xy, 7.5, 0.8), fs = planar(surfaces.wood_floor, positionWorld.zx, 7.7);
  k.add(new PlaneGeometry(40,14), gMaterial({ interior:false, ...ws, albedo:mix(ws.albedo, vec3(0.60,0.565,0.485), 0.65) }), 0, FLOOR_Y+7, WALL_Z);
  const fl = k.add(new PlaneGeometry(40,30), gMaterial({ interior:false, ...fs, albedo:fs.albedo.mul(0.62) }), 0, FLOOR_Y, WALL_Z+15); fl.rotation.x = -Math.PI/2;
  k.box(gMaterial({ interior:false, albedo:vec3(0.62,0.6,0.57), rough:float(0.45) }), 40, SKIRT, 0.06, 0, FLOOR_Y+SKIRT/2, WALL_Z+0.03);
  const room = k.g.children.length; shell.build(k); k.g.children.slice(room).forEach(m=>{ m.userData.shell = true; });
  return k.g;
}
