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
    this.spec = spec; this.model = model; this.opts = opts; this.glbMode = !!model; this.sample = !!model?.sample; this.view = { of: model };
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

  it('首访小样：先换上小样，原件到了再换一次并接手旧视图；小样不顶替原件', async () => {
    const glbMap = {};
    const { rt, schools } = await setup(glbMap);
    rt.set(reef, { reset: true });
    glbMap.clown = { template: {}, sample: true };
    expect(rt.useModel('clown')).toBe(true);                  // 首帧之前：程序化身体换成小样
    const old = schools[1];
    expect(old.sample).toBe(true);
    expect(rt.useModel('clown')).toBe(false);                 // 表里还是小样，不重建
    glbMap.clown = { template: {} };
    expect(rt.useModel('clown')).toBe(true);
    expect(schools[1].sim).toBe(old.sim);
    expect(schools[1].opts.view).toBe(old.view);
    expect(old.disposed).toBe(true);
    expect(rt.useModel('clown')).toBe(false);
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

describe('编辑器改鱼数后取消不丢成长（阶段 7）', () => {
  beforeEach(() => { vi.resetModules(); vi.unstubAllGlobals(); stubBrowser(); made = 0; });

  /** 编辑会话 + 只管鱼群的迷你运行时（与 scene-runtime.apply 的判定一致：同场景只在鱼数变了时 set） */
  async function editRig() {
    const { createEditSession } = await import('../src/editor/edit-session.js');
    const { rt, schools } = await setup();
    const doc0 = { id: 'classic', name: '经典', fish: { tetra: 6, gold: 2 }, items: [] };
    const runtime = { doc: null,
      apply(d) { const prev = runtime.doc; runtime.doc = JSON.parse(JSON.stringify(d));
        if (!prev || prev.id !== d.id) rt.set(runtime.doc, { reset: true }); else if (rt.countsDiffer(prev, d)) rt.set(runtime.doc); },
      moveItem() {}, limitsOf: () => ({ x0: -1, x1: 1, z0: -1, z1: 1 }) };
    runtime.apply(doc0);
    const store = { save: vi.fn(d => JSON.parse(JSON.stringify(d))) };
    const session = createEditSession({ runtime, store });
    const feed = (id, i, n) => { for (let k = 0; k < n; k++) rt.care.eat(id, i); };
    return { rt, schools, runtime, store, session, feed };
  }
  const growthOf = (schools, id) => schools.find(s => s.spec.id === id).opts.growth;

  it('减鱼再取消：被减掉的那几条成长原样回来，care 不重建', async () => {
    const { rt, schools, session, feed } = await editRig();
    feed('tetra', 5, 30); feed('tetra', 0, 15);
    const care = rt.care;
    session.begin();
    session.commit(d => { d.fish.tetra = 2; });
    expect(growthOf(schools, 'tetra')).toHaveLength(2);
    expect(rt.care).toBe(care);
    session.cancel();
    const g = growthOf(schools, 'tetra');
    expect(g).toHaveLength(6);
    expect(g[5]).toBeCloseTo(1.25);
    expect(g[0]).toBeCloseTo(1.125);
  });

  it('只读窗口（不能落盘）里减鱼再取消也不丢', async () => {
    const lock = await import('../src/systems/write-lock.js');
    const { rt, schools, session, feed } = await editRig();
    lock.suspendWrites();
    try {
      feed('gold', 1, 30);
      session.begin();
      session.commit(d => { d.fish.gold = 0; });
      expect(schools.some(s => s.spec.id === 'gold')).toBe(false);
      session.cancel();
      expect(growthOf(schools, 'gold')[1]).toBeCloseTo(1.25);
      expect(localStorage.getItem('aquarium.care.classic')).toBeNull();   // 确实一次都没写盘
      expect(rt.care.growthOf('gold', 1)).toBeCloseTo(1.25);
    } finally { lock.resumeWrites(); }
  });

  it('写盘抛错 + 保存失败：留在编辑器，撤销加回的鱼成长仍在，再取消也在', async () => {
    const { schools, session, store, feed } = await editRig();
    feed('tetra', 4, 30);
    vi.stubGlobal('localStorage', { getItem: () => null, setItem() { throw new Error('QuotaExceededError'); }, removeItem() {} });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    session.begin();
    session.commit(d => { d.fish.tetra = 3; });
    store.save.mockImplementationOnce(() => { throw new Error('存储空间已满'); });
    expect(session.save().ok).toBe(false);
    expect(session.open).toBe(true);
    session.undo();
    expect(growthOf(schools, 'tetra')[4]).toBeCloseTo(1.25);
    session.redo();
    session.cancel();
    expect(growthOf(schools, 'tetra')[4]).toBeCloseTo(1.25);
  });

  it('切场景仍按场景隔离：换景重建 care，回来从存档读', async () => {
    const { rt, runtime, feed } = await editRig();
    feed('tetra', 0, 30);
    const care = rt.care;
    runtime.apply({ id: 'reef', fish: { clown: 2 }, items: [] });
    expect(rt.care).not.toBe(care);
    runtime.apply({ id: 'classic', fish: { tetra: 6, gold: 2 }, items: [] });
    expect(rt.care.growthOf('tetra', 0)).toBeCloseTo(1.25);
  });
});
