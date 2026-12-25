// @ts-check
import * as THREE from 'three';
import { sstep } from './utils.js';
import { U } from './uniforms.js';
import { TANK, createTank } from './scene/tank.js';
import { groundY } from './scene/ground.js';
import { createWorld } from './scene/setup.js';
import { createDayNight } from './scene/daynight.js';
import { setCausticsEnabled, causticsOn } from './scene/caustics.js';
import { setCausticsWaterY, releaseCaustics, updateCaustics } from './scene/caustics-gen.js';
import { createEffects } from './systems/effects.js';
import { createPearling } from './systems/pearling.js';
import { pearlOn } from './scenes/items/blade-mat.js';
import { Feeder } from './systems/feeder.js';
import { createLure } from './systems/lure.js';
import { SoundEngine } from './systems/sound.js';
import { createQuality } from './systems/quality.js';
import { createQualityEffects } from './systems/quality-effects.js';
import { createAmbience } from './systems/ambience.js';
import { createWeather, pondTint } from './systems/weather.js';
import { createSettingsStore } from './settings-store.js';
import { reflectDim } from './systems/reflect.js';
import { createSky } from './scene/sky-dome.js';
import { createWaterReflect } from './scene/water-reflect.js';
import { SPECIES } from './entities/fish/species.js';
import { loadSpeciesModels, fetchSpeciesSample, parseSpeciesSample } from './entities/fish/species-models.js';
import { startFishModels } from './entities/fish/first-models.js';
import { modelLoadPlan } from './entities/fish/catalog.js';
import { adoptLateModels, createLateQueue } from './entities/fish/late-models.js';
import { releasePhotoSource, photoFishProbe } from './fish/photo-fish.js';
import { media, RANK, isCached } from './systems/media-queue.js';
import { createFrameClock } from './systems/frame-clock.js';
import { createRenderGate, haltState } from './systems/render-gate.js';
import { createTimeSource } from './systems/time-source.js';
import { SPECIES_META } from './entities/fish/species-meta.js';
import { MILESTONES } from './systems/care.js';
import { createArrival } from './systems/arrival.js';
import { createFishGrid, rebuildFishGrid } from './entities/fish/steering.js';
import { fishRim } from './fish/glb-style.js';
import { createSceneStore } from './scenes/scene-store.js';
import { acquireWriter, browseOnly } from './systems/write-lock.js';
import { TANK_STYLES, NATURAL_CAMS, isNatural } from './scenes/tank-styles.js';
import { boundsFor } from './scenes/tank-bounds.js';
import { createSceneRuntime } from './scenes/scene-runtime.js';
import { createSceneSwitcher } from './scenes/scene-switch.js';
import { createSceneEditor } from './editor/scene-editor.js';
import { renderEncyclopediaPreviews, modelPreviewStats, syncEncyclopediaCounts } from './ui/encyclopedia.js';
import { createFishCard } from './ui/fish-card.js';
import { createSettingsPanel } from './ui/settings-panel.js';
import { installBackup } from './ui/backup.js';
import { createScenePicker } from './ui/scene-picker.js';
import { createTankInput, randomFeedPoint } from './ui/tank-input.js';
import { createPhotoMode } from './ui/photo-mode.js';
import { createThumbnails } from './ui/thumbnails.js';
import { createPostChain } from './scene/post-chain.js';
import { createFrameInputs } from './scene/frame-inputs.js';
import { installDebug } from './debug.js';
import { createCameraDrift } from './scene/camera-drift.js';
import { createPromo } from './promo/promo.js';
import { holdDialog, releaseDialog } from './ui/dialog.js';

/* ================================================================
 * 组合根：创建各模块、接线 DOM、驱动主循环
 * 场景（造景/鱼群/水色）由 scenes/ 下的文档驱动，见 scene-runtime.js
 * ================================================================ */
const VERSION='v2.4.0';
const $=(/** @type {string} */ id)=>{ const el=document.getElementById(id); if(!el) throw new Error(`missing #${id}`); return el; };

// 创建 WebGL 上下文和环境贴图时，浏览器可以并行读取当前缸的模型。
// 必须先拿写锁：createSceneStore 启动时会回写。水草测试缸只读，不抢锁。
const lab=new URLSearchParams(location.search).get('lab')==='plants' ? await import('./lab/plant-lab.js') : null;
if(lab) browseOnly();
const isWriter=lab ? false : await acquireWriter();
const store=createSceneStore();
lab?.openLab(store);
const lateModels=createLateQueue((id, model)=>adoptModel(id, model));
const initialModels=startFishModels(store.active().fish, { cached:isCached, queue:media, onLate:lateModels.push,
  sample:fetchSpeciesSample, parse:(raw, id)=>parseSpeciesSample(raw, /** @type {any} */ (SPECIES.find(s=>s.id===id))),
  original:(only, rank, onResult)=>loadSpeciesModels(SPECIES, { only, rank, onResult }) });

const world=createWorld();
const { renderer, scene, camera, controls, hemi, hoodSpot, fillLight, waterGlow, rim }=world;
const tank=createTank(scene);
const { tankGroup, waterUniforms, glassHigh, glassLow, sandMat, waterMesh, floorGlowMat }=tank;
// 后期链：降尺度场景（+ AO / FXAA）→ 水体镜头（折射/全内反射/光柱/吸收 + 景深）→ 泛光 → 调色上屏；
// 各阶段读写哪些目标、谁负责释放见 scene/post-chain.js 的 FRAME_STAGES
const chain=createPostChain({ renderer, scene, camera, light:hoodSpot, waterY:TANK.waterY,
  box:{ min:new THREE.Vector3(-TANK.W/2+TANK.glass, 0.02, -TANK.D/2+TANK.glass),
        max:new THREE.Vector3(TANK.W/2-TANK.glass, TANK.waterY, TANK.D/2+TANK.glass) },
  waterUniforms });
const { composer, renderPass, waterPass, bloom, grade }=chain;
try{ chain.precompilePasses(); }
catch(err){ console.warn('[scene] 后期预编译失败，由首帧接管',err); }
const lens=waterPass;               // 镜头（景深/雾化）API 已并入水体 pass；保留别名，调用点不变
const focusPt=new THREE.Vector3();
setCausticsWaterY(TANK.waterY);

