import { expect, it, vi } from 'vitest';
import { Color, InstancedMesh, PerspectiveCamera, PlaneGeometry, RenderTarget, Scene, Vector3, WebGPURenderer } from 'three/webgpu';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { float, vec3 } from 'three/tsl';
import { gMaterial, gMRT } from '../desktop/src/gbuffer.js';
import { createFeed } from '../desktop/src/feed.js';
import { createWater } from '../desktop/src/waves.js';
import { warm } from '../desktop/src/warm.js';
import { advanceFrame, F, keepFrame, trackBackground } from '../desktop/src/frame.js';

it('跟拍指定撒食种子后，颗粒落点和下沉速度可逐粒回放', ()=>{
  function pellets(seed){
    const feed = createFeed({ bedY:()=>0 });
    feed.drop(0.2,-0.1,{ n:12, seed });
    feed.update(1/60,20);
    return feed.pellets.map(p=>[...p.p,...p.v,p.ph,p.r]);
  }
  const first = pellets(40);
  expect(first).toHaveLength(12);
  expect(pellets(40)).toEqual(first);
  expect(pellets(41)).not.toEqual(first);
});

it('焦散图按相邻两帧配对，倒带后先清空前一帧', ()=>{
  let target;
  const layers = [], pairs = [], clear = [];
  const water = createWater({
    setMRT(){}, setClearColor(){},
    setRenderTarget(rt){ target = rt; },
    clear(){ clear.push(target); },
    render(mesh){
      if(target===water.rt) pairs.push(mesh);
      if(mesh.isScene) layers.push(target);
    },
  });
  try {
    water.update(0); water.update(1/60); water.update(2/60);
    const [a,b] = layers;
    expect(a).not.toBe(b);
    expect(layers[2]).toBe(a);
    expect(pairs[0]).not.toBe(pairs[1]);
    expect(pairs[2]).toBe(pairs[0]);
    expect(clear).toEqual([b]);
    water.reset(); water.update(0);
    expect(layers[3]).toBe(a);
    expect(clear).toEqual([b,b]);
  } finally { water.dispose(); }
});

it('TAA 重采样偏移等于当前投影产生的实际屏幕位移，关闭抖动后清零', ()=>{
  const restore = keepFrame(), camera = new PerspectiveCamera(52,16/9,0.05,40);
  camera.position.set(2,1,4); camera.lookAt(0,0,0);
  try {
    for(let i=0;i<=16;i++){
      advanceFrame(camera,1920,1080,i/60,{ jitter:i!==16 });
      const p = new Vector3(0.2,0.15,-0.3);
      const delta = p.clone().applyMatrix4(F.vpj.value).sub(p.applyMatrix4(F.vp.value));
      expect(F.jitter.value.x).toBeCloseTo(delta.x*960,9);
      expect(F.jitter.value.y).toBeCloseTo(-delta.y*540,9);
      if(i===16) expect(F.jitter.value.length()).toBe(0);
    }
  } finally { restore(); }
});

it('背景采样在拖动后恢复，持续慢移、切镜或变灯时不沿用旧亮度', () => {
  const restore = keepFrame(), camera = new PerspectiveCamera(14,16/9,0.05,40);
  camera.position.set(0,1,12);
  const controls = new OrbitControls(camera), color = new Color(1,1,1);
  controls.enableDamping = true;
  const retain = trackBackground();
  try {
    controls.rotateLeft(4*Math.PI/1080);
    for(let i=0;i<360;i++){
      controls.update();
      advanceFrame(camera,3840,2160,i/60);
      const use = retain(color, i===0);
      if(i<20) expect(use).toBe(false);
      if(i>340) expect(use).toBe(true);
    }
    const x = F.vp.value.elements[12];
    // 单步低于 float 精度，累计移动超过精度后必须重置参考。
    const keep = [];
    for(let i=1;i<=8;i++){
      F.vp.value.elements[12] = x+i*2**-25;
      keep.push(retain(color, false));
    }
    expect(keep[0]).toBe(true);
    expect(keep).toContain(false);
    for(const change of [()=>F.lamp.value*=0.8, ()=>F.room.value*=0.9, ()=>color.r*=0.7]){
      change();
      expect(retain(color, false)).toBe(false);
      expect(retain(color, false)).toBe(true);
    }
    expect(retain(color, true)).toBe(false);
  } finally { restore(); }
});

it('水草在实例缩放、旋转之前摆动，主画面和灯下的裁切互相独立', () => {
  const alpha = float(0.3), shade = float(0.8);
  const m = gMaterial({ albedo:vec3(1), alpha, shade, sway:()=>vec3(0.0123,0,0) });
  const ortho = m.clone();
  ortho.maskNode = null;
  expect(ortho.opacityNode).toBe(alpha);
  expect(ortho.alphaTestNode.value).toBe(0.5);
  expect(m.maskShadowNode.aNode).toBe(shade);
  expect(m.shadowSide).toBe(m.side);

  // 用实际的 WGSL 生成器检查执行顺序。只看 JS 调用顺序会漏掉延迟入栈的节点。
  const r = new WebGPURenderer({ canvas:{ width:16, height:16 } });
  r._bindings = undefined; // 离线生成 WGSL，跳过设备绑定组共享
  r.hasFeature = ()=>false;
  r.backend.capabilities.getUniformBufferLimit = ()=>65536;
  const target = new RenderTarget(16,16,{ count:4 });
  target.textures.forEach((t,i)=>{ t.name = ['gAlb','gNor','gMat','gVel'][i]; });
  r.setRenderTarget(target);
  r.setMRT(gMRT);
  const b = r.backend.createNodeBuilder(new InstancedMesh(new PlaneGeometry(),m,2), r);
  b.scene = new Scene(); b.camera = new PerspectiveCamera(); b.material = b.context.material = m;
  b.build();
  const steps = b.vertexShader.split('\n').filter(line=>line.includes('positionLocal ='));
  const bend = steps.findIndex(line=>line.includes('0.0123'));
  expect(bend).toBeGreaterThanOrEqual(0);
  expect(steps.findIndex(line=>line.includes('vec4<f32>( positionLocal'))).toBeGreaterThan(bend);
});

it('预热编译失败也要上报，且恢复合批和计算入口', async () => {
  const draw = vi.fn(), compute = vi.fn();
  const backend = { draw, get:p=>p, createRenderPipeline(ro,jobs){
    jobs.push(Promise.resolve().then(()=>{ ro.pipeline.error = true; }));
  } };
  const create = backend.createRenderPipeline;
  const renderer = { backend, compute };
  await expect(warm(renderer, ()=>{
    backend.createRenderPipeline({ pipeline:{} });
    backend.draw(); renderer.compute();
  })).rejects.toThrow('管线编译失败');
  expect(draw).not.toHaveBeenCalled();
  expect(compute).not.toHaveBeenCalled();
  expect(backend.draw).toBe(draw);
  expect(backend.createRenderPipeline).toBe(create);
  expect(renderer.compute).toBe(compute);
});
