/* 灯光面板：预设、通道、分区、光周期、测光。只管界面，灯该是什么样全由 director 决定 */
import { PRESETS } from './presets.js';
import { clockText, DAY, lightAt } from './schedule.js';

const CH = { white:['白','#e9eef0'], red:['红','#ff6f61'], green:['绿','#6fdc8c'], blue:['蓝','#4fa8ff'], royal:['皇家蓝','#4667ff'], violet:['紫','#a274ff'], moon:['月光','#8fa6d8'] }, ZONES = ['左','中','右'];
const el = (tag, cls, text) => { const e = document.createElement(tag); if(cls) e.className = cls; if(text) e.textContent = text; return e; };
const SVG = 'http://www.w3.org/2000/svg', W = 240, H = 72, svg = (tag, at) => { const e = document.createElementNS(SVG, tag); for(const [k,v] of Object.entries(at)) e.setAttribute(k, String(v)); return e; };

/** @param {{ director:ReturnType<typeof import('./director.js').createDirector>, onSave:()=>void, onProbe:(on:boolean)=>void, onClose:()=>void }} o */
export function createLightPanel({ director:d, onSave, onProbe, onClose }){
  const root = el('aside','light'); root.hidden = true; root.setAttribute('aria-label','灯光'); let probing = false, held = '', last = -1, seen = /** @type {any} */ (null), drawn = /** @type {any} */ (null);
  const button = (to, text, fn, title='') => { const b = /** @type {HTMLButtonElement} */ (el('button','',text)); b.type = 'button'; if(title) b.title = title; b.addEventListener('click', fn); to.append(b); return b; };
  const section = (title) => { const s = el('section'); if(title) s.append(el('h2','',title)); root.append(s); return s; };
  const done = () => { onSave(); sync(); };
  /** 滑杆：拖动当帧见效，松手才存 */
  const slider = (to, key, name, color, get, put) => {
    const row = el('label','row'), tag = el('span','name',name), r = /** @type {HTMLInputElement} */ (el('input')), v = el('output'); const show = x => { v.textContent = `${x}%`; r.style.setProperty('--v', `${x}%`); }; if(color){ const dot = el('i'); dot.style.background = color; tag.prepend(dot); r.style.setProperty('--c', color); }
    Object.assign(r, { type:'range', min:'0', max:'100', step:'1' }); row.append(tag, r, v); to.append(row);
    r.addEventListener('input', ()=>{ held = key; put(Number(r.value)/100); show(r.value); sync(); }); r.addEventListener('change', ()=>{ held = ''; done(); }); r.addEventListener('blur', ()=>{ held = ''; });
    return () => { if(held===key) return; const x = String(Math.round(get()*100)); if(r.value!==x) r.value = x; if(v.textContent!==`${x}%`) show(x); };
  };
  const head = el('header'); head.append(el('strong','','灯光')); const shut = button(head, '×', ()=>onClose(), '收起'); shut.setAttribute('aria-label','收起灯光面板'); root.append(head);
  // ---------- 预设 ----------
  const chips = el('div','chips'); root.append(chips); const picks = Object.entries(PRESETS[d.kind]).map(([id,p])=>{ const b = button(chips, p.name, ()=>{ d.pick(id); done(); }); b.dataset.id = id; return b; });
  // ---------- 通道与分区 ----------
  const chan = section('通道'), rows = d.channels.map(c=>slider(chan, c, CH[c][0], CH[c][1], ()=>d.state.ch[c], v=>d.tune({ ch:{ [c]:v } }))); rows.push(slider(chan, 'master', '总亮度', '', ()=>d.state.master, v=>d.tune({ master:v })));
  const zone = section('分区'); ZONES.forEach((n,i)=>rows.push(slider(zone, `z${i}`, n, '', ()=>d.saved.zones[i], v=>d.tune({ zones:d.saved.zones.map((x,j)=>j===i ? v : x) }))));
  // ---------- 光周期 ----------
  const plan = section('光周期'), line = el('div','line'), follow = button(line, '跟随时间', ()=>{ d.follow(d.saved.mode!=='plan'); done(); }, '按本地时间日出、日落'), play = button(line, '看一天', ()=>{ d.preview(!d.previewing); sync(); }, '60 秒看完一天的变化'), now = el('output','now'); line.append(now); plan.append(line);
  const chart = svg('svg', { viewBox:`0 0 ${W} ${H}`, role:'img', 'aria-label':'一天里各通道的亮度' }), curves = svg('g', {}), mark = svg('line', { y1:0, y2:H, class:'mark' }); chart.append(curves, mark); for(const h of [6,12,18]) chart.append(svg('line', { x1:W*h/24, x2:W*h/24, y1:0, y2:H, class:'grid' })); plan.append(chart);
  const axis = el('div','axis'); for(const t of ['0','6','12','18','24']) axis.append(el('span','',t)); plan.append(axis);
  const times = el('div','times'), clock = (name, key) => { const l = el('label','',name), i = /** @type {HTMLInputElement} */ (el('input')); i.type = 'time'; l.append(i); times.append(l); i.addEventListener('change', ()=>{ if(i.value){ d.times({ [key]:i.value.replace(/^0(?=\d:)/,'') }); done(); } }); return () => { const v = d.saved.times[key].padStart(5,'0'); if(document.activeElement!==i && i.value!==v) i.value = v; }; };
  rows.push(clock('开灯','on'), clock('关灯','off')); plan.append(times);
  // ---------- 测光 ----------
  const meter = section('测光'), mline = el('div','line'), probe = button(mline, '放探头', ()=>{ probing = !probing; onProbe(probing); sync(); }, '点缸里任一处，读那里的光强'), value = el('output','ppfd'); mline.append(value); meter.append(mline, el('p','note','光合光强，按参考灯估算'));
  for(const e of ['pointerdown','wheel','keydown']) root.addEventListener(e, v=>v.stopPropagation()); root.addEventListener('keydown', e=>{ if(e.key==='Escape') onClose(); });

  function draw(){
    if(drawn===d.plan) return; drawn = d.plan; curves.replaceChildren(); if(!drawn.length) return;
    for(const c of d.channels){ const pts = []; let top = 0; for(let i=0;i<=96;i++){ const v = lightAt(drawn, i/96*DAY-(i===96 ? 1e-6 : 0))?.ch[c] ?? 0; top = Math.max(top, v); pts.push(`${(i/96*W).toFixed(1)},${(H-2-v*(H-6)).toFixed(1)}`); } if(top>0) curves.append(svg('polyline', { points:pts.join(' '), stroke:CH[c][1] })); }
  }
  function sync(){
    for(const f of rows) f(); for(const b of picks) b.setAttribute('aria-pressed', String(d.saved.mode==='preset' && !d.previewing && b.dataset.id===d.saved.preset));
    follow.setAttribute('aria-pressed', String(d.saved.mode==='plan')); play.setAttribute('aria-pressed', String(d.previewing)); play.textContent = d.previewing ? '停下' : '看一天'; probe.setAttribute('aria-pressed', String(probing)); draw(); tick(true);
  }
  function tick(force=false){
    if(root.hidden) return; if(d.state!==seen){ seen = d.state; for(const f of rows) f(); }                    // 渐变途中滑杆跟着灯走
    const m = d.minute, s = Math.floor(m); if(!force && s===last && !d.previewing) return; last = s; const x = (m/DAY*W).toFixed(1); mark.setAttribute('x1', x); mark.setAttribute('x2', x);
    const t = clockText(m); if(now.textContent!==t) now.textContent = t; if(!d.previewing && play.textContent==='停下') sync();
  }
  return {
    root, sync, tick, get open(){ return !root.hidden; },
    toggle(on=root.hidden){ root.hidden = !on; if(on) sync(); else if(probing){ probing = false; onProbe(false); } },
    /** @param {number|null} v */
    reading(v){ const t = v==null ? '点缸里任一处' : `${v<10 ? v.toFixed(1) : Math.round(v)} µmol/m²/s`; if(value.textContent!==t) value.textContent = probing ? t : ''; },
  };
}
