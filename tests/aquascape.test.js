import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import { PRESETS, findPreset } from '../src/scenes/presets.js';
import { sanitizeDoc, sanitizeItem } from '../src/scenes/scene-doc.js';
import { boundsFor } from '../src/scenes/tank-bounds.js';
import { placeLimits } from '../src/scenes/item-meta.js';
import { contactFeet } from '../src/scenes/bed-contact.js';
import { pondD } from '../src/scene/pond-shape.js';
import { threadGap } from '../src/entities/fish/habits.js';
import { reefArchGeo } from '../src/scenes/items/reef-arch-geo.js';
import { SPECIES } from '../src/entities/fish/species.js';
import { stubCanvasDocument } from './fixtures/shader-env.js';

/* 造景优化（docs/aquascape-review-v2）的硬约束：预设身份、鱼量、落点不被清洗钳走、岸域与通道 */

const IDENTITY = {
  classic: ['fresh', 'classic', 64], reef: ['reef', 'reef', 21], pond: ['pond', 'zen', 14], planted: ['fresh', 'rimless', 32],
  lotus: ['pond', 'pond', 15], stream: ['stream', 'stream', 30], river: ['river', 'river', 25], garden: ['garden', 'ming', 13],
  iwagumi: ['nature', 'ada', 27], donha: ['azure', 'ada', 37], yururi: ['nature', 'ada', 32], ashy: ['nature', 'ada', 24], outdoor: ['pond', 'outdoor', 15],
};

describe('预设', () => {
  it('id / presetId / theme / tank / 鱼数不变', () => {
    expect(Object.fromEntries(PRESETS.map(p => [p.id, [p.theme, p.tank, Object.values(p.fish).reduce((a, n) => a + n, 0)]]))).toEqual(IDENTITY);
    for (const p of PRESETS) expect(p.presetId).toBe(p.id);
    expect(findPreset('classic').items.some(i => i.type === 'airstone')).toBe(true);
  });
  it('清洗不丢件、不挪位、不改缩放：写在预设里的就是最后摆出来的', () => {
    for (const p of PRESETS) {
      const doc = sanitizeDoc(structuredClone(p));
      expect(doc.items.length, p.id).toBe(p.items.length);
      doc.items.forEach((it, i) => {
        const raw = p.items[i], tag = `${raw.id} ${raw.type}`;
        expect(it.type, tag).toBe(raw.type);
        expect(it.s, tag).toBeCloseTo(raw.s, 6);
        expect(Math.hypot(it.x - raw.x, it.z - raw.z), tag).toBeLessThan(0.01);
      });
    }
  });
});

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

describe('新物件', () => {
  beforeEach(() => stubCanvasDocument(vi));
  for (const type of ['fallenWood', 'rockLow', 'crownWood', 'taihu']) it(`${type}：有限、同种子同形、有避障球`, async () => {
    const { buildItem } = await import('../src/scenes/catalog.js');
    for (const seed of [3, 6, 7, 12]) {
      const a = buildItem(type, seed), b = buildItem(type, seed), geos = o => { const g = []; o.traverse(m => { if (m.geometry && !m.isInstancedMesh) g.push(m.geometry); }); return g; };
      const ga = geos(a.object), gb = geos(b.object);
      expect(ga.length).toBeGreaterThan(0);
      ga.forEach((g, i) => { expect(Object.values(g.attributes).every(a => a.array.every(Number.isFinite))).toBe(true); expect(g.attributes.position.array).toEqual(gb[i].attributes.position.array); });
      const box = new THREE.Box3().setFromObject(a.object);
      expect(box.min.y).toBeLessThan(0);                       // 有一截埋进土里
      expect(a.obstacles.length).toBeGreaterThan(0);
    }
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
