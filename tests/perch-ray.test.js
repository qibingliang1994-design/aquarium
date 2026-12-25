import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import * as THREE from 'three';
import { firstSolidHit, gridOf } from '../src/scenes/perch-ray.js';
import { makeRng } from '../src/utils.js';
import { PRESETS } from '../src/scenes/presets.js';
import { stubCanvasDocument } from './fixtures/shader-env.js';

/* 附着求交的网格索引：结果必须与 three 逐个三角形求交逐位相同，只许少算 */

/** 原实现（改用索引之前的 perchOn 里那一句），作对照 */
const reference = (rc, roots) => rc.intersectObjects(roots, true)
  .find(h => h.face && !h.object.userData.mossShell && !h.object.isInstancedMesh) ?? null;
const flat = h => h && [h.distance, ...h.point.toArray(), ...h.face.normal.toArray()];
/** 逐位比较（Object.is 区分 -0，NaN 也不会蒙混） */
function same(rc, roots, tag) {
  const a = reference(rc, roots), b = firstSolidHit(rc, roots);
  expect(flat(b), tag).toStrictEqual(flat(a));
  if (a) expect(b.object, tag).toBe(a.object);
  return !!a;
}
const down = (x, z) => new THREE.Raycaster(new THREE.Vector3(x, 3, z), new THREE.Vector3(0, -1, 0));
/** fn 期间测了多少个三角形（不用 vi.spyOn：它会存下每次调用，旧实现有五百多万次） */
const tested = fn => {
  const P = THREE.Ray.prototype, orig = P.intersectTriangle;
  let n = 0;
  P.intersectTriangle = function (...a) { n++; return orig.apply(this, a); };
  try { fn(); } finally { P.intersectTriangle = orig; }
  return n;
};
const wrap = (mesh, set) => { const g = new THREE.Group(); g.add(mesh); set?.(g); g.updateMatrixWorld(true); return g; };
const mesh = (geo, side = THREE.FrontSide) => new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ side }));

