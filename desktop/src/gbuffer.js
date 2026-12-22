/* ================================================================
 * G-buffer 材质：只写几何与材质属性，光照统一在 lighting.js 里做一次
 *   gAlb  rgba8   sqrt(albedo) · AO
 *   gNor  rgba16f 世界法线 · 粗糙度（已含法线方差的高光防锯齿）
 *   gMat  rgba8   透射率（叶片 1-厚度）· 金属度 / 荧光色相 / 光源种类 · 荧光强度（1/255 留给动态遮挡）· 编号（入射面 ×8 + 镜像面）/ 64，鱼鳍这类逐帧镂空的膜再加 1/255（读编号的地方都取整，不受影响；只有 TAA 认它）
 *   gVel  rg16f   屏幕速度（uv）
 * 缸内物件（interior）按 optics.js 搬到视位置；缸外物件（exterior）走普通投影
 * ================================================================ */
import { NodeMaterial, DoubleSide, FrontSide, Vector2 } from 'three/webgpu';
import {
  Fn, bool, referenceAttribute, normalLocal, transformNormal, float, vec2, vec3, vec4, wgsl, wgslFn, mrt, varying, positionGeometry, positionLocal, positionWorld, modelWorldMatrix,
  normalWorldGeometry, uv, texture, dFdx, dFdy, cross, dot, normalize, sign, max, min, sqrt, select, uniform,
} from 'three/tsl';
import { F } from './frame.js';
import { OPEN } from './dims.js';
import { OPTICS_WGSL } from './optics.js';

export const opticsCode = wgsl(OPTICS_WGSL);
export const warpN = wgslFn('fn warpN( P: vec3f, cam: vec3f, p: f32, m: f32 ) -> vec3f { return warpP( mirrorP( P, m ), cam, p ); }', [opticsCode]);
/** 静物且相机没动：上一帧的视位置就是这一帧的，不必再解一遍 */
const warpPrev = wgslFn('fn warpPrev( P: vec3f, W: vec3f, cam: vec3f, pcam: vec3f, p: f32, m: f32 ) -> vec3f { if( all( cam == pcam ) ){ return W; } return warpP( mirrorP( P, m ), pcam, p ); }', [opticsCode]);
/** 这个片元是不是从当前入射面、当前镜像面看到的：返回 1 保留 */
// 自然水域的岸坡跨着水线：水上的顶点被压平到水面，水下那块的边缘会比水线低一两个像素，多画一点盖住缝
export const keepN = wgslFn(/* wgsl */`fn keepN( W: vec3f, P: vec3f, cam: vec3f, p: f32, m: f32, multi: f32 ) -> f32 {
  if( p < 0.5 ){                                                               // 水线以上那一段：不折射；视线先进了水体就不归它管
    if( P.y < BMAX.y ){ return 0.0; } let v = P - cam; let l = length( v ); let e = entryOf( cam, v / l );
    return select( 1.0, 0.0, e.w > 0.5 && distance( e.xyz, cam ) < l - 0.004 );
  }
  if( any( P < IMIN - 0.004 ) || any( P > IMAX + vec3f( 0.004, ${OPEN ? '0.012' : '0.0'}, 0.004 ) ) ){ return 0.0; }
  if( multi < 0.5 && m < 0.5 ){ return 1.0; }                          // 只有一面能看进去：凸盒内的点必然从这一面出来
  let dir = normalize( W - cam );
  let e = entryOf( cam, dir );
  if( abs( e.w - p ) > 0.5 ){ return 0.0; }
  if( m > 3.5 ){ if( ! exitTwice( e.xyz, refrIn( dir, p ), m ) ){ return 0.0; } }
  else if( m > 0.5 ){ let x = exitOf( e.xyz, refrIn( dir, p ) ); if( abs( x.y - m ) > 0.5 ){ return 0.0; } }
  return 1.0;
}`, [opticsCode]);

