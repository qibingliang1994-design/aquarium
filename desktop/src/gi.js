/* ================================================================
 * 多反弹全局光照：体素场 + 辐照度探针（DDGI 思路，计算着色器）
 *   1. inject：每个体素 = 反照率 ×（缸灯直射·阴影图 + 上一帧探针辐照度）→ 光可以无限次反弹
 *   2. trace： 每个探针每帧射 RAYS 条光线，在体素里行进；碰到水面 / 侧玻璃按临界角全反射，否则出缸
 *   3. 结果投到 L1 球谐，按滞后系数累积。缸内一组密探针，室内一组疏探针（墙、地、桌面由缸体真实点亮）
 * 缸灯、室内光都是 uniform，调光时全场间接光按比例跟着变；正在调的时候把累积的历史压短，间接光才不落在直射后面
 * ================================================================ */
import { Vector3 } from 'three/webgpu';
import { instancedArray, wgsl, wgslFn, instanceIndex, texture, uniform } from 'three/tsl';
import { HW, HD, WY, HX, HZ, FLOOR_Y, OPEN, WALL_Z } from './dims.js';
import { SCENE } from './scenes/index.js';
import { GRID } from './voxelize.js';
import { F } from './frame.js';
import { opticsCode } from './gbuffer.js';
import { LAMPS, LAMP_Y, NEAR, FAR, SEG } from './lamps.js';
import { skyBounce, sunLamp } from './nature/shade.wgsl.js';

export const PT = { n:OPEN ? [32,6,23] : [18,10,8], lo:[-HX+0.06,0.1,-HZ+0.05], hi:[HX-0.06,WY-0.03,HZ-0.05] };
export const PR = OPEN ? { n:[14,4,11], lo:[-HW-1.4,WY+0.55,-HD-1.4], hi:[HW+1.4,WY+3.0,HD+1.4] } : { n:[12,9,10], lo:[-5.2,FLOOR_Y+0.08,WALL_Z+0.06], hi:[5.2,3.6,4.6] };
/** 追光每步多长：默认缸约一格，自然水域的格子更大，步子跟着放大 */
const STEP = OPEN ? GRID.cell*0.95 : 0.036;
/** 有珊瑚的缸多一份荧光体素，探针里荧光也单独记：历史里第 5 个 vec4 是总量，方向放在 L1 三项空着的 w 里（三色共用一个方向）。
 * 着色时逐像素读 8 个探针，读取和拆解都很贵，所以另存一份压好的给它读：前 4 组是灯光与荧光的总量，和没有荧光的缸同一套代码；
 * 荧光藏在空着的三个 w 里，只有缸内物件表面（giSplit）才拆开算。水体、玻璃、室内反射用总量就够。
 * 球谐在背光面要截到正数，荧光与灯光混在一起截，红绿两路就不等于各通道单开之和（砂面差 7%），分开截才可加。
 * 它的 w 是激发光：只有缸灯的蓝紫光算，室内光与荧光自己发出的蓝都不算，否则关了灯珊瑚还会被窗外的光点亮 */
export const FLUOR = !!SCENE.corals?.length;
const STRIDE = FLUOR ? 5 : 4, TINY = '6.2e-5';                          // 压好的 w 仍按浮点数搬运，不能凑出非规格数（显卡可能清零）或 NaN：高半位不小于半精度最小规格数
const NT = PT.n[0]*PT.n[1]*PT.n[2], NR = PR.n[0]*PR.n[1]*PR.n[2], RAYS = 72;
const ENV_W = 64, ENV_H = 32;
const f = v => { const s = String(v); return /[.e]/.test(s) ? s : `${s}.0`; }, v3 = a => `vec3f(${a.map(f).join(',')})`, i3 = a => `vec3i(${a.join(',')})`;

