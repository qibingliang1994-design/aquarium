/* ================================================================
 * 帧图（全部显式调度，不用 PassNode）：
 *   灯具阴影 → 波面 / 焦散 → GI 计算 → G-buffer（逐张成像）→ 样板鱼鳍与角膜 → 光照 → SSGI / 体积光（半分辨率）→ 合成 → 界面 → TAA → 景深 → 泛光 → AgX 输出 → 界面玻璃（有界面时才画）
 * ================================================================ */
import { RenderTarget, HalfFloatType, FloatType, UnsignedByteType, RGBAFormat, RGFormat, NearestFilter, LinearFilter, LinearMipmapLinearFilter, DepthTexture,
  NodeMaterial, QuadMesh, NoBlending, RepeatWrapping, Color, Vector2, Vector4 } from 'three/webgpu';
import { uv, screenCoordinate, texture, sampler, mrt, vec2, vec3, vec4, uniform, Fn, If, agxToneMapping, sRGBTransferOETF, mix, smoothstep, dot, exp, float, fract, sin, pow } from 'three/tsl';
import { GLOW } from './dims.js';
import { F, advanceFrame, trackBackground } from './frame.js';
import { gMRT } from './gbuffer.js';
import { createForward } from './fish/forward.js';
import { createDof } from './dof.js';
import { createGlass } from './glass/pass.js';
import { activeImages } from './optics.js';
import { FOAM, lightFn, indFn, ssgiFn, volFn, compFn, faceFn, taaFn, prefilterFn } from './passes.wgsl.js';

export const VIEWS = { final:0, albedo:1, normal:2, roughness:3, indirect:4, transmission:5, ao:6, direct:7, specular:8, scatter:9 };

const post = node => { const m = new NodeMaterial(); m.fragmentNode = node; m.blending = NoBlending; m.depthTest = m.depthWrite = false; return new QuadMesh(m); };
const rtOpt = { type:HalfFloatType, format:RGBAFormat, depthBuffer:false, minFilter:LinearFilter, magFilter:LinearFilter, generateMipmaps:false };

/** HDRI → 6 档粗糙度图集 */
export function buildEnv(renderer, hdr){
  hdr.wrapS = RepeatWrapping; hdr.generateMipmaps = true; hdr.minFilter = LinearMipmapLinearFilter; hdr.magFilter = LinearFilter; hdr.needsUpdate = true;
  const rt = new RenderTarget(2048, 6144, rtOpt); rt.texture.wrapS = RepeatWrapping; rt.texture.name = 'envAtlas';
  const t = texture(hdr), quad = post(prefilterFn(vec2(uv().x, uv().y), t, sampler(t)));
  renderer.setMRT(null); renderer.setRenderTarget(rt);
  try{ quad.render(renderer); }
  finally{ renderer.setRenderTarget(null); quad.material.dispose(); hdr.dispose(); }
  return rt.texture;
}

