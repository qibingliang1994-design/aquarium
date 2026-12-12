import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

// 阶段 1D：Service Worker 只管理本安装（同源同路径）拥有的缓存

const SRC = readFileSync(new URL('../public/sw.js', import.meta.url), 'utf8');
const SCOPE = 'https://u.github.io/aquarium/';

/** 内存版 CacheStorage：每个 Cache 是 Map<url, body> */
function makeCaches(initial) {
  const all = new Map(Object.entries(initial).map(([name, entries]) => [name, new Map(Object.entries(entries))]));
  const cacheOf = name => {
    if (!all.has(name)) all.set(name, new Map());
    const m = all.get(name);
    const keyOf = r => (typeof r === 'string' ? new URL(r, SCOPE).href : r.url);
    return {
      match: async r => (m.has(keyOf(r)) ? { body: m.get(keyOf(r)), headers: new Map() } : undefined),
      put: async (r, res) => { m.set(keyOf(r), res.body); },
      addAll: async () => {},
      keys: async () => [...m.keys()].map(url => ({ url })),
      delete: async r => m.delete(keyOf(r)),
    };
  };
  return {
    all,
    api: {
      keys: async () => [...all.keys()],
      open: async name => cacheOf(name),
      delete: async name => all.delete(name),
      match: async r => {                                  // 全局 match 会跨所有缓存查找——sw 不应依赖它
        for (const name of all.keys()) { const hit = await cacheOf(name).match(r); if (hit) return hit; }
        return undefined;
      },
    },
  };
}

function loadSW(caches, fetchImpl) {
  const listeners = {};
  const self = {
    addEventListener: (t, fn) => { listeners[t] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    registration: { scope: SCOPE },
  };
  new Function('self', 'caches', 'location', 'fetch', 'Response', SRC)(
    self, caches.api, new URL(SCOPE), fetchImpl, { error: () => ({ error: true }) });
  return listeners;
}

async function fire(listener, extra = {}) {
  const pending = [];
  let response;
  listener({ waitUntil: p => pending.push(p), respondWith: p => { response = p; }, ...extra });
  await Promise.all(pending);
  return response && (await response);
}

describe('Service Worker 缓存归属（1D）', () => {
  it('activate 只删本安装的旧缓存，其他应用与同源其他路径的缓存保留', async () => {
    const caches = makeCaches({
      'other-app': {},
      'workbox-precache-v2': {},
      'aquarium-v2.2.4': {},                                         // 旧版（未带作用域）
      'aquarium:https://u.github.io/aquarium/:v2.2.9': {},            // 本安装旧版
      'aquarium:https://u.github.io/aquarium-dev/:v2.2.9': {},        // 同源不同路径的另一份安装
    });
    const on = loadSW(caches, async () => { throw new Error('offline'); });
    await fire(on.install);
    await fire(on.activate);
    const names = [...caches.all.keys()].sort();
    expect(names).toContain('other-app');
    expect(names).toContain('workbox-precache-v2');
    expect(names).toContain('aquarium:https://u.github.io/aquarium-dev/:v2.2.9');
    expect(names).not.toContain('aquarium-v2.2.4');
    expect(names).not.toContain('aquarium:https://u.github.io/aquarium/:v2.2.9');
    expect(names.filter(n => n.startsWith('aquarium:https://u.github.io/aquarium/:'))).toHaveLength(1);
  });

  it('离线时只从自己的缓存读取，不会拿到其他应用的同名资源', async () => {
    const url = 'https://u.github.io/aquarium/assets/app.js';
    const caches = makeCaches({ 'other-app': { [url]: 'evil' } });
    const on = loadSW(caches, async () => { throw new Error('offline'); });
    await fire(on.install);                                // 不跑 activate：读取隔离不能依赖清缓存
    const res = await fire(on.fetch, { request: { method: 'GET', url, mode: 'no-cors' } });
    expect(res).toEqual({ error: true });
    const nav = await fire(on.fetch, { request: { method: 'GET', url: SCOPE, mode: 'navigate' } });
    expect(nav).toEqual({ error: true });
  });
});
