/* 河面上顺流漂的落叶：跟着流速图走，绕石头、进缓水打转，漂出画面再从上游来。岸上的落叶在 flora.js */
import { InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Sphere, Vector3 } from 'three/webgpu';
import { attribute, cos, float, fract, mix, normalGeometry, positionGeometry, sin, smoothstep, uv, varying, vec3 } from 'three/tsl';
import { makeRng } from '../../../src/systems/random.js';
import { REACH, WY } from '../dims.js';
import { gMaterial } from '../gbuffer.js';
import { DYN_LAYER, LAYER } from '../lamps.js';
import { noise3 } from '../build/kit.js';
import { leaf } from './scatter.js';

const TAU = Math.PI*2, KIND = 4;
/** 叶子的位置（不碰画面）：x, z, 转角, 大小 @param {{ n:number, seed:number, current:import('./current.js').Current, edge:(x:number,z:number)=>number, mid:(x:number)=>number, end:number }} o end：漂到 ±end 就算出画面 */
export function leafDrift({ n, seed, current, edge, mid, end }){
  const r = makeRng(seed*53+7), q = new Vector3(), a = new Vector3(), at = new Float32Array(n*4), spin = new Float32Array(n), still = new Float32Array(n);
  const put = (/** @type {number} */ i, /** @type {number} */ x) => { let z = mid(x); for(let k=0;k<30;k++){ const t = mid(x)+(r()-0.5)*6; if(edge(x,t)<-0.5){ z = t; break; } } at.set([x, z, r()*TAU, 0.085+0.10*r()**1.5], i*4); spin[i] = (r()-0.5)*0.3; still[i] = 0; };
  for(let i=0;i<n;i++) put(i, (r()*2-1)*end);
  return { at, step(/** @type {number} */ dt){
    for(let i=0;i<n;i++){
      const o = i*4, x = at[o], z = at[o+1]; current.at(x, z, q); const u = q.length();
      // 两侧流速不一样，叶子就跟着转
      const e = 0.16; current.at(x, z+e, a); const w = a.x; current.at(x, z-e, a); spin[i] += ((a.x-w)/(2*e)*0.5+0.12*Math.sin(i*2.4)-spin[i])*Math.min(1, dt*1.2);
      at[o] = x+q.x*dt; at[o+1] = z+q.z*dt; at[o+2] = (at[o+2]+spin[i]*dt)%TAU; still[i] = u<0.05 ? still[i]+dt : 0;
      if(at[o]>end || still[i]>90) put(i, -end+0.4*r());                       // 搁浅太久的也收走，免得越积越多
    }
  } };
}
/** @param {{ def:any, current:import('./current.js').Current }} c */
export function createDrift({ def, current }){
  const n = def.land.litter.drift, sim = leafDrift({ n, seed:def.seed, current, edge:def.land.edge, mid:def.land.flow.mid, end:13.2 }), rng = makeRng(def.seed*59+1), sets = [];
  const at = (/** @type {string} */ name) => { const a = attribute(name,'vec4'), c = cos(a.z), s = sin(a.z), p = positionGeometry.mul(a.w); return vec3(p.x.mul(c).add(p.z.mul(s)).add(a.x), p.y.mul(0.5).add(WY+0.004), p.z.mul(c).sub(p.x.mul(s)).add(a.y)); };
  const turned = (/** @type {any} */ v) => { const a = attribute('aNow','vec4'), c = cos(a.z), s = sin(a.z); return varying(vec3(v.x.mul(c).add(v.z.mul(s)), v.y.mul(2), v.z.mul(c).sub(v.x.mul(s)))).normalize(); };
  const own = varying(attribute('aOwn','vec4')), u = uv(), vein = smoothstep(0.045, 0.0, u.x.sub(0.5).abs()), side = smoothstep(0.10, 0.0, fract(u.y.mul(7).sub(u.x.sub(0.5).abs().mul(3))).sub(0.5).abs()), f = noise3(positionGeometry.mul(14).add(own.x.mul(60)));
  const c = mix(mix(vec3(0.200,0.105,0.036), vec3(0.42,0.30,0.075), own.y), vec3(0.120,0.150,0.040), own.z.mul(own.z).mul(0.8)), mat = gMaterial({ interior:false, twoSided:true, albedo:mix(c, vec3(0.40,0.31,0.15), vein.max(side.mul(0.35)).mul(0.4)).mul(f.mul(0.4).add(0.8)).clamp(0.02,0.8), rough:float(0.50), trans:float(0.35), position:at('aNow'), prevPosition:at('aWas'), normal:turned(normalGeometry) });
  for(let k=0;k<KIND;k++){
    const src = leaf(rng), ids = Array.from({ length:n }, (_,i)=>i).filter(i=>i%KIND===k), g = new InstancedBufferGeometry(); g.index = src.index; for(const a of ['position','normal','uv']) g.setAttribute(a, src.attributes[a]); g.instanceCount = ids.length; g.boundingSphere = new Sphere(new Vector3(0,WY,0), REACH);
    const now = new InstancedBufferAttribute(new Float32Array(ids.length*4), 4), was = new InstancedBufferAttribute(new Float32Array(ids.length*4), 4); g.setAttribute('aNow', now); g.setAttribute('aWas', was); g.setAttribute('aOwn', new InstancedBufferAttribute(new Float32Array(ids.flatMap(()=>[rng(),rng(),rng(),rng()])), 4));
    const m = new Mesh(g, mat); m.name = 'shore'; m.frustumCulled = false; m.matrixAutoUpdate = false; m.layers.set(LAYER); m.layers.enable(DYN_LAYER); sets.push({ m, ids, now, was });
  }
  const fill = () => { for(const { ids, now, was } of sets){ was.array.set(now.array); ids.forEach((i,j)=>{ const x0 = now.array[j*4]; for(let c=0;c<4;c++) now.array[j*4+c] = sim.at[i*4+c]; if(Math.abs(now.array[j*4]-x0)>1) for(let c=0;c<4;c++) was.array[j*4+c] = now.array[j*4+c]; }); now.needsUpdate = was.needsUpdate = true; } };
  fill(); return { meshes:sets.map(s=>s.m), update(/** @type {number} */ dt){ sim.step(dt); fill(); } };
}
