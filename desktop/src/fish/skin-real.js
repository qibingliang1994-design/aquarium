/* ================================================================
 * 重做过的鱼的皮肤（规格 F2、F3）：鳞片、鳍条、虹膜、银光全部取自贴图，没有任何公式画的格子或条纹
 *   alb 颜色 + 不透明度   nor 切线法线（v 朝下）   orm = (鳍厚度, 粗糙度, 银色反光层)；眼睛那块的 R 是“是不是虹膜”（0 = 瞳孔）
 * 鳍膜：旧版逐帧镂空交给 TAA。样板只在阴影中裁切，主画面的膜与透明角膜单独前向混合。
 * 银光：鸟嘌呤片层是真镜面，水里几乎只有它还有高光 → 用 F0（金属度）表达，没有自发光
 * ================================================================ */
import { Vector4 } from 'three/webgpu';
import { abs, attribute, min, clamp, cross, dFdx, dFdy, dot, float, fract, instanceIndex, length, max, mix, normalGeometry, normalWorldGeometry, normalize, positionGeometry, positionWorld, screenCoordinate, select, sin, smoothstep, sqrt, texture, uint, uniform, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { gMaterial, bias, normalFromMap, normalTex } from '../gbuffer.js';
import { F } from '../frame.js';
import { noise3 } from '../build/kit.js';
import { STRIDE } from './world.js';
import { coatGrid } from './check.js';
import { lum, meshOf, placed, split, store, viewCos } from './skin.js';
import { filmAt, gazeV, photoV } from './swim.wgsl.js';

const ign = p => fract(float(52.9829189).mul(fract(p.dot(vec2(0.06711056, 0.00583715)))));
/** 个体随机数：序号取无理数倍的小数部分，相邻两条总是差得远 */
const draw = (id, k, o) => fract(id.mul(k).add(o));
/** 沿表面的标量场对世界位置的梯度方向（单位向量） */
const along = (f, N) => { const p1 = dFdx(positionWorld), p2 = dFdy(positionWorld), g = cross(p2,N).mul(dFdx(f)).add(cross(N,p1).mul(dFdy(f))).mul(select(dot(p1, cross(p2,N)).lessThan(0), float(-1), float(1))); return g.div(sqrt(max(dot(g,g), 1e-20))); };

/** 躯干在图集里的纹素范围。剔除鳍、眼和口须，后三者有独立的小图。 */
export function bodyRect(a){
  const { uv:u, _fin:fin, _detail:det } = a.geometry.attributes, { width:w, height:h } = a.nor.image;
  let x = w, y = h, r = 0, b = 0;
  for(let i=0;i<u.count;i++) if(fin.getX(i)===0 && det.getZ(i)===1){
    const s = Math.round(u.getX(i)*w), t = Math.round(u.getY(i)*h);
    x = Math.min(x,s); r = Math.max(r,s); y = Math.min(y,t); b = Math.max(b,t);
  }
  return [x,y,r-x,b-y];
}

/** 体表图案仅在躯干部错动，眼、鳃、嘴的位置不动。F4.1 量具复用相同的取样坐标。 */
export function patternOffset(P, vid, { shift=0.5 }, a){
  // 独立图集已经为每尾鱼绘制花色。旧版斑纹位移会把肩部鳞列折回自身。
  if(a.meta.studio) return vec2(0);
  const ppl = a.meta.ppl ?? 2400;
  const q = P.xyz.mul(5.5).add(vec3(vid.mul(3.71), vid.mul(5.13), vid.mul(1.97)));
  const delta = vec2(noise3(q), noise3(q.add(17.3))).sub(0.5).mul(shift*0.024*ppl);
  const offset = delta.mul(smoothstep(0.26, 0.12, P.x));
  if(shift<=1) return offset;
  // 大斑纹的位移会超过图集留边，在尾柄和腹中线处平滑归零。
  const [x,y,w,h] = bodyRect(a), t = uv().mul(vec2(a.nor.image.width,a.nor.image.height)).sub(vec2(x,y));
  return offset.mul(smoothstep(vec2(0),vec2(shift*0.024*ppl),min(t,vec2(w,h).sub(t))));
}
/** 按实例选花色格。法线、眼球偏移与步态仍用原始单格 UV。
 * @param {any} a @param {any} u @param {any} i */
export function coatUV(a, u, i){
  if(!a.meta.coats) return u;
  const n = a.meta.coats.length, [cols,rows] = coatGrid(a.meta), k = i.add(0.5).floor().mod(n);
  if(a.meta.coatBodyHeight){
    // 躯干占原图最上方的整行。其下的眼和鳍全部取第一列，法线仍用原 UV。
    const own = u.y.lessThan(a.meta.coatBodyHeight/a.nor.image.height).and(k.greaterThan(0));
    const tile = vec2(k.add(1).div(2).floor(), k.add(1).mod(2).mul(0.5));
    return u.add(select(own,tile,vec2(0))).div(vec2(cols,1));
  }
  return u.add(vec2(k.mod(cols),k.div(cols).floor())).div(vec2(cols,rows));
}
/** @param {any} spec @param {any} m realFish 的结果 @param {import('./world.js').FishState} state */
export function realMesh(spec, m, state){
  const K = { shift:0.5, hue:0.1, deep:0.05, silver:1, iridescence:0.30, darkFins:false, hen:0, henFat:0, henKeep:0.3, neon:0, buck:1, iris:0.30, irisRough:0.30, ...spec.skin }, w = m.swim, inst = store(state.inst, state.cap*STRIDE/4), size = m.nor.image;
  const A = uniform(new Vector4(w.snout, w.length, w.lambda, w.amp)), E = uniform(new Vector4(...w.env, w.pect_rest)), id = float(instanceIndex);
  // ---- 体形：每条鱼的体高、体宽各有差别（F4.1），枢轴跟着缩放 ----
  const hen = select(draw(id, 0.6180340, 0.05).lessThan(K.hen), float(1), float(0));                              // 雌鱼：没有婚姻色，体形略不同（同一件扫描，只收掉红与蓝绿）
  const fat = draw(id, 0.7548777, 0.13).sub(0.5).mul(2*K.deep).add(hen.mul(K.henFat)), wide = draw(id, 0.5698403, 0.71).sub(0.5).mul(2.6*K.deep), form = vec3(1, fat.add(1), wide.add(1));
  const det = attribute('_detail','vec4'), fin = attribute('_fin','vec3'), piv = attribute('_piv','vec3').mul(vec3(1, wide.add(1), fat.add(1)));
  const jaw = state.jaw ? store(state.jaw,state.cap) : null;
  const action = half => jaw ? vec3(spec.id==='angelfish' ? 2 : 1, jaw.element(instanceIndex).element(half/4), m.meta.studio ? 1 : 0) : vec3(0);
  const run = (half, t, cam) => photoV(positionGeometry.mul(form), normalGeometry, fin, select(fin.x.greaterThan(5.5), vec3(0), piv), det, inst, instanceIndex, uint(half), A, E, t, cam, action(half));
  const now = run(0, F.time, F.cam), ex = now.element(2), P = varying(vec4(positionGeometry, fin.x)), look = select(fin.x.greaterThan(5.5), gazeV(piv, inst, instanceIndex, A.y, F.time, F.cam, float(jaw ? 1 : 0)), vec2(0)), D = varying(vec4(look.x, det.y, look.y, ex.y)), el = varying(attribute('_eye','vec3')), part = P.w;
  const isFin = smoothstep(0.5,0.9,part).mul(smoothstep(5.5,5.1,part)), eye = smoothstep(5.4,5.6,part), body = isFin.add(eye).oneMinus(), N0 = normalize(normalWorldGeometry), V = normalize(F.cam.sub(positionWorld));
  const push = patternOffset(P, varying(id), K, m).mul(body);
  // ---- 虹膜在角膜后面：视线斜进去时，看到的是偏开的一点 ----
  const Vn = max(abs(dot(V, N0)), 0.35), slip = vec2(dot(V, along(el.x, N0)), dot(V, along(el.y, N0))).div(Vn).mul(el.z.mul(-0.22)), span = m.meta.studio ? vec2(...m.meta.eyeRect).div(2.24) : (m.meta.eyeRect ?? [160])[0]/2.24;
  // 独立模型有实际下凹的瞳孔，斜视位移已由几何产生。
  const spot = (m.meta.studio ? el.xy : el.xy.add(slip)).sub(sin(D.xz).mul(0.34)), held = spot.mul(clamp(float(0.97).div(max(length(spot), 1e-3)), 0, 1)).sub(el.xy);                            // 取样点不许滑出虹膜
  const u = uv().add(push.add(vec2(held.x, held.y.negate()).mul(span).mul(eye)).div(vec2(size.width, size.height)));
  const coat = coatUV(m, u, varying(id));
  // 远景每像素覆盖多片鳞片，按投影足迹选取颜色与厚度的预滤层。微距保持原有细节。
  // 远处蓝带只有一至两个像素宽。按足迹逐渐改用晶层面积覆盖率，避免硬阈值截断 mip 中的混合样本。
  const distant = m.meta.studio && K.neon ? smoothstep(0.005,0.016,length(dFdx(P.xyz))) : float(0);
  const lod = jaw ? bias.add(smoothstep(2,12,max(length(dFdx(coat)),length(dFdy(coat))).mul(size.width)).mul(0.8).add(distant.mul(0.45).mul(body))) : bias;
  const tex = texture(m.alb, coat).bias(lod), orm = texture(m.orm, coat).bias(lod), side = mix(float(1), select(dot(N0, V).lessThan(0), float(-1), float(1)), isFin), N = normalFromMap(normalTex(m.nor, u), u, N0.mul(side), mix(float(1), float(0.8), isFin)).mul(side);      // 鳍是一张面：两侧都让切线基朝着镜头，鳍根“朝上”的那点倾斜才不会在另一侧翻成朝下
  // ---- 颜色：个体的明暗、色调、婚姻色浓淡 ----
  const lit = varying(draw(id, 0.6180340, 0.21)).sub(0.5), tone = varying(draw(id, 0.3819660, 0.63)).sub(0.5), rich = varying(draw(id, 0.2451223, 0.42)), plain = varying(hen).mul(1-K.henKeep), L = lum(tex.rgb);
  const wild = max(mix(mix(vec3(L), tex.rgb, rich.mul(0.45).add(0.80).mul(mix(float(K.buck), float(1), plain.mul(1/(1-K.henKeep))))), vec3(1.01,1.0,0.95).mul(L), plain.mul(eye.mul(-0.55).add(1))), 0).mul(lit.mul(0.22).add(1)).mul(vec3(1).add(vec3(1,0.1,-1).mul(tone.mul(K.hue)))).toVar();
  // morph：同一群里末尾几条是人工品系（橙色青鳉缺黑色素，只剩黄、红色素）。按原来的明暗重新上色，腹侧的银白留着，眼睛不动
  const strain = K.morph ? varying(select(id.add(0.5).greaterThan(spec.count-K.morph.n), float(1), float(0))).mul(eye.oneMinus()).mul(K.morph.k ?? 0.85) : null;
  const pale = strain ? smoothstep(-0.045, 0.015, P.y).oneMinus().mul(body).mul(0.9).add(isFin.mul(0.45)) : null, base = strain ? mix(wild, mix(vec3(...K.morph.rgb), vec3(0.66,0.58,0.46), pale).mul(sqrt(max(L, 0)).mul(1.5).add(0.22)), strain).toVar() : wild, slit = clamp(D.y.mul(D.w.mul(0.45).add(0.55)), 0, 1);
  // 马夫鱼的深带和黄鳍只留弱反射。银白区的色移随反光层密度增强。
  // 银鳞按鳞片基面决定干涉角，微法线只影响高光方向。
  const angel = spec.id==='angelfish' && m.meta.studio;
  const filmStrength = angel ? smoothstep(0.22,0.68,orm.b).mul(0.78) : K.filmAtSilver ? smoothstep(0,K.filmAtSilver,orm.b).mul(K.iridescence) : K.iridescence;
  // 宝莲灯红色素层遮蔽下层晶片，蓝带保留独立的方向选择性。
  const g = orm.b.mul(K.silver).mul(m.meta.studio && K.neon ? smoothstep(0.25,0.7,orm.b).mul(0.83).add(0.17) : 1), nv = viewCos(angel ? N0 : N), tint = sqrt(clamp(base.div(max(lum(base), 0.02)), 0.2, 3)), film = mix(vec3(1), filmAt(nv, angel ? orm.g.mul(0.08).add(0.51) : orm.g.mul(0.12).add(0.60)).mul(1.5), filmStrength);
  let D0 = base.mul(g.mul(0.62).oneMinus()).mul(slit.mul(0.35).oneMinus()), S0 = tint.mul(film).mul(g.mul(nv.oneMinus().mul(0.35).add(0.65)).mul(0.58)), Nn = N, R0 = orm.g;
  if(K.neon){                                                                     // 霓虹线（宝莲灯一类）：成叠的反光片朝上倾，把上方的灯光折向侧面 → 横着看和从上往下看都亮（野外俯拍就是一条亮青线），转身或从下往上看就暗；斜看光程变短，青色转成紫蓝。底下垫着黑色素，几乎没有漫反射
    const nm = mix(smoothstep(0.60, 0.88, tex.b.sub(tex.r).div(max(tex.b, 1e-3))).mul(smoothstep(0.55, 0.85, orm.b)),clamp(orm.b.sub(0.20).div(0.72),0,1).mul(smoothstep(0.01,0.3,tex.b.sub(tex.r))),distant).mul(body), face = clamp(dot(normalize(N0.add(vec3(0,0.75,0))), V).div(0.80), 0, 1), hue = mix(vec3(0.16,0.10,0.78), mix(vec3(0.01,0.22,0.90), vec3(0.00,0.58,0.88), smoothstep(0.70, 0.96, face)), smoothstep(0.25, 0.72, face));
    const lum0 = clamp(L.mul(2.6), 0.15, 1.15).mul(smoothstep(0.12, m.meta.studio ? 0.58 : 0.85, face).mul(0.85).add(0.15));
    const crystal = m.meta.studio ? mix(vec3(0.032,0.008,1.0),vec3(0.004,0.90,0.84),smoothstep(0.56,0.95,face)) : hue;
    D0 = mix(D0, base.mul(m.meta.studio ? 0.035 : 0.10), nm); S0 = mix(S0, mix(crystal, tex.rgb.mul(1.2), m.meta.studio ? 0.035 : 0.40).mul(lum0).mul(smoothstep(-0.55, 0.05, V.y).mul(0.82).add(0.18)).mul(distant.mul(-0.09).add(m.meta.studio ? 0.55 : 0.28).mul(K.neon)), nm); Nn = normalize(N.add(vec3(0, 0.60, 0).mul(nm).mul(smoothstep(-0.35, 0.15, V.y)))); R0 = mix(R0, float(0.60), nm);
  }
  const skin = split(D0, S0);
  // 瞳孔后方几乎不返光，只留角膜界面的弱反射，虹膜保留各物种的颜色与高光。
  // 远景虹膜只剩数个像素，按瞳孔投影的像素宽度积分内环，避免细纹与高光穿透暗腔。
  const radius = length(spot), pixel = max(length(dFdx(spot)),length(dFdy(spot)));
  const width = clamp(pixel.mul(0.65),0.016,0.46);
  const pupilRadius = float(K.neon ? 0.53 : 0.556);
  const iris = m.meta.studio && (K.neon || spec.id==='clown') ? smoothstep(pupilRadius.sub(width),pupilRadius.add(width),radius) : orm.r, orbit = smoothstep(0.02, 0.45, el.z), ball = split(base.mul(mix(float(0.3), float(0.85), orbit)).mul(mix(float(0.22), float(1), iris)), mix(vec3(0.004), tint.mul(m.meta.studio && K.neon ? 0.15 : K.iris), iris).mul(orbit));
  // 红鼻尾斑、熊猫鼠背斑会吸光。膜和鳍条本身的覆盖率至多 0.50，超过的部分来自色素。
  // 只在深色斑块上抑制透光，白斑和透明鳍条仍按厚度通道着色。
  const film1 = K.darkFins ? mix(orm.r, float(1), isFin.mul(smoothstep(0.50, 0.95, tex.a)).mul(smoothstep(0.04, 0.14, L).oneMinus())) : orm.r;
  const dither = ign(screenCoordinate.xy.add(F.frame.mul(5.5968)));
  const dense = tex.a.add(tex.a.oneMinus().mul(smoothstep(0.80, 0.92, tex.a)));          // 快实心的鳍要隔二十来帧才露一次洞，累积抹不平，会留下规则的亮点 → 0.8 以上平滑收成实心
  const film0 = select(isFin.greaterThan(0.5), select(tex.a.lessThan(0.06), float(0), max(dense, 0.16)), tex.a);          // 太稀的膜在 3×3 邻域里常常一个点都没有，TAA 会把历史裁掉留下网点 → 要么没有，要么不低于 0.16
  const shell = select(part.lessThan(0.5).and(tex.a.lessThan(0.98)).and(dot(N0, V).lessThan(0)), float(0), float(1));       // 尾基淡出的那一小段，不透出对侧的内壁
  const bareFin = isFin.mul(smoothstep(0.03, 0.10, orm.b).oneMinus());          // 尾鳍根裹着尾柄的皮，带银光的那段按躯干着色；鳍膜的银光层是 0
  const gray = min(F.plain, 1), K0 = gray.oneMinus(), bare = select(F.plain.greaterThan(1.5).and(isFin.greaterThan(0.5)), float(0), float(1));          // 素模：只剩形体，颜色、法线、反光、透光全部拿掉；plain = 2 连鳍也拿掉（F5.1 只比躯干受的光，鳍投在身上的影子另算）
  const cavity = varying(det.z).lessThan(0);
  const surface = mix(mix(skin.albedo, clamp(base, 0.004, 0.85), bareFin), ball.albedo, eye);
  // 远处的一个像素跨越多片微鳞。把无法分辨的窄反射瓣展宽，保留其积分能量。
  if(jaw){
    const footprint = max(length(dFdx(P.xyz)),length(dFdy(P.xyz)));
    const area = smoothstep(0.003,0.018,footprint).mul(body);
    R0 = sqrt(R0.mul(R0).add(area.mul(m.meta.studio ? 0.22 : 0.16)));
    Nn = normalize(mix(Nn,N0,area.mul(m.meta.studio ? 0.38 : 0.18)));
    if(m.meta.studio && K.neon){
      const unresolved = distant.mul(body);
      Nn = normalize(mix(Nn,N0,unresolved.mul(0.85)));
      R0 = sqrt(R0.mul(R0).add(unresolved.mul(0.33)));
    }
  }
  // 瞳孔是通向暗腔的开口。只让外层角膜返光，开口本身没有第二层介质高光。
  const pupil = jaw ? eye.mul(smoothstep(0.02,0.5,iris).oneMinus()) : float(0);
  const live = jaw ? select(cavity, vec3(0.014,0.003,0.004), surface.mul(pupil.oneMinus())) : surface;
  // RGBA8 的透射通道给样板保留一个编码级。厚组织即使完全遮光也不会跳回旧鱼皮分支。
  const transmission = jaw ? film1.oneMinus().mul(spec.id==='cardinal' ? 0.34 : 0.12).add(1/255) : film1.oneMinus().mul(0.75);
  const mat = gMaterial({
    position:placed(now), prevPosition:run(4, F.ptime, F.pcam).element(0), normal:normalize(mix(Nn, N0.mul(side), gray)),
    film:jaw ? null : isFin.greaterThan(0.5).and(tex.a.lessThan(0.98)), slick:eye.lessThan(0.5), alpha:jaw ? mix(tex.a,float(1),eye) : mix(film0.mul(shell).sub(dither).add(0.5), float(1), eye).mul(bare).sub(bare.oneMinus()), shade:jaw ? select(varying(det.w).lessThan(0),float(0),tex.a.mul(bare)) : mix(film0.sub(ign(screenCoordinate.xy)).add(0.5), float(1), eye).mul(bare).sub(bare.oneMinus()), ao:mix(pupil.oneMinus().mul(slit.mul(0.35).oneMinus().mul(mix(float(1), orbit.mul(0.5).add(0.5), eye))), float(1), gray),
    albedo:mix(live, vec3(0.18), gray), metal:mix(skin.metal.mul(bareFin.oneMinus()), jaw ? ball.metal.mul(iris) : ball.metal, eye).mul(K0),
    rough:mix(mix(R0, mix(float(jaw ? 0.48 : 0.07), float(K.irisRough), iris), eye), float(1), gray), trans:eye.oneMinus().mul(transmission).mul(K0),
  });
  const mesh = meshOf(m.geometry, ['position','normal','uv','_fin','_piv','_detail','_eye'], mat, spec.count);
  if(jaw){
    mesh.opaque = m.meta.slice;
    // 仅近端肌鞘覆盖的鳍条和皮肤融合。沿图集的鳍条方向逐渐减小过渡距离。
    const caudal = abs(part.sub(3)).lessThan(0.5);
    const rootDepth = m.meta.studio ? varying(inst.element(instanceIndex.mul(8)).w).mul(select(caudal,0.004,0.012)).mul(smoothstep(0.79,0.91,uv().y).oneMinus()).mul(isFin) : float(0);
    // 小丑鱼的两面尾鞘各分一半光学厚度，另两种鱼的尾膜只有一个双面曲面。
    const tetra = spec.id==='cardinal' && m.meta.studio;
    let tintFin = base, filmAlpha = tex.a;
    if(tetra || angel){
      const t = clamp(uv().y.mul(2048).sub(1528).div(496),0,1);
      // 从尾骨末端沿体轴量距离，避免短鳍条先褪色而露出截面。
      const reach = P.x.negate().add(0.5).div(m.meta.sl).sub(1).sub(orm.r.mul(0.03));
      const root = smoothstep(0.015,angel ? 0.135 : 0.103,reach).oneMinus();
      if(tetra){
        tintFin = select(caudal,mix(base.mul(0.72),vec3(0.46,0.019,0.012),root),base.mul(0.72));
        filmAlpha = tex.a.mul(0.86);
      }else{
        // 背、臀鳍沿展向延续本尾鱼的色带。胸鳍根部透出鳃盖本色。
        const s = clamp(P.x.negate().add(0.5).div(m.meta.sl).sub(t.mul(0.18)),0,1);
        const border = vec2(s.mul(3900).add(48).div(4096),select(part.lessThan(1.5),32/2048,752/2048));
        const ink = smoothstep(0.018,0.18,lum(texture(m.alb,coatUV(m,border,varying(id))).rgb)).oneMinus()
          .mul(smoothstep(0.08,0.88,t).oneMinus()).mul(select(part.lessThan(2.5),1,0));
        const pec = abs(part.sub(4)).lessThan(0.5);
        tintFin = select(caudal,mix(base,vec3(0.014,0.012,0.010),root),base.mul(ink.mul(0.92).oneMinus()).mul(select(pec,0.62,1)));
        // 尾鳍承力条的截面比背、臀鳍更厚，保持条间薄膜的透光率。
        const ray = smoothstep(0.19,0.43,tex.a).mul(smoothstep(0.11,0.32,orm.r));
        filmAlpha = select(caudal,mix(tex.a,float(1),ray.mul(0.35)),mix(tex.a,float(0.88),ink).mul(select(pec,0.39,1)));
      }
      filmAlpha = select(caudal,mix(filmAlpha,float(0.992),root),filmAlpha);
    }else if(m.meta.studio){
      const root = smoothstep(0.5-m.meta.sl-0.125,0.5-m.meta.sl-0.054,P.x).mul(smoothstep(0.86,0.948,uv().y).oneMinus());
      filmAlpha = select(caudal,sqrt(tex.a.oneMinus().mul(root.oneMinus())).oneMinus(),tex.a);
    }
    mesh.forward = { position:placed(now), rootDepth, color:mix(m.meta.studio ? tintFin : base.mul(smoothstep(0.55,1,tex.a).mul(0.61).oneMinus()),vec3(0.18),gray), alpha:filmAlpha.mul(bare), thickness:m.meta.studio ? orm.r : float(0), eye, normal:normalize(mix(N,N0,gray)) };
  }
  mesh.fishPart = part;            // 标签复用 P.w，避免再传一次 _fin 超过 WebGPU 的 16 个插值槽
  mesh.fishSilver = orm.b;          // 调试标签复用实际采样的反光层，避免拿调色后的金属度猜
  const at = m.geometry.attributes.position; let far = 0; for(let i=0;i<at.count;i++) far = Math.max(far, Math.hypot(at.getX(i), at.getY(i), at.getZ(i)));
  /** 逐条剔除用（images.js）：实例数据、步长、条数、模型半径，留两成给摆尾与张鳍 */ mesh.swarm = { a:state.inst, stride:STRIDE, n:spec.count, R:far*1.2 };
  return { mesh, inst, jaw };
}
