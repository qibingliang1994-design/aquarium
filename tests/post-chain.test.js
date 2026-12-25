import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { stubCanvasDocument, fakeRenderer } from './fixtures/shader-env.js';

/* ================================================================
 * 每帧渲染阶段（迁移阶段 6）：真实的后期链（降尺度场景 / GTAO / FXAA / 水体镜头 / 泛光 / 调色）+ 反射 + 焦散，
 * 在 Node 里用不画东西的渲染器跑一帧，render-audit 记下每次绘制"写哪个目标、绑定了哪些目标的纹理"：
 * - 任何一次绘制都不读自己正在写的目标（反馈环 = WebGL 报错 / 黑屏）
 * - 写到的目标都登记在 FRAME_STAGES 里，执行顺序与表一致，读到的帧内目标都在该阶段声明的 reads 里
 * 覆盖抗锯齿 / AO / 景深 / 泛光开关、相机在缸外 / 缸内水下、玻璃缸 / 自然水域（倒影）。
 * ================================================================ */

beforeEach(() => stubCanvasDocument(vi));
afterEach(() => vi.unstubAllGlobals());

async function setup() {
  const { createTank } = await import('../src/scene/tank.js');
  const { TANK } = await import('../src/scene/tank-dims.js');
  const { createPostChain, FRAME_STAGES } = await import('../src/scene/post-chain.js');
  const { createWaterReflect } = await import('../src/scene/water-reflect.js');
  const { createRenderAudit } = await import('../src/scene/render-audit.js');
  const renderer = fakeRenderer();
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, 4 / 3, 0.05, 60);
  const light = new THREE.SpotLight(); light.position.set(0, 2.06, -0.15); light.target.position.set(0, 0.7, 0.1);
  const tank = createTank(scene);
  const chain = createPostChain({ renderer, scene, camera, light, waterY: TANK.waterY,
    box: { min: new THREE.Vector3(-TANK.W / 2 + TANK.glass, 0.02, -TANK.D / 2 + TANK.glass),
      max: new THREE.Vector3(TANK.W / 2 - TANK.glass, TANK.waterY, TANK.D / 2 + TANK.glass) },
    waterUniforms: tank.waterUniforms });
  const reflect = createWaterReflect({ renderer, scene, camera, waterMesh: tank.waterMesh, waterUniforms: tank.waterUniforms,
    sky: { dome: new THREE.Object3D(), place() {} }, hideRoots: () => [] });
  reflect.setLevel(0);
  chain.attach({ reflect, shadowTick() {} });
  chain.composer.setSize(800, 600);
  const audit = createRenderAudit(renderer);
  /** 跑一帧并返回审计结果 */
  const frame = ({ reflectOn = false, t = 1 } = {}) => {
    camera.updateMatrixWorld();
    audit.start();
    chain.render({ reflectOn, rawDt: 1 / 60, shake: null, sim: { t, dt: 1 / 60, flow: 0, chop: 1, caustics: true } });
    return audit.stop();
  };
  return { chain, scene, tank, camera, renderer, reflect, frame, FRAME_STAGES, TANK };
}

/** 帧内目标（任何阶段写的目标）——只拿它们核对 reads，静态贴图不管 */
const frameTargets = stages => new Set(stages.flatMap(s => s.writes));

/** 核对一帧：无自读、目标全登记、阶段顺序不倒退、读到的帧内目标都已声明；返回阶段序列 */
function check(res, stages) {
  expect(res.hits).toEqual([]);
  const own = frameTargets(stages), order = [];
  for (const d of res.draws) {
    const si = stages.findIndex(s => s.writes.includes(d.target));
    expect(si, `未登记的目标 ${d.target}`).toBeGreaterThanOrEqual(0);
    const undeclared = d.reads.filter(r => own.has(r) && !stages[si].reads.includes(r));
    expect(undeclared, `${stages[si].id} 读了未声明的 ${undeclared}`).toEqual([]);
    if (order[order.length - 1] !== stages[si].id) order.push(stages[si].id);
  }
  const idx = order.map(id => stages.findIndex(s => s.id === id));
  expect(idx, `阶段顺序 ${order.join(' → ')}`).toEqual([...idx].sort((a, b) => a - b));
  return order;
}

