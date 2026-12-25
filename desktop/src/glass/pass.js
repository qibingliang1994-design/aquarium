/* ================================================================
 * 液态玻璃通道：成片输出之后，只在界面所在的那一小块上再画一遍。
 * 玻璃直接取景深之后的场景（线性、未调色）和泛光的亮度金字塔，折射完再走同一条调色，所以不用另存一份成片，也不用额外做模糊。
 *   形状   圆角矩形的距离场，靠近时平滑相并（液体粘连）；边缘按凸面弯曲，中间是平的
 *   折射   斯涅尔定律，红绿蓝三个折射率，色散只出现在弯边上
 *   易读   暗处和中间调原样透过来，只收最亮的部分；白字靠 ui.css 里字后面的暗晕托住
 * 没有形状时整个通道不画。效果思路参考 canvasui.dev 的 Glass / Liquid / Ripple，代码是按本管线重写的
 * ================================================================ */
import { DataTexture, FloatType, NearestFilter, RGBAFormat, NodeMaterial, Mesh, OrthographicCamera, PlaneGeometry, CustomBlending, AddEquation, OneFactor, OneMinusSrcAlphaFactor, DoubleSide, Vector2, Vector3, Vector4 } from 'three/webgpu';
import { Fn, mix, sampler, screenCoordinate, texture, uniform, uv, vec4, wgslFn } from 'three/tsl';

/** 同时最多几块形状；SURFACE 是玻璃面，LENS 是面里的水滴 */
export const MAX = 8, SURFACE = 0, LENS = 1;
/** 阴影向外淡出的距离（界面单位） */
const SHADE = 44;

const shapeFn = wgslFn(/* wgsl */`fn glassShape( p: vec2f, tS: texture_2d<f32>, n: f32, k: f32, u: f32, wave: vec4f ) -> vec4f {
  let e = 0.75; let d = glassField( p, tS, n, k );
  if( d.x > ${SHADE.toFixed(1)} * u ){ return vec4f( 0.0, 0.0, d.x, 1e4 ); }
  let gx = glassField( p + vec2f( e, 0.0 ), tS, n, k ) - glassField( p - vec2f( e, 0.0 ), tS, n, k );
  let gy = glassField( p + vec2f( 0.0, e ), tS, n, k ) - glassField( p - vec2f( 0.0, e ), tS, n, k );
  let g = vec2f( gx.x, gy.x ) / ( 2.0 * e ); let gl = vec2f( gx.y, gy.y ) / ( 2.0 * e );
  var s = g * glassSlope( d.x, 20.0 * u );
  if( d.y < 0.0 ){ s += gl * glassSlope( d.y, 10.0 * u ) * 0.5 * smoothstep( 0.0, -1.6 * u, d.y ); }
  let q = p - wave.xy; let r = length( q ); let front = wave.z * 190.0 * u; let w = ( r - front ) / ( 15.0 * u );          // 按下时从落点散开的一圈水波
  s += q / max( r, 1.0 ) * sin( w * 2.4 ) * exp( -w * w ) * wave.w;
  return vec4f( s, d.x, d.y );
}`, [wgslFn(/* wgsl */`fn glassField( p: vec2f, tS: texture_2d<f32>, n: f32, k: f32 ) -> vec2f {
  var d = 1e4; var l = 1e4;
  for( var i = 0; i < i32( n ); i++ ){
    let a = textureLoad( tS, vec2i( i, 0 ), 0 ); let b = textureLoad( tS, vec2i( i, 1 ), 0 );
    let q = abs( p - a.xy ) - a.zw + b.x; let v = length( max( q, vec2f( 0.0 ) ) ) + min( max( q.x, q.y ), 0.0 ) - b.x;
    if( b.y > 0.5 ){ l = min( l, v ); } else { let h = max( k - abs( d - v ), 0.0 ) / k; d = min( d, v ) - h * h * k * 0.25; }
  }
  return vec2f( d, l );
}`), wgslFn(/* wgsl */`fn glassSlope( d: f32, w: f32 ) -> f32 { let t = clamp( 1.0 + d / w, 0.0, 1.0 ); let t2 = t * t; return min( t2 * t / pow( max( 1.0 - t2 * t2, 1e-3 ), 0.75 ), 4.0 ); }`)]);

