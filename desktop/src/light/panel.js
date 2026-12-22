/* 灯光面板：手动（预设）与跟随时间（光周期）二选一，总亮度共用，通道、分区、测光收在“细调”里。只管界面，灯该是什么样全由 director 决定 */
import { PRESETS } from './presets.js';
import { clockText, DAY, lightAt, phaseOf } from './schedule.js';
import { icon } from '../icons.js';

const CH = { white:['白','#e9eef0'], red:['红','#ff6f61'], green:['绿','#6fdc8c'], blue:['蓝','#4fa8ff'], royal:['皇家蓝','#4667ff'], violet:['紫','#a274ff'], moon:['月光','#8fa6d8'] }, ZONES = ['左','中','右'];
const el = (tag, cls, text) => { const e = document.createElement(tag); if(cls) e.className = cls; if(text) e.textContent = text; return e; };
/** 拖到默认值附近这么多（百分点）就吸住；键盘一格一格走，不吸 */
const SNAP = 3;
/** 一组按钮共用一个滑块：记下选中的是第几个，位置由 ui.css 算 @param {HTMLElement} box @param {number} i 负数 = 都没选 */
export const slide = (box, i) => { box.classList.toggle('none', i<0); if(i>=0) box.style.setProperty('--i', String(i)); };
const SVG = 'http://www.w3.org/2000/svg', W = 240, H = 72, svg = (tag, at) => { const e = document.createElementNS(SVG, tag); for(const [k,v] of Object.entries(at)) e.setAttribute(k, String(v)); return e; };

/** 打开时内容依次浮现一次；面板开着时切换内容不重播 @param {HTMLElement} box */
export function enter(box){ box.classList.add('enter'); setTimeout(()=>box.classList.remove('enter'), 520); }

