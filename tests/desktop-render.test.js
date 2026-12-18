import { expect, it, vi } from 'vitest';
import { InstancedMesh, PerspectiveCamera, PlaneGeometry, RenderTarget, Scene, WebGPURenderer } from 'three/webgpu';
import { float, vec3 } from 'three/tsl';
import { gMaterial, gMRT } from '../desktop/src/gbuffer.js';
import { warm } from '../desktop/src/warm.js';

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
