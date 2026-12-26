import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { mergeStaticMeshes } from '../src/scene/static-merge.js';

const box = (mat, x, y = 0, z = 0, cast = true) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  m.position.set(x, y, z); m.castShadow = cast; return m;
};
const meshesOf = (g) => { const a = []; g.traverse(o => { if (o.isMesh) a.push(o); }); return a; };

describe('静态网格合批', () => {
  it('混合索引的子节点按世界矩阵烘平，投影标记不同的不合并', () => {
    const g = new THREE.Group(), mat = new THREE.MeshStandardMaterial(), sub = new THREE.Group();
    sub.position.set(0, 10, 0); g.add(sub);
    const b = box(mat, 2);
    b.geometry = b.geometry.toNonIndexed();
    sub.add(box(mat, 1), b);
    g.add(box(mat, 5, 0, 0, false));
    expect(mergeStaticMeshes(g)).toBe(2);
    const ms = meshesOf(g);
    expect(ms.length).toBe(2);
    const merged = ms.find(m => m.castShadow);
    merged.geometry.computeBoundingBox();
    expect(merged.geometry.boundingBox.min.y).toBeCloseTo(9.5);   // 父节点的 y=10 被烘进去
  });
});