/** 透过玻璃看到的场景（线性，已乘曝光） */
const bodyFn = wgslFn(/* wgsl */`fn glassBody( p: vec2f, g: vec4f, res: vec2f, u: f32, exposure: f32, tC: texture_2d<f32>, sC: sampler, tB: texture_2d<f32>, sB: sampler ) -> vec4f {
  if( g.z > 0.5 ){ return vec4f( 0.0 ); }
  let N = normalize( vec3f( g.xy, 1.0 ) ); let depth = 64.0 * u; let I = vec3f( 0.0, 0.0, -1.0 );
  let rg = refract( I, N, 1.0 / 1.50 ); let rr = refract( I, N, 1.0 / 1.44 ); let rb = refract( I, N, 1.0 / 1.57 );
  let pg = p - rg.xy / rg.z * depth; let pr = p - rr.xy / rr.z * depth; let pb = p - rb.xy / rb.z * depth;
  let edge = smoothstep( 0.15, 1.1, length( g.xy ) );
  let sharp = vec3f( textureSampleLevel( tC, sC, pr / res, 0.0 ).r, textureSampleLevel( tC, sC, pg / res, 0.0 ).g, textureSampleLevel( tC, sC, pb / res, 0.0 ).b ) * exposure;
  let R = mix( 3.2, 1.6, smoothstep( 0.0, -3.0 * u, g.w ) ) * u; let lod = log2( max( R * 0.3, 1.0 ) ); var soft = vec3f( 0.0 );                // 水滴里更清楚
  for( var i = 0; i < 10; i++ ){ let a = f32( i ) * 2.39996323; soft += textureSampleLevel( tB, sB, ( pg + sqrt( ( f32( i ) + 0.5 ) / 10.0 ) * R * vec2f( cos( a ), sin( a ) ) ) / res, lod ).rgb; }
  var c = mix( soft / 10.0, min( sharp, vec3f( 24.0 ) ), mix( 0.45, 0.90, edge ) );
  let dir = g.xy / max( length( g.xy ), 1e-3 ); let F = 0.04 + 0.96 * pow( 1.0 - N.z, 4.0 );                                // 弯边映出外侧的大块颜色：靠缸的一边带上水色和灯光
  let env = textureSampleLevel( tB, sB, clamp( ( p + dir * 230.0 * u ) / res, vec2f( 0.02 ), vec2f( 0.98 ) ), 5.0 ).rgb;
  c = mix( c, env, F * edge ); return vec4f( max( c, vec3f( 0.0 ) ), 1.0 );
}`);

/** 调色之后：压暗玻璃面，加高光、水滴、投影。输出预乘 alpha */
const faceFn = wgslFn(/* wgsl */`fn glassFace( p: vec2f, g: vec4f, c: vec3f, u: f32, ptr: vec3f, solid: f32, time: f32 ) -> vec4f {
  let d = g.z; let a = clamp( 0.5 - d, 0.0, 1.0 ); let fall = clamp( 1.0 - d / ( ${SHADE.toFixed(1)} * u ), 0.0, 1.0 ); let shade = 0.20 * fall * fall * fall;
  if( a <= 0.0 ){ return vec4f( 0.0, 0.0, 0.0, shade ); }
  let W = vec3f( 0.2126, 0.7152, 0.0722 ); let Y = max( dot( c, W ), 1e-3 ); let bend = clamp( length( g.xy ) / 2.2, 0.0, 1.0 );
  let over = max( Y - 0.36, 0.0 ); let Yd = min( Y, 0.36 ) + 0.27 * over / ( over + 0.27 ); let sat = max( max( c.r, c.g ), c.b ) - min( min( c.r, c.g ), c.b );
  let calm = max( mix( vec3f( Y ), c, 1.0 + 0.3 * smoothstep( 0.10, 0.35, sat ) ), vec3f( 0.0 ) ) * vec3f( 0.985, 1.002, 1.01 ) * Yd / Y;       // 素墙收成中性偏冷，水草和鱼的颜色反而提起来
  let t = clamp( 1.0 + d / ( 12.0 * u ), 0.0, 1.0 ); var o = calm * ( 1.0 - 0.16 * t * t );                                     // 弯边和玻璃面同一明暗，只微微收暗；提亮会泛白
  o = mix( o, vec3f( 0.13, 0.15, 0.16 ), solid );
  let amb = 0.30 + 0.70 * smoothstep( 0.02, 0.55, Y ); let n = g.xy / max( length( g.xy ), 1e-3 ); let f = dot( n, vec2f( -0.64, -0.77 ) );
  let arc = pow( abs( f ), 7.0 ) * select( 0.35, 0.80, f > 0.0 );                                                           // 高光只落在左上角，右下角有一点回光，直边几乎没有
  let line = smoothstep( -1.7 * u, -0.6 * u, d ); o += ( o * line * 0.22 + vec3f( line * arc * 0.55 + bend * bend * arc * 0.08 ) ) * amb;
  o += vec3f( 0.75, 0.95, 1.0 ) * line * 0.075 * ( 1.0 - smoothstep( 0.0, 0.16, Y ) );                                     // 夜里背景全黑时，留一道很淡的轮廓
  o += vec3f( exp( d / ( 13.0 * u ) ) * max( f, 0.0 ) * 0.025 * amb );                                                       // 左上来光，朝里慢慢暗下去
  o += vec3f( 0.75, 1.0, 1.0 ) * glassWeb( p / ( 46.0 * u ), time ) * ( 0.030 + 0.02 * t * t ) * amb;                       // 缸里漏出来的水光，在玻璃上缓缓游动
  let fine = 1.0 - smoothstep( 0.35 * u, 1.15 * u, abs( g.w + 1.0 * u ) ); o += vec3f( ( 0.025 * smoothstep( 0.5, -1.0, g.w ) + fine * ( 0.07 + arc * 0.32 ) ) * amb );
  let q = ( p - ptr.xy ) / ( 74.0 * u ); o += vec3f( exp( -dot( q, q ) ) * 0.055 * ptr.z * amb );                            // 指针附近微微亮起
  return vec4f( min( o, vec3f( 1.0 ) ) * a, a + shade * ( 1.0 - a ) );
}`, [wgslFn(/* wgsl */`fn glassWeb( q: vec2f, time: f32 ) -> f32 {
  var v = q; var w = 0.0; for( var i = 1; i < 4; i++ ){ let k = f32( i ); v += vec2f( sin( v.y * 1.1 + time * 0.31 + k * 1.7 ), cos( v.x * 1.2 - time * 0.27 + k * 2.3 ) ) * 0.75; w += 1.0 - abs( sin( v.x + v.y * 0.6 + k ) ); }
  return pow( clamp( w / 3.0, 0.0, 1.0 ), 5.0 );
}`)]);

