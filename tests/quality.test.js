import { describe, it, expect } from 'vitest';
import { createQuality, LEVELS, budgetRatio } from '../src/systems/quality.js';

// 以 0.55s 为一步模拟采样时钟
const STEP = 0.55;
function run(monitor, fps, secs, startT = GRACE) {
  let t = startT;
  const n = Math.round(secs / STEP);
  for (let i = 0; i < n; i++) { monitor.sample(fps, t); t += STEP; }
  return t;
}
const GRACE = 4;

function make() {
  /** @type {any[]} */
  const applied = [];
  const monitor = createQuality({ baseRatio: 2, onLevel: q => applied.push({ ...q }) });
  return { monitor, applied };
}

describe('createQuality', () => {
  it('普通屏降档不应反而增加渲染像素', () => {
    /** @type {number[]} */
    const ratios=[];
    const monitor=createQuality({ baseRatio:1, onLevel:q=>ratios.push(q.ratio) });
    for(let i=1;i<LEVELS.length;i++) monitor.force(i);
    expect(ratios).toEqual([1.5,1,1,1,1,1,0.9]);   // 最高档超采样，其余不超过原生
  });

  it('开场 4 秒内不采样：低帧率不触发降级', () => {
    const { monitor } = make();
    run(monitor, 10, 4, 0);
    expect(monitor.level).toBe(0);
  });

  it('持续低帧率逐级降级（每 3 秒一级）', () => {
    const { monitor, applied } = make();
    let t = run(monitor, 20, 3.3);            // 3.3s @20fps → 降 1 级
    expect(monitor.level).toBe(1);
    t = run(monitor, 20, 3.3, t);             // 再 3.3s → 再降
    expect(monitor.level).toBe(2);
    run(monitor, 20, 40, t);                  // 长时间低帧率 → 降到最低
    expect(monitor.level).toBe(LEVELS.length - 1);
    expect(applied.at(-1)).toMatchObject({ level: 6, glass: 'low', bloom: false, ratio: 0.9, pixels: 0.85e6, shadowHz: 8 });
  });

  it('帧率回升后逐级恢复（冷却期过后逐级回升，不越级）', () => {
    const { monitor } = make();
    let t = run(monitor, 20, 40);             // 先压到最低（L5 进入 45 秒冷却）
    expect(monitor.level).toBe(LEVELS.length - 1);
    t = run(monitor, 60, 9, t);               // 冷却期内：按住不升
    expect(monitor.level).toBe(6);
    t = run(monitor, 60, 9, t + 46);          // 越过冷却期 → 升 1 级
    expect(monitor.level).toBe(5);
    run(monitor, 60, 90, t);                  // 持续高帧率 → 回到 0（其余档位的冷却早已过期）
    expect(monitor.level).toBe(0);
  });

  it('远低于门槛时一次降两级，十秒内从最高档落到低档', () => {
    const { monitor } = make();
    run(monitor, 9, 10);
    expect(monitor.level).toBeGreaterThanOrEqual(5);
  });

  it('同一档反复带不动：冷却逐次翻倍', () => {
    const { monitor } = make();
    monitor.force(2);
    let t = run(monitor, 30, 3.3);            // L2 → L3，冷却 45 秒
    t = run(monitor, 60, 10, t + 46);         // 回到 L2
    expect(monitor.level).toBe(2);
    t = run(monitor, 30, 3.3, t);             // 再次失败 → 冷却 90 秒
    t = run(monitor, 60, 10, t + 46);
    expect(monitor.level).toBe(3);            // 45 秒后仍按住
    run(monitor, 60, 10, t + 46);
    expect(monitor.level).toBe(2);
  });

  it('底部探索：下半区档位稳定 ≥50 FPS 达 30 秒 → 向上试一级', () => {
    const { monitor } = make();
    monitor.force(6);
    run(monitor, 52, 29);                     // 29 秒：还差一点
    expect(monitor.level).toBe(6);
    run(monitor, 52, 6);                      // 攒满 30 秒 → 升到 L5
    expect(monitor.level).toBe(5);
  });

  it('底部探索不适用于上半区（高清/均衡的保持带就是保持）', () => {
    const { monitor } = make();
    monitor.force(2);
    run(monitor, 52, 45);
    expect(monitor.level).toBe(2);
  });

  it('瞬时掉帧（不足 3 秒）不降级', () => {
    const { monitor } = make();
    run(monitor, 10, 2.2);                    // 只有 2.2 秒低帧率
    run(monitor, 60, 1);                      // 随后恢复
    run(monitor, 10, 2.2);                    // 再次短暂掉帧（streak 已被打断）
    expect(monitor.level).toBe(0);
  });

  it('reapply 重发当前级别（resize 后重算像素比用）', () => {
    const { monitor, applied } = make();
    monitor.force(2);
    monitor.reapply();
    expect(applied).toHaveLength(3);
    expect(applied.at(-1)).toEqual(applied.at(-2));
  });
});

describe('budgetRatio', () => {
  it('小窗口预算用不完 → 保持基准 dpr', () => {
    // 400×300 = 12 万像素，预算 65 万 → sqrt(5.4) ≈ 2.33，被 base=2 夹住
    expect(budgetRatio(6.5e5, 400, 300, 2)).toBe(2);
  });

  it('4K 全屏按 sqrt(预算/窗口像素) 缩，触底保底', () => {
    // 3840×2160 ≈ 829 万像素，预算 120 万 → sqrt ≈ 0.38 → 下限 0.6
    expect(budgetRatio(1.2e6, 3840, 2160, 2)).toBe(0.6);
    // 预算 460 万（均衡 1 档）→ sqrt(0.5547) ≈ 0.745
    expect(budgetRatio(4.6e6, 3840, 2160, 2)).toBeCloseTo(0.7447, 3);
  });

  it('非法尺寸不除零', () => {
    expect(budgetRatio(1e6, 0, 0, 1.5)).toBe(1.5);
  });
});
