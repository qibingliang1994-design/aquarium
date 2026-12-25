/* window.__dt：验收协议的驱动接口（定格、机位、通道剥离、像素回读、GPU 计时） */
import { Vector2, Vector3, Box3, Raycaster, RenderTarget, RGBAFormat, UnsignedByteType, NearestFilter } from 'three/webgpu';
import { giCodeRead } from './gi.js';
import { createMeter } from './light/meter.js';
import { attribute, float, mrt, select, uv, vec3, vec4, positionWorld, sqrt, uniform, wgslFn } from 'three/tsl';
import { gMRT } from './gbuffer.js';
import { HX, HZ, HD, IOR, TH, WY, FLOOR_Y, WALL_Z } from './dims.js';
import { LAMP_Y } from './lamps.js';
import { warpPoint } from './optics.js';
import { F } from './frame.js';
import { VIEWS } from './pipeline.js';
import { createPin } from './fish/pin.js';
import { createSwap } from './fish/swap.js';
import { keepState, tapeRandom } from './fish/rewind.js';
import { posed, pattern } from './fish/posed.js';

/** G-buffer 非灯具必须走粗糙度分支。即使实体全被遮挡，也要查到材质的发光分支。 */
export function hasEmission(m){
  const w = m.mrtNode?.outputNodes.gNor?.nodes?.at(-1);
  return !!(m.emissive?.getHex() || m.emissiveNode || (w?.op==='+' && w.bNode?.value===2));
}

/** 有没有化妆砂：看砂路权重，不看材质名（悠然的 sand 填的也是水草泥） */
export function hasSand(def, n=64){
  for(let j=0;j<=n;j++) for(let i=0;i<=n;i++) if(def.bed.path((i/n*2-1)*HX,(j/n*2-1)*HZ)>0.5) return true;
  return false;
}
const isPlane = (o,w,h)=>o.geometry?.type==='PlaneGeometry' && Math.abs(o.geometry.parameters.width-w)<1e-6 && Math.abs(o.geometry.parameters.height-h)<1e-6;
/** 灯面：灯高处朝下的平板 */
export const isLampPlane = o=>o.geometry?.type==='PlaneGeometry' && Math.abs(o.position.y-LAMP_Y)<0.05 && Math.abs(o.rotation.x-Math.PI/2)<1e-3;
/** 背光屏水线以上那段：缸型件库 backStrip 画的板，按它的尺寸与贴在后玻璃上这两点认 */
export const isBackStrip = o=>isPlane(o,HX*2,TH-WY) && Math.abs(o.position.z+HZ)<0.002;

