/* ================================================================
 * 鱼的顶点着色：照片鱼游动（photo-fish.js 的 GLSL 移植）与锦鲤蒙皮（vat-glsl.js 的移植）
 * 逐实例数据在只读存储缓冲里（布局见 world.js），half = 0 取当前帧、4 取上一帧 → 同一套函数算两次就是运动向量
 * 返回 mat3x3：[世界位置, 世界法线, (视线偏离体侧多少, 呼吸相位, 实例色偏)]
 * ================================================================ */
import { wgsl, wgslFn } from 'three/tsl';
import { FINE } from './body.js';

const common = wgsl(/* wgsl */`
fn qRot( q: vec4f, v: vec3f ) -> vec3f { return v + 2.0 * cross( q.xyz, cross( q.xyz, v ) + q.w * v ); }
fn axRot( a: vec3f, t: f32, v: vec3f ) -> vec3f { let c = cos( t ); let s = sin( t ); return v * c + cross( a, v ) * s + a * ( dot( a, v ) * ( 1.0 - c ) ); }`);

const swim = wgsl(/* wgsl */`
fn fWave( s: f32, cyc: f32, amp: f32, A: vec4f, e: vec4f ) -> f32 { return A.y * amp * ( e.x + e.y * s + e.z * s * s ) * sin( 6.2831853 * ( s / A.z - cyc ) ); }
fn fRamp( u: f32, a: f32, b: f32 ) -> f32 { let c = clamp( u, a, b ) - a; return c * c / ( 2.0 * ( b - a ) ) + max( u - b, 0.0 ); }
// 转弯的弯曲。H = 头部不弯到哪、哪里弯足、从哪到哪换成尾段的弯曲 aft；H.y = 0 时整条弯成一段圆弧。说明见 body.js 的 spineAt
fn fArc( u: f32, bend: f32, aft: f32, H: vec4f ) -> f32 {
  if( H.y <= 0.0 ){ return bend * ( u - 0.35 ); }
  let t = fRamp( u, H.z, H.w ); return bend * ( fRamp( u, H.x, H.y ) - 0.5 * ( H.y - H.x ) - t ) + aft * t;
}
fn fSlope( x: f32, cyc: f32, amp: f32, bend: f32, aft: f32, A: vec4f, e: vec4f, H: vec4f ) -> f32 {
  let s = ( A.x - x ) / A.y; let f = 6.2831853 * ( s / A.z - cyc ); return -amp * ( ( e.y + 2.0 * e.z * s ) * sin( f ) + ( e.x + e.y * s + e.z * s * s ) * 6.2831853 / A.z * cos( f ) ) - fArc( s, bend, aft, H ) * A.y;
}
// 体轴弯成的弧线：沿弧长积分斜率 → 中线不伸长，截面只转不剪。返回 (x, z, 该处斜率)。碰撞用的同一算法在 body.js 的 spineAt
fn fSpine( x: f32, cyc: f32, amp: f32, bend: f32, aft: f32, A: vec4f, e: vec4f, H: vec4f ) -> vec3f {
  // 展开同一组五点积分，避免每个顶点两套动态索引数组。
  let x0 = A.x - 0.35 * A.y; let h = x - x0; var c = vec2f( 0.0 );
  ${[[0.0469101,0.1184634],[0.2307653,0.2393143],[0.5,0.2844444],[0.7692347,0.2393143],[0.9530899,0.1184634]].map(([x,w])=>
    `{ let m = fSlope( x0 + h * ${x}, cyc, amp, bend, aft, A, e, H ); c += ${w} * inverseSqrt( 1.0 + m * m ) * vec2f( 1.0, m ); }`).join('\n  ')}
  return vec3f( x0 + h * c.x, fWave( 0.35, cyc, amp, A, e ) + h * c.y, fSlope( x, cyc, amp, bend, aft, A, e, H ) );
}
fn fHash( n: f32 ) -> f32 { return fract( sin( n * 12.9898 + 4.1414 ) * 43758.5453 ); }
// 眼动：停在一个随机方向，约 80 ms 跳到下一个；两只眼各有节奏
fn gaze( id: f32, t: f32 ) -> vec2f {
  let T = 0.8 + 1.6 * fHash( id ); let k = t / T + fHash( id + 1.0 ) * 7.0; let g = floor( k );
  let a = vec2f( fHash( g * 1.7 + id ), fHash( g * 2.3 + id + 11.0 ) ); let b = vec2f( fHash( g * 1.7 - 1.7 + id ), fHash( g * 2.3 - 2.3 + id + 11.0 ) );
  return mix( b, a, smoothstep( 0.0, 0.08 / T, fract( k ) ) ) - 0.5;
}`, [common]);

