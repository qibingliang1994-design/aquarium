/* ================================================================
 * 全屏 pass 的 WGSL 主体。光照只做一次（延迟着色），叶片重叠再多也不重复算 PCSS
 * ================================================================ */
import { wgsl, wgslFn } from 'three/tsl';
import { EYE, GLOW, UNIT_M, HW, HD, WY, HX, HZ, TH, FLOOR_Y, OPEN, SKIRT, WALL_Z } from './dims.js';
import { EFF_Y, FOV, LAMPS, LAMP_Y, LAMP_Z, SEG, ZONE_X } from './lamps.js';
import { NO_BACK, NO_EDGE, foamOver, skyRoom, sunFace } from './nature/shade.wgsl.js';
import { SUN } from './nature/sun.js';
import { FLUOR, giCodeRead } from './gi.js';
import { SCENE } from './scenes/index.js';
import { panelsOf } from './shells/panels.js';
import { coc } from './dof.js';
import { FISH_V2 } from './fish/version.js';

const f = v => { const s = String(v); return /[.e]/.test(s) ? s : `${s}.0`; };
const EDGE = { w:0.012, col:[0.34,0.37,0.37], ...SCENE.edge };
/** 离最近一段发光面的横向距离（负 = 在面内） */
const PANEL_X = panelsOf(SCENE.shell).map(([x,w])=>`abs( q.x - ${f(x)} ) - ${f(w)}`).reduce((a,b)=>`min( ${a}, ${b} )`).replaceAll('- -','+ ');
/** 弯月面爬升高度：约 3 mm */
const MENISCUS = 0.012;
const TAN = Math.tan(FOV*Math.PI/360), LEAN = OPEN ? SUN.lean.map(v=>` + ${f(v)}`) : ['',''];
/** 找遮挡物的半径（灯珠直径的倍数）。太阳的影子边窄，半径按最多两三个单位远的遮挡物给 */
const SEARCH = f(OPEN ? 0.12 : 0.75);
const SH = 'ptr<storage, array<vec4<f32>>, read>';
const v3 = a => `vec3f( ${a.map(v=>f(+v.toFixed(4))).join(',')} )`, BD = SCENE.backdrop, BED = SCENE.bed;
/** 实体灯面的本色：白光下隔着漫射罩看，比它照出来的光淡（开方）。按场景白光定成常数倍率，混色、分区、调光时灯面仍与光线性相加。
 * 取整沿用原先存进 8 位反照率的精度：灯面边缘比纸白亮十几倍，差万分之五就会让 TAA 换一条路走，默认画面便不能逐像素对上 */
const FACE = SCENE.lamp.col.map(v=>(Math.round(255*v**0.25)/255)**2/v);
/** 灯面亮度（灯色 × 总亮度的倍数），与 shells 里灯面图样的峰值一致 */
const PANEL = 14;
/** 有珊瑚的缸把荧光与灯光分开求值，见 gi.js */
const EVAL = FLUOR ? 'evalSG' : 'evalSH';
/** 底床高度的粗网格（17×7）与平均反照率：多次反射的视线落到土里时用 */
const BX = 17, BZ = 7, bedGrid = Array.from({ length:BX*BZ }, (_,i)=>{ const x = ((i%BX)/(BX-1)*2-1)*HX, z = (Math.floor(i/BX)/(BZ-1)*2-1)*HZ; return f(+BED.height(x,z,BED.path(x,z)).toFixed(3)); });
const bedTone = [0,1,2].map(c=>{ let s = 0, n = 0; for(let i=0;i<17;i++) for(let j=0;j<7;j++){ const k = BED.path((i/8-1)*HX, (j/3-1)*HZ), g = BED.grain, m = a => (a[0][c]+a[1][c])/2; s += m(g.soil)*(1-k)+m(g.sand)*k; n++; } const a = s/n; return (SCENE.plants?.length ?? 0)>20 ? a*0.6+[0.070,0.088,0.046][c]*0.4 : a; });