/** 鱼群对象里各种鱼共用、模拟不改的部分：不存不退 */
const SHARED = new Set(['spec','shape','space','obstacles','spawnObstacles','hosts']);
export function installDebug(ctx){
  let meter = /** @type {ReturnType<typeof createMeter>|null} */ (null);
  const { renderer, camera, controls, pipe, clock, gi } = ctx;
  const { scene, tank, exterior, rig } = ctx;
  const isLamp = o=>o.parent===exterior && isLampPlane(o), cosmetic = hasSand(ctx.def), bedTint = uniform(1); let dimmable = false;
  /** 背光屏（缸内段 film 与水线以上那段）是真实灯板，算光源；背膜、水墨不算 */
  const isScreen = o=>ctx.def.backdrop.kind==='screen' && (o.name==='film' || o.parent===exterior && isBackStrip(o));
  /** 没有化妆砂的缸：把整个底床（泥面、剖面、颗粒、体素）接到同一个倍率上。只在验收时改材质 */
  const dimBed = ()=>{
    if(dimmable) return; dimmable = true;
    for(const m of new Set(tank.group.children.filter(o=>o.name==='bed' || o.name==='grain').map(o=>o.material))){
      const out = m.mrtNode.outputNodes;                                        // gAlb 存的是反照率的平方根
      m.mrtNode = mrt({ ...out, gAlb:vec4(out.gAlb.xyz.mul(sqrt(bedTint)),out.gAlb.w) }); m.needsUpdate = true;
    }
    const raw = tank.bedAlbedo; tank.bedAlbedo = (x,z)=>raw(x,z).map(v=>v*bedTint.value);
  };
  let priorLight = /** @type {any} */ (null), shotRT = /** @type {any} */ (null), start = /** @type {any} */ (null);
  const pin = createPin(ctx), copySets = new Map(), ids = new Map();                                  // 标注用的材质副本跨次复用，不用每次重新编译
  const snap = u => Array.isArray(u) ? u.map(snap) : u.value?.clone ? u.value.clone() : u.value, put = (u,v)=>{ if(Array.isArray(u)) u.forEach((x,i)=>put(x,v[i])); else if(u.value?.copy) u.value.copy(v); else u.value = v; };
  const api = {
    ...ctx, F, VIEWS, warpPoint, swapFish:createSwap(ctx), hasSand:cosmetic, dims:{ HX, HZ, HD, IOR, WY },
    /** 记下开场状态，供 reset() 退回；页面一就绪就调。记完自己先退一次：新开的页与退回的页从同一个起点出发 */
    mark(){
      start = { F:Object.entries(F).filter(([k])=>!['pane','mirror'].includes(k)).map(([k,u])=>[k,snap(u)]), t:clock.t, light:ctx.light.state(), lamp:ctx.lampCol.value.clone(), K:gi.K.value.clone(), dens:pipe.dens.value, dof:pipe.dof.value,
        cam:[camera.position.toArray(), controls.target.toArray(), camera.fov], fish:keepState(ctx.fish.schools.flatMap(s=>[s.sim, s.view]), SHARED), random:tapeRandom() };
      api.reset();
    },
    /** 退回 mark() 时的状态：同一页接着跑下一条验收，与新开一页结果相同，省掉重新加载 */
    reset(){
      pipe.skip.clear(); ctx.light.set(start.light); for(const [k,v] of start.F) put(F[k],v);       // 先退灯的状态，再退 uniform：工具直接改过的也一并还原
      clock.t = start.t; ctx.lampCol.value.copy(start.lamp); gi.K.value.copy(start.K); pipe.dens.value = start.dens; pipe.dof.value = start.dof; priorLight = null;
      if(bedTint.value!==1 || api.relit){ bedTint.value = 1; api.relit = false; ctx.world.relight(); }
      pin.pin(null); start.fish(); start.random(); ctx.fish.touch(); api.look(...start.cam);
      ctx.water.reset(); api.calib(false); api.gauge(null); api.only(null); api.view('final'); ctx.lamps.reset(); api.clearGI();
    },
    /** 画布上这一帧的 8 位成片，直接从显存读 */
    async shot(){
      const { x:w, y:h } = F.res.value; api.target(w,h); pipe.present(shotRT); return pack(await renderer.readRenderTargetPixelsAsync(shotRT,0,0,w,h),w,h);
    },
    /** 这一帧成片的灰度图，直接交给收件口。换算与 PIL 的 convert('L') 逐位相同。回读在调用当下就排进队列，不等它完成也能接着画下一帧 */
    async luma(name){
      const { x:w, y:h } = F.res.value; api.target(w,h); pipe.present(shotRT);
      const a = await renderer.readRenderTargetPixelsAsync(shotRT,0,0,w,h), u = new Uint32Array(a.buffer,a.byteOffset,a.byteLength/4), row = u.length===w*h ? w : Math.ceil(w/64)*64, L = new Uint8Array(w*h);
      for(let y=0,k=0;y<h;y++) for(let x=0,s=y*row;x<w;x++,k++,s++){ const v = u[s]; L[k] = ((v&255)*19595+(v>>>8&255)*38470+(v>>>16&255)*7471+32768)>>>16; }
      sent++; await post(`${/** @type {any} */ (window).__sink}/${name}`,L,40);
    },
    /** 这一帧成片的 RGBA 原始数据，录视频用 */
    async frameTo(name){
      const { x:w, y:h } = F.res.value; api.target(w,h); pipe.present(shotRT); const a = await renderer.readRenderTargetPixelsAsync(shotRT,0,0,w,h);
      sent++; await post(`${/** @type {any} */ (window).__sink}/${name}`,new Uint8Array(a.buffer,a.byteOffset,w*h*4),16);
    },
    target(w,h){
      shotRT ??= new RenderTarget(w,h,{ depthBuffer:false, type:UnsignedByteType, format:RGBAFormat, minFilter:NearestFilter, magFilter:NearestFilter, generateMipmaps:false });
      if(shotRT.width!==w || shotRT.height!==h) shotRT.setSize(w,h);
    },
    look(pos, tgt, fov){ camera.position.set(...pos); controls.target.set(...tgt); camera.lookAt(...tgt); if(fov){ camera.fov = fov; camera.updateProjectionMatrix(); } pipe.cut(); },
    /** 推进 n 帧（固定步长）并等 GPU 完成 */
    async step(n=1, dt=1/60){ for(let i=0;i<n;i++){ ctx.frame(dt); if(i%8===7) await renderer.backend.device.queue.onSubmittedWorkDone(); } await renderer.backend.device.queue.onSubmittedWorkDone(); return clock.t; },
    set(o){ for(const [k,v] of Object.entries(o)) F[k].value = v; pipe.cut(); },
    calib(on){ ctx.calibGroup.visible = on; ctx.lamps.invalidate(); pipe.cut(); },
    /** 只保留指定名字的缸内物件可见（null = 全部恢复），并重画静物阴影 */
    only(names){ for(const o of ctx.tank.group.children) o.visible = names ? names.includes(o.name) : !['rig','gauge'].includes(o.name); ctx.lamps.invalidate(); pipe.cut(); },
    /** 鱼的量具：k = 'ball' 灰球 { p, r }；'card' 鱼身后的底板 { p, w, h, glow }；null 全部收起。只在验收页（bare）有：缸内物件的折射像开场就建好，不能中途再往缸里加 */
    gauge(k, o){
      if(!ctx.gauge.length){ if(k) throw new Error('量具只在验收页（bare）有'); return; }
      const [ball,card] = ctx.gauge; ball.visible = k==='ball'; card.visible = k==='card'; const m = k==='ball' ? ball : card;
      if(k){ m.position.set(...o.p); if(k==='ball') m.scale.setScalar(o.r); else { m.scale.set(o.w,o.h,1); m.userData.glow.value = o.glow; m.userData.stripes.value = o.stripes ? 1 : 0; } m.updateMatrix(); ctx.images.refresh(v=>v===m); }
      ctx.lamps.invalidate(); pipe.cut();
    },
    /** 一种鱼摆成指定姿态后的顶点（模型坐标），由显卡上的同一段步态代码算 */
    posed:(id, pose)=>posed(ctx, id, pose),
    pattern:async (id,i)=>{ const [data,w,h] = await pattern(ctx,id,i); return pack(data,w,h); },
    /** 通道剥离：诊断图按线性值直接转 sRGB，不经曝光、泛光和 AgX（direct 除外，它是光照量） */
    view(name){ const v = VIEWS[name] ?? 0, raw = v>0 && v!==VIEWS.direct && v!==VIEWS.indirect; pipe.view.value = v; pipe.toneOn.value = raw ? 0 : 1; pipe.exposure.value = raw ? 1 : ctx.exposure; pipe.cut(); },
    /** 回读某张渲染目标（Float16 → 普通数组可 JSON 化时请裁小区域） */
    async read(name, x, y, w, h, idx=0){ const t = name.split('.').reduce((o,k)=>o[k], pipe.targets); return Array.from(await renderer.readRenderTargetPixelsAsync(t, x, y, w, h, idx)); },
    /** 摆拍：定住一条鱼，或按鱼机位摆好鱼与相机（规格 4.1），返回机位 */
    pin(o){ if(!o) pipe.aim.value = 0; return pin.pin(o); }, fishIds:()=>pin.ids(),
    fishShot(kind,id,o={}){ const r = pin.shot(kind,id,{ w:F.res.value.x, project:api.project, look:api.look, ...o }), d = camera.getWorldDirection(new Vector3()); pipe.aim.value = new Vector3(...r.tgt).sub(camera.position).dot(d); pipe.cut(); return r; },
    /** 不推进模拟，不抖动。固定帧号便于在相同 PCSS 样本上做开关对照。 */
    still(frame){ if(frame!==undefined) F.frame.value = frame; pipe.render(clock.t, { jitter:false }); },
    project(p, pane=0){
      const v = new Vector3(...warpPoint(p,camera.position.toArray(),pane)).project(camera);
      return [(1+v.x)*F.res.value.x/2,(1-v.y)*F.res.value.y/2];
    },
    pose(c){
      if(c.light || priorLight){                         // 蓝光、白光量测机位离开后，恢复开场的日光预设
        if(c.light){
          priorLight ??= ctx.light.state();
          ctx.light.reset();
          ctx.lampCol.value.setRGB(...(c.light==='blue' ? [0.025,0.12,1] : [1,1,1]));
          api.set({ room:ctx.def.room.k*(c.light==='blue' ? 0.06 : 1), blue:c.light==='blue' ? 1 : 0 });
        } else { ctx.light.set(priorLight); priorLight = null; }
        gi.restart();
      }
      if(c.set) api.set(c.set);
      api.look(c.pos,c.tgt,c.fov);
    },
    /** 测光探头在 p 处的读数：直射、间接照度与 PPFD。与界面上的探头同一套代码 */
    meter(p){ meter ??= createMeter({ ...ctx, dom:renderer.domElement, onReading(){} }); return meter.read(p); },
    async wave(){
      const t = ctx.water.wave, { width:w, height:h } = t.image;
      const a = await renderer.backend.copyTextureToBuffer(t,0,0,w,h,0);
      // 1024 宽，整行对齐。隔四点取 GPU 实际斜率，仍远高于波谱最高频率。
      const u = new Uint16Array(a.buffer,a.byteOffset,a.byteLength/2), out = new Uint16Array(w/4*Math.ceil(h/4)*2);
      let j = 0;
      for(let y=0;y<h;y+=4) for(let x=0;x<w;x+=4){
        const i = (y*w+x)*4; out[j++] = u[i+1]; out[j++] = u[i+2];
      }
      return pack(out,w/4,Math.ceil(h/4));
    },
    async pixels(name, idx=0, rect){
      const t = pipe.targets[name], [x,y,w,h] = rect ?? [0,0,t.width,t.height];
      return pack(await renderer.readRenderTargetPixelsAsync(t,x,y,w,h,idx),w,h);
    },
    /** 在完全相同的代理、裁切、轮廓和深度测试下重画 G-buffer，只改 gNor 为世界位置和物件号。 */
    async labels(ortho=false, irradiance=false, fishUV=false){
      // 复用正式着色器的球谐插值，直接量入射辐照度，不含材质反照率、AO 与高光。
      const probe = wgslFn('fn probe( p: vec3f, n: vec3f, sh: ptr<storage, array<vec4<f32>>, read> ) -> vec3f { return giE(p,normalize(n),sh); }',[giCodeRead]);
      const objects = [...tank.group.children,...exterior.children], same = `${ortho}|${irradiance}|${fishUV}`;
      ids.clear(); objects.forEach((o,i)=>ids.set(o,i+1));
      const labels = ['空',...objects.map(o=>{
        if(rig.includes(o)) return rig.indexOf(o)===0 ? 'board' : 'rod';
        if(o.parent===tank.group){
          const item = tank.hard.list.find(e=>e.hi===o || e.lo===o);
          return item?.kind==='wood' ? 'wood' : item?.kind==='rock' ? 'rockHi' : item?.kind ?? o.name;
        }
        const b = new Box3().setFromObject(o), size = b.getSize(new Vector3());
        if(Math.abs(o.position.z-WALL_Z)<0.001 && size.x>10) return 'wall';
        if(size.x>4 && size.x<5 && size.y<0.12 && size.z>1.8 && o.position.y<0) return 'table';
        if(isLamp(o)) return 'led'; if(isScreen(o)) return 'film';
        return o.userData.shell && !o.material.userData.cavity && b.max.y<0.12 ? 'cabinet' : '室内';
      })];
      const id = uniform(0).onObjectUpdate(({ object })=>ids.get(object.userData.src ?? object) ?? 0);
      if(!copySets.has(same)) copySets.set(same,new Map());
      const counts = new Map(), orig = new Map(), copies = copySets.get(same), g = pipe.targets.g;
      const change = o=>{
        if(!o.isMesh) return;
        const m = o.material;
        // 贴玻璃量轮廓时按原几何覆盖重画鳍与角膜，不依赖被测成片的颜色差。
        const silhouette = (fishUV==='silhouette' || fishUV==='parts') && o.userData.src?.forward;
        if(silhouette) for(const run of o.drawn){
          counts.set(run,run.count); run.count = o.geometry.index.count;
        }
        if(copies.get(m)?.from!==m.mrtNode){ copies.get(m)?.c.dispose();
          const c = m.clone();
          if(silhouette) c.alphaTestNode = float(1/255);
          if(ortho){
            // 正俯视整个底床，跳过透视与折射，深度仍按世界高度。
            c.vertexNode = vec4(positionWorld.x.div(HX),positionWorld.z.div(-HZ),positionWorld.y.mul(-0.5).add(1),1);
            c.maskNode = null;
          }
          const out = m.mrtNode.outputNodes;
          // 转身测色时按躯干 UV 对准同一片皮肤。鳍、眼用部位号剔除，其他标签仍用世界坐标。
          let xyz = irradiance ? probe(positionWorld,out.gNor.xyz,gi.sh) : positionWorld;
          if(fishUV && fishUV!=='silhouette' && o.geometry.hasAttribute('_fin')){
            const fish = o.userData.src ?? o, part = fish.fishPart ?? attribute('_fin','vec3').x, silver = fish.fishSilver;
            // 正数是鳍和眼的部位号，躯干用非正数带回银层强度。
            xyz = vec3(uv(), fishUV==='silver' && silver ? select(part.equal(0),silver.negate(),part) : part);
          }
          c.mrtNode = mrt({ ...out, gNor:vec4(xyz,id) });
          copies.set(m,{ c, from:m.mrtNode });
        }
        orig.set(o,m); o.material = copies.get(m).c;
      };
      try {
        tank.group.visible = ortho; exterior.visible = ctx.images.root.visible = !ortho;
        scene.traverseVisible(change);
        renderer.setRenderTarget(g); renderer.setMRT(gMRT); renderer.setClearColor(0,0);
        renderer.render(scene,camera);
        const entities = ['空',...objects.map(o=>tank.hard.list.find(e=>e.hi===o || e.lo===o)?.id ?? '')];
        return { labels, entities, ...await api.pixels('g',ortho ? 0 : 1) };
      } finally {
        renderer.setMRT(null); renderer.setRenderTarget(null);
        for(const [o,m] of orig) o.material = m;
        for(const [run,count] of counts) run.count = count;
        tank.group.visible = exterior.visible = ctx.images.root.visible = true;
      }
    },
    audit(){
      let additive = 0, emission = 0, gap = Infinity;
      scene.traverse(o=>{
        if(!o.material || o.userData.src) return;
        if(o.material.blending===2) additive++;
        if(!isLamp(o) && !isScreen(o) && hasEmission(o.material) && !(o.name==='gauge' && !o.visible)) emission++;          // 收起的量具底板不算：它摆出来时照样算
        if(o.parent===exterior && o.position.y<0){
          const b = new Box3().setFromObject(o), s = b.getSize(new Vector3());
          if(s.x>4 && s.x<5 && s.y>1) gap = Math.min(gap,b.min.y-FLOOR_Y);
        }
      });
      return { additive, emission, gap:Number.isFinite(gap) ? gap : null };
    },
    /** 砂路权重与几何均不变。材质、砂粒和体素使用同一个颜色倍率；没有化妆砂的缸改为调暗整个底床。 */
    sand(black){
      const k = black ? .05 : 1; if(cosmetic) F.sandTint.value.setScalar(k); else { dimBed(); bedTint.value = k; }
      ctx.world.relight(); api.clearGI(); api.relit = black;
      return k;
    },
    /** 透射底图清黑，只保留正式界面着色器中的水面反射。 */
    isolateReflection(){
      api.only(['bed']);
      for(const pass of ['shadow','gi','light','ssgi','volume','composite','taa','bloom','output']) pipe.skip.add(pass);
      renderer.setRenderTarget(pipe.targets.comp); renderer.setClearColor(0,0); renderer.clear();
      renderer.setRenderTarget(null);
    },
    async waveFrame([x,y,w,h]){
      clock.t += 1/60; api.still();
      const a = await renderer.readRenderTargetPixelsAsync(pipe.targets.face,x,y,w,h);
      return [await api.wave(),await pack(a,w,h)];
    },
    /** 速度缓冲（gVel，uv 单位）整张打包成 base64 的 Float16 */
    velocity:()=>api.pixels('g',3),
    async gpuTime(){ await renderer.resolveTimestampsAsync('render'); await renderer.resolveTimestampsAsync('compute'); const i = renderer.info; return { render:i.render.timestamp, compute:i.compute.timestamp, calls:i.render.drawCalls, tris:i.render.triangles, mem:i.memory }; },
    /** GI 的 age 归零不会清除上一帧的球谐值。A/B 组从同一个全黑缓冲启动。 */
    clearGI(){
      const backend = renderer.backend, buffer = backend.get(gi.sh.value).buffer;
      backend.device.queue.writeBuffer(buffer,0,new Uint8Array(buffer.size));
      gi.restart(); pipe.cut();
    },
    relit:false,
    restartGI(){ gi.restart(); },
    /** 像素级反查（先问场景那里有什么，再动材质）：
     *  给定画布像素 (x, y)，返回：
     *  - rayHits：沿视线穿透的缸内/缸外/折射代理物件列表（includeHidden=true 时含隐藏物件）
     *  - channels：该像素处 G-buffer（albedo/normal/mat）与线性通道（direct/indirect/comp/face）的浮点读数
     *  - gbuffer（opts.labels=true 时）：重画一次标签缓冲读回该像素最终赢得深度测试的对象名、实体 ID 与世界坐标 */
    async inspectPixel(x, y, opts={}){
      const { x:w, y:h } = F.res.value;
      const px = Math.max(0, Math.min(w - 1, Math.round(x))), py = Math.max(0, Math.min(h - 1, Math.round(y)));
      const ndc = new Vector2(((px + 0.5) / w) * 2 - 1, 1 - ((py + 0.5) / h) * 2);
      const rc = new Raycaster(); rc.setFromCamera(ndc, camera);
      const roots = [['tank', tank.group], ['exterior', exterior], ['image', ctx.images.root]];
      const isVis = o => { for(let p = o; p; p = p.parent) if(!p.visible) return false; return true; };
      const includeHidden = !!opts.includeHidden, rayHits = [];
      for(const [layer, root] of roots){
        if(!root) continue;
        for(const hit of rc.intersectObject(root, true)){
          const src = hit.object.userData.src ?? hit.object;
          const visible = isVis(hit.object) && (src === hit.object || isVis(src));
          if(!includeHidden && !visible) continue;
          const item = tank.hard.list.find(e=>e.hi===src || e.lo===src);
          rayHits.push({
            layer,
            name: item?.kind ?? src.name ?? hit.object.name ?? '',
            entityId: item?.id ?? '',
            visible,
            distance: +hit.distance.toFixed(4),
            point: hit.point.toArray().map(v=>+v.toFixed(4)),
            instanceId: hit.instanceId ?? null,
          });
        }
      }
      rayHits.sort((a,b)=>a.distance - b.distance);
      const readPx = async (name, idx, half) => {
        const raw = await api.read(name, px, py, 1, 1, idx);
        return (half ? raw.map(f16) : raw.map(v=>v/255)).map(v=>+v.toFixed(4));
      };
      const channels = {
        gAlb: await readPx('g', 0, false),
        gNor: await readPx('g', 1, true),
        gMat: await readPx('g', 2, false),
        direct: await readPx('lit', 0, true),
        indirect: await readPx('lit', 1, true),
        comp: await readPx('comp', 0, true),
        face: await readPx('face', 0, true),
      };
      let gbuffer = null;
      if(opts.labels){
        const res = await api.labels(false);
        const raw = await api.read('g', px, py, 1, 1, 1);
        const vals = raw.map(f16), idx = Math.round(vals[3]);
        gbuffer = {
          label: res.labels[idx] ?? '未知',
          entityId: res.entities[idx] ?? '',
          id: idx,
          worldPos: vals.slice(0,3).map(v=>+v.toFixed(4)),
        };
        pipe.cut();
      }
      return { px, py, res:[w,h], rayHits: rayHits.slice(0, opts.maxHits ?? 16), channels, gbuffer };
    },
  };
  window.__dt = api;
}

