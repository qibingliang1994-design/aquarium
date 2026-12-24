/* global window, fetch, Blob, setTimeout */
/* 拍片用的摄影机，由 cine.py 注入页面。一格画面 = 快门打开的 1/60 秒里多次曝光取平均：
 * 每次曝光镜头在光圈面上挪一点、对准同一个焦平面，时间也往前走一点，于是虚化、动态模糊、抗锯齿都是真的；
 * 平均在调色之前的线性光里做，亮点虚掉以后还是亮的光斑。剩下 1/60 秒快门关着，只推进鱼和水 */
import { CustomBlending, AddEquation, HalfFloatType, NearestFilter, NoBlending, NodeMaterial, OneFactor, QuadMesh, RGBAFormat, RenderTarget, UnsignedByteType, Vector3 } from 'three/webgpu';
import { texture, uniform, uv, vec4 } from 'three/tsl';

const SLOTS = 12, OPEN_DT = 1/60/SLOTS, SHUT_DT = 1/60, APERTURE = 0.017;
const PASSES = ['shadow','water','gi','gbuffer','forward','light','ssgi','volume','composite','interface','taa','raw','dof','bloom','output','glass'];
const mix = (a, b, u) => Array.isArray(a) ? a.map((v,i)=>v+(b[i]-v)*u) : a+(b-a)*u;
const d = () => /** @type {any} */ (window).__dt;
/** 每次曝光的镜头位置：黄金角螺旋铺满光圈，打乱次序，位置与时间不相关 */
const disc = n => { const o = Array.from({ length:n }, (_,i)=>{ const r = Math.sqrt((i+0.5)/n), a = i*2.39996323; return [r*Math.cos(a), r*Math.sin(a)]; }); let k = Math.round(n*0.618); while(gcd(k,n)>1) k++; return o.map((_,i)=>o[i*k%n]); };
/** 镜头在水里仰拍时，水面和玻璃里的鱼影是没虚化的剪影，像剪纸；拍片时不画镜像里的鱼和光点 */
function unmirror(){
  const { images } = d(); const go = images.plain ??= images.update;
  images.update = (...a) => { const n = go.apply(images,a); for(const { mirror, items } of images.slots) if(mirror) for(const { c } of items) if(c.name==='fish' || c.name==='lure') c.visible = false; return n; };
}
const gcd = (a, b) => b ? gcd(b, a%b) : a;