const air={ x:1.6, z:0.5, on:true };          // 气泡发射点：场景里第一个气石（scene-runtime 原地更新）
const { bubbles, snow, ripples, precip }=createEffects({ tankGroup, air, sandHeight:groundY, waterY:TANK.waterY, scene });
const pearling=createPearling({ parent:tankGroup, material:/** @type {any} */ (bubbles.mesh.material), waterY:TANK.waterY });   // 水草草尖的细气泡线
const feeder=new Feeder({ tankGroup, sandHeight:groundY, waterY:TANK.waterY, ripples });
const lure=createLure({ tankGroup, camera, canvas:renderer.domElement });   // 逗鱼光点（按钮 / P 开关）

/* ---------- 场景基础：昼夜 / 存档 / 模型预加载 ---------- */
/** @type {any[]} */ const schools=[];         // 两个数组都由 runtime 原地维护
/** @type {any[]} */ const obstacles=[];
/** @type {ReturnType<typeof createFishGrid>} */ let fishGrid=createFishGrid();
const dayNight=createDayNight({ scene, lights:{ hoodSpot, hemi, fillLight, waterGlow, rim },
  waterUniforms, sandMat, shell:tank.shell, floorGlowMat, schools, fishRim, dimBackdrop:tank.dimBackdrop });

// 首帧只等在缸鱼的小样（各约 15 KB），原件随后逐种原位换上；回访时原件已在离线缓存里，直接等原件。
// 锦鲤没有小样，不挡首帧：先用程序化身体，模型到了再换（entities/fish/first-models.js）
// 布景与编译不等鱼：先用程序化身体把鱼群建起来，画第一帧之前再换上（见文件末尾）
/** @type {Record<string, any>} */ const glbMap={};

/* ---------- 设置（localStorage aquarium.settings：默认值 / 读取 / 迁移见 settings-store.js） ---------- */
const { settings, save: saveSettings }=createSettingsStore();
const weather=createWeather(settings);
const sound=new SoundEngine(); sound.setEnabled(settings.sound);
snow.pts.visible=settings.snow; pearlOn.value=settings.bubbles ? 1 : 0; setCausticsEnabled(settings.caustics);
/** @type {number|null} */ let docAbsorb=null;                                // 当前水景自带的水色浓淡（scene-doc.absorb，ADA 致敬景默认 1）
const applyAbsorb=()=>{ waterPass.uniforms.uSigmaK.value=settings.haze===false?0:(docAbsorb ?? settings.absorb); };   // 水体雾化总开关（关=吸收清零，更通透）× 水色浓淡（景内覆盖 > 全局滑杆）
applyAbsorb();
waterPass.setShafts(settings.shafts);                          // 光柱强度（画质最低档时由 onLevel 归零）
lens.setDof(settings.dof!==false);                             // 景深（画质最低档时由 onLevel 连带关闭）

/* ---------- 场景：存档 → 运行时（造景 / 鱼群 / 主题） ---------- */
let waterOn=true;                                // 水体合成总开关（__aqDebug.water(false) 回退网格水面）
/** @type {any} */ let editor=null;               // 提前声明：applyWaterMode 在 runtime.apply（编辑器创建前）就会被 onTank 调到
function applyWaterMode(){
  const nat=isNatural(runtime.doc.tank);
  const on=waterOn && !nat && !editor?.active;   // 玻璃缸且非编辑态才走合成水面
  waterPass.setWaterOn(on);                      // 关掉玻璃缸合成后仍保留景深和自然水域吸收
  waterMesh.visible=!editor?.active && (nat || !on);   // 缸走合成时藏网格；自然水域与回退态用网格
}
/** 换缸：饲料边界、点击范围、邻域网格、相机远近一起跟当前缸型走。input 还没建好时先跳过
 * @param {string} id */
function applyTankChrome(id){
  const b=boundsFor(id), style=TANK_STYLES[id] ?? TANK_STYLES.classic, rig=style.rig;
  const docA=store.active().absorb;                  // 景内默认水色浓淡（ADA 岩组/悠然/灰色山脉 = 1）
  docAbsorb=(typeof docA==='number') ? docA : (style.absorb ?? null);
  fishGrid=createFishGrid(0.7, b.grid);
  feeder.setHalf(b.feed.x, b.feed.z);
  snow.setArea(b.swim.x, b.swim.z);
  lure.setBounds(b);
  input?.setBounds(b);
  waterPass.setDofScale(style.dof ?? 1);
  waterPass.uniforms.uWaterY.value=b.volume.waterY;
  waterPass.uniforms.uSigma.value.fromArray(id==='reef' ? [0.62,0.31,0.12] :
    id==='stream' ? [0.13,0.09,0.15] : id==='river' ? [0.14,0.26,0.52] :   // 茶色水先吃蓝绿
    id==='ada' ? [0.27,0.09,0.12] :          // 超白缸清水：只留一点青，石头和灰木不被染绿
    id==='pond' || id==='outdoor' ? [0.29,0.2,0.38] : [0.45,0.16,0.22]);
  grade.uniforms.uSat.value=style.grade?.[0] ?? 1.08;          // 调色随缸型：ADA 作品照更艳、反差更大
  grade.uniforms.uContrast.value=style.grade?.[1] ?? 1.06;
  if(rig){ controls.minDistance=rig.min; controls.maxDistance=rig.max; camera.near=rig.near; camera.far=rig.far; }
  else { controls.minDistance=0.08; controls.maxDistance=15; camera.near=0.015; camera.far=60; }
  camera.updateProjectionMatrix();
  applyAbsorb();                                    // 水色浓淡跟着景走（切景即生效）
  camLow=style.kind!=='natural';
}
// 往下转的极限：玻璃缸可以压低到沙线附近往上仰视（像蹲在缸前看），相机高度不低于地板线——
// 缸外是柜面之上 CAM_FLOOR，缸内是沙面之上 CAM_SAND；按当前距离反推最大俯仰角，拉远时自动收窄。
// 自然水域低于地形会穿帮，仍以水平为限
const CAM_FLOOR=0.14, CAM_SAND=0.12, CAM_LOW_MAX=Math.PI*0.62, CAM_FLAT=Math.PI*0.49;
let camLow=true;
function limitPolar(){
  if(!camLow){ controls.maxPolarAngle=CAM_FLAT; return; }
  const p=camera.position, g=boundsFor(runtime.doc.tank).glassInner;
  const inside=Math.abs(p.x)<g.x+0.05 && Math.abs(p.z)<g.z+0.05;
  const floor=inside ? groundY(p.x, p.z)+CAM_SAND : CAM_FLOOR;
  const d=Math.max(0.5, p.distanceTo(controls.target));
  const k=Math.max(-1, Math.min(1, (controls.target.y-floor)/d));
  controls.maxPolarAngle=Math.max(CAM_FLAT, Math.min(CAM_LOW_MAX, Math.PI/2+Math.asin(k)));
}
/** @type {ReturnType<typeof createTankInput>|null} */ let input=null;
let pearlDirty=true;
const runtime=createSceneRuntime({ tankGroup, tank, glbMap, schools, obstacles, air, renderer,
  onTheme:(/** @type {any} */ t)=>dayNight.setTheme(t),
  onTank:(/** @type {any} */ t, /** @type {string} */ id)=>{ dayNight.setTank(t); setHint(t.kind==='natural'); applyWaterMode(); applyTankChrome(id); },
  onSchools:()=>dayNight.refresh(),
  onItems:()=>pearlDirty=true,                // 布景变了：下一帧重取出泡点（首次应用时 runtime 还没赋值）
  level:settings.qualityMode==='auto' ? 0 : Number(settings.qualityMode),
  canSave:()=>!store.readOnly });             // 场景存档来自更新版本：饲养存档也只读