/** IEEE 754 Float16 bit-pattern → JS number（用于单像素线性缓冲可读回读） */
export function f16(h){
  const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 0x1f, m = h & 0x03ff;
  if(e === 0) return s * Math.pow(2, -14) * (m / 1024);
  if(e === 31) return m ? NaN : s * Infinity;
  return s * Math.pow(2, e - 15) * (1 + m / 1024);
}

/** 回读的数据交给检查工具：它开了收件口（window.__sink）就直接传二进制，1080p 半浮点一张约 40 毫秒；没开就转 base64，约半秒。
 *  必须包成 Blob：直接传数组时自动化框架会把内容再抄进网络日志，反而更慢 */
let sent = 0;
/** Blob 占满浏览器的配额就传不出去：每 every 次回收一次，失败也先回收再试 */
async function post(url, u, every){
  const gc = /** @type {any} */ (globalThis).gc; if(sent%every===0) gc?.();
  for(let k=0;;k++) try { await fetch(url,{ method:'POST', body:new Blob([u]) }); return; } catch(e){ if(k===5) throw e; gc?.(); await new Promise(r=>setTimeout(r,60*(k+1))); }
}
async function pack(a,w,h){
  const u = new Uint8Array(a.buffer,a.byteOffset,a.byteLength), sink = /** @type {any} */ (window).__sink;
  if(sink){
    const id = ++sent; await post(`${sink}/${id}`,u,12); return { w,h,id,page:/** @type {any} */ (window).__page };
  }
  let s = '';
  for(let i=0;i<u.length;i+=32768) s += String.fromCharCode(...u.subarray(i,i+32768));
  return { w,h,data:btoa(s) };
}