/** 位置重建 + 环境取样 + PCSS + 焦散 */
export const common = wgsl(/* wgsl */`
const LAMP_SEEN = 0.16;                                                            // 隔着水面直接看到的灯带亮度（相对灯强），压在胶片肩部以内，不整片死白
const WAVE_SEEN = 0.32;
fn sliceSkin( mt: vec4f ) -> bool {
  let idr = mt.w * 255.0;
  return ${FISH_V2} && idr - round( idr * ${f(64/255)} ) * ${f(255/64)} < -0.507 && mt.x > 0.0;
}
// 鱼皮和鳍膜的色素提纯。AgX 把三个通道互相掺一点白，亮处的黄、红会洗成奶油色和粉色。
// 围绕亮度把彩度放大，最弱的通道可以略小于零，过 AgX 时正好抵掉掺进来的白。灰、白、黑不变，低彩度的褐色少动。
fn vividOf( c: vec3f, k: f32 ) -> vec3f {
  let top = max( c.r, max( c.g, c.b ) ); let purity = ( top - min( c.r, min( c.g, c.b ) ) ) / max( top, 1e-3 );
  let l = dot( c, vec3f( 0.2126, 0.7152, 0.0722 ) );
  // 正红再压暗一点：红色素吃掉大半的光，照得太亮时 AgX 会把它推向珊瑚粉
  let red = smoothstep( 0.65, 0.97, ( c.r - c.g ) / max( top, 1e-3 ) ) * min( 4.0 * k, 1.0 );
  return ( l + ( c - l ) * ( 1.0 + k * smoothstep( 0.25, 0.75, purity ) ) ) * ( 1.0 - 0.34 * red );
}
fn transmission( mt: vec4f ) -> f32 {
  return select( mt.x, max( 0.0, mt.x - 1.0 / 255.0 ), sliceSkin( mt ) );
}
struct Hit { P: vec3f, V: vec3f, E: vec3f, path: f32, pane: f32, mir: f32, W: vec3f, ok: bool };
var<private> gInd: vec3f;
var<private> gCaDelta: f32;
var<private> gLampE: vec3f;                                                        // 灯色 × 总亮度 × 光强。这四个都来自 lamps.js 的同一组 uniform，各入口函数开头写好
var<private> gFace: vec3f;                                                         // 灯色 × 总亮度：灯面与它的倒影
var<private> gK: vec3f;                                                            // 中、左、右三段的光强
var<private> gScreen: vec3f;                                                       // 背光屏灯色
fn worldAt( uv: vec2f, z: f32, ivp: mat4x4f ) -> vec3f { let h = ivp * vec4f( uv.x * 2.0 - 1.0, 1.0 - uv.y * 2.0, z, 1.0 ); return h.xyz / h.w; }
/* 视位置 → 真实位置：入水点、折射方向、水中光程 */
fn rebuild( uv: vec2f, z: f32, code: f32, ivp: mat4x4f, cam: vec3f ) -> Hit {
  var h: Hit; let c = round( code * 64.0 ); h.pane = floor( c / 8.0 ); h.mir = c - h.pane * 8.0; h.ok = z < 1.0;
  h.W = worldAt( uv, min( z, 0.99999 ), ivp ); let dir = normalize( h.W - cam );
  h.E = cam; h.path = 0.0; h.P = h.W; h.V = -dir;
  if( z >= 1.0 ){                                                               // 没有几何、但视线穿过水体：补上入射面与水中光程，吸收 / 散射 / 玻璃反射照算
    let e = entryOf( cam, dir ); h.pane = 0.0; h.mir = 0.0;
    if( e.w > 0.5 && e.w < 5.5 ){ let d = refrIn( dir, e.w ); h.pane = e.w; h.E = e.xyz; h.path = exitOf( e.xyz, d ).x; h.P = h.E + d * h.path; h.V = -d; }
    return h;
  }
  if( h.pane > 0.5 ){
    var d = dir;
    if( isPane( h.pane ) ){
      let N = paneN( h.pane ); let pl = paneO( h.pane );
      h.E = cam + dir * ( ( dot( cam, N ) - pl ) / max( -dot( dir, N ), 1e-5 ) );
      d = refrIn( dir, h.pane );
      let dep = max( pl - dot( h.W, N ), 0.0 ) * NW;
      h.path = dep / max( -dot( d, N ), 1e-4 );
    } else { h.path = distance( h.W, cam ); }
    h.P = mirrorP( h.E + d * h.path, h.mir ); h.V = -mirrorD( d, h.mir );
  }
  return h;
}
fn eqUV( d: vec3f, yaw: f32 ) -> vec2f { return vec2f( fract( atan2( d.z, d.x ) * 0.15915494 + 0.5 + yaw ), 0.5 - asin( clamp( d.y, -1.0, 1.0 ) ) * 0.31830989 ); }
/* 预滤波图集：6 档粗糙度竖排 */
fn envSpec( d: vec3f, rough: f32, yaw: f32, T: texture_2d<f32>, S: sampler ) -> vec3f {
  let uv = eqUV( d, yaw ); let l = clamp( rough, 0.0, 1.0 ) * 5.0; let a = floor( l ); let y = clamp( uv.y, 0.002, 0.998 );
  return mix( textureSampleLevel( T, S, vec2f( uv.x, ( y + a ) / 6.0 ), 0.0 ).rgb, textureSampleLevel( T, S, vec2f( uv.x, ( y + min( a + 1.0, 5.0 ) ) / 6.0 ), 0.0 ).rgb, l - a );
}
/* 灯面在 x 处那一区的亮度倍率：全开 = 1，分界两侧各 8 mm 过渡 */
${OPEN ? sunFace(SEG[0].k) : `fn zoneAt( x: f32 ) -> f32 { let z = gK * vec3f( ${SEG.map(s=>f(1/s.k)).join(', ')} ); return mix( mix( z.y, z.x, smoothstep( ${f(ZONE_X[0]-0.03)}, ${f(ZONE_X[0]+0.03)}, x ) ), z.z, smoothstep( ${f(ZONE_X[1]-0.03)}, ${f(ZONE_X[1]+0.03)}, x ) ); }
/* 灯具发光面：视线从 ro 出发往上是否落在 LED 条上。返回 盖住多少, 那一区的亮度倍率 */
fn lampPanel( ro: vec3f, rd: vec3f ) -> vec2f {
  if( rd.y < 0.02 ){ return vec2f( 0.0 ); } let t = ( ${f(LAMP_Y)} - ro.y ) / rd.y; let q = ro + rd * t; let e = vec2f( ${PANEL_X}, abs( q.z - 0.02 ) - 0.11 );
  let k = ( 1.0 - smoothstep( -0.05, 0.05, e.x ) ) * ( 1.0 - smoothstep( -0.035, 0.035, e.y ) ); if( k <= 0.0 ){ return vec2f( 0.0 ); } return vec2f( k, zoneAt( q.x ) );
}
/* 隔着水看 LED 条：看到的是一排灯珠，不是一整条白板 */
fn ledBeads( ro: vec3f, rd: vec3f ) -> f32 {
  let q = ro + rd * ( ${f(LAMP_Y)} - ro.y ) / max( rd.y, 0.02 ); let g = vec2f( fract( q.x / 0.085 ) - 0.5, ( q.z - 0.02 ) / 0.085 ); let z = g.y - clamp( round( g.y - 0.5 ), -1.0, 0.0 ) - 0.5;
  return 0.22 + 1.9 * exp( - ( g.x * g.x + z * z ) * 22.0 );
}
/* 从水里往外看：视线落在灯面上就换成那一区的灯珠，其余是室内 c */
fn lampSeen( c: vec3f, H: vec3f, o: vec3f ) -> vec3f { let p = lampPanel( H, o ); if( p.x <= 0.0 ){ return c; } return mix( c, gLampE * LAMP_SEEN * ledBeads( H, o ) * p.y, p.x ); }
// 微鳞片的粗糙反射锥在灯面覆盖多颗 LED。用平滑阶跃的差积分条宽，保留窄灯带的能量。
fn scaleLamp( H: vec3f, o: vec3f, rough: f32 ) -> vec3f {
  let t = ( ${f(LAMP_Y)} - H.y ) / max( o.y, 0.02 );
  let q = H + t * o;
  let w = max( 0.035, t * rough * rough );
  let z = q.z - 0.02;
  let k = ( 1.0 - smoothstep( -w, w, ${PANEL_X} ) ) *
          ( smoothstep( -w, w, z + 0.11 ) - smoothstep( -w, w, z - 0.11 ) );
  let bead = mix( ledBeads( H, o ), 0.49, smoothstep( 0.035, 0.085, w ) );
  return gLampE * LAMP_SEEN * bead * k * zoneAt( q.x );
}`}
/* 隔着水看出去的窗：亮度过膝后按对数压缩，窗外树影仍有层次，不是一片死白。只用于直接看到的像，不改它照进来的光 */
fn seenRoom( c: vec3f ) -> vec3f { let l = dot( c, vec3f( 0.2126, 0.7152, 0.0722 ) ); let k = 0.55; return c * select( 1.0, ( k + 0.28 * log( 1.0 + ( l - k ) / 0.28 ) ) / max( l, 1e-4 ), l > k ); }
/* 从水里看水面：反射 / 折射都按波面法线走。幅度低于真实斜率，与 interface_ 里几何倒影的抖动量对齐，两边的像才接得上 */
fn waveN( H: vec3f, tW: texture_2d<f32>, S: sampler ) -> vec3f { let g = textureSampleLevel( tW, S, H.xz / vec2f( ${f(HW*2)}, ${f(HD*2)} ) + 0.5, 0.0 ).yz * WAVE_SEEN; return normalize( vec3f( g.x, -1.0, g.y ) ); }
/* 从水里看向侧 / 前玻璃：缸角的立柱（或硅胶缝）与水线。H 出射点，face 同 exitOf；返回 颜色, 遮住多少 */
${OPEN ? NO_EDGE : `fn edgeSeen( H: vec3f, face: f32, sh: ptr<storage, array<vec4f>, read> ) -> vec4f {
  if( face < 1.5 || face > 8.5 ){ return vec4f( 0.0 ); }
  var d = ${f(HX)} - abs( H.x ); if( face < 3.5 ){ d = ${f(HZ)} - abs( H.z ); }
  let line = 1.0 - smoothstep( 0.004, 0.009, ${f(WY)} - H.y ); let post = 1.0 - smoothstep( ${f(EDGE.w)}, ${f(EDGE.w)} + 0.004, d );
  if( max( line, post ) <= 0.0 ){ return vec4f( 0.0 ); }
  let y = min( max( H.y, bedAt( H.xz ) + 0.14 ), ${f(WY-0.06)} ); let E = giE( vec3f( H.x * 0.97, y, H.z * 0.95 ), vec3f( 0.0, 1.0, 0.0 ), sh ) * 0.3183;        // 取样点抬到底床以上：埋在土里的探针是黑的，立柱会变成一道黑描线
  return vec4f( mix( E * 0.25, E * vec3f( ${EDGE.col.map(f).join(',')} ), post ), max( post * ${f(EDGE.w>0.013 ? 0.95 : 0.6)}, line * 0.5 ) );
}`}
const BEDG = array<f32, ${BX*BZ}>( ${bedGrid.join(',')} );
/* 底床在水平位置 p 处的高度（粗网格双线性） */
fn bedAt( p: vec2f ) -> f32 {
  let g = clamp( p / vec2f( ${f(HX*2)}, ${f(HZ*2)} ) + 0.5, vec2f( 0.0 ), vec2f( 0.9999 ) ) * vec2f( ${f(BX-1)}, ${f(BZ-1)} ); let i = vec2i( g ); let w = fract( g ); let o = i.x + i.y * ${BX};
  return mix( mix( BEDG[ o ], BEDG[ o + 1 ], w.x ), mix( BEDG[ o + ${BX} ], BEDG[ o + ${BX+1} ], w.x ), w.y );
}
/* 射线与底床的交点：终点已在床面以下，二分 7 次 */
fn bedHit( p: vec3f, d: vec3f, t: f32 ) -> vec3f { var a = 0.0; var b = t; for( var i = 0; i < 7; i++ ){ let m = ( a + b ) * 0.5; let q = p + d * m; if( q.y < bedAt( q.xz ) ){ b = m; } else { a = m; } } return p + d * b; }
/* 缸灯直射照度，不算遮挡 */
fn lampDirect( P: vec3f, N: vec3f ) -> vec3f {
  var s = 0.0; ${SEG.slice(0,LAMPS).map(({ x },i)=>`{ let q = lampGeom( P, vec3f( ${f(x)}, ${f(EFF_Y)}, ${f(LAMP_Z)} ) ); s += gK.${'xyz'[i]} * q.w * max( dot( N, q.xyz ), 0.0 ); }`).join(' ')}
  return gLampE * s * select( vec3f( 1.0 ), exp( - SIG * ( ${f(WY)} - P.y ) ), P.y < ${f(WY)} );
}
/* 缸背上 (x, y) 处看到的亮度，与 shells/backdrop.js 同一套参数。镜像之外的多次反射、水面以上的那一条都看得到它，却没有几何可画 */
${OPEN ? NO_BACK : `fn backSeen( x: f32, y: f32, sh: ptr<storage, array<vec4f>, read> ) -> vec3f {
  let al = mix( ${v3(BD.bottom)}, ${v3(BD.top)}, smoothstep( 0.0, 1.0, y / ${f(TH)} ) );
  ${BD.kind==='screen' ? `let u = x / ${f(HX)}; let v = ( y / ${f(TH)} - 0.64 ) / 0.80; return al * ( 1.04 / ( u * u * 0.42 + v * v * 0.62 + 1.0 ) * ${f(BD.glow ?? 0.8)} ) * gScreen;`
    : `let P = vec3f( clamp( x, ${f(-HX+0.05)}, ${f(HX-0.05)} ), y, ${f(-HZ+0.02)} ); let N = vec3f( 0.0, 0.0, 1.0 ); return al * 0.3183 * ( giE( P, N, sh ) + lampDirect( P, N ) );`}
}`}
/* 反射视线落进底床：按平均反照率与那一点的照度估 */
fn bedSeen( x: f32, z: f32, y: f32, sh: ptr<storage, array<vec4f>, read> ) -> vec3f {
  let P = vec3f( x * 0.97, y + 0.06, z * 0.95 ); let N = vec3f( 0.0, 1.0, 0.0 ); return ${v3(bedTone)} * 0.3183 * ( giE( P, N, sh ) + 0.6 * lampDirect( P, N ) );
}
/* 多次反射后落在缸里 P 处：那一点多半也直接看得见，投影回上一帧的画面取色，草石的纹理才在。刚好在画外的折回来取；投到空处、缸外、别的倒影里的用估算色 fb */
fn seenBefore( P: vec3f, pane: f32, cam: vec3f, fb: vec3f, tP: texture_2d<f32>, S: sampler, tD: texture_depth_2d, tM: texture_2d<f32>, pvp: mat4x4f, res: vec2f, on: f32, dy: f32 ) -> vec3f {
  let c = pvp * vec4f( warpP( P, cam, pane ), 1.0 ); if( on < 0.5 || c.w < 0.05 ){ return fb; }
  let u = vec2f( c.x, -c.y ) / c.w * 0.5 + 0.5; if( any( u < vec2f( -0.6 ) ) || any( u > vec2f( 1.6 ) ) ){ return fb; }
  let q = clamp( 1.0 - abs( 1.0 - abs( u ) ), vec2f( 0.002 ), vec2f( 0.998 ) ); let iq = vec2i( q * res ); let k = round( textureLoad( tM, iq, 0 ).w * 64.0 );
  if( textureLoad( tD, iq, 0 ) >= 1.0 || k < 7.5 || k - floor( k / 8.0 ) * 8.0 > 0.5 ){ return fb; } // 低机位直接看过去床面被压得很扁，倒影里却是俯视的：照搬会拉成一道道长条。按两边的俯角之比换更糊的层级，并向估算色靠
  let o = max( max( -u.x, u.x - 1.0 ), max( -u.y, u.y - 1.0 ) ); let e = log2( max( dy / max( abs( normalize( P - cam ).y ), 0.03 ), 1.0 ) ) + 4.0 * smoothstep( 0.0, 0.22, o );
  return mix( min( textureSampleLevel( tP, S, q, 1.0 + min( 0.9 * e, 3.6 ) ).rgb, vec3f( 8.0 ) ), fb, 0.15 * smoothstep( 0.5, 3.0, e ) );
}
fn vogel( i: f32, n: f32, r: f32 ) -> vec2f { let a = i * 2.39996323 + r * 6.2831853; return sqrt( ( i + 0.5 ) / n ) * vec2f( cos( a ), sin( a ) ); }
/* PCSS：先找遮挡物平均深度，再按相似三角形定半影。LS = 灯珠直径（场景单位） */
/* 灯正对下方：深度图上 uv 处的光线与受光平面求交，得到那里"本该有"的深度 → 大半影核在斜面上也不会自阴影 */
fn planeZ( uv: vec2f, P: vec3f, N: vec3f, L: vec3f, zr: f32, lim: f32 ) -> f32 {
  let d = vec3f( ( uv.x * 2.0 - 1.0 ) * ${f(TAN)}${LEAN[0]}, -1.0, ( uv.y * 2.0 - 1.0 ) * ${f(TAN)}${LEAN[1]} ); let k = dot( d, N );
  return clamp( dot( P - L, N ) / select( k, -1e-4, abs( k ) < 1e-4 ), zr - lim, zr + lim );
}
var<private> gDeep: f32;                                                           // 鱼肉内部的透光率：沿光线穿过的厚度越短越亮，由 pcss 的鱼皮分支写入
fn pcss( P: vec3f, N: vec3f, nl: f32, M: mat4x4f, T: texture_depth_2d, LS: f32, rnd: f32, L: vec3f, nt: i32, tissue: bool, covered: bool ) -> f32 {
  let c = M * vec4f( select( P + N * ( 0.006 + 0.010 * ( 1.0 - nl ) ), P, tissue ), 1.0 ); let q = c.xyz / c.w; let uv = vec2f( q.x, -q.y ) * 0.5 + 0.5;
  if( c.w < 0.0 || any( uv < vec2f( 0.0 ) ) || any( uv > vec2f( 1.0 ) ) ){ return 1.0; }
  let s = vec2f( textureDimensions( T ) ); let zr = linZ( q.z ); let w = 1.0 / ( 2.0 * zr * ${f(TAN)} );     // 世界长度 → uv
  // 鱼皮在明暗交界处仍有皮下透光。沿光线比较遮挡厚度，避免正背面偏移突变和二值自阴影。
  if( tissue ){
    let radius = max( 1.5 / s.x, LS * 0.08 * w );
    var sum = 0.0; gDeep = 0.0;
    for( var i = 0; i < nt; i++ ){
      let t = clamp( uv + vogel( f32( i ), f32( nt ), rnd ) * radius, vec2f( 0.0 ), vec2f( 0.9999 ) );
      let delta = zr - linZ( textureLoad( T, vec2i( t * s ), 0 ) );
      sum += 1.0 - smoothstep( 0.004, 0.034, delta ); gDeep += exp( -max( delta, 0.0 ) * 11.0 );
    }
    gDeep /= f32( nt );
    return sum / f32( nt );
  }
  let tb = 0.004 + 1.6 / ( w * s.x ) * sqrt( 1.0 - nl * nl ) / max( nl, 0.12 );                         // 一个纹素在斜面上造成的深度误差
  if( LS > 0.5 ){                                                               // 缸外：遮挡物就是缸沿，深度已知；不搜索（细框时有时无会变成噪点），采样全给半影
    let pw = LS * ( zr - 1.05 ) / 1.05 * w; var ls = 0.0;
    for( var i = 0; i < 10; i++ ){ let t = clamp( uv + vogel( f32( i ), 10.0, rnd ) * pw, vec2f( 0.0 ), vec2f( 0.9999 ) ); ls += select( 0.0, 1.0, linZ( textureLoad( T, vec2i( t * s ), 0 ) ) > planeZ( t, P, N, L, zr, pw / w * 3.0 ) - tb ); }
    return ls / 10.0;
  }
  if( covered ){
    // 膜后保持固定的采样盘，连续深度比较避免离散的遮挡计数造成闪烁。
    let radius = max( LS * ${SEARCH} * w, 2.0 / s.x );
    var sum = 0.0;
    for( var i = 0; i < 24; i++ ){
      let t = clamp( uv + vogel( f32( i ), 24.0, 0.0 ) * radius, vec2f( 0.0 ), vec2f( 0.9999 ) );
      let dz = linZ( textureLoad( T, vec2i( t * s ), 0 ) ) - planeZ( t, P, N, L, zr, radius / w * 3.0 );
      sum += smoothstep( -tb * 2.0, 0.0, dz );
    }
    return sum / 24.0;
  }
  let rs = max( LS * ${SEARCH} * w, 2.0 / s.x ); var zb = 0.0; var nb = 0.0;
  let nb0 = min( nt - 2, 8 );
  for( var i = 0; i < nb0; i++ ){
    let t = clamp( uv + vogel( f32( i ), f32( nb0 ), rnd ) * rs, vec2f( 0.0 ), vec2f( 0.9999 ) ); let z = linZ( textureLoad( T, vec2i( t * s ), 0 ) );
    if( z < planeZ( t, P, N, L, zr, rs / w * 3.0 ) - tb ){ zb += z; nb += 1.0; }
  }
  if( nb < 0.5 ){ return 1.0; } if( nb > f32( nb0 ) - 0.5 ){ return 0.0; }
  zb /= nb;
  let pen = max( LS * ( zr - zb ) / zb * w, 0.8 / s.x ); var lit = 0.0;
  for( var i = 0; i < nt; i++ ){
    let t = clamp( uv + vogel( f32( i ), f32( nt ), rnd ) * pen, vec2f( 0.0 ), vec2f( 0.9999 ) ); let z = linZ( textureLoad( T, vec2i( t * s ), 0 ) );
    lit += select( 0.0, 1.0, z > planeZ( t, P, N, L, zr, pen / w * 3.0 ) - tb );
  }
  return lit / f32( nt );
}
/* 焦散：沿光线回到水面，取那一点在对应深度层的聚光强度；LED 灯珠有面积，越深越糊 */
fn causticAt( P: vec3f, l: vec3f, T: texture_2d<f32>, S: sampler, k: f32, both: bool ) -> vec2f {
  let h = surfHit( P, l ); if( ! crossesWater( h ) ){ return vec2f( select( 1.0, 0.0, P.y < ${f(WY)} && inTank( P ) ) ); }
  let far = select( distance( P, h ), 0.0, inTank( P ) );                        // 照到墙、地的光程长得多，灯珠面积把焦散抹成大片柔光
  let dep = max( ${f(WY)} - P.y, 0.0 ); let uv = h.xz / vec2f( ${f(HW*2)}, ${f(HD*2)} ) + 0.5;
  let y = clamp( uv.y, 0.01, 0.99 ); let lv = clamp( dep / 0.55 - 1.0, 0.0, 2.0 ); let a = floor( lv ); let m = min( 0.35 + dep * 0.45 + far * 0.6, 5.0 );
  let near = select( a, floor( lv + 0.5 ), ! both );                            // 侧灯弱得多，只取最近的一层
  let c0 = textureSampleLevel( T, S, vec2f( uv.x, ( y + near ) / 3.0 ), m ).rg; var c1 = c0; if( both ){ c1 = textureSampleLevel( T, S, vec2f( uv.x, ( y + min( a + 1.0, 2.0 ) ) / 3.0 ), m ).rg; }
  // 灯带等效三组灯珠，各自的焦散已分别取样；取 1.55 次幂把能量收回亮纹；实测各深度层的均值 0.99–1.04，系数 0.985 归一，开关焦散不改变总光量
  return mix( vec2f( 1.0 ), pow( max( mix( c0, c1, lv - a ), vec2f( 0.0 ) ), vec2f( 1.55 ) ) * 0.985, k * smoothstep( 0.0, 0.25, dep ) * exp( - far * 0.08 ) );
}
/* 光程衰减：水下走 P→水面；缸外的受光点说明光穿过了水和玻璃 */
fn lightAtt( P: vec3f, l: vec3f ) -> vec3f { if( inTank( P ) ){ return exp( - SIG * distance( P, surfHit( P, l ) ) ); } return ${OPEN ? 'vec3f( 1.0 )' : 'exp( - SIG * 1.7 ) * 0.86'}; }
/* edge：掠射反射的次方。空气里是 Schlick 的 5 次方；水下折射率比只有 1.13（F0 0.0036）左右，按精确菲涅耳拟合是 7.5 次方，鱼皮的黏液约 1.04，是 12 次方。沿用 5 次方会把朝天的背脊从斜下方照成一条白带 */
fn ggx( nl: f32, nv: f32, nh: f32, vh: f32, a: f32, f0: vec3f, edge: f32 ) -> vec3f {
  let a2 = a * a; let d = ( nh * a2 - nh ) * nh + 1.0; let D = a2 / ( 3.14159265 * d * d + 1e-7 );
  let V = 0.5 / ( nl * sqrt( nv * nv * ( 1.0 - a2 ) + a2 ) + nv * sqrt( nl * nl * ( 1.0 - a2 ) + a2 ) + 1e-5 );
  return ( f0 + ( 1.0 - f0 ) * pow( 1.0 - vh, edge ) ) * ( D * V );
}
fn envBrdf( r: f32, nv: f32 ) -> vec2f {
  let q = r * vec4f( -1.0, -0.0275, -0.572, 0.022 ) + vec4f( 1.0, 0.0425, 1.04, -0.04 ); let a = min( q.x * q.x, exp2( -9.28 * nv ) ) * q.x + q.y;
  return vec2f( -1.04, 1.04 ) * a + q.zw;
}
/* 室内视线：墙 / 地按平面求交取探针辐照度，其余看 HDRI。玻璃、水面的反射与出射用它 */
${OPEN ? skyRoom(SCENE.land.tone) : `fn roomRad0( ro: vec3f, rd: vec3f, rough: f32, room: f32, yaw: f32, sh: ptr<storage, array<vec4f>, read>, T: texture_2d<f32>, S: sampler, F: texture_2d<f32> ) -> vec3f {
  // 粗糙面的反射瓣有宽度：墙、地、环境之间按粗糙度过渡，不出现一刀切的"地平线"
  let sp = 0.02 + rough * rough * 0.9; var c = envSpec( rd, rough, yaw, T, S ) * room;
  let kf = smoothstep( sp, -sp, rd.y ); let kw = smoothstep( sp, -sp, rd.z );
  if( kf > 0.0 ){ let t = ( ro.y - ${f(FLOOR_Y)} ) / max( -rd.y, 0.12 ); let H = ro + rd * t; let al = textureSampleLevel( F, S, H.zx / 7.7, 2.0 + rough * 7.0 + log2( 1.0 + t * 0.3 ) ).rgb * 0.62; c = mix( c, al * giE( vec3f( clamp( H.x, -5.0, 5.0 ), ${f(FLOOR_Y)}, min( H.z, 4.4 ) ), vec3f( 0.0, 1.0, 0.0 ), sh ) * 0.3183 * ( 1.0 - 0.45 * exp( - max( H.z - ${f(WALL_Z)}, 0.0 ) / 0.30 ) ), kf ); }                  // 墙根一线受光少
  // 墙落到地板为止，下沿有踢脚线（尺寸同 room.js）。交界的宽度随光程放宽：远处的墙根本来就在焦外，又隔着一层波面
  if( kw > 0.0 ){ let t = ( ro.z - ${f(WALL_Z)} ) / max( -rd.z, 0.02 ); let H = ro + rd * t; let y = H.y - ${f(FLOOR_Y)}; let w = max( min( t, 12.0 ) * sp, 0.01 ); let skirt = 1.0 - smoothstep( ${f(SKIRT)} - w, ${f(SKIRT)} + w, y );
    c = mix( c, mix( vec3f( 0.56, 0.53, 0.46 ), vec3f( 0.62, 0.60, 0.57 ), skirt ) * ( 1.0 - 0.35 * exp( - max( y, 0.0 ) / 0.22 ) ) * giE( vec3f( clamp( H.x, -5.0, 5.0 ), clamp( H.y, ${f(FLOOR_Y)}, 3.5 ), ${f(WALL_Z)} ), vec3f( 0.0, 0.0, 1.0 ), sh ) * 0.3183, kw * smoothstep( -w, w, y ) ); }
  // 从缸外看过去的反射里要有缸本身：发亮的水体与深色底柜
  let away = ( ro.z > ${f(HD)} && rd.z > 0.0 ) || ( abs( ro.x ) > ${f(HW)} && ro.x * rd.x > 0.0 ) || ( ro.y > ${f(WY)} && rd.y > 0.0 );         // 已在缸外且背离缸体：不可能再碰到它
  if( ! away && ! inTank( ro ) ){
    let e = entryOf( ro, rd );
    if( e.w > 0.5 && e.w < 4.5 ){ let d = refrIn( rd, e.w ); c = mix( c, evalSH( shAt( e.xyz + d * 0.45, d, sh, ${'vec3i(18,10,8)'}, vec3f( ${f(-HX+0.06)}, 0.1, ${f(-HZ+0.05)} ), vec3f( ${f(HX-0.06)}, ${f(WY-0.03)}, ${f(HZ-0.05)} ), 0 ), d ) * 0.3183, pow( 1.0 - rough, 2.5 ) ); }
    else if( rd.y < 0.0 || ro.y < 0.0 ){
      let bl = vec3f( ${f(-HW-0.08)}, ${f(FLOOR_Y)}, ${f(-HD-0.06)} ); let bh = vec3f( ${f(HW+0.08)}, -0.02, ${f(HD+0.08)} ); let i1 = ( bl - ro ) / rd; let i2 = ( bh - ro ) / rd; let a = min( i1, i2 ); let b = max( i1, i2 );
      let ta = max( a.x, max( a.y, a.z ) ); if( ta > 0.03 && ta < min( b.x, min( b.y, b.z ) ) ){ c = mix( c, vec3f( 0.035, 0.028, 0.022 ) * giE( ro, vec3f( 0.0, 0.0, 1.0 ), sh ) * 0.3183, pow( 1.0 - rough, 2.5 ) ); }
    }
  }
  return c;
}
/* 缸口以内、水面以上往后看：先碰到的是露出水面的那段缸背，不是后面的墙。水面的掠射反射几乎全是它。往缸沿去渐变到房间：硬切的话波面一晃就来回跳 */
fn roomRad( ro: vec3f, rd: vec3f, rough: f32, room: f32, yaw: f32, sh: ptr<storage, array<vec4f>, read>, T: texture_2d<f32>, S: sampler, F: texture_2d<f32> ) -> vec3f {
  var b = vec4f( 0.0 );
  if( rough < 0.1 && rd.z < -0.01 && ro.z > ${f(-HZ)} && ro.y > ${f(WY-0.04)} && abs( ro.x ) < ${f(HW)} && ro.z < ${f(HD+0.01)} ){
    let Q = ro + rd * ( ( ${f(-HZ)} - ro.z ) / rd.z ); if( Q.y > ${f(WY-0.04)} && Q.y < ${f(TH)} && abs( Q.x ) < ${f(HX)} ){ b = vec4f( backSeen( Q.x, max( Q.y, ${f(WY+0.03)} ), sh ), 1.0 - smoothstep( ${f(WY+0.10)}, ${f(TH)}, Q.y ) ); }
  }
  if( b.a > 0.999 ){ return b.rgb; } return mix( roomRad0( ro, rd, rough, room, yaw, sh, T, S, F ), b.rgb, b.a );
}
/* 从水里穿出玻璃、水面往外看。木地板只铺到缸边一两米，再远换成 HDRI 里真实的地毯、柜脚和家具：一直铺下去的话，水面倒影里就是一整块深棕色，和旁边的浅墙、白柜门接不上 */
fn roomOut( ro: vec3f, rd: vec3f, rough: f32, room: f32, yaw: f32, sh: ptr<storage, array<vec4f>, read>, T: texture_2d<f32>, S: sampler, F: texture_2d<f32> ) -> vec3f {
  var c = roomRad( ro, rd, rough, room, yaw, sh, T, S, F ); if( rd.y >= 0.0 ){ return c; }
  let H = ro + rd * ( ( ro.y - ${f(FLOOR_Y)} ) / max( -rd.y, 0.02 ) ); let k = smoothstep( 4.5, 8.0, abs( H.x ) ) * smoothstep( -0.3, 0.3, H.z - ${f(WALL_Z)} );
  if( k > 0.0 ){ c = mix( c, envSpec( rd, 0.05, yaw, T, S ) * room, k ); } return c;
}`}
`, [giCodeRead]);