// 首屏材质分三批提交给驱动并行编译：缸和鱼的着色器最长，趁布景还没建先交；布景建好再交一批；小样到了补齐（文件末尾）
const precompile=()=>chain.precompile().catch(err=>console.warn('[scene] 首屏预编译失败，由首帧接管', err));
{ const probe=photoFishProbe(); scene.add(probe); precompile(); scene.remove(probe); }
runtime.apply(store.active(), { fresh:true });
// 等着换小样的鱼先藏起来，不为用不上的程序化身体编译着色器
const awaited=schools.filter(s=>modelLoadPlan(store.active().fish).blocking.includes(s.spec.id));
for(const s of awaited) s.group.visible=false;
// 每个物种到达时只更新当前场景和已打开的图鉴。单个慢请求不挡住其他预览。
function adoptModel(/** @type {string} */ id, /** @type {any} */ model){
  const old=glbMap[id];
  const swapped=!!model && adoptLateModels(glbMap, { [id]:model }, key=>runtime.useModel(key)).length>0;
  if(!model) glbMap[id] ??= null;   // undefined 还在加载，null 明确失败；已有小样的留着小样
  else if(old?.sample) releasePhotoSource(old.photo);
  if(!guideEl.hidden) renderEncyclopediaPreviews(glbMap);
  return swapped;
}
dayNight.setLamp(settings.lamp);               // 灯光亮度（设置面板滑杆），先于昼夜状态应用
dayNight.jump(settings.night||0);              // 启动即应用已保存的昼晚状态
dayNight.setWeather(weather.frame());          // 存档里的天气（默认晴天 = 恒等）
U.wet.value=weather.wet;
/** @type {(st:any)=>void} */ let onWeather=()=>{};
const murkBase=()=>{
  const st=TANK_STYLES[runtime.doc?.tank];
  if(!st?.bowl) return 0;                      // 玻璃缸与旧自然水域：晴天 uMurk=0
  const q=Math.min(1, Math.max(0.35, Number(settings.clarity) || 0.88));
  return pondTint(q, q);
};
// 灯光定时器 + 开缸浊度（跟随本地时间开着时，启动直接对上当前时刻）
const ambience=createAmbience({ settings, dayNight, lens, snow, scene, waterUniforms, isNatural:()=>isNatural(runtime.doc.tank),
  knownIds:store.list().map((/** @type {any} */ d)=>d.id), onFlip:()=>syncLightButton(),
  weather, murkBase, onWeather:(/** @type {any} */ st)=>onWeather(st) });

/* ---------- 轻提示 ---------- */
const toastEl=$('toast');
/** @type {number|undefined} */ let toastTimer;
function toast(/** @type {string} */ msg){
  toastEl.textContent=msg; toastEl.classList.add('on');
  clearTimeout(toastTimer); toastTimer=setTimeout(()=>toastEl.classList.remove('on'), msg.length>20?4200:2200);
}
if(lab) toast('水草测试缸：可以随意造景，改动不会保存');
else if(!isWriter) toast('水族箱已在另一个窗口打开：这里可以观赏，但改动不会保存');
else if(store.readOnly) toast('存档来自更新的版本：本次的修改不会被保存');
else if(store.recovered) toast('水景存档无法读取，已备份并恢复为默认水景');

/* ---------- 交互：喂食 / 识鱼 / 敲玻璃 / 逗鱼 ---------- */
const fishCard=createFishCard({ camera, schools, getCare:()=>runtime.care, getSceneId:()=>runtime.doc.id });
input=createTankInput({ camera, canvas:renderer.domElement, schools, fishCard, feeder, sound,
  isBlocked:()=>editor?.active || lure.on });     // 逗鱼时点击让位给光点（不喂食/识鱼/敲玻璃）
input.setBounds(boundsFor(runtime.doc.tank));
$('bFeed').addEventListener('click',()=>input.feedAt(randomFeedPoint()));

/* ---------- 逗鱼模式：光标化作水中光点，引导鱼群追逐盘旋 ---------- */
const bPlay=/** @type {HTMLButtonElement} */ ($('bPlay'));
function setPlay(/** @type {boolean} */ on){
  lure.set(on);
  bPlay.classList.toggle('on',on);
  bPlay.setAttribute('aria-pressed',String(on));
  if(on) toast('逗鱼模式：移动光标，引导鱼群追逐光点');
}
bPlay.addEventListener('click',()=>{ sound.ensure(); setPlay(!lure.on); });
lure.setOnNibble(()=>sound.pling());

/* ---------- 相机预设 ---------- */
const CAM_PRESETS=[
  { pos:[0,1.34,4.3], tgt:[0,1.05,0], fit:[2.46,1.385,0.9] },
  { pos:[5.6,1.4,2.1], tgt:[0,1.0,0]   },
  { pos:[0.0,4.7,3.2], tgt:[0,0.8,0]   },
  { pos:[1.3,1.0,3.0], tgt:[0.3,0.95,0] },
];
/** @type {any} */ let camTween=null; let camIdx=0;
const FOV0=camera.fov;                           // 缺省视角；机位可带 fov（作品照用长焦），切到别的机位时缓回缺省
/** 机位 fit:[半宽, 半高, 前玻璃 z]：按当前画面宽高比与该机位的 fov，把相机推到"缸宽正好撑满画面、水体高度也装得下"的距离
 * （作品照机位用，窄屏不会裁掉两侧，宽屏不会离得太远） @param {any} p */
