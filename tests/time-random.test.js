import { describe, it, expect, vi, afterEach } from 'vitest';
import { createTimeSource } from '../src/systems/time-source.js';
import { random, seedRandom, setRandomSource, isSeeded, makeRng } from '../src/systems/random.js';
import { rand } from '../src/utils.js';
import { createFrameClock } from '../src/systems/frame-clock.js';

/* ================================================================
 * 迁移阶段 8：帧间隔来源（墙钟 / 固定步长）与模拟随机源（Math.random / 种子）
 * ================================================================ */

afterEach(() => { seedRandom(null); vi.restoreAllMocks(); });

describe('帧间隔来源', () => {
  it('墙钟：首帧 0，之后是两次调用之间的秒数', () => {
    let t = 10;
    const ts = createTimeSource({ now: () => t });
    expect(ts.delta()).toBe(0);
    t = 10.25; expect(ts.delta()).toBeCloseTo(0.25);
    expect(ts.fixed).toBeNull();
  });

  it('固定步长与墙钟无关；release 后不把固定期间流逝的墙钟一次补上', () => {
    let t = 0;
    const ts = createTimeSource({ now: () => t });
    ts.delta();
    ts.fix(1 / 30);
    t = 5; expect(ts.delta()).toBe(1 / 30);
    t = 5.001; expect(ts.delta()).toBe(1 / 30);
    expect(ts.fixed).toBe(1 / 30);
    t = 99; ts.release();
    t = 99.02; expect(ts.delta()).toBeCloseTo(0.02);
    expect(() => ts.fix(0)).toThrow(RangeError);
  });

  it('固定步长喂给帧时钟：模拟时间按步长精确累加，与墙钟快慢无关', () => {
    let t = 0;
    const ts = createTimeSource({ now: () => t }), fc = createFrameClock();
    ts.fix(1 / 30);
    let sim = 0;
    for (let k = 0; k < 90; k++) { t += k % 7 === 0 ? 2 : 0.001; sim += fc.tick(ts.delta(), false).simDt; }
    expect(sim).toBeCloseTo(3, 10);
  });
});

describe('模拟随机源', () => {
  it('默认晚绑定 Math.random：mock 生效', () => {
    const source = vi.spyOn(Math, 'random').mockReturnValue(0.25);
    expect(random()).toBe(0.25);
    expect(rand(4)).toBe(1);
    expect(rand(2, 6)).toBe(3);
    source.mockReturnValue(0);
    expect(rand(3)).toBe(0);
    expect(rand(-2, 5)).toBe(-2);
    source.mockReturnValue(1 - Number.EPSILON);
    expect(rand(3)).toBeLessThan(3);
    expect(rand(-2, 5)).toBeLessThan(5);
    expect(isSeeded()).toBe(false);
  });

  it('种子：同种子同序列、不吃 Math.random；null 回到 Math.random；setRandomSource 返回旧源', () => {
    const spy = vi.spyOn(Math, 'random');
    seedRandom(42);
    const a = Array.from({ length: 5 }, random);
    seedRandom(42);
    expect(Array.from({ length: 5 }, random)).toEqual(a);
    expect(spy).not.toHaveBeenCalled();
    const prev = setRandomSource(() => 0.5);
    expect(rand(10)).toBe(5);
    setRandomSource(prev);
    seedRandom(null);
    expect(isSeeded()).toBe(false);
  });

  it('局部种子可复现且不受全局随机源影响，换种子后序列不同', () => {
    const a = makeRng(42), b = makeRng(42), c = makeRng(43);
    const xs = Array.from({ length: 50 }, a);
    seedRandom(1); random(); random();
    expect(Array.from({ length: 50 }, b)).toEqual(xs);
    expect(Array.from({ length: 50 }, c)).not.toEqual(xs);
    expect(xs.every(x => x >= 0 && x < 1)).toBe(true);
  });
});