let rig = /** @type {any} */ (null), only = /** @type {string[]|null} */ (null);
/** 调度：only 里的鱼才看得见光，其余的照常游自己的 */
function cue(){ for(const { sim, spec } of d().fish.schools){ delete sim.step; const go = sim.step; sim.step = (dt, ctx, ...rest) => go.call(sim, dt, !only || only.includes(spec.id) ? ctx : { ...ctx, lure:undefined }, ...rest); } }
function build(){
  const { pipe, F } = d(), { x:w, y:h } = F.res.value, T = pipe.targets.dof;
  const acc = new RenderTarget(w, h, { type:HalfFloatType, depthBuffer:false, generateMipmaps:false }), k = uniform(1);
  const add = new NodeMaterial(), out = new NodeMaterial(); for(const m of [add,out]) m.depthTest = m.depthWrite = false;
  // 单次曝光里的极亮点先压住，否则几十次里碰上一次就是一颗噪点
  add.fragmentNode = vec4(texture(T.texture).sample(uv()).rgb.clamp(0,60).mul(k),1); add.transparent = true; add.blending = CustomBlending; add.blendSrc = add.blendDst = OneFactor; add.blendEquation = AddEquation;
  out.fragmentNode = vec4(texture(acc.texture).sample(uv()).rgb,1); out.blending = NoBlending;
  return { acc, k, T, add:new QuadMesh(add), out:new QuadMesh(out), P:new Vector3(), R:new Vector3(), U:new Vector3(), D:new Vector3(), Z:new Vector3() };
}
/** 摆机位。s = { pos, tgt, roll, fov }，lens = 光圈面上的偏移（场景单位），f = 焦平面的纵深 */
function pose(s, lens, f){
  const { camera } = d(), { P, R, U, D } = rig, r = s.roll*Math.PI/180;
  P.fromArray(s.pos); D.fromArray(s.tgt).sub(P).normalize(); R.crossVectors(D, U.set(...(s.up ?? [0,1,0]))).normalize(); U.crossVectors(R, D);
  const c = Math.cos(r), q = Math.sin(r), right = R.clone().multiplyScalar(c).addScaledVector(U, q), up = U.clone().multiplyScalar(c).addScaledVector(R, -q);
  camera.fov = s.fov; camera.updateProjectionMatrix(); camera.position.copy(P).addScaledVector(right, lens[0]).addScaledVector(up, lens[1]);
  camera.up.copy(up); camera.lookAt(rig.Z.copy(camera.position).add(D));
  const e = camera.projectionMatrix.elements; e[8] -= e[0]*lens[0]/f; e[9] -= e[5]*lens[1]/f; camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
}
const state = (a, b, u) => ({ pos:mix(a.pos,b.pos,u), tgt:mix(a.tgt,b.tgt,u), roll:mix(a.roll,b.roll,u), fov:mix(a.fov,b.fov,u), up:a.up });
/** 把一条鱼放到某处。碰撞求解以实例数组里上一步的位置为准，只改模拟坐标会被它拉回去 */
function put(id, i, at, dir){
  const { pos, sim, view, spec } = d().fish.schools.find(g=>g.spec.id===id), o = i*view.inst.length/view.cap; pos[i].set(...at); view.inst.set(at,o);
  if(dir){ sim.smv[i].set(...dir).normalize(); sim.vel[i].copy(sim.smv[i]).multiplyScalar(spec.minSpeed); }
}
function dress(s){
  const { light, pipe, lure } = d();
  if(s.light) light.set(s.light); if(s.exposure) pipe.exposure.value = s.exposure; if(s.bloom!==undefined) pipe.bloomK.value = s.bloom;
  if(s.sat) pipe.sat.value = s.sat; if(s.con) pipe.con.value = s.con; if(s.haze) pipe.dens.value = s.haze;
  lure.set(s.k>0); lure.power = s.power; lure.range = s.range ?? 1.25; lure.scale = s.scale ?? 1; only = s.only ?? null;
  // 转场走位：趁不在画面里把鱼调到下一场的位置，[鱼种, 第几条, 位置, 朝向]
  for(const m of s.move ?? []) put(...m);
}
function quiet(on){ const { pipe, scene } = d(); pipe.skip.clear(); for(const p of on ? PASSES : ['taa','glass','output','bloom']) pipe.skip.add(p); scene.visible = !on; }
/** 鱼和光点此刻的位置，光点被碰过几次（配乐按它落铃声） */
let hits = 0;
const where = () => { const { fish, lure } = d(); return { hits, lure:lure.p.toArray(), fish:Object.fromEntries(fish.schools.map(s=>[s.spec.id, s.pos.map((p,i)=>[p.x,p.y,p.z,s.sim.smv[i].x,s.sim.smv[i].y,s.sim.smv[i].z].map(v=>+v.toFixed(4)))])) }; };