/** @param {{ tC:any, tB:any, res:any, exposure:any, grade:(c:any)=>any, bloomK:any }} o tC 景深后的场景，tB 亮度金字塔（已乘曝光） */
export function createGlass({ tC, tB, res, exposure, grade, bloomK }){
  const data = new Float32Array(MAX*2*4), tS = new DataTexture(data, MAX, 2, RGBAFormat, FloatType); tS.minFilter = tS.magFilter = NearestFilter; tS.needsUpdate = true;
  const n = uniform(0), k = uniform(12), u = uniform(1), box = uniform(new Vector4()), wave = uniform(new Vector4()), ptr = uniform(new Vector3()), solid = uniform(0), time = uniform(0), size = new Vector2(), px = screenCoordinate.xy;
  const m = new NodeMaterial(); m.depthTest = m.depthWrite = false; m.transparent = true; m.side = DoubleSide;
  m.blending = CustomBlending; m.blendEquation = AddEquation; m.blendSrc = OneFactor; m.blendDst = OneMinusSrcAlphaFactor; m.premultipliedAlpha = true;
  const at = uv(); m.vertexNode = vec4(mix(box.x, box.z, at.x), mix(box.y, box.w, at.y), 0, 1);
  m.fragmentNode = Fn(()=>{
    const g = shapeFn({ p:px, tS:texture(tS), n, k, u, wave }).toVar(), c = bodyFn({ p:px, g, res, u, exposure, tC, sC:sampler(tC), tB, sB:sampler(tB) }).toVar();
    const halo = tB.sample(px.div(res)).level(5).rgb;
    return faceFn({ p:px, g, c:grade(mix(c.rgb, halo, bloomK)), u, ptr, solid, time });
  })();
  const quad = new Mesh(new PlaneGeometry(1,1), m), cam = new OrthographicCamera(-1,1,1,-1,0,1); quad.frustumCulled = false;   // QuadMesh 固定铺满全屏，这里只盖界面那一块
  return {
    solid, time, get count(){ return n.value; },
    /** 这一帧的形状。坐标都是 CSS 像素，scale 换算到画布像素
     * @param {{ x:number, y:number, w:number, h:number, r:number, lens?:boolean }[]} list @param {{ scale:number, unit:number, merge:number, wave:number[], pointer:number[] }} o x, y 是左上角 */
    set(list, { scale, unit, merge, wave:wv, pointer }){
      const l = list.filter(s=>s.w>0.5 && s.h>0.5).slice(0, MAX); n.value = l.length; if(!l.length) return;
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const pad = SHADE*unit;
      l.forEach((s,i)=>{
        const hx = s.w/2*scale, hy = s.h/2*scale; data.set([(s.x+s.w/2)*scale, (s.y+s.h/2)*scale, hx, hy], i*4); data.set([Math.min(s.r*scale, hx, hy), s.lens ? LENS : SURFACE, 0, 0], (MAX+i)*4);
        if(!s.lens){ x0 = Math.min(x0, s.x-pad); y0 = Math.min(y0, s.y-pad); x1 = Math.max(x1, s.x+s.w+pad); y1 = Math.max(y1, s.y+s.h+pad); }
      });
      tS.needsUpdate = true; u.value = unit*scale; k.value = Math.max(merge*unit*scale, 1); wave.value.set(wv[0]*scale, wv[1]*scale, wv[2], wv[3]); ptr.value.set(pointer[0]*scale, pointer[1]*scale, pointer[2]);
      box.value.set(x0*scale, y0*scale, x1*scale, y1*scale);
    },
    render(renderer){
      if(!n.value) return; renderer.getDrawingBufferSize(size); const b = box.value, keep = b.clone(), W = size.x, H = size.y;
      b.set(Math.max(0,b.x)/W*2-1, 1-Math.min(H,b.w)/H*2, Math.min(W,b.z)/W*2-1, 1-Math.max(0,b.y)/H*2);
      try{ renderer.render(quad, cam); }finally{ b.copy(keep); }
    },
  };
}
