/* ================================================================
 * 界面与玻璃的对应：DOM 只负责文字、图标和操作，底下的玻璃由渲染管线画。这里每帧读元素位置、推弹簧，把形状交给玻璃通道，
 * 同一帧里改 DOM 的位移，两边不会错开。全部静止且收起时不占任何开销
 * ================================================================ */
import { ease, grow, merge, spring, stretch } from './motion.js';

/** 玻璃块之间的间距（界面单位，与 ui.css 的 --gap 一致） */
const GAP = 14;

/** @param {{ glass:any, rail:HTMLElement, dom:HTMLElement }} o rail = 右侧主栏 */
export function createStage({ glass, rail, dom }){
  const still = matchMedia('(prefers-reduced-motion:reduce)'), solid = matchMedia('(prefers-reduced-transparency:reduce)');
  /** @type {{ el:HTMLElement, from:()=>(Element|null), open:()=>boolean, s:ReturnType<typeof spring>, box:any, seed:any, h:ReturnType<typeof spring> }[]} */
  const panels = [];
  const show = spring(0, 2.6, 0.85), drop = { x:spring(0,4.2,0.78), y:spring(0,4.2,0.72), w:spring(0,4.2,0.9), h:spring(0,4.2,0.9), r:spring(0,4.2,1), on:spring(0,4,1) };
  let up = false, over = /** @type {Element|null} */ (null), held = false, unit = 1, radius = 24; const wave = [0,0,9,0], ptr = [0,0,0], near = spring(0, 2.5, 1), tall = spring(0, 3, 0.8);
  const boxOf = (/** @type {Element} */ el, r=radius) => { const b = el.getBoundingClientRect(); return { x:b.x, y:b.y, w:b.width, h:b.height, r }; };
  const measure = () => { const c = getComputedStyle(rail); unit = parseFloat(c.fontSize)/14; radius = parseFloat(c.borderTopLeftRadius); };
  measure(); addEventListener('resize', measure);
  const within = (/** @type {EventTarget|null} */ t) => t instanceof Element ? t.closest('button') : null, all = () => [rail, ...panels.map(p=>p.el)];

  /** 给一个容器接上水滴、水波和指针微光 */
  function listen(/** @type {HTMLElement} */ el){
    el.addEventListener('pointerover', e=>{ over = within(e.target); }); el.addEventListener('pointerleave', ()=>{ over = null; held = false; });
    el.addEventListener('focusin', e=>{ const t = within(e.target); if(t?.matches(':focus-visible')) over = t; }); el.addEventListener('focusout', ()=>{ if(!el.matches(':hover')) over = null; });
    el.addEventListener('pointerdown', e=>{ held = !!within(e.target); if(held && !still.matches) wave.splice(0, 4, e.clientX, e.clientY, 0, 0); }); el.addEventListener('pointerup', ()=>{ held = false; });
  }
  listen(rail);
  addEventListener('pointermove', e=>{ ptr[0] = e.clientX; ptr[1] = e.clientY; });

  const go = (/** @type {ReturnType<typeof spring>} */ s, /** @type {number} */ to, /** @type {number} */ dt) => { if(still.matches) s.snap(to); else s.step(to, dt); return s.x; };
  /** @param {number} dt */
  function update(dt){
    const want = up ? 1 : 0; if(!want && show.x===0 && show.still && panels.every(p=>p.s.x===0 && !p.open())){ if(glass.count) glass.set([], /** @type {any} */ ({})); return; }
    const shut = innerWidth-rail.offsetLeft+50*unit, k = go(show, want, dt); rail.style.transform = `translateX(${((1-k)*shut).toFixed(2)}px)`;       // 只是移出屏幕，仍能用 Tab 走到，走到就回来
    const list = /** @type {any[]} */ ([]); let part = 0; if(k>0.001){
      const b = boxOf(rail); if(tall.x===0) tall.snap(b.h); const h = go(tall, b.h, dt); list.push({ ...b, y:b.y+(b.h-h)/2, h });           // 看缸与编辑两组按钮数不同，栏高流过去而不是跳过去
    }
    for(const p of panels){
      const open = p.open(); if(!open && p.s.x===0) continue; const t = still.matches ? (p.s.snap(open ? 1 : 0), p.s.x) : open ? p.s.step(1, dt) : p.s.step(0, dt, 4.6, 1); if(open){      // 进来从容，收起干脆
        const b = boxOf(p.el), h = t<0.1 ? (p.h.snap(b.h), b.h) : go(p.h, b.h, dt); p.box = { ...b, h }; p.el.style.clipPath = h<b.h-0.5 ? `inset(0 0 ${(b.h-h).toFixed(1)}px 0)` : '';       // 面板内容增减时玻璃流过去，没流到的地方先不露字
      }
      const from = p.from(); if(from?.isConnected && from.getClientRects().length) p.seed = boxOf(from); const r = p.box, at = p.seed ?? { x:innerWidth+20*unit, y:r.y+r.h/2, w:0, h:0, r:0 };
      p.el.style.opacity = open ? ease(0.92, 1, t).toFixed(3) : ''; if(t>0.004){ list.push(grow(at, r, t)); part = Math.max(part, merge(0, t)); } else if(!open) p.s.snap(0);
    }
    // 水滴：跟着指针或键盘焦点，从一个按钮流到另一个
    if(over && (!over.isConnected || !over.getClientRects().length || /** @type {HTMLButtonElement} */ (over).disabled)) over = null;
    if(over){
      const b = boxOf(over, parseFloat(getComputedStyle(over).borderTopLeftRadius)), q = held ? 2.5*unit : 0, first = drop.on.x<0.02; b.x += q; b.y += q; b.w -= 2*q; b.h -= 2*q;
      for(const [s, v] of /** @type {const} */ ([[drop.x, b.x+b.w/2], [drop.y, b.y+b.h/2], [drop.w, b.w], [drop.h, b.h], [drop.r, b.r]])){ if(first) s.snap(v); else go(s, v, dt); }
    }
    const on = go(drop.on, over ? 1 : 0, dt); if(on>0.02){ const w = drop.w.x*on, h = drop.h.x*on; list.push({ ...stretch({ x:drop.x.x-w/2, y:drop.y.x-h/2, w, h, r:drop.r.x }, drop.y.v/Math.max(h,1)), lens:true }); }
    wave[2] += dt; wave[3] = wave[2]<1.1 ? 0.75*(1-wave[2]/1.1)**2 : 0; ptr[2] = go(near, all().some(e=>e.matches(':hover')) ? 1 : 0, dt); glass.solid.value = solid.matches ? 1 : 0; if(!still.matches) glass.time.value = (glass.time.value+dt)%3600;
    glass.set(list, { scale:dom.clientHeight ? /** @type {HTMLCanvasElement} */ (dom).height/dom.clientHeight : devicePixelRatio, unit, merge:GAP*0.85+part, wave, pointer:ptr });
  }
  return {
    update, get shown(){ return up; },
    /** @param {boolean} on */
    show(on){ up = on; },
    /** 登记一块从 from 长出来的面板。open 为真时 el 必须已经能量到位置 @param {HTMLElement} el @param {()=>(Element|null)} from @param {()=>boolean} open */
    panel(el, from, open){ panels.push({ el, from, open, s:spring(0, 2.9, 0.82), box:null, seed:null, h:spring(0, 3, 0.9) }); listen(el); },
    /** 弹簧直接到位（首帧用，也让着色器在加载时就编好） */
    settle(){ show.snap(up ? 1 : 0); update(0); },
  };
}
