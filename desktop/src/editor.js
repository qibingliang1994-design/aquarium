/* ================================================================
 * 造景编辑：点选 → 拖动 / 旋转 / 缩放 → 撤销 → 保存或放弃。改动一律走 world.edit，画面代理、静态阴影、GI、鱼群避障由它统一更新
 * 选中框用 DOM 画在最上层：框的四角是物件包围盒经折射后的视位置，跟眼睛看到的对得上
 * ================================================================ */
import { Raycaster, Vector3 } from 'three/webgpu';
import { HX, HZ, TH, WY } from './dims.js';
import { entryPane, warpPoint } from './optics.js';
import { waterRay } from './pick.js';
import { pickFields } from './store.js';

const GAP = 0.005, REACH = [-0.095,0.095,-0.095,0.095], clamp = (v,a,b) => Math.min(b, Math.max(a, v));
const at = d => d.base ? [d.base[0], d.base[2]] : [d.x, d.z];
/** 绕竖轴转 a：整件改欧拉角的 y（次序 YXZ），单根枝转它的朝向 */
export function turned(d, a){
  if(!d.base){ const r = d.rot ?? [0,0,0]; return { rot:[r[0], r[1]+a, r[2]] }; }
  const [x,y,z] = d.dir, c = Math.cos(a), s = Math.sin(a); return { dir:[x*c+z*s, y, z*c-x*s] };
}
/** 缩放，限制在预设大小的 0.5 到 1.8 倍 */
export function scaled(d, k, s0){ const one = (v,b) => clamp(v*k, b*0.5, b*1.8); return { s:Array.isArray(d.s) ? d.s.map((v,i)=>one(v, s0[i])) : one(d.s, s0) }; }
/** 把一根轴夹到两片玻璃之间：lo、hi 是物件外廓离落点的距离；比缸还宽就居中 */
const inside = (v, half, lo, hi) => { const a = -half+GAP-lo, b = half-GAP-hi; return a<b ? clamp(v, a, b) : (a+b)/2; };
const STEP = 0.01, HALF = 60, SLOTS = HALF*2+1;               // 缸口上下各 0.6 分成 1 cm 一档
/** 物件外廓离落点多远 [x 小, x 大, z 小, z 大]，是“物件升高 dy”的函数：伸出缸口以上的枝梢可以探到缸外，拖向低处、落回玻璃之间的就要算进来。
 * 每档存“这个高度以下”的外廓；跨档的三角边取交点，长枝两端的顶点都在别处也漏不掉。只在按下、转过之后算一次，拖动中每步只是查表
 * @param {{ attributes:any, index?:any }} geo @param {{ elements:ArrayLike<number> }} matrix @param {number[]} at @returns {((dy:number)=>number[]) & { flat:boolean }} flat = 整件都远低于缸口，外廓与高度无关 */
export function outline({ attributes:{ position:p }, index }, { elements:m }, [x0,z0], top=TH){
  const n = p.count, A = new Float32Array(n), Y = new Float32Array(n), B = new Float32Array(n), S = new Uint8Array(n), ext = new Float64Array((SLOTS+1)*4); let high = 0;
  const grow = (k, a, b) => { const o = k*4; if(a<ext[o]) ext[o] = a; if(a>ext[o+1]) ext[o+1] = a; if(b<ext[o+2]) ext[o+2] = b; if(b>ext[o+3]) ext[o+3] = b; };
  for(let i=0;i<n;i++){
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i); A[i] = m[0]*x+m[4]*y+m[8]*z+m[12]-x0; Y[i] = m[1]*x+m[5]*y+m[9]*z+m[13]-top; B[i] = m[2]*x+m[6]*y+m[10]*z+m[14]-z0;
    S[i] = clamp(Math.ceil(Y[i]/STEP)+HALF, 0, SLOTS); if(S[i]>high) high = S[i]; grow(S[i], A[i], B[i]);
  }
  if(high>0){
    const cut = (i, j) => { if(S[i]===S[j]) return; if(S[i]>S[j]){ const t = i; i = j; j = t; } for(let k=S[i];k<S[j];k++){ const t = clamp(((k-HALF)*STEP-Y[i])/(Y[j]-Y[i]), 0, 1); grow(k, A[i]+(A[j]-A[i])*t, B[i]+(B[j]-B[i])*t); } };
    const I = index?.array, c = I ? I.length : n; for(let t=0;t+2<c;t+=3){ const a = I ? I[t] : t, b = I ? I[t+1] : t+1, d = I ? I[t+2] : t+2; cut(a,b); cut(b,d); cut(d,a); }
  }
  for(let k=1;k<=SLOTS;k++){ const o = k*4-4; grow(k, ext[o], ext[o+2]); grow(k, ext[o+1], ext[o+3]); }
  return Object.assign(dy => { const o = clamp(Math.ceil(-dy/STEP)+HALF, 0, SLOTS)*4; return [ext[o], ext[o+1], ext[o+2], ext[o+3]]; }, { flat:high===0 });
}
/** 挪到 (x, z)：整件夹在玻璃内；写死高度的物件跟着床面起伏。reach 给函数时按落点 (x, z) 取外廓：往里让会改变高度，外廓只增不减，几步就定下来 */
export function moved(d, x, z, ground, reach=REACH){
  const [x0,z0] = at(d), fit = r => [inside(x, HX, r[0], r[1]), inside(z, HZ, r[2], r[3])]; let r = Array.isArray(reach) ? reach : [0,0,0,0], q = fit(r);
  if(!Array.isArray(reach)) for(let i=0;i<16;i++){ const n = reach(...q); if(n[0]>=r[0] && n[1]<=r[1] && n[2]>=r[2] && n[3]<=r[3]) break; r = [Math.min(r[0],n[0]), Math.max(r[1],n[1]), Math.min(r[2],n[2]), Math.max(r[3],n[3])]; q = fit(r); }
  [x, z] = q; const dy = ground(x,z)-ground(x0,z0);
  if(d.base) return { base:[x, d.base[1]+dy, z] }; return d.y==null ? { x, z } : { x, z, y:d.y+dy };
}
const same = (d, patch) => Object.entries(patch).every(([k,v])=>JSON.stringify(v)===JSON.stringify(d[k]));