function framing(p){
  const fov=p.fov ?? FOV0;
  if(!p.fit) return { pos:p.pos, fov };
  const [hw, hh, z0]=p.fit, half=Math.max(hw/camera.aspect, hh);
  // 竖屏要退得很远才装得下缸宽：退到距离上限为止，剩下的靠放宽视角（否则被 maxDistance 截住，两侧裁掉）
  const d=Math.min(half/Math.tan(THREE.MathUtils.degToRad(fov/2)), controls.maxDistance*0.97-z0);
  return { pos:[p.pos[0], p.pos[1], z0+d], fov:THREE.MathUtils.radToDeg(Math.atan(half/d))*2 };
}
function tweenCam(/** @type {any} */ preset, /** @type {number} */ dur=1.4){
  const f=framing(preset);
  camTween={ from:camera.position.clone(), fromT:controls.target.clone(),
    to:new THREE.Vector3(...f.pos), toT:new THREE.Vector3(...preset.tgt), t:0, dur,
    fov0:camera.fov, fov1:f.fov };
}
const setFov=(/** @type {number} */ f)=>{ if(camera.fov!==f){ camera.fov=f; camera.updateProjectionMatrix(); } };
controls.addEventListener('start',()=>{ if(camTween) setFov(camTween.fov1); camTween=null; });   // 手动接管：视角直接落到目标值
// 自然水域没有前玻璃，机位改为俯视水面；大户外池塘用自己的一组（更远、更高）
const camPresets=()=>{
  const st=TANK_STYLES[runtime.doc.tank];
  if(st?.cams) return st.cams;
  return isNatural(runtime.doc.tank) ? NATURAL_CAMS : CAM_PRESETS;
};
$('bCam').addEventListener('click',()=>{ const cams=camPresets(); camIdx=(camIdx+1)%cams.length; tweenCam(cams[camIdx]); });
tweenCam(camPresets()[0], 2.6);   // 开场运镜

/* ---------- 昼夜按钮 ---------- */
const bLight=/** @type {HTMLButtonElement} */ ($('bLight'));
function syncLightButton(){              // 按钮显示"点击后会切到"的状态
  const night=dayNight.target>0.5;
  bLight.classList.toggle('is-night',night);
  const lightLabel=night?'日间':'夜间';
  /** @type {HTMLElement} */ (bLight.querySelector('span')).textContent=lightLabel;
  bLight.title=night?'切换到日光':'切换到月光';
  bLight.setAttribute('aria-label', lightLabel);
}
syncLightButton();
/** 手动定昼夜：视为关闭自动循环与定时器（Dock 按钮 / 设置里的"日间""夜间"） @param {boolean} night */
function setManualLight(night){
  settings.cycle=false; settings.clock=false;
  dayNight.target=night?1:0;
  settings.night=dayNight.target; saveSettings();
  syncLightButton();
}
/** 设置弹层"光照"四选一的当前值 @returns {'day'|'night'|'cycle'|'clock'} */
const lightMode=()=>settings.clock ? 'clock' : settings.cycle ? 'cycle' : dayNight.target>0.5 ? 'night' : 'day';
bLight.addEventListener('click',()=>{ setManualLight(!(dayNight.target>0.5)); settingsPanel.refresh(); });

/* ---------- 底部操作提示：自然水域没有玻璃，双击改叫"拍水面" ---------- */
function setHint(/** @type {boolean} */ natural){
  const el=document.getElementById('hint');
  if(el) el.textContent=`拖动换角度\u3000·\u3000点鱼看资料\u3000·\u3000双击${natural ? '拍水面' : '敲玻璃'}`;
}

// 静置只看鱼。触屏保留控件，避免第一下想唤出工具栏却投了食。
let restTimer=0;
function wakeHud(){
  document.body.classList.remove('resting');
  clearTimeout(restTimer);
  restTimer=window.setTimeout(()=>document.body.classList.add('resting'),4800);
}
for(const type of ['pointermove','pointerdown','keydown','wheel','focusin'])
  addEventListener(type,wakeHud,{ passive:true, capture:true });

/* ---------- 暂停 / 继续 ---------- */
let paused=false;
const bPause=/** @type {HTMLButtonElement} */ ($('bPause'));
/** @param {boolean} on */
function setPaused(on){
  paused=!!on;
  bPause.classList.toggle('on', paused);
  bPause.setAttribute('aria-pressed', String(paused));
  const sp=bPause.querySelector('span');
  if(sp) sp.textContent=paused ? '继续' : '暂停';
}
bPause.addEventListener('click',()=>{ setPaused(!paused); bPause.blur(); });
/** 画面该不该定住：主循环停模拟、停渲、停画质采样都只认这一处，恢复后每帧照画。
 * covered = 图鉴或“我的水景”盖着：连镜头也停在原处；它不是暂停，按钮、文案和气泡声不跟着变 */
const halted=()=>haltState({ paused, dialog:!guideEl.hidden || picker.isOpen,
  busy:!(/** @type {any} */ (window)).__aqReady || switcher.switching || !!camTween || gliding });
/** 拖动松手后镜头还在滑（上一帧 controls.update 报告机位变了） */ let gliding=false;

/* ---------- 缩略图：固定正面机位补拍，实现与推迟条件见 ui/thumbnails.js ---------- */
const thumbs=createThumbnails({ camera, composer, renderer, store, runtime, ambience,
  isEditorActive:()=>!!editor?.active, isPhotoOn:()=>!!photo?.on });