describe('随机几何与射线', () => {
  const rng = makeRng(7), R = (a, b) => a + (b - a) * rng();
  /** 三角形汤：大小悬殊，混入竖直薄片、零面积和重复顶点 */
  function soup(count, indexed) {
    const p = [];
    for (let i = 0; i < count; i++) {
      const c = [R(-1, 1), R(-0.6, 0.6), R(-1, 1)], k = 10 ** R(-3, -0.2);
      const v = [0, 1, 2].map(() => c.map(x => x + R(-k, k)));
      if (i % 11 === 1) v[2] = v[1];                                   // 两点重合
      if (i % 11 === 2) v[2] = v[0].map((x, a) => (x + v[1][a]) / 2);  // 三点共线
      if (i % 11 === 3) { v[1][0] = v[0][0]; v[1][2] = v[0][2]; }      // 有一条竖直边
      if (i % 11 === 4) for (const q of v) q[0] = c[0];                // 整片竖直
      p.push(...v.flat());
    }
    const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    if (indexed) g.setIndex([...Array(count * 3).keys()].reverse());
    return g;
  }

  it('正面 / 背面 / 双面，平移旋转缩放、大角度倾斜、非等比缩放和镜像', () => {
    let hits = 0;
    const poses = [
      () => {},
      g => { g.position.set(0.3, 0.1, -0.2); g.rotation.y = 1.1; g.scale.setScalar(1.55); },
      g => { g.rotation.set(0, 2.3, 0.17); g.scale.setScalar(0.45); },
      g => { g.rotation.set(0.9, -0.7, 1.3); },
      g => { g.rotation.z = Math.PI / 2; },
      g => { g.rotation.x = 1e-7; },
      g => { g.rotation.set(0.2, 0.4, 0); g.scale.set(1.4, 0.3, -0.8); },
    ];
    for (const side of [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide]) for (const [k, pose] of poses.entries()) {
      const roots = [wrap(mesh(soup(1500, true), side), pose), wrap(mesh(soup(200, false), side), pose)];
      for (let i = 0; i < 150; i++) hits += same(down(R(-1.8, 1.8), R(-1.8, 1.8)), roots, `side${side} 姿态${k} 射线${i}`);
    }
    expect(hits).toBeGreaterThan(500);
  });

  it('边界：射线正压在顶点、边、格线和包围盒边缘上；打不中返回 null', () => {
    const plane = new THREE.PlaneGeometry(2, 2, 8, 8).rotateX(-Math.PI / 2), box = new THREE.BoxGeometry(2, 1, 2, 4, 4, 4);
    for (const geo of [plane, box, plane.toNonIndexed()]) for (const yaw of [0, Math.PI / 2, 0.3]) {
      geo.computeBoundingBox();
      const roots = [wrap(mesh(geo, THREE.DoubleSide), g => { g.rotation.y = yaw; })];
      const at = [-1.0000001, -1, -0.99999994, -0.75, -0.625, -0.5, 0, 0.125, 0.25, 1, 1.0000001];
      for (const x of at) for (const z of at) same(down(x, z), roots, `${geo.type} yaw${yaw} ${x},${z}`);
      expect(firstSolidHit(down(5, 5), roots)).toBeNull();
    }
    expect(firstSolidHit(down(0, 0), [])).toBeNull();
    expect(firstSolidHit(down(0, 0), [wrap(mesh(plane), g => { g.position.y = 9; })])).toBeNull();   // 在射线起点上方
  });

  it('含 NaN 顶点的三角形跳过（three 会报出全 NaN 的命中，把物件摆没）', () => {
    const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).toNonIndexed(), p = [...geo.attributes.position.array];
    const bad = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([0, NaN, 0, 1, 1, 0, 0, 1, 1, NaN, 1, 0, 1, 1, 0, 0, 1, 1, ...p], 3));
    bad.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 4);
    expect(flat(firstSolidHit(down(0.1, 0.2), [wrap(mesh(bad))]))).toStrictEqual(flat(reference(down(0.1, 0.2), [wrap(mesh(geo))])));
  });

  it('同高的面取先出现的物件；drawRange 之外、苔藓壳、实例化网格不算；多材质交回 three', () => {
    const top = () => new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const a = wrap(mesh(top())), b = wrap(mesh(top()));
    expect(firstSolidHit(down(0.1, 0.2), [b, a]).object).toBe(b.children[0]);
    const twice = top(); twice.setIndex([...twice.index.array, ...twice.index.array]);
    same(down(0, 0), [wrap(mesh(twice))], '重复三角形');
    const cut = top(); cut.setDrawRange(3, 3);
    for (const x of [-0.3, 0.3]) for (const z of [-0.3, 0.3]) same(down(x, z), [wrap(mesh(cut))], 'drawRange');
    const shell = mesh(top()); shell.userData.mossShell = true; shell.position.y = 1;
    const inst = new THREE.InstancedMesh(top(), new THREE.MeshBasicMaterial(), 1); inst.setMatrixAt(0, new THREE.Matrix4().makeTranslation(0, 1, 0));
    const root = wrap(mesh(top())); root.add(shell, inst); root.updateMatrixWorld(true);
    expect(firstSolidHit(down(0.1, 0.1), [root]).point.y).toBe(0);
    same(down(0.1, 0.1), [root], '过滤');
    const multi = new THREE.Mesh(new THREE.BoxGeometry(), Array.from({ length: 6 }, () => new THREE.MeshBasicMaterial()));
    expect(same(down(0.1, 0.1), [wrap(multi)], '多材质')).toBe(true);
  });
});