/** @param {{ director:ReturnType<typeof import('./director.js').createDirector>, onSave:()=>void, onProbe:(on:boolean)=>void, onClose:()=>void, screen?:boolean }} o screen 这口缸有背光板 */
export function createLightPanel({ director:d, onSave, onProbe, onClose, screen=false }){
  const wild = d.kind==='wild', title = wild ? '天色' : '灯光', root = el('aside','light'); root.hidden = true; root.setAttribute('aria-label', title); let probing = false, held = '', last = -1, seen = /** @type {any} */ (null), drawn = /** @type {any} */ (null);
  const button = (to, text, fn, title='') => { const b = /** @type {HTMLButtonElement} */ (el('button','',text)); b.type = 'button'; if(title) b.title = title; b.addEventListener('click', fn); to.append(b); return b; };
  const section = (title) => { const s = el('section'); if(title) s.append(el('h2','',title)); root.append(s); return s; };
  const done = () => { onSave(); sync(); };
  /** 当前预设原本的值，滑杆在那里有一道刻度 */
  const plain = () => /** @type {import('./presets.js').Preset} */ (PRESETS[d.kind][d.saved.preset]);
  /** 滑杆：拖动当帧见效，松手才存。home 是默认值 */
  const slider = (to, key, name, color, get, put, home=()=>1) => {
    const row = el('label','row'), tag = el('span','name',name), r = /** @type {HTMLInputElement} */ (el('input')), v = el('output'); const show = x => { v.textContent = `${x}%`; r.style.setProperty('--v', String(x/100)); }; if(color){ const dot = el('i'); dot.style.background = color; tag.prepend(dot); r.style.setProperty('--c', color); }
    Object.assign(r, { type:'range', min:'0', max:'100', step:'1' }); r.setAttribute('aria-label', name); row.append(tag, r, v); to.append(row);
    let drag = false; r.addEventListener('pointerdown', ()=>{ drag = true; }); for(const e of ['pointerup','pointercancel','keydown']) r.addEventListener(e, ()=>{ drag = false; });
    r.addEventListener('input', ()=>{ held = key; const h = Math.round(home()*100); if(drag && Math.abs(Number(r.value)-h)<=SNAP) r.value = String(h); put(Number(r.value)/100); show(r.value); sync(); }); r.addEventListener('change', ()=>{ held = ''; done(); }); r.addEventListener('blur', ()=>{ held = ''; });
    return () => { const h = Math.round(home()*100); r.classList.toggle('tick', h>5 && h<95); r.style.setProperty('--d', String(h/100)); if(held===key) return; const x = String(Math.round(get()*100)); if(r.value!==x) r.value = x; if(v.textContent!==`${x}%`) show(x); };
  };
  const head = el('header'), state = el('span','state'), big = el('b'), small = el('span'); state.append(big, ' ', small); state.setAttribute('role','status'); head.append(el('strong','',title), state);
  const undo = button(head, '还原', ()=>{ d.reset(); done(); shut.focus({ preventScroll:true }); }, '这个预设退回原来的样子'), shut = button(head, '×', ()=>onClose(), '收起'); undo.className = 'undo'; shut.className = 'shut'; shut.setAttribute('aria-label',`收起${title}面板`); root.append(head);
  // ---------- 两种模式：各自只露出用得上的控件 ----------
  const seg = el('div','seg pills'); seg.style.setProperty('--n','2'); seg.setAttribute('role','group'); seg.setAttribute('aria-label','灯光模式'); root.append(seg);
  const hand = button(seg, '手动', ()=>{ d.follow(false); done(); }, wild ? '一直停在选定的时候' : '灯一直保持选定的样子'), follow = button(seg, '跟随时间', ()=>{ d.follow(true); done(); }, '按本地时间日出、日落');
  const chips = el('div','chips pills'); chips.setAttribute('role','group'); chips.setAttribute('aria-label','预设'); chips.style.setProperty('--n', String(Object.keys(PRESETS[d.kind]).length)); root.append(chips); const picks = Object.entries(PRESETS[d.kind]).map(([id,p])=>{ const b = button(chips, '', ()=>{ d.pick(id); done(); }); b.append(icon(/** @type {any} */ (id)), el('span','',p.name)); b.dataset.id = id; return b; });
  // ---------- 光周期 ----------
  const plan = section(''), chart = svg('svg', { viewBox:`0 0 ${W} ${H}`, role:'img', 'aria-label':'一天里各通道的亮度' }), curves = svg('g', {}), mark = svg('line', { y1:0, y2:H, class:'mark' }); chart.append(curves, mark); for(const h of [6,12,18]) chart.append(svg('line', { x1:W*h/24, x2:W*h/24, y1:0, y2:H, class:'grid' })); plan.append(chart);
  const axis = el('div','axis'); for(const t of ['0','6','12','18','24']) axis.append(el('span','',t)); plan.append(axis);
  const times = el('div','times'), clock = (name, key) => { const l = el('label','',name), i = /** @type {HTMLInputElement} */ (el('input')); i.type = 'time'; l.append(i); times.append(l); i.addEventListener('change', ()=>{ if(i.value){ d.times({ [key]:i.value.replace(/^0(?=\d:)/,'') }); done(); } }); return () => { const v = d.saved.times[key].padStart(5,'0'); if(document.activeElement!==i && i.value!==v) i.value = v; }; };
  const rows = [clock(wild ? '日出' : '开灯','on'), clock(wild ? '日落' : '关灯','off')]; plan.append(times);
  const line = el('div','line'), play = button(line, '看一天', ()=>{ d.preview(!d.previewing); sync(); }, '60 秒看完一天的变化'), now = el('output','now'); line.append(now); plan.append(line);
  // ---------- 总亮度：两种模式都能调 ----------
  const main = section(''); rows.push(slider(main, 'master', wild ? '阳光' : '总亮度', '', ()=>d.state.master, v=>d.tune({ master:v }), ()=>d.saved.mode==='plan' ? 1 : plain().master ?? 1));
  // ---------- 背光板：默认跟随主灯，一拖就独立 ----------
  const back = section('背光板'), tied = button(/** @type {HTMLElement} */ (back.firstChild), '跟随主灯', ()=>{ d.backlight(d.saved.screen==null ? d.glow : null); done(); }, '按下时随主灯一起明暗；松开后单独控制，换灯、跟随时间都不影响它'); tied.className = 'toggle'; back.hidden = !screen;
  if(screen){ rows.push(slider(back, 'screen', '亮度', '', ()=>d.glow, v=>d.backlight(v))); back.querySelector('input')?.setAttribute('aria-label', '背光板亮度'); }
  // ---------- 细调：通道、分区、测光，默认收着 ----------
  const fold = button(root, '细调', ()=>{ fine.hidden = !fine.hidden; if(fine.hidden) stopProbe(); sync(); }, '通道、分区与测光'), fine = el('div'); fold.className = 'fold'; fine.hidden = true; fold.hidden = wild; root.append(fine);          // 太阳没有通道和分区可调
  const chan = section('通道'); rows.push(...d.channels.map(c=>slider(chan, c, CH[c][0], CH[c][1], ()=>d.state.ch[c], v=>d.tune({ ch:{ [c]:v } }), ()=>plain().ch[c] ?? 0)));
  const zone = section('分区'), even = button(/** @type {HTMLElement} */ (zone.firstChild), '全亮', ()=>{ d.tune({ zones:[1,1,1] }); done(); }, '三区都回到 100%'); ZONES.forEach((n,i)=>rows.push(slider(zone, `z${i}`, n, '', ()=>d.saved.zones[i], v=>d.tune({ zones:d.saved.zones.map((x,j)=>j===i ? v : x) }))));
  const meter = section('测光'), mline = el('div','line'), probe = button(mline, '放探头', ()=>{ probing = !probing; onProbe(probing); sync(); }, '点缸里任一处，读那里的光强'), value = el('output','ppfd'); mline.append(value); meter.append(mline, el('p','note','光合光强，按参考灯估算')); fine.append(chan, zone, meter);
  const stopProbe = () => { if(probing){ probing = false; onProbe(false); } };
  for(const e of ['pointerdown','wheel','keydown']) root.addEventListener(e, v=>v.stopPropagation()); root.addEventListener('keydown', e=>{ if(e.key==='Escape') onClose(); });

  function draw(){
    if(drawn===d.plan) return; drawn = d.plan; curves.replaceChildren(); if(!drawn.length) return;
    for(const c of d.channels){ const pts = []; let top = 0; for(let i=0;i<=96;i++){ const v = lightAt(drawn, i/96*DAY-(i===96 ? 1e-6 : 0))?.ch[c] ?? 0; top = Math.max(top, v); pts.push(`${(i/96*W).toFixed(1)},${(H-2-v*(H-6)).toFixed(1)}`); } if(top>0) curves.append(svg('polyline', { points:pts.join(' '), stroke:CH[c][1] })); }
  }
  function sync(){
    for(const f of rows) f(); for(const b of picks) b.setAttribute('aria-pressed', String(b.dataset.id===d.saved.preset));
    const auto = d.saved.mode==='plan'; hand.setAttribute('aria-pressed', String(!auto)); follow.setAttribute('aria-pressed', String(auto)); chips.hidden = chan.hidden = auto; slide(seg, auto ? 1 : 0); slide(chips, picks.findIndex(b=>b.dataset.id===d.saved.preset)); plan.hidden = !auto;
    tied.setAttribute('aria-pressed', String(d.saved.screen==null)); undo.hidden = !d.tuned; even.hidden = d.saved.zones.every(v=>v===1); fold.setAttribute('aria-expanded', String(!fine.hidden)); play.setAttribute('aria-pressed', String(d.previewing)); play.textContent = d.previewing ? '停下' : '看一天'; probe.setAttribute('aria-pressed', String(probing)); draw(); tick(true);
  }
  function tick(force=false){
    if(root.hidden) return; if(d.state!==seen){ seen = d.state; for(const f of rows) f(); }                    // 渐变途中滑杆跟着灯走
    const m = d.minute, s = Math.floor(m); if(!force && s===last && !d.previewing) return; last = s; const x = (m/DAY*W).toFixed(1); mark.setAttribute('x1', x); mark.setAttribute('x2', x);
    const at = d.saved.times, p = phaseOf(at, m), still = d.saved.mode!=='plan', name = still ? plain().name : p, more = still ? (d.tuned ? '已调整' : '') : d.previewing ? '' : p==='白天' ? `${at.off} ${wild ? '日落' : '关灯'}` : p==='熄灯' || p==='月光' ? `${at.on} ${wild ? '日出' : '开灯'}` : ''; if(big.textContent!==name) big.textContent = name; if(small.textContent!==more) small.textContent = more;
    const t = clockText(m); if(now.textContent!==t) now.textContent = t; if(!d.previewing && play.textContent==='停下') sync();
  }
  return {
    root, sync, tick, get open(){ return !root.hidden; },
    toggle(on=root.hidden){ if(on && root.hidden) enter(root); root.hidden = !on; if(on) sync(); else stopProbe(); },
    /** @param {number|null} v */
    reading(v){ const t = v==null ? '点缸里任一处' : `${v<10 ? v.toFixed(1) : Math.round(v)} µmol/m²/s`; if(value.textContent!==t) value.textContent = probing ? t : ''; },
  };
}