/* ---------- 场景切换（淡出 → 重建 → 淡入） ---------- */
const hudScene=$('hudScene'), bScenes=$('bScenes'), fadeEl=$('sceneFade');
const syncHud=()=>{                               // 左上角水景名兼"我的水景"入口
  hudScene.textContent=runtime.doc.name;
  bScenes.setAttribute('aria-label', `我的水景（当前：${runtime.doc.name}）`);
};
/** 刚新建、还没保存过的空缸（放弃造景时删掉） @type {{ id:string, back:string }|null} */ let pendingNew=null;
const switcher=createSceneSwitcher({ store,
  fade:{ show:()=>fadeEl.classList.add('on'), hide:()=>fadeEl.classList.remove('on') },
  prepare:()=>{ if(paused) setPaused(false); feeder.clear(); bubbles.reset(); pearling.reset(); fishCard.hide(); },
  apply:(doc)=>{
    for(const id of Object.keys(doc.fish)) if(doc.fish[id]>0) media.promote(id, RANK.TANK);   // 新缸的鱼先下
    runtime.apply(doc, { fresh:true });
    syncHud(); updateCareHud();
    camIdx=0; tweenCam(camPresets()[0], 1.8);
  },
  // 黑场期间预编译新场景用到的着色器（并行编译扩展可用时不阻塞主线程），揭幕后第一帧不再卡顿
  precompile:chain.precompile,
  reveal:(id, then)=>{
    ambience.enterScene(id);                  // 第一次来的水景（含新建空缸）：水由微浊转清
    if(then) then(); else { toast(`欢迎来到「${runtime.doc.name}」`); thumbs.schedule(); }
  },
  fail:()=>toast('切换水景失败：存储空间可能已满，已留在当前水景'),
});
/** 切换水景；失败时停在原场景并提示（不会调用 then） */
function switchScene(/** @type {string} */ id, /** @type {{ force?:boolean, then?:(()=>void)|null }} */ opts={}){
  return switcher.switchTo(id, opts);
}

/* ---------- 造景编辑器 / 水景选择 ---------- */
editor=createSceneEditor({ canvas:renderer.domElement, camera, controls, runtime, store, tweenCam, toast, captureThumb:thumbs.capture,
  onEnter:()=>{ fishCard.hide(); settingsPanel.close(); feeder.clear(); if(lure.on) setPlay(false); runtime.setBatching(false); applyWaterMode(); },   // 俯视时水面挡造景；拆批+关水恢复逐件拾取
  onExit:(/** @type {any} */ saved)=>{
    syncHud(); runtime.setBatching(true); applyWaterMode();   // 编辑结束立即重批+重开水体（apply 已跑过，这里补同步）
    if(saved) ambience.afterSave();
    // 新建空缸后在造景里直接放弃：这个缸从没保存过，删掉并回到原来的水景（此前会留下一个空缸，人也停在里面）
    const nw=pendingNew; pendingNew=null;
    if(nw && !saved && store.activeId===nw.id && store.remove(nw.id)){
      switchScene(store.get(nw.back) ? nw.back : store.activeId, { force:true, then:()=>toast('已放弃新建的水景') });
    }
  } });
const picker=createScenePicker({ store, toast,
  onSwitch:(/** @type {string} */ id, /** @type {any} */ opts)=>switchScene(id, opts),
  onEdit:(/** @type {string} */ id)=>switchScene(id, { then:()=>editor.enter() }),
  onCreate:(/** @type {string} */ id)=>{ pendingNew={ id, back:store.activeId }; switchScene(id, { then:()=>editor.enter() }); } });
picker.onRenamed=(/** @type {string} */ id)=>{ if(id===store.activeId){ runtime.doc.name=(store.get(id) ?? { name:'' }).name; syncHud(); } };
bScenes.addEventListener('click',()=>{ settingsPanel.close(); fishCard.hide(); picker.open(); });
$('bEdit').addEventListener('click',()=>editor.enter());

/* ---------- 帮助（设置 › 更多 里打开）/ 图鉴 ---------- */
const helpEl=$('help');
const castEl=helpEl.querySelector('.help-cast');
if(castEl) castEl.textContent='缸中居民：'+SPECIES.map(s=>SPECIES_META[s.id]?.name).filter(Boolean).join(' · ');
const openHelp=()=>holdDialog(helpEl, '#helpClose');
const closeHelp=()=>{ if(!helpEl.hidden) releaseDialog(helpEl); };
$('bHelp').addEventListener('click',()=>{
  settingsPanel.close();
  $('bSettings').focus();                         // 关掉说明后焦点回到设置按钮（弹层已收起）
  openHelp();
});
$('helpClose').addEventListener('click', closeHelp);
helpEl.addEventListener('click',e=>{ if(e.target===helpEl) closeHelp(); });
const guideEl=$('encyclopedia');
const syncBondHud=()=>{                       // 图鉴页脚的亲密度进度
  const c=runtime.care, lv=c.bondLevel;
  $('bondText').textContent = lv>=MILESTONES.length
    ? `亲密度 Lv.${lv} · ${c.bondProgress()>=1 ? '鱼儿们容光焕发' : '鱼群渐渐泛起光泽'}`
    : `亲密度 Lv.${lv} · 距离下一位新朋友 ${Math.round(c.bondProgress()*100)}%`;
};
function openGuide(){
  holdDialog(guideEl, '#guideClose'); guideEl.setAttribute('aria-hidden','false');
  syncBondHud(); syncEncyclopediaCounts(runtime.doc.fish);
  renderEncyclopediaPreviews(glbMap);
}
const closeGuide=()=>{ if(guideEl.hidden) return; releaseDialog(guideEl); guideEl.setAttribute('aria-hidden','true'); };
$('bGuide').addEventListener('click',openGuide);
$('guideClose').addEventListener('click',closeGuide);
guideEl.addEventListener('click',e=>{ if(e.target===guideEl) closeGuide(); });

/* ---------- 设置弹层 ---------- */
const settingsPanel=createSettingsPanel({ settings, lightMode, isBowl:()=>!!TANK_STYLES[runtime.doc.tank]?.bowl,
  onChange:(/** @type {string} */ key,/** @type {any} */ value)=>{
  if(key==='light'){ setManualLight(value==='night'); return; }   // 光照"日间 / 夜间"：不是存档键，走手动昼夜
  settings[key]=value;
  if(key==='sound'){ sound.setEnabled(value); if(value){ sound.ensure(); sound.blip(); } }
  if(key==='snow') snow.pts.visible=value;
  if(key==='bubbles') pearlOn.value=value ? 1 : 0;
  if(key==='caustics') setCausticsEnabled(value);
  if(key==='absorb' || key==='haze') applyAbsorb();   // 雾化总开关或浓度变了都重算吸收
  if(key==='shafts') waterPass.setShafts(qualityFX.bloom ? value : 0);
  if(key==='dof') lens.setDof(!!value && qualityFX.bloom);   // 画质最低档时与光柱一致：保持关闭
  if(key==='lamp') dayNight.setLamp(value);
  if(key==='qualityMode') applyQualityLock();     // 手动锁档 / 切回自动
  if(key==='weatherMode') weather.set(String(value));
  if(key==='weatherI') weather.set(weather.mode, /** @type {number} */ (value));
  if(key==='weatherAuto') weather.setAuto(!!value);
  if(key==='weatherMode' || key==='weatherI' || key==='weatherAuto'){
    Object.assign(settings, weather.snapshot());
    dayNight.setWeather(weather.frame());
    U.wet.value=weather.wet;
  }
  saveSettings();
}});
onWeather=(/** @type {any} */ st)=>{
  settings.weatherMode=st.mode; settings.weatherI=st.intensity; settings.weatherWet=st.wet;
  settingsPanel.sync('weatherMode', st.mode);
  settingsPanel.sync('weatherI', st.intensity);
  saveSettings();
};
addEventListener('pointerdown',()=>sound.ensure(),{ once:true });
installBackup({ toast });                         // 设置弹层里的存档导出/导入

