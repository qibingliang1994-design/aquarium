import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stubCanvasDocument } from './fixtures/shader-env.js';

/* ================================================================
 * 慢件池：退场的石头和木头留在内存里，切回同一个缸不再重算。
 * 只数次数、逐位比内容，不量毫秒。
 * ================================================================ */

const built = vi.hoisted(() => /** @type {string[]} */ ([]));
vi.mock('../src/scenes/catalog.js', async importOriginal => {
  const real = await importOriginal();
  return { ...real, buildItem: (type, seed) => { built.push(`${type}:${seed}`); return real.buildItem(type, seed); } };
});

/** @type {any} */ let mods;
beforeEach(async () => {
  stubCanvasDocument(vi);
  vi.stubGlobal('window', globalThis);
  for (const k of ['addEventListener', 'removeEventListener']) vi.stubGlobal(k, () => {});
  vi.stubGlobal('Image', class { addEventListener() {} });
  mods ??= {
    ...await import('../src/scenes/scene-runtime.js'), ...await import('../src/scenes/item-pool.js'),
    ...await import('../src/scenes/item-meta.js'), ...await import('../src/scenes/presets.js'),
    ...await import('../src/scene/ground.js'), ...await import('../src/scenes/items/plants.js'), ...await import('../src/scenes/items/moss-shell.js'),
    ...await import('../src/scenes/catalog.js'), THREE: await import('three'),
  };
  built.length = 0;
  mods.setGround((x, z) => 0.05 * Math.sin(x * 3) + 0.04 * Math.cos(z * 4));
});
afterEach(() => { mods.setGround(() => 0); mods.setMossShells(0); });

const presets = () => Array.isArray(mods.PRESETS) ? mods.PRESETS : Object.values(mods.PRESETS);
const slow = items => items.filter(i => mods.poolable(i.type)).map(i => `${i.type}:${i.seed}`);
const docOf = (id, items, tank = 'classic') => ({ id, name: id, theme: 'fresh', tank, fish: {}, items });

/** @param {boolean} sculpted 压沙窝后底床是否变了；没变且物件矩阵相同，批次就不重建 */
function start(sculpted = true) {
  const obstacles = [];
  const runtime = mods.createSceneRuntime({ tankGroup: new mods.THREE.Group(), glbMap: {}, schools: [], obstacles, air: {}, onTheme() {}, onTank() {}, onSchools() {},
    canSave: () => false, renderer: { extensions: { has: () => true } },
    tank: { setShell() {}, setSandColors() {}, setBackdrop() {}, sculpt: () => sculpted, flowing: false } });
  return { runtime, obstacles };
}
const fresh = (rt, doc) => rt.runtime.apply(doc, { fresh: true });

/** 画面和行为用得到的全部状态；几何逐位比 */
function stateOf({ runtime, obstacles }) {
  const out = [];
  runtime.itemsGroup.updateMatrixWorld(true);
  runtime.itemsGroup.traverse(o => {
    if (o === runtime.itemsGroup || o.isBatchedMesh) return;
    const g = o.geometry, arr = a => a && [a.itemSize, a.normalized, Buffer.from(a.array.buffer, a.array.byteOffset, a.array.byteLength).toString('base64')];
    out.push({ type: o.type, id: o.userData.itemId, visible: o.visible, m: o.matrixWorld.elements.slice(), auto: o.matrixAutoUpdate,
      cast: o.castShadow, recv: o.receiveShadow, cull: o.frustumCulled, order: o.renderOrder, mat: o.material?.uuid, count: o.count, data: Object.keys(o.userData),
      listeners: Object.values(g?._listeners ?? {}).flat().length, attrs: g && Object.entries(g.attributes).map(([k, a]) => [k, arr(a)]), index: arr(g?.index),
      box: g?.boundingBox?.clone(), sphere: g?.boundingSphere?.clone(), im: arr(o.instanceMatrix), ic: arr(o.instanceColor) });
  });
  return { out, obstacles: obstacles.map(o => [...o.c, o.r]), batches: runtime.batchStats(), passages: structuredClone(runtime.passages) };
}

