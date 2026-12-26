import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createCare } from '../src/systems/care.js';
import { createTimeSource } from '../src/systems/time-source.js';
import { createFrameClock } from '../src/systems/frame-clock.js';

const KEY = 'aquarium.care';
const SPECIES = [{ id: 'gold', count: 4 }, { id: 'tetra', count: 2 }];

// 内存版 localStorage + 空 addEventListener（care 会注册 pagehide 落盘）
function stubBrowser(initial = {}) {
  const store = new Map(Object.entries(initial));
  vi.stubGlobal('localStorage', {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
  });
  vi.stubGlobal('addEventListener', vi.fn());
  return store;
}

describe('createCare', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-16T12:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });

  it('损坏的存档回退到默认值并告警', () => {
    stubBrowser({ [KEY]: '{not json' });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const care = createCare(SPECIES);
    expect(care.satiety).toBeCloseTo(0.3);
    expect(warn).toHaveBeenCalled();
  });

  it('存档保留饱食度零值，按鱼数调整喂食数组并清洗非法值', () => {
    stubBrowser({ [KEY]: JSON.stringify({ satiety: 0, t: Date.now(), fed: { gold: [30, 'x', -4, 6, 99] } }) });
    const care = createCare(SPECIES);
    expect(care.satiety).toBe(0);
    expect(care.growthArray('gold')).toHaveLength(4);
    expect(care.growthProgress('gold', 0)).toBe(1);
    expect(care.growthProgress('gold', 1)).toBe(0);
    expect(care.growthProgress('gold', 2)).toBe(0);
    expect(care.growthProgress('gold', 3)).toBeCloseTo(0.2);
    expect(care.growthArray('tetra')).toEqual([1, 1]);
  });

  it('eat：饱食度 +0.025、个体成长，体型上限 1.25', () => {
    stubBrowser();
    const care = createCare(SPECIES);
    care.satiety = 0;
    let g = 1;
    for (let k = 0; k < 40; k++) g = care.eat('gold', 2);
    expect(care.satiety).toBe(1);                 // 40 颗 × 0.025，封顶 1
    expect(g).toBeCloseTo(1.25);
    expect(care.growthOf('gold', 2)).toBeCloseTo(1.25);
    expect(care.growthOf('gold', 0)).toBe(1);     // 其它鱼不受影响
  });

  it('update 衰减饱食度，有改动时 2 秒内落盘', () => {
    const store = stubBrowser();
    const care = createCare(SPECIES);
    care.satiety = 0.8;
    care.update(1);
    expect(store.has(KEY)).toBe(false);           // 未到落盘间隔
    care.update(1.1);
    expect(care.satiety).toBeCloseTo(0.8 - 2.1 / 180, 4);
    const saved = JSON.parse(store.get(KEY));
    expect(saved.satiety).toBeCloseTo(care.satiety, 6);
    expect(saved.fed.gold).toHaveLength(4);
  });

  it('喂到里程碑时可以领取，进度重置并持久化，离线不衰减', () => {
    const store = stubBrowser();
    const care = createCare(SPECIES);
    for (let k = 0; k < 80; k++) care.eat('gold', 0);
    expect(care.milestoneDue()).toBe(true);
    expect(care.bondProgress()).toBeCloseTo(1, 3);
    expect(care.takeMilestone()).toBe(true);
    expect(care.bondProgress()).toBeCloseTo(0, 3);
    care.update(3);                               // 触发落盘
    const saved = JSON.parse(store.get(KEY));
    expect(saved.bond).toBe(80);
    expect(saved.milestones).toBe(1);
    vi.setSystemTime(new Date('2026-10-16T14:00:00Z'));   // 两小时后重开
    const again = createCare(SPECIES);
    expect(again.bondLevel).toBe(1);
    expect(again.milestoneDue()).toBe(false);
  });

  it('后台挂着直接关页：落盘前先补扣停摆期间的衰减', () => {
    const store = stubBrowser();
    const care = createCare(SPECIES);
    care.satiety = 1;
    care.update(0.016);
    vi.setSystemTime(new Date(Date.now() + 90_000));
    care.save();                                   // pagehide
    const saved = JSON.parse(store.get(KEY));
    expect(saved.satiety).toBeCloseTo(0.5, 2);
    expect(saved.t).toBe(Date.now());
  });

  // —— 在缸时长 ——
  it('旧存档没有 since：从升级当天算起，并立即补记落盘', () => {
    const store = stubBrowser({ [KEY]: JSON.stringify({ satiety: 0.5, t: Date.now(), fed: { gold: [3, 1] } }) });
    const care = createCare(SPECIES);
    expect(care.daysOf('gold', 0)).toBe(1);
    care.update(3);
    const saved = JSON.parse(store.get(KEY));
    expect(saved.since.gold).toHaveLength(4);
    expect(saved.since.gold.every(v => v === Date.now())).toBe(true);
    expect(saved.since.tetra).toHaveLength(2);
  });

  it('跨天计数：刷新后天数不变，第二天 = 第 2 天', () => {
    const store = stubBrowser();
    const care = createCare(SPECIES);
    care.save();
    const t0 = JSON.parse(store.get(KEY)).since.gold[0];
    vi.setSystemTime(new Date(Date.now() + 86_400_000));
    const again = createCare(SPECIES);
    expect(again.daysOf('gold', 0)).toBe(2);
    again.save();
    expect(JSON.parse(store.get(KEY)).since.gold[0]).toBe(t0);   // 已有记录不被覆盖
    vi.setSystemTime(new Date(Date.now() + 9 * 86_400_000));
    expect(createCare(SPECIES).daysOf('gold', 0)).toBe(11);
  });

  it('新鱼入缸可以立即喂食，单独记录天数和成长', () => {
    const store = stubBrowser();
    const care = createCare(SPECIES);
    care.save();
    vi.setSystemTime(new Date(Date.now() + 3 * 86_400_000));
    const later = createCare(SPECIES);
    later.arrive('gold', 4);
    expect(later.daysOf('gold', 4)).toBe(1);
    expect(later.daysOf('gold', 0)).toBe(4);
    later.eat('gold', 4);
    expect(later.growthProgress('gold', 4)).toBeCloseTo(1 / 30, 5);
    expect(later.growthArray('gold')).toHaveLength(5);
    later.save();
    expect(JSON.parse(store.get(KEY)).since.gold[4]).toBe(Date.now());
  });

  it('存档里的非法 / 未来时间戳回退为现在', () => {
    stubBrowser({ [KEY]: JSON.stringify({ since: { gold: ['x', -5, Date.now() + 1e9, Date.now() - 86_400_000] } }) });
    const care = createCare(SPECIES);
    expect([0, 1, 2].map(i => care.daysOf('gold', i))).toEqual([1, 1, 1]);
    expect(care.daysOf('gold', 3)).toBe(2);
  });
});