/** 探针插值。split = 同时取出荧光那一份 */
const shAtSrc = split => /* wgsl */`fn shAt${split ? '2' : ''}( P: vec3f, N: vec3f, sh: ptr<storage, array<vec4f>, read_write>, n: vec3i, lo: vec3f, hi: vec3f, off: i32 ) -> ${split ? 'SG' : 'SH'} {
  let g = clamp( ( P - lo ) / ( hi - lo ), vec3f( 0.0 ), vec3f( 1.0 ) ) * vec3f( n - 1 );
  let b = min( vec3i( floor( g ) ), n - 2 ); let w = g - vec3f( b );
  var c0 = vec3f(0.0); var cx = vec3f(0.0); var cy = vec3f(0.0); var cz = vec3f(0.0); var tw = 0.0;${split ? ' var gl = vec3f(0.0); var ge = vec4f(0.0);' : ''}
  let cell = ( hi - lo ) / vec3f( n - 1 );
  for( var i = 0; i < 8; i++ ){
    let o = vec3i( i & 1, ( i >> 1 ) & 1, ( i >> 2 ) & 1 );
    let q = b + o; let k = mix( 1.0 - w, w, vec3f( o ) );
    let dir = lo + vec3f( q ) * cell - P;                                      // 背向法线的探针降权，减少穿墙漏光
    let nd = dot( normalize( dir + N * 0.02 + 1e-5 ), N ) * 0.5 + 0.5;
    let id = ( off + q.x + n.x * ( q.y + n.y * q.z ) ) * 4;
    let a = (*sh)[ id ];
    let ww = max( k.x * k.y * k.z, 1e-4 ) * ( nd * nd + 0.08 ) * ( 0.02 + a.w );   // a.w = 探针有效度（埋在石头里的趋近 0）
    ${split ? `let ax = (*sh)[ id + 1 ]; let ay = (*sh)[ id + 2 ]; let az = (*sh)[ id + 3 ]; c0 += a.xyz * ww; cx += ax.xyz * ww; cy += ay.xyz * ww; cz += az.xyz * ww; tw += ww;
    let u = vec3f( unpack2x16float( bitcast<u32>( ax.w ) ), ay.w ) - vec3f( 0.0, ${TINY}, 0.0 ); gl += u * ww; let m = unpack4x8unorm( bitcast<u32>( az.w ) ) * 255.0;
    ge += vec4f( ( m.xyz - 128.0 ) / 127.0 * ( u.x + u.y + u.z ), ( m.w - 1.0 ) / 125.0 * a.z ) * ww;`
      : 'c0 += a.xyz * ww; cx += (*sh)[ id + 1 ].xyz * ww; cy += (*sh)[ id + 2 ].xyz * ww; cz += (*sh)[ id + 3 ].xyz * ww; tw += ww;'}
  }
  c0 /= tw; cx /= tw; cy /= tw; cz /= tw;
  ${split ? `gl /= tw; ge /= tw; let h = gl / max( gl.x + gl.y + gl.z, 1e-6 );                 // 总量减去荧光 = 灯光
  return SG( SH( c0 - gl, cx - h * ge.x, cy - h * ge.y, cz - h * ge.z ), gl, h, ge.xyz, ge.w );` : 'return SH( c0, cx, cy, cz );'}
}`;
/** 光照与 GI 共用：探针插值、环境查表、单点阴影 */
const giSrc = /* wgsl */`
const SIG = ${v3(SCENE.water.sigma)};
struct SH { c0: vec3f, cx: vec3f, cy: vec3f, cz: vec3f };
fn evalSH( s: SH, N: vec3f ) -> vec3f { return max( s.c0 * 0.25 + 0.5 * ( s.cx * N.x + s.cy * N.y + s.cz * N.z ), s.c0 * 0.02 ); }
fn meanRad( s: SH ) -> vec3f { return max( s.c0, vec3f( 0.0 ) ) * 0.0796; }                       // 各向平均辐亮度
${shAtSrc(false)}
${FLUOR ? `struct SG { s: SH, glow: vec3f, hue: vec3f, dir: vec3f, exc: f32 };
${shAtSrc(true)}
fn evalSG( s: SG, N: vec3f ) -> vec3f { return evalSH( s.s, N ) + max( s.glow * 0.25 + 0.5 * s.hue * dot( s.dir, N ), s.glow * 0.02 ); }
fn excite( s: SG, I: vec3f ) -> f32 { return I.b * s.exc / max( s.s.c0.b + s.glow.b, 1e-6 ); }      // 间接光里能激发荧光的照度：I = evalSG( s, N )，方向分布沿用蓝光的
fn giSplit( P: vec3f, N: vec3f, sh: ptr<storage, array<vec4f>, read_write> ) -> SG {
  if( inTank( P ) && abs( P.x + N.x * 0.02 ) < ${f(HX+0.005)} && abs( P.z + N.z * 0.02 ) < ${f(HZ+0.005)} ){ return shAt2( P + N * 0.05, N, sh, ${i3(PT.n)}, ${v3(PT.lo)}, ${v3(PT.hi)}, 0 ); }
  return shAt2( P + N * 0.25, N, sh, ${i3(PR.n)}, ${v3(PR.lo)}, ${v3(PR.hi)}, ${NT} );
}` : ''}
fn shE( P: vec3f, N: vec3f, sh: ptr<storage, array<vec4f>, read_write>, n: vec3i, lo: vec3f, hi: vec3f, off: i32 ) -> vec3f { return evalSH( shAt( P, N, sh, n, lo, hi, off ), N ); }
fn inTank( P: vec3f ) -> bool { return abs( P.x ) < ${f(HW)} && abs( P.z ) < ${f(HD)} && P.y > -0.01 && P.y < ${f(WY+0.02)}; }
fn giSH( P: vec3f, N: vec3f, sh: ptr<storage, array<vec4f>, read_write> ) -> SH {
  if( inTank( P ) && abs( P.x + N.x * 0.02 ) < ${f(HX+0.005)} && abs( P.z + N.z * 0.02 ) < ${f(HZ+0.005)} ){ return shAt( P + N * 0.05, N, sh, ${i3(PT.n)}, ${v3(PT.lo)}, ${v3(PT.hi)}, 0 ); }
  return shAt( P + N * 0.25, N, sh, ${i3(PR.n)}, ${v3(PR.lo)}, ${v3(PR.hi)}, ${NT} );
}
fn giE( P: vec3f, N: vec3f, sh: ptr<storage, array<vec4f>, read_write> ) -> vec3f { return evalSH( giSH( P, N, sh ), N ); }
fn linZ( d: f32 ) -> f32 { return ${f(NEAR*FAR)} / ( ${f(FAR)} - d * ${f(FAR-NEAR)} ); }
${OPEN ? sunLamp(SCENE.land.canopy) : `fn lampGeom( P: vec3f, L: vec3f ) -> vec4f {                                     // xyz 指向灯的方向，w = 朗伯发光面的衰减
  // 灯带是连续的一条：每组灯珠代表 ±0.62 的一段，取离受光点最近的一点（代表点法），三组之间不露出断档
  let Lx = vec3f( L.x + clamp( P.x - L.x, -0.62, 0.62 ) * 0.85, L.y, L.z );
  if( P.y > ${f(LAMP_Y-0.03)} ){ return vec4f( 0.0, 1.0, 0.0, 0.0 ); }
  let v = Lx - P; let d2 = dot( v, v ); let l = v / sqrt( d2 );
  return vec4f( l, pow( max( l.y, 0.0 ), 1.6 ) * smoothstep( 0.20, 0.82, l.y ) / max( d2, 0.05 ) );     // 无透镜的 LED 条接近朗伯出光，掠射方向缓慢收掉，墙上不该有一道硬边
}`}
fn surfHit( P: vec3f, l: vec3f ) -> vec3f { return P + l * max( ( ${f(WY)} - P.y ) / max( l.y, 0.05 ), 0.0 ); }
fn crossesWater( S: vec3f ) -> bool { return abs( S.x ) < ${f(HX)} && abs( S.z ) < ${f(HZ)}; }
fn shadow1( P: vec3f, N: vec3f, M: mat4x4f, T: texture_depth_2d ) -> f32 {
  let c = M * vec4f( P + N * 0.03, 1.0 ); let q = c.xyz / c.w; let uv = vec2f( q.x, -q.y ) * 0.5 + 0.5;
  if( c.w < 0.0 || any( uv < vec2f( 0.0 ) ) || any( uv > vec2f( 1.0 ) ) ){ return 1.0; }   // 深度图覆盖 118°，以外是贴近灯高的缸角与墙面，几乎没有遮挡物
  let s = vec2f( textureDimensions( T ) );
  let z = linZ( textureLoad( T, vec2i( uv * s ), 0 ) );
  return select( 0.0, 1.0, linZ( q.z ) < z + 0.035 );
}
`;
/** 计算着色器里探针缓冲可读写，片元着色器里只读：WGSL 指针类型必须一致，所以生成两份 */
export const giCode = wgsl(giSrc, [opticsCode]);
export const giCodeRead = wgsl(giSrc.replaceAll('read_write','read'), [opticsCode]);

