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
      addAll: async files => {
        if (files.includes('missing.js')) throw Error('404');
        for (const f of files) m.set(keyOf(f), f);
      },
      add: async f => { if (f === 'missing.webp') throw Error('404'); m.set(keyOf(f), f); },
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

function loadSW(caches, fetchImpl, build) {
  const listeners = {};
  const self = {
    addEventListener: (t, fn) => { listeners[t] = fn; },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    registration: { scope: SCOPE },
  };
  const source = build ? SRC.replace('/* build */ { entries:[], media:[] }', JSON.stringify(build)) : SRC;
  new Function('self', 'caches', 'location', 'fetch', 'Response', source)(
    self, caches.api, new URL(SCOPE), fetchImpl, { error: () => ({ error: true }) });
  return listeners;
}

async function fire(listener, extra = {}) {
  const pending = [];
  let response;
  listener({ waitUntil: p => pending.push(p), respondWith: p => { response = p; }, ...extra });
  const result = await response;
  await Promise.all(pending);
  return result;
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
    for (const [name, cache] of caches.all) if (name.startsWith('aquarium:')) cache.delete(SCOPE);
    const res = await fire(on.fetch, { request: { method: 'GET', url, mode: 'no-cors' } });
    expect(res).toEqual({ error: true });
    const nav = await fire(on.fetch, { request: { method: 'GET', url: SCOPE, mode: 'navigate' } });
    expect(nav).toEqual({ error: true });
  });

  it('首次安装就能离线读主包与模型，单个贴图 404 和后续错误导航不破坏入口', async () => {
    const caches = makeCaches({});
    const build = { entries:['assets/app.js', 'assets/app.css'], media:['missing.webp', 'fish.glb'] };
    const on = loadSW(caches, async () => { throw Error('offline'); }, build);
    await fire(on.install);
    const get = (file, listener = on.fetch) => fire(listener, {
      request:{ method:'GET', url:SCOPE+file, mode:file ? 'no-cors' : 'navigate' },
    });
    await get('', loadSW(caches, async () => ({ ok:false, clone:()=>({ body:'404' }) }), build).fetch);
    for (const file of [...build.entries, 'fish.glb', '']) {
      expect((await get(file)).body).toBe(file || './');
    }
  });

  it('并发更新超出条数上限，最老的非启动文件先淘汰', async () => {
    const caches = makeCaches({});
    const on = loadSW(caches, async req => ({ ok:true, clone:()=>({ body:req.url, headers:new Map() }) }),
      { entries:['app.js'], media:[] });
    await fire(on.install);
    await Promise.all(Array.from({length:85}, (_,i) =>
      fire(on.fetch, { request:{ method:'GET', url:SCOPE+i+'.glb' } })));
    const keys = [...caches.all.values()][0];
    expect(keys.size).toBe(80);
    expect(keys.has(SCOPE+'0.glb')).toBe(false);
    expect(keys.has(SCOPE+'84.glb')).toBe(true);
    expect(keys.has(SCOPE+'app.js')).toBe(true);
  });

  it('新首页上线但新主包安装失败，旧缓存仍能离线启动', async () => {
    const caches = makeCaches({});
    let online = true;
    const fetch = async () => {
      if (!online) throw Error('offline');
      return { ok:true, body:'B', clone:()=>({ body:'B', headers:new Map() }) };
    };
    const a = loadSW(caches, fetch, { entries:['a.js'], media:[] });
    await fire(a.install);
    const navigate = () => fire(a.fetch, { request:{ method:'GET', url:SCOPE, mode:'navigate' } });
    expect((await navigate()).body).toBe('B');
    const b = loadSW(caches, fetch, { entries:['missing.js'], media:[] });
    await expect(fire(b.install)).rejects.toThrow('404');
    online = false;
    expect((await navigate()).body).toBe('./');
    expect((await fire(a.fetch, { request:{ method:'GET', url:SCOPE+'a.js' } })).body).toBe('a.js');
  });
});
