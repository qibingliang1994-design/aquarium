/* 标准校准球组（规格 3.2①）：Chrome / 18% 灰 / 粗糙度阶梯。默认隐藏，验收时由 __dt.calib(true) 打开 */
import { BoxGeometry, Group, Mesh, SphereGeometry } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { float, vec3 } from 'three/tsl';
import { gMaterial } from './gbuffer.js';
import { cm } from './dims.js';

export const CALIB = [
  { id:'chrome', metal:1, rough:0.02, alb:0.95 }, { id:'gray18', metal:0, rough:1, alb:0.18 },
  { id:'r0.1', metal:1, rough:0.1, alb:0.9 }, { id:'r0.3', metal:1, rough:0.3, alb:0.9 }, { id:'r0.6', metal:1, rough:0.6, alb:0.9 }, { id:'r0.9', metal:1, rough:0.9, alb:0.9 },
];
export function buildCalib(){
  const g = new Group(); g.visible = false; g.position.set(0, 0.35, 3.1);
  const board = new Mesh(new RoundedBoxGeometry(2.9,0.05,0.62,3,0.012), gMaterial({ interior:false, albedo:vec3(0.35), rough:float(0.6) })); board.position.y = -0.225; g.add(board);
  CALIB.forEach((c,i)=>{ const m = new Mesh(new SphereGeometry(0.2,96,64), gMaterial({ interior:false, albedo:vec3(c.alb), rough:float(c.rough), metal:float(c.metal) })); m.position.x = (i-2.5)*0.46; m.name = c.id; g.add(m); });
  return g;
}

/** 半影量规（T1.3③）：水下白板 + 离板 2 cm 与 30 cm 的两根横杆。默认隐藏，只有验收脚本打开 */
export const PENUMBRA = { y:0.42, gaps:[2,30], x:[-0.5,0.75] };
export function buildPenumbraRig(){
  const mat = a => gMaterial({ albedo:vec3(a), rough:float(0.9) }), out = [], box = (w,h,d,x,y,z,a) => { const m = new Mesh(new BoxGeometry(w,h,d), mat(a)); m.position.set(x,y,z); m.updateMatrix(); m.matrixAutoUpdate = false; m.visible = false; m.name = 'rig'; out.push(m); };
  box(3, 0.02, 1.2, 0.1, PENUMBRA.y, 0, 0.6);
  PENUMBRA.gaps.forEach((g,i)=>box(0.16, 0.02, 0.9, PENUMBRA.x[i], PENUMBRA.y+0.02+cm(g), 0, 0.05));
  return out;
}
