import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { FrameSnapshot, createRenderGate, haltState, SETTLE_FRAMES, LOOK_EVERY } from '../src/systems/render-gate.js';
import { createFrameInputs, writeValue } from '../src/scene/frame-inputs.js';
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

  it('输入不变：收尾几帧后一直不画', () => {
    const gate=createRenderGate(w=>w.num(1), w=>w.num(1));
    expect(run(gate, 300)).toBe(VIEW_FRAMES);
    expect(run(gate, 300)).toBe(0);
  });

  it('镜头级输入变了下一帧就画', () => {
    let v=0;
    const gate=createRenderGate(w=>w.num(v), none);
    run(gate, 10);
    v=1;
    expect(gate.due()).toBe(true); gate.drawn();
    expect(run(gate, 20)).toBe(VIEW_FRAMES-1);
  });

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

  it('收尾途中场景又变：最后一次变化也画满', () => {
    let v=0;
    const gate=createRenderGate(none, w=>w.num(v));
    run(gate, 30);
    v=1; gate.look();
    expect(gate.due()).toBe(true); gate.drawn();
    v=2;
    expect(run(gate, 30)).toBe(SETTLE_FRAMES);
  });

  it('镜头在动时不扫场景；静止时每 LOOK_EVERY 帧才扫一次', () => {
    let v=0, scans=0;
    const gate=createRenderGate(w=>w.num(v), w=>{ scans++; w.num(1); });
    for(let i=0;i<50;i++){ v++; expect(gate.due()).toBe(true); gate.drawn(); }
    expect(scans).toBe(0);
    run(gate, 20); scans=0;
    run(gate, 10*LOOK_EVERY);
    expect(scans).toBe(10);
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

  it('reset 后从头画（继续播放、工具逐帧调用之后）', () => {
    const gate=createRenderGate(w=>w.num(1), w=>w.num(1));
    run(gate, 10); gate.reset();
    expect(run(gate, 10)).toBe(VIEW_FRAMES);
  });

  it('NaN 等于 NaN，无穷大不等于有限值，长度不同算变', () => {
    const s=new FrameSnapshot(), same=(a, b)=>{ s.record(w=>a.forEach(x=>w.num(x))); return s.matches(w=>b.forEach(x=>w.num(x))); };
    expect(same([NaN], [NaN])).toBe(true);
    expect(same([NaN], [1])).toBe(false);
    expect(same([Infinity], [5])).toBe(false);
    expect(same([5], [Infinity])).toBe(false);
    expect(same([1, 2], [1])).toBe(false);
    expect(same([1], [1, 2])).toBe(false);
  });
});

/** 最小场景 + 假渲染器：properties 里放“编译后的 uniform”，与 three 的取法一致 */
function setup(){
  const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
  scene.background=new THREE.Color(0); scene.fog=new THREE.FogExp2(0, 0.05); scene.environment=new THREE.Texture();
  const group=new THREE.Group(), std=new THREE.MeshStandardMaterial(), geo=new THREE.BoxGeometry();
  const mesh=new THREE.Mesh(geo, std);
  const inst=new THREE.InstancedMesh(geo, new THREE.ShaderMaterial({ uniforms:{ uK:{ value:1 }, tA:{ value:null } } }), 4);
  const root=new THREE.Group(); root.matrixAutoUpdate=false;
  const light=new THREE.SpotLight(); light.castShadow=true;
  scene.add(group, light, root); group.add(mesh, inst);
  const injected={ value:0 }, props=new Map([[std, { uniforms:{ uSkin:injected, roughness:{ value:1 } } }]]);
  const renderer={ properties:props, info:{ render:{ frame:0 } }, shadowMap:{ needsUpdate:false, enabled:true }, toneMapping:4, toneMappingExposure:1,
    clippingPlanes:[], sizes:0, setSize(){ this.sizes++; }, setDrawingBufferSize(){ this.sizes++; } };
  const ao={ uniforms:{ uRadius:{ value:0.2 } } };
  const passes=[{ enabled:true, uniforms:{ uFocus:{ value:1 } } }, { enabled:true, aoK:0.9, ao, target:{ width:2, height:2, samples:0 }, source:{ texture:new THREE.Texture() } }];
  const inputs=createFrameInputs({ renderer, scene, camera, composer:{ passes } });
  const gate=createRenderGate(inputs.writeView, inputs.writeScene);
  return { scene, camera, group, mesh, inst, root, light, std, geo, injected, renderer, passes, ao, inputs, gate };
}

