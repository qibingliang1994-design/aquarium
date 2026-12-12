import { describe, it, expect, beforeEach, vi } from 'vitest';

/* ================================================================
 * 场景存档来自更新的版本（version > VERSION）：本窗口持有写锁，但 scene-store 进入版本只读，
 * 饲养存档 aquarium.care.<sceneId> 也必须一个字节都不写——否则降级打开一次就把新版本的饲养进度覆盖成旧格式
 * （成长、亲密度、里程碑会与仍停在新版本的场景文档对不上）。
 * ================================================================ */

function stubBrowser(initial = {}) {
  const mem = new Map(Object.entries(initial));
  const listeners = new Map();
  const ls = {
    get length() { return mem.size; },
    key: i => Array.from(mem.keys())[i] ?? null,
    getItem: vi.fn(k => (mem.has(k) ? mem.get(k) : null)),
    setItem: vi.fn((k, v) => mem.set(k, String(v))),
    removeItem: vi.fn(k => mem.delete(k)),
  };
  vi.stubGlobal('localStorage', ls);
  vi.stubGlobal('addEventListener', vi.fn((t, fn) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); }));
  vi.stubGlobal('removeEventListener', vi.fn((t, fn) => listeners.get(t)?.delete(fn)));
  const fire = t => { for (const fn of [...(listeners.get(t) ?? [])]) fn(); };
  return { mem, ls, fire };
}

class FakeSchool {
  constructor(spec, _obstacles, model, opts) {
    this.spec = spec; this.model = model; this.capacity = opts.capacity; this.group = {};
    this.sim = { spec };
  }
  setLimits() {}
  addFish() { return this.spec.count < this.capacity ? this.spec.count++ : -1; }
  setGloss() {}
  dispose() {}
}

/** 先用当前版本建一份正常存档，再把版本号改成“未来版本”，并放好两个场景的饲养存档 */
async function futureSave() {
  const env = stubBrowser();
  const { createSceneStore, careKey, VERSION } = await import('../src/scenes/scene-store.js');
  const first = createSceneStore();
  const [a, b] = first.list();
  const raw = JSON.parse(env.mem.get('aquarium.scenes'));
  raw.version = VERSION + 1;
  raw.future = { 新字段: true };                     // 新版本才认识的数据
  env.mem.set('aquarium.scenes', JSON.stringify(raw));
  const careA = JSON.stringify({ satiety: 0.4, t: Date.now(), fed: { tetra: [9] }, since: {}, bond: 777, milestones: 3, v: 'future' });
  const careB = JSON.stringify({ satiety: 0.2, t: Date.now(), fed: {}, since: {}, bond: 5, milestones: 0, v: 'future' });
  env.mem.set(careKey(a.id), careA);
  env.mem.set(careKey(b.id), careB);
  env.ls.setItem.mockClear(); env.ls.removeItem.mockClear();
  vi.resetModules();
  return { env, a, b, careA, careB, VERSION };
}

describe('版本只读：饲养存档不落盘', () => {
  beforeEach(() => { vi.resetModules(); vi.unstubAllGlobals(); });

  it('持有写锁但存档来自更新版本：喂食、定时保存、切场景、pagehide 都零写入', async () => {
    const { env, a, b, careA, careB } = await futureSave();
    const before = env.mem.get('aquarium.scenes');
    const { acquireWriter, canWrite } = await import('../src/systems/write-lock.js');
    expect(await acquireWriter()).toBe(true);           // 没有 Web Locks：本窗口可写
    expect(canWrite()).toBe(true);
    const { createSceneStore, careKey } = await import('../src/scenes/scene-store.js');
    const store = createSceneStore();
    expect(store.readOnly).toBe(true);

    const { createFishRuntime } = await import('../src/scenes/fish-runtime.js');
    const rt = createFishRuntime({ School: FakeSchool, tankGroup: { add() {} }, glbMap: {}, schools: [], obstacles: [],
      box: () => ({ swim: { x: 2, z: 0.7 }, yCeil: 1.7, waterY: 1.84 }), glass: () => null,
      canSave: () => !store.readOnly });
    rt.set(store.get(a.id), { reset: true });
    const care = rt.care;
    expect(care.bondLevel).toBe(3);                     // 照常读入新版本的饲养进度
    for (let i = 0; i < 20; i++) care.eat('tetra', 0);
    care.update(3);                                     // 过了定时保存间隔
    care.save();
    env.fire('pagehide');
    rt.set(store.get(b.id), { reset: true });           // 切场景：旧 care dispose（落盘）
    env.fire('pagehide');
    rt.set(store.get(a.id), { reset: true });

    const careWrites = [...env.ls.setItem.mock.calls, ...env.ls.removeItem.mock.calls].filter(([k]) => k.startsWith('aquarium.care'));
    expect(careWrites).toEqual([]);
    expect(env.mem.get(careKey(a.id))).toBe(careA);
    expect(env.mem.get(careKey(b.id))).toBe(careB);
    expect(env.mem.get('aquarium.scenes')).toBe(before);
    expect(rt.care.bondLevel).toBe(3);                 // 切回来读到的仍是原样的新版本进度
  });

  it('对照：同一份存档改回当前版本，饲养存档照常落盘', async () => {
    const { env, a, VERSION } = await futureSave();
    const raw = JSON.parse(env.mem.get('aquarium.scenes'));
    raw.version = VERSION;
    env.mem.set('aquarium.scenes', JSON.stringify(raw));
    const { createSceneStore, careKey } = await import('../src/scenes/scene-store.js');
    const store = createSceneStore();
    expect(store.readOnly).toBe(false);
    const { createFishRuntime } = await import('../src/scenes/fish-runtime.js');
    const rt = createFishRuntime({ School: FakeSchool, tankGroup: { add() {} }, glbMap: {}, schools: [], obstacles: [],
      box: () => ({ swim: { x: 2, z: 0.7 }, yCeil: 1.7, waterY: 1.84 }), glass: () => null,
      canSave: () => !store.readOnly });
    rt.set(store.get(a.id), { reset: true });
    rt.care.eat('tetra', 0);
    env.fire('pagehide');
    expect(JSON.parse(env.mem.get(careKey(a.id))).bond).toBe(778);
  });
});