/** 眼睛的注视方向（向前、向上，弧度）：眼眶不动，只挪瞳孔。规则同 photoV 里的部位 6 */
export const gazeV = wgslFn(/* wgsl */`fn gazeV( pv: vec3f, inst: ptr<storage, array<vec4<f32>>, read>, id: u32, len: f32, t: f32, cam: vec3f, natural: f32 ) -> vec2f {
  let I0 = inst[ id * 8u ]; let q = inst[ id * 8u + 1u ]; let bend = inst[ id * 8u + 2u ].z; let piv = vec3f( pv.x, pv.z, -pv.y ); let sd = sign( piv.z );
  let g = gaze( f32( id ) * 7.13 + select( 3.7, 0.0, sd > 0.0 ), t );
  if( natural > 0.5 ){ return vec2f( g.x * 0.56 + sd * clamp( bend * len, -1.0, 1.0 ) * 0.24, g.y * 0.26 ); }
  let d = qRot( vec4f( -q.xyz, q.w ), cam - I0.xyz ) / I0.w - piv; let side = d.z * sd; let lw = smoothstep( 0.0, 0.35, side / max( length( d ), 1e-4 ) );
  let fwd = mix( g.x * 0.6, clamp( atan2( d.x, side ), -0.5, 0.5 ) + g.x * 0.12, lw ); let up = mix( g.y * 0.3, clamp( atan2( d.y, length( vec2f( d.x, side ) ) ), -0.4, 0.4 ) + g.y * 0.06, lw );
  return vec2f( fwd + sd * clamp( bend * len, -1.0, 1.0 ) * 0.3 * ( 1.0 - lw ), up );
}`, [swim]);

// 正式渲染与顶点回读共用动作档位。1 为普通鳍，2 为柔鳍，3 为琉金双尾。
export function finMode(id, meta){
  if(id==='gold' && meta.studio) return 3;
  return id==='angelfish' || meta.softFins ? 2 : 1;
}

