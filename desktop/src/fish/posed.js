/* 验收用：在显卡上跑与渲染相同的步态函数（swim.wgsl.js 的 photoV），把摆好姿态的顶点读回来 → 量弯到最大时的体积、拉伸、鳍与身体的关系（鱼类规格 F4.2） */
import { StorageBufferAttribute, Vector4 } from 'three/webgpu';
import { Fn, float, instanceIndex, storage, uint, uniform, vec3, vec4 } from 'three/tsl';
import { store } from './skin.js';
import { photoV } from './swim.wgsl.js';

/** @param {any} ctx @param {string} id @param {{ amp?:number, bend?:number, cyc?:number, open?:number, flap?:number, flapAmp?:number, dorsal?:number, pelvic?:number, t?:number }} [o] 返回 { pos, index, part }，模型坐标（头朝 +X，体长 1） */
export async function posed(ctx, id, { amp=0, bend=0, cyc=0, open=0.6, flap=0, flapAmp=0, dorsal=1, pelvic=0.5, t=0 }={}){
  const spec = ctx.fish.schools.find(s=>s.spec.id===id)?.spec, a = ctx.fishes.find(f=>f.name===`fish_${spec?.model}`); if(!a) throw new Error(`这口缸里没有重做过的 ${id}`);
  const g = a.geometry, n = g.attributes.position.count, w = a.meta.swim, wide = name => { const q = g.attributes[name], d = new Float32Array(n*4); for(let i=0;i<n;i++) for(let k=0;k<q.itemSize;k++) d[i*4+k] = q.getComponent(i,k); return store(d, n); };
  const half = [0,0,0,1, 0,0,0,1, cyc,amp,bend,open, flap,flapAmp,dorsal,pelvic], inst = store(new Float32Array([...half,...half]), 8), buf = new StorageBufferAttribute(new Float32Array(n*4), 4), out = storage(buf, 'vec4', n);
  const A = uniform(new Vector4(w.snout, w.length, w.lambda, w.amp)), E = uniform(new Vector4(...w.env, w.pect_rest)), [P,N,fin,piv,det] = ['position','normal','_fin','_piv','_detail'].map(wide), i = instanceIndex;
  const node = Fn(()=>{ out.element(i).assign(vec4(photoV(P.element(i).xyz, N.element(i).xyz, fin.element(i).xyz, piv.element(i).xyz, det.element(i), inst, uint(0), uint(0), A, E, float(t), vec3(0,0,9)).element(0), 1)); })().compute(n);
  await ctx.renderer.computeAsync(node); const r = new Float32Array(await ctx.renderer.getArrayBufferAsync(buf)), pos = []; for(let k=0;k<n;k++) pos.push(r[k*4], r[k*4+1], r[k*4+2]);
  return { pos, index:Array.from(g.index.array), part:Array.from({ length:n }, (_,k)=>Math.round(g.attributes._fin.getX(k))) };
}