/* 水面反上来的波光：把灯带关于水面取镜像，照到缸外墙面。波峰波谷像一片小凹凸镜，把反射光聚成缓慢游动的亮纹；背膜挡住贴着缸沿的那一段 */
const glint = wgsl(/* wgsl */`fn waterGlint( P: vec3f, N: vec3f, L: vec3f, T: texture_2d<f32>, S: sampler, k: f32 ) -> f32 {${OPEN ? ' if( k > -1.0 ){ return 0.0; }' : ''}
  let M = vec3f( L.x + clamp( P.x - L.x, -0.62, 0.62 ) * 0.85, ${f(WY*2-LAMP_Y)}, L.z ); let v = M - P; let d2 = dot( v, v ); let l = v / sqrt( d2 ); let nl = dot( N, l ); if( nl <= 0.0 || l.y > -0.03 ){ return 0.0; }
  let H = P + l * ( ( ${f(WY)} - P.y ) / l.y ); if( ! crossesWater( H ) ){ return 0.0; }
  var open = 1.0; if( P.z < ${f(-HD)} ){ open = smoothstep( ${f(TH-0.02)}, ${f(TH+0.10)}, P.y + l.y * ( ${f(-HD)} - P.z ) / l.z ); }
  let uv = H.xz / vec2f( ${f(HW*2)}, ${f(HD*2)} ) + 0.5; let c = textureSampleLevel( T, S, vec2f( uv.x, ( clamp( uv.y, 0.01, 0.99 ) + 1.0 ) / 3.0 ), 1.2 + 0.5 * distance( P, H ) ).r;
  return nl * pow( -l.y, 1.6 ) / d2 * open * fresnelD( -l.y, 1.0 / NW ) * mix( 1.0, pow( max( c, 0.0 ), 2.2 ), k );
}`, [common]);
// 透明层只读深度，绝不把膜后物体的速度、焦距写成鱼的。
// 膜的两面都受光。沿灯光方向比较深度，以连续权重覆盖4×4 的阴影纹素。
// 掠射时若跟随鳍条的法线正负偏移，阴影采样点会跳到薄膜另一侧。
const membraneShadow = wgsl(/* wgsl */`
fn membraneShadow( P: vec3f, M: mat4x4f, T: texture_depth_2d, LS: f32 ) -> f32 {
  let c = M * vec4f( P, 1.0 );
  let uv = vec2f( c.x, -c.y ) * ( 0.5 / c.w ) + 0.5;
  if( c.w <= 0.0 || any( uv <= vec2f( 0.0 ) ) || any( uv >= vec2f( 1.0 ) ) ){ return 1.0; }
  let size = vec2f( textureDimensions( T ) );
  let texel = 2.0 * c.w * ${f(TAN)} / size.x;
  let blur = texel * ( 1.0 + LS / c.w );
  let base = floor( uv * size - 0.5 );
  let t = uv * size - 0.5 - base;
  var light = 0.0;
  for( var j = -1; j <= 2; j++ ){ for( var i = -1; i <= 2; i++ ){
    let p = vec2i( i, j );
    let z = textureLoad( T, clamp( vec2i( base ) + p, vec2i( 0 ), vec2i( size ) - 1 ), 0 );
    let w = vec2f( 2.0 ) - abs( vec2f( p ) - t );
    light += w.x * w.y * smoothstep( c.w - 4.0 * blur, c.w - blur, linZ( z ) );
  } }
  return light / 16.0;
}`);
/** 拍片用的点光（?glow，见 lure.js）。平方反比，光源半径以内压平；阴影在屏幕空间里往光点走几步，逐帧抖动，多帧平均后就是软影 */
const glowCode = GLOW ? wgsl(/* wgsl */`
const GLOW_COL = vec3f( 1.0, 0.66, 0.30 );
fn glowOn( P: vec3f, g: vec4f ) -> vec4f { let L = g.xyz - P; let d2 = dot( L, L ); let d = sqrt( d2 ); return vec4f( L / max( d, 1e-4 ), g.w / ( d2 + 0.0036 ) ); }
fn glowE( P: vec3f, g: vec4f, w: f32 ) -> vec3f { return GLOW_COL * w * exp( - SIG * distance( P, g.xyz ) ); }
fn glowShade( W: vec3f, N: vec3f, at: vec3f, tD: texture_depth_2d, vpj: mat4x4f, ivp: mat4x4f, cam: vec3f, px: vec2f, frame: f32 ) -> f32 {
  let j = ign( px, frame + 3.0 ); let k = vec3f( ign( px.yx + 11.0, frame + 5.0 ), ign( px + 57.0, frame + 9.0 ), ign( px.yx + 131.0, frame + 2.0 ) ) - 0.5;
  let o = W + N * 0.006; let to = at + k * 0.13 - o; let far = length( to ); let run = min( far - 0.05, 1.1 ); if( run <= 0.0 ){ return 1.0; } let t = to / far;
  for( var i = 0; i < 14; i++ ){
    let q = ( f32( i ) + j ) / 14.0; let s = run * q * sqrt( q ) + 0.004; let p = o + t * s; let c = vpj * vec4f( p, 1.0 ); if( c.w <= 0.02 ){ break; }
    let uv = vec2f( 0.5 + 0.5 * c.x / c.w, 0.5 - 0.5 * c.y / c.w ); if( any( uv <= vec2f( 0.0 ) ) || any( uv >= vec2f( 1.0 ) ) ){ break; }
    let z = textureLoad( tD, vec2i( uv * vec2f( textureDimensions( tD ) ) ), 0 ); if( z >= 1.0 ){ continue; }
    let gap = distance( p, cam ) - distance( worldAt( uv, z, ivp ), cam ); if( gap > 0.005 + 0.02 * s && gap < 0.16 ){ return 0.0; }
  }
  return 1.0;
}`, [common]) : null;
/** 带上点光的依赖；不开时原样返回 */
const lit = (/** @type {any[]} */ list) => glowCode ? [...list, glowCode] : list;
export const membraneFn = wgslFn(/* wgsl */`fn membrane( vivid: f32, P: vec3f, N: vec3f, pigment: vec3f, alpha: f32, thickness: f32, rootDepth: f32, projB: f32, eye: f32, clip: vec4f, px: vec2f, pane: f32, mir: f32, cam: vec3f, jitter: vec2f, res: vec2f, plain: f32,
  tD: texture_depth_2d, K: vec3f, lampCol: vec3f, P0: vec3f, P1: vec3f, P2: vec3f, M0: mat4x4f, T0: texture_depth_2d, LS: f32, sh: ${SH}, cT: texture_2d<f32>, cS: sampler, kCau: f32, kDirect: f32, kGI: f32${GLOW ? ', glow: vec4f' : ''} ) -> mat4x4f {
  // 前向层不抖动。分别比较四个深度样本，再按投影偏移还原遮挡覆盖率。
  let pos = px + jitter - 0.5; let uv = fract( pos ); let z = clip.z / clip.w;
  var visible = 0.0;
  for( var j = 0; j < 2; j++ ){ for( var i = 0; i < 2; i++ ){
    let p = clamp( vec2i( floor( pos ) ) + vec2i( i, j ), vec2i( 0 ), vec2i( res ) - 1 );
    let w = 1.0 - abs( uv - vec2f( f32( i ), f32( j ) ) );
    let dz = textureLoad( tD, p, 0 ) - z;
    // 屏幕深度差乘以 w² / |投影矩阵 B|，还原鳍根与皮肤接触处的视深差。
    let emergence = select( 1.0, smoothstep( 0.0, max( rootDepth * abs( projB ), 1e-8 ), dz * clip.w * clip.w ), rootDepth > 0.0 );
    visible += select( 0.0, w.x * w.y * emergence, dz >= 0.0 );
  }}
  if( visible <= 0.0 || plain > 1.5 ){ discard; }
  gLampE = lampCol; gK = K; let tint = vividOf( pigment, vivid );
  let dir = normalize( warpP( mirrorP( P, mir ), cam, pane ) - cam );
  let e = entryOf( cam, dir ); let V = -mirrorD( refrIn( dir, pane ), mir );
  let nn = select( -N, N, dot( N, V ) >= 0.0 );
  let R = reflect( -V, nn ); let nv = abs( dot( V, nn ) );
  let len = distance( mirrorP( P, mir ), e.xyz );
  // 眼的湿润光学面：角膜之后紧贴高折射率的球形晶状体，界面按 1.54 对水取菲涅尔（正视约 0.5%，掠视升高）。
  // 角膜的 alpha 槽是外缘渐隐（0–1）：从眼睑薄唇下穿出的那一圈反射率收到 0，遮挡边上没有亮暗台阶。
  let rim = select( 1.0, alpha, eye > 0.5 );
  let a = select( alpha, fresnelD( clamp( nv, 0.0, 1.0 ), NW / 1.54 ) * rim, eye > 0.5 );
  let tau = -log( max( 1.0 - a * visible, 0.0001 ) );
  var color = giE( P, nn, sh ) * kGI * tint * 0.31831; var glint = vec3f( 0.0 );
  for( var j = 0; j < ${LAMPS}; j++ ){
    let L = select( select( P0, P1, j == 1 ), P2, j == 2 );
    let q = lampGeom( P, L ); let nl = dot( nn, q.xyz );
    var s = 1.0;
    if( j == 0 ){ s = membraneShadow( P, M0, T0, LS ); }
    let E = lampCol * kDirect * K[j] * q.w * s * lightAtt( P, q.xyz ) * causticAt( P, q.xyz, cT, cS, kCau, j == 0 ).x;
    // 含肌肉的鳍根主要接收同侧光，过渡到薄膜后才透出背面的灯光。
    let through = 1.0 - thickness * ( 1.0 - smoothstep( -0.35, 0.35, nl ) );
    color += E * tint * ( 0.12 + 0.88 * abs( nl ) ) * through * 0.31831;
    // 三段顶灯在湿润角膜上的高光：一个锐利的镜面核，外面裹一圈被水面波纹打散成碎闪的灯珠像（约 ±20° 的瓣）。
    // 灯珠的辐亮度远高于它照出的漫射面，弱界面上只有它看得见。两处系数都是观感标定，不是实测值：
    // 界面反射率在 1.54 对水的基础上放大 4 倍（鱼类角膜的多层虹彩斜入射时远强于裸界面）；
    // 碎闪瓣取能量守恒均值的 3 倍，介于均值与单颗灯珠像的峰值之间。
    if( eye > 0.5 && nl > 0.0 ){
      let Hh = normalize( q.xyz + V );
      glint += E * 0.021 * ( nl * ggx( nl, max( nv, 0.05 ), max( dot( nn, Hh ), 0.0 ), max( dot( V, Hh ), 0.0 ), 0.06, vec3f( 1.0 ), 7.5 ) + 8.1 * pow( max( dot( R, q.xyz ), 0.0 ), 48.0 ) );
    }
  }
  ${GLOW ? `if( glow.w > 0.0 ){                                                          // 点光：透过鳍膜，也在角膜上点一颗眼神光
    let q = glowOn( P, glow ); let nl = dot( nn, q.xyz ); let E = glowE( P, glow, q.w );
    color += E * tint * ( 0.12 + 0.88 * abs( nl ) ) * ( 1.0 - thickness * ( 1.0 - smoothstep( -0.35, 0.35, nl ) ) ) * 0.31831;
    if( eye > 0.5 && nl > 0.0 ){ glint += min( E, vec3f( 40.0 ) ) * 0.021 * 60.0 * pow( max( dot( R, q.xyz ), 0.0 ), 260.0 ); }
  }` : ''}
  if( eye > 0.5 ){
    // 其余方向只映出缸内环境。两项都随灯光与间接光归零；视线正对瞳孔时反射方向水平，瞳孔心保持漆黑。
    // 环境反射按裸角膜对水的界面（1.376）计，不用高光那套放大过的反射率：放大后瞳孔心会被缸内环境垫亮，V3.2 超线（实测 0.095）。
    color = ( giE( P, R, sh ) * kGI * 0.16 * fresnelD( clamp( nv, 0.0, 1.0 ), NW / 1.376 ) + glint ) * rim / max( a, 1e-4 );
  }
  let radiance = vec4f( color * exp( -SIG * len ) * tau, tau );
  let moments = vec4f( tau * ( 1.0 - z ), tau * len, 0.0, 0.0 );
  return mat4x4f( radiance, moments, vec4f( 0.0 ), vec4f( 0.0 ) );
}`, lit([common, membraneShadow]));

