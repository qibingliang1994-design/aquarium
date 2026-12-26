/* ================================================================
 * 鱼皮材质：与造景同一套 G-buffer，光照、阴影、焦散、GI、水吸收自动一致（规格 T6.3）
 * 鳞片下的鸟嘌呤片层是真正的镜面反射体，水下几乎只有它还有高光 → 只用 F0（金属度）表达银光与虹彩，没有任何自发光
 *   一张 albedo 要同时装漫反射 D 与镜面 S：albedo = D + S，metal = 亮度(S) / 亮度(D + S)，光照侧拆开后两项各归各
 * ================================================================ */
import { Mesh, InstancedBufferGeometry, Sphere, StorageBufferAttribute, Vector3, Vector4 } from 'three/webgpu';
import { Fn, abs, attribute, clamp, cos, dot, float, fwidth, instanceIndex, length, max, mix, normalGeometry, normalLocal, normalWorldGeometry, normalize, positionGeometry, positionWorld, select, smoothstep, storage, texture, uint, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { gMaterial, bias, normalFromMap, glNormal, normalTex } from '../gbuffer.js';
import { DYN_LAYER } from '../lamps.js';
import { F } from '../frame.js';
import { STRIDE } from './world.js';
import { noise3 } from '../build/kit.js';
import { filmAt, hingeOf, koiV, photoV, scaleAt } from './swim.wgsl.js';

/** 自建海水鱼：左右体侧共用一张剪影照片，剪影的暗边在中线合拢，从正面 / 背面看是一道黑缝 → 视线偏离体侧时，中线附近向内取色 */
const PHOTO_GRID = new Set(['angel','clown','mandarin','ytang','btang','idol']);
export const lum = c => dot(c, vec3(0.2126,0.7152,0.0722));
export const store = (a, n) => storage(new StorageBufferAttribute(a, 4), 'vec4', n).toReadOnly();

/** 顶点函数返回 mat3：位置给 positionNode，法线写进 normalLocal（gbuffer 的双面判断读它） */
export const placed = now => Fn(()=>{ const r = now.toVar(); normalLocal.assign(r.element(1)); return r.element(0); })();

export function meshOf(geometry, names, mat, count){
  const g = new InstancedBufferGeometry(); g.index = geometry.index; for(const n of names) g.setAttribute(n, geometry.attributes[n]); g.instanceCount = count;
  g.boundingSphere = new Sphere(new Vector3(0,1,0), 2.6); g.computeBoundingSphere = () => {};
  const m = new Mesh(g, mat); m.name = 'fish'; m.frustumCulled = false; m.layers.set(DYN_LAYER); return m;
}
/** 漫反射 + 镜面反射体合成 albedo / metal */
export const split = (D, S) => { const a = clamp(D.add(S), 0.004, 0.85); return { albedo:a, metal:clamp(lum(S).div(max(lum(a), 1e-3)), 0, 0.92) }; };
export const viewCos = N => abs(dot(N, normalize(F.cam.sub(positionWorld))));

/** @param {any} spec @param {any} m loadFish 的结果 @param {import('./world.js').FishState} state */
export function photoMesh(spec, m, state){
  const inst = store(state.inst, state.cap*STRIDE/4), e = m.swim.env ?? [0.02,-0.08,0.16], len = float(m.swim.length), pt = m.part;
  const A = uniform(new Vector4(m.swim.snout, m.swim.length, m.swim.lambda, m.swim.amp)), E = uniform(new Vector4(e[0], e[1], e[2], m.swim.pect_rest ?? 0)), H = uniform(new Vector4(...hingeOf(m.swim)));
  const det = attribute('_partDetail','vec4'), fin = attribute('_fin','vec3'), run = (half, t, cam) => photoV(positionGeometry, normalGeometry, fin, attribute('_piv','vec3'), det, inst, instanceIndex, uint(half), A, E, H, t, cam, vec3(0));
  const now = run(0, F.time, F.cam), ex = now.element(2), P = varying(vec4(positionGeometry, fin.x)), D = varying(vec4(ex.x, det.y, det.z, ex.y)), part = P.w;
  const isFin = smoothstep(0.5,0.9,part).mul(smoothstep(5.5,5.1,part)), eye = smoothstep(5.4,5.6,part).mul(smoothstep(6.6,6.4,part)), N0 = normalize(normalWorldGeometry), slope = P.xy.div(len);
  // ---- 取色 ----
  let u = uv(), tex;
  if(PHOTO_GRID.has(spec.id)){
    const z = abs(P.z).div(len), head = smoothstep(0.0, 0.24, float(m.swim.snout).sub(P.x).div(len)).oneMinus(), inset = vec2(head.mul(0.030), clamp(P.y.div(len.mul(0.07)), -1, 1).mul(0.034));
    u = u.add(inset.mul(D.x).mul(smoothstep(0.0, 0.055, z).oneMinus()).mul(select(part.lessThanEqual(1).and(z.greaterThan(1e-6)), float(1), float(0))));
  }
  else u = vec2(select(part.lessThan(0.5), u.x.min(0.975), u.x), u.y);                                              // 淡水鱼躯干图最右 2% 是拉花的脏边，会在尾柄箍出一道黑环
  if(m.finMap){ const v = float(m.splitV), b = texture(m.bodyMap, vec2(u.x, u.y.div(v))).bias(bias), f = texture(m.finMap, vec2(u.x, u.y.sub(v).div(v.oneMinus()))).bias(bias); tex = select(part.greaterThan(0.5).and(part.lessThan(5.5)), f, b); }
  else tex = texture(m.bodyMap, u).bias(bias);
  // 透明鳍膜在照片里拍到的是黑底（alpha 0.75 至 0.9）：照搬成不透明就是一片黑鳍。按 alpha 与饱和度认出来，换成浅色的薄散射膜
  const hi = max(max(tex.r, tex.g), tex.b), gray = smoothstep(0.75, 0.35, hi.sub(tex.r.min(tex.g).min(tex.b)).div(hi.add(0.02))), clear = isFin.mul(smoothstep(0.97, 0.80, tex.a)).mul(gray).mul(smoothstep(0.30, 0.05, hi));
  // ---- 覆瓦鳞：以体长为尺度的格子，远处淡出 ----
  const q = vec2(P.x, P.y.mul(1.15)).div(len).mul(Math.max(pt.scaleF, 1)*2.2), fq = length(fwidth(q)), sc = scaleAt(q), on = D.z.mul(isFin.oneMinus()).mul(eye.oneMinus()), lod = smoothstep(0.15, 0.5, fq).oneMinus().mul(on).mul(pt.scaleF>0 ? 1 : 0);
  // ---- 鳍条：沿根部放射 ----
  const ph = abs(slope.y).div(max(abs(slope.x.sub(0.12)).add(0.12), 0.06)).mul((pt.finRibs ?? 42)*0.22), fp = fwidth(ph), rl = smoothstep(0.28, 0.65, fp).oneMinus().mul(isFin), rib = cos(ph.mul(6.2831853)).mul(0.5).add(0.5);
  const nS = normalFromMap(normalize(vec3(sc.xy.mul(-0.035), 1)), q, N0, lod), nF = normalFromMap(normalize(vec3(cos(ph.mul(6.2831853).add(1.5708)).mul(0.16), 0, 1)), vec2(ph, slope.x.mul(12)), N0, rl), N = normalize(mix(nS, nF, isFin));
  // ---- 颜色 ----
  // 琉金每条的花色都不同：照片只留鳞片明暗与鳍条，红白由个体自己的斑图定（白区能染红、红区能翻白）。个体序号取黄金分割 → 相邻两条总是一深一浅，从近乎素红到白底红斑
  const kin = c => {
    const id = varying(float(instanceIndex)), h = id.mul(0.618034).add(0.21).fract(), r = id.mul(0.3819).add(0.63).fract(), b = P.xyz.div(len), low = smoothstep(-0.06, -0.24, b.y);
    const n = noise3(b.mul(vec3(4.3,5.2,4.6)).add(vec3(id.mul(7.31), id.mul(3.17), id.mul(5.3)))).mul(0.74).add(noise3(b.mul(10.5).add(id.mul(2.7).add(5))).mul(0.26));
    const edge = n.add(sc.w.sub(0.5).mul(0.05).mul(lod)).sub(mix(float(0.34), float(0.555), h)).sub(low.mul(0.07)), red = smoothstep(-0.012, 0.016, edge);       // 色块边缘沿鳞片参差；肚皮偏白
    const hue = smoothstep(0.08, 0.32, c.r.sub(c.g)), root = smoothstep(0.02, 0.20, c.r.sub(c.b)), lit = lum(c), shade = mix(float(1), mix(lit.div(0.60), lit.div(0.25), hue), 0.65).clamp(0.5, 1.2);
    const hi = mix(vec3(0.70,0.115,0.016), vec3(0.60,0.046,0.010), r).mul(shade), shiro = vec3(0.74,0.69,0.60).mul(shade), gauze = mix(shiro, hi.mul(1.25), h.oneMinus().mul(0.65));   // 偏红的个体，鳍梢也带红
    return mix(mix(shiro, hi, red), mix(gauze, hi, root.mul(red)), isFin);
  };
  if(spec.id==='gold') tex = vec4(mix(kin(tex.rgb), tex.rgb, eye.max(smoothstep(0.09, 0.03, max(tex.r, tex.g)))), tex.a);
  // 蓝吊：蓝光灯是 450 nm 一带的窄带光，RGB 的蓝通道却是 400–500 nm 的宽带平均，又混进了拍照时的打光，照片反照率在这个波段偏高。只随蓝光强度压低，日光下 F.blue = 0，乘的是 1
  if(spec.id==='btang') tex = vec4(tex.rgb.mul(mix(vec3(1), vec3(1,0.80,0.58), F.blue)), tex.a);
  const slit = clamp(D.y.mul(D.w.mul(0.55).add(0.45)), 0, 1), base = mix(tex.rgb, vec3(0.17,0.185,0.18), clear.mul(0.85)).mul(mix(float(1), float(0.52), slit)).mul(mix(float(1), mix(float(0.94), float(1.03), sc.z), lod)).mul(mix(float(1), mix(float(0.92), float(1.05), rib), rl));
  const nv = viewCos(N), film = mix(vec3(1), filmAt(nv, sc.w.sub(0.5).mul(0.05).mul(lod).add(0.62)).mul(1.5), 0.55).mul(vec3(...pt.iridTint));
  const gu = on.mul(smoothstep(0.02, 0.2, lum(base)).mul(0.6).add(0.4)), S = base.mul(0.30).add(film.mul(pt.irid*0.42).mul(nv.oneMinus().mul(0.6).add(0.55))).mul(gu);
  const skin = split(base.mul(on.mul(0.2).oneMinus()), S), iris = smoothstep(0.06, 0.3, lum(base)), thin = max(tex.a.oneMinus(), clear.mul(0.6));
  const mat = gMaterial({
    position:placed(now), prevPosition:run(4, F.ptime, F.pcam).element(0), normal:N, alpha:tex.a.add(0.22), ao:slit.mul(0.35).oneMinus(), cavity:mix(float(0.5), float(0.2), slit),
    albedo:mix(mix(skin.albedo, clamp(base, 0.004, 0.85), isFin), max(base, vec3(0.03)), eye),                     // 角膜与水的折射率差太小，高光来自晶体与虹膜的反光层：瞳孔留 3% 的反射底
    metal:mix(skin.metal.mul(isFin.oneMinus()), mix(float(0.65), float(0.35), iris), eye),
    rough:mix(mix(mix(float(0.36), float(0.28), sc.z.mul(lod)), mix(float(0.5), float(0.34), rib.mul(rl)), isFin), float(0.07), eye),
    trans:isFin.mul(mix(float(0.66), float(0.42), rib.mul(rl)).add(thin.mul(0.35))),                                // 鳍膜透光，鳍条挡一些
  });
  return { mesh:meshOf(m.geometry, ['position','normal','uv','_fin','_piv','_partDetail'], mat, spec.count), inst };
}

export function koiMesh(spec, m, state){
  const inst = store(state.inst, state.cap*STRIDE/4), pose = store(m.pose, m.pose.length/4), s = m.slots, row = c => [c?.row ?? 0, c?.frames ?? 0];
  const c0 = uniform(new Vector4(...row(s.swim), ...row(s.fast))), c1 = uniform(new Vector4(...row(s.bite), 0, 0));
  const run = half => koiV(positionGeometry, normalGeometry, vec4(attribute('skinIndex')), attribute('skinWeight','vec4'), inst, pose, instanceIndex, uint(half), c0, c1, float(m.nb));
  const now = run(0), side = varying(now.element(2)).z, thin = varying(attribute('aThin','float')), N0 = normalize(normalWorldGeometry), tex = texture(m.map).bias(bias), orm = m.orm ? texture(m.orm).bias(bias) : vec4(1, 0.4, 0, 1);
  const N = m.nor ? normalFromMap(glNormal(normalTex(m.nor, uv())), uv(), N0, float(0.8)) : N0, fin = smoothstep(0.35, 0.85, thin), nv = viewCos(N);
  // 每条锦鲤的斑块不同：低频斑图把一部分红翻成白、一部分白染成红；四条里有一条带墨斑（大正三色）。绯红压深，不再是橙黄
  m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox.getSize(new Vector3()), LL = Math.max(bb.x, bb.y, bb.z), id = varying(float(instanceIndex)), kp = positionGeometry.div(LL).toVarying();
  const n1 = noise3(kp.mul(vec3(4.2)).add(vec3(id.mul(7.3), id.mul(3.9), id.mul(5.7)))).mul(0.72).add(noise3(kp.mul(11).add(id.mul(2.3))).mul(0.28)), hue = smoothstep(0.10, 0.30, tex.r.sub(tex.b)), keep = smoothstep(0.510, 0.535, n1), lit = lum(tex.rgb);
  const shade = mix(lit.div(0.55), lit.div(0.22), hue).clamp(0.45,1.25), hi = vec3(0.50,0.048,0.010).mul(shade), shiro = vec3(0.70,0.66,0.58).mul(shade), belly = smoothstep(-0.75, -0.25, N0.y), mark = keep.mul(belly), ink = smoothstep(0.60, 0.66, noise3(kp.mul(8.5).add(id.mul(4.1).add(11)))).mul(select(id.add(2).mod(4).lessThan(0.5), float(1), float(0)));
  const coat = mix(mix(shiro, hi, mark), vec3(0.022,0.022,0.026), ink.mul(0.94)), dark = smoothstep(0.10, 0.03, max(tex.r, tex.g)), base = mix(coat, tex.rgb, dark.max(fin.mul(0.35))).mul(vec3(1).add(vec3(0.035,0.004,-0.03).mul(side)));
  const S = base.mul(0.22).add(mix(vec3(1), filmAt(nv, float(0.6)).mul(1.5), 0.4).mul(0.035)).mul(fin.oneMinus()), skin = split(base.mul(0.85), S);
  const mat = gMaterial({ position:placed(now), prevPosition:run(4).element(0), normal:N, albedo:mix(skin.albedo, clamp(base, 0.004, 0.85), fin), metal:skin.metal.mul(fin.oneMinus()), rough:clamp(orm.g.mul(0.5).add(0.18), 0.2, 0.7), trans:fin.mul(0.5) });
  return { mesh:meshOf(m.geometry, ['position','normal','uv','skinIndex','skinWeight','aThin'], mat, spec.count), inst };
}