describe('固定步长（回放 / 宣传片）下饲养仍按现实时间（迁移阶段 8）', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-16T12:00:00Z')); });
  afterEach(() => { vi.useRealTimers(); });

  it('模拟只走了 1 秒、墙钟走了 90 秒：饱食度按墙钟扣，关页重开的离线衰减与在缸天数也按墙钟', () => {
    const store = stubBrowser();
    const ts = createTimeSource({ now: () => Date.now() / 1000 }), fc = createFrameClock();
    ts.fix(1 / 30);
    const care = createCare(SPECIES);
    care.satiety = 1;
    care.arrive('gold', 0);
    ts.delta();
    let sim = 0;
    for (let k = 0; k < 30; k++) {
      vi.setSystemTime(new Date(Date.now() + 3000));      // 每帧墙钟 3 秒（逐帧导出很慢）
      const { simDt } = fc.tick(ts.delta(), false);
      sim += simDt; care.update(simDt);
    }
    expect(sim).toBeCloseTo(1, 10);
    expect(care.satiety).toBeCloseTo(0.5, 2);
    care.save();
    vi.setSystemTime(new Date(Date.now() + 90_000));
    expect(createCare(SPECIES).satiety).toBeCloseTo(0, 2);
    vi.setSystemTime(new Date('2026-10-18T12:00:00Z'));
    expect(JSON.parse(store.get(KEY)).since.gold[0]).toBe(new Date('2026-10-16T12:00:00Z').getTime());
    expect(createCare(SPECIES).daysOf('gold', 0)).toBe(3);
  });
});
