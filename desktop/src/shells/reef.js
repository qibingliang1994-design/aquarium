/* 海水礁缸：加强顶框（欧式内撑）+ 双灯盘臂架 + 白色烤漆柜；缸内有溢流盒、回水弯管、造浪泵
 * 跨水线的件都在 WY 处断成上下两截：折射按顶点是否在水下判断，一根通到底的棱会被拉斜 */
import { BoxGeometry, BufferGeometry, CatmullRomCurve3, CylinderGeometry, Float32BufferAttribute, PlaneGeometry, SphereGeometry, TorusGeometry, TubeGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, vec3, positionWorld, mix, normalWorldGeometry, normalize, smoothstep, wgslFn } from 'three/tsl';
import { FLOOR_Y, GLASS, HD, HW, HX, HZ, TH, WY } from '../dims.js';
import { F } from '../frame.js';
import { gMaterial } from '../gbuffer.js';
import { LAMP_Y, LAYER } from '../lamps.js';

export const surfaces = ['lacquer_white', 'metal_brushed_dark'];
const PANEL = 1.90, GAP = 1.02, POST_Z = -HD-0.05;                // 两只灯盘的长度与中心距；立柱贴在后玻璃外

/** 灯盘发光面：两排灯珠蓝白相间，漫射罩后面仍看得出颗粒 */
function ledFace(lampCol){
  const p = positionWorld, cell = p.xz.div(0.075).fract().sub(0.5), bead = smoothstep(0.40, 0.12, cell.length()), odd = p.x.div(0.075).floor().add(p.z.div(0.075).floor()).mod(2);
  return gMaterial({ interior:false, rough:float(0.4), albedo:mix(vec3(0.30,0.36,0.50), mix(vec3(1,1,1), vec3(0.42,0.60,1), odd), bead).mul(lampCol.sqrt()), emissive:F.lamp.mul(mix(float(5), float(14), bead)) });
}
function lamps(k, alu){
  const led = ledFace(k.lampCol), L = [], push = m => { L.push(m); return m; };
  for(const s of [-1,1]){
    const x = s*GAP;
    push(k.box(alu, PANEL, 0.062, 0.40, x, LAMP_Y+0.045, 0.02, 0.018));                                                // 灯体
    for(let i=0;i<15;i++) push(k.box(alu, 0.010, 0.026, 0.30, x-PANEL/2+0.20+i*0.107, LAMP_Y+0.074, 0.02, 0.003));      // 背面散热鳍
    for(const z of [-1,1]) push(k.box(alu, PANEL-0.02, 0.016, 0.085, x, LAMP_Y+0.010, 0.02+z*0.155, 0.005));              // 发光面两侧的遮光唇
    const f = push(k.add(new PlaneGeometry(PANEL-0.08,0.225), led, x, LAMP_Y+0.008, 0.02)); f.rotation.x = Math.PI/2;
    // 臂架：夹在后框上的立柱，弯臂伸到灯体正上方，两颗吊点落在灯体上
    const top = LAMP_Y+0.36, curve = new CatmullRomCurve3([[x,TH-0.16,POST_Z],[x,TH+0.2,POST_Z],[x,top-0.12,POST_Z],[x,top-0.02,POST_Z+0.10],[x,top,POST_Z+0.24],[x,top,-0.30],[x,top,0.06]].map(v=>new Vector3(...v)), false, 'catmullrom', 0.25);
    push(k.add(new TubeGeometry(curve, 72, 0.022, 16), alu)); push(k.add(new SphereGeometry(0.0225,16,10), alu, x, top, 0.06));
    push(k.box(alu, 0.15, 0.17, 0.052, x, TH-0.07, -HD-0.048, 0.010)); push(k.box(alu, 0.15, 0.026, 0.17, x, TH+0.048, -HD+0.012, 0.008)); // 夹座：背板 + 压在顶框上的舌
    for(const z of [-0.16,0.04]){ push(k.add(new CylinderGeometry(0.007,0.007,top-LAMP_Y-0.07,10), alu, x, (top+LAMP_Y+0.07)/2, z)); push(k.add(new CylinderGeometry(0.020,0.020,0.034,18), alu, x, LAMP_Y+0.088, z)); push(k.add(new CylinderGeometry(0.028,0.028,0.03,18), alu, x, top, z)); }
  }
  for(const m of L) m.layers.set(LAYER);
}

