/* ================================================================
 * 景深：TAA 之后、泛光之前。按真实镜头算弥散圆（口径约 f/8），但为水景让步两处：
 *   1. 容差内一律不糊——主视下整缸前中后景都锐利，木纹石面不被抹平，只有极近 / 极远才柔化
 *   2. 对焦取画面中部的平均视距（按 1/z 平均），不追单条鱼，鱼游过时焦点不跳
 * 先按 16 像素一块求最大弥散圆，附近都清楚的像素原样输出，所以主视几乎不花时间
 * ================================================================ */
import { HalfFloatType, LinearFilter, MathUtils, NearestFilter, RGBAFormat, RenderTarget, Vector2, Vector3 } from 'three/webgpu';
import { screenCoordinate, texture, uniform, wgslFn } from 'three/tsl';
import { OPEN, WY } from './dims.js';
import { F } from './frame.js';

const TILE = 16, MAX_R = 9, TOL = 1.2;                                  // 半径上限与容差：4K 像素
/** 口径（场景单位，1 = 0.26 m）：35 mm 镜头 f/8 约 4.4 mm */
export const APERTURE = 0.017;

const focusFn = wgslFn(/* wgsl */`fn focusAt( tD: texture_depth_2d, res: vec2f, nf: vec2f, tP: texture_2d<f32>, reset: f32, aim: f32 ) -> vec4f {
  if( aim > 0.0 ){ return vec4f( 1.0 / aim, 0.0, 0.0, 1.0 ); }                    // 指定对焦距离（鱼的特写）
  var s = 0.0; for( var y = 0; y < 5; y++ ){ for( var x = 0; x < 7; x++ ){
    let uv = vec2f( 0.5 ) + ( vec2f( f32( x ) - 3.0, f32( y ) - 2.0 ) ) * vec2f( 0.065, 0.085 ); s += ( nf.y - textureLoad( tD, vec2i( uv * res ), 0 ) * ( nf.y - nf.x ) ) / ( nf.x * nf.y );
  } }
  let f = s / 35.0; return vec4f( mix( textureLoad( tP, vec2i( 0 ), 0 ).r, f, select( 0.05, 1.0, reset > 0.5 ) ), 0.0, 0.0, 1.0 );
}`);
/** 带符号弥散圆半径（像素）：负 = 比焦点近 */
const cocCode = /* wgsl */`fn cocOf( z: f32, focus: f32, nf: vec2f, k: f32, px: f32 ) -> f32 {
  let d = focus - ( nf.y - z * ( nf.y - nf.x ) ) / ( nf.x * nf.y ); return sign( d ) * min( max( abs( d ) * k - ${TOL} * px, 0.0 ), ${MAX_R.toFixed(1)} * px );
}`;
export const coc = wgslFn(cocCode);
// 正数 3 以上编码前向层的反深度。按同一深度建粗瓦片及逐像素弥散圆。
// 界面图是整张 4K 半精度纹理，逐像素九抽它的代价在微距大虚化机位上约 0.4 ms。瓦片通道本来就要读它，
// 顺手把“这一块里有没有膜”记进 g：与深度同一套 4×4 稀疏样点（16 抽，第 38 批的 8×8 共 64 抽在礁缸微距机位多花约 0.1 ms），
// 漏掉的细膜由逐像素通道的九块邻域兜住；逐像素通道只在周围九块有膜时才读界面图。没有前向层的帧两处都不读。
const tileFn = wgslFn(/* wgsl */`fn tileMax( tF: texture_2d<f32>, px: vec2f, tD: texture_depth_2d, res: vec2f, nf: vec2f, tO: texture_2d<f32>, k: f32, scale: f32, film: f32 ) -> vec4f {
  let o = vec2i( px ) * ${TILE}; let f = textureLoad( tO, vec2i( 0 ), 0 ).r; let mx = vec2i( res ) - 1; var m = 0.0; var g = 0.0;
  if( film < 0.5 ){
    for( var y = 0; y < 4; y++ ){ for( var x = 0; x < 4; x++ ){ m = max( m, abs( cocOf( textureLoad( tD, min( o + vec2i( x, y ) * 4 + 2, mx ), 0 ), f, nf, k, scale ) ) ); } }
    return vec4f( m, 0.0, 0.0, 1.0 );
  }
  for( var y = 0; y < 4; y++ ){ for( var x = 0; x < 4; x++ ){
    let p = min( o + vec2i( x, y ) * 4 + 2, mx ); let tag = textureLoad( tF, p, 0 ).a; g = max( g, step( 3.0, tag ) );
    m = max( m, abs( cocOf( min( textureLoad( tD, p, 0 ), 1.0 - max( tag - 3.0, 0.0 ) / 128.0 ), f, nf, k, scale ) ) );
  } }
  return vec4f( m, g, 0.0, 1.0 );
}`, [coc]);
/* 逐像素弥散圆。轮廓上的像素已被 TAA 混进了前景色，却可能带着背景的深度：一律按九宫格里最近的那个算，否则前景色会被当成远景糊开，叶缘外多出一圈重影 */
const mapFn = wgslFn(/* wgsl */`fn cocMap( tF: texture_2d<f32>, px: vec2f, tD: texture_depth_2d, tT: texture_2d<f32>, tO: texture_2d<f32>, res: vec2f, nf: vec2f, k: f32, scale: f32 ) -> vec4f {
  let ip = vec2i( px ); let tm = vec2i( textureDimensions( tT ) ) - 1; let tc = ip / ${TILE}; var R = 0.0; var film = 0.0;
  for( var y = -1; y <= 1; y++ ){ for( var x = -1; x <= 1; x++ ){ let t = textureLoad( tT, clamp( tc + vec2i( x, y ), vec2i( 0 ), tm ), 0 ).rg; R = max( R, t.x ); film = max( film, t.y ); } }
  if( R < 0.6 ){ return vec4f( 0.0 ); } let mx = vec2i( res ) - 1; var z = 1.0;
  for( var y = -1; y <= 1; y++ ){ for( var x = -1; x <= 1; x++ ){ z = min( z, textureLoad( tD, clamp( ip + vec2i( x, y ), vec2i( 0 ), mx ), 0 ) ); } }
  if( film > 0.5 ){
    // 膜深度随标签单调递减。九个样本只需对最大的标签解码一次。
    var tag = 0.0;
    for( var y = -1; y <= 1; y++ ){ for( var x = -1; x <= 1; x++ ){ tag = max( tag, textureLoad( tF, clamp( ip + vec2i( x, y ), vec2i( 0 ), mx ), 0 ).a ); } }
    z = min( z, 1.0 - max( tag - 3.0, 0.0 ) / 128.0 );
  }
  return vec4f( cocOf( z, textureLoad( tO, vec2i( 0 ), 0 ).r, nf, k, scale ), R, 0.0, 1.0 );
}`, [coc]);
const dofFn = wgslFn(/* wgsl */`fn dof( px: vec2f, tC: texture_2d<f32>, tM: texture_2d<f32>, res: vec2f${OPEN ? ', live: f32' : ''} ) -> vec4f {
  let ip = vec2i( px ); let c0 = textureLoad( tC, ip, 0 );${OPEN ? ' if( live <= 0.0 ){ return c0; }' : ''} let m0 = textureLoad( tM, ip, 0 ).rg; let R = m0.y; if( R < 0.6 ){ return c0; }
  let r0 = abs( m0.x ); let mx = vec2i( res ) - 1; var w = 1.0 / max( r0 * r0, 1.0 ); var c = min( c0.rgb, vec3f( 40.0 ) ) * w; var fw = 0.0; var fc = vec3f( 0.0 );
  let m = i32( clamp( 8.0 + R * R * 0.22, 10.0, 26.0 ) ); let n = f32( m );                                        // 抽样数随弥散圆面积走
  for( var i = 0; i < m; i++ ){
    let q = sqrt( ( f32( i ) + 0.5 ) / n ) * R; let a = f32( i ) * 2.39996323; let j = clamp( vec2i( px + q * vec2f( cos( a ), sin( a ) ) ), vec2i( 0 ), mx );
    let s = textureLoad( tM, j, 0 ).r; var r = abs( s ); if( s > m0.x ){ r = r0; }       // 背后的像不往清楚的前景上糊；前景自己虚掉时，边上半透，背后再清楚也要透进来，否则轮廓外留一圈暗边
    let g = clamp( r - q + 1.0, 0.0, 1.0 ) * R * R / ( n * max( r * r, 1.0 ) ); if( g <= 0.0 ){ continue; } let t = min( textureLoad( tC, j, 0 ).rgb, vec3f( 40.0 ) );
    if( s < m0.x - 1.0 ){ fc += t * g; fw += g; } else { c += t * g; w += g; }                                 // 前面虚掉的层单独累计：它盖住多大比例就占多少，与背后那层的权重无关，轮廓两侧才连得上
  }
  let a = clamp( fw, 0.0, 1.0 ); return vec4f( mix( c / w, fc / max( fw, 1e-5 ), a ), 1.0 );
}`);

