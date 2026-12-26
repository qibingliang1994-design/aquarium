import { describe, it, expect } from 'vitest';
import { createFrameClock } from '../src/systems/frame-clock.js';

// 阶段 4：主循环的时间拆分从 main.js 抽出，行为与原内联实现逐项一致

describe('帧时钟（阶段 4）', () => {
  it('dt 钳到 0.05；暂停时 simDt 为 0 但 dt 照走', () => {
    const c = createFrameClock();
    expect(c.tick(0.016, false)).toMatchObject({ dt: 0.016, simDt: 0.016 });
    expect(c.tick(0.2, false)).toMatchObject({ dt: 0.05, simDt: 0.05 });
    expect(c.tick(0.016, true)).toMatchObject({ dt: 0.016, simDt: 0 });
  });

  it('大间隔（页面隐藏回来）不计入：清零帧数，间隔本身不进窗口', () => {
    const c = createFrameClock();
    for (let i = 0; i < 10; i++) c.tick(1 / 60, false);
    expect(c.tick(3, false).fps).toBeNull();
  });
});
