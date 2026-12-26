import { describe, it, expect } from 'vitest';
import { isDeepStrictEqual } from 'node:util';
import * as THREE from 'three';
import { reefArchGeo } from '../src/scenes/items/reef-arch-geo.js';
import { makeRockGeo } from '../src/scenes/items/natural-geo.js';

describe('礁拱', () => {
  it.each([1, 2, 4, 9])('种子 %i：有限、可与活石合批、拱洞前后贯通、避障球不堵洞', seed => {
    const { geometry: g, obstacles, gap } = reefArchGeo(seed);
    for (const a of Object.values(g.attributes)) expect(a.array.every(Number.isFinite)).toBe(true);
    expect(Object.keys(g.attributes).sort()).toEqual(Object.keys(makeRockGeo(0.2, 1, 'live').attributes).sort());
    expect(g.index).not.toBeNull();
    expect(g.index.count / 3).toBeLessThan(36000);
    g.computeBoundingBox();
    const { min, max } = g.boundingBox;
    expect(min.y).toBeLessThan(-0.07);                       // 柱脚埋进砂里
    expect(max.y).toBeLessThan(0.56);
    expect(Math.max(max.x, -min.x)).toBeLessThan(0.54);
    // 从正面往洞里打光线：中心一带全部穿过；两侧柱子则挡住
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), ray = new THREE.Raycaster();
    const hits = (x, y) => { ray.set(new THREE.Vector3(x, y, 1), new THREE.Vector3(0, 0, -1)); return ray.intersectObject(mesh).length; };
    for (const kx of [-0.25, 0, 0.25]) for (const ky of [0.3, 0.9, 1.3]) expect(hits(gap.c.x + gap.w * kx, gap.c.y * ky), `${kx},${ky}`).toBe(0);
    for (const s of [-1, 1]) expect(hits(gap.c.x + s * (gap.w / 2 + 0.09), 0.06)).toBeGreaterThan(0);
    for (const o of obstacles) expect(o.c.distanceTo(gap.c) - o.r).toBeGreaterThan(0.07);
  });
  it('同种子重建时顶点逐位相同', () => {
    const a = reefArchGeo(3).geometry, b = reefArchGeo(3).geometry;
    expect(isDeepStrictEqual(a.attributes.position.array, b.attributes.position.array)).toBe(true);
  });
});
