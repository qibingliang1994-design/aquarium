import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { sanitizeItem } from '../src/scenes/scene-doc.js';
import { boundsFor } from '../src/scenes/tank-bounds.js';
import { placeLimits } from '../src/scenes/item-meta.js';
import { pondD } from '../src/scene/pond-shape.js';
import { threadGap } from '../src/entities/fish/habits.js';
import { SPECIES } from '../src/entities/fish/species.js';

describe('小河的独立岸域', () => {
  const b = boundsFor('river');
  it('只有岸边物件能上岸；水中硬景与鱼的边界仍是默认缸', () => {
    expect(b.swim).toEqual({ x: 2.13, z: 0.74 });
    const land = placeLimits('fallenWood', 1, b), rock = placeLimits('rootWood', 1, b);
    expect(land.z).toBeGreaterThan(2);
    expect(rock).toEqual(placeLimits('rootWood', 1));
    expect(sanitizeItem({ type: 'fallenWood', x: -3, z: -2, s: 1 }, b)).toMatchObject({ x: -3, z: -2 });
    expect(sanitizeItem({ type: 'rootWood', x: -3, z: -2, s: 1 }, b).z).toBeGreaterThan(-0.75);
  });
});

describe('游域', () => {
  it('大户外池塘：游域外扩 0.06 后整圈 pondD 小于 0.93', () => {
    const { x, z } = boundsFor('outdoor').swim, X = x + 0.06, Z = z + 0.06;
    for (let i = 0; i <= 400; i++) {
      const t = i / 200 - 1;
      for (const [px, pz] of [[t * X, Z], [t * X, -Z], [X, t * Z], [-X, t * Z]]) expect(pondD(px, pz), `${px},${pz}`).toBeLessThan(0.93);
    }
  });
  it('钻洞净空按体高算：小拱放行小鱼、拦下神仙鱼，大拱都能过', () => {
    const H = id => SPECIES.find(s => s.id === id).H, hole = h => ({ c: new THREE.Vector3(0, 0.3 + h / 2, 0), n: new THREE.Vector3(0, 0, 1), w: 0.4, h, len: 0.2 });
    const fits = (id, h) => { const { lo, hi } = threadGap(hole(h), H(id), 0.3); return lo <= hi; };
    expect(fits('angel', 0.29)).toBe(false);
    for (const id of ['clown', 'mandarin', 'ytang', 'btang', 'idol']) expect(fits(id, 0.31), id).toBe(true);
    expect(fits('angel', 0.4)).toBe(true);
  });
});
