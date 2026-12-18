/* ================================================================
 * 重做过的鱼的皮肤（规格 F2、F3）：鳞片、鳍条、虹膜、银光全部取自贴图，没有任何公式画的格子或条纹
 *   alb 颜色 + 不透明度   nor 切线法线（v 朝下）   orm = (鳍厚度, 粗糙度, 银色反光层)；眼睛那块的 R 是“是不是虹膜”（0 = 瞳孔）
 * 鳍膜：不透明度小于 1 的地方用逐帧抖动的镂空表示，交给 TAA 抹匀 → 看得见后面的景；透射率另给，逆光时自己亮
 * 银光：鸟嘌呤片层是真镜面，水里几乎只有它还有高光 → 用 F0（金属度）表达，没有自发光
 * ================================================================ */
import { Vector4 } from 'three/webgpu';
import { abs, attribute, min, clamp, cross, dFdx, dFdy, dot, float, fract, instanceIndex, length, max, mix, normalGeometry, normalWorldGeometry, normalize, positionGeometry, positionWorld, screenCoordinate, select, sin, smoothstep, sqrt, texture, uint, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { gMaterial, bias, normalFromMap, normalTex } from '../gbuffer.js';
import { F } from '../frame.js';
import { noise3 } from '../build/kit.js';
import { STRIDE } from './world.js';
import { lum, meshOf, placed, split, store, viewCos } from './skin.js';
import { filmAt, gazeV, photoV } from './swim.wgsl.js';

const ign = p => fract(float(52.9829189).mul(fract(p.dot(vec2(0.06711056, 0.00583715)))));
/** 个体随机数：序号取无理数倍的小数部分，相邻两条总是差得远 */
const draw = (id, k, o) => fract(id.mul(k).add(o));
/** 沿表面的标量场对世界位置的梯度方向（单位向量） */
const along = (f, N) => { const p1 = dFdx(positionWorld), p2 = dFdy(positionWorld), g = cross(p2,N).mul(dFdx(f)).add(cross(N,p1).mul(dFdy(f))).mul(select(dot(p1, cross(p2,N)).lessThan(0), float(-1), float(1))); return g.div(sqrt(max(dot(g,g), 1e-20))); };

/** @param {any} spec @param {any} m realFish 的结果 @param {import('./world.js').FishState} state */
export function realMesh(spec, m, state){
  const K = { shift:0.5, hue:0.1, deep:0.05, silver:1, hen:0, henFat:0, henKeep:0.3, neon:0, buck:1, iris:0.30, irisRough:0.30, ...spec.skin }, w = m.swim, inst = store(state.inst, state.cap*STRIDE/4), size = m.alb.image;
  const A = uniform(new Vector4(w.snout, w.length, w.lambda, w.amp)), E = uniform(new Vector4(...w.env, w.pect_rest)), id = float(instanceIndex);
  // ---- 体形：每条鱼的体高、体宽各有差别（F4.1），枢轴跟着缩放 ----
  const hen = select(draw(id, 0.6180340, 0.05).lessThan(K.hen), float(1), float(0));                              // 雌鱼：没有婚姻色，体形略不同（同一件扫描，只收掉红与蓝绿）
  const fat = draw(id, 0.7548777, 0.13).sub(0.5).mul(2*K.deep).add(hen.mul(K.henFat)), wide = draw(id, 0.5698403, 0.71).sub(0.5).mul(2.6*K.deep), form = vec3(1, fat.add(1), wide.add(1));
  const det = attribute('_detail','vec4'), fin = attribute('_fin','vec3'), piv = attribute('_piv','vec3').mul(vec3(1, wide.add(1), fat.add(1)));
  const run = (half, t, cam) => photoV(positionGeometry.mul(form), normalGeometry, fin, select(fin.x.greaterThan(5.5), vec3(0), piv), det, inst, instanceIndex, uint(half), A, E, t, cam);
  const now = run(0, F.time, F.cam), ex = now.element(2), P = varying(vec4(positionGeometry, fin.x)), look = select(fin.x.greaterThan(5.5), gazeV(piv, inst, instanceIndex, A.y, F.time, F.cam), vec2(0)), D = varying(vec4(look.x, det.y, look.y, ex.y)), el = varying(attribute('_eye','vec3')), part = P.w;
  const isFin = smoothstep(0.5,0.9,part).mul(smoothstep(5.5,5.1,part)), eye = smoothstep(5.4,5.6,part), body = isFin.add(eye).oneMinus(), N0 = normalize(normalWorldGeometry), V = normalize(F.cam.sub(positionWorld));
  // ---- 花纹错动：低频噪声把图案推开几毫米，头部不动（眼、鳃、嘴的位置不能变） ----
  const vid = varying(id), q = P.xyz.mul(5.5).add(vec3(vid.mul(3.71), vid.mul(5.13), vid.mul(1.97))), push = vec2(noise3(q), noise3(q.add(17.3))).sub(0.5).mul(K.shift*0.024*(m.meta.ppl ?? 2400)).mul(smoothstep(0.26, 0.12, P.x)).mul(body);
  // ---- 虹膜在角膜后面：视线斜进去时，看到的是偏开的一点 ----
  const Vn = max(abs(dot(V, N0)), 0.35), slip = vec2(dot(V, along(el.x, N0)), dot(V, along(el.y, N0))).div(Vn).mul(el.z.mul(-0.22)), span = (m.meta.eyeRect ?? [160])[0]/2.24;
  const spot = el.xy.add(slip).sub(sin(D.xz).mul(0.34)), held = spot.mul(clamp(float(0.97).div(max(length(spot), 1e-3)), 0, 1)).sub(el.xy);                            // 取样点不许滑出虹膜
  const u = uv().add(push.add(vec2(held.x, held.y.negate()).mul(span).mul(eye)).div(vec2(size.width, size.height)));
  const tex = texture(m.alb, u).bias(bias), orm = texture(m.orm, u).bias(bias), side = mix(float(1), select(dot(N0, V).lessThan(0), float(-1), float(1)), isFin), N = normalFromMap(normalTex(m.nor, u), u, N0.mul(side), mix(float(1), float(0.8), isFin)).mul(side);      // 鳍是一张面：两侧都让切线基朝着镜头，鳍根“朝上”的那点倾斜才不会在另一侧翻成朝下
  // ---- 颜色：个体的明暗、色调、婚姻色浓淡 ----
  const lit = varying(draw(id, 0.6180340, 0.21)).sub(0.5), tone = varying(draw(id, 0.3819660, 0.63)).sub(0.5), rich = varying(draw(id, 0.2451223, 0.42)), plain = varying(hen).mul(1-K.henKeep), L = lum(tex.rgb);
  const base = max(mix(mix(vec3(L), tex.rgb, rich.mul(0.45).add(0.80).mul(mix(float(K.buck), float(1), plain.mul(1/(1-K.henKeep))))), vec3(1.01,1.0,0.95).mul(L), plain.mul(eye.mul(-0.55).add(1))), 0).mul(lit.mul(0.22).add(1)).mul(vec3(1).add(vec3(1,0.1,-1).mul(tone.mul(K.hue)))).toVar(), slit = clamp(D.y.mul(D.w.mul(0.45).add(0.55)), 0, 1);
  const g = orm.b.mul(K.silver), nv = viewCos(N), tint = sqrt(clamp(base.div(max(lum(base), 0.02)), 0.2, 3)), film = mix(vec3(1), filmAt(nv, orm.g.mul(0.12).add(0.60)).mul(1.5), 0.30);
  let D0 = base.mul(g.mul(0.62).oneMinus()).mul(slit.mul(0.35).oneMinus()), S0 = tint.mul(film).mul(g.mul(nv.oneMinus().mul(0.35).add(0.65)).mul(0.58)), Nn = N, R0 = orm.g;
  if(K.neon){                                                                     // 霓虹线（宝莲灯一类）：成叠的反光片朝上倾，把上方的灯光折向侧面 → 横着看和从上往下看都亮（野外俯拍就是一条亮青线），转身或从下往上看就暗；斜看光程变短，青色转成紫蓝。底下垫着黑色素，几乎没有漫反射
    const nm = smoothstep(0.60, 0.88, tex.b.sub(tex.r).div(max(tex.b, 1e-3))).mul(smoothstep(0.55, 0.85, orm.b)).mul(body), face = clamp(dot(normalize(N0.add(vec3(0,0.75,0))), V).div(0.80), 0, 1), hue = mix(vec3(0.16,0.10,0.78), mix(vec3(0.01,0.22,0.90), vec3(0.00,0.58,0.88), smoothstep(0.70, 0.96, face)), smoothstep(0.25, 0.72, face));
    const lum0 = clamp(L.mul(2.6), 0.15, 1.15).mul(smoothstep(0.12, 0.85, face).mul(0.85).add(0.15));
    D0 = mix(D0, base.mul(0.10), nm); S0 = mix(S0, mix(hue, tex.rgb.mul(1.2), 0.40).mul(lum0).mul(smoothstep(-0.55, 0.05, V.y).mul(0.82).add(0.18)).mul(K.neon*0.28), nm); Nn = normalize(N.add(vec3(0, 0.60, 0).mul(nm).mul(smoothstep(-0.35, 0.15, V.y)))); R0 = mix(R0, float(0.60), nm);
  }
  const skin = split(D0, S0);
  const iris = orm.r, orbit = smoothstep(0.02, 0.45, el.z), ball = split(base.mul(mix(float(0.3), float(0.85), orbit)), mix(vec3(0.020), tint.mul(K.iris), iris).mul(orbit));
  const film1 = orm.r, dither = ign(screenCoordinate.xy.add(F.frame.mul(5.5968)));
  const film0 = select(isFin.greaterThan(0.5), select(tex.a.lessThan(0.06), float(0), max(tex.a, 0.16)), tex.a);          // 太稀的膜在 3×3 邻域里常常一个点都没有，TAA 会把历史裁掉留下网点 → 要么没有，要么不低于 0.16
  const shell = select(part.lessThan(0.5).and(tex.a.lessThan(0.98)).and(dot(N0, V).lessThan(0)), float(0), float(1));       // 尾基淡出的那一小段，不透出对侧的内壁
  const gray = min(F.plain, 1), K0 = gray.oneMinus(), bare = select(F.plain.greaterThan(1.5).and(isFin.greaterThan(0.5)), float(0), float(1));          // 素模：只剩形体，颜色、法线、反光、透光全部拿掉；plain = 2 连鳍也拿掉（F5.1 只比躯干受的光，鳍投在身上的影子另算）
  const mat = gMaterial({
    position:placed(now), prevPosition:run(4, F.ptime, F.pcam).element(0), normal:normalize(mix(Nn, N0.mul(side), gray)),
    film:isFin.greaterThan(0.5).and(tex.a.lessThan(0.98)), alpha:mix(film0.mul(shell).sub(dither).add(0.5), float(1), eye).mul(bare).sub(bare.oneMinus()), shade:mix(film0.sub(ign(screenCoordinate.xy)).add(0.5), float(1), eye).mul(bare).sub(bare.oneMinus()), ao:mix(slit.mul(0.35).oneMinus().mul(mix(float(1), orbit.mul(0.5).add(0.5), eye)), float(1), gray),
    albedo:mix(mix(mix(skin.albedo, clamp(base, 0.004, 0.85), isFin), ball.albedo, eye), vec3(0.18), gray), metal:mix(skin.metal.mul(body), ball.metal, eye).mul(K0),
    rough:mix(mix(R0, mix(float(0.07), float(K.irisRough), iris), eye), float(1), gray), trans:eye.oneMinus().mul(film1.oneMinus().mul(0.75)).mul(K0),                // 躯干的厚度是 1，不透；只有尾柄末端那一小段渐渐变薄，和鳍根的亮度接得上
  });
  return { mesh:meshOf(m.geometry, ['position','normal','uv','_fin','_piv','_detail','_eye'], mat, spec.count), inst };
}
