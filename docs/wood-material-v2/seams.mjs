import { log } from 'node:console';
import * as THREE from 'three';
import { growStump, growFallen } from '../../src/scenes/items/root-wood-geo.js';
import { makeRng } from '../../src/utils.js';
import { PRESETS } from '../../src/scenes/presets.js';

// 只读复测。几何合并后第一段为主干侧面，分段数取自 userData.tube。
// tint 只影响顶点色，不参与本次测量。距离已乘预设缩放，角度单位为度。
const tint = { base: 0x7d543d, dark: 0x2a1810, light: 0xb08c70 };
const vec = (a, i) => new THREE.Vector3().fromBufferAttribute(a, i);
for (const scene of PRESETS) for (const item of scene.items) {
  const { type, seed, s } = item;
  if (!['crownWood', 'rootWood', 'fallenWood'].includes(type)) continue;
  const fallen = type === 'fallenWood';
  const { geometry } = fallen ? growFallen(makeRng(seed), seed, tint)
    : growStump(makeRng(seed), seed, tint, type === 'crownWood');
  const { position, normal, uv, aBark } = geometry.attributes;
  const { segs, radial } = geometry.userData.tube, rings = segs + 1;
  const gaps = [], angles = [];
  for (let k = 0; k < rings; k++) {
    const i = k * (radial + 1), j = i + radial;
    if (uv.getY(i) !== uv.getY(j) || uv.getX(j) - uv.getX(i) !== 1) throw Error(item.id + ' 主干 UV 排布已变，请重查取样下标');
    gaps.push(vec(position, i).distanceTo(vec(position, j)) * s);
    angles.push(vec(normal, i).angleTo(vec(normal, j)) * 180 / Math.PI);
  }
  // 树皮权重按整件木材的三角形面积加权，包含背面和埋入部分。
  let area = 0, bark = 0;
  for (let i = 0; i < geometry.index.count; i += 3) {
    const vs = [0, 1, 2].map(k => geometry.index.getX(i + k));
    const a = new THREE.Triangle(...vs.map(v => vec(position, v))).getArea();
    area += a;
    bark += a * vs.reduce((sum, v) => sum + Math.max(0, aBark.getX(v)), 0) / 3;
  }
  log(item.id, type, {
    rings, gaps: gaps.filter(v => v > 1e-5).length, gapMax: Math.max(...gaps),
    angleMed: angles.sort((a, b) => a - b)[Math.floor(rings / 2)], bark: bark / area,
  });
}
