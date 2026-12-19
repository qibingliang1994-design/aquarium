import { describe, it, expect } from 'vitest';
import { createCameraDrift, driftAt, IDLE_S, FADE_S, BACK_S } from '../src/scene/camera-drift.js';

const DT = 1/60;
function advance(drift, secs, t0 = 0, hold = false){
  let t = t0, w = 0;
  for(let i = 0; i < Math.round(secs/DT); i++){ t += DT; w = drift.update(DT, t, hold); }
  return { t, w };
}
const mag = o => Math.hypot(o.px, o.py, o.pz, o.tx, o.ty);

describe('镜头呼吸', () => {
  it('静置未满 IDLE_S 时完全不漂，满了之后在 FADE_S 内淡入到满幅', () => {
    const d = createCameraDrift();
    const a = advance(d, IDLE_S - 0.2);
    expect(a.w).toBe(0);
    expect(mag(d.off)).toBe(0);
    const b = advance(d, FADE_S/2, a.t);
    expect(b.w).toBeGreaterThan(0.2);
    expect(b.w).toBeLessThan(0.9);
    const c = advance(d, FADE_S, b.t);
    expect(c.w).toBe(1);
  });

  it('任何输入（poke）在 BACK_S 内滑回 0，中途不跳，并重新计时', () => {
    const d = createCameraDrift();
    const a = advance(d, IDLE_S + FADE_S + 1);
    expect(a.w).toBe(1);
    d.poke();
    let last = 1, t = a.t;
    for(let i = 0; i < Math.ceil(BACK_S/DT)+1; i++){
      const w = d.update(DT, t += DT, false);
      expect(w).toBeLessThanOrEqual(last);
      expect(last - w).toBeLessThan(0.1);
      last = w;
    }
    expect(last).toBe(0);
    expect(mag(d.off)).toBe(0);
    expect(advance(d, IDLE_S - 0.5 - BACK_S, t).w).toBe(0);
  });

  it('hold（运镜 / 造景 / 拍照）与关闭时都不漂', () => {
    const d = createCameraDrift();
    expect(advance(d, IDLE_S + FADE_S + 2, 0, true).w).toBe(0);
    d.setEnabled(false);
    expect(advance(d, IDLE_S + FADE_S + 2).w).toBe(0);
    d.setEnabled(true);
    expect(advance(d, IDLE_S + FADE_S + 2).w).toBe(1);
  });

  it('偏移幅度很小（距离的 1% 以内）且速度缓慢，不出现突跳', () => {
    const o = { px:0, py:0, pz:0, tx:0, ty:0 }, p = { ...o };
    let maxMag = 0, maxStep = 0;
    driftAt(0, p);
    for(let t = DT; t < 120; t += DT){
      driftAt(t, o);
      maxMag = Math.max(maxMag, Math.hypot(o.px, o.py, o.pz));
      maxStep = Math.max(maxStep, Math.hypot(o.px-p.px, o.py-p.py, o.pz-p.pz)/DT);
      Object.assign(p, o);
    }
    expect(maxMag).toBeGreaterThan(0.003);    // 看得出在动
    expect(maxMag).toBeLessThan(0.01);        // 6 m 远处不超过 6 cm
    expect(maxStep).toBeLessThan(0.006);      // 每秒不到距离的 0.6%
  });
});