export const lightFn = wgslFn(/* wgsl */`fn lighting( view: f32, fishSSS: f32, vivid: f32, hasFilm: f32, tFilm: texture_2d<f32>, uv: vec2f, px: vec2f, tA: texture_2d<f32>, tN: texture_2d<f32>, tM: texture_2d<f32>, tD: texture_depth_2d, ivp: mat4x4f, cam: vec3f, frame: f32,
  P0: vec3f, P1: vec3f, P2: vec3f, M0: mat4x4f, M1: mat4x4f, M2: mat4x4f, T0: texture_depth_2d, T1: texture_depth_2d, T2: texture_depth_2d, K: vec3f, lampCol: vec3f, face: vec3f, screen: vec3f, LS: f32,
  cT: texture_2d<f32>, cS: sampler, eT: texture_2d<f32>, eS: sampler, fT: texture_2d<f32>, sh: ${SH}, room: f32, yaw: f32, kDirect: f32, kGI: f32, kCau: f32, blue: f32, tW: texture_2d<f32>, wS: sampler, tP: texture_2d<f32>, pvp: mat4x4f, res: vec2f, seen: f32, kP: f32${GLOW ? ', orb: vec4f, orbAt: vec4f, vpj: mat4x4f' : ''} ) -> vec4f {
  gLampE = lampCol; gFace = face; gK = K; gScreen = screen;
  let ip = vec2i( px ); let z = textureLoad( tD, ip, 0 ); let nr = textureLoad( tN, ip, 0 ); let mt = textureLoad( tM, ip, 0 ); gInd = vec3f( 0.0 ); gCaDelta = -2.0;
  if( z >= 1.0 ){                                                               // 没有几何：HDRI；若隔着水体，则折射穿出后看到的室内
    let dir = normalize( worldAt( uv, 0.9999, ivp ) - cam ); let e = entryOf( cam, dir );
    if( e.w < 0.5 ){ return vec4f( roomRad( cam, dir, 0.0, room, yaw, sh, eT, eS, fT ), 0.0 ); }
    // 水里空无一物的视线：在水面、玻璃之间一路反射下去，每次把折射出去的那份换成真正看到的房间、灯带、缸角立柱
    var d = refrIn( dir, e.w ); var p = e.xyz; var T = vec3f( 1.0 ); var c = vec3f( 0.0 );
    for( var i = 0; i < 4; i++ ){
      let x = exitOf( p, d ); let H = p + d * x.x; var n = vec3f( 0.0, 0.0, -sign( d.z ) );
      if( x.y < 1.5 ){ n = waveN( H, tW, wS ); } else if( x.y > 8.5 ){ n = vec3f( 0.0, 1.0, 0.0 ); } else if( x.y < 3.5 ){ n = vec3f( -sign( d.x ), 0.0, 0.0 ); }
      if( i > 0 ){ T *= exp( - SIG * x.x ); }                                       // 第一段光程在合成时统一衰减
      // 经前玻璃、缸角多次反射之后落到底床或缸背：这些像没有单独画几何，取那一点真正的颜色。只填一个平均照度会成一整块平色，边上再被立柱描一圈
      if( x.y > 8.5 || ( i > 0 && H.y < bedAt( H.xz ) ) ){ let B = bedHit( p, d, x.x ); c += T * seenBefore( B, e.w, cam, bedSeen( B.x, B.z, B.y, sh ) / kP, tP, wS, tD, tM, pvp, res, seen, abs( d.y ) ) * kP; T = vec3f( 0.0 ); break; }
      if( x.y > 7.5 && d.z < 0.0 ){ c += T * seenBefore( H, e.w, cam, backSeen( H.x, H.y, sh ) / kP, tP, wS, tD, tM, pvp, res, seen * f32( i ), 0.0 ) * kP; T = vec3f( 0.0 ); break; }
      let Fr = fresnelD( -dot( d, n ), NW ); var ed = edgeSeen( H, x.y, sh ); ed.a *= 1.0 - Fr; c += T * ed.rgb * ed.a; T *= 1.0 - ed.a;       // 立柱在玻璃外侧：全反射时看不见它
      if( Fr < 0.999 ){ let o = refract( d, n, NW ); c += T * ( 1.0 - Fr ) * lampSeen( seenRoom( roomOut( H - n * 0.02, o, 0.02, room, yaw, sh, eT, eS, fT ) ), H, o ); }
      T *= Fr; if( max( T.x, max( T.y, T.z ) ) < 0.02 ){ break; } d = reflect( d, n ); if( x.y < 1.5 ){ d.y = min( d.y, -0.01 ); d = normalize( d ); } p = H + d * 1e-4;
    }
    return vec4f( c + T * giE( p, d, sh ) * 0.31830989, 0.0 );
  }
  let h = rebuild( uv, z, mt.w, ivp, cam ); let al = textureLoad( tA, ip, 0 ); let base = al.rgb * al.rgb;
  // 动态暗腔开口的反照率和环境可见度均为零。水体与独立角膜仍在合成阶段加入。
  if( mt.z > 0.0 && mt.z < 0.004 && all( al == vec4f( 0.0 ) ) ){
    gInd = vec3f( 0.0 ); gCaDelta = -1.0; return vec4f( 0.0 );
  }
  if( nr.w > 1.5 ){                                                             // 发光面：图样 × 这种光源的颜色与亮度。种类见 gbuffer.js 的 SOURCE
    var e = base * ( nr.w - 2.0 ); if( mt.y > 0.75 ){ e *= vec3f( ${FACE.map(f).join(', ')} ) * gFace * zoneAt( h.P.x ); } else if( mt.y > 0.25 ){ e *= gScreen; }
    return vec4f( e, 1.0 );
  }
  let N = normalize( nr.xyz ); let V = h.V; let nv = max( dot( N, V ), 0.02 ); let trans = transmission( mt ) * select( 1.0, fishSSS, sliceSkin( mt ) ); let flu = mt.z; let metal = select( mt.y, 0.0, flu > 0.004 );
  let wet = h.pane > 0.5 && h.P.y < ${f(WY)};
  let idr = mt.w * 255.0; let slick = abs( idr - round( idr * ${f(64/255)} ) * ${f(255/64)} ) > 0.507;          // 鱼皮和鳍膜
  let tissue = sliceSkin( mt );
  // 前向鳍覆盖处没有 TAA 历史，膜后物体的软阴影改用稳定的面积采样，避免透出随机亮点。
  let covered = hasFilm > 0.5 && textureLoad( tFilm, vec2i( px ), 0 ).a > 0.0001 && !tissue;
  var specular = vec3f( 0.0 ); var scatter = vec3f( 0.0 );
  let flesh = base / max( 0.25, max( base.r, max( base.g, base.b ) ) );
  let f0d = select( 0.04, select( 0.0036, 0.0004, slick ), wet ); let edge = select( 5.0, select( 7.5, 12.0, slick ), wet );                                        // 水 / 物界面的折射率差小得多，水下几乎没有高光
  // 鱼肉通透：光进皮后在肉里散开再出来。色素层来回穿过几次，颜色比表面更浓；银鳞是镜面，按金属度减弱。
  // 眼睛的透射为 0，不进这一支。fishSSS = 0 时 trans 为 0，整项关闭。
  // 黑色素把进皮的光吸掉，黑斑不泛灰，所以按底色亮度折减。
  var soft = 0.0; var glow = vec3f( 0.0 ); var dif = base * ( 1.0 - metal );
  if( tissue ){
    let top = max( base.r, max( base.g, base.b ) );
    let rich = pow( max( base / max( top, 1e-3 ), vec3f( 1e-3 ) ), vec3f( 0.12 ) );
    soft = smoothstep( 0.0, 0.06, trans ) * ( 1.0 - 0.75 * metal ) * top / ( top + 0.10 );
    glow = base * rich * rich;
    dif *= mix( vec3f( 1.0 ), rich, smoothstep( 0.0, 0.02, trans ) );
    dif = vividOf( dif, vivid ); glow = vividOf( glow, vivid );
  }
  // 蓝带、银鳞这类带色的反光层同样提纯，白色高光的纯度低，不受影响
  let f0 = mix( vec3f( f0d ), select( base, vividOf( base, vivid ), tissue ), metal ); let a = max( nr.w * nr.w, 0.0016 );
  var D = vec3f( 0.0 ); var even = 0.0; var spot = vec2f( 0.0 ); var exc = 0.0; let ls = LS * ${OPEN ? '1.0' : 'select( 7.0, 1.0, inTank( h.P ) )'};            // 墙、地离灯远，整条 4 单位长的灯带都在贡献半影，缸框的影子应该化开
  for( var j = 0; j < ${LAMPS}; j++ ){
    var L = P0; if( j == 1 ){ L = P1; } if( j == 2 ){ L = P2; }
    if( h.P.y > ${f(WY+0.02)} && h.pane < 0.5 && nr.w > 0.4 ){ D += lampCol * K[ j ] * dif * 0.31830989 * waterGlint( h.P, N, L, cT, cS, kCau ); }
    let q = lampGeom( h.P, L ); let nl = dot( N, q.xyz ); let back = max( -nl, 0.0 ) * trans;
    let front = max( nl, 0.0 );
    // 厚组织即使不透光，明暗交界的包裹漫射仍可受光。不能按旧的正背两项直接剔除。
    if( ( !tissue && front + back <= 0.0 ) || q.w <= 0.0 ){ continue; }
    let Ns = select( -N, N, nl > 0.0 ); let rnd = ign( px, frame + f32( j ) * 7.0 ); let anl = abs( nl );
    var s = 0.0;
    if( j == 0 ){ s = pcss( h.P, Ns, anl, M0, T0, ls, rnd, L, 9, tissue, covered ); } else if( j == 1 ){ s = pcss( h.P, Ns, anl, M1, T1, ls * 1.5, rnd, L, 6, tissue, covered ); } else { s = pcss( h.P, Ns, anl, M2, T2, ls * 1.5, rnd, L, 6, tissue, covered ); }
    if( s <= 0.0 && ( !tissue || gDeep < 0.002 ) ){ continue; }
    let ca = causticAt( h.P, q.xyz, cT, cS, kCau, j == 0 ); // 近水面鱼皮按灯段半长 0.62 修正代表点的平方反比，保留中水层标定值。
    let dist = ( L.y - h.P.y ) / max( q.y, 0.01 );
    let strip = select( 1.0, min( 1.0, 1.08 * dist * inverseSqrt( dist * dist + 0.62 * 0.62 ) ), tissue );
    let E0 = lampCol * K[ j ] * q.w * strip * ca.x * lightAtt( h.P, q.xyz ); let E = E0 * s; let ew = K[ j ] * q.w * s * ( front + back ); even += ew; spot += ew * ca;
    exc += E.b * ( front + 0.35 * back ); let H = normalize( q.xyz + V );
    let nh = max( dot( N, H ), 0.0 ); let vh = max( dot( V, H ), 0.0 );
    var brdf = ggx( front, nv, nh, vh, a, f0, edge );
    if( tissue ){
      brdf = ggx( front, nv, nh, vh, max( a * 0.72, 0.022 ), f0, 7.5 ) + ggx( front, nv, nh, vh, max( 0.048, a * 0.44 ), vec3f( 0.0028 ), 7.5 );
      scatter += E * trans * max( 0.0, 0.32 - 0.68 * nl ) * flesh * 0.31831;
      scatter += E0 * gDeep * soft * 0.20 * glow * 0.31831;
    }
    specular += E * front * brdf;
    if( tissue ){
      // 皮下漫射跨越明暗交界，按半球积分归一。表面反射仍用原入射角。
      let wrap = vec3f( 0.45 * trans ) + soft * vec3f( 0.40, 0.29, 0.23 );      // 红光走得最远，明暗交界处先泛出暖色
      let cosine = max( nl + wrap, vec3f( 0.0 ) ) / ( ( 1.0 + wrap ) * ( 1.0 + wrap ) );
      D += E * ( cosine * dif * 0.31830989 + front * brdf );
      continue;
    }
    D += E * front * ( dif * 0.31830989 + brdf );
    D += E * back * 0.31830989 * pow( max( dif, vec3f( 1e-4 ) ), vec3f( 0.62, 0.55, 0.75 ) ) * 0.9;     // 透射光穿过叶肉一程，比反射光更饱和、偏黄绿
  }
  ${GLOW ? `if( orb.w > 0.0 && h.pane > 0.5 ){                                           // 点光：漫射、高光、透射与灯带同一套写法
    let q = glowOn( h.P, orb ); let nl = dot( N, q.xyz ); let front = max( nl, 0.0 ); let back = max( -nl, 0.0 ) * trans; let Ns = select( -N, N, nl > 0.0 );
    var s = 1.0; if( h.mir < 0.5 ){ s = 0.10 + 0.90 * glowShade( h.W, Ns, orbAt.xyz, tD, vpj, ivp, cam, px, frame ); }
    let E0 = glowE( h.P, orb, q.w ); let E = E0 * s; D += E0 * 0.09 * dif * 0.31830989;      // 沙和石头的反弹，背光面不至于全黑
    let H = normalize( q.xyz + V ); let nh = max( dot( N, H ), 0.0 ); let vh = max( dot( V, H ), 0.0 );
    if( tissue ){
      let brdf = ggx( front, nv, nh, vh, max( a * 0.72, 0.03 ), f0, 7.5 ) + ggx( front, nv, nh, vh, max( 0.055, a * 0.44 ), vec3f( 0.0028 ), 7.5 );
      let wrap = vec3f( 0.45 * trans ) + soft * vec3f( 0.40, 0.29, 0.23 ); let cosine = max( nl + wrap, vec3f( 0.0 ) ) / ( ( 1.0 + wrap ) * ( 1.0 + wrap ) );
      scatter += E * trans * max( 0.0, 0.32 - 0.68 * nl ) * flesh * 0.31831; specular += E * front * brdf;
      D += E * ( cosine * dif * 0.31830989 + front * brdf );
    } else {
      D += E * front * ( dif * 0.31830989 + ggx( front, nv, nh, vh, max( a, 0.02 ), f0, edge ) );
      D += E * back * 0.31830989 * pow( max( dif, vec3f( 1e-4 ) ), vec3f( 0.62, 0.55, 0.75 ) ) * 0.9;
    }
  }` : ''}
  var flC = vec3f( 0.0 );
  if( flu > 0.004 && blue > 0.0 ){                                              // 荧光：缸灯的蓝紫光激发、按自身色相再发射，没有它就没有荧光
        let hue = clamp( abs( fract( vec3f( mt.y ) + vec3f( 0.0, 2.0 / 3.0, 1.0 / 3.0 ) ) * 6.0 - 3.0 ) - 1.0, vec3f( 0.02 ), vec3f( 1.0 ) ); flC = hue * flu * 0.31830989 * 2.2;
  }
  ${FLUOR ? 'var S0: SG; if( blue > 0.0 ){ S0 = giSplit( h.P, N, sh ); } else { S0.s = giSH( h.P, N, sh ); }' : 'let S0 = giSH( h.P, N, sh );'} let I = ${EVAL}( S0, N );                            // 球谐只取一次，正面 / 背面 / 反射方向各自求值
  ${FLUOR ? 'D += flC * ( blue * exc + excite( S0, I ) * al.a * kGI );' : ''} var G = I * dif * 0.31830989;
  if( !tissue && trans > 0.01 ){ G += ${EVAL}( S0, -N ) * trans * 0.31830989 * pow( max( dif, vec3f( 1e-4 ) ), vec3f( 0.75, 0.68, 0.85 ) ) * 0.7; }
  // 环境高光：缸内按局部辐照度折算遮蔽
  let R = reflect( -V, N ); let ab = envBrdf( nr.w, nv ); var sp = vec3f( 0.0 );
  if( wet || nr.w > 0.62 ){ sp = ${EVAL}( S0, R ) * 0.31830989; }       // 很粗糙的反射瓣宽到接近半球，直接用已取出的球谐
   else { sp = roomRad( h.P + N * 0.02, R, nr.w, room, yaw, sh, eT, eS, fT ); }
  G += sp * ( f0 * ab.x + ab.y * select( 1.0, 0.1, wet ) );
  var diffuseBack = vec3f( 0.0 );
  if( tissue ){
    diffuseBack = ( ${EVAL}( S0, -N ) * trans * flesh + ( ${EVAL}( S0, -N ) + ${EVAL}( S0, vec3f( 0.0, 1.0, 0.0 ) ) ) * soft * 0.18 * glow ) * 0.31831;
    G += diffuseBack;
    let r = refract( R, waveN( surfHit( h.P, R ), tW, wS ), NW );
    if( R.y > 0.1 && r.y > 0.0 ){
      let glint = scaleLamp( surfHit( h.P, R ), r, nr.w ) * ( 0.014 + 0.05 * metal ) * al.a * ( 1.0 - smoothstep( 0.28, 0.72, nr.w ) );
      D += glint; specular += glint;
    }
    D += scatter;
  }
  if( view > 7.5 ){
    let highlight = specular * kDirect + sp * ( f0 * ab.x + ab.y * select( 1.0, 0.1, wet ) ) * mix( 1.0, al.a, 0.85 ) * kGI;
    return vec4f( select( highlight, scatter * kDirect + diffuseBack * mix( 1.0, al.a, 0.85 ) * kGI, view > 8.5 ), 1.0 );
  }
  gInd = G * mix( 1.0, al.a, 0.85 ) * kGI;
  // 同一世界点、同一批灯和阴影，估计直射焦散的变化。ind.a 存历史亮度的相对修正量，
  // 对数增益限在 ±1/8 档后只跟一半。-1 表示动态遮挡，-2 表示不能沿用背景。
  if( h.pane > 0.5 && h.pane < 3.5 && h.mir < 0.5 ){
    // 静止透光表面也受直射焦散影响。动态、金属和荧光表面不使用这项增益。
    if( all( mt.yz == vec2f( 0.0 ) ) ){
      let part = D.g * kDirect / max( D.g * kDirect + gInd.g, 1e-4 );
      let delta = clamp( ( spot.x - spot.y ) / max( spot.x, 1e-4 ), -1.0, 1.0 );
      gCaDelta = inverseSqrt( clamp( 1.0 - delta * part, 0.91700404, 1.09050773 ) ) - 1.0;
    } else if( mt.z > 0.0 && mt.z < 0.004 ){ gCaDelta = -1.0; }
  }
  // lit.a 用来还原平均照度，近场反弹和背景采样都去掉瞬时焦散。
  return vec4f( D * kDirect, even / max( spot.x, 1e-4 ) );
}`, lit([common, glint]));
// 单独冻结水面做诊断时不能反复补同一帧的焦散变化，保留负值材质标记。
export const indFn = wgslFn('fn getInd( dep: f32, liveWater: f32 ) -> vec4f { return vec4f( gInd, select( gCaDelta, 0.0, liveWater < 0.5 && gCaDelta > -0.5 ) ); }', [common]);

