import { describe, it, expect, beforeEach, vi } from 'vitest';

// 阶段 1A：导入存档期间，旧窗口内存里的饲养状态不能把刚导入的数据写回去
// write-lock / care 有模块级状态：每个用例重新加载模块

/** 内存版 localStorage，记录每次写入；failOn(k) 让该键的 setItem 抛配额异常 */
function stubStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  const writes = [];
  let failKey = null;
  const ls = {
    get length() { return store.size; },
    key: i => Array.from(store.keys())[i] ?? null,
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => {
      if (k === failKey) throw new DOMException('quota', 'QuotaExceededError');
      writes.push(['set', k]); store.set(k, String(v));
    },
    removeItem: k => { writes.push(['remove', k]); store.delete(k); },
  };
  vi.stubGlobal('localStorage', ls);
  /** @type {Record<string, Function[]>} */
  const listeners = {};
  vi.stubGlobal('addEventListener', (type, fn) => { (listeners[type] ??= []).push(fn); });
  vi.stubGlobal('removeEventListener', (type, fn) => { listeners[type] = (listeners[type] ?? []).filter(f => f !== fn); });
  vi.stubGlobal('navigator', {});
  return {
    store, writes, ls,
    failOn: k => { failKey = k; },
    fire: type => (listeners[type] ?? []).forEach(fn => fn()),
  };
}

const KEY = 'aquarium.care.classic';
const bondOf = store => JSON.parse(store.get(KEY)).bond;

describe('导入存档（1A）', () => {
  beforeEach(() => { vi.resetModules(); vi.unstubAllGlobals(); });

  it('导入后旧饲养状态的定时保存与 pagehide 都不写回，重载仍为导入值', async () => {
    const env = stubStorage({ [KEY]: JSON.stringify({ satiety: 0.5, t: Date.now(), bond: 7 }) });
    const { createCare } = await import('../src/systems/care.js');
    const { importSave } = await import('../src/ui/backup.js');
    const care = createCare([{ id: 'gold', count: 2 }], { key: KEY });
    care.eat('gold', 0);                               // 内存里有未落盘的改动

    const count = importSave(env.ls, { items: { [KEY]: JSON.stringify({ satiety: 0.2, t: Date.now(), bond: 123 }) } });
    expect(count).toBe(1);
    expect(bondOf(env.store)).toBe(123);

    care.update(5);                                    // 刷新前的定时保存
    env.fire('pagehide');                              // 刷新时的卸载写回
    care.save();
    expect(bondOf(env.store)).toBe(123);

    vi.resetModules();                                 // 模拟重载
    const reloaded = (await import('../src/systems/care.js')).createCare([{ id: 'gold', count: 2 }], { key: KEY });
    expect(reloaded.bondProgress()).toBeGreaterThan(0);
    expect(bondOf(env.store)).toBe(123);
  });

  it('导入失败：恢复原数据，之后照常保存', async () => {
    const env = stubStorage({
      [KEY]: JSON.stringify({ satiety: 0.5, t: Date.now(), bond: 7 }),
      'aquarium.settings': '{"sound":true}',
    });
    const { createCare } = await import('../src/systems/care.js');
    const { importSave } = await import('../src/ui/backup.js');
    const { canWrite } = await import('../src/systems/write-lock.js');
    const care = createCare([{ id: 'gold', count: 2 }], { key: KEY });
    env.failOn('aquarium.settings');
    expect(() => importSave(env.ls, { items: {
      [KEY]: JSON.stringify({ bond: 123 }),
      'aquarium.settings': '{"sound":false}',
    } })).toThrow();
    expect(bondOf(env.store)).toBe(7);
    expect(env.store.get('aquarium.settings')).toBe('{"sound":true}');
    expect(canWrite()).toBe(true);
    env.failOn(null);
    care.eat('gold', 0);
    care.save();
    expect(bondOf(env.store)).toBe(8);
  });

  it('拒绝不支持的备份版本', async () => {
    stubStorage();
    const { validateSave } = await import('../src/ui/backup.js');
    const items = { 'aquarium.settings': '{}' };
    expect(validateSave({ app: 'aquarium-save', version: 1, items })).not.toBeNull();
    expect(validateSave({ app: 'aquarium-save', items })).not.toBeNull();   // 早期导出缺 version，按 1 处理
    expect(validateSave({ app: 'aquarium-save', version: 2, items })).toBeNull();
    expect(validateSave({ app: 'aquarium-save', version: '1', items })).toBeNull();
    expect(validateSave({ app: 'aquarium-save', version: 0, items })).toBeNull();
  });
});
