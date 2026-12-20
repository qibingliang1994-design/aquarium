/* ADA 自然水景缸：超白无框玻璃 + 细硅胶 + 背光磨砂屏 + 三盏方形吊灯 + 白蜡木柜 + 一对玻璃出入水管
 * 缸外越简洁越好，玻璃管是唯一露在外面的器材。水上一截在 build 里（到水面自动让位），
 * 浸水一截在 inside 里随水体折射，两截在 WY 处断开 */
import { CatmullRomCurve3, CylinderGeometry, LatheGeometry, PlaneGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { dot, float, mix, normalWorldGeometry, normalize, positionWorld, screenCoordinate, smoothstep, vec2, vec3, fract } from 'three/tsl';
import { HW, HD, TH, WY, GLASS, HX, HZ } from '../dims.js';
import { F } from '../frame.js';
import { gMaterial } from '../gbuffer.js';
import { LAMP_Y, LAYER } from '../lamps.js';

export const surfaces = ['wood_ash', 'metal_brushed_silver'];

/** 低铁玻璃的切口：侧看是一程很长的玻璃，所以只有切口发青。越往下、越靠里越深，抛光面很亮 */
function glassEdges(k){
  const cut = (dark=1) => gMaterial({ interior:false, albedo:vec3(0.105,0.270,0.225).mul(smoothstep(0, 1, positionWorld.y.div(TH).clamp(0,1)).mul(0.35).add(0.70)).mul(dark), rough:float(0.10), trans:float(0.55) });
  const top = cut(), side = cut(0.72), sil = k.plain([0.50,0.56,0.55], 0.32, { trans:float(0.45) }), t = 0.014;
  for(const s of [-1,1]){ k.box(top, HW*2, t, GLASS, 0, TH-t/2, s*(HD-GLASS/2), 0.0045); k.box(top, GLASS, t, HD*2-GLASS*2-0.002, s*(HW-GLASS/2), TH-t/2, 0, 0.0045); }       // 顶边：四条抛光切口，两侧倒 1 mm 角
  // 竖边：前后玻璃盖住侧玻璃，露在外侧的是前后两片的切口；正面隔着玻璃只看得到侧玻璃端头和一道硅胶
  for(const sx of [-1,1]) for(const sz of [-1,1]){
    k.box(side, 0.004, TH-t, GLASS-0.004, sx*HW, (TH-t)/2, sz*(HD-GLASS/2), 0.0015);
    k.box(side, GLASS*0.42, TH-t, 0.003, sx*(HW-GLASS*0.21), (TH-t)/2, sz*HD, 0.001);
    k.box(sil, 0.008, TH-WY-t, 0.008, sx*(HX-0.003), (TH+WY-t)/2, sz*(HZ-0.003), 0.0035);
  }
  for(const s of [-1,1]){ k.box(side, HW*2, 0.010, 0.003, 0, 0.005, s*HD, 0.001); k.box(side, 0.003, 0.010, HD*2, s*HW, 0.005, 0, 0.001); }                              // 底边露出的一线
  k.box(k.plain([0.030,0.031,0.033], 0.95), HW*2-0.02, 0.021, HD*2-0.02, 0, -0.0105, 0, 0.004);                                                                          // 缸底发泡垫
}

/** 背光屏：贴在后玻璃外的薄灯箱，银色铝框，正面的发光磨砂板由缸内背板和 backStrip 画出 */
function lightBox(k, alu){
  const z = -HD-0.040, d = 0.060, e = 0.022;
  k.box(k.plain([0.62,0.62,0.60], 0.7), HW*2-0.01, TH-0.01, 0.020, 0, TH/2, z-d/2+0.012, 0.004);
  for(const s of [-1,1]) k.box(alu, e, TH+0.012, d, s*(HW-e/2), (TH+0.012)/2, z, 0.004);
  k.box(alu, HW*2, e, d, 0, TH+0.012-e/2, z, 0.004);
}

/** 三盏方形吊灯：铝壳、内凹的灯珠面、下沿裙边、钢丝与一根电源线吊到天花 */
function pendants(k, alu){
  const W = 1.14, D = 0.66, H = 0.085, led = gMaterial({ interior:false, albedo:vec3(1), rough:float(0.4), emissive:float(14), source:'lamp' });
  const dark = k.plain([0.030,0.031,0.033], 0.55), steel = k.plain([0.42,0.42,0.43], 0.30, { metal:float(0.9) }), wire = new CylinderGeometry(0.0032,0.0032,10,6), cord = new CylinderGeometry(0.0075,0.0075,10,8), nut = new CylinderGeometry(0.016,0.018,0.045,16), L = [], y0 = LAMP_Y+0.010;
  for(const x of [-1.38,0,1.38]){
    L.push(k.box(alu, W, H, D, x, y0+H/2, 0.02, 0.016), k.box(dark, W-0.05, 0.006, D-0.05, x, y0-0.001, 0.02, 0.002), k.box(alu, 0.30, 0.040, 0.24, x, y0+H+0.018, 0.02, 0.010));
    const p = k.add(new PlaneGeometry(W-0.10,0.22), led, x, LAMP_Y+0.004, 0.02); p.rotation.x = Math.PI/2; L.push(p);
    for(const s of [-1,1]){ L.push(k.box(alu, W, 0.026, 0.014, x, y0-0.008, 0.02+s*(D/2-0.007), 0.004), k.box(alu, 0.014, 0.026, D-0.028, x+s*(W/2-0.007), y0-0.008, 0.02, 0.004)); }
    for(const s of [-1,1]) L.push(k.add(nut, steel, x+s*(W/2-0.11), y0+H+0.020, 0.02), k.add(wire, steel, x+s*(W/2-0.11), y0+H+5.02, 0.02));
    L.push(k.add(cord, dark, x, y0+H+5.03, 0.02));
  }
  for(const m of L) m.layers.set(LAYER);
}

/** 管壁只在掠射处看得见：延迟管线没有透明通道，用轮廓遮罩留出管壁与高光，中间透出后面的东西 */
function glassMat(interior=false){
  const V = normalize(F.cam.sub(positionWorld)), N = normalize(normalWorldGeometry), nv = dot(N,V).abs(), n = fract(dot(screenCoordinate.xy.add(vec2(5.588238,5.588238).mul(F.frame.mod(64))), vec2(0.06711056,0.00583715))).mul(52.9829189).fract();
  // 竖管上一条窄高光：柱面把侧上方的灯面压成一道亮线
  const h = normalize(normalize(V.xz).add(vec2(0.62,0.30))), line = smoothstep(0.975, 0.992, dot(normalize(N.xz.add(1e-4)), h)).mul(smoothstep(0.35, 0.05, N.y.abs()));
  return gMaterial({ interior, albedo:mix(vec3(0.085,0.145,0.130), vec3(0.50,0.56,0.55), line), rough:float(0.06), trans:float(0.5), mask:smoothstep(0.86, 0.50, nv).max(line.mul(0.75)).greaterThan(n.mul(0.9).add(0.05)) });
}
/** 出入水管挂在左右侧玻璃靠后处：缸外软管 → 竖管 → 翻过缸沿 → 入水 */
function pipes(k){
  const glass = glassMat(), hose = k.plain([0.235,0.275,0.265], 0.28, { trans:float(0.35) }), cup = k.plain([0.40,0.45,0.44], 0.28, { trans:float(0.6) }), rubber = k.plain([0.035,0.035,0.037], 0.7), r = 0.025, z = -0.56, L = [];
  for(const s of [-1,1]){
    const X = v => s*v, a = HW+0.040, b = HX-0.040, m = (a+b)/2, R = (a-b)/2, top = TH+0.050, pt = (x,y,q=z) => new Vector3(X(x),y,q), arc = Array.from({ length:9 }, (_,i)=>{ const t = i/8*Math.PI; return pt(m+Math.cos(t)*R, top+Math.sin(t)*R); });
    const tube = (P, rr, mat, seg=48) => { const q = k.add(new TubeGeometry(new CatmullRomCurve3(P, false, 'centripetal'), seg, rr, 20), mat); L.push(q); return q; };
    tube([pt(a,1.42), pt(a,1.70), pt(a,2.0), ...arc, pt(b,2.0), pt(b,WY)], r, glass, 96);                                      // 正好停在水面，往下由 inside 接着画
    const ring = k.add(new TorusGeometry(r, 0.0045, 10, 24), glass, X(a), 1.42, z); ring.rotation.x = Math.PI/2; L.push(ring);                                      // 管口熔圆的一圈
    // 软管套住管口约 2 cm，顺势垂下，从柜侧的孔进柜
    L.push(k.add(new LatheGeometry([[0.0325,0.0],[0.0325,0.094],[0.0300,0.100],[0.0262,0.100]].map(p=>new Vector2(...p)), 24), hose, X(a), 1.40, z));
    tube([pt(a,1.44), pt(a+0.004,1.0), pt(a+0.030,0.40,z+0.015), pt(a+0.034,-0.10,z+0.03), pt(a+0.016,-0.42,z+0.05), pt(a-0.060,-0.60,z+0.06), pt(a-0.16,-0.63,z+0.06)], 0.0315, hose, 80);
    const g = k.add(new TorusGeometry(0.046, 0.013, 12, 32), rubber, X(HW+0.008), -0.612, z+0.06); g.rotation.y = Math.PI/2; L.push(g);
    for(const y of [1.62,2.02]){ const c = k.add(new CylinderGeometry(0.012,0.030,0.014,24), cup, X(HW+0.008), y, z), d = k.add(new TorusGeometry(r+0.002, 0.0035, 8, 24), cup, X(a), y, z); c.rotation.z = -s*Math.PI/2; d.rotation.x = Math.PI/2; L.push(c, d); }      // 小吸盘 + 管箍
  }
  for(const m of L) m.layers.set(LAYER);                             // 玻璃管不投实影
}

export function build(k){
  const o = { size:2.6, tint:[1.30,1.32,1.22], rough:1.05 }, alu = k.surface('metal_brushed_silver', { size:1.4, metal:0.50, tint:[0.98,0.98,0.99], k:0.6 });
  k.cabinet({ body:k.surface('wood_ash', { grain:'v', ...o }), top:k.surface('wood_ash', o), doors:3, over:0.010, kick:0.16 });
  glassEdges(k); lightBox(k, alu); pendants(k, alu); pipes(k); k.backStrip();
}

/** 浸水那截：左侧进水管直插到底床上方，末端一段开缝的滤头；右侧出水管在水面下转向前方，喇叭口放开 */
export function inside({ def, add }){
  const x = HX-0.040, z = -0.56, r = 0.025, y1 = WY-0.0002, bed = def.bed.height(-x, z, 0), glass = glassMat(true), wet = [], V = P => P.map(p=>new Vector3(...p));
  const tube = (P, n) => wet.push(new TubeGeometry(new CatmullRomCurve3(V(P), false, 'centripetal'), n, r, 20)), ring = (R, t, X, Y) => new TorusGeometry(R, t, 8, 28).rotateX(Math.PI/2).translate(X, Y, z);
  // 进水：滤头是一圈竖缝，两端收成圆环，底部封圆
  const y0 = Math.max(bed+0.20, 0.62), h = 0.20; tube([[-x,y1,z],[-x,(y1+y0+h)/2,z],[-x,y0+h,z]], 24);
  for(let i=0;i<14;i++){ const a = i/14*Math.PI*2; wet.push(new CylinderGeometry(0.0030,0.0030,h,6).translate(-x+Math.cos(a)*r, y0+h/2, z+Math.sin(a)*r)); }
  wet.push(ring(r,0.0045,-x,y0+h), ring(r,0.0035,-x,y0+h/2), ring(r,0.0045,-x,y0), new LatheGeometry([[0.001,-0.022],[0.014,-0.018],[0.023,-0.007],[r,0]].map(p=>new Vector2(...p)), 24).translate(-x,y0,z));
  // 出水：弯管 + 百合喇叭口，口沿朝前、略向上
  const c = WY-0.20; tube([[x,y1,z],[x,c+0.08,z],[x,c+0.030,z+0.008],[x,c+0.006,z+0.034],[x,c,z+0.075]], 40);
  wet.push(new LatheGeometry([[r,0],[0.027,0.020],[0.032,0.045],[0.0385,0.070],[0.0375,0.072]].map(p=>new Vector2(...p)), 32).rotateX(Math.PI/2).translate(x, c, z+0.073));
  add(mergeGeometries(wet.map(g=>g.toNonIndexed())), glass, false);
}
