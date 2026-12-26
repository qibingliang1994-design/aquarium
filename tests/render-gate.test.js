import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createRenderGate, haltState, SETTLE_FRAMES, LOOK_EVERY } from '../src/systems/render-gate.js';
import { createFrameInputs } from '../src/scene/frame-inputs.js';
import { createFrameClock } from '../src/systems/frame-clock.js';

// 暂停停渲：画面输入没变就不画。这里全部数次数，不计时。

/** 跑 n 帧，返回画了几帧；onDraw 模拟渲染自己会改的东西 */
function run(gate, n, onDraw=()=>{}){
  let drawn=0;
  for(let i=0;i<n;i++) if(gate.due()){ onDraw(); gate.drawn(); drawn++; }
  return drawn;
}

describe('停渲闸门', () => {
  const none=()=>{};
  /** 镜头级变化先画 1 帧（不看场景），静止后再画满收尾 */
  const VIEW_FRAMES=SETTLE_FRAMES+1;

  it('场景级输入：look() 后下一帧就画；没人报信也在 LOOK_EVERY 帧内画', () => {
    let v=0;
    const gate=createRenderGate(none, w=>w.num(v));
    run(gate, 30);
    v=1; gate.look();
    expect(gate.due()).toBe(true); gate.drawn();
    run(gate, 30);
    v=2;
    expect(run(gate, LOOK_EVERY)).toBeGreaterThan(0);
  });

  it('镜头动的同时场景也变：停下后不漏', () => {
    let v=0, o=0, shown=-1;
    const gate=createRenderGate(w=>w.num(v), w=>w.num(o));
    for(let i=0;i<60;i++){ if(i<20) v++; if(i<21) o++; if(gate.due()){ shown=o; gate.drawn(); } }
    expect(shown).toBe(o);
  });

  it('渲染自己改的输入（抖动相位）不会让它停不下来', () => {
    let frame=0;
    const gate=createRenderGate(w=>w.num(frame), w=>w.num(frame));
    expect(run(gate, 100, ()=>{ frame++; })).toBe(VIEW_FRAMES);
  });

  it('指数逼近会停；慢速漂移累计超差后仍会重画', () => {
    let v=1;
    const gate=createRenderGate(w=>w.num(v), none);
    let last=0;
    for(let i=0;i<600;i++){ v*=0.92; if(gate.due()){ gate.drawn(); last=i; } }
    expect(last).toBeLessThan(300);
    let drawn=0;
    for(let i=0;i<100;i++){ v+=1e-10; if(gate.due()){ gate.drawn(); drawn++; } }
    expect(drawn).toBeGreaterThan(0);
  });
});

/** 最小场景 + 假渲染器：properties 里放“编译后的 uniform”，与 three 的取法一致 */
function setup(){
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
  const group=new THREE.Group(), std=new THREE.MeshStandardMaterial(), geo=new THREE.BoxGeometry();
  const mesh=new THREE.Mesh(geo, std);
  const root=new THREE.Group(); root.matrixAutoUpdate=false;
  scene.add(group, root); group.add(mesh);
  const injected={ value:0 }, props=new Map([[std, { uniforms:{ uSkin:injected, roughness:{ value:1 } } }]]);
  const renderer={ properties:props, info:{ render:{ frame:0 } }, shadowMap:{ needsUpdate:false, enabled:true }, toneMapping:4, toneMappingExposure:1,
    clippingPlanes:[], sizes:0, setSize(){ this.sizes++; }, setDrawingBufferSize(){ this.sizes++; } };
  const passes=[{ enabled:true, uniforms:{ uFocus:{ value:1 } } }];
  const inputs=createFrameInputs({ renderer, scene, camera, composer:{ passes } });
  const gate=createRenderGate(inputs.writeView, inputs.writeScene);
  return { camera, group, mesh, root, std, geo, injected, renderer, passes, gate };
}

describe('画面输入收集', () => {
  /** @type {[string, (s:ReturnType<typeof setup>)=>void][]} */
  const changes=[
    ['相机移动', s=>{ s.camera.position.x+=0.01; }],
    ['显隐', s=>{ s.group.visible=false; }],
    ['改顶点', s=>{ s.geo.attributes.position.needsUpdate=true; }],
    ['贴图晚到（换引用）', s=>{ s.std.map=new THREE.Texture(); }],
    ['注入的 uniform', s=>{ s.injected.value=0.5; }],
    ['后期 uniform', s=>{ s.passes[0].uniforms.uFocus.value=2; }],
    ['同尺寸重设画布（会清空）', s=>{ s.renderer.setSize(1, 1); expect(s.renderer.sizes).toBe(1); }],
    ['重设绘图缓冲区', s=>{ s.renderer.setDrawingBufferSize(1, 1, 1); expect(s.renderer.sizes).toBe(1); }],
  ];
  it.each(changes)('%s：下一帧就重画，画完再停', (_name, change) => {
    const s=setup();
    run(s.gate, 30);
    expect(run(s.gate, 30)).toBe(0);
    change(s); s.gate.look();
    expect(s.gate.due()).toBe(true); s.gate.drawn();
    expect(run(s.gate, 30)).toBeGreaterThanOrEqual(SETTLE_FRAMES-1);
    expect(run(s.gate, 30)).toBe(0);
  });

  it('不影响画面的改动不重画：藏起来的物体、没更新矩阵的手动物件', () => {
    const s=setup();
    s.group.visible=false;
    run(s.gate, 30);
    s.mesh.position.x=5; s.std.roughness=0.1; s.root.position.x=1;
    expect(run(s.gate, 30)).toBe(0);
  });
});

describe('画面该不该定住', () => {
  it('暂停时换机位再开对话框，镜头先走完，模拟仍停着', () => {
    expect(haltState({ paused:true, dialog:true, busy:true })).toEqual({ covered:false, still:true });
  });

  it('打开对话框：画完收尾就不再画；关闭后第一帧就画，每帧都画', () => {
    let time=0, dialog=false;
    const gate=createRenderGate(w=>w.num(time), w=>w.num(time));
    /** 与 main.js 的 frame 同一顺序 */
    const frames=(/** @type {number} */ n)=>{
      let drawn=0;
      for(let i=0;i<n;i++){
        const { still }=haltState({ paused:false, dialog, busy:false });
        if(!still) time+=1/60;
        if(still && !gate.due()) continue;
        drawn++;
        if(still) gate.drawn(); else gate.reset();
      }
      return drawn;
    };
    expect(frames(10)).toBe(10);
    for(let k=0;k<20;k++){                         // 反复开关不留尾巴
      dialog=true;
      expect(frames(60)).toBe(SETTLE_FRAMES+1);
      expect(frames(60)).toBe(0);
      const t=time;
      dialog=false;
      expect(frames(1)).toBe(1);
      expect(time-t).toBeCloseTo(1/60);            // 接着原处走，不补时间
      expect(frames(10)).toBe(10);
    }
  });
});

describe('停渲时的帧率采样', () => {
  it('空转帧不出 FPS 样，恢复后从新窗口算起', () => {
    const c=createFrameClock();
    for(let i=0;i<20;i++) c.tick(1/60, true);
    for(let i=0;i<120;i++){ expect(c.tick(1/60, true).fps).toBeNull(); c.skip(); }
    const out=[];
    for(let i=0;i<16;i++) out.push(c.tick(1/30, true).fps);     // 恢复后真实 30 帧
    expect(out.filter(f=>f!=null)).toEqual([30]);
  });
});
