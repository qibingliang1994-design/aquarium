import { describe, it, expect } from 'vitest';
import { createCameraDrift, IDLE_S, FADE_S, BACK_S } from '../src/scene/camera-drift.js';

const DT = 1/60;
function advance(drift, secs, t0 = 0, hold = false){
  let t = t0, w = 0;
  for(let i = 0; i < Math.round(secs/DT); i++){ t += DT; w = drift.update(DT, t, hold); }
  return { t, w };
}
const mag = o => Math.hypot(o.px, o.py, o.pz, o.tx, o.ty);

describe('镜头呼吸', () => {
  it('锁定或关闭时不漂，恢复后输入在 BACK_S 内滑回并重新计时', () => {
    const d = createCameraDrift();
    const wait = IDLE_S + FADE_S + 1;
    const held = advance(d, wait, 0, true);
    expect(held.w).toBe(0);
    d.setEnabled(false);
    const off = advance(d, wait, held.t);
    expect(off.w).toBe(0);
    d.setEnabled(true);
    const a = advance(d, wait, off.t);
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
});
