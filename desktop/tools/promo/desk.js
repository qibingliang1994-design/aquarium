/* global window, document, fetch, Blob, Image, getComputedStyle, innerWidth, innerHeight */
/* 界面录像的页面这一头，由 desk.py 注入正常打开的页面（带界面）。时间由外面一格一格推：定时器、弹簧、CSS 动画、鱼和水走同一个钟，
 * 所以录出来的每一格都是程序自己画的，只是不受机器快慢影响。画面和界面文字分两层取：画面从显存读（连玻璃），文字层由 desk.py 截图 */
import { CanvasTexture, LinearFilter, LinearMipmapLinearFilter, NearestFilter, RGBAFormat, Raycaster, RenderTarget, SRGBColorSpace, UnsignedByteType, Vector3 } from 'three/webgpu';
import { mix, mrt, positionWorld, smoothstep, texture, uniform, vec2, vec4 } from 'three/tsl';
import { HX, HZ, WALL_Z, WY } from '/src/dims.js';
import { pickFish } from '/src/fish/ident.js';
import { onPlane } from '/src/pick.js';

const d = () => /** @type {any} */ (window).__dt, vt = () => /** @type {any} */ (window).__vt;
const jobs = new Set(); let rt = /** @type {any} */ (null), count = 0, now = 0;
/** 程序自己的声音在第几格响的：[格, 种类, 缸里的横坐标]。配音照这个放 */
export const ears = /** @type {any[]} */ ([]);
export const clockNow = () => now;

/** CSS 过渡和动画也归虚拟时间管 @param {number} ms */
function tickCSS(ms){
  for(const a of document.getAnimations()){
    if(a.playState==='finished') continue; const end = Number(a.effect?.getComputedTiming().endTime ?? 0);
    if(!(/** @type {any} */ (a).__held)){ /** @type {any} */ (a).__held = true; a.pause(); a.currentTime = 0; }
    const t = Number(a.currentTime ?? 0)+ms; if(t>=end) a.finish(); else a.currentTime = t;
  }
}
/** 界面占的那块（CSS 像素），截图只截这里；没有界面时返回 null */
function area(){
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for(const e of document.querySelectorAll('.rail,.tanks,.light,.tip,.card,.ring,.pick,.probe')){
    const c = getComputedStyle(e); if(c.display==='none' || Number(c.opacity)<0.004) continue; const b = e.getBoundingClientRect(); if(!b.width || b.x>=innerWidth || b.y>=innerHeight) continue;
    x0 = Math.min(x0,b.x); y0 = Math.min(y0,b.y); x1 = Math.max(x1,b.right); y1 = Math.max(y1,b.bottom);
  }
  if(x1<=x0) return null; const m = 10, X = Math.max(0,Math.floor(x0-m)), Y = Math.max(0,Math.floor(y0-m)); return [X, Y, Math.min(innerWidth,Math.ceil(x1+m))-X, Math.min(innerHeight,Math.ceil(y1+m))-Y];
}
async function send(a, w, h, name){
  const u = new Uint8Array(a.buffer,a.byteOffset,a.byteLength), row = Math.ceil(w*4/256)*256; let o = u;
  if(u.length!==w*h*4){ o = new Uint8Array(w*h*4); for(let y=0;y<h;y++) o.set(u.subarray(y*row,y*row+w*4),y*w*4); }
  const gc = /** @type {any} */ (globalThis).gc; if(++count%8===0) gc?.();
  for(let k=0;;k++) try { await fetch(`${/** @type {any} */ (window).__sink}/${name}`,{ method:'POST', body:new Blob([o]) }); return; } catch(e){ if(k===5) throw e; gc?.(); await new Promise(r=>vt().raw.st(r,80*(k+1))); }
}

