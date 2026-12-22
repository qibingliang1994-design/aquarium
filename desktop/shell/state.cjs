/* 上次看的缸、窗口大小和位置、是否全屏。只存这几样，造景和灯光在页面自己的存档里 */
const fs = require('node:fs');

const LEAST = [800, 450], num = v => typeof v==='number' && Number.isFinite(v);

/** 从页面地址取缸名。地址里别的参数是调试用的，不带到下次 @param {string} url @returns {string | null} */
function sceneOf(url){
  try { const id = new URL(url).searchParams.get('scene'); return id && /^\w{1,32}$/.test(id) ? id : null; } catch { return null; }
}

/** 清洗存档。窗口落在已经拔掉的显示器上时只留大小，位置交给系统
 * @param {any} raw @param {{x:number,y:number,width:number,height:number}[]} screens 各显示器的工作区 */
function clean(raw, screens){
  const o = raw && typeof raw==='object' ? raw : {}, b = o.bounds, out = /** @type {any} */ ({ scene:typeof o.scene==='string' && /^\w{1,32}$/.test(o.scene) ? o.scene : null, full:o.full===true, max:o.max===true, bounds:null });
  if(!b || !num(b.width) || !num(b.height) || b.width<LEAST[0] || b.height<LEAST[1]) return out;
  const w = Math.max(...screens.map(s=>s.width)), h = Math.max(...screens.map(s=>s.height));
  out.bounds = { width:Math.round(Math.min(b.width, w)), height:Math.round(Math.min(b.height, h)) };
  // 标题栏至少露出 120 像素才拖得回来
  const seen = num(b.x) && num(b.y) && screens.some(s=>b.x+b.width>s.x+120 && b.x<s.x+s.width-120 && b.y>=s.y-8 && b.y<s.y+s.height-40);
  if(seen){ out.bounds.x = Math.round(b.x); out.bounds.y = Math.round(b.y); }
  return out;
}

/** @param {string} file */
function read(file){ try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }          // 没有或写坏了都当第一次打开
/** 先写旁边再换名，断电不会留下半个文件 @param {string} file @param {any} data */
function write(file, data){
  try { fs.writeFileSync(`${file}.tmp`, JSON.stringify(data)); fs.renameSync(`${file}.tmp`, file); return true; } catch(e){ console.error('没能记住窗口状态', e); return false; }
}

module.exports = { sceneOf, clean, read, write };