export function createEditor({ camera, controls, dom, tank, world, presets, onChange }){
  const ray = new Raycaster(); ray.layers.enableAll();
  let on = false, sel = /** @type {string|null} */ (null), drag = /** @type {any} */ (null), steps = 0, queued = /** @type {any} */ (null), raf = 0;
  const eye = () => camera.position.toArray();
  const dirOf = e => { const r = dom.getBoundingClientRect(); return new Vector3((e.clientX-r.left)/r.width*2-1, 1-(e.clientY-r.top)/r.height*2, 0.5).unproject(camera).sub(camera.position).normalize().toArray(); };
  const items = () => tank.hard.list.filter(e=>e.def && e.hi);
  const cast = (o, d, keep) => { ray.set(new Vector3(...o), new Vector3(...d)); const h = ray.intersectObjects(items().map(e=>e.hi), false).find(x=>keep(x.point)); return h && { id:items().find(e=>e.hi===h.object).id, p:h.point }; };
  /** 先看水线以上直接看得见的，再看折进水里的 */
  const pick = e => { const c = eye(), d = dirOf(e), dry = cast(c, d, p=>p.y>WY), w = waterRay(c, d), wet = w && cast(w.o, w.d, p=>p.y<=WY); if(!dry) return wet; return wet && w && new Vector3(...w.o).distanceTo(camera.position)<dry.p.distanceTo(camera.position) ? wet : dry; };
  /** 一像素等于缸里多远：横向按视位置的距离，纵向是进深。平视时水平面几乎压成一条线，直接求交会一碰就飞，进深最多放大到 2.5 倍 */
  const scaleAt = p => {
    const c = eye(), q = new Vector3(...(p.y>WY ? p.toArray() : warpPoint(p.toArray(), c, Math.max(1, Math.min(4, entryPane(c, dirTo(p))))))), f = camera.getWorldDirection(new Vector3()), k = 2*Math.tan(camera.fov*Math.PI/360)*q.sub(camera.position).dot(f)/dom.getBoundingClientRect().height, flat = Math.hypot(f.x, f.z) || 1, fx = f.x/flat, fz = f.z/flat;
    return { k, deep:k*Math.min(2.5, 1/Math.max(Math.abs(f.y), 0.05)), fx, fz };
  };
  const dirTo = p => p.clone().sub(camera.position).normalize().toArray();
  const base = (x, z) => tank.terrain.base(x, z);
  /** 这件物品眼下的外廓，按落点查 */
  const reach = id => {
    const e = tank.hard.get(id), d = e.def, [x0,z0] = at(d), f = outline(e.hi.geometry, e.hi.matrix, [x0,z0]); if(f.flat) return f(0);
    const level = d.on ? (x,z)=>tank.hard.drop(x,z,e) : d.base || d.y!=null || e.kind==='rock' ? base : tank.terrain.bedY, h = level(x0,z0); return (x,z)=>f(level(x,z)-h);      // 与 hardscape 的 place() 同一套落点规则
  };
  /** 改选中的这件，全走 live：重算由 world 在停手后统一做一遍。没有变化就不动，也不记撤销。返回是否真改了 */
  const run = (patch, { record=true, fit=true, drop=/** @type {string[]} */ ([]) }={}) => {
    if(!sel || !drop.length && same(world.get(sel), patch)) return false; const id = sel;
    const then = fit ? () => { const d = world.get(id), [x,z] = at(d), p = moved(d, x, z, base, reach(id)), [x1,z1] = at(p); return Math.hypot(x1-x, z1-z)>1e-4 ? p : null; } : undefined;      // 转过或放大后外廓变了：顶到玻璃就往里让
    world.edit(id, patch, { live:true, record, drop, then }); if(record) steps++;
    onChange?.(); return true;
  };
  const flush = () => { raf = 0; const p = queued; queued = null; if(p && drag && run(p, { record:!drag.done, fit:false })) drag.done = true; };       // 一次拖动只记一步
  /** 结束拖动。keep=false：马上要整体退回，不必重算 */
  const release = keep => { if(!drag) return; if(raf) cancelAnimationFrame(raf); if(keep) flush(); raf = 0; queued = null; const was = drag.done; drag = null; controls.enabled = true; if(keep && was) world.commit(); };

  const down = e => {
    if(!on || e.button!==0 || drag) return; endSpin(); const h = pick(e); sel = h?.id ?? null; onChange?.(); if(!h) return;
    const [x,z] = at(world.get(h.id)); drag = { pid:e.pointerId, x, z, reach:reach(h.id), ...scaleAt(h.p), moved:false, done:false, sx:e.clientX, sy:e.clientY }; controls.enabled = false; dom.setPointerCapture(e.pointerId);
  };
  const move = e => {
    if(!drag || e.pointerId!==drag.pid || !sel || !drag.moved && Math.hypot(e.clientX-drag.sx, e.clientY-drag.sy)<4) return; drag.moved = true;
    const a = (e.clientX-drag.sx)*drag.k, b = (drag.sy-e.clientY)*drag.deep; queued = moved(world.get(sel), drag.x-drag.fz*a+drag.fx*b, drag.z+drag.fx*a+drag.fz*b, base, drag.reach); raf ||= requestAnimationFrame(flush);
  };
  const up = e => { if(drag && e.pointerId===drag.pid) release(true); };
  /** 一串滚轮算一步撤销。换了物件、撤销、退出、隔了 0.26 s 以上都算这一串结束，之后再滚就是新的一步。间隔按事件时间戳算，页面卡住不会把一串拆开 */
  let spin = /** @type {{ t:number, done:boolean }|null} */ (null); const endSpin = () => { spin = null; };
  const wheel = e => {
    if(!on || !sel) return; e.preventDefault(); e.stopImmediatePropagation(); if(drag) return;                  // 拖动中外廓已定，转了会对不上
    const d = world.get(sel); if(!spin || e.timeStamp-spin.t>260) spin = { t:0, done:false }; spin.t = e.timeStamp;
    if(run(e.shiftKey ? scaled(d, Math.exp(-Math.sign(e.deltaY || e.deltaX)*0.04), presets(sel).s) : turned(d, Math.sign(e.deltaY)*0.07), { record:!spin.done })) spin.done = true;
  };
  const tap = (patch, opt) => { if(drag) return; endSpin(); run(patch, opt); };
  dom.addEventListener('pointerdown', down, true); dom.addEventListener('pointermove', move); dom.addEventListener('pointerup', up); dom.addEventListener('pointercancel', up); dom.addEventListener('wheel', wheel, { capture:true, passive:false });

  const v = new Vector3();
  return {
    get on(){ return on; }, get selected(){ return sel; }, get steps(){ return steps; },
    start(){ on = true; sel = null; steps = 0; onChange?.(); },
    /** 结束编辑；keep=false 时把这次的改动全部退回 */
    stop(keep){ release(keep); endSpin(); if(!keep && steps) world.undo(steps); world.forget(); on = false; sel = null; steps = 0; onChange?.(); },
    undo(){ if(drag) return; endSpin(); if(steps>0){ world.undo(); steps--; onChange?.(); } },
    turn(a){ if(sel) tap(turned(world.get(sel), a)); }, scale(k){ if(sel) tap(scaled(world.get(sel), k, presets(sel).s)); },
    /** 这一件退回预设摆法：预设里没有的键（例如转过才有的 rot）一并删掉；预设位置不再限位 */
    reset(){ if(sel){ const p = presets(sel); tap(p, { fit:false, drop:Object.keys(pickFields(world.get(sel))).filter(k=>!(k in p)) }); } },
    /** 选中框（CSS 像素）[x, y, w, h]；没选中或在镜头外返回 null */
    frame(){
      if(!on || !sel) return null; const e = tank.hard.get(sel), b = e.hi.geometry.boundingBox ?? (e.hi.geometry.computeBoundingBox(), e.hi.geometry.boundingBox), c = eye(), r = dom.getBoundingClientRect(), f = camera.getWorldDirection(new Vector3()).toArray(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, p = entryPane(c, f); if(p<1 || p>4) p = p===5 ? 5 : 1;
      for(let i=0;i<8;i++){ v.set(i&1 ? b.max.x : b.min.x, i&2 ? b.max.y : b.min.y, i&4 ? b.max.z : b.min.z).applyMatrix4(e.hi.matrix); const q = v.y>WY ? v.toArray() : warpPoint(v.toArray(), c, p); v.set(...q).project(camera); if(v.z>1) return null; const x = (v.x+1)/2*r.width, y = (1-v.y)/2*r.height; x0 = Math.min(x0,x); x1 = Math.max(x1,x); y0 = Math.min(y0,y); y1 = Math.max(y1,y); }
      return [x0, y0, x1-x0, y1-y0];
    },
  };
}