/** @param {{ hist:any[], tF:any, tD:any, reset:any, post:(n:any)=>any, pxPerUnit:any, hasFilm:any }} o hist = 两张 TAA 结果；hasFilm = 本帧有没有前向鳍膜 */
export function createDof({ hist, tF, tD, reset, post, pxPerUnit, hasFilm }){
  const opt = { type:HalfFloatType, format:RGBAFormat, depthBuffer:false, generateMipmaps:false }, near = { ...opt, minFilter:NearestFilter, magFilter:NearestFilter };
  const rt = new RenderTarget(1, 1, { ...opt, minFilter:LinearFilter, magFilter:LinearFilter }), tile = new RenderTarget(1, 1, near), map = new RenderTarget(1, 1, near), foc = [new RenderTarget(1, 1, near), new RenderTarget(1, 1, near)];
  const px = screenCoordinate.xy, nf = uniform(new Vector2(0.05, 40)), amount = uniform(1), live = uniform(1), aim = uniform(0), k = pxPerUnit.mul(APERTURE*0.5).mul(amount).mul(live), scale = F.res.y.div(2160), tO = foc.map(t=>texture(t.texture)), tH = hist.map(t=>texture(t.texture));
  const qF = [0,1].map(i=>post(focusFn({ tD, res:F.res, nf, tP:tO[1-i], reset, aim }))), qT = tO.map(t=>post(tileFn({ tF, px, tD, res:F.res, nf, tO:t, k, scale, film:hasFilm })));
  const qM = tO.map(t=>post(mapFn({ tF, px, tD, tT:texture(tile.texture), tO:t, res:F.res, nf, k, scale }))), qD = tH.map(t=>post(dofFn({ px, tC:t, tM:texture(map.texture), res:F.res, ...(OPEN && { live }) })));
  /** 自然水域离得远时谁都清楚：弥散圆够不着容差，几道全屏通道却照跑，要一毫秒。按看到水面的视距收掉，凑近了再打开 */
  const ahead = new Vector3(), near01 = c => 1-MathUtils.smoothstep((c.position.y-WY)/Math.max(0.2, -c.getWorldDirection(ahead).y), 3, 4.5);
  return {
    map,
    /** 0 = 关（关景深对照帧），1 = 标定光圈 */ amount, /** 对焦视距，0 = 自动 */ aim, rt, focus:foc, /** 给界面通道：远近裁面、弥散圆系数与像素比例，算法与这里同一条 cocOf */ nf, k, scale,
    resize(w, h){ rt.setSize(w,h); map.setSize(w,h); tile.setSize(Math.ceil(w/TILE), Math.ceil(h/TILE)); return [rt, map, tile]; },
    /** on = false：通道诊断图，原样通过 */
    render(full, flip, camera, on){ live.value = on ? OPEN ? near01(camera) : 1 : 0; nf.value.set(camera.near, camera.far); full(foc[flip], qF[flip], 'dof'); if(!OPEN || live.value>0){ full(tile, qT[flip], 'dof'); full(map, qM[flip], 'dof'); } full(rt, qD[flip], 'dof'); },
  };
}
