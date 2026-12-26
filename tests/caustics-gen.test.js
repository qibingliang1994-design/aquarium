import { describe, it, expect } from 'vitest';
import { wavePhases, waveGrad, FINE, BROAD } from '../src/scene/caustics-gen.js';

const TAU = Math.PI * 2;

describe('焦散生成：波组', () => {
  it('波数在 tile 上取整：波面严格周期，焦散图无缝平铺', () => {
    for(const L of [FINE, BROAD]){
      expect(L.waves.length).toBeGreaterThan(3);
      for(const w of L.waves){
        const m = w.kx * L.tile / TAU, n = w.kz * L.tile / TAU;
        expect(Math.abs(m - Math.round(m))).toBeLessThan(1e-9);
        expect(Math.abs(n - Math.round(n))).toBeLessThan(1e-9);
      }
      const ph = wavePhases(L.waves, 12.3, 0.4, new Float32Array(L.waves.length));
      const [a, b] = waveGrad(L.waves, ph, 0.31, 0.77);
      const [c, d] = waveGrad(L.waves, ph, 0.31 + L.tile, 0.77 - 2 * L.tile);
      expect(c).toBeCloseTo(a, 6);
      expect(d).toBeCloseTo(b, 6);
    }
  });
});

describe('焦散生成：相位', () => {

  it('长时间运行后相位仍在一周内，水流沿 +x 平移波形', () => {
    const ph0 = wavePhases(FINE.waves, 1e6, 0, new Float32Array(FINE.waves.length));
    const ph1 = wavePhases(FINE.waves, 1e6, 0.25, new Float32Array(FINE.waves.length));
    for (const p of ph1) {
      expect(p).toBeGreaterThanOrEqual(0);
      expect(p).toBeLessThan(TAU + 1e-6);
    }
    const [a, b] = waveGrad(FINE.waves, ph0, 0.4, 0.6);
    const [c, d] = waveGrad(FINE.waves, ph1, 0.4 + 0.25, 0.6);
    expect(c).toBeCloseTo(a, 4);
    expect(d).toBeCloseTo(b, 4);
  });
});
