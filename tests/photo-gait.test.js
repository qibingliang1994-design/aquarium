import { describe, it, expect } from 'vitest';
import { PhotoGait } from '../src/fish/photo-gait.js';

const SWIM = { length: 0.035, freq: 4.5 };
/** 固定随机数，结果可复现 */
const seq = () => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
/** 以恒定输入跑 n 秒，返回第 0 条鱼的状态 */
function run(g, sec, sBL, yawRate = 0, opts = {}) {
  const { fear = 0, bite = 0, rest = 0 } = opts;
  for (let t = 0; t < sec; t += 1 / 60) g.step(0, 1 / 60, sBL, yawRate, fear, bite, rest);
  return g;
}

describe('照片皮步态', () => {
  it('游得越快尾摆越快越大；悬停时背鳍竖起、胸鳍在划', () => {
    const slow = run(new PhotoGait(1, SWIM, { rng: seq() }), 3, 0.1);
    const fast = run(new PhotoGait(1, SWIM, { rng: seq() }), 3, 2.5);
    expect(fast.freq[0]).toBeGreaterThan(slow.freq[0]);
    expect(fast.amp[0]).toBeGreaterThan(slow.amp[0]);
    expect(slow.dorsal[0]).toBeGreaterThan(0.6);
    expect(fast.dorsal[0]).toBeLessThan(0.1);
    expect(slow.flapAmp[0]).toBeGreaterThan(fast.flapAmp[0]);
  });

  it('左转（俯视逆时针）身体向左弯 = 模型 -z，右转相反', () => {
    expect(run(new PhotoGait(1, SWIM, { rng: seq() }), 1, 1, 2).bend[0]).toBeLessThan(0);
    expect(run(new PhotoGait(1, SWIM, { rng: seq() }), 1, 1, -2).bend[0]).toBeGreaterThan(0);
  });

  it('冲刺-滑行：巡游中会出现滑行（减速）与连摆（加速）', () => {
    const g = new PhotoGait(1, SWIM, { burst: 1, rng: seq() });
    let glide = 0, kick = 0, minAmp = Infinity;
    for (let t = 0; t < 30; t += 1 / 60) {
      g.step(0, 1 / 60, 1.5, 0, 0, 0, 0);
      if (g.thrust[0] < 0) glide++;
      if (g.thrust[0] > 0) kick++;
      if (g.glide[0] > 0) minAmp = Math.min(minAmp, g.amp[0]);
    }
    expect(glide).toBeGreaterThan(30);
    expect(kick).toBeGreaterThan(10);
    expect(minAmp).toBeLessThan(0.5);
    // 惊吓时不滑行
    const scared = new PhotoGait(1, SWIM, { burst: 1, rng: seq() });
    for (let t = 0; t < 10; t += 1 / 60) { scared.step(0, 1 / 60, 1.5, 0, 0.8, 0, 0); expect(scared.thrust[0]).toBe(0); }
  });

  it('相位只保留小数（GPU 单精度）且全部数值有限；写进实例属性', () => {
    const g = run(new PhotoGait(2, SWIM, { burst: 1, rng: seq() }), 60, 3, 1.3, { fear: 0.5, bite: 0.5 });
    for (const k of ['tail', 'flap', 'amp', 'freq', 'bend', 'open', 'flapAmp', 'dorsal', 'pelvic']) expect(Number.isFinite(g[k][0]), k).toBe(true);
    expect(g.tail[0]).toBeGreaterThanOrEqual(0); expect(g.tail[0]).toBeLessThan(1);
    expect(g.flap[0]).toBeGreaterThanOrEqual(0); expect(g.flap[0]).toBeLessThan(1);
    const swim = { array: new Float32Array(8) }, fin = { array: new Float32Array(8) };
    g.write(swim, fin, 2);
    expect(swim.array[1]).toBeCloseTo(g.amp[0], 5);
    expect(fin.array[2]).toBeCloseTo(g.dorsal[0], 5);
    expect(swim.array[4]).toBeCloseTo(g.tail[1], 5);
  });
});