/* ---------- PWA：生产构建注册 Service Worker（离线可玩），dev / npm run serve 不介入。等画面要的都下完再装，不抢带宽 ---------- */
if(import.meta.env?.PROD && 'serviceWorker' in navigator){
  media.idle().then(()=>navigator.serviceWorker.register('./sw.js')).catch(err=>console.warn('[pwa] 注册失败', err));
}

/* ---------- 拍照模式 / 全局按键 ---------- */
const photo=createPhotoMode({ renderer, composer, hideTargets:['hud','dock','care','hint'],
  onEnter:()=>{ fishCard.hide(); settingsPanel.close(); },
  onShot:ok=>toast(ok?'照片已保存':'拍摄失败，请稍后再试') });
$('bPhoto').addEventListener('click',()=>photo.set(true));
addEventListener('keydown',e=>{
  if(editor.active) return;                    // 编辑器有自己的快捷键
  if(e.key==='Escape'){
    if(!guideEl.hidden) closeGuide();
    closeHelp();
    if(picker.isOpen) picker.close();
    fishCard.hide(); settingsPanel.close();
    if(photo.on) photo.set(false);
  }
  if((e.key==='h'||e.key==='H') && !e.repeat && !(e.target instanceof HTMLInputElement)) photo.press();
  if((e.key==='p'||e.key==='P') && !e.repeat && !(e.target instanceof HTMLInputElement)){ sound.ensure(); setPlay(!lure.on); }
  if(e.code==='Space' && !e.repeat && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLSelectElement) && !(e.target instanceof HTMLButtonElement) && guideEl.hidden && !picker.isOpen){
    e.preventDefault();
    setPaused(!paused);
  }
});

/* ================================================================
 * 主循环
 * ================================================================ */
const time=createTimeSource();                   // 帧间隔来源：墙钟，宣传片 / 调试可钉成固定步长（systems/time-source.js）
const statsEl=$('stats'), careFill=$('careFill'), careText=$('careText');
$('verText').textContent=`Aquarium ${VERSION}`;
const frameClock=createFrameClock();             // 画面 dt / 模拟 simDt / 真实 realT + FPS 采样窗（systems/frame-clock.js）
renderer.info.autoReset=false;                    // 整帧统计（含阴影/后期）由主循环手动重置（__aqDebug.perf 用）

/* ---------- 自然水域：天空穹顶 + 平面反射（玻璃缸不走这里） ---------- */
const sky=createSky({ renderer, scene, hemi });
/** @type {any[]} */ const reflectRoots=[];
const reflect=createWaterReflect({ renderer, scene, camera, waterMesh, waterUniforms, sky,
  hideRoots:()=>{                                 // 复用数组：反射 pass 每帧调用
    reflectRoots.length=0;
    for(const s of schools) reflectRoots.push(s.group);
    for(const p of precip.parts) reflectRoots.push(p);
    return reflectRoots;
  } });

/* ---------- 自动画质：阶梯降级（像素预算+像素比上限 → 1.25/1 + 低配玻璃 → 关泛光），帧率回升逐级恢复 ---------- */
const coarsePointer=matchMedia?.('(pointer:coarse)').matches ?? false;   // 触屏上限 1.5（与 setup.js 一致）
const qualityFX=createQualityEffects({ renderer, composer, bloom, lens, tankGroup, glassHigh, glassLow,
  waterPass, renderPass, precip, reflect, runtime, tank, sun:hoodSpot, settings });   // 档位 → 渲染器/场景副作用（见 systems/quality-effects.js）
chain.attach({ reflect, shadowTick:qualityFX.shadowTick });
const quality=createQuality({ baseRatio:Math.min(devicePixelRatio, coarsePointer?1.5:2), onLevel:qualityFX.apply });

// 手动画质锁：'auto' 交给阶梯，数字档位直接锁定（不再采样自动升降）
function applyQualityLock(){
  if(settings.qualityMode!=='auto') quality.force(Number(settings.qualityMode));
}
if(settings.qualityMode!=='auto') applyQualityLock();

const onEat=(/** @type {any} */ school, /** @type {number} */ i)=>{ school.setGrowth(i, runtime.care.eat(school.spec.id,i)); sound.crunch(); };
const onGulp=(/** @type {THREE.Vector3} */ p)=>ripples.spawn(p.x, p.z);   // 迷鳃鱼上水面吞气：水面一圈涟漪
function updateCareHud(){                // 圆环 pathLength=100：dashoffset = 100 - 百分比
  careFill.style.strokeDashoffset=`${100-Math.round(runtime.care.satiety*100)}`;
  careText.textContent=runtime.care.status();
}
/* ---------- 亲密度里程碑：攒够就发一条新鱼入缸（原地加，不重建鱼群；实现见 systems/arrival.js） ---------- */
const arrival=createArrival({ runtime, store, toast, sound, updateHud:updateCareHud });
syncHud();
thumbs.schedule();

/* ---------- 镜头呼吸：静置后机位缓慢漂浮，任何输入很快滑回；系统要求减少动态效果时不漂 ---------- */
const drift=createCameraDrift();
drift.setEnabled(!matchMedia?.('(prefers-reduced-motion: reduce)').matches);
for(const ev of ['pointerdown','wheel','keydown']) addEventListener(ev, ()=>drift.poke(), { passive:true, capture:true });

