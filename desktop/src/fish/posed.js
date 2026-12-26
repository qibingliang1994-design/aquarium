/* 验收用：在显卡上跑与渲染相同的步态函数（swim.wgsl.js 的 photoV），把摆好姿态的顶点读回来 → 量弯到最大时的体积、拉伸、鳍与身体的关系（鱼类规格 F4.2） */
import { DoubleSide, HalfFloatType, Mesh, NodeMaterial, RenderTarget, StorageBufferAttribute, Vector4 } from 'three/webgpu';
import { Fn, float, instanceIndex, positionGeometry, storage, texture, uint, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { lum, store } from './skin.js';
import { bodyRect, coatUV, patternOffset } from './skin-real.js';
import { finMode, hingeOf, photoV } from './swim.wgsl.js';

/** F4.1 把躯干按原始 UV 展开，以图集原分辨率读回应用个体花纹后的线性亮度，不含环境光与整条鱼的调色。 */
export async function pattern(ctx, id, i){
  const spec = ctx.fish.schools.find(s=>s.spec.id===id).spec, a = ctx.fishes.find(f=>f.name==='fish_'+spec.model);
  const [x,y,w,h] = bodyRect(a), { renderer, camera } = ctx, size = vec2(a.nor.image.width, a.nor.image.height);
  const q = uv().mul(size).sub(vec2(x,y)).div(vec2(w,h)), shift = patternOffset(varying(positionGeometry), float(i), spec.skin, a);
  const mat = new NodeMaterial(), target = new RenderTarget(w,h,{ type:HalfFloatType, depthBuffer:false });
  mat.side = DoubleSide; mat.depthTest = mat.depthWrite = false;
  mat.vertexNode = vec4(q.x.mul(2).sub(1), q.y.mul(-2).add(1), 0, 1);
  mat.fragmentNode = vec4(vec3(lum(texture(a.alb, coatUV(a, uv().add(shift.div(size)), float(i))).level(0).rgb)),1);
  const mesh = new Mesh(a.geometry,mat), prev = renderer.getRenderTarget();
  mesh.frustumCulled = false;
  try {
    renderer.setRenderTarget(target); renderer.render(mesh,camera);
    return [await renderer.readRenderTargetPixelsAsync(target,0,0,w,h), w, h];
  } finally {
    renderer.setRenderTarget(prev); mat.dispose(); target.dispose();
  }
}

/** @param {any} ctx @param {string} id @param {{ amp?:number, bend?:number, cyc?:number, open?:number, flap?:number, flapAmp?:number, dorsal?:number, pelvic?:number, bite?:number, t?:number, rigid?:boolean }} [o] 返回 { pos, index, part }，模型坐标（头朝 +X，体长 1） */
export async function posed(ctx, id, { amp=0, bend=0, cyc=0, open=0.6, flap=0, flapAmp=0, dorsal=1, pelvic=0.5, bite=0, t=0, rigid=false }={}){
  const spec = ctx.fish.schools.find(s=>s.spec.id===id)?.spec, a = ctx.fishes.find(f=>f.name===`fish_${spec?.model}`); if(!a) throw new Error(`这口缸里没有重做过的 ${id}`);
  const g = a.geometry, n = g.attributes.position.count, w = a.meta.swim, wide = name => { const q = g.attributes[name], d = new Float32Array(n*4); for(let i=0;i<n;i++) for(let k=0;k<q.itemSize;k++) d[i*4+k] = q.getComponent(i,k); return store(d, n); };
  const half = [0,0,0,1, 0,0,0,1, cyc,amp,bend,open, flap,flapAmp,dorsal,pelvic], inst = store(new Float32Array([...half,...half]), 8), buf = new StorageBufferAttribute(new Float32Array(n*4), 4), out = storage(buf, 'vec4', n);
  const A = uniform(new Vector4(w.snout, w.length, w.lambda, w.amp)), E = uniform(new Vector4(...w.env, w.pect_rest)), H = uniform(new Vector4(...hingeOf(w))), [P,N,fin,piv,det] = ['position','normal','_fin','_piv','_detail'].map(wide), i = instanceIndex;
  const mode = a.meta.slice ? (rigid ? 1 : finMode(id,a.meta)) : 0;
  const node = Fn(()=>{ out.element(i).assign(vec4(photoV(P.element(i).xyz, N.element(i).xyz, fin.element(i).xyz, piv.element(i).xyz, det.element(i), inst, uint(0), uint(0), A, E, H, float(t), vec3(0,0,9), vec3(mode,bite,a.meta.studio ? 1 : 0)).element(0), 1)); })().compute(n);
  await ctx.renderer.computeAsync(node); const r = new Float32Array(await ctx.renderer.getArrayBufferAsync(buf)), pos = []; for(let k=0;k<n;k++) pos.push(r[k*4], r[k*4+1], r[k*4+2]);
  return { pos, index:Array.from(g.index.array), part:Array.from({ length:n }, (_,k)=>Math.round(g.attributes._fin.getX(k))) };
}