const injectFn = wgslFn(/* wgsl */`fn giInject( id: u32, A: ptr<storage, array<vec4<f32>>, read_write>, B: ptr<storage, array<vec4<f32>>, read_write>, R: ptr<storage, array<vec4<f32>>, read_write>, sh: ptr<storage, array<vec4<f32>>, read_write>,${FLUOR ? ' Fl: ptr<storage, array<vec4<f32>>, read_write>, blue: f32,' : ''}
  P0: vec3f, P1: vec3f, P2: vec3f, M0: mat4x4f, M1: mat4x4f, M2: mat4x4f, T0: texture_depth_2d, T1: texture_depth_2d, T2: texture_depth_2d, K: vec3f, lampCol: vec3f, glow: vec3f ) -> void {
  let a = (*A)[ id ]; if( a.w < 0.01 ){ return; }
  let i = i32( id ); let g = vec3i( i % ${GRID.x}, ( i / ${GRID.x} ) % ${GRID.y}, i / ${GRID.x*GRID.y} );
  let P = ( vec3f( g ) + 0.5 ) * ${f(GRID.cell)} - vec3f( ${f(HW)}, 0.0, ${f(HD)} );
  let n = (*B)[ id ]; let N = n.xyz; let leaf = n.w > 0.5 && n.w < 1.5;
  var E = vec3f( 0.0 );
  let Q = P + N * ${f(GRID.cell)};
  for( var j = 0; j < ${LAMPS}; j++ ){
    var L = P0; if( j == 1 ){ L = P1; } if( j == 2 ){ L = P2; }
    let q = lampGeom( P, L ); let nl = dot( N, q.xyz ); let c = select( max( nl, 0.0 ), abs( nl ) * 0.55 + 0.1, leaf );
    if( c <= 0.0 ){ continue; }
    var s = 0.0;
    if( j == 0 ){ s = shadow1( Q, N, M0, T0 ); } else if( j == 1 ){ s = shadow1( Q, N, M1, T1 ); } else { s = shadow1( Q, N, M2, T2 ); }
    E += lampCol * K[ j ] * q.w * c * s * exp( - SIG * distance( P, surfHit( P, q.xyz ) ) );
  }
  ${FLUOR ? 'var S: SG; var I: vec3f; if( blue > 0.0 ){ S = giSplit( Q, N, sh ); I = evalSG( S, N ); } else { I = giE( Q, N, sh ); }' : 'var I = giE( Q, N, sh );'}
  if( leaf ){ I = 0.5 * ( I + giE( P - N * ${f(GRID.cell)}, -N, sh ) ); }
  (*R)[ id ] = vec4f( a.xyz * ( ( E + I ) * 0.31830989 + max( n.w - 2.0, 0.0 ) * glow ), ${FLUOR ? 'select( 0.0, ( blue * E.b + excite( S, I ) ) * 0.31830989, blue > 0.0 )' : '1.0'} );      // 背光屏自己发光，草叶因此有真正的逆光
}`, [giCode]);

