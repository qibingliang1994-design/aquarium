/* ================================================================
 * 平铺材质的取样：世界平面投影；底床用随机六边形拼贴（Heitz / Mikkelsen 的 hex-tiling）去掉平铺周期
 * ================================================================ */
import { If, texture, vec2, vec3, vec4, float, fract, sin, cos, dot, pow, max, sqrt, exp2, dFdx, dFdy, normalWorldGeometry, normalize, wgslFn } from 'three/tsl';
import { normalFromMap, normalTex, bias } from './gbuffer.js';

/** @param {any} s loadSurface 的结果 @param {any} st 平面坐标（场景单位）@param {number} size 一张贴图覆盖多少单位 */
export function planar(s, st, size, k=1){
  const q = st.div(size), alb = texture(s.alb, q).bias(bias).rgb, orm = texture(s.orm, q).bias(bias), n = normalTex(s.nor, q);
  return { albedo:alb, rough:orm.g, ao:orm.r, cavity:orm.b, normal:normalFromMap(n, q, normalize(normalWorldGeometry), float(k)) };
}
const hexN = wgslFn(/* wgsl */`fn hexGrid( p: vec2f, which: f32 ) -> vec4f {
  let s = vec2f( p.x - 0.57735 * p.y, 1.1547 * p.y ); let b = floor( s ); let f = fract( s ); let t = 1.0 - f.x - f.y; let up = step( 0.0, -t );
  let w1 = abs( t ); let w2 = abs( up - f.y ); let w3 = abs( up - f.x );
  var v = b + vec2f( up ); var w = w1;
  if( which > 0.5 && which < 1.5 ){ v = b + vec2f( up, 1.0 - up ); w = w2; } if( which > 1.5 ){ v = b + vec2f( 1.0 - up, up ); w = w3; }
  return vec4f( v, w, 0.0 );
}`);
/**
 * 三个六边形格各取一次（随机平移 + 旋转），按权重与高度混合，图案没有周期。
 * 权重接近 0 的格直接跳过；梯度显式给出，所以能放在分支里，格边也不会因导数跳变出现接缝
 * @param {any} on 布尔节点：整块不需要时（例如砂路权重为 0）一次都不取
 */
export function hexTiled(s, st, size, { cells=2.6, sharp=2, on=null }={}){
  const alb = vec3(0.1).toVar(), orm = vec4(1,0.8,0.5,1).toVar(), hgt = float(0.5).toVar(), nn = vec3(0,0,1).toVar();
  const q = st.div(size).toVar(), g = q.mul(cells), k = exp2(bias), dx = dFdx(q).mul(k).toVar(), dy = dFdy(q).mul(k).toVar();
  const body = () => {
    const A = vec3(0).toVar(), O = vec4(0).toVar(), H = float(0).toVar(), N = vec3(0).toVar(), W = float(0).toVar();
    for(let i=0;i<3;i++){
      const h = hexN(g, float(i)).toVar();
      If(h.z.greaterThan(0.06), ()=>{
        const r = fract(sin(vec2(dot(h.xy, vec2(127.1,311.7)), dot(h.xy, vec2(269.5,183.3)))).mul(43758.5453)).toVar(), a = r.x.mul(6.2832), ca = cos(a).toVar(), sa = sin(a).toVar();
        const o = q.sub(vec2(h.x.add(h.y.mul(0.5)), h.y.mul(0.866)).div(cells)), rot = v => vec2(v.x.mul(ca).sub(v.y.mul(sa)), v.x.mul(sa).add(v.y.mul(ca)));
        const u = rot(o).add(r).toVar(), gx = rot(dx).toVar(), gy = rot(dy).toVar();
        const hg = texture(s.hgt, u).grad(gx,gy).r.toVar(), n = texture(s.nor, u).grad(gx,gy).xy.mul(2).sub(1).toVar();
        const w = pow(pow(h.z.sub(0.06), 1.5).mul(pow(hg.add(0.12), 1.4)), float(sharp)).add(1e-7).toVar();
        A.addAssign(texture(s.alb,u).grad(gx,gy).rgb.mul(w)); O.addAssign(texture(s.orm,u).grad(gx,gy).mul(w)); H.addAssign(hg.mul(w)); W.addAssign(w);
        N.addAssign(vec3(n.x.mul(ca).add(n.y.mul(sa)), n.y.mul(ca).sub(n.x.mul(sa)), sqrt(max(float(1).sub(dot(n,n)), 0.0025))).mul(w));
      });
    }
    alb.assign(A.div(W)); orm.assign(O.div(W)); hgt.assign(H.div(W)); nn.assign(N.div(W));
  };
  if(on) If(on, body); else body();
  return { albedo:alb, orm, height:hgt, n:nn };
}
