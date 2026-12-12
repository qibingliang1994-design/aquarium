import { describe, it, expect, beforeEach, vi } from 'vitest';

// 阶段 1E：里程碑发鱼跨两个存档键（场景 + 饲养），任一写失败或两次写之间重载，
// 奖励都要可恢复且最多领取一次；失败不提示成功

function stubStorage() {
  const store = new Map();
  const failing = new Set();
  vi.stubGlobal('localStorage', {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { if (failing.has(k)) throw new DOMException('quota', 'QuotaExceededError'); store.set(k, String(v)); },
    removeItem: k => store.delete(k),
  });
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('removeEventListener', vi.fn());
  vi.stubGlobal('navigator', {});
  return { store, fail: k => failing.add(k), heal: () => failing.clear() };
}

/** 不碰 WebGL 的运行时替身：只维护文档、care 和加鱼 */
async function boot({ full = false } = {}) {
  const { createSceneStore, careKey } = await import('../src/scenes/scene-store.js');
  const { createCare } = await import('../src/systems/care.js');
  const { cloneDoc } = await import('../src/scenes/scene-doc.js');
  const { SPECIES } = await import('../src/entities/fish/species.js');
  const store = createSceneStore();
  const makeCare = doc => createCare(SPECIES.map(s => ({ id: s.id, count: doc.fish[s.id] ?? 0 })),
    { key: careKey(doc.id), milestonesFloor: doc.milestones });
  const rt = {
    doc: store.active(),
    care: null,
    apply: vi.fn(d => { rt.doc = cloneDoc(d); }),
    addFish: vi.fn(id => {
      if (full || rt.doc.fish[id] == null) return null;
      rt.doc.fish[id] += 1;
      rt.care.arrive(id, rt.doc.fish[id] - 1);
      return {};
    }),
  };
  rt.care = makeCare(rt.doc);
  return { store, rt, careKey, total: d => Object.values(d.fish).reduce((a, n) => a + n, 0) };
}

async function makeArrival(rt, store, clock) {
  const { createArrival } = await import('../src/systems/arrival.js');
  const toast = vi.fn();
  const arrival = createArrival({ runtime: rt, store, toast, sound: { arrival: vi.fn() }, updateHud: vi.fn(), now: () => clock.t });
  return { arrival, toast };
}

const feed = (care, n) => { for (let i = 0; i < n; i++) care.eat('tetra', 0); };

describe('里程碑发鱼（1E）', () => {
  let env;
  beforeEach(() => { vi.resetModules(); vi.unstubAllGlobals(); env = stubStorage(); });

  it('场景写失败：撤回加鱼、不消耗里程碑、不提示成功、退避后重试只领一次', async () => {
    const { store, rt, total } = await boot();
    const clock = { t: 0 };
    const { arrival, toast } = await makeArrival(rt, store, clock);
    feed(rt.care, 80);
    const n0 = total(rt.doc);
    env.fail('aquarium.scenes');
    expect(arrival.grant()).toBe(false);
    expect(rt.care.bondLevel).toBe(0);
    expect(total(rt.doc)).toBe(n0);
    expect(total(store.active())).toBe(n0);
    expect(toast).toHaveBeenCalledWith(expect.stringMatching(/没能/));
    expect(toast).not.toHaveBeenCalledWith(expect.stringMatching(/入缸了/));
    expect(arrival.grant()).toBe(false);                    // 退避期内不重复尝试（主循环每帧都会问）
    env.heal();
    clock.t = 60_000;
    expect(arrival.grant()).toBe(true);
    expect(arrival.grant()).toBe(false);
    expect(rt.care.bondLevel).toBe(1);
    expect(total(store.active())).toBe(n0 + 1);
    expect(store.active().milestones).toBe(1);
  });

  it('饲养写失败：重载后里程碑已领取，鱼数一致，不会再发第二条', async () => {
    const { store, rt, careKey, total } = await boot();
    const { arrival } = await makeArrival(rt, store, { t: 0 });
    feed(rt.care, 80);
    rt.care.save();
    env.fail(careKey(rt.doc.id));
    expect(arrival.grant()).toBe(true);
    const n1 = total(store.active());

    vi.resetModules();                                       // 重载：饲养存档仍是领取前
    env.heal();
    const again = await boot();
    expect(total(again.rt.doc)).toBe(n1);
    expect(again.rt.care.bondLevel).toBe(1);
    expect(again.rt.care.milestoneDue()).toBe(false);
  });

  it('两次写之间重载（场景已落盘、饲养未落盘）：同样只领一次', async () => {
    const { store, rt, total } = await boot();
    const { arrival } = await makeArrival(rt, store, { t: 0 });
    feed(rt.care, 80);
    rt.care.save();
    const careSave = rt.care.save;
    rt.care.save = () => {};                                 // 模拟 store.save 之后、care 落盘之前进程被杀
    expect(arrival.grant()).toBe(true);
    rt.care.save = careSave;
    vi.resetModules();
    const again = await boot();
    expect(again.rt.care.bondLevel).toBe(1);
    expect(again.rt.care.milestoneDue()).toBe(false);
    expect(total(again.rt.doc)).toBe(total(store.active()));
  });

  it('满缸：里程碑转为光泽度，不写场景', async () => {
    const { store, rt, total } = await boot({ full: true });
    const { arrival, toast } = await makeArrival(rt, store, { t: 0 });
    feed(rt.care, 80);
    const before = env.store.get('aquarium.scenes');
    expect(arrival.grant()).toBe(true);
    expect(rt.care.bondLevel).toBe(1);
    expect(env.store.get('aquarium.scenes')).toBe(before);
    expect(toast).not.toHaveBeenCalled();
    expect(total(rt.doc)).toBe(total(store.active()));
  });

  it('只读（另一个窗口持锁 / 场景存档来自更新版本）：不发鱼、不提示、不消耗里程碑', async () => {
    vi.stubGlobal('navigator', { locks: { request: (_n, _o, cb) => Promise.resolve(cb(null)) } });
    const { acquireWriter } = await import('../src/systems/write-lock.js');
    expect(await acquireWriter()).toBe(false);
    const { store, rt, total } = await boot();
    expect(store.readOnly).toBe(true);
    const { arrival, toast } = await makeArrival(rt, store, { t: 0 });
    feed(rt.care, 80);
    const n0 = total(rt.doc);
    expect(arrival.grant()).toBe(false);
    expect(rt.addFish).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();                 // 存不下来的鱼不提示“入缸了”，否则每次打开都会再来一条
    expect(total(rt.doc)).toBe(n0);
    expect(rt.care.bondLevel).toBe(0);
    expect(rt.care.milestoneDue()).toBe(true);            // 里程碑留给能写盘的窗口去领
  });

  it('清洗：milestones 取非负整数并保留', async () => {
    const { sanitizeDoc } = await import('../src/scenes/scene-doc.js');
    const base = { id: 'x', name: 'n', theme: 'fresh', fish: {}, items: [] };
    expect(sanitizeDoc({ ...base, milestones: 2 }).milestones).toBe(2);
    expect(sanitizeDoc({ ...base, milestones: -3 }).milestones).toBeUndefined();
    expect(sanitizeDoc({ ...base, milestones: 'x' }).milestones).toBeUndefined();
    expect(sanitizeDoc({ ...base, milestones: 2.7 }).milestones).toBe(2);
  });
});