/** 走一格。name 给了就把画面连玻璃一起存下来 @param {number} dt @param {string|null} name */
export async function step(dt, name){
  now++; vt().step(dt*1000); tickCSS(dt*1000); const { renderer, pipe } = d(); d().frame(dt); const box = area();
  if(name){
    const { x:w, y:h } = d().F.res.value; rt ??= new RenderTarget(w,h,{ depthBuffer:false, type:UnsignedByteType, format:RGBAFormat, minFilter:NearestFilter, magFilter:NearestFilter, generateMipmaps:false });
    pipe.present(rt); const auto = renderer.autoClear; renderer.autoClear = false; renderer.setRenderTarget(rt); pipe.glass.render(renderer); renderer.setRenderTarget(null); renderer.autoClear = auto;
    const p = renderer.readRenderTargetPixelsAsync(rt,0,0,w,h).then(a=>send(a,w,h,name)); jobs.add(p); p.finally(()=>jobs.delete(p)); while(jobs.size>2) await Promise.race(jobs);
  } else await renderer.backend.device.queue.onSubmittedWorkDone();
  return box;
}
export const drain = () => Promise.all(jobs);
/** 把眼下这格不带界面的画面单独存一张 @param {string} name */
export async function clean(name){
  await drain(); const { renderer, pipe, F } = d(), { x:w, y:h } = F.res.value; rt ??= new RenderTarget(w,h,{ depthBuffer:false, type:UnsignedByteType, format:RGBAFormat, minFilter:NearestFilter, magFilter:NearestFilter, generateMipmaps:false });
  pipe.present(rt); renderer.setRenderTarget(null); await send(await renderer.readRenderTargetPixelsAsync(rt,0,0,w,h),w,h,name);
}

/** 开始接管时间 */
export function hold(){
  const { sound } = d().ui.play; for(const k of ['sip','plop','slap','knock']){ const was = sound[k]; sound[k] = x => { ears.push([now,k,x]); was(x); }; }
  d().clock.hold = true; vt().start(); d().renderer.domElement.style.opacity = '0'; document.documentElement.style.background = 'transparent'; document.body.style.background = 'transparent';
}

/** 按钮中心。scope 是容器，text 是字，n 是第几个同名的 @param {string} scope @param {string} text */
export function button(scope, text){
  const e = [...document.querySelectorAll(`${scope} button`)].find(b=>b.getClientRects().length && (b.textContent===text || b.getAttribute('aria-label')===text)); if(!e) throw new Error(`没有按钮 ${scope} ${text}`);
  const b = e.getBoundingClientRect(); return [b.x+b.width/2, b.y+b.height/2, b.width, b.height];
}
/** 滑杆上某个百分比的位置 @param {string} name @param {number} v 0–1，负数 = 现在的位置 */
export function slider(name, v){
  const e = /** @type {HTMLInputElement} */ ([...document.querySelectorAll('.light input[type=range]')].find(i=>i.getAttribute('aria-label')===name)); if(!e) throw new Error(`没有滑杆 ${name}`);
  const b = e.getBoundingClientRect(), half = 12*parseFloat(getComputedStyle(document.querySelector('.rail')).fontSize)/14, u = v<0 ? Number(e.value)/100 : v; return [b.x+half+u*(b.width-2*half), b.y+b.height/2];
}
/** 看得见、点得到的鱼，按侧身好不好看、大不大排序。x1 以右不要（主栏挡着） @param {string} id @param {number[]} [win] 屏幕范围 [x0,y0,x1,y1] */
export function fish(id, win=[60,0,860,innerHeight]){
  const { play } = d().ui, { schools, space } = d().fish, s = schools.find(g=>g.spec.id===id), right = d().camera.matrixWorld.elements, out = [];
  s.pos.forEach((p,i)=>{
    const c = play.project(p); if(!c || c[0]<win[0] || c[0]>win[2] || c[1]<win[1] || c[1]>win[3]) return; const ray = play.rayAt(c[0],c[1]), hit = ray && pickFish(ray,schools,space.field); if(!hit || hit.school!==s || hit.i!==i) return;
    const h = s.sim.smv[i], side = Math.abs(h.x*right[0]+h.y*right[1]+h.z*right[2]); out.push({ i, x:c[0], y:c[1], z:p.z, side, score:side+p.z*0.4 });
  });
  return out.sort((a,b)=>b.score-a.score);
}
export const fishAt = (id, i) => { const s = d().fish.schools.find(g=>g.spec.id===id); return d().ui.play.project(s.pos[i]); };
/** 缸里一点在屏幕上哪儿 @param {number[]} p */
export const spot = p => d().ui.play.project({ x:p[0], y:p[1], z:p[2] });
/** 造景物件清单：id、种类、屏幕位置 */
export const items = () => d().tank.hard.list.filter(e=>e.def && e.hi).map(e=>{ e.hi.geometry.boundingBox ?? e.hi.geometry.computeBoundingBox(); const b = e.hi.geometry.boundingBox, v = b.min.clone().add(b.max).multiplyScalar(0.5).applyMatrix4(e.hi.matrix); return { id:e.id, kind:e.kind, at:v.toArray(), px:d().ui.play.project(v) }; });