export function build(k){
  const white = k.surface('lacquer_white', { size:2.4, k:0.2, tint:[1.12,1.13,1.14], rough:0.8 }), whiteV = k.surface('lacquer_white', { grain:'v', size:2.4, k:0.2, tint:[1.12,1.13,1.14], rough:0.8 });
  const alu = k.surface('metal_brushed_dark', { size:1.6, metal:0.3, k:0.8 }), black = k.plain([0.016,0.017,0.019], 0.34);
  k.cabinet({ body:whiteV, top:white, doors:3 });
  // 底框与加强顶框：外圈黑框 + 缸口内侧一圈平撑
  for(const s of [-1,1]){
    k.box(black, HW*2+0.045, 0.085, 0.034, 0, 0.026, s*(HD+0.006), 0.006); k.box(black, 0.034, 0.085, HD*2-0.02, s*(HW+0.006), 0.026, 0, 0.006);
    k.box(black, HW*2+0.06, 0.100, 0.040, 0, TH-0.018, s*(HD+0.010), 0.007); k.box(black, 0.040, 0.100, HD*2-0.02, s*(HW+0.010), TH-0.018, 0, 0.007);
    k.box(black, HX*2, 0.034, 0.17, 0, TH-0.030, s*(HZ-0.085), 0.005); k.box(black, 0.17, 0.034, HZ*2-0.34, s*(HX-0.085), TH-0.030, 0, 0.005);
  }
  // 竖边：超白玻璃切口 + 黑色结构胶
  const cut = gMaterial({ interior:false, albedo:vec3(0.085,0.215,0.185).mul(smoothstep(0,1,positionWorld.y.div(TH)).mul(0.35).add(0.75)), rough:float(0.14), trans:float(0.4) });
  for(const sx of [-1,1]) for(const sz of [-1,1]) k.box(cut, GLASS, TH-0.10, 0.005, sx*(HW-GLASS/2), TH/2-0.02, sz*(HD+0.001), 0.002);
  for(const sx of [-1,1]) for(const sz of [-1,1]) k.box(black, 0.013, TH-0.06, 0.013, sx*(HW-GLASS-0.002), TH/2, sz*(HD-GLASS*0.35), 0.003);
  lamps(k, alu); k.backStrip();
  // 电源线：从灯臂沿后墙垂到柜后
  const cord = new CatmullRomCurve3([[GAP+0.03,LAMP_Y+0.30,POST_Z-0.02],[GAP+0.10,TH+0.1,POST_Z-0.10],[GAP+0.06,1.0,-HD-0.16],[GAP+0.10,FLOOR_Y+1.2,-HD-0.18]].map(v=>new Vector3(...v)));
  k.add(new TubeGeometry(cord, 48, 0.010, 8), black);
}

const at = (g, x, y, z) => g.translate(x,y,z), slab = (w,h,d,x,y,z) => at(new BoxGeometry(w,h,d), x,y,z);
/** 竖直管在水线处断开 */
const pipe = (pts, r, n=40) => new TubeGeometry(new CatmullRomCurve3(pts.map(v=>new Vector3(...v))), n, r, 28);

