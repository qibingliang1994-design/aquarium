// @ts-check
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { createScaledRenderPass } from './render-scale.js';
import { createWaterPass } from './water-pass.js';
import { createBloom } from './bloom.js';
import { createGradePass } from './grading.js';
import { updateCaustics } from './caustics-gen.js';

/* ================================================================
 * 每帧渲染的阶段表与后期链组装（迁移阶段 6）。执行顺序与拆分前逐条一致：
 *   帧前：平面反射 → 焦散泼溅 → 阴影限频
 *   后期链（EffectComposer）：降尺度场景（+ GTAO + FXAA）→ 水体镜头（镜像 / 半分辨率副本 / 合成）→ 泛光 → 调色上屏
 * 每个阶段声明它写哪些目标、绑定哪些目标的纹理（标签 = 各模块给渲染目标起的名字），
 * tests/post-chain.test.js 用 render-audit.js 在真实 pass 上录制绘制序列，核对声明与实际一致、
 * 顺序不乱、没有任何一次绘制读自己正在写的目标。
 * 释放责任：链上四个 pass 的私有目标归各自 pass（上下文丢失时由本模块统一释放）；
 * composer 的两块乒乓目标归 composer；反射目标归 water-reflect.js，焦散目标是模块级常驻资源。
 * 切景不重建任何一项（切景只换场景内容），所以重复切景后目标数量不变。
 * ================================================================ */

/** 乒乓缓冲（three 自己起的名字）：水体合成写其中一块，泛光 / 调色从同一块读 */
const PING=['EffectComposer.rt1', 'EffectComposer.rt2'];
/** 场景材质会绑定的帧内目标：焦散两层（注入 uniform）、自然水域倒影（水面材质） */
const SCENE_READS=['caustics.fine', 'caustics.broad', 'reflect'];
const SCENE_COLOR=['scene.color', 'scene.aa', 'scene.depth'];

/** @typedef {{ id:string, writes:string[], reads:string[], when:string, owner:string }} FrameStage */
/** @type {readonly FrameStage[]} 按执行顺序 */
export const FRAME_STAGES=Object.freeze([
  { id:'reflect',  writes:['reflect'], reads:['caustics.fine', 'caustics.broad'], when:'自然水域、水面可见、反射档开（隔帧）', owner:'water-reflect.js' },
  { id:'caustics', writes:['caustics.fine', 'caustics.broad'], reads:[], when:'未暂停且焦散开（≥4 档隔帧）', owner:'caustics-gen.js（模块级常驻）' },
  { id:'scene',    writes:['scene.color'], reads:SCENE_READS, when:'每帧', owner:'render-scale.js' },
  { id:'ao',       writes:['ao.raw', 'ao.blur'], reads:['scene.depth', 'ao.raw'], when:'抗锯齿开且 AO 强度 > 0', owner:'gtao.js（经 render-scale）' },
  { id:'edge-aa',  writes:['scene.aa'], reads:['scene.color', 'ao.blur'], when:'画质 ≤ 4 档', owner:'edge-aa.js（目标归 render-scale）' },
  { id:'mirror',   writes:['water.mirror', 'water.side0', 'water.side1'], reads:SCENE_READS, when:'相机在水下（水面镜像）/ 整个在缸内（侧玻璃镜像）', owner:'water-pass.js' },
  { id:'dof-half', writes:['water.half'], reads:SCENE_COLOR, when:'景深开', owner:'water-pass.js' },
  { id:'water',    writes:PING, reads:[...SCENE_COLOR, 'water.half', 'water.mirror', 'water.side0', 'water.side1', 'caustics.fine', 'caustics.broad'], when:'每帧', owner:'water-pass.js' },
  { id:'bloom',    writes:['bloom.0', 'bloom.1', 'bloom.2'], reads:[...PING, 'bloom.0', 'bloom.1'], when:'画质非最低档', owner:'bloom.js' },
  { id:'grade',    writes:['screen'], reads:[...PING, 'bloom.1', 'bloom.2'], when:'每帧（链尾上屏）', owner:'grading.js' },
]);

/** 目标标签 → 写它的阶段 id（未登记的返回 null） @param {string} target */
export function stageOfTarget(target){
  return FRAME_STAGES.find(s=>s.writes.includes(target))?.id ?? null;
}

/**
 * @param {{ renderer:any, scene:import('three').Scene, camera:import('three').PerspectiveCamera, light:import('three').SpotLight,
 *   waterY:number, box:{ min:import('three').Vector3, max:import('three').Vector3 }, waterUniforms:any }} o
 */