describe('后期链读写审计', () => {
  it('预编译保留场景光照，只提交当前可见层里的材质，不改原场景树', async () => {
    const { chain, scene, renderer, camera } = await setup();
    const group = new THREE.Group(), hidden = new THREE.Mesh(), shadow = new THREE.Mesh(), shown = new THREE.Mesh();
    group.visible = false; group.add(hidden); shadow.layers.set(3); scene.add(group, shadow, shown);
    const visited = [];
    renderer.compileAsync = async (view, cam, lights) => {
      expect(cam).toBe(camera);
      expect(lights).toBe(scene);
      view.traverse(o => visited.push(o));
    };
    // 阴影深度材质借原物件提交：编译时没有雾，事后材质与雾都还原
    const depth = new THREE.MeshDepthMaterial(), skin = shown.material, fog = scene.fog = new THREE.FogExp2(0, 0.1), casters = [];
    shown.castShadow = true; shown.customDepthMaterial = depth;
    renderer.compile = view => { expect(scene.fog).toBeNull(); view.traverse(o => casters.push([o, o.material])); };
    await chain.precompile();
    expect(casters).toEqual([[shown, depth]]);
    expect(shown.material).toBe(skin);
    expect(scene.fog).toBe(fog);
    expect(visited.includes(shown)).toBe(true);
    expect(visited.includes(hidden)).toBe(false);
    expect(visited.includes(shadow)).toBe(false);
    expect(shown.parent).toBe(scene);
    expect(renderer.getRenderTarget()).toBeNull();
  });

  it('焦散绘制失败后恢复目标、清屏色和自动清屏', async () => {
    const { renderer, frame } = await setup();
    const target = new THREE.WebGLRenderTarget();
    renderer.setRenderTarget(target);
    const setClear = vi.spyOn(renderer, 'setClearColor');
    renderer.render = () => { throw new Error('焦散绘制中断'); };
    expect(() => frame()).toThrow('焦散绘制中断');
    expect(renderer.getRenderTarget()).toBe(target);
    expect(renderer.autoClear).toBe(true);
    expect(setClear).toHaveBeenLastCalledWith(new THREE.Color(0), 1);
  });

  it('水下效果编译用小尺寸离屏目标，编译中断也恢复之前的目标', async () => {
    const { renderer, chain } = await setup();
    renderer.compile = vi.fn(() => {
      expect(renderer.getRenderTarget().width).toBeLessThan(10);
      throw new Error('预编译中断');
    });
    expect(() => chain.waterPass.precompile(renderer)).toThrow('预编译中断');
    expect(renderer.getRenderTarget()).toBeNull();
  });

  it('全屏 pass 预编译：首帧用到的后期材质都提前提交，之后画一帧不再新增材质', async () => {
    const { renderer, chain, frame } = await setup();
    const early = new Set();
    renderer.compile = view => view.traverse(o => { for (const m of [o.material].flat()) if (m) early.add(m); });
    chain.precompilePasses();
    expect(renderer.getRenderTarget()).toBeNull();
    for (const m of [...chain.renderPass.ao.materials, chain.renderPass.aa.material, chain.bloom.material, chain.grade.material]) expect(early.has(m)).toBe(true);
    expect(chain.renderPass.ao.materials).toEqual(chain.renderPass.ao.materials);   // 每次取到同一份，不会编译了一份又画另一份
    frame();
  });

  it('玻璃缸、相机在缸外：全开时各阶段按表执行', async () => {
    const { chain, camera, frame, FRAME_STAGES } = await setup();
    camera.position.set(0, 1.15, 6.4); camera.lookAt(0, 0.85, 0);
    chain.waterPass.setDof(true);
    const order = check(frame(), FRAME_STAGES);
    expect(order).toEqual(['caustics', 'scene', 'ao', 'edge-aa', 'dof-half', 'water', 'bloom', 'grade']);
  });

  it('相机在缸内水下：水面与两侧玻璃镜像也不读自己', async () => {
    const { camera, frame, FRAME_STAGES } = await setup();
    camera.position.set(0.3, 0.9, 0.1); camera.lookAt(1, 0.9, 0);
    const res = frame();
    const order = check(res, FRAME_STAGES);
    expect(order).toContain('mirror');
    for (const t of ['water.mirror', 'water.side0', 'water.side1']) expect(res.draws.some(d => d.target === t)).toBe(true);
  });

  it('最低档：关抗锯齿 / AO / 景深 / 泛光后场景直通水体', async () => {
    const { chain, camera, frame, FRAME_STAGES } = await setup();
    camera.position.set(0, 1.15, 6.4); camera.lookAt(0, 0.85, 0);
    chain.renderPass.setAA(false); chain.renderPass.setAO(0); chain.waterPass.setDof(false); chain.bloom.enabled = false;
    const res = frame();
    expect(check(res, FRAME_STAGES)).toEqual(['caustics', 'scene', 'water', 'grade']);
    expect(res.draws.find(d => d.target.startsWith('EffectComposer')).reads).toContain('scene.color');
  });

  it('抗锯齿开、AO 关：FXAA 不读 AO 结果', async () => {
    const { chain, camera, frame, FRAME_STAGES } = await setup();
    camera.position.set(0, 1.15, 6.4); camera.lookAt(0, 0.85, 0);
    chain.renderPass.setAO(0);
    const res = frame();
    expect(check(res, FRAME_STAGES)).not.toContain('ao');
  });

  it('自然水域：倒影最先画，画倒影时水面隐藏（不读 reflect 自己），场景再读倒影', async () => {
    const { chain, tank, camera, frame, FRAME_STAGES } = await setup();
    tank.setShell('outdoor');
    chain.waterPass.setWaterOn(false);
    tank.waterMesh.visible = true;
    camera.position.set(0, 3, 9); camera.lookAt(0, 0.8, 0);
    const res = frame({ reflectOn: true });
    const order = check(res, FRAME_STAGES);
    expect(order[0]).toBe('reflect');
    expect(res.draws.find(d => d.target === 'scene.color').reads).toContain('reflect');
  });

  it('反例：场景里有物体贴着场景目标自己的颜色，审计必须报出来', async () => {
    const { chain, scene, camera, frame } = await setup();
    camera.position.set(0, 1.15, 6.4); camera.lookAt(0, 0.85, 0);
    scene.add(new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial({ map: chain.renderPass.target.texture })));
    expect(frame().hits).toEqual([expect.objectContaining({ target: 'scene.color', texture: 'scene.color' })]);
  });

  it('绘制异常时，敲击与镜头呼吸的偏移不留到下一帧', async () => {
    const { chain, camera } = await setup();
    camera.position.set(1, 2, 3);
    const pose = camera.quaternion.clone();
    vi.spyOn(chain.composer, 'render').mockImplementation(()=>{ throw Error('绘制中断'); });
    for(const drift of [null, { off:{ px:0.2, py:0.2, pz:0, tx:0.1, ty:0.2 }, target:new THREE.Vector3() }]){
      expect(()=>chain.render({ reflectOn:false, rawDt:0, sim:null, drift, shake:{ x:0.1, y:0.1 } })).toThrow('绘制中断');
      expect(camera.position.toArray()).toEqual([1, 2, 3]);
      expect(camera.quaternion.equals(pose)).toBe(true);
    }
  });

  it('镜像渲染失败也会恢复背景、清屏色和阴影标志', async () => {
    const { chain, camera, renderer, scene } = await setup();
    camera.position.set(0.3, 0.9, 0.1);
    const bg = new THREE.Color(0x123456);
    scene.background = bg;
    renderer.shadowMap.autoUpdate = renderer.shadowMap.needsUpdate = true;
    const color = new THREE.Color(0xabc123);
    renderer.getClearColor = c=>c.copy(color);
    const clear = vi.spyOn(renderer,'setClearColor');
    const prev = renderer.getRenderTarget();
    vi.spyOn(renderer,'render').mockImplementation(()=>{ throw Error('镜像中断'); });
    expect(()=>chain.waterPass.render(renderer, chain.composer.writeBuffer, chain.composer.readBuffer)).toThrow('镜像中断');
    expect(scene.background).toBe(bg);
    expect(clear).toHaveBeenLastCalledWith(color, 1);
    expect(renderer.getRenderTarget()).toBe(prev);
    expect(renderer.shadowMap).toMatchObject({ autoUpdate:true, needsUpdate:true });
  });

  it('dispose 释放链上全部私有目标', async () => {
    const { chain } = await setup();
    const targets = [chain.renderPass.target, chain.composer.renderTarget1, chain.composer.renderTarget2];
    const spies = targets.map(t => vi.spyOn(t, 'dispose'));
    chain.dispose();
    for (const s of spies) expect(s).toHaveBeenCalled();
  });
});
