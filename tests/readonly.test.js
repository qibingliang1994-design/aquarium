import { describe, it, expect, beforeEach, vi } from 'vitest';

// 阶段 1B：拿不到写锁的窗口，任何路径（恢复、迁移、删除、备份导入）都不能碰存储

function stubStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  const ls = {
    get length() { return store.size; },
    key: i => Array.from(store.keys())[i] ?? null,
    getItem: vi.fn(k => (store.has(k) ? store.get(k) : null)),
    setItem: vi.fn((k, v) => store.set(k, String(v))),
    removeItem: vi.fn(k => store.delete(k)),
  };
  vi.stubGlobal('localStorage', ls);
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('removeEventListener', vi.fn());
  vi.stubGlobal('navigator', { locks: { request: (_n, _o, cb) => Promise.resolve(cb(null)) } });
  return { store, ls };
}

describe('只读窗口（1B）', () => {
  beforeEach(() => { vi.resetModules(); vi.unstubAllGlobals(); });

  it('损坏场景 + 旧版饲养存档：建存储、删除、导入都零写入，仍能浏览和导出', async () => {
    const { ls, store } = stubStorage({
      'aquarium.scenes': '{ 这不是 JSON',
      'aquarium.care': JSON.stringify({ bond: 50 }),
    });
    const { acquireWriter } = await import('../src/systems/write-lock.js');
    expect(await acquireWriter()).toBe(false);

    const { createSceneStore } = await import('../src/scenes/scene-store.js');
    const scenes = createSceneStore();
    expect(scenes.readOnly).toBe(true);
    expect(scenes.list().length).toBeGreaterThan(1);       // 用预设浏览
    expect(scenes.active()).toBeTruthy();
    scenes.activate(scenes.list()[1].id);
    scenes.remove(scenes.list()[0].id);
    scenes.rename(scenes.activeId, '改名');

    const { importSave, collectSave } = await import('../src/ui/backup.js');
    expect(() => importSave(ls, { items: { 'aquarium.settings': '{}' } })).toThrow(/只读/);
    expect(Object.keys(collectSave(ls).items)).toEqual(['aquarium.scenes', 'aquarium.care']);

    expect(ls.setItem).not.toHaveBeenCalled();
    expect(ls.removeItem).not.toHaveBeenCalled();
    expect(store.get('aquarium.care')).toBe(JSON.stringify({ bond: 50 }));
  });

  it('设置与已见水景在只读窗口也不写', async () => {
    const { ls } = stubStorage();
    const { acquireWriter } = await import('../src/systems/write-lock.js');
    await acquireWriter();
    const { createSettingsStore } = await import('../src/settings-store.js');
    createSettingsStore().save();
    expect(ls.setItem).not.toHaveBeenCalled();
  });
});