/** 着色器用的转弯分段，没有 hinge 的鱼给零 @param {any} swim */
export const hingeOf = swim => swim.hinge ?? [0,0,0,0];
/** A = (吻端, 体长, 波长, 幅度)，e = (包络 c0 c1 c2, 胸鳍静止角)，H = hinge。部位编号见 photo-fish.js */
export const photoV = wgslFn(/* wgsl */`fn photoV( pos: vec3f, nor: vec3f, fin: vec3f, pv: vec3f, det: vec4f, inst: ptr<storage, array<vec4<f32>>, read>, id: u32, half: u32, A: vec4f, e: vec4f, H: vec4f, t: f32, cam: vec3f, action: vec3f ) -> mat3x3<f32> {
  let I0 = inst[ id * 8u + half ]; let q = inst[ id * 8u + half + 1u ]; let sw = inst[ id * 8u + half + 2u ]; let fs = inst[ id * 8u + half + 3u ];
  let len = A.y; let turns = floor( sw.x ); let cyc = sw.x - turns; let amp = sw.y * A.w; let bend = sw.z; let aft = bend + turns / ( ${FINE}.0 * len );   // 整数部分是尾段晚弯的量，见 body.js 的 pack
  let seed = f32( id );
  var p = pos; var n = nor; let part = floor( fin.x + 0.5 ); let w = fin.y; let piv = vec3f( pv.x, pv.z, -pv.y ); let has = dot( pv, pv ) > 1e-10; let sd = sign( piv.z );
  let br = pow( max( 0.5 + 0.5 * sin( 4.2 * t + seed * 3.1 ), 1e-4 ), 1.6 ); let breath = 0.004 * len;
  var ax = vec3f( 0.0, 0.0, 1.0 ); var an = 0.0; var lift = 0.0;
  if( part == 4.0 ){ ax = normalize( vec3f( 0.2, 1.0, 0.0 ) ); an = sd * w * ( e.w + sw.w + fs.y * ( 0.5 - 0.5 * cos( 6.2831853 * fs.x - w * 0.9 ) ) ); }   // 胸鳍：外缘鳍条比鳍基慢半拍
  else if( part == 5.0 ){ ax = vec3f( 1.0, 0.0, 0.0 ); an = -sd * w * ( mix( -0.12, 0.55, fs.w ) + 0.04 * sin( 4.4 * t + seed ) ); }
  else if( ( part == 1.0 || part == 2.0 ) && has ){ an = fin.z * ( 1.0 - fs.z ); }                                                              // 背鳍 / 臀鳍像折扇一样收拢
  else if( part == 3.0 && has ){ an = fin.z * 0.22 * ( 1.0 - clamp( amp * 1.5, 0.0, 1.0 ) ); }
  if( action.x > 0.5 ){
    if( part == 4.0 ){
      let inside = clamp( sd * bend * len * 1.9, -1.0, 1.0 );
      let brake = smoothstep( 0.42, 0.86, sw.w );
      ax = normalize( vec3f( 0.2 + brake * 0.75, 1.0, -0.32 * brake ) );
      if( action.x > 2.5 ){
        // 胸鳍先向外抬平，随后下压回划。转弯时内侧撑开，外侧回收。
        let beat = 6.2831853 * fs.x - w * 0.86 + sd * 0.32 + inside * 0.54;
        let sweep = 0.5 - 0.5 * cos( beat );
        an = sd * w * ( e.w + 0.65 * sw.w + 0.18 * inside + fs.y * sweep );
        lift = -sd * w * ( 0.13 * brake + fs.y * ( 0.38 + 0.62 * sin( beat ) ) );
      }else{
        // 独立样板的小丑鱼、宝莲灯左右胸鳍交替划水（相差约半拍），神仙鱼仍近于同拍。
        let apart = select( 0.48 + action.z * 0.23, 1.45, action.z > 0.5 && action.x < 1.5 );
        let stroke = 0.5 - 0.5 * cos( 6.2831853 * fs.x - w * 1.18 + sd * ( apart + action.z * 0.25 * brake ) );
        an = sd * w * ( e.w + sw.w + 0.22 * max( inside, 0.0 ) + fs.y * ( 1.0 - inside * 0.65 ) * stroke );
        // 独立样板转弯时内鳍兜水，外鳍顺流收拢。刹车回划从鳍根传至外缘。
        if( action.z > 0.5 ){
          let outside = max( -inside, 0.0 );
          let cup = sin( 6.2831853 * fs.x - 1.85 * w + sd * 1.1 );
          an = an * ( 1.0 - 0.62 * outside ) + sd * w * ( 0.13 * brake + 0.09 * abs( inside ) ) * cup;
        }
      }
    }
    if( action.x > 1.5 && ( ( part >= 1.0 && part <= 3.0 ) || ( part == 5.0 && action.z > 0.5 ) ) && has ){
      let span = select( clamp( length( p - piv ) / ( len * 0.33 ), 0.0, 1.0 ), w, action.z > 0.5 );
      // 与体轴波同向传播，鳍条远端相对局部体轴继续滞后。
      let phase = select( 6.2831853 * cyc - span * 2.4 + p.x * 7.0,
                          6.2831853 * ( ( A.x - p.x ) / ( len * A.z ) - cyc ) + span * 1.25, action.z > 0.5 );
      // 独立样板的长鳍在水里是软的：悬停时外缘也有看得见的柔波（约 2.5% 体长），摆尾、转弯时更大。旧幅度不到 1% 体长，成片里约一个像素。再大（试过 4%）波面坡度过 45°，fincheck 判鳍面逐帧翻折，玻璃参照也被斜面遮掉过半。
      let soft = select( 0.009 + 0.014 * amp + 0.012 * abs( bend ), 0.026 + 0.014 * amp + 0.012 * min( abs( bend ) * len, 1.5 ), action.z > 0.5 );
      if( action.x > 2.5 && part == 3.0 ){
        // 尾柄先行，两叶随水压张合。滑行时只留梢部的小幅余摆。
        let drive = smoothstep( 0.03, 0.36, amp + 0.14 * abs( bend ) * len );
        // 上缘长短鳍条相邻，按真实距离传播，避免同一高度处因展向权重突变而翻面。下叶回摆稍晚。
        let reach = smoothstep( 0.04, 0.44, length( p.xy - piv.xy ) / len );
        let lag = 6.2831853 * ( ( A.x - p.x ) / ( len * A.z ) - cyc ) + reach * ( 1.61 - 1.55 * ( p.y - piv.y ) / len );
        p.z += len * reach * ( ( 0.007 + 0.045 * drive ) * sin( lag ) + sd * 0.016 * drive * cos( lag * 2.0 ) );
      }else{
        p.z += len * span * span * soft * sin( phase );
      }
    }
    if( det.w > 0.0 ){
      let inhale = 0.5 + 0.5 * sin( 4.2 * t + seed * 3.1 + 1.28 );
      let hinge = vec3f( A.x - 0.045 * len, 0.0, 0.0 );
      // 独立样板吸水时开口更明显，咬合时让位于吞咽，最大开角仍为 0.425 rad。
      let angle = -det.w * ( ( 0.065 + 0.04 * action.z * ( 1.0 - action.y ) ) * inhale + 0.36 * action.y );
      p = hinge + axRot( ax, angle, p - hinge ); n = axRot( ax, angle, n );
    }
  }
  if( an != 0.0 ){ p = piv + axRot( ax, an, p - piv ); n = axRot( ax, an, n ); }
  if( lift != 0.0 ){
    let X = vec3f( 1.0, 0.0, 0.0 );
    p = piv + axRot( X, lift, p - piv ); n = axRot( X, lift, n );
  }
  if( part == 3.0 && w < 0.0 ){ // 双尾负权重是左右收角，停游时两片靠拢；原单尾权重恒为 1
    let yaw = sd * w * ( 1.0 - clamp( amp * 1.5, 0.0, 1.0 ) ); let Y = vec3f( 0.0, 1.0, 0.0 );
    p = piv + axRot( Y, yaw, p - piv ); n = axRot( Y, yaw, n );
  }
  if( part == 6.0 && has && action.x < 0.5 ){                                                                                                                  // 眼：各自扫视，转弯时瞟向弯内，看得见相机的那只眼看镜头
    let g = gaze( seed * 7.13 + select( 3.7, 0.0, sd > 0.0 ), t ); let d = qRot( vec4f( -q.xyz, q.w ), cam - I0.xyz ) / I0.w - piv; let side = d.z * sd; let hz = length( vec2f( d.x, side ) );
    let lw = smoothstep( 0.0, 0.35, side / max( length( d ), 1e-4 ) );
    let fwd = mix( g.x * 0.6, clamp( atan2( d.x, side ), -0.65, 0.65 ) + g.x * 0.12, lw ); let up = mix( g.y * 0.3, clamp( atan2( d.y, hz ), -0.45, 0.45 ) + g.y * 0.06, lw );
    let yaw = sd * fwd + clamp( bend * len, -1.0, 1.0 ) * 0.3 * ( 1.0 - lw ); let Y = vec3f( 0.0, 1.0, 0.0 ); let X = vec3f( 1.0, 0.0, 0.0 );
    p = piv + axRot( Y, yaw, axRot( X, -sd * up, p - piv ) ); n = axRot( Y, yaw, axRot( X, -sd * up, n ) );
  }
  if( part == 7.0 ){ p.z += sign( p.z ) * w * breath * ( 0.5 + 0.5 * sin( 4.712 * t + seed ) ); }
  if( det.x > 0.001 ){                                                                                                                       // 鳃盖随呼吸外掀
    p.z += sign( p.z ) * det.x * breath * ( 1.6 + 0.9 * clamp( amp, 0.0, 1.5 ) ) * br; n = normalize( vec3f( n.x - det.x * br * 0.25, n.y, n.z ) + vec3f( 0.0, 1e-5, 0.0 ) );
  }
  let ex = select( p.x, piv.x, part == 6.0 && has ); let C = fSpine( ex, cyc, amp, bend, aft, A, e, H ); let ct = inverseSqrt( 1.0 + C.z * C.z ); let st = C.z * ct;                // 眼球是硬的：整颗按眼心处的朝向转
  p = vec3f( C.x + ct * ( p.x - ex ) - st * p.z, p.y, C.y + st * ( p.x - ex ) + ct * p.z ); let N = normalize( vec3f( ct * n.x - st * n.z, n.y, st * n.x + ct * n.z ) );
  let P = I0.xyz + qRot( q, p ) * I0.w; let ridge = smoothstep( 0.15, 0.6, 1.0 - abs( dot( qRot( q, vec3f( 0.0, 0.0, 1.0 ) ), normalize( cam - I0.xyz ) ) ) );
  return mat3x3<f32>( P, qRot( q, N ), vec3f( ridge, br, 0.0 ) );
}`, [swim]);

