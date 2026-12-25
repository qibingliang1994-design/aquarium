import { describe, it, expect, beforeEach, vi } from 'vitest';

// 阶段 1C：切景时写入失败，活动 ID、渲染与遮罩保持一致，不触发目标场景的成功回调

function stubStorage() {
  const store = new Map();
  let fail = false;
  vi.stubGlobal('localStorage', {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { if (fail) throw new DOMException('quota', 'QuotaExceededError'); store.set(k, String(v)); },
    removeItem: k => store.delete(k),
  });
  vi.stubGlobal('addEventListener', vi.fn());
  vi.stubGlobal('navigator', {});
  return { store, setFail: v => { fail = v; } };
}

async function setup() {
  const env = stubStorage();
  const { createSceneStore } = await import('../src/scenes/scene-store.js');
  const { createSceneSwitcher } = await import('../src/scenes/scene-switch.js');
  const store = createSceneStore();
  const calls = [];
  const fade = { show: vi.fn(() => calls.push('show')), hide: vi.fn(() => calls.push('hide')) };
  let rendered = store.activeId;
  const hooks = {
    store, fade, fadeMs: 0, maxPrecompileMs: 0,
    prepare: vi.fn(),
    apply: vi.fn(doc => { rendered = doc.id; }),
    precompile: vi.fn(() => Promise.resolve()),
    reveal: vi.fn(),
    fail: vi.fn(),
  };
  const sw = createSceneSwitcher(hooks);
  return { env, store, sw, hooks, fade, calls, rendered: () => rendered };
}

describe('切景（1C）', () => {
  beforeEach(() => { vi.resetModules(); vi.unstubAllGlobals(); });

  it('activate 明确返回结果：成功 true，写入失败回滚并返回 false', async () => {
    const { env, store } = await setup();
    expect(store.activeId).toBe('classic');
    expect(store.activate('reef')).toBe(true);
    env.setFail(true);
    expect(store.activate('classic')).toBe(false);
    expect(store.activeId).toBe('reef');
    expect(store.activate('不存在')).toBe(false);
  });

  it('classic → reef 写入抛配额异常：保持原场景、撤遮罩、提示、不调用 then', async () => {
    const { env, store, sw, hooks, fade, rendered } = await setup();
    env.setFail(true);
    const then = vi.fn();
    const r = await sw.switchTo('reef', { then });
    expect(r).toBe('failed');
    expect(store.activeId).toBe('classic');
    expect(rendered()).toBe('classic');
    expect(hooks.apply).not.toHaveBeenCalled();
    expect(hooks.prepare).not.toHaveBeenCalled();
    expect(fade.show).toHaveBeenCalledTimes(1);
    expect(fade.hide).toHaveBeenCalledTimes(1);
    expect(hooks.fail).toHaveBeenCalledWith('reef', expect.anything());
    expect(hooks.reveal).not.toHaveBeenCalled();
    expect(then).not.toHaveBeenCalled();
    expect(sw.switching).toBe(false);
    env.setFail(false);                                     // 之后还能正常切
    expect(await sw.switchTo('reef', { then })).toBe('switched');
    expect(hooks.reveal).toHaveBeenCalledWith('reef', then);
  });

  it('apply 抛错：回到原场景并重新应用，失败可恢复', async () => {
    const { store, sw, hooks, rendered } = await setup();
    hooks.apply.mockImplementationOnce(() => { throw new Error('boom'); });
    const then = vi.fn();
    expect(await sw.switchTo('reef', { then })).toBe('failed');
    expect(store.activeId).toBe('classic');
    expect(rendered()).toBe('classic');
    expect(then).not.toHaveBeenCalled();
    expect(sw.switching).toBe(false);
  });

  it('成功切换：先遮罩后应用，预编译后揭幕并调用 then', async () => {
    const { store, sw, hooks, calls } = await setup();
    hooks.apply.mockImplementation(doc => { calls.push(`apply:${doc.id}`); });
    const then = vi.fn();
    expect(await sw.switchTo('reef', { then })).toBe('switched');
    expect(store.activeId).toBe('reef');
    expect(calls).toEqual(['show', 'apply:reef', 'hide']);
    expect(hooks.reveal).toHaveBeenCalledWith('reef', then);
  });

  it('切换进行中再次请求返回 busy；同场景直接 then', async () => {
    const { sw } = await setup();
    const p = sw.switchTo('reef');
    expect(await sw.switchTo('pond')).toBe('busy');
    await p;
    const then = vi.fn();
    expect(await sw.switchTo('reef', { then })).toBe('same');
    expect(then).toHaveBeenCalledTimes(1);
    expect(await sw.switchTo('不存在')).toBe('missing');
  });

  it('驱动同步抛出预编译错误也要揭幕，下一次切景不被锁死', async () => {
    const { sw, hooks, fade } = await setup();
    hooks.precompile.mockImplementationOnce(() => { throw new Error('编译失败'); });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await sw.switchTo('reef')).toBe('switched');
    expect(fade.hide).toHaveBeenCalledOnce();
    expect(sw.switching).toBe(false);
    expect(await sw.switchTo('pond')).toBe('switched');
  });
});