/** 离鱼最远的一块水面，拍水用：点中鱼会弹卡，挡住第二下。鱼按现在的速度往前多看半秒 @param {number} x 现在鼠标在哪儿，差不多的就挑近的 @param {number} y */
export function calm(x, y){
  const { play } = d().ui, pts = d().fish.schools.flatMap(s=>s.pos.flatMap((p,i)=>{ const h = s.sim.smv[i], v = s.sim.vel[i], at = (t, k) => play.project({ x:p.x+v.x*t+h.x*k, y:p.y+v.y*t+h.y*k, z:p.z+v.z*t+h.z*k }); return [0,0.25,0.5].flatMap(t=>[-0.35,0,0.35].map(k=>at(t,k))); })).filter(Boolean);
  let best = [x,y], top = -1e9; for(let b=520;b<=1240;b+=24) for(let a=110;a<=680;a+=24){ if(!play.rayAt(a,b)) continue; const far = Math.min(...pts.map(p=>Math.hypot(p[0]-a,p[1]-b))), v = Math.min(far,150)-0.08*Math.hypot(a-x,b-y); if(v>top){ top = v; best = [a,b,far]; } }
  return best;
}
/** 按下去真能抓住某件造景的屏幕点：照编辑器的判法（水上直接看，水下按折射）撒网格试，取抓得住的点里最居中的一个 @param {string} id @param {number[]} win 屏幕范围 */
export function grab(id, win, gap=26){
  const { camera, tank, ui } = d(), ray = new Raycaster(); ray.layers.enableAll(); const list = tank.hard.list.filter(e=>e.def && e.hi), eye = camera.position.toArray();
  const cast = (o, v, keep) => { ray.set(new Vector3(...o),new Vector3(...v)); const h = ray.intersectObjects(list.map(e=>e.hi),false).find(q=>keep(q.point)); return h && list.find(e=>e.hi===h.object).id; }, hit = [];
  for(let y=win[1];y<win[3];y+=gap) for(let x=win[0];x<win[2];x+=gap){ const v = ui.play.dirAt(x,y), w = ui.play.rayAt(x,y); if((cast(eye,v,p=>p.y>WY) ?? (w && cast(w.o,w.d,p=>p.y<=WY)))===id) hit.push([x,y]); }
  if(!hit.length) return null; const near = p => hit.filter(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<gap*2.1).length; return hit.map(p=>[...p,near(p)]).sort((a,b)=>b[2]-a[2])[0];
}

/** 水面上能撒到缸里的屏幕点：给横坐标，往下找落点离前玻璃 z 最近的一行。水面只是一条窄带，点低了食会顺着视线飘到缸的另一头 @param {number} x @param {number} z */
export function pour(x, z){
  let best = null, off = 1e9; for(let y=120;y<innerHeight*0.6;y+=2){ const r = d().ui.play.rayAt(x,y), q = r && r.d[1]>0 && onPlane(r,WY); if(!q || Math.abs(q[0])>HX-0.3 || Math.abs(q[1])>HZ) continue; const e = Math.abs(q[1]-z); if(e<off){ off = e; best = [x,y,...q]; } }
  return best;
}

let reveal = /** @type {any} */ (null);
/** 把字刷在背墙上：改的是墙自己的漆色，照样受缸灯照、随房间变暗。at = 字块中心 [x, y]（世界坐标），high = 字块高
 * @param {{ lines:{ text:string, px:number, y:number, weight:number, gap?:number }[], at:number[], high:number, w:number, h:number, ink:number[], font:string }} o w、h 是画布像素 */