/** 缸外物件：视线在到达它之前先进了水体 → 这个像素属于折射像，让位（否则背墙会挡住落在墙后的视位置） */
const keepOut = wgslFn(/* wgsl */`fn keepOut( P: vec3f, cam: vec3f ) -> f32 {
  let v = P - cam; let l = length( v ); let e = entryOf( cam, v / l );
  return select( 1.0, 0.0, e.w > 0.5 && distance( e.xyz, cam ) < l - 0.012 );
}`, [opticsCode]);

/** 世界空间法线贴图：切线基直接由屏幕导数求，镜像 / 双面都自洽 */
export const normalFromMap = Fn(([ n, nUv, N0, k ])=>{
  const p1 = dFdx(positionWorld), p2 = dFdy(positionWorld), t1 = dFdx(nUv), t2 = dFdy(nUv);
  const s = sign(dot(cross(p1,p2), N0)).toVar();
  const a = cross(p2,N0), b = cross(N0,p1);
  const T = a.mul(t1.x).add(b.mul(t2.x)).toVar(), B = a.mul(t1.y).add(b.mul(t2.y)).toVar();
  const inv = s.div(sqrt(max(max(dot(T,T), dot(B,B)), 1e-20)));
  return normalize(T.mul(inv.mul(n.x).mul(k)).add(B.mul(inv.mul(n.y).mul(k))).add(N0.mul(max(n.z,0.05))));
});

/** 法线贴图取样：BC5 只存 xy，z 由单位长度还原 */
export const normalTex = (t, u, b=bias) => { const n = texture(t, u).bias(b).xy.mul(2).sub(1); return vec3(n, sqrt(max(float(1).sub(dot(n,n)), 0.0025))); };
/** glTF 的 v 朝下（flipY=false），贴图绿通道按 OpenGL 朝上：B 轴反号。平铺贴图 flipY=true，不用翻；资产带 vdown 的是按 v 朝下烘的（scripts/check-normals.py 按接缝连续性判定） */
export const glNormal = n => vec3(n.x, n.y.negate(), n.z);
export const bias = uniform(-0.15);       // 纹理 LOD 偏置：TAA 会把它收回来；再负，慢移时砂粒与木纹会闪（见 verify 的 T6.2）

// 水草和软珊瑚的摆动以模型坐标定义。r187 默认先实例化再变形，
// 会让小株也按整米的幅度摆动。主画面和灯光深度都沿用 r180 的顺序。
// 株的落位不随摆动变化，两帧和法线共用同一组实例属性。
const instanceMatrix = referenceAttribute('instanceMatrix','mat4');
const fromInstance = Fn(([p], builder)=>builder.object.isInstancedMesh ? instanceMatrix.mul(p).xyz : p);
export class TankMaterial extends NodeMaterial {
  setupPosition(builder){
    if(!this.positionNode || !builder.object.isInstancedMesh) return super.setupPosition(builder);
    positionLocal.assign(this.positionNode);
    positionLocal.assign(instanceMatrix.mul(positionLocal).xyz);
    if(builder.hasGeometryAttribute('normal')) normalLocal.assign(transformNormal(normalLocal,instanceMatrix));
    return positionLocal;
  }
}

