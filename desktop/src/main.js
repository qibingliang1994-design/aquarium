/* 桌面标杆入口：加载资产 → 搭场景 → 帧循环。验收工具通过 window.__dt 驱动（见 debug.js） */
import { WebGPURenderer, Scene, PerspectiveCamera, WebGPUCoordinateSystem, NoToneMapping, LinearSRGBColorSpace, Vector2 } from 'three/webgpu';
import { uniform, renderGroup } from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadModel, loadFishAsset, loadSurface, loadHDRI, loadMossBase, compress } from './assets.js';
import { createCompressor } from './bc.js';
import { createLamps, LAYER } from './lamps.js';
import { createImages, IMAGE_LAYER } from './images.js';
import { createWater } from './waves.js';
import { createGI, envTable } from './gi.js';
import { voxelize, fillBelow } from './voxelize.js';
import { buildRoom, ROOM_ENV, ROOM_SURFACES } from './room.js';
import { loadShell } from './shells/index.js';
import { GYM, SCENE, SCENE_NAMES } from './scenes/index.js';
import { assetInfo, sceneAssets } from './library.js';
import { createParticles } from './particles.js';
import { createWorld } from './world.js';
import { installBatch } from './batch.js';
import { buildAquascape } from './aquascape.js';
import { buildEnv, createPipeline } from './pipeline.js';
import { EYE, GLOW, HX, HZ, OPEN, VOLUME, WY } from './dims.js';
import { solveCurrent, waterline } from './nature/current.js';
import { aerate } from './nature/foam.js';
import { createDrift } from './nature/drift.js';
import { buildWeed } from './nature/weed.js';
import { deriveBounds } from '../../src/scenes/tank-bounds.js';
import { buildSky } from './nature/sky.js';
import { buildCalib, buildGauge, buildPenumbraRig } from './calib.js';
import { createFish, fishOverride } from './fish.js';
import { prepare } from './fish/field.js';
import { fishModels } from './fish/species.js';
import { installDebug } from './debug.js';
import { createFeed } from './feed.js';
import { createLure } from './lure.js';
import { createPhoto } from './photo.js';
import { pickFields, readStore, withSaved } from './store.js';
import { createUI } from './ui.js';
import { PRESETS, kindOf, toState } from './light/presets.js';
import { createLight } from './light/rig.js';
import { keepFrame } from './frame.js';
import { warm } from './warm.js';

const msg = /** @type {HTMLElement} */ (document.getElementById('msg')), q = new URLSearchParams(location.search);
/** 换加载提示，并让它真的画出来再接着干活 */
const say = text => { msg.textContent = text; return new Promise(done=>{ setTimeout(done, 100); requestAnimationFrame(()=>setTimeout(done, 0)); }); };

async function boot(){
  const gym = import.meta.env.DEV && GYM ? await import('./build/gym.js') : null;
  if(gym && fishOverride()) throw new Error('测试缸请用 ?scene=gym_fish&species=鱼种，不能覆盖鱼单');
  if(!navigator.gpu) throw new Error('当前设备不支持 WebGPU，无法打开水景');
  const renderer = new WebGPURenderer({ antialias:false, powerPreference:'high-performance', trackTimestamp:q.has('perf'), requiredLimits:{ maxColorAttachmentBytesPerSample:40 } });
  const fail = error=>{
    if(window.__dtReady) window.__dtReady = false;
    window.__dtFail(error); console.error(error);
    renderer.domElement.remove();
    renderer.dispose().catch(e=>console.warn('释放渲染器失败',e));
  };
  await start(renderer, gym, fail).catch(fail);
}

