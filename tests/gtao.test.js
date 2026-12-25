import { describe, it, expect } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { aoRadiusPx, AO_TIERS } from '../src/scene/gtao.js';

describe('环境光遮蔽（GTAO）', () => {
  it('遮蔽和景深用到的逆投影简式覆盖近远裁剪面和偏轴相机', () => {
    const camera = new PerspectiveCamera(43, 16 / 9, 0.05, 60);
    for (const shift of [0, 5]) {
      camera.filmOffset = shift;
      camera.updateProjectionMatrix();
      const m = camera.projectionMatrixInverse.elements;
      for (const z of [-1, -0.2, 0.74, 1]) {
        const ref = new Vector3(0.32, -0.7, z).applyMatrix4(camera.projectionMatrixInverse);
        const w = m[11] * z + m[15];
        expect(w).toBeCloseTo(-1 / ref.z, 10);
        const pos = new Vector3(m[0] * 0.32 + m[12], m[5] * -0.7 + m[13], m[14]).divideScalar(w);
        expect(pos.distanceTo(ref)).toBeLessThan(1e-9);
      }
    }
  });

  it('世界半径换算成像素：越远越小，近景封顶', () => {
    const base = { radius: 0.28, proj11: 2.414, height: 400, maxPx: 48 };
    const near = aoRadiusPx({ ...base, viewZ: 0.5 });
    const mid = aoRadiusPx({ ...base, viewZ: 3 });
    const far = aoRadiusPx({ ...base, viewZ: 12 });
    expect(near).toBe(48);
    expect(mid).toBeGreaterThan(far);
    expect(mid).toBeCloseTo(0.28 * 2.414 * 0.5 * 400 / 3, 6);
    expect(aoRadiusPx({ ...base, viewZ: 0 })).toBe(48);   // 0 深度不除零
  });

  it('画质档表：切片/步数随档不增，覆盖到 AA 开着的最后一档（4）', () => {
    expect(AO_TIERS.length).toBe(5);
    for(let i = 1; i < AO_TIERS.length; i++){
      expect(AO_TIERS[i][0]).toBeLessThanOrEqual(AO_TIERS[i - 1][0]);
      expect(AO_TIERS[i][1]).toBeLessThanOrEqual(AO_TIERS[i - 1][1]);
    }
    for(const [s, n] of AO_TIERS){ expect(s).toBeGreaterThanOrEqual(2); expect(n).toBeGreaterThanOrEqual(3); }
  });
});