/** 光源种类，写在发光面用不到的金属度通道里。发光面只存与亮度无关的图样（反照率 × emissive），灯色与亮度到着色时再乘；不写种类的（量具底板）图样就是亮度 */
export const SOURCE = { lamp:1, screen:0.5 };
/**
 * @param {object} o
 * @param {boolean} [o.interior]
 * @param {any} o.albedo  vec3 节点（线性）
 * @param {any} [o.alpha] 轮廓
 * @param {any} [o.shade] 投影用的轮廓，缺省同 alpha。alpha 随帧或视角变化时必须另给一个不变的，否则影子逐帧闪
 * @param {any} [o.slick] 布尔节点：裹着黏液的鱼皮，折射率和水几乎一样，水下只有极弱的界面反射
 * @param {any} [o.film] 布尔节点：这里是逐帧抖动的半透明膜，TAA 先取邻域均值再积累
 * @param {any} [o.normal] 世界法线节点；缺省用几何法线
 * @param {any} [o.emissive] 发光图样；source 是它属于哪种光源 @param {'lamp'|'screen'|null} [o.source]
 * @param {any} [o.albOut] albedo 由带副作用的 Fn 求出时，MRT 里改读它写好的变量，避免整段重算
 * @param {(t:any)=>any} [o.sway] 实例变换前的模型空间位移
 * @param {(p:any)=>any} [o.limitSway] 对摆动后的模型顶点施加约束，两帧共用
 */