const PAST = FLUOR ? 'shW' : 'sh';                          // 自己的历史：有荧光的缸留在全精度的 shW 里，sh 是压过的
const traceFn = wgslFn(/* wgsl */`fn giTrace( id: u32, A: ptr<storage, array<vec4<f32>>, read_write>, R: ptr<storage, array<vec4<f32>>, read_write>,${FLUOR ? ' Fl: ptr<storage, array<vec4<f32>>, read_write>,' : ''} sh: ptr<storage, array<vec4<f32>>, read_write>, shW: ptr<storage, array<vec4<f32>>, read_write>, env: ptr<storage, array<vec4<f32>>, read_write>,
  P0: vec3f, M0: mat4x4f, T0: texture_depth_2d, K: vec3f, lampCol: vec3f, room: f32, yaw: f32, frame: f32, blend: f32, keepT: vec3f, keepR: vec3f, keepG: f32, wallA: vec3f, floorA: vec3f, cabA: vec3f ) -> void {
  let tank = id < ${NT}u;
  var n = ${i3(PT.n)}; var lo = ${v3(PT.lo)}; var hi = ${v3(PT.hi)}; var i = i32( id );
  if( ! tank ){ n = ${i3(PR.n)}; lo = ${v3(PR.lo)}; hi = ${v3(PR.hi)}; i -= ${NT}; }
  let g = vec3i( i % n.x, ( i / n.x ) % n.y, i / ( n.x * n.y ) );
  let O = lo + vec3f( g ) / vec3f( n - 1 ) * ( hi - lo );
  // 每帧一次随机旋转的斐波那契球
  let r = vec3f( h13( vec3f( frame, 1.7, 3.1 ) ), h13( vec3f( 4.4, frame, 9.2 ) ), h13( vec3f( 2.3, 8.8, frame ) ) );
  let ca = cos( r.x * 6.2832 ); let sa = sin( r.x * 6.2832 ); let cb = cos( r.y * 6.2832 ); let sb = sin( r.y * 6.2832 );
  let rot = mat3x3f( ca, sa, 0.0, -sa, ca, 0.0, 0.0, 0.0, 1.0 ) * mat3x3f( 1.0, 0.0, 0.0, 0.0, cb, sb, 0.0, -sb, cb );
  var c0 = vec3f(0.0); var cx = vec3f(0.0); var cy = vec3f(0.0); var cz = vec3f(0.0); var bad = 0.0;${FLUOR ? ' var gl = vec4f(0.0); var gd = vec3f(0.0);' : ''}
  // 落在底柜或缸体里的室内探针作废，否则柜门、桌面会插值到黑
  if( ! tank && abs( O.x ) < ${f(HW+0.1)} && abs( O.z ) < ${f(HD+0.1)} && O.y < ${f(WY+0.1)} ){ bad = 1e3; }
  for( var k = 0; k < ${RAYS}; k++ ){
    let y = 1.0 - 2.0 * ( f32( k ) + r.z ) / ${f(RAYS)}; let ph = 2.39996323 * f32( k ); let s = sqrt( max( 1.0 - y * y, 0.0 ) );
    let d0 = rot * vec3f( cos( ph ) * s, y, sin( ph ) * s );
    var d = d0; var p = O; var T = vec3f( 1.0 ); var L = vec3f( 0.0 );${FLUOR ? ' var G = vec4f( 0.0 );' : ''} var march = tank; var outside = ! tank;
    var tHit = 1e9;
    if( ! tank ){                                                    // 室内探针：先看是否射进缸里
      let e = entryOf( O, d );
      if( e.w > 0.5 && e.w < 4.5 ){ p = e.xyz + d * 0.01; march = true; outside = false; T *= 0.92; }
    }
    if( march ){
      var first = true;
      for( var q = 0; q < 150; q++ ){
        p += d * ${f(STEP)};
        if( p.y > ${f(WY)} ){ if( d.y < 0.661 ){ d.y = -d.y; p.y = ${f(2*WY)} - p.y; T *= 0.98; } else { outside = true; break; } }
        ${OPEN ? `if( abs( p.x ) > ${f(HX)} || abs( p.z ) > ${f(HZ)} ){ T = vec3f( 0.0 ); break; }` : ''}if( abs( p.x ) > ${f(HX)} ){ if( abs( d.x ) < 0.661 ){ d.x = -d.x; p.x = clamp( p.x, ${f(-HX)}, ${f(HX)} ); T *= 0.96; } else { outside = true; break; } }
        if( p.z > ${f(HZ)} ){ if( abs( d.z ) < 0.661 ){ d.z = -d.z; p.z = ${f(HZ)}; T *= 0.96; } else { outside = true; break; } }
        if( p.y < 0.0 || p.z < ${f(-HD)} ){ T = vec3f( 0.0 ); break; }
        let c = vec3i( ( p + vec3f( ${f(HW)}, 0.0, ${f(HD)} ) ) / ${f(GRID.cell)} );
        let v = u32( clamp( c.x, 0, ${GRID.x-1} ) + ${GRID.x} * ( clamp( c.y, 0, ${GRID.y-1} ) + ${GRID.y} * clamp( c.z, 0, ${GRID.z-1} ) ) );
        let m = (*A)[ v ]; let a = m.w;
        if( a > 0.01 ){
          if( first && q < 2 && a > 0.9 ){ bad += 1.0; }
          ${FLUOR ? 'let r = (*R)[ v ]; L += T * a * r.xyz; G += vec4f( T * (*Fl)[ v ].xyz, T.b * m.z ) * a * r.w;' : 'L += T * a * (*R)[ v ].xyz;'} T *= 1.0 - a; if( T.y < 0.02 ){ break; }
        }
        first = first && a < 0.01;
        T *= exp( - SIG * ${f(STEP)} );
      }
    }
    ${OPEN ? skyBounce({ PR:[i3(PR.n),v3(PR.lo),v3(PR.hi),NT], ENV_W, ENV_H }) : `if( outside && T.y > 0.02 ){                                     // 室内：墙 / 地 / 柜用平面近似，其余看 HDRI
      var t = 1e9; var alb = vec3f( 0.0 ); var N = vec3f( 0.0 );
      if( d.z < -1e-3 ){ let h = ( ${f(WALL_Z)} - p.z ) / d.z; if( h > 0.0 && h < t ){ t = h; alb = wallA; N = vec3f(0.0,0.0,1.0); } }
      if( d.y < -1e-3 ){ let h = ( ${f(FLOOR_Y)} - p.y ) / d.y; if( h > 0.0 && h < t && abs( p.x + d.x * h ) < 9.0 ){ t = h; alb = floorA; N = vec3f(0.0,1.0,0.0); } }
      let bl = vec3f( ${f(-HW-0.08)}, ${f(FLOOR_Y)}, ${f(-HD-0.05)} ); let bh = vec3f( ${f(HW+0.08)}, -0.02, ${f(HD+0.08)} );
      let i1 = ( bl - p ) / d; let i2 = ( bh - p ) / d; let m1 = min( i1, i2 ); let m2 = max( i1, i2 );
      let ta = max( m1.x, max( m1.y, m1.z ) ); let tb = min( m2.x, min( m2.y, m2.z ) );
      if( ta > 0.0 && ta < tb && ta < t ){ t = ta; alb = cabA; N = -sign( d ) * step( m1.yzx, m1 ) * step( m1.zxy, m1 ); }
      if( t < 1e8 ){
        let H = p + d * t; var E = shE( H + N * 0.1, N, sh, ${i3(PR.n)}, ${v3(PR.lo)}, ${v3(PR.hi)}, ${NT} );
        let q = lampGeom( H, P0 ); E += lampCol * ( K.x + K.y + K.z ) * q.w * max( dot( N, q.xyz ), 0.0 ) * shadow1( H, N, M0, T0 );
        L += T * alb * E * 0.31830989;
      } else {
        let u = fract( atan2( d.z, d.x ) * 0.15915494 + 0.5 + yaw ); let w = 0.5 - asin( clamp( d.y, -1.0, 1.0 ) ) * 0.31830989;
        let e = u32( min( i32( u * ${ENV_W}.0 ), ${ENV_W-1} ) + ${ENV_W} * min( i32( w * ${ENV_H}.0 ), ${ENV_H-1} ) );
        L += T * (*env)[ e ].xyz * room;
      }
    }`}
    c0 += L; cx += L * d0.x; cy += L * d0.y; cz += L * d0.z;${FLUOR ? ' gl += G; gd += d0 * ( G.r + G.g + G.b );' : ''}
  }
  let w = ${f(4*Math.PI/RAYS)};
  let h = blend; let keep = select( keepR, keepT, tank );
  let o = id * ${STRIDE}u; let valid = 1.0 - smoothstep( 0.25, 0.7, bad / ${f(RAYS)} );
  (*shW)[ o ] = mix( (*${PAST})[ o ] * vec4f( keep, 1.0 ), vec4f( c0 * w, valid ), h );
  (*shW)[ o + 1u ] = mix( (*${PAST})[ o + 1u ] * vec4f( keep, keepG ), vec4f( cx * w, ${FLUOR ? 'gd.x * w' : '0.0'} ), h );
  (*shW)[ o + 2u ] = mix( (*${PAST})[ o + 2u ] * vec4f( keep, keepG ), vec4f( cy * w, ${FLUOR ? 'gd.y * w' : '0.0'} ), h );
  (*shW)[ o + 3u ] = mix( (*${PAST})[ o + 3u ] * vec4f( keep, keepG ), vec4f( cz * w, ${FLUOR ? 'gd.z * w' : '0.0'} ), h );${FLUOR ? '\n  (*shW)[ o + 4u ] = mix( (*shW)[ o + 4u ] * keepG, gl * w, h );' : ''}
}`, [giCode]);