/** 屏幕空间间接光：可见性位掩码（SSILVB，参考 three r181 SSGINode / cdrinmatane SSRT3，MIT）。半分辨率，.rgb = 近场反弹，.a = 远场可见度 */
export const ssgiFn = wgslFn(/* wgsl */`fn ssgi( uvh: vec2f, px: vec2f, tD: texture_depth_2d, tN: texture_2d<f32>, tL: texture_2d<f32>, tI: texture_2d<f32>, tM: texture_2d<f32>, ivp: mat4x4f, cam: vec3f, fwd: vec3f, res: vec2f, frame: f32, pxPerUnit: f32 ) -> vec4f {
  let ip = vec2i( uvh * res - 0.5 ); let uv = ( vec2f( ip ) + 0.5 ) / res;         // 半分辨率像素固定对应 2×2 里的同一个纹素，不落在取整边界上
  let z = textureLoad( tD, ip, 0 ); if( z >= 1.0 ){ return vec4f( 0.0, 0.0, 0.0, 1.0 ); }
  let P = worldAt( uv, z, ivp ); let nr = textureLoad( tN, ip, 0 ); if( nr.w > 1.5 ){ return vec4f( 0.0, 0.0, 0.0, 1.0 ); }
  let me = textureLoad( tM, ip, 0 ).w; let N = normalize( nr.xyz ); let V = normalize( cam - P ); let dist = dot( P - cam, fwd );
  let rt = normalize( worldAt( uv + vec2f( 0.001, 0.0 ), z, ivp ) - P ); let up = normalize( worldAt( uv - vec2f( 0.0, 0.001 ), z, ivp ) - P );
  let R = 0.42; let rp = clamp( R * pxPerUnit / dist, 6.0, 0.11 * res.y ); let jit = ign( px, frame ); let jit2 = ign( px.yx + 37.0, frame );
  // 微距时可取样的世界半径缩小，限制遮挡厚度至半径的一半，避免隔着鱼遮蔽远处的叶片。
  let thickness = min( 0.1, 0.5 * rp * dist / pxPerUnit );
  var gi = vec3f( 0.0 ); var ao = 0.0; let SL = 2; let ST = 3;
  for( var s = 0; s < SL; s++ ){
    let phi = ( f32( s ) + jit ) * 3.14159265 / f32( SL ); let om = vec2f( cos( phi ), sin( phi ) );
    let D = normalize( rt * om.x + up * om.y ); let O = normalize( D - V * dot( D, V ) ); let ax = cross( O, V );
    let pn = N - ax * dot( N, ax ); let ln = max( length( pn ), 1e-4 ); let n = sign( dot( O, pn ) ) * acos( clamp( dot( pn, V ) / ln, -1.0, 1.0 ) );
    var bits = 0u;
    for( var side = -1.0; side < 1.5; side += 2.0 ){
      for( var j = 0; j < ST; j++ ){
        let t = pow( ( f32( j ) + jit2 ) / f32( ST ), 1.8 ) * rp + 1.5;
        let suv = uv + om * vec2f( 1.0, -1.0 ) * side * t / res;
        if( any( suv <= vec2f( 0.0 ) ) || any( suv >= vec2f( 1.0 ) ) ){ break; }
        let ic = vec2i( suv * res ); let sz = textureLoad( tD, ic, 0 ); if( sz >= 1.0 ){ continue; } if( abs( textureLoad( tM, ic, 0 ).w - me ) > 0.004 ){ continue; }      // 不同折射像里的像素在空间上不相邻，不能互相反弹
        let S = worldAt( suv, sz, ivp ); let ds = S - P; let ld = length( ds ); if( ld < 1e-4 || ld > R * 2.0 ){ continue; }
        let l = ds / ld; let b = normalize( ds - V * thickness );
        let t0 = side * acos( clamp( dot( l, V ), -1.0, 1.0 ) ); let t1 = side * acos( clamp( dot( b, V ), -1.0, 1.0 ) );
        let u0 = clamp( ( min( t0, t1 ) - n ) / 3.14159265 + 0.5, 0.0, 1.0 ); let u1 = clamp( ( max( t0, t1 ) - n ) / 3.14159265 + 0.5, 0.0, 1.0 );
        let b0 = u32( u0 * 32.0 ); let cnt = u32( ceil( ( u1 - u0 ) * 32.0 ) ); if( cnt == 0u || b0 > 31u ){ continue; }
        let mask = ( 0xFFFFFFFFu >> ( 32u - min( cnt, 32u ) ) ) << b0; let fresh = mask & ( ~ bits ); bits |= mask;
        let k = f32( countOneBits( fresh ) ) / 32.0;
        if( k > 0.0 ){
          let Ns = textureLoad( tN, ic, 0 ); if( Ns.w > 1.5 ){ continue; }
          let face = smoothstep( -0.05, 0.25, -dot( Ns.xyz, l ) ) * max( dot( N, l ), 0.0 );
          let sl = textureLoad( tL, ic, 0 ); gi += min( sl.rgb * min( sl.a, 4.0 ) + textureLoad( tI, ic, 0 ).rgb, vec3f( 6.0 ) ) * k * face * 1.57;
        }
      }
    }
    ao += 1.0 - f32( countOneBits( bits ) ) / 32.0;
  }
  return vec4f( max( gi, vec3f( 0.0 ) ) / f32( SL ), clamp( ao / f32( SL ) * 1.08, 0.0, 1.0 ) );
}`, [common]);

/** 写了 water.scatter 的缸（海水）：环境内散射取各向平均辐亮度 c0 / 4π，按各通道散射系数着色（短波散得多；蓝光灯是 450 nm 窄带，比宽带蓝通道的重心 480 nm 再多散 (480/450)^4.3 ≈ 1.32 倍）；没写的沿用旧式，着色器逐字不变 */
const SCAT = SCENE.water.scatter;
const seaPhase = SCAT && FISH_V2;
// 礁缸全水体。纯海水与悬浮粒子分别归一化，返回相对各向均匀散射的权重。
// Morel 的 550 nm 纯海水系数换成场景单位。粒子用 Petzold 平均余弦的 HG 近似。
const seawater = wgsl(/* wgsl */`fn seaPhase( cosine: f32 ) -> f32 {
  let c = clamp( cosine, -1.0, 1.0 );
  let g = 0.924;
  let q = 1.0 + g * g - 2.0 * g * c;
  let particles = ( 1.0 - g * g ) * inverseSqrt( q ) / q;
  let pure = ( 1.0 + 0.835 * c * c ) / ( 1.0 + 0.835 / 3.0 );
  return mix( particles, pure, ${f(Math.min(1,0.00193*UNIT_M/SCENE.water.haze))} );
}`);
/** 水中体积光：沿折射后的视线步进，阴影图 + 焦散切出光柱；半分辨率 */
export const volFn = wgslFn(/* wgsl */`fn volume( uvh: vec2f, px: vec2f, tD: texture_depth_2d, tM: texture_2d<f32>, ivp: mat4x4f, cam: vec3f, res: vec2f, frame: f32,
  P0: vec3f, P1: vec3f, M0: mat4x4f, M1: mat4x4f, T0: texture_depth_2d, T1: texture_depth_2d, K: vec3f, lampCol: vec3f, cT: texture_2d<f32>, cS: sampler, sh: ${SH}, dens: f32, kDirect: f32, kCau: f32${GLOW ? ', glow: vec4f' : ''} ) -> vec4f {
  let ip = vec2i( uvh * res - 0.5 ); let uv = ( vec2f( ip ) + 0.5 ) / res; let z = textureLoad( tD, ip, 0 ); let code = textureLoad( tM, ip, 0 ).w; let h = rebuild( uv, z, code, ivp, cam );
  if( h.pane < 0.5 ){ return vec4f( 0.0 ); }
  let d = - mirrorD( h.V, h.mir ); var len = h.path; if( h.mir > 0.5 ){ len = min( len, exitOf( h.E, d ).x ); }
  let n = 6; let dt = len / f32( n ); let j = ign( px, frame ); var S = vec3f( 0.0 );
  let amb = ${SCAT ? 'meanRad( giSH( h.E + d * len * ( 0.2 + 0.6 * j ), vec3f( 0.0, 1.0, 0.0 ), sh ) )' : 'giE( h.E + d * len * ( 0.2 + 0.6 * j ), vec3f( 0.0, 1.0, 0.0 ), sh ) * 0.05'};
  for( var i = 0; i < n; i++ ){
    let t = ( f32( i ) + j ) * dt; let p = h.E + d * t; if( p.y > ${f(WY)} ){ continue; }
    let q = lampGeom( p, P0 ); let q1 = lampGeom( p, P1 );
    let a = q.w * K.x * shadow1( p, vec3f( 0.0 ), M0, T0 ) * pow( causticAt( p, q.xyz, cT, cS, kCau, false ).x, 1.4 ) * 0.97 * ${seaPhase ? 'seaPhase( dot( d, q.xyz ) )' : '( 0.5 + 1.2 * pow( max( dot( d, -q.xyz ) * -1.0, 0.0 ), 3.0 ) )'};
    let b = q1.w * K.y * shadow1( p, vec3f( 0.0 ), M1, T1 ) * ${seaPhase ? 'seaPhase( dot( d, q1.xyz ) )' : '0.6'};
    S += exp( - SIG * t ) * ( lampCol * kDirect * ( a + b ) * lightAtt( p, q.xyz ) * 0.0796 + amb ) * dt;
  }
  ${GLOW ? `if( glow.w > 0.0 ){                                                          // 点光把身边的水照亮：沿视线的积分有解析式，不用步进
    let L = glow.xyz - h.E; let m = dot( L, d ); let r = sqrt( max( dot( L, L ) - m * m, 0.0 ) + 0.0016 );
    S += GLOW_COL * glow.w * 5.0 * exp( - SIG * clamp( m, 0.0, len ) ) * ( atan( ( len - m ) / r ) + atan( m / r ) ) / r * 0.0796;
  }` : ''}
  return vec4f( S * dens * vec3f( ${SCAT ? `${f(SCAT[0])}, ${f(SCAT[1])}, ${f(SCAT[2])} * ( 1.0 + 0.32 * max( 1.0 - lampCol.g / max( lampCol.b, 1e-4 ), 0.0 ) )` : '0.82, 1.0, 1.02'} ), 1.0 );
}`, lit(seaPhase ? [common, seawater] : [common]));

