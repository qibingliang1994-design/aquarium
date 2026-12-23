/* 自然水域的岸：没有缸、没有房间，四周是地面、草木和石头 */
import { Group } from 'three/webgpu';
import { createTerrain } from '../terrain.js';
import { margin, shoreline, swimFloor } from '../nature/flora.js';
import { garden } from '../nature/garden.js';
import { outerLand, pondBed } from '../nature/ground.js';
import { floating, lilyVoxels, petioles } from '../nature/lily.js';

export const surfaces = [];
/** 底床换成一直延伸到岸上的高度场 */
export const bed = pondBed;
export function build(){}
/** 水体范围以外的全部东西 @param {{ def:any, lib:any }} o */
export function land({ def, lib }){
  const g = new Group(), c = { def, lib, terrain:createTerrain(def) }; g.name = 'exterior'; g.add(outerLand(c), ...floating(c), ...shoreline(c), ...garden(c)); return g;
}
/** 水里的和跨水线的：叶柄、鸢尾、滩石 @param {any} c */
export function inside(c){ petioles(c, (geo, mat)=>c.add(geo, mat, false)); margin(c); }
/** 鱼用的水底，比画面上的略高、略圆 @param {any} c */
export const floor = c => swimFloor(c);
/** 睡莲叶挡住的天光算进体素 @param {any} def */
export const vox = def => lilyVoxels(def);