describe('慢件池', () => {
  it('切走再切回：慢件一件都不重建', () => {
    const rt = start(), [garden, classic] = ['garden', 'classic'].map(id => ({ ...presets().find(p => p.id === id), fish: {} }));
    fresh(rt, garden);
    expect(slow(garden.items).length).toBeGreaterThan(3);
    fresh(rt, classic);
    built.length = 0;
    fresh(rt, garden);
    expect(built.filter(k => slow(garden.items).includes(k))).toEqual([]);
  }, 60000);

  it('池里取回的缸与从头建的缸逐位相同：每种慢件都换过位置、缩放、沙面、画质', () => {
    const types = mods.ITEM_TYPES.filter(mods.poolable);
    const items = types.map((type, i) => ({ id: `a${i}`, type, x: -1.4 + i * 0.17, z: (i % 3 - 1) * 0.3, rot: i * 0.4, s: 1, seed: 40 + i % 2 }));
    const moved = items.map(i => ({ ...i, id: `b${i.id}`, x: -i.x, z: -i.z, rot: i.rot + 1, s: 0.7 }));
    const rt = start(), ref = start();
    fresh(rt, docOf('b', moved, 'reef'));
    rt.runtime.applyShore(5);
    rt.runtime.setShoreVisible(false);
    rt.runtime.setBatching(false);
    fresh(rt, docOf('empty', []));
    rt.runtime.setBatching(true);
    rt.runtime.applyShore(0);
    built.length = 0;
    fresh(rt, docOf('a', items));
    expect(built).toEqual([]);
    fresh(ref, docOf('a', items));
    expect(built).toHaveLength(items.length);
    expect(stateOf(rt)).toEqual(stateOf(ref));
  }, 60000);

  it('慢件的几何只由种类和种子决定，与画质档无关', () => {
    const { THREE } = mods, hash = o => { const r = []; o.traverse(m => { if (m.geometry) for (const a of [...Object.values(m.geometry.attributes), m.geometry.index, m.instanceMatrix, m.instanceColor]) if (a) r.push(Buffer.from(a.array.buffer).toString('base64')); }); return r; };
    for (const type of mods.ITEM_TYPES.filter(mods.poolable)) {
      const a = mods.buildItem(type, 77), b0 = mods.plantDetail.tier;
      mods.plantDetail.tier = 3; mods.setMossShells(6);
      const b = mods.buildItem(type, 77);
      mods.plantDetail.tier = b0; mods.setMossShells(0);
      expect(hash(b.object), type).toEqual(hash(a.object));
      expect(a.object.userData.plant, type).toBeUndefined();
      expect(a.object).toBeInstanceOf(THREE.Object3D);
    }
  }, 60000);

  it('切到同一口缸的副本：原件继续藏在批次后面，不会画两遍', () => {
    const rt = start(false), rock = (id, x) => ({ id, type: 'rockLow', x, z: 0, rot: 0, s: 1, seed: 3 });
    fresh(rt, docOf('one', [rock('a', -0.6), rock('b', 0.6)]));
    fresh(rt, docOf('two', [rock('c', -0.6), rock('d', 0.6)]));
    expect(rt.runtime.batchStats()).toHaveLength(1);
    for (const id of ['c', 'd']) expect(rt.runtime.rootOf(id).children[0].visible).toBe(false);
  });

  it('同种同种子的两件各用各的网格；删除后撤销取回原件', () => {
    const rt = start(), rock = (id, x) => ({ id, type: 'rockLow', x, z: 0, rot: 0, s: 1, seed: 3 });
    const both = docOf('s', [rock('a', -0.6), rock('b', 0.6)]);
    fresh(rt, both);
    rt.runtime.setBatching(false);
    const mesh = rt.runtime.rootOf('b').children[0];
    rt.runtime.apply(docOf('s', [rock('a', -0.6)]));
    expect(mesh.parent).toBeNull();
    built.length = 0;
    rt.runtime.apply(both);
    expect(built).toEqual([]);
    expect(rt.runtime.rootOf('b').children[0]).toBe(mesh);
    expect(rt.runtime.rootOf('a').children[0]).not.toBe(mesh);
    expect(mesh.visible).toBe(true);
    // 换种子必须重建，不能拿错
    rt.runtime.apply(docOf('s', [rock('a', -0.6), { ...rock('b', 0.6), seed: 4 }]));
    expect(built).toEqual(['rockLow:4']);
  });

  it('退场时 GPU 资源照常释放，水草不入池', () => {
    const rt = start(), disposed = vi.fn();
    fresh(rt, docOf('s', [{ id: 'a', type: 'mossRock', x: 0, z: 0, rot: 0, s: 1, seed: 3 }, { id: 'p', type: 'fern', x: 1, z: 0, rot: 0, s: 1, seed: 3 }]));
    let n = 0;
    rt.runtime.itemsGroup.traverse(o => { if (o.geometry) { n++; o.geometry.addEventListener('dispose', disposed); } if (o.isInstancedMesh) { n++; o.addEventListener('dispose', disposed); } });
    fresh(rt, docOf('empty', []));
    expect(disposed.mock.calls.length).toBeGreaterThanOrEqual(n - 8);   // 壳层与核共用一份几何，监听只记一次
    expect(rt.runtime.poolStats().count).toBe(1);
  });

  it('有上限：先丢省不了多少时间的，再丢最早退场的；腾位置在取回之后', () => {
    const { THREE } = mods, pool = mods.createItemPool(1000);
    const part = floats => ({ object: new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(floats), 3))) });
    pool.put('taihu', 1, part(75)); pool.put('pine', 1, part(75)); pool.put('taihu', 2, part(75)); pool.put('taihu', 3, part(75));
    expect(pool.stats()).toEqual({ count: 4, bytes: 1200 });
    pool.trim();
    expect(pool.stats()).toEqual({ count: 3, bytes: 900 });
    expect(pool.take('pine', 1)).toBeNull();
    pool.put('taihu', 4, part(75)); pool.trim();
    expect(pool.take('taihu', 1)).toBeNull();
    expect(pool.take('taihu', 2)).not.toBeNull();
    expect(pool.take('taihu', 2)).toBeNull();
    pool.put('fern', 1, part(3));
    expect(pool.stats()).toEqual({ count: 2, bytes: 600 });
  });

  it('来回切很多缸，池不超过上限', () => {
    const rt = start();
    for (let k = 0; k < 8; k++) fresh(rt, docOf(`s${k}`, Array.from({ length: 20 }, (_, i) => ({ id: `${k}-${i}`, type: 'pebbles', x: 0, z: 0, rot: 0, s: 1, seed: k * 20 + i }))));
    const { bytes, count } = rt.runtime.poolStats();
    expect(bytes).toBeLessThanOrEqual(mods.POOL_BYTES);
    expect(count).toBeGreaterThan(20);
  }, 60000);
});
