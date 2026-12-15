import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import { createPearling } from '../src/systems/pearling.js';
import { CUT_U } from '../src/scenes/items/leaf-shapes.js';
import { stubCanvasDocument } from './fixtures/shader-env.js';

describe('草尖气泡线', () => {
  const make = () => createPearling({ parent: new THREE.Group(), material: new THREE.MeshBasicMaterial(), waterY: 1.84 });
  const alive = p => { let n = 0; const m = new THREE.Matrix4(); for (let i = 0; i < p.mesh.count; i++) { p.mesh.getMatrixAt(i, m); if (m.elements[0] > 0) n++; } return n; };
  const run = (p, sec, light) => { for (let t = 0; t < sec; t += 0.05) p.update(0.05, t, light); };
  it('白天冒泡、夜里不冒，越过水面即消失，清空后归零', () => {
    const day = make(), night = make(), at = () => [new THREE.Vector3(0, 0.6, 0), new THREE.Vector3(1, 0.4, 0.1)];
    day.setSpots(at()); night.setSpots(at());
    run(day, 6, 1); run(night, 6, 0);
    expect(alive(day)).toBeGreaterThan(5);
    expect(alive(night)).toBe(0);
    const m = new THREE.Matrix4();
    for (let i = 0; i < day.mesh.count; i++) { day.mesh.getMatrixAt(i, m); expect(m.elements[13]).toBeLessThan(1.84); }
    day.reset(); expect(alive(day)).toBe(0);
  });
  it('没有出泡点也能更新', () => { const p = make(); p.setSpots([]); run(p, 1, 1); expect(alive(p)).toBe(0); });
});

describe('叶片编号', () => {
  beforeEach(() => stubCanvasDocument(vi));
  it('每片叶 u 的整数部分一致，相邻叶不同；茎不编号；小圆叶带裁切标记', async () => {
    const { tagLeaves } = await import('../src/scenes/items/plants.js');
    const { makeLeaf } = await import('../src/scenes/items/leaf-shapes.js');
    const { mergeGeometries } = await import('three/addons/utils/BufferGeometryUtils.js');
    const o = { len: 0.1, width: 0.03, cBase: 0x305020, cTip: 0x80b040, segs: 3, cols: 2 };
    const stem = makeLeaf(o); stem.attributes.uv.array.fill(0);
    const leaf = makeLeaf(o), n = leaf.attributes.uv.count;
    const g = tagLeaves(mergeGeometries([stem, leaf, makeLeaf(o), makeLeaf({ ...o, cut: true })])), uv = g.attributes.uv;
    const part = k => Array.from({ length: n }, (_, i) => uv.getX(k * n + i));
    expect(part(0).every(u => u === 0)).toBe(true);
    const base = k => Math.min(...part(k));
    for (const k of [1, 2, 3]) expect(Math.max(...part(k)) - base(k)).toBeCloseTo(1, 4);
    expect(base(1)).not.toBe(base(2));
    expect(base(2)).toBeLessThan(CUT_U);
    expect(base(3)).toBeGreaterThan(CUT_U);
  });
});