/** 锦鲤：三个片段按相位取两帧骨骼矩阵插值，再按权重混合。pose 一根骨 4 个 vec4（列），clip = (起始行, 帧数) × 3 */
export const koiV = wgslFn(/* wgsl */`fn koiV( pos: vec3f, nor: vec3f, ski: vec4f, skw: vec4f, inst: ptr<storage, array<vec4<f32>>, read>, pose: ptr<storage, array<vec4<f32>>, read>, id: u32, half: u32, c0: vec4f, c1: vec4f, nb: f32 ) -> mat3x3<f32> {
  let I0 = inst[ id * 8u + half ]; let q = inst[ id * 8u + half + 1u ]; let T = inst[ id * 8u + half + 2u ]; let W = inst[ id * 8u + half + 3u ];
  var row = array<f32, 3>( c0.x, c0.z, c1.x ); var cnt = array<f32, 3>( c0.y, c0.w, c1.y ); var P = vec3f( 0.0 ); var N = vec3f( 0.0 ); let stride = u32( nb ) * 4u;
  for( var c = 0; c < 3; c++ ){
    let cw = W[ c ]; if( cw < 0.001 || cnt[ c ] < 1.0 ){ continue; }
    let f = select( fract( T[ c ] ), clamp( T[ c ], 0.0, 1.0 ), c == 2 ) * cnt[ c ]; let f0 = floor( f ); let fr = f - f0; let f1 = select( ( f0 + 1.0 ) % cnt[ c ], min( f0 + 1.0, cnt[ c ] ), c == 2 );
    let r0 = u32( row[ c ] + f0 ) * stride; let r1 = u32( row[ c ] + f1 ) * stride;
    for( var j = 0; j < 4; j++ ){
      let sw = skw[ j ] * cw; if( sw <= 0.0 ){ continue; } let b = u32( ski[ j ] ) * 4u;
      let m0 = mix( pose[ r0 + b ].xyz, pose[ r1 + b ].xyz, fr ); let m1 = mix( pose[ r0 + b + 1u ].xyz, pose[ r1 + b + 1u ].xyz, fr ); let m2 = mix( pose[ r0 + b + 2u ].xyz, pose[ r1 + b + 2u ].xyz, fr ); let m3 = mix( pose[ r0 + b + 3u ].xyz, pose[ r1 + b + 3u ].xyz, fr );
      P += sw * ( m0 * pos.x + m1 * pos.y + m2 * pos.z + m3 ); N += sw * ( m0 * nor.x + m1 * nor.y + m2 * nor.z );
    }
  }
  return mat3x3<f32>( I0.xyz + qRot( q, P ) * I0.w, qRot( q, normalize( N ) ), vec3f( 0.0, 0.0, T.w ) );
}`, [common]);