export function createPipeline(renderer, { scene, interior, images, exterior, camera, lamps, gi, water, env, yaw, floor }){
  const g = new RenderTarget(1, 1, { count:4, minFilter:NearestFilter, magFilter:NearestFilter, generateMipmaps:false, type:UnsignedByteType, format:RGBAFormat });
  ['gAlb','gNor','gMat','gVel'].forEach((n,i)=>{ g.textures[i].name = n; });
  g.textures[1].type = HalfFloatType; g.textures[3].type = HalfFloatType; g.textures[3].format = RGFormat;
  g.depthTexture = new DepthTexture(1, 1, FloatType);
  const lit = new RenderTarget(1, 1, { ...rtOpt, count:2 }); lit.textures[0].name = 'direct'; lit.textures[1].name = 'ind';
  const ss = new RenderTarget(1, 1, rtOpt), vol = new RenderTarget(1, 1, rtOpt), comp = new RenderTarget(1, 1, rtOpt), face = new RenderTarget(1, 1, rtOpt);
  const hist = [new RenderTarget(1, 1, rtOpt), new RenderTarget(1, 1, rtOpt)];
  const bloomRT = new RenderTarget(1, 1, { ...rtOpt, generateMipmaps:true, minFilter:LinearMipmapLinearFilter });

  const tA = texture(g.textures[0]), tN = texture(g.textures[1]), tM = texture(g.textures[2]), tVel = texture(g.textures[3]), tD = texture(g.depthTexture);
  const fT = texture(floor), eT = texture(env), eS = sampler(eT), cT = texture(water.caustic), cS = sampler(cT), tW = texture(water.wave), wS = sampler(tW);
  const [l0,l1,l2] = lamps.lamps, T = lamps.lamps.map(l=>texture(l.rt.depthTexture)), lamp = { K:lamps.K, lampCol:lamps.light, face:lamps.face, screen:lamps.screen };
  const view = uniform(0), px = screenCoordinate.xy, suv = px.div(F.res);

  const reset = uniform(1), pxPerUnit = uniform(1), fishSSS = uniform(1), vivid = uniform(0.26), hasFilm = uniform(0), dof = createDof({ hist, tF:texture(face.texture), tD, reset, post, pxPerUnit, hasFilm }), tS = texture(dof.rt.texture), baseExposure = uniform(1), toneOn = uniform(1);
  // 日光给白砂、草冠留高光余量。诊断原图不参与，亮度金字塔和玻璃共用同一曝光。
  const exposure = baseExposure.mul(mix(1, 0.8, F.day.mul(toneOn)));
  // ---- 光照 ----
  const light = new NodeMaterial(); light.blending = NoBlending; light.depthTest = light.depthWrite = false;
  const d0 = lightFn({ view, fishSSS, vivid, hasFilm, tFilm:tS, uv:suv, px, tA, tN, tM, tD, ivp:F.ivpj, cam:F.cam, frame:F.frame, P0:l0.pos, P1:l1.pos, P2:l2.pos, M0:l0.mat, M1:l1.mat, M2:l2.mat, T0:T[0], T1:T[1], T2:T[2],
    ...lamp, LS:lamps.emitter, cT, cS, eT, eS, fT, sh:gi.sh, room:F.room, yaw, kDirect:F.direct, kGI:F.gi, kCau:F.caustic, blue:F.blue, tW, wS, tP:texture(bloomRT.texture), pvp:F.pvp, res:F.res, seen:reset.oneMinus(), kP:exposure.reciprocal(), ...(GLOW && { orb:F.glow, orbAt:F.glowAt, vpj:F.vpj }) }).toVar();
  const liveWater = uniform(1);
  light.fragmentNode = mrt({ direct:d0, ind:indFn(d0.w, liveWater) });
  const forward = createForward(images,{ vivid, tD, K:lamps.K, lampCol:lamps.light, P0:l0.pos, P1:l1.pos, P2:l2.pos,
    M0:l0.mat, T0:T[0], LS:lamps.emitter, sh:gi.sh, cT, cS, kCau:F.caustic, kDirect:F.direct, kGI:F.gi, ...(GLOW && { glow:F.glow }) });
  const qLight = new QuadMesh(light);

  // ---- 半分辨率 ----
  const hres = F.res.mul(0.5).floor(), huv = px.div(hres), dens = uniform(0.020);
  const qSS = post(ssgiFn({ uvh:huv, px, tD, tN, tL:texture(lit.textures[0]), tI:texture(lit.textures[1]), tM, ivp:F.ivpj, cam:F.cam, fwd:F.fwd, res:F.res, frame:F.frame, pxPerUnit }));
  const qVol = post(volFn({ uvh:huv, px, tD, tM, ivp:F.ivpj, cam:F.cam, res:F.res, frame:F.frame, P0:l0.pos, P1:l1.pos, M0:l0.mat, M1:l1.mat, T0:T[0], T1:T[1], K:lamps.K, lampCol:lamps.light, cT, cS, sh:gi.sh, dens, kDirect:F.direct, kCau:F.caustic, ...(GLOW && { glow:F.glow }) }));

  // ---- 合成 / 界面 / TAA ----
  const odd = uniform(0), tL = texture(lit.textures[0]);
  // 合成读取上一帧 face.a，之后界面通道才写入本帧。移动机位、切镜和调试视图均从头采样。
  const stable = trackBackground(), retain = uniform(0), tF = texture(face.texture), tI = texture(lit.textures[1]);
  const qComp = post(compFn({ hasFilm, tFilm:tS, tMoment:texture(dof.map.texture), tLast:tF, retain, frame:F.frame, uv:suv, px, tA, tN, tM, tD, tL, tI, tG:texture(ss.texture), tV:texture(vol.texture), lS:sampler(tL), ivp:F.ivpj, cam:F.cam, res:F.res, kSS:F.ssgi, sh:gi.sh, eT, eS, fT, room:F.room, yaw, view, ...lamp, tW, wS }));
  const tC = texture(comp.texture);
  const glassReflection = uniform(1);
  const qFace = post(faceFn({ glassReflection, uv:suv, px, tC, cS:sampler(tC), tM, tD, tW, tN, ivp:F.ivpj, cam:F.cam, res:F.res, sh:gi.sh, eT, eS, fT, room:F.room, yaw, ...lamp, view, vpj:F.vpj, frame:F.frame, tO0:texture(dof.focus[0].texture), tO1:texture(dof.focus[1].texture), odd, nf:dof.nf, coc:vec2(dof.k, dof.scale), ...(FOAM && { M0:l0.mat, T0:T[0] }) }));
  void wS;
  const tH = hist.map(h=>texture(h.texture));
  const raw = post(tF.sample(uv()));
  const qTAA = [0,1].map(i=>post(taaFn({ tFilm:tS, tMoment:texture(dof.map.texture), tI, tL, uv:suv, px, tC:tF, tH:tH[1-i], hS:sampler(tH[1-i]), tVel, tM, tD, res:F.res, reset, par:F.par, jitter:F.jitter })));

  // ---- 输出：曝光 → 泛光 → AgX → sRGB ----
  const bloomK = uniform(0.04), sat = uniform(1.14), con = uniform(1.14);
  // 半分辨率取样点正落在 2×2 像素中心，双线性一次就是精确平均
  const bright = post(Fn(()=>{ const c = tS.sample(uv()).rgb.mul(exposure).toVar(); return vec4(c.clamp(0,24),1); })());
  const tB = texture(bloomRT.texture);
  /** 逗鱼光点的光晕：画面位置 xy（0–1）、半径（占画面高的比例）、强度。强度 0 时不算 */
  const spark = uniform(new Vector4());
  /** 调色：反差、饱和、AgX、sRGB。成片和界面的玻璃共用，玻璃里外颜色才接得上 */
  const grade = c => {
    // 高饱和鱼皮近灯时先按同一比例压缩三个通道，保留色相。白色反射不参与。
    if(forward){
      // 未到压缩起点时乘数恒为 1，跳过材质读取。
      const peak = c.r.max(c.g).max(c.b), graded = c.toVar();
      If(peak.greaterThan(1.2),()=>{
        const material = tM.load(px).toVar(), id = material.w.mul(255);
        const skin = id.sub(id.mul(64/255).round().mul(255/64)).lessThan(-0.507).and(material.x.greaterThan(0));
        const pigment = smoothstep(0.45,0.85,peak.sub(c.r.min(c.g).min(c.b)).div(peak));
        const over = peak.sub(1.2);
        graded.mulAssign(mix(float(1),over.div(over.mul(0.52).add(1)).add(1.2).div(peak),pigment.mul(float(skin))));
      });
      c = graded;
    }
    // under：鱼皮和鳍膜提纯后的负分量，其余像素恒为 0。单独带过饱和一步，直接交给 AgX
    const under = c.min(0).toVar(), mixd = c.max(1e-5).toVar(), l = dot(mixd, vec3(0.2126,0.7152,0.0722)).toVar();
    // 室内光降低后，日光在中灰以下逐渐收缓反差，保住底泥和木柜的纹理。
    const contrast = con.sub(1).sub(F.day.mul(0.44).mul(float(0.035).div(l.add(0.035))));
    return sRGBTransferOETF(agxToneMapping(mix(vec3(l), mixd, sat).max(0).add(under).mul(pow(l.div(0.18), contrast)), float(1)).clamp(0,1));
  };
  const glass = createGlass({ tC:tS, tB, res:F.res, exposure, grade, bloomK });
  const out = post(Fn(()=>{
    const c = tS.load(px).rgb.mul(exposure).toVar(), b = vec3(0).toVar(), p = px.div(F.res);
    [[1,0.34],[2,0.27],[3,0.2],[4,0.12],[5,0.07]].forEach(([l,w])=>{                 // 亮度图从半分辨率起步
      const o = vec2(2**(l+1)).div(F.res).mul(0.75);
      const taps = l<3 ? [[0,0]] : [[-1,-1],[1,-1],[-1,1],[1,1]];                  // 细的两层双线性已经够平滑，粗层才需要多抽几次去方块
      for(const [x,y] of taps) b.addAssign(tB.sample(p.add(o.mul(vec2(x,y)))).level(l).rgb.mul(w/taps.length));
    });
    // 场景线性空间里的轻微胶片响应：以 18% 灰为支点的反差与饱和，之后只剩 AgX，显示空间不再二次调色
    const veil = tB.sample(vec2(0.5)).level(12).rgb.mul(mix(0.010, 0.005, F.day));   // 日光下减少亮背景给暗部铺的底灰
    const halo = vec3(0).toVar();
    If(spark.w.greaterThan(0), ()=>{ const d = p.sub(spark.xy).mul(vec2(F.res.x.div(F.res.y),1)).length().div(spark.z); halo.assign(vec3(1,0.72,0.34).mul(spark.w).mul(mix(0.5, 1, F.day)).mul(exp(d.mul(-1.6)).mul(0.35).add(exp(d.mul(d).mul(-9))))); });
    const ldr = grade(mix(c, b, bloomK).add(veil).add(halo));
    const raw = mix(sRGBTransferOETF(c.clamp(0,1)), ldr, toneOn);
    const dith = fract(sin(dot(px, vec2(12.9898,78.233))).mul(43758.5453)).sub(0.5).div(255);
    return vec4(raw.add(dith), 1);
  })());

  let w = 0, h = 0, flip = 0; const _c = new Color(), size = new Vector2();
  const stats = { images:0 };
  function resize(nw, nh){
    w = nw; h = nh; const a = Math.floor(w/2), b = Math.floor(h/2);
    for(const t of [g,lit,comp,face,...hist]) t.setSize(w,h);
    ss.setSize(a,b); vol.setSize(a,b); bloomRT.setSize(a,b); reset.value = 1;
    // setSize 当场销毁旧显存，新纹理要等第一次写入才分配；而本帧有的图在写之前就被读（bloomRT 给光照当上一帧、hist 给 TAA 当历史），
    // 读到的是“已销毁 / 尚未分配”的纹理 → 绑定组抛 mipLevelCount、提交报 Destroyed texture，F11 全屏时显卡驱动可能直接设备丢失。这里逐张清一次，让新纹理当场建好
    const prev = renderer.getRenderTarget();
    const focus = dof.resize(w,h);
    // 先登记前向 MRT 再清景深纹理，避免首次绑定共享附件时重新分配已写过的纹理。
    forward?.resize(renderer,dof.rt,dof.map);
    for(const t of [g,lit,ss,vol,comp,face,...hist,bloomRT,...focus]){ renderer.setRenderTarget(t); renderer.clear(); }
    renderer.setRenderTarget(prev);
  }
  /** 分项计时用：置入 pass 名即跳过那个 pass（只在测量脚本里用） */
  const skip = new Set();
  // 全屏通道每个像素都会写到，一律不清屏。先清再画时，部分显卡在某些窗口尺寸下会把最后一个 1024 块里的零星 8×4 小块仍当成清屏色，画面上就是逐帧闪的黑斑
  const full = (rt, q, name)=>{ if(skip.has(name)) return; renderer.autoClear = false; try { renderer.setRenderTarget(rt); q.render(renderer); } finally { renderer.autoClear = true; } };
  return {
    skip, fishSSS, vivid, glassReflection, glass, dof:dof.amount, aim:dof.aim, view, exposure:baseExposure, bloomK, spark, toneOn, sat, con, dens, reset, stats, targets:{ g, lit, ss, vol, comp, face, hist, dof:dof.rt, film:dof.map,
      get resolved(){ return hist[1-flip]; }, get previous(){ return hist[flip]; } },
    cut(){ reset.value = 1; },
    /** 把最近一帧的成片再输出一次到指定目标（验收回读用，与画布逐像素相同） */
    present(rt){ full(rt, out, 'output'); renderer.setRenderTarget(null); },
    /** 拍片用：景深那张图被换成多次曝光的平均以后，重做泛光与调色 */
    develop(rt){ full(bloomRT, bright, 'bloom'); full(rt, out, 'output'); renderer.setRenderTarget(null); },
    render(time, { target=null, jitter=true }={}){
      const bg = scene.background, override = scene.overrideMaterial, alpha = renderer.getClearAlpha();
      renderer.getClearColor(_c);
      try{
        renderer.getDrawingBufferSize(size); if(size.x!==w || size.y!==h) resize(size.x, size.y);
        advanceFrame(camera, w, h, time, { jitter });
        retain.value = stable(lamps.color.value, reset.value || !jitter || view.value, lamps.K.value) ? 1 : 0;
        pxPerUnit.value = h/(2*Math.tan(camera.fov*Math.PI/360));
        renderer.autoClear = true;
        interior.visible = exterior.visible = true;
        if(!skip.has('shadow')) lamps.render(scene);
        liveWater.value = skip.has('water') ? 0 : 1;
        if(liveWater.value) water.update(time);
        if(!skip.has('gi')) gi.update();
        // G-buffer：缸外物件与全部折射像在同一个 pass 里画完
        const cam = F.cam.value.toArray(), imgs = activeImages(cam); stats.images = imgs.length;
        F.multi.value = new Set(imgs.map(v=>v[0]).filter(Boolean)).size>1 || Math.abs(cam[0])>1.8 || cam[1]>1.6 ? 1 : 0;
        stats.draws = images.update(skip.has('gbuffer') ? [] : imgs, cam, F.vp.value, pxPerUnit.value);
        renderer.setRenderTarget(g); renderer.setMRT(gMRT); renderer.setClearColor(0x000000,0);
        interior.visible = false; renderer.render(scene, camera); interior.visible = true;
        renderer.setMRT(null);
        hasFilm.value = forward && !view.value && !skip.has('forward') && forward.render(renderer,camera) ? 1 : 0;
        full(lit, qLight, 'light'); full(ss, qSS, 'ssgi'); full(vol, qVol, 'volume');
        full(comp, qComp, 'composite'); odd.value = 1-flip; full(face, qFace, 'interface');
        if(skip.has('taa')) full(hist[flip], raw, 'raw'); else full(hist[flip], qTAA[flip], 'taa');
        dof.render(full, flip, camera, view.value===0);
        full(bloomRT, bright, 'bloom'); full(target, out, 'output');
        if(!target) full(null, glass, 'glass');                                       // 界面的玻璃只画到画布上，验收回读的成片里没有
        flip = 1-flip; reset.value = view.value>0 ? 1 : 0;
      }catch(err){
        // 阴影、几何和全屏通道都可能中断。下一帧重建历史，不能沿用半张图或阴影材质。
        scene.background = bg; scene.overrideMaterial = override; interior.visible = true;
        renderer.autoClear = true; renderer.setMRT(null); renderer.setClearColor(_c,alpha);
        lamps.reset(); reset.value = 1;
        throw err;
      }finally{ renderer.setRenderTarget(null); }
    },
  };
}
