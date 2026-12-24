import { describe, it, expect, vi, beforeEach } from 'vitest';
import * as THREE from 'three';
import { stubCanvasDocument } from './fixtures/shader-env.js';
import { HD_PLANTS, TIERS } from '../src/scenes/items/plant-hd-geo.js';
import { ITEM_META } from '../src/scenes/item-meta.js';
import { PRESETS } from '../src/scenes/presets.js';
import { makeRng } from '../src/utils.js';

const build = (type, seed = 5201, tier = 0) => HD_PLANTS[type].unit(makeRng(seed), tier);
const tris = (type, tier) => build(type, 5201, tier).index.count / 3 * HD_PLANTS[type].n;

describe('程序化高模水草', () => {
  it.each(Object.keys(HD_PLANTS))('%s：数值有限、法线单位长、不越出占地、面数在预算内', type => {
    for (const [seed, tier] of [[5201, 0], [5332, 0], [5463, 0], [5201, 1], [5201, 2], [5201, 3]]) {
      const g = build(type, seed, tier), { position, normal, uv, color, aLeaf } = g.attributes;
      for (const a of [position, normal, uv, color, aLeaf]) {
        expect(a.count).toBe(position.count);
        expect(a.array.every(Number.isFinite)).toBe(true);
      }
      let off = 0;
      for (let i = 0; i < normal.count; i++) if (Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) > 1e-3) off++;
      expect(off).toBe(0);
      expect(g.index.array.reduce((a, b) => Math.max(a, b), 0)).toBeLessThan(position.count);
      g.computeBoundingBox();
      const { min, max } = g.boundingBox;
      expect(min.y).toBeGreaterThan(-0.12);                                   // 只有下垂的叶尖略低于根部
      expect(Math.max(-min.x, max.x, -min.z, max.z)).toBeLessThan(ITEM_META[type].radius * 2.6);
      expect(g.index.count / 3 * HD_PLANTS[type].n).toBeLessThan(160000);
    }
  });

  it('同一种子长成同一株，换种子不同', () => {
    const a = build('red', 7).attributes.position.array;
    expect(build('red', 7).attributes.position.array).toEqual(a);
    expect(build('red', 8).attributes.position.array).not.toEqual(a);
  });

  it.each(Object.keys(HD_PLANTS))('%s：面数逐档减少，轮廓不变', type => {
    const box = tier => { const g = build(type, 5201, tier); g.computeBoundingBox(); return g.boundingBox; };
    const full = box(0), size = full.getSize(new THREE.Vector3()).length();
    for (let t = 1; t < TIERS; t++) {
      expect(tris(type, t)).toBeLessThan(tris(type, t - 1));
      const b = box(t);
      expect(b.min.distanceTo(full.min) / size, `${t}`).toBeLessThan(0.05);
      expect(b.max.distanceTo(full.max) / size, `${t}`).toBeLessThan(0.05);
    }
  });

  it('最省档：每个预设水景的水草总面数都不高于换高模之前', () => {
    // 换高模之前每丛的三角形数（千）
    const before = { kelp: 7.1, seagrass: 10.4, hairgrass: 8.4, crown: 4.4, bush: 6, fern: 7.4, red: 7.6, stemGreen: 23.8, star: 8.3, rotala: 16.4, pearl: 19.6, carpet: 6.7 };
    const now = Object.fromEntries(Object.keys(HD_PLANTS).map(t => [t, tris(t, TIERS - 1) / 1000]));
    for (const p of PRESETS) {
      const plants = p.items.filter(i => before[i.type]), sum = of => plants.reduce((a, i) => a + of[i.type], 0);
      if (plants.length) expect(sum(now), p.id).toBeLessThan(sum(before));
    }
  });
});

describe('接入', () => {
  beforeEach(() => { stubCanvasDocument(vi); });

  it('着色注入点都命中，叶脉、粗糙度、法线、气泡、透光一个不少', async () => {
    const { bladeHdMat, bladeHdDepth } = await import('../src/scenes/items/plant-hd-mat.js');
    const compile = (mat, lib) => { const sh = { uniforms: {}, vertexShader: lib.vertexShader, fragmentShader: lib.fragmentShader }; mat.onBeforeCompile(sh, {}); return sh; };
    const s = compile(bladeHdMat(), THREE.ShaderLib.physical);
    for (const mark of ['lfThin = mix(', 'clamp( lfRough', 'normal-grad', 'uPearl > 0.0', '* ( lfThin )']) expect(s.fragmentShader, mark).toContain(mark);
    for (const sh of [s, compile(bladeHdDepth(), THREE.ShaderLib.depth)]) {
      expect(sh.vertexShader).toContain('uTimeH*1.31');
      expect(sh.vertexShader).toContain('uFlowS * step');
    }
  });

  it('换档只换几何：实例和相位不动，模板共享，释放一丛不影响别的丛', async () => {
    const { buildPlant, fitPlant, plantDetail } = await import('../src/scenes/items/plants.js');
    const a = buildPlant('fern', makeRng(3)).object, b = buildPlant('fern', makeRng(3)).object;
    const position = a.geometry.attributes.position, phase = a.geometry.attributes.aPhase, matrices = a.instanceMatrix.array.slice();
    expect(b.geometry.attributes.position).toBe(position);
    expect(b.geometry.attributes.aPhase).not.toBe(phase);
    // 渲染器释放几何时会删掉它名下的全部缓冲：轮到它时，共享的顶点数据必须已经摘掉
    let left = null;
    const old = a.geometry;
    old.addEventListener('dispose', () => { left = [old.index, ...Object.keys(old.attributes)]; });
    plantDetail.tier = 3;
    try {
      fitPlant(a);
      expect(left).toEqual([null, 'aPhase']);
      expect(a.geometry.index.count).toBeLessThan(b.geometry.index.count / 4);
      expect(a.geometry.attributes.aPhase).toBe(phase);
      expect(a.instanceMatrix.array).toEqual(matrices);
      expect(b.geometry.attributes.position).toBe(position);
      expect(b.geometry.index).not.toBeNull();
      const same = a.geometry; fitPlant(a); expect(a.geometry).toBe(same);
      plantDetail.pin = 0; fitPlant(a);                                       // 测试缸钉住某一档，优先于画质档
      expect(a.geometry.attributes.position).toBe(position);
    } finally { plantDetail.tier = 0; plantDetail.pin = null; }
  });

  it('测试缸只在内存里：不写存档，场景满了也能打开', async () => {
    const mem = new Map();
    vi.stubGlobal('localStorage', { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) });
    vi.stubGlobal('location', { search: '?lab=plants' });
    const { createSceneStore, MAX_SCENES } = await import('../src/scenes/scene-store.js');
    const first = createSceneStore();
    while (first.canAdd()) first.create('占位', 'fresh');
    const before = JSON.stringify([...mem]);
    const { browseOnly } = await import('../src/systems/write-lock.js');
    const { openLab, LAB_ID, labDoc } = await import('../src/lab/plant-lab.js');
    browseOnly();
    const store = createSceneStore();
    openLab(store);
    expect(store.activeId).toBe(LAB_ID);
    expect(store.list().length).toBeLessThanOrEqual(MAX_SCENES);
    expect(store.active().items).toHaveLength(labDoc().items.length);
    expect(JSON.stringify([...mem])).toBe(before);
  });
});
