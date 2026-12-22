/* 岸上岸边的成片摆放：撒点、合批、草叶与落叶的几何。岸上的东西一律按缸外物件画，跨水线的（卵石、鸢尾）按缸内物件画 */
import { BufferGeometry, Euler, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { attribute, clamp, float, positionGeometry, pow, sin, vec3 } from 'three/tsl';
import { batch } from '../batch.js';
import { F } from '../frame.js';
import { DYN_LAYER, LAYER } from '../lamps.js';

const e = new Euler(), q = new Quaternion(), v = new Vector3(), s3 = new Vector3(), n3 = new Vector3(), UP = new Vector3(0,1,0), tip = new Quaternion();
/** 位姿：y 给定高度，lean = 顺着地面倾斜的程度 @param {any} o @param {any} [terrain] */
export const pose = (o, terrain) => {
  q.setFromEuler(e.set(o.e[0], o.e[1], o.e[2], 'YXZ')); if(o.tilt) q.premultiply(tip.setFromEuler(e.set(o.tilt[0], 0, o.tilt[1])));      // tilt：在世界方向上往一边倒，与自转无关
  if(o.lean){ const d = 0.10; n3.set(terrain.bedY(o.x-d,o.z)-terrain.bedY(o.x+d,o.z), 2*d/o.lean, terrain.bedY(o.x,o.z-d)-terrain.bedY(o.x,o.z+d)).normalize(); q.premultiply(tip.setFromUnitVectors(UP, n3)); }
  return new Matrix4().compose(v.set(o.x,o.y,o.z), q, Array.isArray(o.s) ? s3.set(...o.s) : s3.setScalar(o.s));
};
/** 随风轻摆，根部不动：逐株相位存在 aPh（相位、幅度、随机、株龄） @param {number} amp @param {number} [stiff] */
export const breeze = (amp, stiff=1.8) => t => {
  const ph = attribute('aPh','vec4'), h = clamp(positionGeometry.y, 0, 1.3), k = pow(h, float(stiff)).mul(amp).mul(ph.y).mul(F.flow), a = ph.x.mul(6.2832), gust = sin(t.mul(0.23).add(ph.x.mul(1.3))).mul(0.5).add(0.6);
  return vec3( sin(t.mul(1.1).add(a)).mul(0.6).add(sin(t.mul(1.9).add(a.mul(1.7)).add(h.mul(2))).mul(0.4)).add(0.3), 0, sin(t.mul(0.9).add(a.mul(2.3))).mul(0.6) ).mul(k).mul(gust);
};
/** 合批成一个缸外物件。moving：每帧进动态阴影，不进静态那张 */
export function outside(geos, lists, mat, attrs, terrain, moving=false){
  const b = batch(geos, lists, mat, attrs, o=>pose(o, terrain)); if(!b) return []; const m = b.mesh; m.frustumCulled = false; m.matrixAutoUpdate = false; m.name = 'shore';
  if(moving){ m.layers.set(LAYER); m.layers.enable(DYN_LAYER); } return [m];
}
export const phase = { aPh:{ size:4, of:o=>o.ph } };

/** 弯草叶：带中脊的窄条，高 1，根宽 w；bend 尖端探出多远 */
export function blade(rng, { w=0.022, bend=0.55, n=8, sharp=2.4 }={}){
  const p = [], nn = [], t = [], id = [], b = bend*(0.6+0.8*rng()), tw = (rng()-0.5)*1.5;
  for(let i=0;i<=n;i++){
    const u = i/n, y = Math.sin(u*1.45)/Math.sin(1.45)*(1-0.22*b*u*u), x = b*u*u, a = tw*u, c = Math.cos(a), s = Math.sin(a), h = w*(1-u**sharp)*(0.75+0.5*u*(1-u)*2);
    for(const k of [-1,0,1]){ p.push(x+(k ? 0 : h*0.35)+k*h*s, y, k*h*c); nn.push(c-k*0.45*s, 0.3*u, -s-k*0.45*c); t.push(k*0.5+0.5, u); }
    if(i<n) for(const k of [0,1]){ const o = i*3+k; id.push(o,o+3,o+1,o+1,o+3,o+4); }
  }
  return mesh(p, nn, t, id);
}
export function mesh(p, n, t, id){ const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(p,3)); if(n) g.setAttribute('normal', new Float32BufferAttribute(n,3)); g.setAttribute('uv', new Float32BufferAttribute(t,2)); g.setIndex(id); if(!n) g.computeVertexNormals(); g.computeBoundingBox(); return g; }
/** 阔叶落叶：长 1，卷边、弯梗 */
export function leaf(rng){
  const p = [], t = [], id = [], n = 8, m = 4, curl = 0.03+0.16*rng(), bow = 0.03+0.13*rng(), wide = 0.17+0.15*rng(), skew = (rng()-0.5)*0.2;
  for(let i=0;i<=n;i++){ const u = i/n, w = wide*Math.sin(Math.PI*Math.min(1,u*0.97+0.03)**0.8)**0.85; for(let k=0;k<=m;k++){ const s = k/m*2-1; p.push(s*w+skew*u*u, bow*Math.sin(u*Math.PI*0.9)+curl*w*s*s*2+0.02*Math.sin(u*9+s*3), u-0.5); t.push(k/m, u); if(i<n && k<m){ const o = i*(m+1)+k; id.push(o,o+m+1,o+1,o+1,o+m+1,o+m+2); } } }
  return mesh(p, null, t, id);
}

/** 在岸线附近撒点。band = 离岸线的距离范围（正 = 岸上），inside 给定时先按它筛 @param {any} o */
export function strew({ rng, edge, n, band, area=[-9,9,-10,5.6], keep=()=>1, clear=()=>true }){
  const out = []; for(let tries=0;out.length<n && tries<n*60;tries++){ const x = area[0]+(area[1]-area[0])*rng(), z = area[2]+(area[3]-area[2])*rng(), d = edge(x,z); if(d<band[0] || d>band[1] || rng()>keep(x,z,d) || !clear(x,z)) continue; out.push({ x, z, d }); } return out;
}
