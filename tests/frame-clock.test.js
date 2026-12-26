import { describe, it, expect } from 'vitest';
import { createFrameClock } from '../src/systems/frame-clock.js';

// 阶段 4：主循环的时间拆分从 main.js 抽出，行为与原内联实现逐项一致

describe('帧时钟（阶段 4）', () => {
  it('钳制步长，暂停时只停模拟，隐藏回来不报异常帧率', () => {
    const c = createFrameClock();
    expect(c.tick(0.016, false)).toMatchObject({ dt: 0.016, simDt: 0.016 });
    expect(c.tick(0.2, false)).toMatchObject({ dt: 0.05, simDt: 0.05 });
    expect(c.tick(0.016, true)).toMatchObject({ dt: 0.016, simDt: 0 });
    expect(c.tick(3, false).fps).toBeNull();
  });
});
