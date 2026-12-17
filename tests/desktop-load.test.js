// 桌面版加载提速用到的两个等价改写：必须与原来的算法逐位相同
import { describe, expect, it } from 'vitest';
import { IcosahedronGeometry, Matrix4, Mesh, MeshBasicMaterial, Raycaster, TorusKnotGeometry, Vector3 } from 'three';
import { topAt } from '../desktop/src/build/column.js';
import { vnoise } from '../desktop/src/shells/backdrop.js';
import { makeRng, vnoise as plain } from '../src/utils.js';

describe('桌面版加载提速', () => {
  it('记住格点的噪声与主应用的 vnoise 逐位相同', () => {
    const rng = makeRng(3);
    for(let i=0;i<20000;i++){ const x = (rng()-0.5)*900, y = (rng()-0.5)*900; expect(vnoise(x, y)).toBe(plain(x, y)); }
  });
  it('落点检测与整件射线检测结果相同，挪动物件后也是', () => {
    const rng = makeRng(5), mat = new MeshBasicMaterial(), torus = new TorusKnotGeometry(0.3, 0.1, 120, 16), ball = new IcosahedronGeometry(0.4, 4).toNonIndexed();
    const meshes = [torus, torus, ball].map((g, k)=>{ const m = new Mesh(g, mat); m.matrixWorld.makeRotationY(k).setPosition(k*0.4-0.4, 0.3+k*0.2, 0); return m; });
    const ray = new Raycaster(), whole = (x, z) => { ray.set(new Vector3(x,3,z), new Vector3(0,-1,0)); return ray.intersectObjects(meshes, false)[0]?.point.y ?? null; };
    const same = () => { let hit = 0; for(let i=0;i<400;i++){ const x = (rng()-0.5)*2.4, z = (rng()-0.5)*1.4, a = whole(x, z); expect(topAt(meshes, x, z)).toBe(a); if(a!==null) hit++; } return hit; };
    expect(same()).toBeGreaterThan(50);
    meshes[0].matrixWorld.multiply(new Matrix4().makeRotationX(0.7)).setPosition(0.5, 0.9, 0.1);
    expect(same()).toBeGreaterThan(50);
  });
});
