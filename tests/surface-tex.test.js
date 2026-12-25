import { beforeEach, expect, it, vi } from 'vitest';

/** 假浏览器：记录原图请求、解码和 <img> 的次数。imgs 里的图由测试手动触发 load / error。
 * 首访小样（samples/）一律取不到，它的加载另由 tests/samples.test.js 覆盖 */
let log, imgs, bitmaps, reply, fetchTex;
class FakeImage {
  constructor(){ this.on={}; imgs.push(this); }
  addEventListener(k, f){ this.on[k]=f; }
  removeEventListener(k){ delete this.on[k]; }
  fire(k){ (this.on[k] ?? this[`on${k}`])?.call(this, {}); }
}
class FakeBitmap { width=2048; height=2048; close=vi.fn(); }
const settle=()=>new Promise(r=>setTimeout(r, 0));

beforeEach(() => {
  vi.resetModules();
  log=[]; imgs=[]; bitmaps=[]; reply=()=>({ ok:true, blob:async()=>'blob' });
  vi.stubGlobal('navigator', { userAgent:'Mozilla/5.0 Chrome/140.0 Safari/537.36' });
  vi.stubGlobal('Image', FakeImage);
  vi.stubGlobal('document', { createElementNS:()=>new FakeImage() });
  fetchTex=vi.fn(async (url, opt)=>{ log.push([url, opt]); return reply(url); });
  vi.stubGlobal('fetch', async (url, opt)=>url.startsWith('samples/') ? { ok:false, status:404 } : fetchTex(url, opt));
  vi.stubGlobal('createImageBitmap', vi.fn(async ()=>{ const b=new FakeBitmap(); bitmaps.push(b); return b; }));
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:x');
  vi.spyOn(URL, 'revokeObjectURL').mockReturnValue(undefined);
});
const load=async ()=>{
  const { surfacePair, onTexPair }=await import('../src/scenes/items/surface-tex.js');
  const p=surfacePair('r_x'), done=vi.fn(); onTexPair(p, done);
  return { p, done };
};

it('大贴图在后台解码：上传拿到的是 ImageBitmap，不是要在主线程解码的 <img>', async () => {
  const { p, done }=await load();
  await settle();
  expect(imgs.length).toBe(0);
  expect(log.map(l=>l[0])).toEqual(['tex/r_x.webp', 'tex/r_x_n.webp']);
  expect(log.every(l=>l[1].priority==='low')).toBe(true);   // 与 <img> 同级，慢网不和首帧抢带宽
  expect(createImageBitmap.mock.calls.map(c=>c[1])).toEqual(Array(2).fill({ imageOrientation:'flipY', premultiplyAlpha:'none', colorSpaceConversion:'none' }));
  expect(done).toHaveBeenCalledTimes(1);
  expect([p.loaded, p.failed]).toEqual([true, false]);
  for(const t of [p.map, p.nor]) expect([bitmaps.includes(t.image), t.flipY, t.version, t.anisotropy, t.wrapS, t.wrapT]).toEqual([true, false, 1, 8, 1000, 1000]);
  expect([p.map.colorSpace, p.nor.colorSpace]).toEqual(['srgb', '']);
});

it('albedo 与法线都到位才回调一次', async () => {
  let open;
  reply=url=>url.endsWith('_n.webp') ? new Promise(r=>{ open=()=>r({ ok:true, blob:async()=>'blob' }); }) : { ok:true, blob:async()=>'blob' };
  const { done }=await load();
  await settle(); expect(done).not.toHaveBeenCalled();
  open(); await settle(); expect(done).toHaveBeenCalledTimes(1);
});

it('传进显卡后换回压缩原图：放掉 16 MB 位图，上下文恢复时仍能重传', async () => {
  const { p }=await load();
  await settle();
  const t=p.map, bitmap=t.image;
  t.onUpdate(t);                                 // three 上传完的回调
  expect(bitmap.close).not.toHaveBeenCalled();   // 原图没就绪前不能放
  expect(t.image).toBe(bitmap);
  imgs[0].fire('load');
  expect(bitmap.close).toHaveBeenCalledTimes(1);
  expect([t.image, t.flipY, t.version]).toEqual([imgs[0], true, 1]);   // 版本不动，不触发重传
  expect(t.onUpdate).toBeNull();
  expect(fetchTex).toHaveBeenCalledTimes(2);        // 用手上的数据，不再走网络
});

it('原图换不回来就留着位图', async () => {
  const { p }=await load();
  await settle();
  const t=p.map, bitmap=t.image;
  t.onUpdate(t); imgs[0].fire('error');
  expect([t.image, t.flipY]).toEqual([bitmap, false]);
  expect(bitmap.close).not.toHaveBeenCalled();
});

const viaImg=async (ev='load')=>{
  const r=await load();
  await settle();
  expect(imgs.map(i=>i.src)).toEqual(['tex/r_x.webp', 'tex/r_x_n.webp']);
  imgs.forEach(i=>i.fire(ev));
  expect(r.done).toHaveBeenCalledTimes(1);
  expect(r.p.failed).toBe(ev==='error');
  return r;
};
it('不支持 createImageBitmap 时照旧用 <img>', async () => {
  vi.stubGlobal('createImageBitmap', undefined);
  const { p }=await viaImg();
  expect(fetchTex).not.toHaveBeenCalled();
  expect([p.map.image, p.map.flipY, p.map.version]).toEqual([imgs[0], true, 1]);
});
it.each([
  ['Safari 16', 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/16.6 Safari/605.1.15', false],
  ['Safari 17', 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15', true],
  ['Firefox 97', 'Mozilla/5.0 (Windows NT 10.0; rv:97.0) Gecko/20100101 Firefox/97.0', false],
  ['Firefox 98', 'Mozilla/5.0 (Windows NT 10.0; rv:98.0) Gecko/20100101 Firefox/98.0', true],
])('解码选项不可靠的旧浏览器走 <img>：%s', async (_, userAgent, ok) => {
  vi.stubGlobal('navigator', { userAgent });
  await load(); await settle();
  expect(imgs.length).toBe(ok ? 0 : 2);
});
it('解码失败时退回 <img>', async () => {
  createImageBitmap.mockRejectedValue(new Error('内存不足'));
  await viaImg();
});
it.each([['断网', ()=>{ throw new TypeError('断网'); }], ['404', ()=>({ ok:false, blob:async()=>'html' })]])('%s：退回 <img> 仍失败就标记 failed 并通知', async (_, r) => {
  reply=r;
  await viaImg('error');
});
it('回调抛错不会被当成加载失败再下载一遍', async () => {
  const { surfacePair, onTexPair }=await import('../src/scenes/items/surface-tex.js');
  const errs=[], keep=e=>errs.push(e.message); process.on('unhandledRejection', keep);
  onTexPair(surfacePair('r_x'), ()=>{ throw new Error('监听者'); });
  await settle(); await settle();
  process.off('unhandledRejection', keep);
  expect(errs).toEqual(['监听者']);
  expect(imgs.length).toBe(0);
});