/** 追光只读上一轮（sh）、写入 shW，整轮结束再一次性拷回：邻居探针不会在同一次调度里读到写了一半的值 */
const copyFn = wgslFn('fn giCopy( id: u32, src: ptr<storage, array<vec4<f32>>, read_write>, dst: ptr<storage, array<vec4<f32>>, read_write> ) -> void { (*dst)[ id ] = (*src)[ id ]; }');
const packFn = wgslFn(/* wgsl */`fn giPack( id: u32, src: ptr<storage, array<vec4<f32>>, read_write>, dst: ptr<storage, array<vec4<f32>>, read_write> ) -> void {
  let i = id * 5u; let o = id * 4u; let g = clamp( (*src)[ i + 4u ], vec4f( 0.0 ), vec4f( 6e4 ) ); let s = max( g.r + g.g + g.b, 1e-6 );
  let c = (*src)[ i ]; let x = (*src)[ i + 1u ]; let y = (*src)[ i + 2u ]; let z = (*src)[ i + 3u ]; let d = vec3f( x.w, y.w, z.w ); let b = c.b + g.b;
  // 激发光占蓝光的比例放最高字节，限在 1..126；方向三个分量各一字节
  let m = vec4f( clamp( d / s, vec3f( -1.0 ), vec3f( 1.0 ) ) * 127.0 + 128.0, 1.0 + 125.0 * clamp( g.w / max( b, 1e-6 ), 0.0, 1.0 ) ) / 255.0;
  (*dst)[ o ] = vec4f( c.rgb + g.rgb, c.w ); (*dst)[ o + 1u ] = vec4f( x.xyz + g.rgb / s * d.x, bitcast<f32>( pack2x16float( g.rg + vec2f( 0.0, ${TINY} ) ) ) );
  (*dst)[ o + 2u ] = vec4f( y.xyz + g.rgb / s * d.y, g.b ); (*dst)[ o + 3u ] = vec4f( z.xyz + g.rgb / s * d.z, bitcast<f32>( pack4x8unorm( m ) ) );
}`);