/** 三维值噪声与梯度（xyz = 梯度，w = 值）。整数散列：毫米级的高频坐标下不出方块 */
const grainN = wgslFn(/* wgsl */`fn grainN( p: vec3f ) -> vec4f {
  let i = vec3i( floor( p ) ); let f = fract( p ); let u = f * f * ( 3.0 - 2.0 * f ); let du = 6.0 * f * ( 1.0 - f ); var h: array<f32, 8>;
  for( var k = 0; k < 8; k++ ){ let q = vec3u( i + vec3i( k & 1, ( k >> 1 ) & 1, ( k >> 2 ) & 1 ) + 4096 ); var n = q.x * 1664525u + q.y * 22695477u + q.z * 1103515245u; n = ( n ^ ( n >> 15u ) ) * 2246822519u; n = ( n ^ ( n >> 13u ) ) * 3266489917u; h[ k ] = f32( ( n ^ ( n >> 16u ) ) & 0xffffu ) / 65535.0; }
  let a = h[0]; let b = h[1] - a; let c = h[2] - a; let d = h[4] - a; let e = h[3] - h[2] - h[1] + a; let g = h[6] - h[4] - h[2] + a; let m = h[5] - h[4] - h[1] + a; let o = h[7] - h[3] - h[5] - h[6] + h[1] + h[2] + h[4] - a;
  return vec4f( du * vec3f( b + e * u.y + m * u.z + o * u.y * u.z, c + g * u.z + e * u.x + o * u.z * u.x, d + m * u.x + g * u.y + o * u.x * u.y ), a + b * u.x + c * u.y + d * u.z + e * u.x * u.y + g * u.y * u.z + m * u.z * u.x + o * u.x * u.y * u.z );
}`);
/** 注塑件：模具电火花纹的细颗粒（约 0.6–1.5 mm）、粗糙度的大块起伏；水下挂薄藻膜，水线上方依次是湿带、断续的细盐渍、落灰的干面。全用程序噪声，不占贴图绑定 */
function moulded(col){
  const p = positionWorld, N0 = normalize(normalWorldGeometry), g1 = grainN(p.mul(400)).toVar(), g2 = grainN(p.mul(172).add(31)).toVar(), gr = g1.w.mul(0.45).add(g2.w.mul(0.55)).toVar();
  const g = g1.xyz.mul(0.5).add(g2.xyz).toVar(), N = normalize(N0.sub(g.sub(N0.mul(g.dot(N0))).mul(0.045)));
  const broad = grainN(p.mul(vec3(5,3.2,5)).add(7)).w.mul(0.6).add(grainN(p.mul(21)).w.mul(0.4)).toVar(), mid = grainN(p.mul(64).add(3)).w.toVar(), h = p.y.sub(WY).toVar(), y = h.add(broad.sub(0.5).mul(0.022)).add(mid.sub(0.5).mul(0.008)).toVar();
  const under = smoothstep(0.003,-0.003,h).toVar(), air = under.oneMinus(), dry = smoothstep(0.012,0.030,y).mul(air).toVar(), wet = dry.oneMinus().mul(air).toVar();
  const film = smoothstep(0.40,0.75,broad.mul(0.7).add(mid.mul(0.3))).mul(0.5).add(smoothstep(-0.30,0,h).mul(0.35)).mul(under), salt = smoothstep(0.012,0.020,y).mul(smoothstep(0.046,0.020,y)).mul(smoothstep(0.50,0.82,mid.mul(0.45).add(gr.mul(0.55)).add(broad.sub(0.5).mul(0.35)))).mul(air).toVar();
  let c = vec3(...col).mul(gr.mul(0.24).add(0.88)).mul(broad.mul(0.50).add(0.75));
  c = mix(c, vec3(0.034,0.034,0.019), film.mul(0.55)); c = c.mul(wet.mul(-0.40).add(1)); c = mix(c, vec3(0.060,0.058,0.054), dry.mul(broad).mul(0.30)); c = mix(c, vec3(0.42,0.43,0.42), salt.mul(0.60));
  const rough = mix(mix(float(0.34).add(broad.mul(0.28)), float(0.12), wet), float(0.44).add(broad.mul(0.26)), dry).add(gr.sub(0.5).mul(0.12)).add(salt.mul(0.30)).clamp(0.08,0.95);
  return gMaterial({ albedo:c, rough, normal:mix(N, N0, wet.mul(0.6)) });
}
/** 鸭嘴：圆管口渐变到扁的圆角矩形，壁有厚度，口里是空的。沿 +y 展开，L 长 @returns {BufferGeometry} */
function duckbill(r0, w, h, L, t=0.005, n=36){
  const P = [], I = [], ring = (y, k, off) => { for(let j=0;j<n;j++){ const a = j/n*Math.PI*2, c = Math.cos(a), s = Math.sin(a), q = 1/(Math.abs(c)**(2+5*k)+Math.abs(s)**(2+5*k))**(1/(2+5*k)); P.push(c*q*(r0+(w-r0)*k-off), y, s*q*(r0+(h-r0)*k-off)); } };
  const S = Array.from({ length:13 },(_,i)=>i/12), ease = v => v*v*(3-2*v); for(const v of S) ring(v*L, ease(v), 0); ring(L+t*0.45, 1, t*0.3); ring(L+t*0.45, 1, t*0.75); for(const v of [1,0.8,0.6,0.35]) ring(v*L, ease(v), t);
  const m = P.length/3/n; for(let i=0;i<m-1;i++) for(let j=0;j<n;j++){ const a = i*n+j, b = i*n+(j+1)%n; I.push(a,a+n,b, b,a+n,b+n); }
  const o = P.length/3; P.push(0,0.35*L,0); for(let j=0;j<n;j++) I.push((m-1)*n+j, o, (m-1)*n+(j+1)%n);
  const g = new BufferGeometry(); g.setAttribute('position', new Float32BufferAttribute(P,3)); g.setIndex(I); g.computeVertexNormals(); return g;
}