/** 合成：直射 + 间接 ×AO + 近场反弹，水中吸收，体积光，内壁全反射 */
export const compFn = wgslFn(/* wgsl */`fn composite( hasFilm: f32, tFilm: texture_2d<f32>, tMoment: texture_2d<f32>, tLast: texture_2d<f32>, retain: f32, frame: f32, uv: vec2f, px: vec2f, tA: texture_2d<f32>, tN: texture_2d<f32>, tM: texture_2d<f32>, tD: texture_depth_2d, tL: texture_2d<f32>, tI: texture_2d<f32>, tG: texture_2d<f32>, tV: texture_2d<f32>, lS: sampler,
  ivp: mat4x4f, cam: vec3f, res: vec2f, kSS: f32, sh: ${SH}, eT: texture_2d<f32>, eS: sampler, fT: texture_2d<f32>, room: f32, yaw: f32, view: f32, K: vec3f, lampCol: vec3f, face: vec3f, screen: vec3f, tW: texture_2d<f32>, wS: sampler ) -> vec4f {
  gLampE = lampCol; gFace = face; gK = K; gScreen = screen; var tag = 1.0; var filmed = false; var frontFilm = vec4f( 0.0 );
  let ip = vec2i( px ); let z = textureLoad( tD, ip, 0 ); let dl = textureLoad( tL, ip, 0 ); if( z >= 1.0 && entryOf( cam, normalize( worldAt( uv, 0.9999, ivp ) - cam ) ).w < 0.5 ){ return vec4f( dl.rgb, 1.0 ); }
  let nr = textureLoad( tN, ip, 0 ); let mt = textureLoad( tM, ip, 0 ); let al = textureLoad( tA, ip, 0 ); let h = rebuild( uv, z, mt.w, ivp, cam );
  // 半分辨率间接光：按平面距离与法线加权上采样
  var g = vec4f( 0.0 ); var vv = vec3f( 0.0 ); var w = 0.0; let hr = res * 0.5; let c = floor( uv * hr - 0.5 );
  for( var y = 0; y <= 1; y++ ){ for( var x = 0; x <= 1; x++ ){
    let q = ( c + vec2f( f32( x ), f32( y ) ) + 0.5 ) / hr; if( any( q < vec2f( 0.0 ) ) || any( q > vec2f( 1.0 ) ) ){ continue; }
    let fp = vec2i( q * res - 0.5 ); let S = worldAt( ( vec2f( fp ) + 0.5 ) / res, textureLoad( tD, fp, 0 ), ivp ); let sn = textureLoad( tN, fp, 0 ).xyz;
    let k = exp( - abs( dot( S - h.W, nr.xyz ) ) * 60.0 ) * pow( max( dot( sn, nr.xyz ), 0.0 ), 4.0 ) * exp( - 0.35 * dot( uv * hr - ( c + vec2f( f32( x ), f32( y ) ) + 0.5 ), uv * hr - ( c + vec2f( f32( x ), f32( y ) ) + 0.5 ) ) ) + 1e-4;
    g += textureLoad( tG, vec2i( q * hr ), 0 ) * k; vv += textureLoad( tV, vec2i( q * hr ), 0 ).rgb * k; w += k;
  } }
  g /= w; vv /= w; let emis = nr.w > 1.5 || z >= 1.0;
  g = mix( vec4f( 0.0, 0.0, 0.0, 1.0 ), g, kSS ); let dif = al.rgb * al.rgb * ( 1.0 - select( mt.y, 0.0, mt.z > 0.004 ) );
  let ir = textureLoad( tI, ip, 0 ); let ind = ir.rgb;
  var col = dl.rgb; if( ! emis ){ col += ind * g.a + dif * g.rgb; }
  if( view > 7.5 && emis ){ return vec4f( 0.0, 0.0, 0.0, 1.0 ); }
  if( view > 0.5 ){                                                                                           // 通道剥离诊断
    if( view < 1.5 ){ return vec4f( al.rgb * al.rgb, 1.0 ); } if( view < 2.5 ){ return vec4f( nr.xyz * 0.5 + 0.5, 1.0 ); }
    if( view < 3.5 ){ return vec4f( vec3f( nr.w ), 1.0 ); } if( view < 4.5 ){ return vec4f( ind * g.a + dif * g.rgb, 1.0 ); } if( view < 5.5 ){ return vec4f( vec3f( transmission( mt ) ), 1.0 ); } if( view < 6.5 ){ return vec4f( vec3f( g.a ), 1.0 ); } return vec4f( dl.rgb, 1.0 );
  }
  if( h.pane > 0.5 ){
    col *= exp( - SIG * h.path );
    // 鳍片在镜面分光之前入水。近处膜前的散射光按已走水程近似，后续共用单、双镜像路径。
    if( hasFilm > 0.5 ){
      let layer = textureLoad( tFilm, ip, 0 );
      if( layer.a > 0.0001 ){
        filmed = true; let m = textureLoad( tMoment, ip, 0 ).rg / layer.a; let cover = 1.0 - exp( -layer.a );
        // 鳍膜若在首个镜面之前，只有膜后的景物参与镜面分光与水波位移。
        let tint = layer.rgb / layer.a;
        if( h.mir > 0.5 && m.y < exitOf( h.E, -mirrorD( h.V, h.mir ) ).x ){
          frontFilm = vec4f( tint, cover );
        } else { col = mix( col, tint, cover ); }
        vv *= mix( 1.0, clamp( m.y / max( h.path, 0.0001 ), 0.0, 1.0 ), cover );
        // 弥散圆随透过率连续过渡，透明的膜缘不能把整片背景拉进焦平面。
        tag = 3.0 + 128.0 * mix( 1.0 - z, m.x, cover );
      }
    }
    if( h.mir > 0.5 ){                                                                                        // 内壁镜像：临界角外全反射，角内按介质菲涅尔混入缸外
      var d = - mirrorD( h.V, h.mir ); var p = h.E; var T = 1.0; var ext = vec3f( 0.0 ); var run = 0.0; var H1 = p; var d1 = d; let nb = select( 1, 2, h.mir > 3.5 );
      for( var i = 0; i < nb; i++ ){
        let ex = exitOf( p, d ); var n = vec3f( 0.0, -1.0, 0.0 ); if( ex.y > 1.5 ){ n = vec3f( -sign( d.x ), 0.0, 0.0 ); } run += ex.x;
        let H = p + d * ex.x; let n0 = n; if( ex.y < 1.5 ){ n = waveN( H, tW, wS ); H1 = H; d1 = reflect( d, n ); } let Fr = fresnelD( -dot( d, n ), NW );
        var ed = edgeSeen( H, ex.y, sh ); ed.a *= 1.0 - Fr; ext += T * exp( - SIG * run ) * ed.rgb * ed.a; T *= 1.0 - ed.a;
        if( Fr < 0.999 ){ let o = refract( d, n, NW ); ext += T * ( 1.0 - Fr ) * exp( - SIG * run ) * lampSeen( seenRoom( roomOut( H - n * 0.02, o, 0.02, room, yaw, sh, eT, eS, fT ) ), H, o ); }
        T *= Fr; d = reflect( d, n0 ); p = H + d * 1e-4;
      }
      col = ext + col * 0.97 * T;
      // 倒影里缸背的左右边：几何像的边是直的，旁边空路径却按波面晃，一截直、一截弯。按波面反射方向重判，射出侧玻璃的像素改成看到缸外
      if( h.mir < 1.5 && h.P.z < ${f(-HZ+0.012)} ){
        d1 = normalize( vec3f( d1.x, min( d1.y, -0.01 ), d1.z ) ); let e2 = exitOf( H1 + d1 * 1e-4, d1 );
        if( e2.y > 1.5 && e2.y < 3.5 ){
          let H = H1 + d1 * e2.x; let n = vec3f( -sign( d1.x ), 0.0, 0.0 ); let Fr = fresnelD( -dot( d1, n ), NW ); var ed = edgeSeen( H, e2.y, sh ); ed.a *= 1.0 - Fr; let K = T * exp( - SIG * ( run + e2.x ) );
          if( Fr < 0.5 && H.y > bedAt( H.xz ) ){ col = ext + K * ( ed.rgb * ed.a + ( 1.0 - ed.a ) * ( 1.0 - Fr ) * seenRoom( roomOut( H - n * 0.02, refract( d1, n, NW ), 0.02, room, yaw, sh, eT, eS, fT ) ) ); if( frontFilm.a == 0.0 ){ tag = 2.0; } }
        }
      }
    }
    if( frontFilm.a > 0.0 ){ col = mix( col, frontFilm.rgb, frontFilm.a ); }
    col += vv;
  }
  // 定机位只记直接可见的静物亮度。用负半精度正规数编码，幅值位型 0x0400–0x7bff，避开界面标识 2。
  // 高 4 位样本数 0–14，中 3 位状态（0 稳定，1–4 刚露出，5–7 遮挡，每 16 帧递增），低 8 位开方亮度。
  if( tag < 1.5 && ir.a >= -1.0 ){
    var bits = 0u;
    if( retain > 0.5 ){
      let last = textureLoad( tLast, ip, 0 ).a;
      if( last < 0.0 ){ bits = pack2x16float( vec2f( -last, 0.0 ) ) - 1024u; }
    }
    var count = bits >> 11u; var age = ( bits >> 8u ) & 7u; var y8 = bits & 255u;
    if( ir.a > -0.5 ){
      let a0 = ind + dl.rgb * dl.a;
      let cover = dot( a0, vec3f( 0.25, 0.5, 0.25 ) ) / ( 1.0 + max( a0.r, max( a0.g, a0.b ) ) );
      let yp = f32( y8 ) / 255.0; count = min( 14u, count + 1u );
      age = select( select( 0u, age + 1u, age > 0u && age < 4u ), 1u, age >= 5u );
      y8 = u32( round( sqrt( mix( yp * yp, cover, 1.0 / f32( count ) ) ) * 255.0 ) );
    } else {
      age = max( age, 5u ); if( u32( frame ) % 16u == 0u ){ age += 1u; }
      if( age > 7u ){ count = 0u; age = 5u; y8 = 0u; }
    }
    tag = -unpack2x16float( 1024u + ( count << 11u ) + ( age << 8u ) + y8 ).x;
  }
  // 0–1 之间暂存镜面前的膜。二进制缩放保留半精度尾数，界面通道还原。
  if( frontFilm.a > 0.0 ){ tag /= 256.0; }
  // 鱼皮和鳍膜允许弱通道略小于零，见 vividOf
  return vec4f( max( col, vec3f( select( 0.0, -4.0, sliceSkin( mt ) || filmed ) ) ), tag );                                 // a = 2：这个像素已按波面算过出射，界面通道不再挪它
}`, [common]);

/** 界面：水面波动引起的折射 / 反射抖动，玻璃与水面的外表面反射，弯月面 */
/* 鳍膜是逐帧抖动的网点，膜后的背景从网眼里露出来。景深在 TAA 之后按最近的那层（膜，在焦内）取弥散圆，膜后的背景就比鳍外清楚一截，像隔着放大镜。
 * 这里在积累之前，把落在网眼里的背景换成它自己弥散圆内的均值，每帧转一个角度，由 TAA 累积成与鳍外一样的虚化。背景在焦内时不进这一步 */
const behindCode = wgsl(/* wgsl */`
fn behindFin( ip: vec2i, px: vec2f, mx: vec2i, z: f32, blur: f32, frame: f32, focus: f32, nf: vec2f, coc: vec2f, tC: texture_2d<f32>, tM: texture_2d<f32>, tD: texture_depth_2d, rgb: vec3f ) -> vec3f {
  if( filmAtCode( textureLoad( tM, ip, 0 ).w ) ){ return rgb; } var near = false;
  for( var y = -2; y <= 2 && !near; y++ ){ for( var x = -2; x <= 2; x++ ){
    let q = clamp( ip + vec2i( x, y ), vec2i( 0 ), mx ); if( filmAtCode( textureLoad( tM, q, 0 ).w ) && textureLoad( tD, q, 0 ) < z ){ near = true; break; }
  } }
  if( !near ){ return rgb; }
  var sum = min( rgb, vec3f( 40.0 ) ) * 0.1; var w = 0.1; let turn = 6.2831853 * fract( 52.9829189 * fract( dot( px + 5.588238 * ( frame % 64.0 ), vec2f( 0.06711056, 0.00583715 ) ) ) );
  for( var i = 0; i < 8; i++ ){
    let a = turn + f32( i ) * 2.39996323; let j = clamp( vec2i( px + blur * sqrt( ( f32( i ) + 0.5 ) / 8.0 ) * vec2f( cos( a ), sin( a ) ) ), vec2i( 0 ), mx );
    if( filmAtCode( textureLoad( tM, j, 0 ).w ) || cocOf( textureLoad( tD, j, 0 ), focus, nf, coc.x, coc.y ) < blur * 0.5 ){ continue; }       // 鳍、鱼身和别的前景不往背景里掺
    sum += min( textureLoad( tC, j, 0 ).rgb, vec3f( 40.0 ) ); w += 1.0;
  }
  return sum / w;
}
fn filmAtCode( w: f32 ) -> bool { let m = w * 255.0; return m - round( m * ${f(64/255)} ) * ${f(255/64)} > 0.507; }
`, [coc]);