// 只重建 GPU 内容，保留未保存的造景、鱼群和相机。three 的恢复监听先重建渲染器内部状态。
let contextLost=false;
renderer.domElement.addEventListener('webglcontextlost',()=>{
  contextLost=true;
  runtime.rebuildBatches();
  world.releaseGPU(); sky.releaseEnvironment(); releaseCaustics(); reflect.dispose(); chain.dispose();
});
renderer.domElement.addEventListener('webglcontextrestored',()=>{
  sky.restoreEnvironment(world.restoreGPU());
  if(halted().still) updateCaustics(renderer, hoodSpot, { t:U.time.value, dt:0, flow:U.flow.value, chop:U.chop.value, on:causticsOn.value>0 });
  contextLost=false;
  inputs.invalidate();
});

/* ---------- 暂停停渲：输入与上次画完时相同就不走后期链（见 systems/render-gate.js、scene/frame-inputs.js） ---------- */
const inputs=createFrameInputs({ renderer, scene, camera, composer });
/** 本帧倒影开关与镜头呼吸：只在渲染时才作用到场景上，扫描看不到，单独写 */
let reflectOn=false, drifting=false;
const gate=createRenderGate(w=>{
  w.num(reflectOn && reflect.wanted ? 1 : 0); w.num(drifting ? 1 : 0);
  if(drifting){ const o=drift.off; w.num(o.px); w.num(o.py); w.num(o.pz); w.num(o.tx); w.num(o.ty); }
  inputs.writeView(w);
}, inputs.writeScene);
for(const ev of ['pointerdown','pointermove','pointerup','wheel','click','keydown','input','change'])
  addEventListener(ev, ()=>{ if(!halted().covered) gate.look(); }, { passive:true, capture:true });   // 用户操作：当帧就看场景（在对话框里滚动、点按不改场景，不必每帧扫）
// 窗口重新露出时浏览器可能已回收画布内容
for(const ev of ['visibilitychange','pageshow']) addEventListener(ev, ()=>inputs.invalidate(), { capture:true });
const statsTail=()=>`${quality.label}${settings.qualityMode==='auto' ? '（自动调节）' : '（已锁定）'} · ${runtime.fishTotal()} 条鱼`;
let idle=false, statsText='';                     // idle = 画面定住且静止，正在停渲
/** 敲玻璃的本帧镜头偏移。对话框盖住时留着，定格与恢复都不跳 @type {{ x:number, y:number }|null} */ let shake=null;
const setStats=(/** @type {string} */ s)=>{ if(s!==statsText) statsEl.textContent=statsText=s; };

/** @param {boolean} [force] 工具逐帧调用时为真：每次都真画 */
function frame(force=false){
  if(contextLost) return;
  const { still, covered }=halted();
  if(!still) renderer.info.reset();              // 与 autoReset=false 配对：统计覆盖主场景+阴影+后期整帧；停渲时保留上一完整帧的数
  const ft=frameClock.tick(time.delta(), still);
  const rawDt=ft.rawDt, dt=ft.dt;
  U.time.value+=ft.simDt;
  const t=U.time.value;

  if(!still) ambience.update(dt, t);             // 昼夜（自动循环 / 本地时间）+ 开缸浊度

  if(camTween){                                 // 相机运镜（对话框盖住时也先走完，见 haltState）
    camTween.t+=dt;
    const k=Math.min(1,camTween.t/camTween.dur), e=1-Math.pow(1-k,3);
    camera.position.lerpVectors(camTween.from,camTween.to,e);
    controls.target.lerpVectors(camTween.fromT,camTween.toT,e);
    setFov(camTween.fov0+(camTween.fov1-camTween.fov0)*e);
    if(k>=1) camTween=null;
  }
  if(!covered){                                 // 盖住时镜头不动，对焦停在半路，关掉后接着走
    limitPolar();
    controls.dampingFactor=1-Math.pow(0.92,dt*60);
    gliding=controls.update();
    lens.focusOn(fishCard.focusPoint(focusPt) ?? controls.target, dt);   // 识鱼时拉焦到那条鱼
  }

  const wxNow=weather.frame();                   // 每帧只算一次天气帧
  if(!still){
    // 兴奋度：有饲料 → 升到食欲上限（饿 → 疯抢，饱 → 懒散）
    const care=runtime.care;
    care.update(dt);
    if(care.milestoneDue() && !editor.active && !switcher.switching) arrival.grant();
    runtime.setGloss(care.glossK());            // 里程碑领完后的余量换光泽（同值不重设）
    const appetite=care.appetite();
    const active=feeder.pellets;
    // 兴奋度：有饲料 → 食欲上限（饿 → 疯抢，饱 → 懒散）；逗鱼光点 → 固定的玩耍兴奋（也会叫醒夜眠的鱼）
    U.excite.value+=((Math.max(active.length?appetite:0, lure.on?0.55:0))-U.excite.value)*Math.min(1,dt*1.4);
    if(!input) return;
    shake=input.update(dt, t);
    // 夜间睡眠：喂食与惊吓都会把鱼叫醒
    const sleep=sstep(0.55,0.9,dayNight.k)*(1-U.excite.value)*(1-input.fear);

    const flow=/** @type {any} */ (TANK_STYLES[runtime.doc.tank])?.env?.current ?? 0;   // 溪流/小河的水流
    feeder.flow=flow; snow.flow=flow; U.flow.value=flow;
    feeder.wafers=schools.some(s=>s.spec.hug!=null && s.spec.count>0) ? 3 : 0;   // 有底栖鱼才投沉底片
    lure.update(dt, t);                            // 光点视觉/位置先就位，鱼群本帧就追得上
    const ctx={ obstacles, passages:runtime.passages, pellets:active, feeder, excite:U.excite.value, time:t, schools, current:flow,
      appetite, fear:input.fear, sleep, onEat, onGulp, grid:fishGrid, lure };
    rebuildFishGrid(fishGrid, schools);             // 共享统一网格：同种/异种 pair 查询走邻域
    for(const s of schools) s.update(dt,ctx);

    feeder.update(dt,t);
    bubbles.mesh.visible=settings.bubbles && air.on;
    if(bubbles.mesh.visible) bubbles.update(dt,t);
    if(pearlDirty){ pearlDirty=false; pearling.setSpots(runtime.pearlSpots()); }
    pearling.mesh.visible=settings.bubbles;
    if(settings.bubbles) pearling.update(dt, t, 1-dayNight.k);
    if(snow.pts.visible) snow.update(dt,t);
    ripples.update(dt);
    precip.update(dt, wxNow, t);
  } else {
    bubbles.mesh.visible=settings.bubbles && air.on;
    if(!covered) shake=null;
  }
  sound.update(dt, !paused && settings.bubbles && air.on);   // 只有暂停才静音，对话框盖住时气泡声照旧
  editor.update(t);
  const natural=isNatural(runtime.doc.tank);
  if(!still) sky.update(dt, dayNight.k, wxNow, hoodSpot.position, natural);
  sky.place(camera.position);
  reflect.setDim(reflectDim(dayNight.k, wxNow));
  runtime.glowShore(dayNight.k);                 // 先点灯，反射 pass 里的石灯才是亮的
  // 反射 → 焦散泼溅（按实时波面，随浪与水流走；焦散关时不画）→ 阴影限频（频率随画质档）→ 后期链；
  // 暂停时焦散与阴影都不更新。shake = 敲玻璃的镜头轻震，只影响本帧渲染
  if(!covered) drifting=drift.update(dt, t, !!camTween || editor.active || photo.on || still)>0;
  reflectOn=natural && !editor.active && waterMesh.visible;
  if(still && !force && !gate.due()){
    frameClock.skip();
    if(paused) setStats(`已暂停，画面静止时不重画 · ${statsTail()}`);   // 锁档、鱼数可能不改画面也会变，每帧对一次
    if(!idle){ idle=true; updateCareHud(); }
    return;
  }
  idle=false;
  if(still) renderer.info.reset();
  chain.render({ drift:drifting ? { off:drift.off, target:controls.target } : null, reflectOn, rawDt, shake,
    sim:still ? null : { t, dt, flow:U.flow.value, chop:U.chop.value, caustics:causticsOn.value>0 } });
  if(still && !force) gate.drawn(); else gate.reset();

  const w=(/** @type {any} */ (window));
  if(!w.__aqReady){                              // 首帧：隐藏加载层
    w.__aqReady=true;
    const l=$('loading');
    l.classList.add('done');
    setTimeout(()=>l.remove(),350);
    // 安装清单会带出 40 KB 图标，首帧之后再声明
    document.head.append(Object.assign(document.createElement('link'),{ rel:'manifest', href:'./manifest.webmanifest' }));
    wakeHud();
  }

  // FPS / 自动画质：按真实帧间隔统计（页面隐藏回来的大间隔重置窗口，不计入）
  const fps=ft.fps;
  if(covered) frameClock.skip();                 // 盖住时只有零星补画，不是连续帧率：不报 FPS，不喂自动画质
  else if(fps!=null){
    setStats(`实时 ${fps} FPS · ${statsTail()}`);   // 设置 › 画面
    updateCareHud();
    if(settings.qualityMode==='auto') quality.sample(fps, ft.realT);   // 门槛/迟滞按真实秒计：低帧率下模拟时间会被 clamp 拖慢
  }
}
precompile();
const firstModels=await initialModels;
console.info('[fish] first models:', Object.entries(firstModels).map(([id,m])=>id+(m?.sample ? '(sample)' : m ? '' : '(failed)')).join(', ')||'none (procedural fallback)');
for(const [id,m] of Object.entries(firstModels)) adoptModel(id, m);
for(const s of awaited) s.group.visible=true;     // 小样和原件都没有的，露出程序化身体
precompile();
const loop=()=>frame();                            // three 会传时间戳进来，不能直接当 force
renderer.setAnimationLoop(loop);

