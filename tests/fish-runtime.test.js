import { describe, it, expect, beforeEach, vi } from 'vitest';

// 阶段 4：场景会话的鱼群 / 饲养生命周期（从 scene-runtime 拆出），用不碰 WebGL 的 School 替身验证

function stubBrowser() {
  const mem = new Map();
  const listeners = new Map();
  vi.stubGlobal('localStorage', { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) });
  vi.stubGlobal('addEventListener', vi.fn((t, fn) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); }));
  vi.stubGlobal('removeEventListener', vi.fn((t, fn) => listeners.get(t)?.delete(fn)));
  return { count: t => listeners.get(t)?.size ?? 0 };
}

const vec = () => ({ x: 0, y: 0, z: 0, copy(o) { this.x = o.x; this.y = o.y; this.z = o.z; return this; } });
let made = 0;
class FakeSchool {
  constructor(spec, obstacles, model, opts) {
    made++;
    this.spec = spec; this.model = model; this.opts = opts; this.glbMode = !!model;
    this.capacity = opts.capacity; this.group = { id: `g${made}` }; this.disposed = false;
    const n = this.capacity;
    // 真 School 的状态在 FishSim 里；换模型时 opts.sim 接手旧模拟
    this.sim = opts.sim ?? { spec, pos: Array.from({ length: n }, vec), vel: Array.from({ length: n }, vec),
      yaw: new Float32Array(n), growth: new Float32Array(n).fill(1), rest: null };
    if (opts.sim) this.spec = opts.sim.spec;
    this.pos = this.sim.pos; this.vel = this.sim.vel; this.yaw = this.sim.yaw; this.growth = this.sim.growth;
    this.limits = [];
  }
  setLimits(...a) { this.limits.push(a); }
  addFish() { if (this.spec.count >= this.capacity) return -1; return this.spec.count++; }
  setGloss(k) { this.gloss = k; }
  update() {}
  dispose() { this.disposed = true; }
}

async function setup(glbMap = {}) {
  const { createFishRuntime } = await import('../src/scenes/fish-runtime.js');
  const schools = [];
  const added = [];
  const onSchools = vi.fn();
  const rt = createFishRuntime({
    School: FakeSchool, tankGroup: { add: g => added.push(g) }, glbMap, schools, obstacles: [],
    box: () => ({ swim: { x: 2, z: 0.7 }, yCeil: 1.7, waterY: 1.84 }), glass: () => ({ x: 2.2, z: 0.8 }), onSchools,
  });
  return { rt, schools, added, onSchools };
}

const classic = { id: 'classic', fish: { tetra: 6, gold: 2 } };
const reef = { id: 'reef', fish: { clown: 4, angel: 2 } };

describe('鱼群与饲养生命周期（阶段 4）', () => {
  let env;
  beforeEach(() => { vi.resetModules(); vi.unstubAllGlobals(); env = stubBrowser(); made = 0; });

  it('反复切景不累积 pagehide 监听器，旧鱼群全部释放', async () => {
    const { rt, schools } = await setup();
    const seen = [];
    for (let i = 0; i < 20; i++) {
      rt.set(i % 2 ? reef : classic, { reset: true });
      seen.push(...schools);
      expect(env.count('pagehide')).toBe(1);
    }
    const live = new Set(schools);
    expect(seen.filter(s => !live.has(s)).every(s => s.disposed)).toBe(true);
    expect(schools.every(s => !s.disposed)).toBe(true);
  });

  it('schools 数组原地维护（外部持有的引用始终有效），顺序按 SPECIES', async () => {
    const { rt, schools, onSchools } = await setup();
    const ref = schools;
    rt.set(classic, { reset: true });
    expect(ref.map(s => s.spec.id)).toEqual(['tetra', 'gold']);
    rt.set(reef, { reset: true });
    expect(ref).toBe(schools);
    expect(ref.map(s => s.spec.id)).toEqual(['angel', 'clown']);
    expect(onSchools).toHaveBeenCalledTimes(2);
  });

  it('差量：鱼数没变的物种沿用原 School 只改边界，变了的才重建', async () => {
    const { rt, schools } = await setup();
    rt.set(classic, { reset: true });
    const [tetra, gold] = schools;
    rt.set({ id: 'classic', fish: { tetra: 6, gold: 3 } });
    expect(schools[0]).toBe(tetra);
    expect(tetra.limits).toHaveLength(1);
    expect(schools[1]).not.toBe(gold);
    expect(gold.disposed).toBe(true);
    expect(rt.countsDiffer(classic, { id: 'classic', fish: { gold: 2, tetra: 6 } })).toBe(false);
    expect(rt.countsDiffer(null, classic)).toBe(true);
  });

  it('换上迟到模型：新 School 接手旧模拟（位置 / 速度 / 成长接续），旧 School 释放，替换在数组原位', async () => {
    const glbMap = {};
    const { rt, schools } = await setup(glbMap);
    rt.set(reef, { reset: true });
    const old = schools[1];
    old.pos[0].x = 0.5; old.vel[0].z = -0.2; old.growth[0] = 0.6; old.yaw[0] = 1.25;
    expect(rt.useModel('clown')).toBe(false);                 // 模型还没到
    glbMap.clown = { template: {} };
    expect(rt.useModel('clown')).toBe(true);
    const now = schools[1];
    expect(now).not.toBe(old);
    expect(now.glbMode).toBe(true);
    expect(now.sim).toBe(old.sim);
    expect(now.opts.capacity).toBe(old.capacity);
    expect(old.disposed).toBe(true);
    expect(now.pos[0].x).toBe(0.5);
    expect(now.vel[0].z).toBe(-0.2);
    expect(now.growth[0]).toBeCloseTo(0.6);
    expect(now.yaw[0]).toBe(1.25);
    expect(rt.useModel('clown')).toBe(false);                 // 已是模型模式
    expect(rt.useModel('tetra')).toBe(false);                 // 不在当前场景
  });

  it('发鱼：原地加一条、同步文档计数并记入缸时间；满额返回 null', async () => {
    const { rt, schools } = await setup();
    const doc = { id: 'classic', fish: { betta: 1 } };
    rt.set(doc, { reset: true });
    expect(rt.addFish(doc, 'betta')).toBe(schools[0]);
    expect(doc.fish.betta).toBe(2);
    expect(rt.care.daysOf('betta', 1)).toBe(1);                // 入缸当天 = 第 1 天
    expect(rt.addFish(doc, 'betta')).toBeNull();               // FISH_MAX.betta = 2
    expect(rt.addFish(doc, 'tetra')).toBeNull();               // 不在场
    expect(rt.fishTotal()).toBe(2);
  });
});
