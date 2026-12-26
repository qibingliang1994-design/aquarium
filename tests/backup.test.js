import { describe, it, expect } from 'vitest';
import { collectSave, validateSave, applySave } from '../src/ui/backup.js';

// 内存版 localStorage（实现 length/key/getItem/setItem/removeItem）
function makeLS(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    get length() { return store.size; },
    key: i => Array.from(store.keys())[i] ?? null,
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k),
    dump: () => Object.fromEntries(store),
  };
}

describe('validateSave', () => {

  it('拒绝坏存档：非对象 / 错 app / items 非对象 / 空 items', () => {
    expect(validateSave(null)).toBeNull();
    expect(validateSave('x')).toBeNull();
    expect(validateSave({ app: 'other', items: {} })).toBeNull();
    expect(validateSave({ app: 'aquarium-save', items: [1, 2] })).toBeNull();
    expect(validateSave({ app: 'aquarium-save', items: { nope: 'x' } })).toBeNull();
  });
});

describe('applySave', () => {

  it('导出到导入只往返本应用的字符串，整体替换旧存档', () => {
    const items = { 'aquarium.scenes': '{"v":1}', 'aquarium.thumbs': '{"sc":"data:..."}' };
    const save = collectSave(makeLS({ ...items, 'other-app': 'x' }));
    expect(save.app).toBe('aquarium-save');
    expect(save.items).toEqual(items);
    const raw = JSON.parse(JSON.stringify(save));
    raw.items['other-app'] = 'x';
    raw.items['aquarium.bad'] = 123;
    const payload = validateSave(raw);
    expect(payload?.items).toEqual(items);
    const dest = makeLS({ 'aquarium.scenes': 'stale', 'aquarium.settings': 'old', 'keep-me': 'yes' });
    expect(applySave(dest, payload)).toBe(2);
    expect(dest.dump()).toEqual({ ...items, 'keep-me': 'yes' });
  });

  it('写入中途失败时恢复旧键，不留下半截新档', () => {
    const ls = makeLS({
      'aquarium.settings': 'old-settings',
      'aquarium.scenes': 'old-scenes',
      'keep-me': 'yes',
    });
    const orig = ls.setItem;
    ls.setItem = (k, v) => {
      if (k === 'aquarium.care.sc-9') throw new Error('quota');
      orig(k, v);
    };
    expect(() => applySave(ls, { items: {
      'aquarium.settings': 'new-settings',
      'aquarium.care.sc-9': '{}',
    } })).toThrow(/quota/);
    expect(ls.dump()).toEqual({
      'keep-me': 'yes',
      'aquarium.settings': 'old-settings',
      'aquarium.scenes': 'old-scenes',
    });
  });
});