addEventListener('resize',()=>{
  if(!innerWidth || !innerHeight) return;         // 最小化 / 隐藏时尺寸为 0：保持原来的投影与画布，恢复时会再来一次 resize
  camera.aspect=innerWidth/innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth,innerHeight);
  composer.setSize(innerWidth,innerHeight);
  quality.reapply();                              // 像素预算依赖窗口尺寸，resize 后重算当前档的实际像素比
  if(!guideEl.hidden) renderEncyclopediaPreviews(glbMap);
});

installDebug({ composer, schools, obstacles, air, feeder, dayNight, ambience, settings, input, fishCard, runtime, store, editor, camera, controls, waterPass, lure, renderPass,
  bloom, lens, scene, hoodSpot, waterMesh, glassHigh, modelPreviewStats, updateCareHud, switchScene, randomFeedPoint,
  sky, reflect,
  stopCamTween:()=>{ camTween=null; }, renderer, loopFrame:()=>frame(true), quality, time, drift,
  isPaused:()=>paused, setPaused,
  setCycle:(/** @type {boolean} */ on)=>{ settings.cycle=on; },   // 只改本次运行，不落盘
  settingsPanel,
  setWeather:(/** @type {string} */ mode, /** @type {number|undefined} */ intensity)=>{
    weather.set(mode, intensity); weather.setAuto(false); settings.weatherAuto=false;
    settingsPanel.set('weatherAuto', false);
    settingsPanel.sync('weatherMode', weather.mode); settingsPanel.sync('weatherI', weather.intensity);
    const f=weather.frame(); dayNight.setWeather(f); U.wet.value=weather.wet;
    return { mode:f.mode, intensity:f.intensity, rain:+f.rain.toFixed(3), snow:+f.snow.toFixed(3), grey:+f.grey.toFixed(3), chop:+f.chop.toFixed(3) };
  },
  weather:()=>weather.snapshot(),
  setWaterOn:(/** @type {boolean} */ on)=>{ waterOn=on; applyWaterMode(); },   // __aqDebug.water：关=回退网格水面
  mediaIdle:()=>media.idle(),
  glbLoaded:()=>Object.keys(glbMap).filter(k=>glbMap[k] && !glbMap[k].sample),
  // 隐藏页面里 rAF 停摆（three 的动画循环已被启动占位）时重启主循环；
  // 配合先把 window.requestAnimationFrame 换成 setTimeout 垫片使用
  restartLoop(){ renderer.setAnimationLoop(null); renderer.setAnimationLoop(loop); } });

lateModels.start();
lab?.mountLab({ runtime, quality, tweenCam, home:()=>camPresets()[0] });

/* ---------- 宣传片导演模式：?promo=1 才激活（分镜/逐帧导出，见 promo/promo.js），正常启动零开销 ---------- */
createPromo({ time, renderer, composer, camera, controls, photo, settings, quality });
