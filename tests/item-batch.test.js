import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { bucketOf, createItemBatch } from '../src/scenes/item-batch.js';

// 几何构造在 Node 下可用（无 WebGL 依赖）；bucketOf 是纯函数，只看网格自身属性
function mesh(geo, mat, props = {}) {
  const m = new THREE.Mesh(geo, mat);
  Object.assign(m, props);
  return m;
}
const stdMat = () => new THREE.MeshStandardMaterial({ vertexColors: true });

describe('bucketOf 造景物件分桶', () => {
  it('属性集不同 → 不同桶（three 批内要求属性一致）', () => {
    const mat = stdMat();
    const plain = new THREE.IcosahedronGeometry(1, 1);          // position/normal/uv
    const noUv = new THREE.IcosahedronGeometry(1, 1); noUv.deleteAttribute('uv');
    expect(bucketOf(mesh(plain, mat))).not.toBe(bucketOf(mesh(noUv, mat)));
    // 属性集合相同、itemSize 相同 → 同桶（名字排序后逐项比较）
    const noUv2 = new THREE.IcosahedronGeometry(1, 2); noUv2.deleteAttribute('uv');
    expect(bucketOf(mesh(noUv, mat))).toBe(bucketOf(mesh(noUv2, mat)));
  });

  it('透明材质 / 多材质槽 / morph / 不可见材质不参与', () => {
    const g = new THREE.IcosahedronGeometry(1, 1);
    expect(bucketOf(mesh(g, new THREE.MeshStandardMaterial({ transparent: true })))).toBeNull();
    const hidden = stdMat(); hidden.visible = false;
    expect(bucketOf(mesh(g, hidden))).toBeNull();
    const multi = mesh(g, [stdMat(), stdMat()]);
    expect(bucketOf(multi)).toBeNull();
    const morphed = new THREE.IcosahedronGeometry(1, 1);
    morphed.morphAttributes.position = [new THREE.Float32BufferAttribute([0, 0, 0], 3)];
    expect(bucketOf(mesh(morphed, stdMat()))).toBeNull();
  });
});

describe('createItemBatch 合批生命周期（Node 下 BatchedMesh 纯 JS，可无渲染器验证）', () => {
  const fakeRenderer = { extensions: { has: name => name === 'WEBGL_multi_draw' } };

  function rig() {
    const parent = new THREE.Group();
    const batch = createItemBatch({ renderer: fakeRenderer, parent });
    const mat = stdMat();
    // 两个物件根，各带 1 个同材质网格（圆石场景的缩影）+ 1 个孤立单件（不批）
    const makeItem = (x) => {
      const root = new THREE.Group();
      root.position.set(x, 0, 0);
      const m = mesh(new THREE.SphereGeometry(0.2, 10, 8), mat, { castShadow: true, receiveShadow: true });
      root.add(m);
      parent.add(root);
      root.updateMatrixWorld(true);
      return { root, m };
    };
    return { parent, batch, mat, a: makeItem(-1), b: makeItem(1) };
  }

  it('共用几何的实例只拷一次顶点和索引，各自保留变换', () => {
    const { parent, batch, a, b } = rig();
    b.m.geometry = a.m.geometry;
    batch.resync([a.root, b.root]);
    const bm = parent.children.find(c => c.name === 'item-batch');
    expect(bm.geometry.attributes.position.count).toBe(a.m.geometry.attributes.position.count);
    expect(bm.geometry.index.count).toBe(a.m.geometry.index.count);
    const matrix = new THREE.Matrix4();
    bm.getMatrixAt(1, matrix);
    expect(matrix.elements[12]).toBeCloseTo(1, 5);
  });

  it('批矩阵扣除父变换，位置不变时复用，移动后重建', () => {
    const { parent, batch, a, b } = rig();
    batch.resync([a.root, b.root]);
    const before = parent.children.find(c => c.name === 'item-batch');
    const got = new THREE.Matrix4();
    before.getMatrixAt(0, got);
    const local = parent.matrixWorld.clone().invert().multiply(a.m.matrixWorld);
    expect(got.equals(local)).toBe(true);
    expect(got.elements[12]).toBeCloseTo(-1, 5);
    batch.resync([a.root, b.root]);
    expect(parent.children.find(c => c.name === 'item-batch')).toBe(before);

    a.root.position.x = -2;
    a.root.updateMatrix();
    a.root.updateMatrixWorld(true);
    batch.resync([a.root, b.root]);
    const after = parent.children.find(c => c.name === 'item-batch');
    expect(after).not.toBe(before);            // 矩阵变了 → 重建
    after.getMatrixAt(0, got);
    expect(got.elements[12]).toBeCloseTo(-2, 5);   // 平移 x 分量进了批矩阵
  });

  it('setEnabled(false) 拆批并恢复原网格可见（编辑器进入路径）', () => {
    const { parent, batch, a, b } = rig();
    batch.resync([a.root, b.root]);
    batch.setEnabled(false);
    expect(batch.stats()).toHaveLength(0);
    expect(parent.children.filter(c => c.name === 'item-batch')).toHaveLength(0);
    expect(a.m.visible).toBe(true);
    expect(b.m.visible).toBe(true);
  });

  it('不支持 multi_draw 的环境整体跳过（无回归回退）', () => {
    const parent = new THREE.Group();
    const batch = createItemBatch({ renderer: { extensions: { has: () => false } }, parent });
    const mat = stdMat();
    const root = new THREE.Group(), m1 = mesh(new THREE.SphereGeometry(1, 8, 6), mat), m2 = mesh(new THREE.SphereGeometry(1, 8, 6), mat);
    root.add(m1, m2); parent.add(root); root.updateMatrixWorld(true);
    batch.resync([root]);
    expect(batch.stats()).toHaveLength(0);
    expect(m1.visible).toBe(true);
  });
});