/** HDRI → 64×32 辐射度表 @param {{data:ArrayLike<number>,width:number,height:number}} img 线性 RGBA 浮点 @param {number} clampTo */
export function envTable(img, clampTo=60){
  const out = new Float32Array(ENV_W*ENV_H*4), sx = img.width/ENV_W, sy = img.height/ENV_H;
  for(let y=0;y<ENV_H;y++) for(let x=0;x<ENV_W;x++){
    let r=0,g=0,b=0,n=0;
    for(let j=Math.floor(y*sy);j<(y+1)*sy;j+=2) for(let i=Math.floor(x*sx);i<(x+1)*sx;i+=2){
      const o=(j*img.width+i)*4; r+=Math.min(img.data[o],clampTo); g+=Math.min(img.data[o+1],clampTo); b+=Math.min(img.data[o+2],clampTo); n++;
    }
    const o=(y*ENV_W+x)*4; out[o]=r/n; out[o+1]=g/n; out[o+2]=b/n;
  }
  return out;
}

/** 荧光体素 → 每单位入射蓝光再发射多少。增益与着色一致（passes 里的 2.2），总发射不超过被吸收的蓝光（1 − 蓝通道反照率）
 * @param {{ A:ArrayLike<number>, F:Float32Array|null }} v */
export function emission({ A, F }, gain=2.2){
  if(!F) return new Float32Array(A.length);
  const out = new Float32Array(F.length);
  for(let o=0;o<F.length;o+=4){ const s = (F[o]+F[o+1]+F[o+2])*gain; if(s<=0) continue; const k = gain*Math.min(1, (1-A[o+2])/s); out[o] = F[o]*k; out[o+1] = F[o+1]*k; out[o+2] = F[o+2]*k; }
  return out;
}

