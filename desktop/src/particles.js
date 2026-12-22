/* ================================================================
 * 水的存在感：气石气泡柱 + 悬浮微粒。位置是时间的闭式函数，上一帧位置同样可求，运动向量自然正确
 * 气泡在水里近乎一面小球镜（掠射全反射），用高金属度 + 极低粗糙度表示；微粒只是几毫米分之一的絮状物，靠灯光照亮
 * ================================================================ */
import { IcosahedronGeometry, InstancedBufferGeometry, InstancedBufferAttribute, Mesh, Sphere, Vector3 } from 'three/webgpu';
import { attribute, float, fract, normalGeometry, positionGeometry, positionWorld, screenCoordinate, sin, smoothstep, varying, vec2, vec3 } from 'three/tsl';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { HX, HZ, REACH, WY } from './dims.js';
import { F } from './frame.js';
import { gMaterial } from './gbuffer.js';
import { DYN_LAYER } from './lamps.js';
import { mulberry } from './build/kit.js';

const ign = p => fract(float(52.9829189).mul(fract(p.dot(vec2(0.06711056, 0.00583715)))));
/** 水里的气泡近看是一圈亮边：掠射处全反射像镜子，正中几乎透明。透明用逐帧抖动的镂空表示，交给 TAA 抹匀 */
const rim = () => { const ndv = varying(normalGeometry).normalize().dot(F.cam.sub(positionWorld).normalize()).abs(); return smoothstep(0.93, 0.50, ndv).mul(0.9).add(smoothstep(0.55, 0.95, varying(normalGeometry).normalize().y).mul(0.35)).sub(ign(screenCoordinate.xy.add(F.frame.mul(5.588)))).add(0.5); };
function cloud(n, detail, fill, pos, size, look, name){
  const src = mergeVertices(new IcosahedronGeometry(1,detail).deleteAttribute('uv').deleteAttribute('normal')); src.computeVertexNormals();
  const g = new InstancedBufferGeometry(); g.index = src.index; g.setAttribute('position', src.attributes.position); g.setAttribute('normal', src.attributes.normal); g.instanceCount = n;
  const a = new Float32Array(n*4); for(let i=0;i<n;i++) a.set(fill(i), i*4); g.setAttribute('aSeed', new InstancedBufferAttribute(a,4));
  g.boundingSphere = new Sphere(new Vector3(0,WY/2,0), REACH);
  const s = attribute('aSeed','vec4'), at = t => positionGeometry.mul(size(s,t)).add(pos(s,t));
  const m = new Mesh(g, gMaterial({ ...look, position:at(F.time), prevPosition:at(F.ptime), normal:varying(normalGeometry).normalize() }));
  m.frustumCulled = false; m.name = name; m.layers.set(DYN_LAYER); m.matrixAutoUpdate = false; return m;
}
/** @param {{ air:{x:number,z:number}|null, bedY:(x:number,z:number)=>number, seed:number }} o */
export function createParticles({ air, bedY, seed }){
  const rng = mulberry(seed+71), out = [];
  if(air){
    const y0 = bedY(air.x,air.z)+0.03, H = WY-y0;
    // 上升速度随直径增大；大泡走之字、横移更明显；越往上水压越小、略微长大
    const rise = (s,t) => fract(s.x.add(t.mul(s.y.mul(0.16).add(0.17)))), pos = (s,t) => { const k = rise(s,t), w = sin(t.mul(s.w.mul(5).add(5)).add(s.x.mul(40))).mul(0.018).mul(k.add(0.2)); return vec3(float(air.x).add(s.z.sub(0.5).mul(k.mul(0.22).add(0.045))).add(w), float(y0).add(k.mul(H-0.012)), float(air.z).add(s.w.sub(0.5).mul(k.mul(0.20).add(0.04))).add(w.mul(0.7))); };
    out.push(cloud(170, 2, ()=>[rng(), rng()**1.6, rng(), rng()], pos, (s,t)=>s.y.mul(0.0085).add(0.0030).mul(rise(s,t).mul(0.25).add(0.85)), { albedo:vec3(0.86,0.90,0.92), rough:float(0.10), metal:float(0.95), alpha:rim() }, 'bubble'));
  }
  const drift = (s,t) => vec3(fract(s.x.add(t.mul(0.0035).mul(s.w.add(0.3)))).mul(2).sub(1).mul(HX-0.03).add(sin(t.mul(0.31).add(s.y.mul(50))).mul(0.02)), s.y.mul(WY-0.34).add(0.30).add(sin(t.mul(0.23).add(s.x.mul(60))).mul(0.025)), s.z.mul(2).sub(1).mul(HZ-0.03).add(sin(t.mul(0.27).add(s.w.mul(60))).mul(0.02)));
  out.push(cloud(620, 1, ()=>[rng(), rng(), rng(), rng()], drift, s=>s.w.mul(s.w).mul(0.0011).add(0.0007), { albedo:vec3(0.62,0.58,0.48), rough:float(0.9), trans:float(0.6) }, 'mote'));
  return out;
}