export function gMaterial({ interior=true, albedo, alpha=null, shade=alpha, normal=null, rough=float(0.6), ao=float(1), cavity=float(0.5),
  trans=float(0), metal=float(0), albOut=null, sway=null, limitSway=p=>p, position=null, prevPosition=null, twoSided=interior, mask=null, film=null, slick=null, emissive=null, source=null, fluor=null, fluorK=1 }){
  const m = new TankMaterial();
  m.lights = false; m.fog = false; m.side = twoSided ? DoubleSide : FrontSide;
  // ---- 顶点 ----
  const bend = (p,t)=>limitSway(p.add(sway(t)));
  if(sway) m.positionNode = bend(positionLocal,F.time);
  if(position) m.positionNode = position;                                  // 自带实例变换的物件（鱼）：直接给世界位置；prevPosition = 同一顶点上一帧的世界位置（含转向、摆尾）
  const Pw = modelWorldMatrix.mul(vec4(positionLocal,1)).xyz;
  // positionLocal 此时已经过本帧摆动和实例变换，上一帧必须从原顶点重算。
  const Pprev = prevPosition ?? (sway ? modelWorldMatrix.mul(vec4(fromInstance(bend(positionGeometry,F.ptime)),1)).xyz : Pw);
  const warped = interior ? warpN(Pw, F.cam, F.pane, F.mirror) : Pw;
  const warpedPrev = interior ? (sway || prevPosition ? warpN(Pprev, F.pcam, F.pane, F.mirror) : warpPrev(Pw, warped, F.cam, F.pcam, F.pane, F.mirror)) : Pprev;
  m.vertexNode = F.vpj.mul(vec4(warped,1));
  const cNow = varying(F.vp.mul(vec4(warped,1))), cPrev = varying(F.pvp.mul(vec4(warpedPrev,1))), vWarp = varying(warped);
  // ---- 片元 ----
  // r187 默认沿用主画面遮罩并翻转投影面。灯下只按稳定轮廓裁切，不套用折射窗口和鱼鳍抖动。
  m.shadowSide = m.side;
  m.maskShadowNode = alpha ? shade.greaterThan(0.5) : bool(true);
  if(alpha){ m.opacityNode = alpha; m.alphaTestNode = float(0.5); }
  m.colorNode = vec4(albedo, 1);
  let keep = interior ? keepN(vWarp, positionWorld, F.cam, F.pane, F.mirror, F.multi).greaterThan(0.5) : keepOut(positionWorld, F.cam).greaterThan(0.5);
  if(mask) keep = keep.and(mask);
  m.maskNode = keep;
  const Ng = normalize(normalWorldGeometry);
  const Nm = (normal ?? Ng).toVar();
  // 双面叶片翻到朝向观察者的一侧
  const facing = twoSided ? Fn(()=>{
    const s = sign(dot(cross(dFdx(vWarp),dFdy(vWarp)), vWarp.sub(F.cam))).mul(sign(dot(cross(dFdx(positionWorld),dFdy(positionWorld)), Ng)));
    const par = select(F.mirror.greaterThan(0.5).and(F.mirror.lessThan(3.5)), float(-1), float(1));        // 翻两次等于没翻
    return select(s.mul(par).greaterThan(0), float(-1), float(1));
  })() : float(1);
  const N = Nm.mul(facing).toVar();
  const dnx = dFdx(N), dny = dFdy(N);
  const r2 = rough.mul(rough).add(min(dot(dnx,dnx).add(dot(dny,dny)).mul(0.5), 0.2));     // 高光防锯齿：像素内法线方差并入粗糙度
  const id0 = interior ? F.pane.mul(8).add(F.mirror).div(64) : float(0), mark = slick ? select(slick, float(-1.2/255), float(0)) : float(0), id = film ? id0.add(select(film, float(1/255), mark)) : id0.add(mark);          // 标识位的余数：+1 鳍膜，−1.2 鱼皮（取 1.2 是因为正面玻璃的编码恰好是 127.5，减 1 会卡在取整边界）。量具 fishgate.film 同一判式
  const ndc = cNow.xy.div(cNow.w).sub(cPrev.xy.div(cPrev.w)).mul(vec2(0.5,-0.5));
  void cavity; const fluorC = fluor ? texture(fluor, uv()).rgb.toVar() : null;
  // 动态几何至少写 1/255，低于荧光判别 0.004。停鱼、草叶也不能进入静物层。
  const strength = fluor ? max(max(fluorC.r,fluorC.g),fluorC.b).mul(fluorK) : 0;
  // 静物显式跳过 1 级，避免 RGBA8 存储时将略高于 1.5 的弱荧光向下取成动态标记。
  const signal = prevPosition || sway ? max(1/255, strength) : fluor ? select(strength.lessThan(1.5/255), 0, max(2/255, strength)) : 0;
  m.mrtNode = mrt({
    gAlb: vec4(sqrt(max(interior && !emissive ? seen(albOut ?? albedo) : albOut ?? albedo, 0)), ao),
    gNor: vec4(N, emissive ? emissive.add(2) : sqrt(r2).clamp(0.02,1)),                     // 自发光只给灯具：w ≥ 2 表示发光面，多出来的是图样
    gMat: vec4(trans, fluor ? hueOf(fluorC) : source ? float(SOURCE[source]) : metal, signal, id),  // b = 荧光强度；有荧光时 g 存色相（珊瑚没有金属度）
    gVel: vec4(ndc, 0, 1),
  });
  return m;
}
/** 底色在当前灯光下的样子：水草灯的窄带红绿蓝让红更红、绿更绿 */
const seen = a => { const c = vec3(a).toVar(); return vec3(...F.see.map(r=>dot(r, c))); };
const hueOf = c => { const mx = max(max(c.r,c.g),c.b), mn = min(min(c.r,c.g),c.b), d = max(mx.sub(mn), 1e-4); return select(mx.equal(c.r), c.g.sub(c.b).div(d), select(mx.equal(c.g), c.b.sub(c.r).div(d).add(2), c.r.sub(c.g).div(d).add(4))).div(6).add(1).fract(); };
// r187 按 MRT 节点 ID 缓存渲染上下文，逐帧创建会让缓存无限增长。
export const gMRT = mrt({ gAlb:vec4(0), gNor:vec4(0), gMat:vec4(0), gVel:vec4(0) });

/** 扫描资产的标准三件套 → 材质参数 */
export function scanned(t, { k=1, tint=vec3(1), uvNode=uv() }={}){
  const alb = texture(t.alb, uvNode).bias(bias), orm = texture(t.orm, uvNode).bias(bias), n0 = normalTex(t.nor, uvNode, bias), n = t.vdown ? n0 : glNormal(n0);
  return { albedo:alb.rgb.mul(tint), alpha:alb.a, rough:orm.g, ao:orm.r, third:orm.b, normal:normalFromMap(n, uvNode, normalize(normalWorldGeometry), float(k)) };
}
export { Vector2 };