/** 有白水的水域，界面通道要多给一张太阳的阴影图 */
export const FOAM = OPEN && !!SCENE.land?.flow?.foam;
export const faceFn = wgslFn(/* wgsl */`fn interface_( glassReflection: f32, uv: vec2f, px: vec2f, tC: texture_2d<f32>, cS: sampler, tM: texture_2d<f32>, tD: texture_depth_2d, tW: texture_2d<f32>, tN: texture_2d<f32>, ivp: mat4x4f, cam: vec3f, res: vec2f,
  sh: ${SH}, eT: texture_2d<f32>, eS: sampler, fT: texture_2d<f32>, room: f32, yaw: f32, K: vec3f, lampCol: vec3f, face: vec3f, screen: vec3f, view: f32, vpj: mat4x4f, frame: f32, tO0: texture_2d<f32>, tO1: texture_2d<f32>, odd: f32, nf: vec2f, coc: vec2f${FOAM ? ', M0: mat4x4f, T0: texture_depth_2d' : ''} ) -> vec4f {
  gLampE = lampCol; gFace = face; gK = K; gScreen = screen;
  let ip = vec2i( px ); let z = textureLoad( tD, ip, 0 ); let code = textureLoad( tM, ip, 0 ).w; let cc = textureLoad( tC, ip, 0 ); var col = cc.rgb;
  let h = rebuild( uv, z, code, ivp, cam ); if( view > 0.5 ){ return vec4f( col, 1.0 ); }                    // 通道诊断图不叠界面反射
  let fr = select( textureLoad( tO0, vec2i( 0 ), 0 ).r, textureLoad( tO1, vec2i( 0 ), 0 ).r, odd > 0.5 ); let blur = cocOf( z, fr, nf, coc.x, coc.y );
  if( blur > 1.0 ){ col = behindFin( ip, px, vec2i( res ) - 1, z, blur, frame, fr, nf, coc, tC, tM, tD, col ); }
  if( h.pane < 0.5 ){                                                           // 出水的枝、石、水管：水沿着它爬升约 3 mm，这一圈是湿的，凹面映出灯带和缸背
    let up = ( h.W.y - ${f(WY)} ) / ${f(MENISCUS)}; if( z >= 1.0 || up < 0.0 || up > 1.0 || abs( h.W.x ) > ${f(HX-0.004)} || abs( h.W.z ) > ${f(HZ-0.004)} ){ return vec4f( col, 1.0 ); }
    let o = textureLoad( tN, ip, 0 ).xyz; let t = 1.0 - up; let m = normalize( vec3f( o.x, 0.0, o.z ) + vec3f( 0.0, 0.25 + 1.6 * t, 0.0 ) ); let v = normalize( h.W - cam );
    let cover = smoothstep( 0.0, 0.35, t ); let r = reflect( v, m ); let lp = lampPanel( h.W, r ); let refl = mix( roomRad( vec3f( h.W.x, max( h.W.y, ${f(WY+0.01)} ), h.W.z ), r, 0.0, room, yaw, sh, eT, eS, fT ), gFace * ( ${f(PANEL*0.5)} * lp.y ), lp.x );
    let R = fresnelD( max( -dot( v, m ), 0.05 ), 1.0 / NW ); return vec4f( mix( col, col * 0.62 * ( 1.0 - R ) + min( refl, vec3f( 8.0 ) ) * R, cover ), 1.0 );
  }
  let dir = normalize( h.W - cam ); let d = - mirrorD( h.V, h.mir );
  let front = cc.a > 0.0 && cc.a < 1.0;
  var layerTag = select( cc.a, cc.a * 256.0, front ); var S = h.E; var wavy = false;
  if( ( h.mir > 0.5 && h.mir < 1.5 ) || h.mir > 3.5 ){ S = h.E + d * exitOf( h.E, d ).x; wavy = true; } else if( h.pane > 3.5 && h.pane < 4.5 ){ wavy = true; }
  var n = vec3f( 0.0, 1.0, 0.0 );
  if( wavy && !front ){
    let sl = textureSampleLevel( tW, cS, S.xz / vec2f( ${f(HW*2)}, ${f(HD*2)} ) + 0.5, 0.0 ).yz; n = normalize( vec3f( -sl.x, 1.0, -sl.y ) );
    let dist = distance( S, cam ); var amp = 0.35; if( h.mir > 0.5 ){ amp = 1.1; }
    // 斜率 → 屏幕偏移：水面法线偏 δ，折射像移 (n-1)δ·深度，反射像移 2δ·深度
    let dep = min( h.path, 1.4 ); let o = sl * amp * dep * 0.3 / dist; var off = vec2f( o.x, o.y * 0.8 );
    // 靠近画幅边时收小偏移：屏外没有像可取，夹在边上取会把最后一列像素拉成条纹
    let rim = min( uv, 1.0 - uv ); off *= smoothstep( vec2f( 0.0 ), abs( off ) * 2.0 + 1e-5, rim );
    // 偏移后的取样点要仍属于同一张像；撞到前景的鱼、枝就逐步缩短偏移，而不是一下归零（那样倒影会沿轮廓断开）
    for( var k = 1.0; k > 0.1; k *= 0.7 ){
      if( cc.a == 2.0 ){ break; }
      let q = uv + off * k; let iq = vec2i( clamp( q, vec2f( 0.0 ), vec2f( 0.9999 ) ) * res ); let c2 = textureLoad( tM, iq, 0 ).w;
      // 从水面往下看，取到的若是刚没入水面的东西（水管、枝条），它离水面近、本就不该移这么多：按它自己的水下距离限住，否则轮廓外会多一道影子
      if( h.pane > 3.5 && h.mir < 0.5 ){ let zq = textureLoad( tD, iq, 0 ); if( zq < z && distance( worldAt( q, zq, ivp ), h.E ) * 2.0 < dep * k ){ continue; } }
      let candidate = textureLoad( tC, iq, 0 ).a;
      if( abs( c2 - code ) < 0.004 && candidate != 2.0 && !( candidate > 0.0 && candidate < 1.0 ) ){
        // 双线性取样覆盖四个像素。中心落在水面时，邻点仍可能取到前景鱼的轮廓。
        let codes = textureGather( 3, tM, cS, q );
        if( any( abs( codes - vec4f( code ) ) >= vec4f( 0.004 ) ) ){ continue; }
        let tags = textureGather( 3, tC, cS, q );
        if( any( tags == vec4f( 2.0 ) ) || any( ( tags > vec4f( 0.0 ) ) & ( tags < vec4f( 1.0 ) ) ) ){ continue; }
        layerTag = candidate; col = textureSampleLevel( tC, cS, q, 0.0 ).rgb; break;
      }
    }
  }
  if( isPane( h.pane ) ){
    // 水沿着出水的枝条、石头爬升约 2 mm：贴着物体那一圈水面翘起来，映出灯带或墙面，物体和水才是粘在一起的
    if( h.pane > 3.5 && h.mir < 0.5 ){
      let cw = 0.62 + 0.24 * sin( S.x * 2.3 + S.z * 3.1 + 0.8 ) + 0.16 * sin( S.x * 6.1 - S.z * 4.7 + 2.0 ) + 0.10 * sin( S.x * 14.7 + S.z * 11.3 );      // 玻璃上有水垢、油膜，接触角处处不同：爬升高度沿线起伏，映出的灯带才不是一条尺子画的线
      let cl = 1.0 - smoothstep( 0.002 * cw, 0.020 * cw, h.path ); if( cl > 0.0 ){ let o = textureLoad( tN, ip, 0 ).xyz; n = normalize( n + vec3f( o.x, 0.0, o.z ) * cl * cl * 1.3 ); } }
    if( h.pane > 3.5 && h.mir < 0.5 && dir.y > -0.45 ){                          // 掠射时水下那一圈被压成不到一个像素，改从水面找：旁边几毫米内有出水的物体，水面就朝它翘起
      let wpp = distance( worldAt( uv + vec2f( 1.0 / res.x, 0.0 ), min( z, 0.99999 ), ivp ), h.W ) * distance( h.E, cam ) / max( distance( h.W, cam ), 1e-3 ); var best = 1.0; var away = vec2f( 0.0 );
      for( var j = 0; j < 8; j++ ){
        let s = select( -1.0, 1.0, j % 2 == 0 ); var q = vec2f( s * ( 0.003 + 0.006 * f32( j / 2 ) ) / wpp, 0.0 ); if( j > 5 ){ q = vec2f( 0.0, -1.5 * f32( j - 5 ) ); }
        let iq = clamp( vec2i( px + q ), vec2i( 0 ), vec2i( res ) - 1 ); if( textureLoad( tM, iq, 0 ).w > 0.004 ){ continue; } let zq = textureLoad( tD, iq, 0 ); if( zq >= 1.0 ){ continue; }
        let S = worldAt( ( vec2f( iq ) + 0.5 ) / res, zq, ivp ); if( S.y < ${f(WY-0.004)} || S.y > ${f(WY+0.3)} || abs( S.z ) > ${f(HZ-0.004)} ){ continue; } let g = h.E.xz - S.xz; let dd = length( g ); if( dd < best ){ best = dd; away = g / max( dd, 1e-4 ); }
      }
      if( best < 0.05 ){ let k = 0.75 * exp( - best / 0.0110 ); n = normalize( n + vec3f( away.x, 0.0, away.y ) * k ); }        // 毛细长度 2.7 mm
    }
    var m = paneN( h.pane ); if( h.pane > 3.5 ){ m = n; }
    let ci = max( -dot( dir, m ), 0.001 ); var R = fresnelD( ci, 1.0 / NW ); if( h.pane < 3.5 ){ R = 1.0 - ( 1.0 - fresnelD( ci, 1.0 / 1.52 ) ) * ( 1.0 - 0.004 ); }
    var r = reflect( dir, m ); if( h.pane > 3.5 ){ r.y = max( r.y, 0.03 ); r = normalize( r ); }            // 波面很斜时反射线会扎回水里，按贴着水面出射处理
    var refl = roomRad( h.E + m * 0.03, r, 0.0, room, yaw, sh, eT, eS, fT );
    let lp = lampPanel( h.E, r ); refl = mix( refl, gFace * ( ${f(PANEL)} * lp.y ), lp.x );                                                  // 灯具发光面的实形反射
    if( h.pane > 3.5 && h.mir < 0.5 && ${OPEN ? '' : 'dir.y > -0.2 && '}r.z < -0.05 ){            // 掠射时水面近乎镜子，映出的是露出水面的枝条本身：沿反射线在屏幕上走 10 步，深度对得上就取那里的颜色
      let t = ${OPEN ? 'min( 2.6, 1.6 / r.y )' : `min( ( h.E.z + ${f(HZ-0.01)} ) / -r.z, 2.0 )`}; let a = vpj * vec4f( h.E, 1.0 ); let b = vpj * vec4f( h.E + r * t, 1.0 );
      let sa = vec3f( a.xy, 1.0 ) / a.w; let sb = vec3f( b.xy, 1.0 ) / b.w; var w0 = a.w;
      ${OPEN ? 'let jit = ign( px, frame ); ' : ''}for( var i = 1; i <= ${OPEN ? 28 : 10}; i++ ){
        let s = mix( sa, sb, ${OPEN ? '( f32( i ) - jit ) / 28.0' : 'f32( i ) / 10.0'} ); let w1 = 1.0 / s.z; let q = vec2f( s.x, -s.y ) * 0.5 + 0.5; if( any( q < vec2f( 0.0 ) ) || any( q >= vec2f( 1.0 ) ) ){ break; }
        let iq = vec2i( q * res ); let zq = textureLoad( tD, iq, 0 ); let wq = ${f(+(EYE.near*EYE.far).toFixed(4))} / ( ${f(EYE.far)} - ${f(+(EYE.far-EYE.near).toFixed(4))} * zq );     // 相机 near ${EYE.near} / far ${EYE.far}
        if( zq < 1.0 && wq > w0 - 0.03 && wq < w1 + 0.03 && textureLoad( tM, iq, 0 ).w < 0.004${OPEN ? '' : ` && worldAt( q, zq, ivp ).z > ${f(0.03-HZ)}`} ){ refl = textureLoad( tC, iq, 0 ).rgb; break; }
        w0 = w1;
      }
    }
    if( h.pane < 3.5 ){
      col = col * ( 1.0 - R ) * vec3f( 0.965, 0.985, 0.975 ) + min( refl, vec3f( 12.0 ) ) * R * select( 1.0, glassReflection, h.pane < 1.5 );                   // 低铁玻璃仍带一丝青绿
      let wl = textureSampleLevel( tW, cS, h.E.xz / vec2f( ${f(HW*2)}, ${f(HD*2)} ) + 0.5, 0.0 ).x; let y = h.E.y - ${f(WY)} - wl * 0.4;
      // 弯月面：水沿玻璃爬升约 2 mm，截面是一小段凹面镜，上沿一条细亮线映出灯带，其下把背后的像倒过来压暗
      let t = ( y + 0.006 ) / 0.006; let men = select( 0.0, pow( max( t, 0.0 ), 4.0 ), y < 0.0 && t > 0.0 ); let dk = smoothstep( -0.013, -0.006, y ) * ( 1.0 - smoothstep( -0.005, -0.002, y ) );
      if( men > 0.0 || dk > 0.0 ){ col = col * ( 1.0 - 0.45 * dk ) + ( giE( vec3f( h.E.x * 0.98, ${f(WY-0.05)}, h.E.z * 0.9 ), vec3f( 0.0, 1.0, 0.0 ), sh ) * 0.22 + gFace * ( ${f(PANEL*0.0013)} * zoneAt( h.E.x ) ) ) * men; }
    } else { col = col * ( 1.0 - R ) + min( refl, vec3f( 12.0 ) ) * R${OPEN ? ` + min( sunGlint( r, ${FOAM ? '0.0045' : '0.0009'} ) * R, vec3f( 40.0 ) )` : ''}; ${FOAM ? foamOver : ''}}
  }
  return vec4f( col, select( min( 0.0, cc.a ), layerTag, layerTag >= 3.0 ) );
}`, [common, coc, behindCode]);

// 鱼移开后，背景只有少量抖动样本。按当前九宫格拟合去焦散亮度与成片颜色的关系，
// 用遮挡前的静物亮度估计缺少的覆盖。邻域含动态物、需外推或相关性低时，保留当前结果。
const revealCode = wgsl(/* wgsl */`
fn reveal( ip: vec2i, mx: vec2i, tL: texture_2d<f32>, tI: texture_2d<f32>, tC: texture_2d<f32>, mu: vec3f, sd: vec3f, lo: vec3f, hi: vec3f, n: f32, rgb: vec3f ) -> vec3f {
  let state = textureLoad( tC, ip, 0 ).a; if( state >= 0.0 ){ return rgb; }
  let bits = pack2x16float( vec2f( -state, 0.0 ) ) - 1024u; let mass = f32( bits >> 11u );
  if( mass < n + 2.0 ){ return rgb; }
  let y8 = f32( bits & 255u ) / 255.0; let prior = y8 * y8;
  var recent = false;
  var sx = 0.0; var sxx = 0.0; var crossY = vec3f( 0.0 ); var low = 1.0; var high = 0.0;
  for( var j = -1; j <= 1; j++ ){ for( var i = -1; i <= 1; i++ ){
    let q = clamp( ip + vec2i( i, j ), vec2i( 0 ), mx ); let gi = textureLoad( tI, q, 0 );
    if( gi.a < -0.5 ){ return rgb; }
    let dl = textureLoad( tL, q, 0 ); let a0 = gi.rgb + dl.rgb * dl.a;
    let x = dot( a0, vec3f( 0.25, 0.5, 0.25 ) ) / ( 1.0 + max( a0.r, max( a0.g, a0.b ) ) );
    low = min( low, x ); high = max( high, x ); sx += x; sxx += x * x;
    let seen = textureLoad( tC, q, 0 );
    let mark = ( ( pack2x16float( vec2f( -seen.a, 0.0 ) ) - 1024u ) >> 8u ) & 7u;
    recent = recent || ( seen.a < 0.0 && mark > 0u && mark < 5u );
    let c = seen.rgb; let t = c / ( 1.0 + max( c.r, max( c.g, c.b ) ) );
    crossY += x * vec3f( dot( t, vec3f( 0.25, 0.5, 0.25 ) ), dot( t, vec3f( 0.5, 0.0, -0.5 ) ), dot( t, vec3f( -0.25, 0.5, -0.25 ) ) );
  } }
  let meanX = sx / 9.0; let vx = sxx / 9.0 - meanX * meanX; let cov = crossY / 9.0 - meanX * mu;
  if( !recent || prior < low || prior > high || vx <= 0.0 || cov.x <= 0.0 ){ return rgb; }
  let fit = min( 1.0, cov.x * cov.x / ( vx * sd.x * sd.x + 1e-12 ) );
  let weight = ( mass - n ) / mass * fit * vx / ( vx + 0.04 * meanX * meanX );
  let pred = clamp( mu + cov * ( ( prior - meanX ) / ( vx + 1e-6 ) ), lo, hi );
  let t = rgb / ( 1.0 + max( rgb.r, max( rgb.g, rgb.b ) ) );
  let k = vec3f( dot( t, vec3f( 0.25, 0.5, 0.25 ) ), dot( t, vec3f( 0.5, 0.0, -0.5 ) ), dot( t, vec3f( -0.25, 0.5, -0.25 ) ) );
  let o = mix( k, pred, weight ); let c = max( vec3f( 0.0 ), vec3f( o.x + o.y - o.z, o.x + o.z, o.x - o.y - o.z ) );
  return c / max( 1.0 - max( c.r, max( c.g, c.b ) ), 1e-3 );
}`);

