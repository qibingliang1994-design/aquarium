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
    THREE: await import('three'),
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
    // 低档建好后退场，恢复画质后复用。对照缸走正常画质下的全新构建。
    const tier = mods.plantDetail.tier;
    try {
      mods.plantDetail.tier = 3;
      mods.setMossShells(6);
      fresh(rt, docOf('b', moved, 'reef'));
    } finally {
      mods.plantDetail.tier = tier;
      mods.setMossShells(0);
    }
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
    for (const { id, type } of items) expect(ref.runtime.rootOf(id).children[0].userData.plant, type).toBeUndefined();
    expect(stateOf(rt)).toEqual(stateOf(ref));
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
    const rt = start(), live = new Set();
    const track = resource => {
      if (live.has(resource)) return;  // 壳层和核共享几何
      live.add(resource);
      resource.addEventListener('dispose', () => live.delete(resource));
    };
    fresh(rt, docOf('s', [{ id: 'a', type: 'mossRock', x: 0, z: 0, rot: 0, s: 1, seed: 3 }, { id: 'p', type: 'fern', x: 1, z: 0, rot: 0, s: 1, seed: 3 }]));
    rt.runtime.itemsGroup.traverse(o => {
      if (o.geometry) track(o.geometry);
      if (o.isInstancedMesh) track(o);
    });
    expect(live.size).toBeGreaterThan(0);
    fresh(rt, docOf('empty', []));
    expect(live.size).toBe(0);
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
    const tanks = 5, perTank = 20;
    for (let k = 0; k < tanks; k++) fresh(rt, docOf(`s${k}`, Array.from({ length: perTank }, (_, i) => ({ id: `${k}-${i}`, type: 'pebbles', x: 0, z: 0, rot: 0, s: 1, seed: k * perTank + i }))));
    fresh(rt, docOf('empty', []));
    const { bytes, count } = rt.runtime.poolStats();
    expect(count).toBeLessThan(tanks * perTank);  // 确实放满过，发生了淘汰
    expect(bytes).toBeLessThanOrEqual(mods.POOL_BYTES);
    expect(count).toBeGreaterThan(20);
  }, 60000);
});
