/* ================================================================
 * 池塘的地面：水底、岸坡和岸上是同一张高度场，岸线就是它穿出水面的那条线
 *   水体范围内的一块属于 interior（要折射、跨水线画两次），外面一圈属于 exterior。两块用同一套颜色，接缝压在 5 厘米宽的重叠里
 * ================================================================ */
import { Box3, BufferAttribute, BufferGeometry, Matrix4, Mesh, Vector3 } from 'three/webgpu';
import { Fn, attribute, float, mix, normalize, normalWorldGeometry, positionWorld, property, smoothstep, varying, vec3 } from 'three/tsl';
import { HX, HZ, WY } from '../dims.js';
import { groundOf } from '../build/bed.js';
import { noise3 } from '../build/kit.js';
import { gMaterial, normalFromMap } from '../gbuffer.js';
import { hexTiled } from '../surface.js';

const CELL = 0.034, NX = Math.round(HX*2/CELL), NZ = Math.round(HZ*2/CELL);
/** 外圈铺到多远：俯看时画面上沿要全是地 */
export const LAND = { x:23, back:-28, front:15 };

/** 水下是砾石、细砂和淤泥，出水先是湿泥，再往上长苔。分支和取样都在一个 Fn 里做完，结果写进变量给材质各槽用 @param {{ def:any, lib:any }} c @param {boolean} interior */
function material(c, interior){
  const p = positionWorld, N0 = normalize(normalWorldGeometry), out = { alb:property('vec3','gdA'), par:property('vec3','gdB'), nor:property('vec3','gdC') };
  const bare = c.def.land.bare ? varying(attribute('aBare','float')) : null;
  const turf = c.def.land.turf ?? [[0.50,0.62,0.30],[1.10,1.12,0.46]], run = Fn(()=>{
    const base = groundOf(c)(p.xz, N0, true), alb = base.albedo.toVar(), up = p.y.sub(WY);
    const slow = varying(noise3(p.mul(0.8).add(3)).mul(0.34).add(noise3(p.mul(2.1)).mul(0.36)).add(noise3(p.mul(6.1)).mul(0.30))), fine = varying(noise3(p.mul(17)));
    // 淤泥：积在深处和平缓处，薄薄一层，石子半露
    const silt = smoothstep(-0.25, -1.0, up).mul(smoothstep(0.80, 0.97, N0.y)).mul(smoothstep(0.32, 0.72, slow.add(fine.sub(0.5).mul(0.35)))).mul(base.cavity.oneMinus().mul(0.7).add(0.3)).mul(c.def.land.silt ?? 0.62).toVar();
    const land = smoothstep(-0.03, 0.05, up.add(fine.sub(0.5).mul(0.07))).toVar();
    const moss = hexTiled(c.lib.mossBase, p.xz, 0.27, { on:land.greaterThan(0.01) }), grown = smoothstep(0.36, 0.60, slow.add(smoothstep(0.02, 0.22, up).mul(0.26)).add(moss.height.sub(0.5).mul(0.30))).mul(land), cover = (bare ? grown.mul(smoothstep(0.35, 0.75, bare.add(fine.sub(0.5).mul(0.5))).oneMinus()) : grown).toVar();
    const green = moss.albedo.mul(mix(vec3(...turf[0]), vec3(...turf[1]), slow)), humus = mix(vec3(0.050,0.036,0.023), vec3(0.125,0.092,0.058), fine).mul(base.cavity.mul(0.8).add(0.55)), algae = alb.mul(vec3(0.78,0.84,0.56));
    const tone = mix(mix(mix(mix(alb, algae, smoothstep(-0.10,-0.7,up).mul(slow)), vec3(0.070,0.058,0.034), silt), bare ? mix(mix(humus, alb.mul(vec3(0.62,0.55,0.44)), 0.30), alb.mul(vec3(1.75,1.80,1.85)), smoothstep(0.25, 0.70, bare.add(slow.sub(0.5).mul(0.4)))) : mix(humus, alb.mul(vec3(0.62,0.55,0.44)), 0.30), land), green, cover).clamp(0.015,0.8);
    // 只有贴着水的两三厘米是湿的。土和苔吸水，湿了变深，但不像石头那样反光
    const under = smoothstep(-0.002, 0.004, up).oneMinus(), damp = smoothstep(0.02, 0.10, up.sub(fine.sub(0.4).mul(0.06))).oneMinus().mul(under.oneMinus()), rough = mix(base.rough, float(0.86), cover.max(silt).max(land.mul(0.7)));
    out.par.assign(vec3(mix(mix(rough, rough.mul(0.62).max(0.40), damp), mix(base.rough.mul(0.62).add(0.02), float(0.9), silt), under), mix(base.ao, moss.orm.x, cover), base.cavity)); out.nor.assign(normalize(mix(base.normal, normalFromMap(moss.n, p.xz.div(0.27), N0, float(1)), cover.mul(0.8)))); out.alb.assign(tone.mul(mix(float(1), float(0.60), damp))); return out.alb;
  });
  return gMaterial({ interior, albedo:run(), albOut:out.alb, rough:out.par.x, ao:out.par.y, cavity:out.par.z, normal:out.nor, twoSided:false });
}
/** 顶点一次给好 xz，高度和砂权重由 refresh 填；bare = 露土露石的程度，场景写了才有 */
function sheet(xz, index, terrain, lower, bare){
  const n = xz.length/2, pos = new Float32Array(n*3), pw = new Float32Array(n), g = new BufferGeometry(); for(let i=0;i<n;i++){ pos[i*3] = xz[i*2]; pos[i*3+2] = xz[i*2+1]; }
  g.setAttribute('position', new BufferAttribute(pos,3)); g.setAttribute('aPath', new BufferAttribute(pw,1)); g.setIndex(index);
  const refresh = () => { for(let i=0;i<n;i++){ const x = pos[i*3], z = pos[i*3+2]; pos[i*3+1] = terrain.bedY(x,z)-lower(x,z); pw[i] = terrain.path(x,z); } g.attributes.position.needsUpdate = g.attributes.aPath.needsUpdate = true; g.computeVertexNormals(); };
  if(bare){ const b = new Float32Array(n); for(let i=0;i<n;i++) b[i] = bare(pos[i*3], pos[i*3+2]); g.setAttribute('aBare', new BufferAttribute(b,1)); }
  refresh(); return { geometry:g, refresh };
}
/** flip：一圈一圈往外铺的那块绕向相反 */
const quads = (nx, nz, flip=false) => { const id = []; for(let j=0;j<nz;j++) for(let i=0;i<nx;i++){ const a = j*(nx+1)+i, b = a+1, d = a+nx+1; if(flip) id.push(a,b,d,b,d+1,d); else id.push(a,d,b,b,d,d+1); } return id; };

