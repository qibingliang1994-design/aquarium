/* ================================================================
 * Service Worker：离线可玩
 * - 页面导航用网络优先，离线首页与主包只在安装时整组写入
 * - 模型与贴图：网络优先，失败再回退缓存（大文件不占着旧版本不放）
 * - 带哈希的脚本和样式直接读本次构建的缓存，图标等资源后台更新
 * - 运行时缓存有条数和体积上限，启动文件不参与淘汰
 * 仅在生产构建注册（main.js 里以 import.meta.env.PROD 判断），dev 不介入
 * ================================================================ */
const VERSION = 'v2.4.0';
/* 缓存归属：名字带上本安装的作用域（同源下可能部署着别的应用或另一份水族箱），
 * activate 只清理同前缀的旧版本；读取一律只查自己的缓存，不用全局 caches.match */
const OWNER = `aquarium:${self.registration?.scope ?? location.href}:`;
const BUILD = /* build */ { entries:[], media:[] };
const CACHE = OWNER + VERSION + ':' + (BUILD.html ?? '') + ':' + BUILD.entries.join(',');
/** 引入作用域前的旧缓存名（aquarium-v2.x.y）：无法区分归属，沿用旧版行为清掉 */
const LEGACY = /^aquarium-v\d/;
/** @param {RequestInfo} req */
const matchOwn = async req => (await caches.open(CACHE)).match(req);
const PRECACHE = ['./', './manifest.webmanifest', ...BUILD.entries];
const shell = new Set(PRECACHE.map(f => new URL(f, self.registration.scope).href));
const MAX_ENTRIES = 80;
const MAX_BYTES = 64 * 1024 * 1024;   // 要装得下整份构建产物（v2.4.0 约 35 MB），否则先淘汰的是最早写入的脚本，离线打不开

function isHeavy(/** @type {URL} */ url){
  return /\.(glb|gltf|webp|png|jpe?g|ktx2)(\?|$)/i.test(url.pathname);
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

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PRECACHE);   // 缺主包时不接管，保留上一个可离线使用的版本
    // 限制大文件的并行读取数，给首帧留出网络和解码空间。单个模型缺失仍可回退。
    for (let i = 0; i < BUILD.media.length; i += 4) {
      await Promise.allSettled(BUILD.media.slice(i, i + 4).map(file => cache.add(file)));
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
    e.respondWith((async () => {
      try {
        // 新首页可能引用尚未部署完的新主包，当前 worker 不能把它写进旧版缓存。
        return await fetch(req);
      } catch (err) {
        return (await matchOwn('./')) ?? Response.error();
      }
    })());
    return;
  }

  // 模型 / 贴图：网络优先，离线才用缓存。成功后计入容量上限
  if (isHeavy(url)) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res && res.ok) {
          e.waitUntil(save(req, res.clone()));
        }
        return res;
      } catch (err) {
        return (await matchOwn(req)) ?? Response.error();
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