/** 覆瓦鳞：返回 (高度对 q 的梯度, 高度, 鳞片随机数)，前缘压后缘 */
export const scaleAt = wgslFn(/* wgsl */`fn scaleAt( q: vec2f ) -> vec4f {
  let cell = floor( q ); var best = -1e9; var e = 0.0; var c0 = vec2f( 0.0 );
  for( var j = -1; j <= 1; j++ ){ for( var i = -1; i <= 1; i++ ){
    let row = cell.y + f32( j ); let c = vec2f( cell.x + f32( i ) + 0.5 * abs( row % 2.0 ), row ); let d = length( q - c ); let key = c.x + 0.01 * c.y;
    if( d < 0.78 && key > best ){ best = key; e = 0.78 - d; c0 = c; }
  } }
  let u = clamp( e / 0.26, 0.0, 1.0 ); let v = q - c0;
  return vec4f( -v / max( length( v ), 1e-4 ) * ( 6.0 * u * ( 1.0 - u ) / 0.26 ), u * u * ( 3.0 - 2.0 * u ), fract( sin( dot( c0, vec2f( 12.9898, 78.233 ) ) ) * 43758.5453 ) );
}`);
/** 鸟嘌呤片层的薄膜干涉色：光程差随视角缩短，掠视偏蓝 */
export const filmAt = wgslFn(/* wgsl */`fn filmAt( nv: f32, d: f32 ) -> vec3f {
  let ct = sqrt( 1.0 - ( 1.0 - nv * nv ) * 0.55 ); let k = 6.2831853 * d * ct / vec3f( 0.62, 0.54, 0.46 ); return 0.5 + 0.5 * cos( k );
}`);
