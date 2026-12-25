/* ================================================================
 * Service Worker：离线可玩
 * - 页面导航用网络优先，但限时：连得上却不回话时改用已装好的首页。离线首页与主包只在安装时整组写入
 * - 模型与贴图：页面要的媒体与本 worker 装的是同一组时直接读缓存（内容按摘要核对过）；
 *   其余页面（刚部署了新媒体等）网络优先，失败或停住再回退缓存
 * - 带哈希的脚本和样式直接读本次构建的缓存，图标等资源后台更新
 * - 运行时缓存有条数和体积上限，启动文件不参与淘汰
 * 仅在生产构建注册（main.js 里以 import.meta.env.PROD 判断），dev 不介入
 * ================================================================ */
const VERSION = 'v2.4.0';
/* 缓存归属：名字带上本安装的作用域（同源下可能部署着别的应用或另一份水族箱），
 * activate 只清理同前缀的旧版本；读取一律只查自己的缓存，不用全局 caches.match */
const OWNER = `aquarium:${self.registration?.scope ?? location.href}:`;
const BUILD = /* build */ { entries:[], media:[] };
const CACHE = OWNER + VERSION + ':' + (BUILD.id ?? '') + ':' + BUILD.entries.join(',');
/** 引入作用域前的旧缓存名（aquarium-v2.x.y）：无法区分归属，沿用旧版行为清掉 */
const LEGACY = /^aquarium-v\d/;
/** @param {RequestInfo} req */
const matchOwn = async req => {
  try { return await (await caches.open(CACHE)).match(req); }
  catch (err) { return undefined; }   // 存储不可用时照常走网络
};
const PRECACHE = ['./', './manifest.webmanifest', ...BUILD.entries];
const shell = new Set(PRECACHE.map(f => new URL(f, self.registration.scope).href));
const MAX_ENTRIES = 120;
const MAX_BYTES = 64 * 1024 * 1024;   // 要装得下整份构建产物（v2.4.0 约 35 MB），否则先淘汰的是最早写入的脚本，离线打不开

const NAV_WAIT = 1200;     // 首页连同正文的总时限：正常网络远用不完，超时就先开已装好的版本，新版由 sw.js 更新带来
const MEDIA_STALL = 3000;  // 所有媒体下载都没有进展多久算停住；还在动的慢速下载不受限
const HOME = new URL('./', self.registration.scope).pathname;
/** 本次构建的媒体摘要：绝对地址 → SHA-256。列在这里的文件，自己缓存里的内容必与摘要一致 */
const sums = new Map(Object.entries(BUILD.sums ?? {}).map(([f, h]) => [new URL(f, self.registration.scope).href, h]));
/** 所用媒体与本 worker 装的是同一组的页面；只改了代码的新版首页也算。只在内存里：worker 重启后认不出的页面按网络优先处理 */
const ownPages = new Set();