/** 开拍前走 n 步：光点停在第一格的位置，鱼先聚起来。最后 60 步真画，让间接光收敛 */
export async function roll(s, n, real){
  const { frame, lure, renderer } = d(); rig ??= build(); d().pipe.dof.value = 0; cue(); unmirror();
  // 光点的亮度不归 reset() 管，上一条留下的要清掉，否则鱼走的路每次不同
  lure.set(false); lure.update(1,0); lure.set(true); hits = 0; lure.onNibble = () => { hits++; }; dress(s); quiet(true); pose(s,[0,0],1);
  // 走位：开机前谁站在哪儿
  for(const [id,at] of Object.entries(s.stage ?? {})) at.forEach((p,i)=>put(id,i,p));
  for(let i=0;i<n;i++){
    const p = s.pre ? s.pre[Math.min(i,s.pre.length-1)] : s.lure; lure.put(p); if(real && i===n-60){ quiet(false); d().gi.restart(); } d().pipe.cut(); frame(1/60);
    if(i%8===7) await renderer.backend.device.queue.onSubmittedWorkDone();
  }
  return where();
}
/** 只走模拟不画，返回每格快门中点的鱼位。机位规划靠它：先看鱼怎么游，再决定镜头怎么走 */
export async function walk(list){
  const { frame, lure } = d(), out = []; quiet(true);
  for(const [a,b] of list){
    dress(a);
    for(let i=0;i<SLOTS;i++){ lure.put(mix(a.lure,b.lure,(i+0.5)/SLOTS)); frame(OPEN_DT); if(i===SLOTS/2-1) out.push(where()); }
    lure.put(b.lure); frame(SHUT_DT);
  }
  return out;
}
/** 拍。list = [[快门开时的状态, 快门关时的状态, 格号], …]，n = 每格曝光次数（12 的倍数） */
export async function shoot(list, tag, n){
  const { frame, lure, pipe, renderer, clock } = d(), m = Math.max(1, Math.round(n/SLOTS)), lens = disc(SLOTS*m), out = []; quiet(false);
  for(const [a,b,id] of list){
    dress(a); renderer.setRenderTarget(rig.acc); renderer.setClearColor(0,0); renderer.clear(); rig.k.value = 1/(SLOTS*m); let j = 0;
    for(let i=0;i<SLOTS;i++) for(let q=0;q<m;q++,j++){
      const u = (i+(q+0.5)/m)/SLOTS, f = mix(a.focus,b.focus,u), R = mix(a.iris,b.iris,u);
      pose(state(a,b,u), [lens[j][0]*R, lens[j][1]*R], f);
      // 每次曝光自带一小圈虚化，正好填满相邻两个镜头位置之间的空隙，光斑不散成一粒粒点
      pipe.dof.value = R*2/APERTURE/Math.sqrt(SLOTS*m)*1.25; pipe.aim.value = f; pipe.cut();
      if(q===0){ if(a.shift) lure.shift.fromArray(mix(a.shift,b.shift,u)); lure.put(mix(a.lure,b.lure,(i+0.5)/SLOTS)); frame(OPEN_DT); if(i===SLOTS/2-1) out.push(where()); } else pipe.render(clock.t);
      const auto = renderer.autoClear; renderer.autoClear = false; renderer.setRenderTarget(rig.acc); rig.add.render(renderer); renderer.autoClear = auto;
    }
    renderer.setRenderTarget(rig.T); rig.out.render(renderer); renderer.setRenderTarget(null);
    pipe.skip.clear(); pipe.develop(rig.dev ??= new RenderTarget(rig.acc.width, rig.acc.height, { depthBuffer:false, type:UnsignedByteType, format:RGBAFormat, minFilter:NearestFilter, magFilter:NearestFilter, generateMipmaps:false }));
    if(id!==null) await send(rig.dev, `${tag}-${id}`);
    lure.put(b.lure); quiet(true); frame(SHUT_DT); quiet(false);
  }
  return out;
}
/** 成片这一格交给收件口。显存按 256 字节一行对齐，竖屏的宽度对不齐，要逐行去掉垫的那截 */
let sent = 0;
async function send(rt, name){
  const w = rt.width, h = rt.height, a = await d().renderer.readRenderTargetPixelsAsync(rt,0,0,w,h), u = new Uint8Array(a.buffer,a.byteOffset,a.byteLength), row = Math.ceil(w*4/256)*256;
  let o = u; if(u.length!==w*h*4){ o = new Uint8Array(w*h*4); for(let y=0;y<h;y++) o.set(u.subarray(y*row,y*row+w*4),y*w*4); }
  const gc = /** @type {any} */ (globalThis).gc; if(++sent%16===0) gc?.();
  for(let k=0;;k++) try { await fetch(`${/** @type {any} */ (window).__sink}/${name}`,{ method:'POST', body:new Blob([o]) }); return; } catch(e){ if(k===5) throw e; gc?.(); await new Promise(r=>setTimeout(r,60*(k+1))); }
}
/** 收工：页面留给下一次用，跳过的通道全部恢复 */
export function leave(){ const { pipe, scene } = d(); pipe.skip.clear(); pipe.aim.value = 0; scene.visible = true; const { images, lure } = d(); lure.onNibble = null; if(images.plain) images.update = images.plain; for(const { sim } of d().fish.schools) delete sim.step; }
