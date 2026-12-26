import { describe, it, expect } from 'vitest';
import { aoRadiusPx } from '../src/scene/gtao.js';

describe('环境光遮蔽（GTAO）', () => {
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
});