async function digest(/** @type {Response} */ res){
  const hash = await crypto.subtle.digest('SHA-256', await res.arrayBuffer());
  return [...new Uint8Array(hash)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// 同一主机的连接数有限，后面的请求会排队。按“全体有没有进展”判断，排队的请求不会被误判成停住。
let lastByte = 0;
/** 收全正文（没有流式正文就当已收全） @param {Response} res @param {Uint8Array[]} [chunks] */
async function drain(res, chunks){
  lastByte = Date.now();
  const reader = res.body?.getReader?.();
  if (!reader) return;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    lastByte = Date.now();
    chunks?.push(value);
  }
}

/** 媒体下载：收全后才交给页面，半途停住也来得及换成缓存。limited 为假（没有缓存可退）时一直等 */
async function pull(/** @type {Request} */ req, /** @type {boolean} */ limited){
  const ctl = new AbortController(), t0 = Date.now();
  const timer = limited && setInterval(() => {
    if (Date.now() - Math.max(t0, lastByte) > MEDIA_STALL) ctl.abort();
  }, MEDIA_STALL / 10);
  try {
    const res = await fetch(req, { signal:ctl.signal });
    await drain(res.clone());
    return res;
  } finally { clearInterval(timer); }
}

async function home(/** @type {FetchEvent} */ e){
  const own = () => { if (e.resultingClientId) ownPages.add(e.resultingClientId); };
  const online = (async () => {
    // 新首页可能引用尚未部署完的新主包，当前 worker 不能把它写进旧版缓存。
    const res = await fetch(e.request);
    if (!res.ok || !BUILD.mediaId) return { res };
    const chunks = [];
    await drain(res.clone(), chunks);
    return { res, same:(await new Blob(chunks).text()).includes(BUILD.mediaId) };
  })();
  online.catch(() => {});   // 下面查缓存期间就失败时，不算未处理的异常
  const cached = await matchOwn('./');
  let timer;
  const late = new Promise((_, no) => { if (cached) timer = setTimeout(no, NAV_WAIT, Error('timeout')); });
  try {
    const { res, same } = await Promise.race([online, late]);
    if (same) own();
    return res;
  } catch (err) {
    if (cached) own();
    return cached ?? Response.error();
  } finally { clearTimeout(timer); }
}

function isHeavy(/** @type {URL} */ url){
  return /\.(glb|gltf|bin|webp|png|jpe?g|ktx2)(\?|$)/i.test(url.pathname);
}

function weightOf(/** @type {Response} */ res){
  const n = Number(res.headers.get('content-length'));
  return Number.isFinite(n) && n > 0 ? n : 256 * 1024;
}

function isPinned(/** @type {Request} */ req){
  const path = new URL(req.url).pathname;
  return shell.has(req.url) || path.endsWith('/index.html');
}

// 同一批模型可能同时到达。串行记账，worker 重启后只盘点一次，避免每写 1 个文件就读回整缸。
let writes = Promise.resolve();
let sizes;
function save(req, res){
  writes = writes.then(async () => {
    const cache = await caches.open(CACHE);
    if (!sizes) {
      const keys = await cache.keys();
      sizes = new Map(await Promise.all(keys.map(async k => {
        const hit = await cache.match(k);
        return [k.url, hit ? weightOf(hit) : 0];
      })));
    }
    // 新版已部署、旧 worker 还在时，下到的可能是新文件，不能混进旧版缓存
    const sum = sums.get(req.url);
    if (sum && await digest(res.clone()) !== sum) return;
    await cache.put(req, res);
    sizes.delete(req.url);
    sizes.set(req.url, weightOf(res));
    let bytes = 0;
    for (const n of sizes.values()) bytes += n;
    for (const [url, n] of sizes) {
      if (sizes.size <= MAX_ENTRIES && bytes <= MAX_BYTES) break;
      if (isPinned({ url })) continue;
      await cache.delete(url);
      sizes.delete(url);
      bytes -= n;
    }
  }).catch(() => { sizes = undefined; });   // 缓存空间不足仍返回网络结果，下次从磁盘重新盘点
  return writes;
}

/** 安装时取一份媒体：上一版缓存里内容相同的直接搬，不重新下载 */
async function addMedia(cache, file, old){
  const url = new URL(file, self.registration.scope).href, sum = sums.get(url);
  if (!sum) return cache.add(file);
  for (const prev of old) {
    const hit = await prev.match(url);
    if (hit && await digest(hit.clone()) === sum) return cache.put(url, hit);
  }
  // 先用浏览器缓存（页面多半刚下过），内容不对再绕开它重取
  for (const mode of ['default', 'reload']) {
    const res = await fetch(url, { cache:mode });
    if (res.ok && await digest(res.clone()) === sum) return cache.put(url, res);
  }
  throw Error('媒体与本次构建不符：' + file);
}

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PRECACHE);   // 缺主包时不接管，保留上一个可离线使用的版本
    // 浏览器缓存里可能还是上一版首页，它引用的主包不在这份缓存里
    if (BUILD.id && !(await (await cache.match('./')).text()).includes(BUILD.id)) {
      const res = await fetch('./', { cache:'reload' });
      if (!res.ok || !(await res.clone().text()).includes(BUILD.id)) throw Error('首页与本次构建不符');
      await cache.put('./', res);
    }
    const names = (await caches.keys()).filter(key => key !== CACHE && key.startsWith(OWNER));
    const old = await Promise.all(names.map(key => caches.open(key)));
    // 限制大文件的并行读取数，给首帧留出网络和解码空间。单个模型缺失仍可回退。
    for (let i = 0; i < BUILD.media.length; i += 4) {
      await Promise.allSettled(BUILD.media.slice(i, i + 4).map(file => addMedia(cache, file, old)));
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()){
      if (key !== CACHE && (key.startsWith(OWNER) || LEGACY.test(key))) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  if (req.mode === 'navigate') {
    if (url.pathname === HOME || url.pathname === HOME + 'index.html') { e.respondWith(home(e)); return; }
    e.respondWith((async () => {
      try {
        return await fetch(req);
      } catch (err) {
        return (await matchOwn('./')) ?? Response.error();
      }
    })());
    return;
  }

  // 模型 / 贴图：成功后计入容量上限
  if (isHeavy(url)) {
    e.respondWith((async () => {
      const cached = await matchOwn(req);
      if (cached && sums.has(req.url) && ownPages.has(e.clientId)) return cached;
      try {
        const res = await pull(req, !!cached);
        if (res && res.ok) {
          e.waitUntil(save(req, res.clone()));
        }
        return res;
      } catch (err) {
        return cached ?? (await matchOwn(req)) ?? Response.error();
      }
    })());
    return;
  }

  e.respondWith((async () => {
    const cached = await matchOwn(req);
    if (cached) {
      if (shell.has(req.url)) return cached;
      e.waitUntil(fetch(req).then(async res => {
        if (res && res.ok) await save(req, res);
      }).catch(() => {}));
      return cached;
    }
    try {
      const res = await fetch(req);
      if (res && res.ok) e.waitUntil(save(req, res.clone()));
      return res;
    } catch (err) {
      return Response.error();
    }
  })());
});