/* ---- 调光时间接光跟上直射 ----
 * 1. 历史按新旧光量之比先换算：比例变暗、变色时当帧就对。灯光与室内光在探针里分不开，按两组探针实测的平均占比 SHARE 折算
 * 2. 占比不准、分区变化引起的偏差靠逐帧追光补：一直隔帧追；稳定时留约 35 帧，灯在变时留 SHORT 帧，停下后再稳 HOLD 帧才放长。
 *    灯在变时也试过每帧都追：误差差不多，4K 多花 0.6 ms，苔石山会超时
 *    有了换算就不用把历史压到十几帧：压短反而更抖，5 秒渐变里误差 2.9%，留 28 帧是 2.3%
 * 每帧相对变化小于 RATE 不动历史：按真实时间走的日出慢得多，只靠换算就够，不多花计算 */
const LONG = 1/0.028-1, SHORT = 28, HOLD = 24, RATE = 2e-4, SHARE = [2.4, 35];
/** 一帧的灯：[总光 rgb, 三段光强, 室内, 背光屏, 荧光比例] @typedef {number[][]} Lit */
const over = (a, b) => b>1e-9 ? Math.min(a/b, 8) : 1;
/** 历史该乘多少：缸内组、室内组、荧光 @param {Lit} a 现在 @param {Lit} b 上次 */
export const carry = (a, b) => [...SHARE.map(s=>a[0].map((v,i)=>over(v+s*a[2][0], b[0][i]+s*b[2][0]))), over(a[0][2]*a[4][0], b[0][2]*b[4][0])];
/** 灯变了多少（相对量），取变得最多的一项 @param {Lit} a @param {Lit} b */
export const drift = (a, b) => a.reduce((m,g,i)=>{ let d = 0, s = 0.02; for(let j=0;j<g.length;j++){ d = Math.max(d, Math.abs(g[j]-b[i][j])); s = Math.max(s, g[j], b[i][j]); } return Math.max(m, d/s); }, 0);