const at = new Vector3();
/** 每格约 2.5 个单位见方，各自带一个包围盒，镜头照不到的格子不画。整块画的话，凑近看一小片也要把全部顶点过一遍 */
function tiles(nx, nz){
  const T = Math.round(2.5/CELL), parts = [], index = []; for(let b=0;b<nz;b+=T) for(let a=0;a<nx;a+=T){ const w = Math.min(T,nx-a), h = Math.min(T,nz-b), base = b*(nx+1)+a, first = index.length; for(let j=0;j<h;j++) for(let i=0;i<w;i++){ const o = base+j*(nx+1)+i, d = o+nx+1; index.push(o,d,o+1,o+1,d,d+1); } parts.push({ first, count:index.length-first, start:0, n:1, lod:0, src:{ boundingBox:new Box3() } }); }
  return { index, parts, fit(/** @type {Float32Array} */ pos){ for(const p of parts){ const B = p.src.boundingBox.makeEmpty(); for(let k=p.first;k<p.first+p.count;k++) B.expandByPoint(at.fromArray(pos, index[k]*3)); } } };
}
/** 水体范围内的那块，接口同 buildBed */
export function pondBed(c){
  const xz = new Float32Array((NX+1)*(NZ+1)*2); for(let j=0;j<=NZ;j++) for(let i=0;i<=NX;i++){ const o = (j*(NX+1)+i)*2; xz[o] = (i/NX*2-1)*HX; xz[o+1] = (j/NZ*2-1)*HZ; }
  const { index, parts, fit } = tiles(NX,NZ), { geometry, refresh } = sheet(xz, index, c.terrain, ()=>0, c.def.land.bare), again = () => { refresh(); fit(geometry.attributes.position.array); }; fit(geometry.attributes.position.array);
  const mesh = c.add(geometry, material(c, true), new Matrix4(), 'bed'); mesh.parts = parts; mesh.drawn = [{ first:0, count:index.length, start:0, n:1 }]; return { refresh:again };
}
/** 外面一圈：从水体边框往外放射，越远越疏；内沿伸进去 5 厘米，压在水体那块底下，到边上两块重新齐平 @param {{ def:any, lib:any, terrain:any }} c */
export function outerLand(c){
  const M = 960, R = 96, ix = HX-0.2, iz = HZ-0.2, xz = new Float32Array((M+1)*(R+1)*2);
  for(let k=0;k<=R;k++) for(let i=0;i<=M;i++){
    const a = i/M*Math.PI*2, cx = Math.cos(a), cz = Math.sin(a), box = (hx, hz) => { const t = 1/Math.max(Math.abs(cx)/hx, Math.abs(cz)/hz); return [cx*t, cz*t]; };
    const [x0,z0] = box(ix, iz), [x1,z1] = box(LAND.x, cz<0 ? -LAND.back : LAND.front), t = (k/R)**1.7, o = (k*(M+1)+i)*2; xz[o] = x0+(x1-x0)*t; xz[o+1] = z0+(z1-z0)*t;
  }
  const { geometry } = sheet(xz, quads(M,R,true), c.terrain, (x,z)=>0.012*Math.min(1, Math.max(0, Math.min(HX-Math.abs(x), HZ-Math.abs(z))/0.06)), c.def.land.bare), m = new Mesh(geometry, material(c, false)); m.name = 'land'; m.frustumCulled = false; return m;
}
