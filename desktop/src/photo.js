/* 拍照：时间停住，按 4K 重画一张再存。平时的画面靠前后几十帧累积才干净，换尺寸后要先重新积够 */
const WIDE = 3840, FRAMES = 40;
const pad = v => String(v).padStart(2, '0');
/** 文件名：缸名加时间，冒号在 Windows 文件名里不能用 @param {string} name @param {Date} at */
export const photoName = (name, at) => `${name} ${at.getFullYear()}-${pad(at.getMonth()+1)}-${pad(at.getDate())} ${pad(at.getHours())}.${pad(at.getMinutes())}.${pad(at.getSeconds())}.png`;
/** 放大到几倍：宽不到 4K 的补到 4K，已经够的不动。单边不超过显卡允许的贴图尺寸 @param {number} w @param {number} h @param {number} max */
export const photoScale = (w, h, max) => Math.max(1, Math.min(WIDE/w, max/w, max/h));

/** @param {{ renderer:any, pipe:any, fish:any, feed:any, clock:{ t:number, hold?:boolean }, name:string }} o clock.hold 为真时主循环不走 */
export function createPhoto({ renderer, pipe, fish, feed, clock, name }){
  const dom = /** @type {HTMLCanvasElement} */ (renderer.domElement), device = () => renderer.backend.device;
  let busy = false;
  /** 画一张并交给浏览器保存，返回文件名 @returns {Promise<string|null>} 正在拍时返回 null */
  async function shoot(){
    if(busy) return null; busy = clock.hold = true; const ratio = renderer.getPixelRatio(), k = photoScale(dom.width, dom.height, device().limits.maxTextureDimension2D);
    try {
      fish.hold(); feed.update(0, clock.t); if(k>1) renderer.setPixelRatio(ratio*k);
      let shot = /** @type {Promise<Blob|null>|null} */ (null);
      for(let i=0;i<FRAMES;i++){
        pipe.glass.set([], {}); pipe.render(clock.t);
        if(i===FRAMES-1) shot = new Promise(done=>dom.toBlob(done, 'image/png'));                          // 画布的内容只在画完的这一刻读得到
        if(i%8===7) await device().queue.onSubmittedWorkDone();
      }
      const blob = await shot; if(!blob) throw new Error('画布读不出来');
      const file = photoName(name, new Date()), url = URL.createObjectURL(blob), a = document.createElement('a'); a.href = url; a.download = file; a.click(); setTimeout(()=>URL.revokeObjectURL(url), 30000);
      return file;
    } finally { if(k>1) renderer.setPixelRatio(ratio); pipe.cut(); clock.last = performance.now(); clock.hold = busy = false; }
  }
  return { shoot, get busy(){ return busy; } };
}