export async function letter({ lines, at, high, w, h, ink, font }){
  const cv = Object.assign(document.createElement('canvas'),{ width:w, height:h }), x = /** @type {any} */ (cv.getContext('2d')); x.fillStyle = '#000'; x.fillRect(0,0,w,h); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.textAlign = 'center';
  for(const l of lines){ x.font = `${l.weight} ${l.px}px ${font}`; x.letterSpacing = `${l.gap ?? 0}px`; x.fillText(l.text, w/2+(l.gap ?? 0)/2, l.y); }
  const t = new CanvasTexture(cv); t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 8;
  const wall = d().exterior.children.find(m=>Math.abs(m.position.z-WALL_Z)<1e-6 && m.geometry.parameters?.width===40); if(!wall) throw new Error('找不到背墙');
  const wide = high*w/h, u = vec2(positionWorld.x.sub(at[0]-wide/2).div(wide), positionWorld.y.sub(at[1]-high/2).div(high)), inside = u.x.greaterThan(0).and(u.x.lessThan(1)).and(u.y.greaterThan(0)).and(u.y.lessThan(1));
  reveal = uniform(1); const m = wall.material, out = m.mrtNode.outputNodes, k = texture(t,u.clamp(0,1)).r.mul(inside.select(1,0)).mul(smoothstep(u.x,u.x.add(0.12),reveal.mul(1.12))).mul(0.94);
  m.mrtNode = mrt({ ...out, gAlb:vec4(mix(out.gAlb.xyz, vec4(...ink.map(Math.sqrt),1).xyz, k), out.gAlb.w) }); m.needsUpdate = true;
}
export function ink(v){ if(reveal) reveal.value = v; }
let last = /** @type {any} */ (null);
/** 把一整张图刷在背墙上（片尾的照片墙）：同样改漆色，受缸灯照。at = 图中心，w、h = 图宽高（世界坐标），hole = 先空着的那一格 [x0, y0, x1, y1]（图上的比例，左上为原点）
 * @param {{ src:string, at:number[], w:number, h:number, hole:number[] }} o */
export async function art({ src, at, w, h, hole }){
  const im = new Image(); im.src = src; await im.decode(); const cv = Object.assign(document.createElement('canvas'),{ width:im.width, height:im.height }); /** @type {any} */ (cv.getContext('2d')).drawImage(im,0,0);
  const t = new CanvasTexture(cv); t.colorSpace = SRGBColorSpace; t.generateMipmaps = true; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.anisotropy = 8;
  const m = d().exterior.children.find(q=>Math.abs(q.position.z-WALL_Z)<1e-6 && q.geometry.parameters?.width===40).material, u = vec2(positionWorld.x.sub(at[0]-w/2).div(w), positionWorld.y.sub(at[1]-h/2).div(h)), box = (x0, y0, x1, y1) => u.x.greaterThan(x0).and(u.x.lessThan(x1)).and(u.y.greaterThan(y0)).and(u.y.lessThan(y1));
  last = uniform(0); const p = texture(t,u.clamp(0,1)), k = p.a.mul(box(0,0,1,1).select(1,0)).mul(box(hole[0],1-hole[3],hole[2],1-hole[1]).select(last,1)), out = m.mrtNode.outputNodes;
  m.mrtNode = mrt({ ...out, gAlb:vec4(mix(out.gAlb.xyz, p.rgb.max(0).sqrt(), k), out.gAlb.w) }); m.needsUpdate = true;
}
/** 空着的那一格补上照片 */
export function fill(){ if(last) last.value = 1; }
/** 屋里一点在屏幕上哪儿（不隔水） @param {number} x @param {number} y */
export function onWall(x, y){ const v = new Vector3(x,y,WALL_Z).project(d().camera); return [(v.x+1)/2*innerWidth, (1-v.y)/2*innerHeight]; }
/** 走位：把一条鱼放到某处。碰撞求解以实例数组里上一步的位置为准，两处都要改 @param {string} id @param {number} i @param {number[]} at @param {number[]} [dir] */
export function put(id, i, at, dir){
  const { pos, sim, view, spec } = d().fish.schools.find(g=>g.spec.id===id), o = i*view.inst.length/view.cap; pos[i].set(...at); view.inst.set(at,o);
  if(dir){ sim.smv[i].set(...dir).normalize(); sim.vel[i].copy(sim.smv[i]).multiplyScalar(spec.minSpeed); }
}
