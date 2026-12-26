import { describe, it, expect } from 'vitest';
import { createTurbidity } from '../src/systems/turbidity.js';

const run = (t, secs, dt = 1 / 60) => { for (let s = 0; s < secs; s += dt) t.update(dt); return t.value; };

describe('turbidity', () => {
  it('忽略无效冲击，连续冲击封顶后约 5 秒回落，最终归零', () => {
    const t = createTurbidity();
    t.kick(NaN); expect(t.value).toBe(0);
    t.kick(0.4); t.kick(0.3);
    expect(t.value).toBe(0.4);
    t.kick(5);
    expect(t.value).toBe(1);
    expect(run(t, 1)).toBeGreaterThan(0.4);
    expect(run(t, 4)).toBeLessThan(0.1);
    expect(run(t, 10)).toBe(0);
  });
});