export function createGI(renderer, { vox, env, lamps, yaw }){
  const cells = GRID.x*GRID.y*GRID.z;
  const A = instancedArray(vox.A,'vec4'), B = instancedArray(vox.N,'vec4'), R = instancedArray(cells,'vec4'), sh = instancedArray((NT+NR)*4,'vec4'), shW = instancedArray((NT+NR)*STRIDE,'vec4'), E = instancedArray(env,'vec4');
  const [l0,l1,l2] = lamps.lamps, K = lamps.K, T = lamps.lamps.map(l=>texture(l.rt.depthTexture)), age = uniform(0), blend = uniform(1), keepT = uniform(new Vector3(1,1,1)), keepR = uniform(new Vector3(1,1,1)), keepG = uniform(1), col = lamps.light;
  const Fl = FLUOR ? instancedArray(emission(vox),'vec4') : null;
  const inject = injectFn({ id:instanceIndex, A, B, R, sh, ...(Fl && { Fl, blue:F.blue }), P0:l0.pos, P1:l1.pos, P2:l2.pos, M0:l0.mat, M1:l1.mat, M2:l2.mat, T0:T[0], T1:T[1], T2:T[2], K, lampCol:col, glow:lamps.screen }).compute(cells);
  const albedo = { wall:uniform(new Vector3(0.5,0.48,0.45)), floor:uniform(new Vector3(...(OPEN ? SCENE.land.tone : [0.2,0.12,0.07]))), cab:uniform(new Vector3(0.03,0.028,0.026)) };
  const trace = traceFn({ id:instanceIndex, A, R, ...(Fl && { Fl }), sh, shW, env:E, P0:l0.pos, M0:l0.mat, T0:T[0], K, lampCol:col, room:F.room, yaw, frame:age, blend, keepT, keepR, keepG, wallA:albedo.wall, floorA:albedo.floor, cabA:albedo.cab }).compute(NT+NR), commit = FLUOR ? packFn({ id:instanceIndex, src:shW, dst:sh }).compute(NT+NR) : copyFn({ id:instanceIndex, src:shW, dst:sh }).compute((NT+NR)*4);
  let kept = 0, hold = 0, rush = 91, was = /** @type {Lit|null} */ (null), base = was;          // 已积累的帧数；灯停稳前的倒数；刚开场或物件刚动过、还要逐帧收敛几帧；上一帧、上次追光时的灯
  const full = SEG.reduce((a,s)=>a+s.k,0), now = () => { const c = lamps.color.value, z = K.value, l = F.lamp.value*(z.x+z.y+z.z)/full, s = F.screen.value, k = F.lamp.value+(1-F.lamp.value)*s.w; return [[c.r*l,c.g*l,c.b*l], K.value.toArray(), [F.room.value], [s.x*k,s.y*k,s.z*k], [F.blue.value]]; };
  return {
    sh, K, albedo, age,
    /** 收敛后注入与追光隔帧交替：探针滞后约 35 帧，交替看不出差别，省一半计算。直接改 uniform 的工具也认得出来，不用另外通知 */
    update(){
      const l = now(); if(was && drift(l, was)>RATE) hold = HOLD; else if(hold) hold--; was = l; if(hold) kept = Math.min(kept, SHORT);
      const n = age.value, calm = rush<=0; if(!calm) rush--; blend.value = 1/(Math.min(kept, LONG)+1);
      if(!calm || n%2===0) renderer.compute(inject);
      if(!calm || n%2===1){ const [t,r,g] = carry(l, base ?? l); keepT.value.set(...t); keepR.value.set(...r); keepG.value = g; base = l; renderer.compute(trace); renderer.compute(commit); }
      age.value++; kept++;
    },
    /** 物件变动后重传体素并让探针快速收敛 */
    revoxel(v){ A.value.array.set(v.A); A.value.needsUpdate = true; B.value.array.set(v.N); B.value.needsUpdate = true; if(Fl){ Fl.value.array.set(emission(v)); Fl.value.needsUpdate = true; } kept = Math.min(kept, 12); rush = Math.max(rush, 79); },
    restart(){ age.value = kept = hold = 0; rush = 91; was = base = null; },
  };
}