export const taaFn = wgslFn(/* wgsl */`fn taa( tFilm: texture_2d<f32>, tMoment: texture_2d<f32>, tL: texture_2d<f32>, tI: texture_2d<f32>, uv: vec2f, px: vec2f, tC: texture_2d<f32>, tH: texture_2d<f32>, hS: sampler, tVel: texture_2d<f32>, tM: texture_2d<f32>, tD: texture_depth_2d, res: vec2f, reset: f32, par: f32, jitter: vec2f ) -> vec4f {
  let ip = vec2i( px ); let mx = vec2i( res ) - 1; var bz = 2.0; var bo = vec2i( 0 ); var m1 = vec3f( 0.0 ); var m2 = vec3f( 0.0 ); var cur = vec3f( 0.0 );
  var mn = vec3f( 1e9 ); var mxc = vec3f( -1e9 ); var alignedK = vec3f( 0.0 ); var splineK = vec3f( 0.0 ); var sheetK = vec3f( 0.0 ); var sheetW = 0.0; var restW = 0.0; var beside = false;
  for( var y = -1; y <= 1; y++ ){ for( var x = -1; x <= 1; x++ ){
    let q = clamp( ip + vec2i( x, y ), vec2i( 0 ), mx ); let z = textureLoad( tD, q, 0 ); if( z < bz ){ bz = z; bo = q; }
    let c = textureLoad( tC, q, 0 ); let sheet = c.a >= 3.0; beside = beside || sheet; let t = c.rgb / ( 1.0 + max( c.r, max( c.g, c.b ) ) );
    let k = vec3f( dot( t, vec3f( 0.25, 0.5, 0.25 ) ), dot( t, vec3f( 0.5, 0.0, -0.5 ) ), dot( t, vec3f( -0.25, 0.5, -0.25 ) ) );
    let wt = max( vec2f( 0.0 ), vec2f( 1.0 ) - abs( vec2f( f32( x ), f32( y ) ) - jitter ) );
    let u = vec2f( f32( x ), f32( y ) );
    // 膜这一层画的时候没有抖动，再按抖动量移回去反而会晃，它的权重不移位，和其余邻点分开累加。
    let off = select( jitter, vec2f( 0.0 ), sheet ); let b = select( 0.5 * ( 0.5 + u * off ) * ( 0.5 + u * off ), 0.75 - off * off, u == vec2f( 0.0 ) );
    if( sheet ){ sheetK += k * b.x * b.y; sheetW += b.x * b.y; } else { splineK += k * b.x * b.y; restW += b.x * b.y; }
    alignedK += k * ( wt.x * wt.y );
    m1 += k; m2 += k * k; mn = min( mn, k ); mxc = max( mxc, k ); if( x == 0 && y == 0 ){ cur = k; }
  } }
  let mu = m1 / 9.0; let sd = sqrt( max( m2 / 9.0 - mu * mu, vec3f( 0.0 ) ) );
  // 鳍膜不进 G-buffer，速度从前向层取。盖得很淡时看到的主要是底下的东西，仍按底下的速度走
  var v = textureLoad( tVel, bo, 0 ).xy;
  if( textureLoad( tC, ip, 0 ).a >= 3.0 ){ let tau = textureLoad( tFilm, ip, 0 ).a; if( tau > 0.3 ){ v = textureLoad( tMoment, ip, 0 ).zw / tau; } }
  let p = uv - v; let spd = length( v * res ); let tag = floor( min( spd * 4.0, 31.0 ) );      // a = 这一帧的速度档（¼ 像素一档）+ 已积累帧数 / 32
  // 负号标记这个像素上有膜，绝对值仍是速度档和已积累帧数。
  // 二次 B 样条按当帧投影抖动积分一个像素的覆盖，权重和为 1。无抖动原帧不做滤波。
  let mine = textureLoad( tC, ip, 0 ).a >= 3.0; let side = select( 1.0, -1.0, mine ); if( beside ){ splineK = sheetK + splineK * ( 1.0 - sheetW ) / max( restW, 1e-4 ); if( sheetW > 0.999 ){ splineK = sheetK; } }      // 膜占的份额不随抖动变，边缘才不晃
  let zc = vec3f( splineK.x + splineK.y - splineK.z, splineK.x + splineK.z, splineK.x - splineK.y - splineK.z );
  let recon = zc / max( 1.0 - max( zc.r, max( zc.g, zc.b ) ), 1e-3 );
  let firstFilm = select( textureLoad( tC, ip, 0 ).rgb, recon, any( jitter != vec2f( 0.0 ) ) );
  if( reset > 0.5 || any( p < vec2f( 0.0 ) ) || any( p > vec2f( 1.0 ) ) ){ return vec4f( select( textureLoad( tC, ip, 0 ).rgb, firstFilm, mine ), side * ( tag + 1.0 / 32.0 ) ); }
  // 在像素空间求基点和权重，在四个像素正中 gather。直接用 p 取样时，硬件舍入和 fract(p*res-0.5) 在 4K 下会差一行。
  let sp = px - v * res; let t1 = floor( sp - 0.5 ) + 0.5; let gw = sp - t1;
  let gs = textureGather( 3, tH, hS, ( t1 + 0.5 ) / res ); let ga = abs( gs );
  // 膜刚到或刚走：历史落点上多半不是同一层，从当前帧重新积累。落点只沾到一点边的不清空，否则膜外一圈会一直露出单帧锯齿
  let share = dot( vec4f( ( 1.0 - gw.x ) * gw.y, gw.x * gw.y, gw.x * ( 1.0 - gw.y ), ( 1.0 - gw.x ) * ( 1.0 - gw.y ) ), select( vec4f( 0.0 ), vec4f( 1.0 ), gs < vec4f( 0.0 ) ) );
  if( mine != ( share > 0.5 ) ){ return vec4f( firstFilm, side * ( tag + 1.0 / 32.0 ) ); }
  let ha = select( select( ga.w, ga.z, gw.x > 0.5 ), select( ga.x, ga.y, gw.x > 0.5 ), gw.y > 0.5 );
  let g = mix( 2.2, 1.35, clamp( spd * 0.5, 0.0, 1.0 ) );
  let lo = max( mu - sd * g, mn - sd * 0.6 ); let hi = min( mu + sd * g, mxc + sd * 0.6 );
  let ht0 = floor( ha ) * 0.25; let ct0 = tag * 0.25;
  // 前景移开后也可能露出仍在缓动的表面。旧速度档下界须超过当前速度的两倍，以免在同一档边界反复清空。
  if( !mine && ct0 == 0.0 && ht0 > max( par, 2.0 * spd ) ){
    var first = textureSampleLevel( tC, hS, uv + jitter / res, 0.0 ).rgb;
    if( spd == 0.0 ){ first = reveal( ip, mx, tL, tI, tC, mu, sd, lo, hi, 1.0, first ); }
    return vec4f( first, tag + 1.0 / 32.0 );
  }
  var gone = ht0 - ct0 > 0.40 + 0.30 * ht0;
  if( gone ){ var c4 = 0; for( var i = 0; i < 4; i++ ){ let o = select( vec2i( 0, i * 10 - 25 ), vec2i( i * 10 - 5, 0 ), i < 2 ); if( floor( abs( textureLoad( tH, clamp( vec2i( p * res ) + o, vec2i( 0 ), mx ), 0 ).a ) ) * 0.25 > ht0 * 0.6 ){ c4 += 1; } } gone = c4 > 1; }
  // 反过来：现在是游鱼，历史那四个点里却有静的 → 上一帧那里是挡在前面的枝条或叶子，鱼刚从后面出来。不作废的话，遮挡物的颜色会按鱼速一格一格抄到鱼身上，像梳齿
  let hm = floor( min( min( ga.x, ga.y ), min( ga.z, ga.w ) ) ) * 0.25; var fresh = ct0 - hm > 0.40 + 0.30 * ct0 + par;      // 镜头平移时静物之间也有速度差，par 把这部分扣掉，否则环绕镜头里每条遮挡边都会反复清空历史
  let dg = textureLoad( tI, ip, 0 ).a;
  // 低透光的细纹和镂空膜用四点插值，膜仍按原来的时间权重积累。
  let front = textureLoad( tM, bo, 0 ); let fm = front.w * 255.0;
  let film = fm - round( fm * ${f(64/255)} ) * ${f(255/64)} > 0.507;
  let skin = sliceSkin( textureLoad( tM, ip, 0 ) ); let floor0 = vec3f( select( 0.0, -4.0, skin || beside || sliceSkin( front ) ) );      // 鱼的明黄、橙红在线性 sRGB 里蓝通道是负的，鳍膜同样不能截到 0
  // 只补偿投影的亚像素位移，零抖动时严格取原样本，历史长度与其他不透明物体一致。
  if( skin || beside ){ cur = select( alignedK, splineK, any( jitter != vec2f( 0.0 ) ) ); }
  let fine = front.x < 0.075 || film;
  let detail = !mine && dg == -1.0 && fine;
  let relative = max( spd - par, 0.0 ) / max( spd, 1e-4 );
  let phase = gw * ( 1.0 - gw );
  let f = gw; var w0 = f * ( -0.5 + f * ( 1.0 - 0.5 * f ) ); var w1 = 1.0 + f * f * ( -2.5 + 1.5 * f ); var w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) ); var w3 = f * f * ( -0.5 + 0.5 * f );
  // 四点拉格朗日与 Catmull-Rom 相差一项三阶差分，五次双线性采样仍然共用。
  if( detail ){
    let e = phase * ( 1.0 - 2.0 * gw ) / 6.0;
    w0 += e; w1 -= 3.0 * e; w2 += 3.0 * e; w3 -= e;
  }
  let w12 = w1 + w2; let a0 = ( t1 - 1.0 ) / res; let a3 = ( t1 + 2.0 ) / res; let a12 = ( t1 + w2 / w12 ) / res;
  var h = textureSampleLevel( tH, hS, vec2f( a12.x, a12.y ), 0.0 ) * ( w12.x * w12.y ) + textureSampleLevel( tH, hS, vec2f( a12.x, a0.y ), 0.0 ) * ( w12.x * w0.y ) + textureSampleLevel( tH, hS, vec2f( a0.x, a12.y ), 0.0 ) * ( w0.x * w12.y )
        + textureSampleLevel( tH, hS, vec2f( a3.x, a12.y ), 0.0 ) * ( w3.x * w12.y ) + textureSampleLevel( tH, hS, vec2f( a12.x, a3.y ), 0.0 ) * ( w12.x * w3.y );
  h /= ( w12.x * w12.y + w12.x * w0.y + w0.x * w12.y + w3.x * w12.y + w12.x * w3.y );
  // 透光表面缓动时，限制三次插值负瓣产生的越界颜色，避免每帧向暗侧累积。
  let slowSheet = !mine && front.x > 0.0 && !film && ct0 == 0.0 && spd > 0.0;
  if( slowSheet ){
    let base = vec2i( t1 - 0.5 );
    let a = textureLoad( tH, clamp( base, vec2i( 0 ), mx ), 0 ).rgb;
    let b = textureLoad( tH, clamp( base + vec2i( 1, 0 ), vec2i( 0 ), mx ), 0 ).rgb;
    let c = textureLoad( tH, clamp( base + vec2i( 0, 1 ), vec2i( 0 ), mx ), 0 ).rgb;
    let d = textureLoad( tH, clamp( base + vec2i( 1, 1 ), vec2i( 0 ), mx ), 0 ).rgb;
    h = vec4f( clamp( h.rgb, min( min( a, b ), min( c, d ) ), max( max( a, b ), max( c, d ) ) ), h.a );
  }
  // 鱼背掠过像素边缘时，远侧两点可能全是静物。只在近侧一整行或列都同速时沿边重投影，
  // 丢弃被遮挡的两点。膜、静止或缓动背景仍由前面的重露检查清空。
  var historyUV = gw;
  if( fresh && skin && tag >= 1.0 && !gone ){
    let sameSpeed = floor( ga ) == vec4f( tag );
    let row = select( sameSpeed.w && sameSpeed.z, sameSpeed.x && sameSpeed.y, gw.y > 0.5 );
    let col = select( sameSpeed.w && sameSpeed.x, sameSpeed.z && sameSpeed.y, gw.x > 0.5 );
    if( row || col ){
      if( row && ( !col || abs( gw.y - 0.5 ) > abs( gw.x - 0.5 ) ) ){ historyUV.y = round( gw.y ); }
      else { historyUV.x = round( gw.x ); }
      h = textureSampleLevel( tH, hS, ( t1 + historyUV ) / res, 0.0 );
      fresh = false;
    }
  }
  let gain = select( 1.0, 1.0 + dg, !mine && dg > -0.5 && !gone && !fresh );
  let hc = max( h.rgb * gain, floor0 ); let ht = hc / ( 1.0 + max( hc.r, max( hc.g, hc.b ) ) );
  var hk = vec3f( dot( ht, vec3f( 0.25, 0.5, 0.25 ) ), dot( ht, vec3f( 0.5, 0.0, -0.5 ) ), dot( ht, vec3f( -0.25, 0.5, -0.25 ) ) );
  let cl = clamp( hk, lo, hi );
  let hit = length( cl - hk ) < 1e-4; let gn = fract( ga ) * 32.0; let hn = mix( mix( gn.w, gn.z, historyUV.x ), mix( gn.x, gn.y, historyUV.x ), historyUV.y ); var n = min( select( hn * 0.6, hn, hit ) + 1.0, 24.0 ); hk = cl;
  if( fresh ){
    n = 1.0;
    // 历史仍全部清空。前景速度向外扩了一格，首帧先把抖动的投影移回像素中心，减少亮边外溢。
    if( !skin && !mine && front.z > 0.0 && front.z < 0.004 && fine ){
      cur = mix( alignedK, mu, select( 0.5, 0.25, film && dg != -1.0 ) );
    } else if( !skin && !mine ){ cur = mix( cur, mu, 0.6 ); }
  }
  // 镂空膜首帧已在上面做过一次邻域混合。后续逐步减轻空间滤波，交给时间累积。
  if( film && !fresh ){ cur = mix( cur, mu, mix( 0.92, 0.5, clamp( ( n - 2.0 ) / 10.0, 0.0, 1.0 ) ) ); }
  // 一维半像素偏移、四像素周期的幅度损失为 1 - 5√2/8，约为 1/8。用相位抛物线近似，只对相对运动补偿。
  let loss = select( 0.0, relative * 0.5 * max( phase.x, phase.y ), detail && !film );
  if( gone ){ n = min( n, 2.0 ); cur = mix( cur, mu, 0.5 ); }                     // 重新积累；头一帧掺邻域均值，免得露出单帧锯齿
  // 鳞片和窄色带的光泽随视角改变。让当前皮肤保留约四分之一权重，避免旧高光沿体轴拖动。
  // 膜没有抖动，积累只为压住边缘的闪。游起来以后历史每帧重采样会发虚，看的又是动态，当前帧多占一些。
  let sheer = 0.07 + min( spd * 0.25, 0.28 );
  let w = max( 1.0 / n, max( select( select( 0.045, 0.24, skin ), sheer, mine ), loss ) ); var o = mix( hk, cur, w );
  if( slowSheet ){
    // 新增权重使用去抖动样本，原始样本占比最低仍有 0.025。贴近速度档两端时平滑退回。
    let extra = max( 0.0, 0.125 - w ) * clamp( min( spd * 12.0, ( 0.25 - spd ) * 20.0 ), 0.0, 1.0 );
    o += extra * ( 1.25 * alignedK - 0.25 * cur - hk );
  }
  let rgb = vec3f( o.x + o.y - o.z, o.x + o.z, o.x - o.y - o.z ); let c = max( rgb, floor0 );
  var resolved = c / max( 1.0 - max( c.r, max( c.g, c.b ) ), 1e-3 );
  if( !mine && spd == 0.0 && hn >= 1.0 && hn <= 3.0 && hn == floor( hn ) ){
    resolved = reveal( ip, mx, tL, tI, tC, mu, sd, lo, hi, n, resolved );
  }
  return vec4f( resolved, side * ( tag + n / 32.0 ) );
}`, [common, revealCode]);

/** HDRI 预滤波：一档粗糙度一条带，GGX 重要性采样 */
export const prefilterFn = wgslFn(/* wgsl */`fn prefilter( uv: vec2f, T: texture_2d<f32>, S: sampler ) -> vec4f {
  let l = floor( uv.y * 6.0 ); let v = fract( uv.y * 6.0 ); let r = l / 5.0; let th = ( 0.5 - v ) * 3.14159265; let ph = ( uv.x - 0.5 ) * 6.2831853;
  let N = vec3f( cos( th ) * cos( ph ), sin( th ), cos( th ) * sin( ph ) );
  if( l < 0.5 ){ return vec4f( min( textureSampleLevel( T, S, vec2f( uv.x, v ), 0.0 ).rgb, vec3f( 80.0 ) ), 1.0 ); }
  let a = r * r; var c = vec3f( 0.0 ); var w = 0.0; let up = select( vec3f( 0.0, 1.0, 0.0 ), vec3f( 1.0, 0.0, 0.0 ), abs( N.y ) > 0.99 ); let X = normalize( cross( up, N ) ); let Y = cross( N, X );
  let sz = f32( textureDimensions( T ).x );
  for( var i = 0; i < 256; i++ ){
    let e1 = ( f32( i ) + 0.5 ) / 256.0; let e2 = fract( f32( i ) * 0.61803399 ); let ct = sqrt( ( 1.0 - e1 ) / ( 1.0 + ( a * a - 1.0 ) * e1 ) ); let st = sqrt( 1.0 - ct * ct );
    let H = X * ( st * cos( 6.2831853 * e2 ) ) + Y * ( st * sin( 6.2831853 * e2 ) ) + N * ct; let L = reflect( -N, H ); let nl = dot( N, L ); if( nl <= 0.0 ){ continue; }
    let D = a * a / ( 3.14159265 * pow( ct * ct * ( a * a - 1.0 ) + 1.0, 2.0 ) ); let lod = 0.5 * log2( 4.0 / ( 256.0 * D * 0.25 ) / ( 12.566 / ( sz * sz * 0.5 ) ) ) + 1.0;
    let q = vec2f( fract( atan2( L.z, L.x ) * 0.15915494 + 0.5 ), 0.5 - asin( clamp( L.y, -1.0, 1.0 ) ) * 0.31830989 );
    c += min( textureSampleLevel( T, S, q, lod ).rgb, vec3f( 80.0 ) ) * nl; w += nl;
  }
  return vec4f( c / w, 1.0 );
}`);