export function createPostChain({ renderer, scene, camera, light, waterY, box, waterUniforms }){
  const composer=new EffectComposer(renderer);
  // 深度仅来自场景目标。后面是全屏合成，不再给两块全分辨率颜色缓冲附加深度。
  composer.renderTarget1.depthBuffer=composer.renderTarget2.depthBuffer=false;
  // 渲染尺度分离：场景渲进自己的降尺度 RT（画质档 0.6~0.85），后期链仍全画布分辨率
  const renderPass=createScaledRenderPass({ scene, camera });
  // 水体合成 + 镜头：读场景 RT 的颜色+深度与自己的半分辨率副本，写 composer 写缓冲——被采样的目标都不在当前绘制目标上
  const waterPass=createWaterPass({ camera, scene, light, waterY, box, waterUniforms, sourceRT:renderPass.source });
  const grade=createGradePass();
  const bloom=createBloom(grade);                 // 泛光的两级柔光直接挂进调色 pass 的 uniform
  for(const p of [renderPass, waterPass, bloom, grade]) composer.addPass(p);

  /** 帧前阶段（反射 / 阴影由 main 晚些时候建好再接上） @type {{ reflect:{ render(on:boolean):void }|null, shadowTick:((dt:number)=>void)|null }} */
  const pre={ reflect:null, shadowTick:null };
  const camP=new THREE.Vector3(), camQ=new THREE.Quaternion(), vP=new THREE.Vector3(), vT=new THREE.Vector3();
  // three.compileAsync 默认遍历隐藏物件，连合批前的编辑代理也会编译。只读遍历不改变父子关系，
  // 第三个参数传真实场景，光源、环境、雾仍由场景提供。
  const visible=new THREE.Group();
  visible.traverse=visit=>scene.traverseVisible(o=>{ if(o.layers.test(camera.layers)) visit(o); });
  /** 自定义阴影深度材质不在场景图里，compile 看不到，会在首帧里逐个同步编译。
   * 暂时换到原物件上提交（实例化等参数要与真正绘制时一致），朝向与透明测试照 WebGLShadowMap 的规则取 */
  function compileDepth(){
    /** @type {[any, any][]} */ const swapped=[];
    visible.traverse((/** @type {any} */ o)=>{ if(o.castShadow && o.customDepthMaterial && !Array.isArray(o.material)) swapped.push([o, o.material]); });
    const casters=new THREE.Group();
    casters.traverse=visit=>{ for(const [o] of swapped) visit(o); };
    const fog=scene.fog; scene.fog=null;           // 画阴影时没有雾，程序键要一致
    try{
      for(const [o, m] of swapped){
        const d=o.customDepthMaterial;
        d.side=m.shadowSide ?? [THREE.BackSide, THREE.FrontSide, THREE.DoubleSide][m.side];
        d.map=m.map; d.alphaMap=m.alphaMap; d.alphaTest=m.alphaTest;
        o.material=d;
      }
      renderer.compile(casters, camera, scene);
    }finally{ scene.fog=fog; for(const [o, m] of swapped) o.material=m; }
  }
  /** @param {any} f */
  function renderFrame(f){
    pre.reflect?.render(f.reflectOn);
    if(f.sim){
      updateCaustics(renderer, light, { t:f.sim.t, dt:f.sim.dt, flow:f.sim.flow, chop:f.sim.chop, on:f.sim.caustics });
      pre.shadowTick?.(f.rawDt);
    }
    if(!f.shake){ composer.render(); return; }
    const { x, y }=camera.position;
    camera.position.x+=f.shake.x; camera.position.y+=f.shake.y;
    try{ composer.render(); }
    finally{ camera.position.x=x; camera.position.y=y; camera.updateMatrixWorld(); }
  }
  return {
    composer, renderPass, waterPass, bloom, grade,
    // 色彩空间、色调映射会进入着色器缓存键，预编译要和真正绘制时用同一离屏目标。
    async precompile(){
      const prev=renderer.getRenderTarget();
      try{
        renderer.setRenderTarget(renderPass.target);
        const done=renderer.compileAsync(visible, camera, scene);
        compileDepth();
        return done;
      }
      finally{ renderer.setRenderTarget(prev); }
    },
    /** 各全屏 pass 的程序与场景无关，建好渲染器就能提交，等首帧画到时已经编好 */
    precompilePasses(){
      waterPass.precompile(renderer);
      const prev=renderer.getRenderTarget(), geometry=new THREE.PlaneGeometry().deleteAttribute('normal');   // 与 FullScreenQuad 的顶点属性一致
      try{
        renderer.setRenderTarget(renderPass.target);
        renderer.compile(new THREE.Mesh(geometry, [...renderPass.ao.materials, renderPass.aa.material, bloom.material]), camera);
        renderer.setRenderTarget(null);                    // 调色直接上屏，色彩空间不同
        renderer.compile(new THREE.Mesh(geometry, grade.material), camera);
      }finally{ renderer.setRenderTarget(prev); }
    },
    /** @param {{ reflect:{ render(on:boolean):void }, shadowTick:(dt:number)=>void }} p */
    attach(p){ pre.reflect=p.reflect; pre.shadowTick=p.shadowTick; },
    /** 渲染一帧（顺序见 FRAME_STAGES）。sim 为 null = 暂停：焦散与阴影都不更新；shake = 敲玻璃的本帧镜头偏移；
     * drift = 镜头呼吸（scene/camera-drift.js）的本帧偏移，反射 pass 也要跟着，渲染完机位原样还原
     * @param {{ reflectOn:boolean, sim:{ t:number, dt:number, flow:number, chop:number, caustics:boolean }|null, rawDt:number, shake:{ x:number, y:number }|null,
     *   drift?:{ off:{ px:number, py:number, pz:number, tx:number, ty:number }, target:THREE.Vector3 }|null }} f */
    render(f){
      const d=f.drift;
      if(!d){ renderFrame(f); return; }
      camP.copy(camera.position); camQ.copy(camera.quaternion);
      const o=d.off, dist=camP.distanceTo(d.target);
      camera.position.add(vP.set(o.px, o.py, o.pz).multiplyScalar(dist).applyQuaternion(camQ));
      camera.lookAt(vT.set(o.tx, o.ty, 0).multiplyScalar(dist).applyQuaternion(camQ).add(d.target));
      camera.updateMatrixWorld();
      try{ renderFrame(f); }
      finally{ camera.position.copy(camP); camera.quaternion.copy(camQ); camera.updateMatrixWorld(); }
    },
    /** 释放链上全部私有目标与材质（应用生命周期内不调用；测试与将来的热重建用） */
    dispose(){ for(const p of [renderPass, waterPass, bloom, grade]) p.dispose(); composer.dispose(); },
  };
}
