/* 桌面界面：底部一条工具栏（换缸、灯光、喂食、编辑），几秒不动自动隐去。验收页面（?manual / ?perf）不建 */
import { HX, HZ, WY } from './dims.js';
import { createEditor } from './editor.js';
import { onPlane, waterRay } from './pick.js';
import { pickFields, readStore, writeStore } from './store.js';
import { SCENE_NAMES } from './scenes/index.js';
import { createDirector } from './light/director.js';
import { createDock } from './light/dock.js';
import { createMeter } from './light/meter.js';
import { createLightPanel } from './light/panel.js';
import { cleanSaved, PRESETS } from './light/presets.js';
import './ui.css';

/** 工具栏上的快捷灯光；其余预设在灯光面板里 */
const QUICK = ['day','dusk','night'];
const el = (tag, cls, text) => { const e = document.createElement(tag); if(cls) e.className = cls; if(text) e.textContent = text; return e; };

export function createUI({ def, preset, camera, controls, dom, tank, world, light, lamps, renderer, gi, feed, fish }){
  const data = readStore(), bar = el('div','bar'), box = el('div','pick'), tip = el('div','tip'); let hold = 0;
  const director = createDirector({ light, saved:cleanSaved(data.lamps[def.id], light.channels, data.light) });
  const button = (text, title, fn, to=bar) => { const b = /** @type {HTMLButtonElement} */ (el('button','',text)); b.type = 'button'; b.title = title; b.addEventListener('click', fn); to.append(b); return b; };

  // ---------- 看缸 ----------
  const view = el('div','group'), edit = el('div','group'), pickScene = /** @type {HTMLSelectElement} */ (el('select')); pickScene.title = '换缸'; pickScene.setAttribute('aria-label', '换缸');
  for(const [id, name] of Object.entries(SCENE_NAMES)){ const o = /** @type {HTMLOptionElement} */ (el('option','',name)); o.value = id; o.selected = id===def.id; pickScene.append(o); }
  pickScene.addEventListener('change', ()=>{ const u = new URL(location.href); u.searchParams.set('scene', pickScene.value); location.assign(u); });
  view.append(pickScene); const lights = QUICK.map(id=>{ const { name } = PRESETS[director.kind][id], b = button(name, `灯光：${name}`, ()=>{ director.pick(id); keepLight(); panel.sync(); }, view); b.dataset.id = id; return b; });
  const more = button('灯光', '通道、分区、光周期与测光', ()=>showLight(), view); more.setAttribute('aria-expanded', 'false');
  const bottom = fish.schools.some(s=>s.spec.hug!=null || s.spec.bottomRest) ? 3 : 0;
  const drop = (x, z) => feed.drop(x, z, { wafers:bottom });
  button('喂食', '撒一撮鱼食（也可以直接点水面附近）', ()=>drop((Math.random()-0.5)*HX*1.1, (Math.random()-0.3)*HZ*0.8), view); button('编辑', '编辑造景', ()=>{ showLight(false); editor.start(); }, view);
  // ---------- 灯光面板与测光 ----------
  const meter = createMeter({ def, light, lamps, renderer, gi, tank, camera, dom, onReading:v=>panel.reading(v) });
  const panel = createLightPanel({ director, onSave:()=>keepLight(), onProbe:on=>{ meter.toggle(on); dom.style.cursor = on ? 'crosshair' : ''; }, onClose:()=>{ showLight(false); more.focus(); } });
  const dock = createDock({ camera });
  function showLight(on=!panel.open){ panel.toggle(on); dock.toggle(on, ()=>panel.root.getBoundingClientRect().left); more.setAttribute('aria-expanded', String(on)); wake(); }
  function keepLight(){ data.lamps[def.id] = director.saved; if(!writeStore(data)) say('保存失败：本地存储不可用，灯光只在这次有效'); sync(); }
  // ---------- 编辑 ----------
  const presets = id => preset.get(id), editor = createEditor({ camera, controls, dom, tank, world, presets, onChange:sync });
  const need = [ button('左转', '滚轮也可以转', ()=>editor.turn(0.12), edit), button('右转', '滚轮也可以转', ()=>editor.turn(-0.12), edit), button('放大', 'Shift + 滚轮', ()=>editor.scale(1.06), edit), button('缩小', 'Shift + 滚轮', ()=>editor.scale(1/1.06), edit), button('还原此件', '退回预设摆法', ()=>editor.reset(), edit) ];
  const undo = /** @type {HTMLButtonElement} */ (button('撤销', 'Ctrl + Z', ()=>editor.undo(), edit));
  button('放弃', '退回编辑前', ()=>editor.stop(false), edit); button('保存', '保存并退出编辑', ()=>{ save(); }, edit).classList.add('main');
  bar.append(view, edit); document.body.append(box, tip, bar, panel.root);

  function save(){
    const s = /** @type {Record<string,any>} */ ({}); for(const { id } of world.ids()){ const now = pickFields(world.get(id)); if(JSON.stringify(now)!==JSON.stringify(preset.get(id))) s[id] = now; }
    data.scenes[def.id] = s; if(!writeStore(data)){ say('保存失败：本地存储不可用，改动只在这次有效'); return; } editor.stop(true); say('已保存');
  }
  let mute = 0; function say(t, ms=2600){ tip.textContent = t; tip.classList.add('on'); clearTimeout(mute); if(ms) mute = setTimeout(()=>tip.classList.remove('on'), ms); }
  function sync(){
    view.hidden = editor.on; edit.hidden = !editor.on; for(const b of need) b.disabled = !editor.selected; undo.disabled = editor.steps<1; for(const b of lights) b.setAttribute('aria-pressed', String(director.saved.mode==='preset' && b.dataset.id===director.saved.preset));
    if(editor.on && !editor.selected && !editor.steps) say('点选石头、沉木或珊瑚，拖动摆放，滚轮旋转，Shift + 滚轮缩放', 0); else if(editor.on) tip.classList.remove('on'); wake();
  }
  // ---------- 点水撒食、快捷键、自动隐去 ----------
  let press = /** @type {number[]|null} */ (null);
  dom.addEventListener('pointerdown', e=>{ press = editor.on || e.button!==0 ? null : [e.clientX, e.clientY]; wake(); });
  dom.addEventListener('pointerup', e=>{
    if(!press || Math.hypot(e.clientX-press[0], e.clientY-press[1])>4) return; const r = dom.getBoundingClientRect(), p = camera.position.clone().set((e.clientX-r.left)/r.width*2-1, 1-(e.clientY-r.top)/r.height*2, 0.5).unproject(camera).sub(camera.position).normalize().toArray();
    if(meter.on){ if(!meter.put(p)) say('点缸里的石头、珊瑚或底床'); return; }
    const w = waterRay(camera.position.toArray(), p); if(!w) return; const q = onPlane(w, WY), at = q && w.d[1]>0 ? q : [w.o[0]+w.d[0]*HZ, w.o[2]+w.d[2]*HZ]; drop(Math.max(-HX, Math.min(HX, at[0])), Math.max(-HZ, Math.min(HZ, at[1])));
  });
  addEventListener('keydown', e=>{ if(!editor.on){ if(e.key==='Escape' && panel.open) showLight(false); return; } if((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='z'){ e.preventDefault(); editor.undo(); } else if(e.key==='Escape') editor.stop(false); });
  function wake(){ bar.classList.add('on'); clearTimeout(hold); if(!editor.on) hold = window.setTimeout(()=>{ if(!bar.matches(':hover, :focus-within')) bar.classList.remove('on'); }, 3500); }
  addEventListener('pointermove', wake); sync();

  return {
    editor, director, meter, panel,
    /** 鱼群缸况：只看月光以外的亮度，夜灯下睡 */
    env:() => ({ pellets:feed.pellets, feeder:feed, sleep:director.sleep() }),
    update(dt){ director.update(dt); panel.tick(); dock.update(dt); meter.update(dt); const r = editor.frame(); box.hidden = !r; if(r) box.style.cssText = `transform:translate(${r[0].toFixed(1)}px,${r[1].toFixed(1)}px);width:${r[2].toFixed(1)}px;height:${r[3].toFixed(1)}px`; },
  };
}
