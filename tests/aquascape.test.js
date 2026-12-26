import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { findPreset } from '../src/scenes/presets.js';
import { sanitizeDoc, sanitizeItem } from '../src/scenes/scene-doc.js';
import { boundsFor } from '../src/scenes/tank-bounds.js';
import { placeLimits } from '../src/scenes/item-meta.js';
import { contactFeet } from '../src/scenes/bed-contact.js';
import { pondD } from '../src/scene/pond-shape.js';
import { threadGap } from '../src/entities/fish/habits.js';
import { reefArchGeo } from '../src/scenes/items/reef-arch-geo.js';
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
  it('同一根倒木放回玻璃缸时收在缸内', () => {
    const p = sanitizeItem({ type: 'fallenWood', x: -3, z: -2, s: 1 }, boundsFor('classic'));
    expect(Math.abs(p.z)).toBeLessThanOrEqual(0.75);
    expect(Math.abs(p.x)).toBeLessThanOrEqual(2.05);
  });
  it('倒木的根盘落点在左后岸外、枝梢落点在水里', () => {
    const wood = sanitizeDoc(structuredClone(findPreset('river'))).items.find(i => i.type === 'fallenWood');
    const [root, tip] = contactFeet(wood);
    expect(root.z).toBeLessThan(-1.2);
    expect(root.x).toBeLessThan(-1.5);
    expect(Math.abs(tip.z)).toBeLessThan(0.74);
  });
});

describe('游域', () => {
  it.each([[0, 0.92], [0.06, 0.93]])('大户外池塘：游域外扩 %f 后整圈 pondD 小于 %f', (margin, limit) => {
    const { x, z } = boundsFor('outdoor').swim, X = x + margin, Z = z + margin;
    for (let i = 0; i <= 400; i++) {
      const t = i / 200 - 1;
      for (const [px, pz] of [[t * X, Z], [t * X, -Z], [X, t * Z], [-X, t * Z]]) expect(pondD(px, pz), `${px},${pz}`).toBeLessThan(limit);
    }
  });
  it('珊瑚礁：两座拱洞的正前正后没有石头挡路', () => {
    const items = findPreset('reef').items, rocks = items.filter(i => i.type === 'liveRock' && !i.perch);
    for (const arch of items.filter(i => i.type === 'reefArch')) {
      const { gap } = reefArchGeo(arch.seed), c = Math.cos(arch.rot), s = Math.sin(arch.rot), hx = arch.x + gap.c.x * c * arch.s, hz = arch.z - gap.c.x * s * arch.s;
      for (const r of rocks) {
        const dx = r.x - hx, dz = r.z - hz, across = Math.abs(dx * c - dz * s);
        expect(across, r.id).toBeGreaterThan(0.2 * r.s + 0.12);   // 活石避障半径约 0.22×缩放；至少留出半条通道
      }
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