/** 缸内固定件（随水体折射）@param {{ add:(geo:any, mat:any, solid?:boolean)=>any }} c */
export function inside({ add }){
  const E = 0.0015, black = moulded([0.0085,0.0090,0.0105]), grey = moulded([0.0165,0.0175,0.0195]);
  // ---- 溢流盒：贴后壁的黑色亚克力盒，前沿是梳齿，水从齿缝漫进去 ----
  const x0 = 1.14, x1 = 1.86, cx = (x0+x1)/2, w = x1-x0, z0 = -HZ+0.004, d = 0.150, zf = z0+d, t = 0.016, bot = 1.36, lip = WY-0.055, top = WY+0.105;
  add(slab(w, lip-bot, d, cx, (lip+bot)/2, z0+d/2), black);
  const wet = [], dry = [], rib = (bw,bd,x,z) => { wet.push(slab(bw, WY-E-lip, bd, x, (WY-E+lip)/2, z)); dry.push(slab(bw, top-WY-E, bd, x, (top+WY+E)/2, z)); };
  for(let i=0, n=26;i<=n;i++) rib(0.0145, t, x0+0.007+(w-0.014)*i/n, zf-t/2);                                          // 梳齿
  for(const x of [x0+t/2, x1-t/2]) for(let i=0;i<5;i++) rib(t, 0.0145, x, z0+0.012+i*0.026);
  dry.push(slab(w+0.012, 0.016, d+0.008, cx, top+0.006, z0+d/2)); add(mergeGeometries(wet), black, false); add(mergeGeometries(dry), black, false);
  // ---- 回水：从后框翻进来的硬管，末端鸭嘴朝前下 ----
  for(const [x,dir] of [[0.80,-1],[-1.98,1]]){
    const z = -HZ+0.055, r = 0.026;
    add(pipe([[x,TH-0.055,z],[x,(TH+WY)/2,z],[x,WY+E,z]], r, 8), grey, false);
    add(pipe([[x,WY-E,z],[x,WY-0.07,z],[x+dir*0.004,WY-0.13,z+0.010],[x+dir*0.020,WY-0.175,z+0.045],[x+dir*0.040,WY-0.20,z+0.095]], r, 24), grey, false);
    const duck = duckbill(0.030, 0.052, 0.017, 0.095).translate(0,-0.045,0).rotateX(Math.PI*0.60).rotateY(dir*0.38); add(at(duck, x+dir*0.055, WY-0.212, z+0.135), grey, false);
    add(at(new TorusGeometry(r+0.006,0.007,8,20).rotateX(Math.PI/2), x, WY-0.06, z), grey, false);
  }
  // ---- 造浪泵：吸在左侧玻璃上，朝水道送水，扁圆泵体 + 放射格栅 ----
  for(const [s,y,z] of [[-1,1.34,-0.46]]){
    const px = s*HX, parts = [], cyl = (r0,r1,h,o) => parts.push(new CylinderGeometry(r0,r1,h,40).rotateZ(s*Math.PI/2).translate(px-s*o,y,z));
    cyl(0.098,0.104,0.024,0.013); cyl(0.070,0.070,0.030,0.038);
    for(const [R,o] of [[0.102,0.060],[0.104,0.080],[0.098,0.100],[0.076,0.118],[0.044,0.126]]) parts.push(new TorusGeometry(R,0.0046,8,44).rotateY(Math.PI/2).translate(px-s*o,y,z));
    for(let i=0;i<20;i++){ const a = i/20*Math.PI*2, c = Math.cos(a), q = Math.sin(a); parts.push(new TubeGeometry(new CatmullRomCurve3([[0.046,0.100],[0.084,0.104],[0.108,0.094],[0.124,0.060],[0.128,0.030]].map(([o,R])=>new Vector3(px-s*o, y+c*R, z+q*R))), 12, 0.0034, 6)); }
    add(mergeGeometries(parts.map(g=>g.index ? g.toNonIndexed() : g).map(g=>{ g.deleteAttribute('uv'); return g; })), black, false);
  }
}
