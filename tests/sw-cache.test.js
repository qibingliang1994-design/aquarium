import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { setTimeout as watchdog, clearTimeout as cancelWatchdog } from 'node:timers';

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
    await Promise.all(Array.from({length:125}, (_,i) =>
      fire(on.fetch, { request:{ method:'GET', url:SCOPE+i+'.glb' } })));
    const keys = [...caches.all.values()][0];
    expect(keys.size).toBe(120);
    expect(keys.has(SCOPE+'0.glb')).toBe(false);
    expect(keys.has(SCOPE+'124.glb')).toBe(true);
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

// 连得上但不回话（地铁、电梯、强制门户）：fetch 既不成功也不失败，只有时限能救
describe('Service Worker 遇到不回话的网络', () => {
  // 直接执行发布版的 1.2 秒导航和 3 秒断流判定，虚拟时钟按到期次序前进。
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'] });
    vi.setTimerTickMode('nextTimerAsync');
  });
  afterEach(() => vi.useRealTimers());

  const sha = body => createHash('sha256').update(body).digest('hex');
  const mediaId = media => 'media-' + sha(JSON.stringify(media));
  const page = (v, media = MEDIA) => `<meta name="aquarium-build" content="build-${v}"/><meta name="aquarium-media" content="${mediaId(media)}"/>首页${v}`;
  const buildOf = (v, media) => ({ entries:[`app-${v}.js`], media:Object.keys(media), id:'build-' + v, mediaId:mediaId(media),
    sums:Object.fromEntries(Object.entries(media).map(([f, body]) => [f, sha(body)])) });
  const siteOf = (v, media) => ({ '':page(v, media), [`app-${v}.js`]:'js' + v, 'manifest.webmanifest':'{}', ...media });

  /** 存真实 Response 的 CacheStorage，下载走传入的 fetch */
  function realCaches(net) {
    const all = new Map();
    const href = r => new URL(typeof r === 'string' ? r : r.url, SCOPE).href;
    const cacheOf = m => ({
      match: async r => m.get(href(r))?.clone(),
      put: async (r, res) => {
        const body = await res.arrayBuffer();
        m.set(href(r), new Response(body, { headers:{ 'content-length':String(body.byteLength) } }));
      },
      async add(f) { const res = await net.fetch(href(f)); if (!res.ok) throw Error('404'); await this.put(f, res); },
      async addAll(files) { for (const f of files) await this.add(f); },
      keys: async () => [...m.keys()].map(url => ({ url })),
      delete: async r => m.delete(href(r)),
    });
    return { all, api:{
      keys: async () => [...all.keys()],
      open: async name => { if (!all.has(name)) all.set(name, new Map()); return cacheOf(all.get(name)); },
      delete: async name => all.delete(name),
    } };
  }

  /** 可切换的网络：site 是当前部署的文件，how(file) 决定每个文件怎么回 */
  function makeNet(site) {
    const net = { site, log:[], how:() => 'ok', gap:300,
      fetch: (req, init) => {
        const file = (typeof req === 'string' ? new URL(req, SCOPE).href : req.url).slice(SCOPE.length);
        net.log.push(file);
        const how = net.how(file), body = net.site[file];
        return new Promise((resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(Error('abort')));
          if (how === 'offline') { reject(Error('offline')); return; }
          if (how === 'hang') return;
          if (body === undefined) { resolve(new Response('', { status:404 })); return; }
          if (how === 'ok') { resolve(new Response(body)); return; }
          const bytes = new TextEncoder().encode(body);          // stall：给一半就停；slow：逐字节但不断流
          resolve(new Response(new ReadableStream({ async start(c) {
            init?.signal?.addEventListener('abort', () => c.error(Error('abort')));
            if (how === 'stall') { c.enqueue(bytes.slice(0, bytes.length >> 1)); return; }
            for (const b of bytes) { await new Promise(r => setTimeout(r, net.gap)); c.enqueue(Uint8Array.of(b)); }
            c.close();
          } })));
        });
      } };
    return net;
  }

  const load = (caches, net, build) => {
    const on = {};
    const self = { addEventListener:(t, fn) => { on[t] = fn; }, skipWaiting:async () => {},
      clients:{ claim:async () => {} }, registration:{ scope:SCOPE } };
    new Function('self', 'caches', 'location', 'fetch', 'Response',
      SRC.replace('/* build */ { entries:[], media:[] }', JSON.stringify(build)))(
      self, caches.api, new URL(SCOPE), (...a) => (net.queue ?? net.fetch)(...a), Response);
    return on;
  };
  const open = async (on, id = 'p1') => (await within(fire(on.fetch,
    { resultingClientId:id, clientId:'', request:{ method:'GET', url:SCOPE, mode:'navigate' } }))).text();
  const get = async (on, file, id = 'p1') => (await within(fire(on.fetch,
    { clientId:id, request:{ method:'GET', url:SCOPE + file, mode:'cors' } }))).text();
  // 真时钟只兜住永不结束的请求，不能让虚拟时间跳过原生流和摘要计算。
  const within = (p, ms = 2000) => {
    let t;
    return Promise.race([p, new Promise((_, no) => { t = watchdog(no, ms, Error('一直没有结果')); })]).finally(() => cancelWatchdog(t));
  };
  const MEDIA = { 'fish.glb':'鱼一', 'tex/sand.webp':'沙一' };
  async function installed() {
    const net = makeNet(siteOf('A', MEDIA)), caches = realCaches(net), build = buildOf('A', MEDIA);
    const on = load(caches, net, build);
    await fire(on.install);
    await fire(on.activate);
    net.log.length = 0;
    return { net, caches, build, on };
  }

  for (const how of ['hang', 'stall', 'offline']) {
    it(`回访时网络 ${how}：首页、主包、模型都从已装好的版本打开`, async () => {
      const { net, on } = await installed();
      net.how = () => how;
      const start = Date.now();
      expect(await open(on)).toBe(page('A'));
      expect(Date.now() - start).toBe(how === 'offline' ? 0 : 1200);
      expect(await get(on, 'app-A.js')).toBe('jsA');
      expect(await get(on, 'fish.glb')).toBe('鱼一');
      expect(net.log).toEqual(['']);                      // 除了首页，不再等网络
    });
  }

  it('worker 重启后认不出页面，媒体停住仍回退缓存', async () => {
    const { net, caches, build } = await installed();
    for (const how of ['hang', 'stall']) {
      net.how = () => how;
      const start = Date.now();
      expect(await get(load(caches, net, build), 'fish.glb', '旧页面')).toBe('鱼一');
      // 断流满 3 秒后，最迟在下一次轮询时返回。
      const elapsed = Date.now() - start;
      expect(elapsed).toBeGreaterThanOrEqual(3000);
      expect(elapsed).toBeLessThanOrEqual(3300);
    }
  });

  it('没有缓存可退时，慢但在动的首页和模型都等到下完', async () => {
    const { net, caches, on } = await installed();
    for (const m of caches.all.values()) m.clear();
    net.how = () => 'slow';
    net.site[''] = '首页'.repeat(5);
    net.site['big.glb'] = 'x'.repeat(30);
    const [html, glb] = await Promise.all([open(on), get(on, 'big.glb')]);
    expect(html).toBe('首页'.repeat(5));
    expect(glb).toBe('x'.repeat(30));                     // 30 × 300 ms，超过两个时限
  });

  it('有缓存但网络只是慢：排在后面、久等没动静的请求不误判成停住', async () => {
    const { net, on } = await installed();
    net.site = siteOf('B', { 'fish.glb':'y'.repeat(20), 'tex/sand.webp':'沙二' });
    expect(await open(on)).toBe(net.site['']);
    // 只有一条连接：鱼下完（6 秒，两倍时限）才轮到沙子
    const direct = net.fetch;
    let line = Promise.resolve();
    net.how = () => 'slow';
    net.queue = (req, init) => {
      const turn = line.then(() => direct(req, init));
      line = turn.then(res => res.clone().text());
      return turn;
    };
    const [fish, sand] = await Promise.all([get(on, 'fish.glb'), get(on, 'tex/sand.webp')]);
    expect(fish).toBe('y'.repeat(20));
    expect(sand).toBe('沙二');
  });

  it('部署新版后：旧 worker 给出新首页、新主包、新模型，但都不写进旧版缓存', async () => {
    const { net, caches, on } = await installed();
    net.site = siteOf('B', { ...MEDIA, 'fish.glb':'鱼二' });
    expect(await open(on)).toBe(net.site['']);
    expect(await get(on, 'app-B.js')).toBe('jsB');
    expect(await get(on, 'fish.glb')).toBe('鱼二');
    net.how = () => 'offline';
    expect(await open(on, 'p2')).toBe(page('A'));
    expect(await get(on, 'fish.glb', 'p2')).toBe('鱼一');
    expect(caches.all.size).toBe(1);
  });

  it('只改代码的部署：新首页、新主包走网络，模型不重复下载', async () => {
    const { net, on } = await installed();
    net.site = siteOf('B', MEDIA);
    expect(await open(on)).toBe(page('B'));
    expect(await get(on, 'app-B.js')).toBe('jsB');
    expect(await get(on, 'fish.glb')).toBe('鱼一');
    expect(net.log).toEqual(['', 'app-B.js']);
  });

  it('装新版时没变的媒体从旧缓存搬，只下载变了的；装好后回访拿到新内容', async () => {
    const { net, caches } = await installed();
    const media = { ...MEDIA, 'fish.glb':'鱼二' };
    net.site = siteOf('B', media);
    const b = load(caches, net, buildOf('B', media));
    await fire(b.install);
    expect(net.log).toContain('fish.glb');
    expect(net.log).not.toContain('tex/sand.webp');
    await fire(b.activate);
    expect(caches.all.size).toBe(1);
    net.how = () => 'hang';
    expect(await open(b)).toBe(net.site['']);
    expect(await get(b, 'fish.glb')).toBe('鱼二');
    expect(await get(b, 'tex/sand.webp')).toBe('沙一');
  });

  it('安装时浏览器缓存还给旧文件：绕开它重取，仍不对就不收', async () => {
    const media = { 'fish.glb':'鱼二', 'tex/sand.webp':'沙二' };
    const net = makeNet(siteOf('B', media)), stale = siteOf('A', MEDIA), caches = realCaches(net);
    const real = net.fetch;
    net.fetch = (req, init) => {
      const file = new URL(req, SCOPE).href.slice(SCOPE.length);
      if (init?.cache !== 'reload' && stale[file] && file !== 'manifest.webmanifest') return Promise.resolve(new Response(stale[file]));
      if (file === 'tex/sand.webp') return Promise.resolve(new Response('还是旧的'));
      return real(req, init);
    };
    const b = load(caches, net, buildOf('B', media));
    await fire(b.install);
    const saved = [...caches.all.values()][0];
    expect(await saved.get(SCOPE).clone().text()).toBe(net.site['']);
    expect(await saved.get(SCOPE + 'fish.glb').clone().text()).toBe('鱼二');
    expect(saved.has(SCOPE + 'tex/sand.webp')).toBe(false);
  });

  it('缓存存储读不了时照常走网络', async () => {
    const { net, caches, on } = await installed();
    caches.api.open = async () => { throw Error('存储损坏'); };
    expect(await open(on)).toBe(page('A'));
    expect(await get(on, 'fish.glb')).toBe('鱼一');
    expect(net.log).toContain('fish.glb');
  });
});