async function start(renderer, gym, fail){
  renderer.toneMapping = NoToneMapping; renderer.outputColorSpace = LinearSRGBColorSpace;          // 色调映射在最后一个 pass 里自己做
  renderer.setPixelRatio(q.has('w') ? 1 : devicePixelRatio);
  const size = () => q.has('w') ? [Number(q.get('w')), Number(q.get('h'))] : [innerWidth, innerHeight];
  renderer.setSize(...size(), !q.has('w'));
  const t0 = performance.now(), bare = !!gym || q.has('manual') || q.has('perf');
  const def = bare ? SCENE : withSaved(SCENE, readStore().scenes[SCENE.id]), need = sceneAssets(def);
  const override = fishOverride(), fishNames = override ? fishModels(override) : need.fish;
  // 读文件和解码不依赖显卡。只让压缩等设备初始化，大幅面环境贴图先入队。
  const device = renderer.init().then(()=>{
    if(window.__dtError) return null;
    installBatch(renderer);
    document.getElementById('app')?.append(renderer.domElement);
    return q.has('rgba8') || (gym && !fishNames.length) ? null : createCompressor(renderer);
  });
  const pack = async a=>{
    const bc = await device;
    return window.__dtError ? a : compress(a, bc);
  };
  const housing = loadShell(def.shell);
  const [bc, shell, hdr, models, surfs, mossBase, fishes] = await Promise.all([
    device, housing, gym ? gym.environment() : OPEN ? buildSky() : loadHDRI(ROOM_ENV),
    Promise.all(need.models.map(n=>{
      const i = assetInfo(n);
      return loadModel(n, { leaf:i.role==='leaf', lod:i.lod, coral:i.role==='coral' || n.startsWith('coral_rock'),
        vdown:i.vdown, moss:need.hosts.get(n), passage:n==='prop_bridge' }).then(pack);
    })),
    housing.then(s=>{
      const names = [...new Set([...need.surfaces, ...(OPEN ? [] : ROOM_SURFACES), ...s.surfaces])];
      return gym ? names.map(gym.surface) : Promise.all(names.map(n=>loadSurface(n).then(pack)));
    }),
    [...need.hosts.values()].includes('moss') || OPEN || Object.values(def.styles ?? {}).some(o=>o.moss) ? loadMossBase(OPEN).then(pack) : null,
    Promise.all(fishNames.map(n=>loadFishAsset(n).then(pack))),
  ]);
  await say('正在搭缸…');
  const lib = { models:Object.fromEntries(models.map(a=>[a.name,a])), surfaces:Object.fromEntries(surfs.map(a=>[a.name,a])), mossBase };
  const t1 = performance.now();
  const scene = new Scene(), camera = new PerspectiveCamera(30, 1, EYE.near, EYE.far);
  camera.coordinateSystem = WebGPUCoordinateSystem; camera.layers.enable(LAYER); camera.layers.enable(IMAGE_LAYER);
  const fit = () => { const [w,h] = size(); camera.aspect = w/h; camera.updateProjectionMatrix(); };
  camera.fov = def.cam.fov; fit(); camera.position.set(...def.cam.pos);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(...def.cam.tgt); controls.enableDamping = true; controls.minDistance = 0.4; controls.maxDistance = 14; controls.maxPolarAngle = Math.PI*0.56; controls.minAzimuthAngle = -1.25; controls.maxAzimuthAngle = 1.25;        // 缸背靠墙，不绕到后面
  if(OPEN){          // 自然水域只俯看：不下到水里，不抬头看见地面尽头，也不推出这片岸
    Object.assign(controls, { minDistance:1.4, maxDistance:def.cam.far ?? 17, minPolarAngle:0.12, maxPolarAngle:0.98, minAzimuthAngle:-0.7, maxAzimuthAngle:0.7 }); const [x, z] = def.swim.pan ?? [def.swim.x, def.swim.z], t = controls.target;
    controls.addEventListener('change', ()=>{ const a = t.clone(); t.set(Math.min(x, Math.max(-x, t.x)), Math.min(WY, Math.max(WY-1, t.y)), Math.min(z, Math.max(-z, t.z))); camera.position.add(a.subVectors(t, a)); });
  }
  controls.update();

  const yaw = uniform(def.room.yaw).setGroup(renderGroup);
  const lamps = createLamps(renderer, { col:def.lamp.col, ...(OPEN && { size:3584 }) }), light = createLight({ def, lamps }), water = createWater(renderer, def.air, def.land?.flow?.speed, !!def.land?.flow?.foam, def.water.slope);
  const exterior = shell.land?.({ def, lib }) ?? buildRoom(def, lib.surfaces, shell); lamps.intensity.value *= def.lamp.k;
  const tank = buildAquascape(def, lib, shell, SCENE, gym?.flatBed ?? shell.bed);
  if(gym && def.id==='gym_optics') gym.addOpticsRig(tank.group, exterior);
  const calib = buildCalib(); exterior.add(calib);
  scene.add(exterior, tank.group);
  // 距离场只依赖硬景。线程计算它时，主线程继续解流场、体素化和计算草叶间隙。
  const solids = tank.solids(), fields = prepare(solids);
  const depth = (/** @type {number} */ x, /** @type {number} */ z) => WY-tank.bedY(x,z), current = def.land?.flow ? solveCurrent({ depth, stones:waterline(solids, WY), speed:def.land.flow.speed, HX, HZ }) : null;
  if(current && def.land.flow.foam) aerate(current, { depth, drowned:waterline(solids, WY-0.14).filter(o=>current.stones.every(s=>Math.hypot(s.x-o.x, s.z-o.z)>s.r+o.r*0.6)), HX, HZ, amount:def.land.flow.foam });
  if(current) water.stream(current);
  const vox = voxelize(tank.voxParts()); fillBelow(vox, tank.bedY, tank.bedAlbedo);
  const fish = await createFish(def.fish, { ground:shell.floor?.({ def, lib, terrain:tank.terrain }) ?? tank.bedY, vox, solids, fields, passages:tank.passages(), hosts:tank.hosts(), flow:current, size:def.size, bounds:OPEN ? { ...deriveBounds(VOLUME), swim:def.swim } : undefined }, { assets:Object.fromEntries(fishes.map(a=>[a.name,a])) });
  const rig = buildPenumbraRig(), gauge = bare ? buildGauge() : []; tank.group.add(...rig, ...gauge);
  const particles = gym ? [] : createParticles({ air:def.air, bedY:tank.bedY, seed:def.seed });
  for(const m of [...fish.meshes, ...particles]) tank.group.add(m);
  const studio = fishes.some(a=>a.meta?.studio);
  const drift = current && def.land.litter?.drift ? createDrift({ def, current }) : null; if(drift) exterior.add(...drift.meshes); if(current && def.land.weed) tank.group.add(...buildWeed({ def, terrain:tank.terrain, current }));
  const feed = createFeed({ bedY:tank.bedY, ripple:water.ripple, studio, ...(current && { flow:current, reach:def.swim.x+0.8 }) }); tank.group.add(feed.mesh);
  const lure = bare && !GLOW ? null : createLure({ bedY:tank.bedY }); if(lure) tank.group.add(lure.mesh);
  const images = createImages(tank.group); scene.add(images.root);
  const t2 = performance.now();
  const table = envTable(hdr.image), env = buildEnv(renderer, hdr);
  const gi = createGI(renderer, { vox, env:table, lamps, yaw });
  const pipe = createPipeline(renderer, { scene, interior:tank.group, images, exterior, camera, lamps, gi, water, env, yaw, floor:lib.surfaces[OPEN ? def.bed.soil.a : 'wood_floor'].alb }), world = createWorld({ tank, images, lamps, gi, fish, pipe });
  pipe.dens.value = def.water.haze;
  const exposure = def.exposure; pipe.exposure.value = exposure; if(def.grade){ pipe.sat.value = def.grade.sat; pipe.con.value = def.grade.con; }
  const refit = ()=>{ renderer.setSize(...size(), !q.has('w')); fit(); }; addEventListener('resize', refit);
  // 桌面壳在加载途中才把窗口最大化，那次 resize 发生在监听之前，这里补上
  const [w0, h0] = size(), box = renderer.getSize(new Vector2()); if(box.x!==w0 || box.y!==h0) refit();

  // 存档只记与预设不同的；验收页面不读存档、不建界面
  const LISTS = { rock:SCENE.rocks, wood:SCENE.wood, prop:SCENE.props, coral:SCENE.corals }, preset = new Map(Object.entries(LISTS).flatMap(([k,l])=>(l ?? []).map((o,i)=>[o.id ?? `${k}-${i}`, pickFields(o)])));
  if(bare) light.set(toState(PRESETS[kindOf(light.channels)].day, light.channels));
  const freeze = gym && q.get('freeze')==='1', clock = /** @type {{ t:number, manual:boolean, last:number, hold?:boolean }} */ ({ t:20, manual:q.has('manual') || !!freeze, last:performance.now() });
  const photo = bare ? null : createPhoto({ renderer, pipe, fish, feed, clock, name:SCENE_NAMES[def.id] });
  const ui = bare ? null : createUI({ def, preset, camera, controls, dom:renderer.domElement, tank, world, light, lamps, renderer, gi, feed, fish, pipe, lure, photo });
  // 换气回调给的是鱼心，水波从吻端上方散开。
  const onGulp = p=>{
    for(const { pos, spec, sim } of fish.schools){
      const i = pos.indexOf(p); if(i<0) continue;
      const k = spec.L*sim.growth[i]*0.5, f = sim.smv[i];
      water.ripple(p.x+f.x*k, p.z+f.z*k); return;
    }
  };
  const frame = dt => {
    clock.t += dt; if(!clock.manual) controls.update(); ui?.update(dt); feed.update(dt, clock.t); lure?.update(dt, clock.t); drift?.update(dt); ui?.play.spark(pipe.spark.value);
    const env = ui?.env() ?? { pellets:feed.pellets, feeder:feed, ...(lure && { lure }) };
    env.onGulp = onGulp; fish.update(dt, clock.t, env); if(studio) feed.sync(); if(GLOW) lure?.shed(camera.position.toArray()); pipe.render(clock.t);
  };
  // 编译时走的两帧不留痕迹：所有状态退回，正式第一帧与没编过时逐像素相同
  const t3 = performance.now(); await say('正在调整光影…');
  if(!q.has('nowarm')){ const back = keepFrame(); const extra = [feed.mesh, ...(lure ? [lure.mesh] : [])]; for(const m of extra) m.visible = true; images.showAll(true); await warm(renderer, ()=>pipe.render(clock.t)); for(const m of extra) m.visible = false; images.showAll(false); back(); lamps.reset(); gi.restart(); water.reset(); pipe.cut(); }
  const t4 = performance.now();
  installDebug({ def, ui, feed, lure, world, exposure, renderer, scene, camera, controls, pipe, gi, lamps, water, calibGroup:calib, rig, gauge, tank, fish, fishes, bc, images, exterior, clock, frame, env:table, yaw, light, lampCol:lamps.color, load:{ assets:t1-t0, build:t2-t1, setup:t3-t2, compile:t4-t3 } });
  if(clock.manual || gym){
    frame(1/60);
    if(gym && def.id==='gym_fish') gym.showFish(window.__dt);
    if(freeze) for(let i=0;i<4;i++) window.__dt.still(200+i);
  }
  clock.last = performance.now();
  if(!clock.manual) renderer.setAnimationLoop(()=>{ const n = performance.now(); if(clock.hold) return; const dt = Math.min((n-clock.last)/1000, 0.05); clock.last = n; frame(dt); });
  window.__dtReady = true;
  // 第一帧真正画完才撤提示，否则先露出一块黑
  if(clock.manual){ msg.classList.add('done'); return; }
  const first = pipe.render;
  pipe.render = (...a) => {
    pipe.render = first;
    try{
      first(...a);
      renderer.backend.device.queue.onSubmittedWorkDone().then(()=>msg.classList.add('done'), fail);
    }catch(error){ fail(error); }
  };
}
boot().catch(e=>{ window.__dtFail(e); console.error(e); });
