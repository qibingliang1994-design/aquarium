// @ts-check
import { U } from './uniforms.js';
import { sstep } from './utils.js';
import { schoolNames, personaTags } from './entities/fish/identity.js';
import { mixNoteFor } from './ui/encyclopedia.js';
import { vatSelfCheck } from './fish/fish-pose.js';
import { causticStats } from './scene/caustics-gen.js';
import { setMossShells } from './scenes/items/moss-shell.js';
import { createRenderAudit, targetSequence } from './scene/render-audit.js';
import { seedRandom, isSeeded } from './systems/random.js';

/* ================================================================
 * window.__aqDebug：自动化验证用的调试钩子
 * 鱼的索引是 (schoolIndex, fishIndex)，schoolIndex 指当前场景里实际存在的鱼群（按 SPECIES 顺序，数量为 0 的物种不占位）
 * ================================================================ */

export function installDebug(/** @type {any} */  d){
  const { schools, feeder, dayNight, input, fishCard, runtime, store, editor, camera, controls, bloom, lens, scene,
    hoodSpot, waterMesh, glassHigh, modelPreviewStats, updateCareHud, switchScene, stopCamTween,
    renderer, loopFrame, restartLoop, quality, glbLoaded, time:clockSrc, drift }=d;
  const care=()=>runtime.care;
  const sleep=()=>sstep(0.55,0.9,dayNight.k)*(1-U.excite.value)*(1-input.fear);
  /** @type {any} */ (window).__aqDebug={
    renderer, loopFrame, restartLoop, composer:d.composer, schools, cameraObj:camera,
    glbLoaded:()=>glbLoaded?.() ?? [],                 // 只算原件，首访小样不算
    mediaIdle:()=>d.mediaIdle?.(),                      // 模型与贴图原件全部下完时兑现（截图前等它，免得拍到小样）
    // 实例化蒙皮自检：位姿贴图重建 vs three 蒙皮的最大相对误差（游动片段，给定相位）
    vatCheck:(/** @type {number} */ si, /** @type {number} */ phase=0.37, /** @type {'swim'|'fast'|'bite'} */ clip='swim')=>{ const s=schools[si]; const c=clip==='fast' ? s?.fastClip : clip==='bite' ? s?.biteClip : s?.swimClip; return s?.vat && c ? vatSelfCheck(s.vat.bake, s.template, c, phase, clip) : null; },
    quality:()=>({ level:quality.level, label:quality.label }),
    qualityForce:(/** @type {number} */ lv)=>quality.force(lv),
    time:()=>U.time.value,
    // 镜头呼吸：传布尔开关（只影响本次运行），返回 { enabled, off }
    drift:(/** @type {boolean|undefined} */ on)=>{ if(on!==undefined) drift.setEnabled(on); return { enabled:drift.enabled, off:{ ...drift.off } }; },
    // 回放：seed(n) 让模拟随机源（鱼群 / 步态 / 习性 / 天气 / 粒子）走固定种子，seed(null) 回到 Math.random；
    // fixedStep(dt) 把帧间隔钉成 dt 秒，fixedStep(null) 回到墙钟。两者合用 + 同样的输入 → 同样的模拟
    seed:(/** @type {number|null} */ n)=>{ seedRandom(n ?? null); return isSeeded(); },
    fixedStep:(/** @type {number|null} */ dt)=>{ if(dt) clockSrc.fix(dt); else clockSrc.release(); return clockSrc.fixed; },
    pellets:()=>feeder.pellets.map((/** @type {any} */ it)=>it.p.toArray().map((/** @type {number} */ v)=>+v.toFixed(2))),
    pelletCount:()=>feeder.items.filter((/** @type {any} */ it)=>it&&!(it.eaten>0)).length,
    excite:()=>U.excite.value,
    night:()=>dayNight.k,
    setNight:(/** @type {number} */ k)=>{ d.setCycle?.(false); dayNight.jump(k); },   // 固定昼夜（截图对比用，关自动循环、不落盘）
    setWeather:(/** @type {string} */ mode, /** @type {number} */ intensity)=>d.setWeather?.(mode, intensity) ?? null,   // 本次运行的天气，不落盘
    sky:(/** @type {boolean|null} */ on)=>d.sky?.setForce(on),
    reflect:(/** @type {boolean|null} */ on)=>d.reflect?.setForce(on),
    shore:(/** @type {boolean} */ on)=>runtime.setShoreVisible(on),
    reflectOn:()=>d.reflect?.on ?? 0,
    skyOn:()=>!!d.sky?.dome?.visible,
    weather:()=>d.weather?.() ?? null,
    modelStatus:()=>modelPreviewStats(),
    pickAt:(/** @type {number} */ x,/** @type {number} */ y)=>{ const h=fishCard.pick(x,y); return h?{ id:h.school.spec.id, n:h.fid, glb:h.school.glbMode }:null; },
    satiety:()=>+care().satiety.toFixed(3),
    setSatiety:(/** @type {number} */ v)=>{ care().satiety=v; updateCareHud(); },
    appetite:()=>+care().appetite().toFixed(3),
    fear:()=>input.fear,
    // 渲染读写审计：跑一帧，返回目标序列（连续写同一目标合并）、自读违规、链接失败的着色器程序
    renderAudit:()=>{
      const audit=createRenderAudit(renderer);
      audit.start();
      let res=null;
      try{ loopFrame(performance.now()); } finally{ res=audit.stop(); }
      const bad=(renderer.info.programs ?? []).filter((/** @type {any} */ p)=>p.diagnostics?.runnable===false).map((/** @type {any} */ p)=>p.name);
      return { targets:targetSequence(res.draws), draws:res.draws.length, hits:res.hits, badPrograms:bad, programs:renderer.info.programs?.length ?? 0 };
    },
    // —— 渲染尺度分离：场景 RT 的实际尺寸/MSAA/尺度（性能验证用）——
    sceneRT:()=>{ const rt=/** @type {any} */ (d.renderPass).target; return { size:[rt.width, rt.height], samples:rt.samples }; },
    // —— 逗鱼光点：play(on) 开关；playAt(x,y,z) 直接摆放；nibbles() 鱼咬光点计数（传 0 归零）——
    play:(/** @type {boolean} */ on)=>{ d.lure.set(on); return d.lure.on; },
    playState:()=>{ const L=/** @type {any} */ (d.lure); return { on:L.on, k:+L.k.toFixed(3), p:L.p.toArray().map((/** @type {any} */ v)=>+v.toFixed(3)) }; },
    playAt:(/** @type {number} */ x,/** @type {number} */ y,/** @type {number} */ z)=>{ d.lure.set(true); d.lure.place(x,y,z); return d.lure.p.toArray(); },
    nibbles:(/** @type {number} */ reset)=>d.lure.nibbleCount(reset),
    sleep:()=>+sleep().toFixed(3),
    tapGlass:(/** @type {number} */ x,/** @type {number} */ y)=>input.tapGlass(x,y),
    growthOf:(/** @type {number} */ si,/** @type {number} */ ii)=>({ target:+schools[si].growthTarget[ii].toFixed(3), now:+schools[si].growth[ii].toFixed(3) }),
    // —— 个体身份 / 亲密度 ——
    nameOf:(/** @type {number} */ si,/** @type {number} */ ii)=>schoolNames(store.activeId, schools[si].spec.id, schools[si].spec.count)[ii],
    personaOf:(/** @type {number} */ si,/** @type {number} */ ii)=>personaTags(schools[si].persona(ii), schools[si].personaAvg()),
    bond:()=>{ const c=care(); return { level:c.bondLevel, due:c.milestoneDue(),
      progress:+c.bondProgress().toFixed(3), gloss:+c.glossK().toFixed(3) }; },
    addFish:(/** @type {string} */ id)=>!!runtime.addFish(id),
    careObj:care,                       // 当前水景的饲养对象（喂到里程碑、验证发鱼落盘）
    feed:()=>input.feedAt(d.randomFeedPoint()),
    tpFish:(/** @type {number} */ si,/** @type {number} */ ii,/** @type {number} */ x,/** @type {number} */ y,/** @type {number} */ z)=>{ const s=schools[si]; s.pos[ii].set(x,y,z); s.vel[ii].set(0.15,0,0);
      if(s.glbMode && s.fishes[ii]){ s.fishes[ii].position.copy(s.pos[ii]); } },
    posOf:(/** @type {number} */ si,/** @type {number} */ ii)=>schools[si].pos[ii].toArray(),
    restState:(/** @type {number} */ si,/** @type {number} */ ii)=>{ const r=schools[si].rest; return r?{on:r[ii].on,t:+r[ii].t.toFixed(1),dur:+r[ii].dur.toFixed(1)}:null; },
    // 照片皮鱼的步态（尾摆/弯曲/各鳍/冲刺-滑行）与习性（吸玻璃 mode 0 游/1 靠近/2 吸住；换气 mode 0/1 上浮/2 吞气）；t 传 0 把计时拨到马上
    gaitOf:(/** @type {number} */ si,/** @type {number} */ ii)=>{ const g=schools[si]?.gait; if(!g) return null;
      return { hz:+g.hzOf(ii).toFixed(2), ...Object.fromEntries(['amp','freq','bend','open','flapAmp','dorsal','pelvic','thrust'].map(k=>[k, +g[k][ii].toFixed(3)])) }; },
    habitOf:(/** @type {number} */ si,/** @type {number} */ ii,/** @type {number} */ t)=>{ const s=schools[si], c=s?.cling?.[ii], b=s?.breath?.[ii];
      if(t!==undefined){ if(c) c.t=t; if(b) b.t=t; }
      return { cling:c ? { mode:c.mode, w:+c.w.toFixed(2), t:+c.t.toFixed(1) } : null, breath:b ? { mode:b.mode, t:+b.t.toFixed(1) } : null }; },
    velOf:(/** @type {number} */ si,/** @type {number} */ ii)=>schools[si].vel[ii].toArray().map((/** @type {any} */ v)=>+v.toFixed(3)),
    bloom:(/** @type {any} */ on)=>{ bloom.enabled=on; },
    ao:(/** @type {number|undefined} */ k, /** @type {Record<string, number>|undefined} */ params)=>{   // 环境光遮蔽：k = 强度（0 关）；params = { uRadius, uPower, uMaxPx, uThin }
      const rp=d.renderPass; if(k!==undefined) rp.setAO(k);
      if(params) for(const [n, v] of Object.entries(params)) if(rp.ao.uniforms[n]) rp.ao.uniforms[n].value=v;
      return { k:rp.aoK, radius:rp.ao.uniforms.uRadius.value, power:rp.ao.uniforms.uPower.value, maxPx:rp.ao.uniforms.uMaxPx.value, thin:rp.ao.uniforms.uThin.value };
    },
    lightAtt:(/** @type {number|undefined} */ k)=>{ if(k!==undefined) d.waterPass.uniforms.uLightAtt.value=k; return d.waterPass.uniforms.uLightAtt.value; },   // 下行光程吸收倍率（0 = 关）
    mossShells:(/** @type {number} */ level)=>setMossShells(level),   // 苔藓绒毛壳层：按画质档的层数表（0 = 满层，6 = 只剩核）
    leafTr:(/** @type {number|undefined} */ k)=>{   // 叶片透光强度（水草 / 海扇 / 海葵触手；按材质首个值返回）
      /** @type {number[]} */ const vals=[]; const seen=new Set();
      scene.traverse((/** @type {any} */ o)=>{ const u=o.material?.userData?.leafTr; if(!u || seen.has(u)) return; seen.add(u); if(k!==undefined) u.value=k; vals.push(u.value); });
      return vals;
    },
    caustics:(/** @type {'fine'|'broad'} */ layer='fine')=>causticStats(renderer, layer),   // 焦散生成图统计：mean ≈ 1、dark = 暗区占比、max = 峰值
    haze:(/** @type {boolean} */ on, /** @type {number} */ k, /** @type {number} */ max)=>{ lens.setHaze(on); if(k!==undefined) lens.uniforms.uDensity.value=k; if(max!==undefined) lens.uniforms.uMaxMix.value=max; },   // 水体纵深（k = 每单位雾化系数）
    dof:(/** @type {boolean} */ on, /** @type {number} */ k)=>{ lens.setDof(on); if(k!==undefined) lens.uniforms.uK.value=k; },   // 景深（k = 弥散圆强度）
    scene:()=>scene,
    hide:(/** @type {string} */ what,/** @type {any} */ on)=>{ if(what==='light') hoodSpot.visible=!on; if(what==='water') waterMesh.visible=!on; if(what==='glass') glassHigh.visible=!on; },
    restP:(/** @type {number} */ si,/** @type {number} */ ii)=>schools[si].rest?schools[si].rest[ii].p.toArray().map((/** @type {any} */ v)=>+v.toFixed(2)):null,
    snapTo:(/** @type {number} */ si,/** @type {number} */ ii)=>{ const p=schools[si].pos[ii];
      camera.position.set(p.x+0.55, p.y+0.14, p.z+0.75);
      controls.target.copy(p); stopCamTween(); },
    projectFish:(/** @type {number} */ si,/** @type {number} */ ii)=>{ const p=schools[si].pos[ii].clone(); p.project(camera);
      return { x:Math.round((p.x+1)/2*innerWidth), y:Math.round((1-p.y)/2*innerHeight) }; },
    look:(/** @type {any} */ pos,/** @type {any} */ tgt)=>{ camera.position.set(...pos); controls.target.set(...tgt); stopCamTween(); },
    stopCamTween,                                      // 停掉开场/机位运镜（宣传片导演模式接管相机用）
    // —— 常识与时间：灯光定时器 / 开缸浊度 / 混养提示 / 在缸时长 ——
    // clockAt('21:50')：本次运行打开"跟随本地时间"并把"现在"钉在该时刻（不落盘）；clockAt(null) 恢复真实时间并关掉
    clockAt:(/** @type {string|null} */ hhmm)=>{
      const m=hhmm ? /^(\d{1,2}):(\d{2})$/.exec(hhmm) : null;
      if(m){ const dt=new Date(); dt.setHours(+m[1], +m[2], 0, 0); d.settings.clock=true; d.settings.cycle=false; d.ambience.setClock(dt); }
      else { d.settings.clock=false; d.ambience.setClock(null); }
      return { clock:d.settings.clock, target:+dayNight.target.toFixed(3) };
    },
    turbidity:()=>+d.ambience.turbidity.toFixed(3),
    kickTurbid:(/** @type {number} */ s=1)=>d.ambience.kick(s),
    mixNote:()=>mixNoteFor(runtime.doc.fish),
    daysOf:(/** @type {number} */ si,/** @type {number} */ ii)=>care().daysOf(schools[si].spec.id, ii),
    // —— 场景系统 ——
    schoolIds:()=>schools.map((/** @type {any} */ s)=>`${s.spec.id}:${s.spec.count}`),
    sceneId:()=>store.activeId,
    scenes:()=>store.list().map((/** @type {any} */ s)=>({ id:s.id, name:s.name, items:s.items.length })),
    switchScene:(/** @type {string} */ id)=>switchScene(id),
    itemCount:()=>runtime.itemsGroup.children.length,
    obstacleCount:()=>d.obstacles.length,
    air:()=>({ ...d.air }),
    editor:()=>editor,
    // 宣传片"造缸"用：直接把文档差量应用到运行时（不落盘）、取当前文档副本、拿物件根节点做落石动画
    applyDoc:(/** @type {any} */ doc)=>runtime.apply(doc),
    docOf:()=>structuredClone(runtime.doc),
    moveItem:(/** @type {any} */ item)=>runtime.moveItem(item),
    itemRoot:(/** @type {string} */ id)=>runtime.rootOf(id),
    projectItem:(/** @type {string} */ id)=>{ const r=runtime.rootOf(id); if(!r) return null; const p=r.position.clone(); p.y+=0.05; p.project(camera);
      return { x:Math.round((p.x+1)/2*innerWidth), y:Math.round((1-p.y)/2*innerHeight) }; },
    // —— 性能与批处理（优化验证用） ——
    // perf() 取上一完整帧的整帧统计（主场景+阴影+后期；main 每帧手动 reset renderer.info）
    perf:()=>{ const i=renderer.info; return { calls:i.render.calls, triangles:i.render.triangles,
      points:i.render.points, lines:i.render.lines, geometries:i.memory.geometries, textures:i.memory.textures,
      programs:i.programs?.length ?? null, pixelRatio:renderer.getPixelRatio(),
      drawSize:[renderer.domElement.width, renderer.domElement.height] }; },
    // 物件绘制批：每桶一次多绘制；sources = 桶内合批的原网格数（对比 setBatching(false) 前后 perf().calls 可量化收益）
    itemBatches:()=>runtime.batchStats(),
    itemPool:()=>runtime.poolStats(),   // 慢件池（item-pool.js）：退场后留在内存里的件数和字节数
    setBatching:(/** @type {boolean} */ on)=>runtime.setBatching(on),
    // —— 水体合成（water-pass.js）：water(false) 回退网格水面做 A/B；absorb(k) 吸收强度；shafts(k) 光柱 ——
    water:(/** @type {boolean} */ on=true)=>{ d.setWaterOn?.(on); return { composite:on }; },
    absorb:(/** @type {number} */ k=0.4)=>{ d.waterPass.uniforms.uSigmaK.value=k; return k; },
    shafts:(/** @type {number} */ k=0.1)=>{ d.waterPass.setShafts(k); return k; },
    // —— 灯光：lamp(k) 临时调缸灯亮度（0~1.5，1=默认；不落盘，截图对比用） ——
    lamp:(/** @type {number} */ k=1)=>{ dayNight.setLamp(k); return k; },
    // —— 逼真部位增强（fish-parts / photo-fish）：fishRealism(0/1) A/B 对比开关 ——
    fishRealism:(/** @type {boolean|number|undefined} */ on)=>{
      const out=[];
      for(const s of schools){
        if(!s.photo) continue;
        if(on!==undefined) s.photo.uniforms.uRealism.value=Number(on);
        out.push({ id:s.spec.id, realism:s.photo.uniforms.uRealism.value });
      }
      return out;
    },
    paused:(/** @type {boolean|undefined} */ on)=>{ if(on!==undefined) d.setPaused?.(on); return d.isPaused?.() ?? false; },
  };
}
