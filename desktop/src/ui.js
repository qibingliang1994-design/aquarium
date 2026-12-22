/* 桌面界面：全部在右侧。一条竖向主栏（换缸、灯光、喂食、编辑），面板从按钮里长出来，几秒不动整体滑出屏幕。
 * 这里只有文字、图标和操作，玻璃由渲染管线画（glass/）。验收页面（?manual / ?perf）不建 */
import { HX, HZ, WY } from './dims.js';
import { createEditor } from './editor.js';
import { onPlane, waterRay } from './pick.js';
import { pickFields, readStore, writeStore } from './store.js';
import { SCENE_NAMES } from './scenes/index.js';
import { createDirector } from './light/director.js';
import { createDock } from './light/dock.js';
import { icon } from './icons.js';
import { createStage } from './glass/stage.js';
import { createMeter } from './light/meter.js';
import { createLightPanel, enter, slide } from './light/panel.js';
import { cleanSaved, PRESETS } from './light/presets.js';
import './ui.css';

/** 工具栏上的快捷灯光；其余预设在灯光面板里 */
const QUICK = ['day','dusk','night'];
const el = (tag, cls, text) => { const e = document.createElement(tag); if(cls) e.className = cls; if(text) e.textContent = text; return e; };

export function createUI({ def, preset, camera, controls, dom, tank, world, light, lamps, renderer, gi, feed, fish, pipe }){
  const data = readStore(), rail = el('nav','rail'), box = el('div','pick'), tip = el('div','tip'); let hold = 0; rail.setAttribute('aria-label', '水族箱操作'); tip.setAttribute('role', 'status');
  const director = createDirector({ light, saved:cleanSaved(data.lamps[def.id], light.channels, data.light) });
  /** 主栏按钮：图标在上、字在下 */
  const button = (name, text, title, fn, to) => { const b = /** @type {HTMLButtonElement} */ (el('button')); b.type = 'button'; b.title = title; b.append(icon(name), el('span','',text)); b.addEventListener('click', fn); to.append(b); return b; };
  const line = to => { const i = el('i','sep'); i.setAttribute('aria-hidden','true'); to.append(i); };

  // ---------- 看缸 ----------
  const view = el('div','group'), edit = el('div','group'), tanks = el('aside','tanks'); tanks.hidden = true; tanks.setAttribute('aria-label','换缸'); tanks.append(el('strong','','换缸'));
  for(const [id, name] of Object.entries(SCENE_NAMES)){
    const b = /** @type {HTMLButtonElement} */ (el('button','',name)); b.type = 'button'; if(id===def.id) b.setAttribute('aria-current','true');
    b.addEventListener('click', ()=>{ if(id===def.id){ showTanks(false); return; } const u = new URL(location.href); u.searchParams.set('scene', id); location.assign(u); }); tanks.append(b);
  }
  tanks.addEventListener('keydown', e=>{ if(e.key==='Escape'){ e.stopPropagation(); showTanks(false); change.focus(); } });
  const change = button('tanks', '换缸', `换缸（现在是${SCENE_NAMES[def.id]}）`, ()=>showTanks(), view); change.setAttribute('aria-expanded','false'); line(view);
  const set = el('div','set pills'); set.style.setProperty('--n', String(QUICK.length+1)); view.append(set);                // 四个灯光按钮共用一个滑块
  const lights = QUICK.map(id=>{ const { name } = PRESETS[director.kind][id], b = button(id, name, `灯光：${name}`, ()=>{ const auto = director.saved.mode==='plan'; director.pick(id); keepLight(); panel.sync(); if(auto) say(`改为手动：${name}。跟随时间已关`); }, set); b.dataset.id = id; return b; });
  const more = button('light', '灯光', '预设、跟随时间与细调', ()=>showLight(), set); more.setAttribute('aria-expanded', 'false'); line(view);
  const bottom = fish.schools.some(s=>s.spec.id!=='mandarin' && (s.spec.hug!=null || s.spec.bottomRest)) ? 3 : 0;   // 青麒麟不吃沉底片
  const drop = (x, z) => feed.drop(x, z, { wafers:bottom });
  button('feed', '喂食', '撒一撮鱼食（也可以直接点水面附近）', ()=>drop((Math.random()-0.5)*HX*1.1, (Math.random()-0.3)*HZ*0.8), view); const editing = button('edit', '编辑', '编辑造景', ()=>{ showLight(false); showTanks(false); editor.start(); }, view);
  // ---------- 灯光面板与测光 ----------
  const meter = createMeter({ def, light, lamps, renderer, gi, tank, camera, dom, onReading:v=>panel.reading(v) });
  const panel = createLightPanel({ director, screen:def.backdrop.kind==='screen', onSave:()=>keepLight(), onProbe:on=>{ meter.toggle(on); dom.style.cursor = on ? 'crosshair' : ''; }, onClose:()=>{ showLight(false); more.focus(); } });
  const dock = createDock({ camera });
  function showLight(on=!panel.open){ if(on) showTanks(false); panel.toggle(on); dock.toggle(on, ()=>panel.root.getBoundingClientRect().left); more.setAttribute('aria-expanded', String(on)); wake(); }
  function showTanks(on=tanks.hidden){ if(on){ showLight(false); if(tanks.hidden) enter(tanks); } tanks.hidden = !on; change.setAttribute('aria-expanded', String(on)); if(on) /** @type {HTMLElement|null} */ (tanks.querySelector('[aria-current]'))?.focus({ preventScroll:true }); wake(); }
  function keepLight(){ data.lamps[def.id] = director.saved; if(!writeStore(data)) say('保存失败：本地存储不可用，灯光只在这次有效'); sync(); }
  // ---------- 编辑 ----------
  const presets = id => preset.get(id), editor = createEditor({ camera, controls, dom, tank, world, presets, onChange:sync });
  const need = [ button('left', '左转', '滚轮也可以转', ()=>editor.turn(0.12), edit), button('right', '右转', '滚轮也可以转', ()=>editor.turn(-0.12), edit), button('more', '放大', 'Shift + 滚轮', ()=>editor.scale(1.06), edit), button('less', '缩小', 'Shift + 滚轮', ()=>editor.scale(1/1.06), edit), button('reset', '还原', '退回预设摆法', ()=>editor.reset(), edit) ];
  const undo = /** @type {HTMLButtonElement} */ (button('undo', '撤销', 'Ctrl + Z', ()=>editor.undo(), edit));
  line(edit); button('drop', '放弃', '退回编辑前', ()=>editor.stop(false), edit); button('save', '保存', '保存并退出编辑', ()=>{ save(); }, edit).classList.add('main');
  rail.append(view, edit); document.body.append(box, tip, rail, tanks, panel.root);
  const stage = createStage({ glass:pipe.glass, rail, dom }); let telling = false;
  stage.panel(panel.root, ()=>more, ()=>panel.open); stage.panel(tanks, ()=>change, ()=>!tanks.hidden); stage.panel(tip, ()=>null, ()=>telling);

  function save(){
    const s = /** @type {Record<string,any>} */ ({}); for(const { id } of world.ids()){ const now = pickFields(world.get(id)); if(JSON.stringify(now)!==JSON.stringify(preset.get(id))) s[id] = now; }
    const was = data.scenes[def.id]; data.scenes[def.id] = s; if(!writeStore(data)){ data.scenes[def.id] = was; say('保存失败：本地存储不可用，改动只在这次有效', 6000); return; } editor.stop(true); saved();
  }
  /** 保存成功就在按钮上说：换成对勾停 1.8 秒，不另弹提示。读屏从状态区听到 */
  let back = 0; function saved(){ const put = (name, text) => editing.replaceChildren(icon(name), el('span','',text)); put('save', '已保存'); editing.classList.add('did'); tip.textContent = '已保存'; clearTimeout(back); back = window.setTimeout(()=>{ put('edit', '编辑'); editing.classList.remove('did'); }, 1800); }
  let hint = false;                                                   // 编辑提示还挂着：退出编辑时要一起收掉
  let mute = 0; function say(t, ms=2600){ const by = panel.open ? panel.root : tanks.hidden ? rail : tanks; tip.style.right = `calc(${innerWidth-by.offsetLeft}px + var(--gap))`;       // 排在最靠里那一块的左边，不盖住面板
    tip.textContent = t; telling = true; clearTimeout(mute); if(ms) mute = setTimeout(()=>{ telling = false; }, ms); }
  function sync(){
    view.hidden = editor.on; edit.hidden = !editor.on; for(const b of need) b.disabled = !editor.selected; undo.disabled = editor.steps<1; 
    const { mode, preset:now } = director.saved, auto = director.previewing || mode==='plan', name = PRESETS[director.kind][now].name; for(const b of lights) b.setAttribute('aria-pressed', String(!auto && b.dataset.id===now));
    const at = auto ? -1 : QUICK.indexOf(now); slide(set, at<0 ? QUICK.length : at); more.classList.toggle('live', at<0); more.title = `现在是${auto ? '跟随时间' : name+(director.tuned ? '（已调整）' : '')}`;          // 四个灯光按钮里总有一个亮着
    if(editor.on && !editor.selected && !editor.steps) { say('点选石头、沉木或珊瑚，拖动摆放，滚轮旋转，Shift + 滚轮缩放', 0); hint = true; } else if(editor.on || hint) telling = hint = false; wake();
  }
  // ---------- 点水撒食、快捷键、自动隐去 ----------
  let press = /** @type {number[]|null} */ (null);
  dom.addEventListener('pointerdown', e=>{ press = editor.on || e.button!==0 || !tanks.hidden ? null : [e.clientX, e.clientY]; if(!tanks.hidden) showTanks(false); wake(); });
  dom.addEventListener('pointerup', e=>{
    if(!press || Math.hypot(e.clientX-press[0], e.clientY-press[1])>4) return; const r = dom.getBoundingClientRect(), p = camera.position.clone().set((e.clientX-r.left)/r.width*2-1, 1-(e.clientY-r.top)/r.height*2, 0.5).unproject(camera).sub(camera.position).normalize().toArray();
    if(meter.on){ if(!meter.put(p)) say('点缸里的石头、珊瑚或底床'); return; }
    const w = waterRay(camera.position.toArray(), p); if(!w) return; const q = onPlane(w, WY), at = q && w.d[1]>0 ? q : [w.o[0]+w.d[0]*HZ, w.o[2]+w.d[2]*HZ]; drop(Math.max(-HX, Math.min(HX, at[0])), Math.max(-HZ, Math.min(HZ, at[1])));
  });
  addEventListener('keydown', e=>{ if(!editor.on){ if(e.key==='Escape'){ if(panel.open) showLight(false); if(!tanks.hidden) showTanks(false); } return; } if((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='z'){ e.preventDefault(); editor.undo(); } else if(e.key==='Escape') editor.stop(false); });
  /** 主栏留着的理由：指针停在界面上、键盘焦点在里面、开着面板、正在编辑。鼠标点过按钮留下的焦点不算 */
  const busy = () => editor.on || panel.open || !tanks.hidden || [rail, tanks, panel.root].some(e=>e.matches(':hover') || e.querySelector(':focus-visible'));
  function wake(){ stage.show(true); clearTimeout(hold); hold = window.setTimeout(()=>{ if(!busy()) stage.show(false); }, 3500); }
  addEventListener('pointermove', wake); addEventListener('focusin', wake); document.addEventListener('pointerleave', wake); sync(); stage.settle(); let previewing = false, dark = false;

  return {
    editor, director, meter, panel, stage,
    /** 鱼群缸况：只看月光以外的亮度，夜灯下睡 */
    env:() => ({ pellets:feed.pellets, feeder:feed, sleep:director.sleep() }),
    update(dt){ director.update(dt); const now = director.state, dim = now.room<0.15 && !now.screen; if(dim!==dark){ dark = dim; for(const e of [rail, tanks, panel.root]) e.classList.toggle('dim', dim); } panel.tick(); dock.update(dt); meter.update(dt); stage.update(dt); if(previewing!==director.previewing){ previewing = director.previewing; sync(); } const r = editor.frame(); box.hidden = !r; if(r) box.style.cssText = `transform:translate(${r[0].toFixed(1)}px,${r[1].toFixed(1)}px);width:${r[2].toFixed(1)}px;height:${r[3].toFixed(1)}px`; },
  };
}