describe('画面输入收集', () => {
  /** @type {[string, (s:ReturnType<typeof setup>)=>void][]} */
  const changes=[
    ['相机移动', s=>{ s.camera.position.x+=0.01; }],
    ['相机投影', s=>{ s.camera.fov=30; s.camera.updateProjectionMatrix(); }],
    ['物体移动', s=>{ s.mesh.position.y=1; }],
    ['手动矩阵的物件', s=>{ s.root.position.x=1; s.root.updateMatrix(); }],
    ['显隐', s=>{ s.group.visible=false; }],
    ['加物件', s=>{ s.root.add(new THREE.Group()); }],
    ['删物件', s=>{ s.mesh.removeFromParent(); }],
    ['换几何', s=>{ s.mesh.geometry=s.geo.clone(); }],
    ['换同尺寸的顶点缓冲', s=>{ s.geo.setAttribute('position', s.geo.attributes.position.clone()); }],
    ['改顶点', s=>{ s.geo.attributes.position.needsUpdate=true; }],
    ['绘制范围', s=>{ s.geo.setDrawRange(0, 3); }],
    ['实例数', s=>{ s.inst.count=2; }],
    ['实例矩阵', s=>{ s.inst.instanceMatrix.needsUpdate=true; }],
    ['实例颜色', s=>{ s.inst.setColorAt(0, new THREE.Color(1, 0, 0)); }],
    ['换材质', s=>{ s.mesh.material=s.std.clone(); }],
    ['材质数值', s=>{ s.std.roughness=0.3; }],
    ['材质颜色', s=>{ s.std.color.setHex(0x112233); }],
    ['材质需重编译', s=>{ s.std.needsUpdate=true; }],
    ['贴图晚到（换引用）', s=>{ s.std.map=new THREE.Texture(); }],
    ['贴图内容更新', s=>{ s.scene.environment.needsUpdate=true; }],
    ['注入的 uniform', s=>{ s.injected.value=0.5; }],
    ['着色器材质的 uniform', s=>{ s.inst.material.uniforms.uK.value=2; }],
    ['着色器材质的贴图 uniform', s=>{ s.inst.material.uniforms.tA.value=new THREE.Texture(); }],
    ['裁剪面', s=>{ s.std.clippingPlanes=[new THREE.Plane()]; }],
    ['灯光强度', s=>{ s.light.intensity=3; }],
    ['灯光颜色', s=>{ s.light.color.setHex(0xff0000); }],
    ['雾', s=>{ s.scene.fog.density=0.1; }],
    ['背景', s=>{ s.scene.background.setHex(0x101010); }],
    ['环境光强度', s=>{ s.scene.environmentIntensity=0.2; }],
    ['后期 uniform', s=>{ s.passes[0].uniforms.uFocus.value=2; }],
    ['后期开关', s=>{ s.passes[0].enabled=false; }],
    ['环境光遮蔽强度', s=>{ s.passes[1].aoK=0; }],
    ['环境光遮蔽参数', s=>{ s.ao.uniforms.uRadius.value=0.4; }],
    ['抗锯齿开关', s=>{ s.passes[1].source.texture=new THREE.Texture(); }],
    ['场景目标尺寸', s=>{ s.passes[1].target.width=4; }],
    ['同尺寸重设画布（会清空）', s=>{ s.renderer.setSize(1, 1); }],
    ['阴影待更新', s=>{ s.renderer.shadowMap.needsUpdate=true; }],
    ['别处用同一渲染器画过', s=>{ s.renderer.info.render.frame++; }],
    ['窗口重新露出 / 上下文恢复', s=>{ s.inputs.invalidate(); }],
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

  it('包住 setSize 后原方法照常执行', () => {
    const { renderer }=setup();
    renderer.setSize(1, 1); renderer.setDrawingBufferSize(1, 1);
    expect(renderer.sizes).toBe(2);
  });

  it('writeValue 认得各种 uniform 值', () => {
    const vals=[1, true, null, new THREE.Vector2(1, 2), new THREE.Vector3(1, 2, 3), new THREE.Vector4(1, 2, 3, 4), new THREE.Color(1, 0, 0), new THREE.Matrix4(),
      [new THREE.Vector2(1, 2)], new Float32Array([1, 2]), { a:1, b:new THREE.Color(0, 1, 0) }];
    const other=[2, false, new THREE.Texture(), new THREE.Vector2(1, 3), new THREE.Vector3(1, 2, 4), new THREE.Vector4(1, 2, 3, 5), new THREE.Color(1, 0, 1), new THREE.Matrix4().makeScale(2, 1, 1),
      [new THREE.Vector2(1, 3)], new Float32Array([1, 3]), { a:1, b:new THREE.Color(0, 1, 1) }];
    const s=new FrameSnapshot();
    vals.forEach((v, i) => {
      s.record(w=>writeValue(w, v));
      expect(s.matches(w=>writeValue(w, v))).toBe(true);
      expect(s.matches(w=>writeValue(w, other[i]))).toBe(false);
    });
  });
});

describe('画面该不该定住', () => {
  it.each([
    // paused, dialog, busy → covered, still
    [false, false, false, false, false],
    [false, true,  false, true,  true],
    [false, true,  true,  false, false],   // 换缸、运镜、镜头滑行、首帧没出：先照常播放
    [false, false, true,  false, false],
    [true,  false, false, false, true],    // 暂停：镜头照走，covered 必须为否
    [true,  true,  false, true,  true],
    [true,  true,  true,  false, true],    // 暂停时换机位再开对话框：镜头先走完，模拟仍停着
    [true,  false, true,  false, true],
  ])('暂停 %s · 对话框 %s · 没做完 %s', (paused, dialog, busy, covered, still) => {
    expect(haltState({ paused, dialog, busy })).toEqual({ covered, still });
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
