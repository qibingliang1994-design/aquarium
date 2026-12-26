import { describe, it, expect } from 'vitest';
import { clamp, lerp, sstep, wrapPI, vnoise } from '../src/utils.js';

describe('utils', () => {
  it('clamp 夹紧到区间', () => {
    expect(clamp(-1, 0, 1)).toBe(0);
    expect(clamp(2, 0, 1)).toBe(1);
    expect(clamp(0.4, 0, 1)).toBe(0.4);
  });

  it('lerp 线性插值', () => {
    expect(lerp(2, 4, 0)).toBe(2);
    expect(lerp(2, 4, 0.5)).toBe(3);
    expect(lerp(2, 4, 1)).toBe(4);
  });

  it('sstep 两端饱和、中点 0.5、单调', () => {
    expect(sstep(0, 1, -5)).toBe(0);
    expect(sstep(0, 1, 5)).toBe(1);
    expect(sstep(0, 1, 0.5)).toBeCloseTo(0.5);
    expect(sstep(0, 1, 0.3)).toBeLessThan(sstep(0, 1, 0.6));
  });

  it('wrapPI 把角度折回 (-π, π]', () => {
    for (const a of [0, 3 * Math.PI, -7.5, 100]) {
      const w = wrapPI(a);
      expect(w).toBeGreaterThan(-Math.PI - 1e-9);
      expect(w).toBeLessThanOrEqual(Math.PI + 1e-9);
      expect(Math.cos(w)).toBeCloseTo(Math.cos(a));
    }
  });

  it('vnoise 的取值落在 [0,1] 且随位置变化', () => {
    const samples = Array.from({ length: 200 }, (_, i) => vnoise(i * 0.37 - 20, i * 0.91 + 3));
    const lo = Math.min(...samples), hi = Math.max(...samples);
    expect(lo).toBeGreaterThanOrEqual(0);
    expect(hi).toBeLessThanOrEqual(1);
    expect(hi).toBeGreaterThan(lo);
  });
});