describe('索引的寿命', () => {
  it('同一份几何只建一次；移动、旋转宿主不重建', () => {
    const geo = new THREE.SphereGeometry(1, 32, 16), root = wrap(mesh(geo)), g = gridOf(geo);
    root.rotation.y = 1; root.position.x = 0.2; root.updateMatrixWorld(true);
    same(down(0.1, 0.1), [root], '移动后');
    expect(gridOf(geo)).toBe(g);
  });
  it('顶点改了（version）、属性或索引换了、drawRange 变了都重建', () => {
    const geo = new THREE.PlaneGeometry(2, 2, 6, 6).rotateX(-Math.PI / 2), root = wrap(mesh(geo));
    let g = gridOf(geo);
    const changed = () => { const n = gridOf(geo); expect(n).not.toBe(g); g = n; geo.computeBoundingSphere(); geo.computeBoundingBox(); expect(same(down(0.4, 0.3), [root], '改后')).toBe(true); };
    geo.translate(0.3, 0.5, 0); changed();
    geo.setAttribute('position', geo.attributes.position.clone().applyMatrix4(new THREE.Matrix4().makeScale(2, 1, 2))); changed();
    geo.setIndex([...geo.index.array].slice(0, 180)); changed();
    geo.setDrawRange(0, 150); expect(gridOf(geo)).not.toBe(g);
  });
  it('几何 dispose 时索引和监听器一起去掉，再用会现建', () => {
    const geo = new THREE.BoxGeometry(), before = gridOf(geo);
    gridOf(geo);
    expect(geo._listeners.dispose).toHaveLength(1);
    geo.dispose();
    expect(geo._listeners.dispose).toHaveLength(0);
    expect(gridOf(geo)).not.toBe(before);
    expect(geo._listeners.dispose).toHaveLength(1);
  });
});

describe('真实珊瑚礁', () => {
  /** @type {any} */ let runtime;
  const reef = PRESETS.find(p => p.id === 'reef'), perched = reef.items.filter(i => i.perch);
  const saved = {};
  beforeAll(async () => {
    vi.stubGlobal('document', undefined);
    stubCanvasDocument(vi);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 });
    vi.stubGlobal('addEventListener', () => {}); vi.stubGlobal('removeEventListener', () => {});
    const { createSceneRuntime } = await import('../src/scenes/scene-runtime.js');
    const tank = { sculpt: () => false, setShell() {}, setSandColors() {}, setBackdrop() {} };
    runtime = createSceneRuntime({ tankGroup: new THREE.Group(), tank, glbMap: {}, schools: [], obstacles: [], air: {},
      renderer: { extensions: { has: () => false } }, onTheme() {}, onTank() {}, onSchools() {}, onItems() {}, canSave: () => false });
    runtime.apply({ ...reef, fish: {} }, { fresh: true });
    saved.doc = structuredClone(runtime.doc);
  });
  beforeEach(() => runtime.apply(saved.doc));
  afterAll(() => vi.unstubAllGlobals());
  const HOSTS = ['liveRock', 'reefArch'];
  const hostsOf = it => { const all = runtime.doc.items, at = all.findIndex(e => e.id === it.id);
    return all.filter((e, i) => i !== at && HOSTS.includes(e.type) && (!e.perch || i < at)).map(e => runtime.rootOf(e.id)); };

  it('全部附着物的每条射线与原实现逐位相同，宿主转动缩放后也一样', () => {
    const check = tag => { let n = 0;
      for (const it of runtime.doc.items.filter(i => i.perch)) {
        const hosts = hostsOf(it), r = 0.035 * it.s;
        for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]]) n += same(down(it.x + dx, it.z + dz), hosts, `${tag} ${it.id}`);
      }
      return n; };
    expect(check('预设')).toBeGreaterThan(perched.length * 4);
    const doc = structuredClone(saved.doc);
    doc.items.forEach((it, i) => { if (HOSTS.includes(it.type)) { it.rot += 0.37 * (i + 1); it.s *= i % 2 ? 1.13 : 0.86; } });
    runtime.apply(doc);
    expect(check('转动缩放')).toBeGreaterThan(perched.length * 3);
  });

  it('转一件再提交：求交的三角形从五百多万降到几万以内', () => {
    const doc = structuredClone(saved.doc);
    doc.items.find(i => i.type === 'liveRock' && !i.perch).rot += 0.26;
    expect(perched).toHaveLength(35);
    expect(tested(() => runtime.apply(doc))).toBeLessThan(60000);
  });
});
