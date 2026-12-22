import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { BoxGeometry, BufferAttribute, BufferGeometry, Euler, Matrix4, Mesh, PerspectiveCamera, Quaternion, Vector3 } from 'three';
import { onBed, onPlane, waterRay } from '../desktop/src/pick.js';
import { entryPane, warpPoint } from '../desktop/src/optics.js';
import { createEditor, moved, outline, scaled, turned } from '../desktop/src/editor.js';
import { createWorld } from '../desktop/src/world.js';
import { pickFields, readStore, withSaved, writeStore } from '../desktop/src/store.js';
import { HX, HZ, TH } from '../desktop/src/dims.js';

const unit = v => { const l = Math.hypot(...v); return v.map(x=>x/l); }, mem = () => { const m = new Map(); return { getItem:k=>m.get(k) ?? null, setItem:(k,v)=>m.set(k,v) }; };

/** 三个点一个三角形 */
const mesh = pts => new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(pts.flat()),3));

describe('桌面端拾取：点的是看见的位置', () => {
  it.each([[[0,1.15,9],1],[[5.4,1.9,0.4],2],[[-5.2,1.3,0.1],3],[[0.2,5.5,0.3],4]])('相机 %j：朝视位置看过去，折进水里正好经过真实位置', (cam, pane) => {
    for(const P of [[0.4,0.6,-0.3],[-0.8,1.1,0.4],[1.2,0.3,0]]){
      const dir = unit(warpPoint(P, cam, pane).map((v,i)=>v-cam[i])), w = waterRay(cam, dir); expect(entryPane(cam, dir)).toBe(pane); expect(w).not.toBeNull();
      const t = P.reduce((s,v,i)=>s+(v-w.o[i])*w.d[i], 0), miss = Math.hypot(...P.map((v,i)=>v-w.o[i]-w.d[i]*t)); expect(miss).toBeLessThan(2e-3);
    }
  });
  it('没碰到缸返回空；落到床面与水平面的点对得上', () => {
    expect(waterRay([0,1,9],[0,1,0])).toBeNull(); const w = waterRay([0,3,5], unit([0,-0.6,-1]));
    const q = onBed(w, ()=>0.3), p = onPlane(w, 0.3); expect(q[0]).toBeCloseTo(p[0],3); expect(q[1]).toBeCloseTo(p[1],3);
  });
});
describe('桌面端编辑', () => {
  it('挪动夹在玻璃内，写死高度的跟着床面起伏', () => {
    expect(moved({ x:0, z:0 }, 99, -99, ()=>0)).toEqual({ x:HX-0.10, z:-HZ+0.10 });
    expect(moved({ x:0, z:0, y:0.4 }, 1, 0, x=>0.1*x).y).toBeCloseTo(0.5,6);
    expect(moved({ base:[0,0.5,0], dir:[0,0,1], s:1 }, 1, 0.2, ()=>0)).toEqual({ base:[1,0.5,0.2] });
  });
  it('按物件外廓限位：整件留在玻璃内，伸出缸口的枝梢不算，比缸宽的居中', () => {
    const m = new Matrix4().makeTranslation(0.5,0,0.2), r = outline(mesh([[-0.4,0.2,-0.1],[0.6,0.2,0.1],[0,0.3,0],[3,5,0],[3,5.2,0],[3.1,5,0]]), m, [0.5,0.2])(0); [-0.4,0.6,-0.1,0.1].forEach((v,i)=>expect(r[i]).toBeCloseTo(v,6));
    const a = moved({ x:0, z:0 }, 99, -99, ()=>0, r); expect(a.x+r[1]).toBeLessThan(HX); expect(a.x+r[1]).toBeGreaterThan(HX-0.01); expect(a.z+r[2]).toBeGreaterThan(-HZ);
    expect(moved({ x:0, z:0 }, -99, 0, ()=>0, r).x+r[0]).toBeGreaterThan(-HX); expect(moved({ x:0, z:0 }, 1, 0, ()=>0, [-9,9,0,0]).x).toBeCloseTo(0,9);
  });
  it('跨过缸口的三角边按交点算：两头的顶点一个在缸口上、一个在里侧，中间那段照样限位', () => {
    const f = outline(mesh([[0,TH-1,0],[1,TH+1,0],[0,TH-1,0.01]]), new Matrix4(), [0,0]); expect(f.flat).toBe(false); expect(f(0)[1]).toBeCloseTo(0.5,6);
    for(const dy of [-0.5,-0.31,0.2,0.47]){ const e = f(dy)[1], real = 0.5-dy/2; expect(e).toBeGreaterThanOrEqual(real-1e-6); expect(e).toBeLessThan(real+0.006); }        // 只会多算、不会少算，最多差一档
    expect(outline(mesh([[0,0,0],[1,0.5,0],[0,0.5,1]]), new Matrix4(), [0,0]).flat).toBe(true);
  });
  it('拖向低处：落回玻璃之间的枝梢也要留在缸内；往高处拖又能探出去', () => {
    const slope = x => 0.25-0.2*x, geo = mesh([[0,0,0],[0.1,1,0],[0,1,0.1],[0.1,1,0],[0.9,TH+0.1-slope(0),0],[0.9,TH+0.12-slope(0),0.02]]), f = outline(geo, new Matrix4().makeTranslation(0,slope(0),0), [0,0]), reach = (x, z) => f(slope(x)-slope(0));
    const tip = x => [x+0.9, TH+0.1-slope(0)+slope(x)], a = moved({ x:0, z:0 }, 1.9, 0, slope, reach); expect(tip(a.x)[1]).toBeLessThan(TH); expect(tip(a.x)[0]).toBeLessThan(HX);
    const still = moved({ x:0, z:0 }, 1.9, 0, slope, f(0)); expect(tip(still.x)[0]).toBeGreaterThan(HX);                       // 反例：只按按下时的高度算，枝梢就穿出侧玻璃
    const up = moved({ x:0, z:0 }, 1.9, 0, x=>slope(-x), (x)=>f(slope(-x)-slope(0))); expect(up.x+0.9).toBeGreaterThan(HX);
  });
  it('旋转与缩放可逆，缩放有上下限', () => {
    expect(turned({ rot:[0.1,1,0.2] }, 0.3).rot).toEqual([0.1,1.3,0.2]);
    const d = turned({ base:[0,0,0], dir:[1,0.2,0] }, 0.7).dir, b = turned({ base:[0,0,0], dir:d }, -0.7).dir; [1,0.2,0].forEach((v,i)=>expect(b[i]).toBeCloseTo(v,9));
    expect(scaled({ s:4 }, 100, 4).s).toBeCloseTo(7.2,9); expect(scaled({ s:[1,2,3] }, 0.01, [1,2,3]).s).toEqual([0.5,1,1.5]);
  });
});
/* ---------- 编辑器整套交互：真的 createEditor + createWorld，渲染部分换成计数桩 ---------- */
function rig(){
  const defs = [{ id:'a', a:'r', x:-1, z:0, y:0.3, s:1, rot:[0,0,0] },{ id:'b', a:'r', x:1, z:0, y:0.3, s:[1,1,1] },{ id:'bar', a:'r', x:0, z:0.4, y:1.4, s:1, rot:[0,0,0] }], count = { full:0, fish:0 }, on = /** @type {Record<string,(e:any)=>void>} */ ({});
  const preset = new Map(defs.map(d=>[d.id, pickFields(JSON.parse(JSON.stringify(d)))])), box = new BoxGeometry(0.4,0.4,0.4), long = new BoxGeometry(1.0,0.2,0.2);
  const list = defs.map(def=>{ const e = { id:def.id, kind:'rock', def, solid:[], hi:new Mesh(def.id==='bar' ? long : box), place(){ const s = Array.isArray(def.s) ? def.s : [def.s,def.s,def.s]; e.hi.matrix.compose(new Vector3(def.x,def.y,def.z), new Quaternion().setFromEuler(new Euler(...(def.rot ?? [0,0,0]),'YXZ')), new Vector3(...s)); e.hi.matrixWorld.copy(e.hi.matrix); return e; } }; return e.place(); });
  const get = id => list.find(e=>e.id===id), tank = { hard:{ list, get }, terrain:{ base:()=>0.1, bedY:()=>0.1 }, bedY:()=>0.1, bedAlbedo:()=>[0.1,0.1,0.1], voxParts:()=>[], solids:()=>[], passages:()=>[], hosts:()=>[],
    edit(id, patch, { live=false }={}){ const e = get(id); Object.assign(e.def, patch); e.place(); if(!live) count.full++; return e; } };
  const none = () => {}, world = createWorld({ tank, images:{ refresh:none }, lamps:{ invalidate:none }, gi:{ revoxel:none, restart:none }, fish:{ rebuildSolids:()=>{ count.fish++; } }, pipe:{ cut:none } });
  const camera = new PerspectiveCamera(30, 16/9, 0.05, 40); camera.position.set(0,0.9,7); camera.lookAt(0,0.9,0); camera.updateMatrixWorld();
  const dom = { addEventListener:(n,f)=>{ on[n] = f; }, setPointerCapture:none, getBoundingClientRect:()=>({ left:0, top:0, width:1600, height:900 }) }, controls = { enabled:true };
  const editor = createEditor({ camera, controls, dom, tank, world, presets:id=>preset.get(id), onChange:none }); editor.start();
  const px = id => { const d = get(id).def, v = new Vector3(...warpPoint([d.x,d.y,d.z], camera.position.toArray(), 1)).project(camera); return [(v.x+1)*800, (1-v.y)*450]; };
  const ev = (x, y, o={}) => ({ button:0, pointerId:1, clientX:x, clientY:y, timeStamp:performance.now(), preventDefault:none, stopImmediatePropagation:none, ...o });
  return { editor, world, count, get, preset, controls, ev, on, all:()=>JSON.stringify(defs), press(id){ on.pointerdown(ev(...px(id))); expect(editor.selected).toBe(id); return px(id); }, lift(x=0, y=0){ on.pointerup(ev(x,y)); }, click(id){ const p = this.press(id); this.lift(...p); }, wheel(dy, shiftKey=false){ on.wheel(ev(0,0,{ deltaY:dy, deltaX:0, shiftKey })); } };
}
describe('桌面端编辑器：撤销、限位与重算次数', () => {
  beforeEach(()=>{ vi.useFakeTimers(); vi.stubGlobal('requestAnimationFrame', f=>setTimeout(f,16)); vi.stubGlobal('cancelAnimationFrame', clearTimeout); });
  afterEach(()=>{ vi.useRealTimers(); });
  it('滚完马上换选另一件再滚：两件各记一步，都能撤销，放弃也还原', () => {
    const r = rig(), start = r.all(); r.click('a'); r.wheel(100); r.wheel(100); r.click('b'); r.wheel(100); expect(r.editor.steps).toBe(2); const b = r.get('b').def.rot[1]; expect(b).toBeCloseTo(0.07,9);
    r.editor.undo(); expect(r.get('b').def.rot).toBeUndefined(); expect(r.get('a').def.rot[1]).toBeCloseTo(0.14,9); r.editor.undo(); expect(r.all()).toBe(start);
    r.wheel(100); r.click('a'); r.wheel(-100,true); r.editor.stop(false); expect(r.all()).toBe(start);
  });
  it('滚完马上撤销再滚：新的一串重新记一步', () => { const r = rig(), start = r.all(); r.click('a'); r.wheel(100); r.editor.undo(); expect(r.editor.steps).toBe(0); r.wheel(100); expect(r.editor.steps).toBe(1); r.editor.undo(); expect(r.all()).toBe(start); });
  it('停手后整套重算只做一遍：一串滚轮、贴壁放大、拖动松手都一样', () => {
    const r = rig(); r.click('a'); for(let i=0;i<5;i++){ r.wheel(100); vi.advanceTimersByTime(40); } expect(r.count.full).toBe(0); vi.advanceTimersByTime(1000); expect(r.count).toEqual({ full:1, fish:1 }); expect(r.editor.steps).toBe(1); r.wheel(100); expect(r.editor.steps).toBe(2); r.editor.undo(); expect(r.count.full).toBe(2); r.count.full = 1;
    const [x,y] = r.press('a'); r.on.pointermove(r.ev(x-900,y)); vi.advanceTimersByTime(20); r.lift(); expect(r.count.full).toBe(2); vi.advanceTimersByTime(1000); expect(r.count.full).toBe(2);
    const at = r.get('a').def.x; r.editor.scale(1.5); expect(r.get('a').def.x).toBeGreaterThan(at+0.05); vi.advanceTimersByTime(1000); expect(r.count.full).toBe(3);
  });
  it('贴壁旋转、放大：外廓变了就往里让，始终在玻璃内；一步撤销连位置一起还原', () => {
    const r = rig(); r.editor.start(); r.click('bar'); r.editor.turn(Math.PI/2); vi.advanceTimersByTime(300); const [x,y] = r.press('bar'); r.on.pointermove(r.ev(x-1500,y)); vi.advanceTimersByTime(20); r.lift(); const before = JSON.stringify(r.get('bar').def), x0 = r.get('bar').def.x; expect(x0).toBeLessThan(-HX+0.12);
    const left = () => { const e = r.get('bar'); return x=>e.def.x+outline(e.hi.geometry, e.hi.matrix, [e.def.x,e.def.z])(0)[x]; }; for(let i=0;i<12;i++){ r.wheel(100); expect(left()(0)).toBeGreaterThan(-HX); } expect(r.get('bar').def.x).toBeGreaterThan(x0+0.2);
    for(let i=0;i<9;i++){ r.wheel(-100,true); expect(left()(0)).toBeGreaterThan(-HX); expect(r.get('bar').def.z+outline(r.get('bar').hi.geometry, r.get('bar').hi.matrix, [r.get('bar').def.x,r.get('bar').def.z])(0)[3]).toBeLessThan(HZ); }
    r.editor.undo(); expect(JSON.stringify(r.get('bar').def)).toBe(before);
  });
  it('拖动中滚轮无效；到了缩放上下限不再记步；点一下没拖动也不记', () => {
    const r = rig(), [x,y] = r.press('a'); r.on.pointermove(r.ev(x+40,y)); vi.advanceTimersByTime(20); r.wheel(100); r.wheel(100,true); expect(r.get('a').def.rot).toEqual([0,0,0]); expect(r.get('a').def.s).toBe(1); r.lift(); expect(r.editor.steps).toBe(1); expect(r.controls.enabled).toBe(true);
    for(let i=0;i<12;i++) r.editor.scale(1.5); expect(r.get('a').def.s).toBe(1.8); expect(r.editor.steps).toBe(3); r.click('b'); expect(r.editor.steps).toBe(3);
  });
  it('还原此件清掉多出来的键；保存后撤销栈清空，下一次编辑撤不到上一次', () => {
    const r = rig(); r.click('b'); r.editor.turn(0.3); expect(r.get('b').def.rot).toBeDefined(); r.editor.reset(); expect('rot' in r.get('b').def).toBe(false); expect(pickFields(r.get('b').def)).toEqual(r.preset.get('b')); const n = r.editor.steps; r.editor.reset(); expect(r.editor.steps).toBe(n);
    r.editor.turn(0.3); r.editor.stop(true); const saved = r.all(); expect(r.world.undo()).toBe(false); r.editor.start(); r.editor.undo(); expect(r.all()).toBe(saved);
  });
  it('放弃多步只重算一遍；拖到一半按 Esc 也整体还原', () => {
    const r = rig(), start = r.all(); r.click('a'); r.editor.turn(0.1); r.editor.turn(0.1); vi.advanceTimersByTime(300); const n = r.count.full, [x,y] = r.press('b'); r.on.pointermove(r.ev(x+60,y)); vi.advanceTimersByTime(20); expect(r.get('b').def.x).not.toBe(1);
    r.on.pointermove(r.ev(x+90,y)); r.editor.stop(false); expect(r.all()).toBe(start); expect(r.count.full).toBe(n+1); vi.advanceTimersByTime(1000); expect(r.all()).toBe(start); expect(r.count.full).toBe(n+1); expect(r.controls.enabled).toBe(true);
  });
});
describe('桌面端存档', () => {
  const def = /** @type {any} */ ({ id:'t', rocks:[{ a:'r', x:0, z:0, s:1 },{ a:'r', x:1, z:0, s:1 }], wood:[{ id:'main', a:'w', x:0, z:0, s:2 }] });
  it('只改动过的并进去，原预设不变，坏数据忽略', () => {
    const out = withSaved(def, { 'rock-1':{ x:0.5, a:'evil', s:'x', rot:[0,NaN,0] }, main:{ z:0.3 }, 'rock-9':{ x:1 }, 'rock-0':null });
    expect(out.rocks[1]).toEqual({ a:'r', x:0.5, z:0, s:1 }); expect(out.wood[0].z).toBe(0.3); expect(out.rocks[0]).toEqual(def.rocks[0]); expect(def.rocks[1].x).toBe(1); expect(withSaved(def, undefined)).toBe(def);
  });
  it('读写往返；存储损坏或写不进去时不抛错', () => {
    const s = mem(), d = { light:'dusk', sound:true, lamps:{ t:{ mode:'plan' } }, scenes:{ t:{ main:pickFields({ x:1, z:2, s:[1,2,3], a:'w' }) } } }; expect(writeStore(d, s)).toBe(true); expect(readStore(s)).toEqual(d);
    s.setItem('aquarium.desktop.v1', '{坏'); expect(readStore(s)).toEqual({ light:null, sound:false, lamps:{}, scenes:{} }); expect(writeStore(d, { setItem(){ throw new Error('满'); } })).toBe(false);
  });
});
