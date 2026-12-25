/* ================================================================
 * 加载期 GPU 纹理压缩：RGBA8 → BC7（模式 6）/ BC5（法线两通道各自独立量化）
 * 4K 全通道贴图若按 RGBA8 驻留，每张 85 MB，二十多张就到 2 GB；压缩后 1/4，采样带宽同比下降
 * 过程：图片 → rgba8 源纹理 → 计算着色器逐级生成 mip（sRGB 图在线性空间平均）→ 逐级编码 → 拷进三方纹理
 * ================================================================ */
import { CompressedTexture, RGBA_BPTC_Format, RED_GREEN_RGTC2_Format, UnsignedByteType, LinearFilter, LinearMipmapLinearFilter, SRGBColorSpace } from 'three/webgpu';

const MIP = /* wgsl */`
@group(0) @binding(0) var S: texture_2d<f32>; @group(0) @binding(1) var D: texture_storage_2d<rgba8unorm, write>; @group(0) @binding(2) var<uniform> srgb: vec4f;
fn lin( c: vec3f ) -> vec3f { return select( c, pow( c, vec3f( 2.2 ) ), srgb.x > 0.5 ); } fn enc( c: vec3f ) -> vec3f { return select( c, pow( c, vec3f( 1.0 / 2.2 ) ), srgb.x > 0.5 ); }
@compute @workgroup_size( 8, 8 ) fn main( @builtin( global_invocation_id ) g: vec3u ) {
  let m = vec2i( textureDimensions( S ) ) - 1; let p = vec2i( g.xy ) * 2; var c = vec3f( 0.0 ); var a = 0.0;
  for( var i = 0; i < 4; i++ ){ let t = textureLoad( S, min( p + vec2i( i & 1, i >> 1 ), m ), 0 ); c += lin( t.rgb ); a += t.a; }
  // 轮廓通道：取偏向最大值的平均，mip 里细叶柄不至于提前消失。半透明的鱼鳍（srgb.y）照实平均：逐级乘上去，离远两级鳍膜就成了实心片
  textureStore( D, vec2i( g.xy ), vec4f( enc( c * 0.25 ), select( a * 0.25, clamp( a * 0.25 * 1.12, 0.0, 1.0 ), srgb.x > 0.5 && srgb.y < 0.5 ) ) );
}`;
const HEAD = /* wgsl */`
@group(0) @binding(0) var S: texture_2d<f32>; @group(0) @binding(1) var<storage, read_write> O: array<vec4u>; @group(0) @binding(2) var<uniform> U: vec4u;   // U.x = 每行块数（已按 256 字节对齐）
var<private> px: array<vec4f, 16>;
fn load( b: vec2u ) { let m = vec2i( textureDimensions( S ) ) - 1; for( var i = 0; i < 16; i++ ){ px[ i ] = textureLoad( S, min( vec2i( b * 4u ) + vec2i( i & 3, i >> 2 ), m ), 0 ) * 255.0; } }
var<private> w: vec4u; var<private> pos: u32;
fn put( v: u32, n: u32 ) { let k = pos >> 5u; let s = pos & 31u; w[ k ] |= v << s; if( s + n > 32u ){ w[ k + 1u ] |= v >> ( 32u - s ); } pos += n; }
`;
const BC7 = HEAD+/* wgsl */`
const W = array<f32,16>( 0., 4., 9., 13., 17., 21., 26., 30., 34., 38., 43., 47., 51., 55., 60., 64. );
struct Q { a: vec4u, b: vec4u, pa: u32, pb: u32, e: f32 };
fn dq( v: vec4u, p: u32 ) -> vec4f { return vec4f( v * 2u + vec4u( p ) ); }
fn pick( A: vec4f, B: vec4f, c: vec4f ) -> vec2f {
  let d = B - A; let t = clamp( dot( c - A, d ) / max( dot( d, d ), 1e-4 ), 0.0, 1.0 ) * 64.0; var k = i32( t * 15.0 / 64.0 + 0.5 ); var best = 1e9; var bi = k;
  for( var j = max( k - 1, 0 ); j <= min( k + 1, 15 ); j++ ){ let e = c - mix( A, B, W[ j ] / 64.0 ); let s = dot( e, e ); if( s < best ){ best = s; bi = j; } }
  return vec2f( f32( bi ), best );
}
fn quant( A: vec4f, B: vec4f, opaque: bool ) -> Q {
  var q: Q; q.e = 1e9;
  for( var i = 0u; i < 4u; i++ ){
    let pa = i & 1u; let pb = i >> 1u; if( opaque && i != 3u ){ continue; }
    let a = vec4u( clamp( ( A - f32( pa ) ) * 0.5 + 0.5, vec4f( 0.0 ), vec4f( 127.0 ) ) ); let b = vec4u( clamp( ( B - f32( pb ) ) * 0.5 + 0.5, vec4f( 0.0 ), vec4f( 127.0 ) ) );
    var e = 0.0; for( var j = 0; j < 16; j++ ){ e += pick( dq( a, pa ), dq( b, pb ), px[ j ] ).y; }
    if( e < q.e ){ q = Q( a, b, pa, pb, e ); }
  }
  return q;
}
@compute @workgroup_size( 4, 4 ) fn main( @builtin( global_invocation_id ) g: vec3u ) {
  let bs = ( textureDimensions( S ) + 3u ) / 4u; if( any( g.xy >= bs ) ){ return; } load( g.xy );
  var mu = vec4f( 0.0 ); var amin = 255.0; for( var i = 0; i < 16; i++ ){ mu += px[ i ]; amin = min( amin, px[ i ].a ); } mu /= 16.0;
  var ax = vec4f( 0.0 ); var lo = vec4f( 255.0 ); var hi = vec4f( 0.0 ); for( var i = 0; i < 16; i++ ){ lo = min( lo, px[ i ] ); hi = max( hi, px[ i ] ); } ax = hi - lo + vec4f( 1e-3 );
  for( var k = 0; k < 5; k++ ){ var n = vec4f( 0.0 ); for( var i = 0; i < 16; i++ ){ let d = px[ i ] - mu; n += d * dot( d, ax ); } let l = length( n ); if( l < 1e-4 ){ break; } ax = n / l; }
  ax = normalize( ax ); var t0 = 1e9; var t1 = -1e9; for( var i = 0; i < 16; i++ ){ let t = dot( px[ i ] - mu, ax ); t0 = min( t0, t ); t1 = max( t1, t ); }
  var A = clamp( mu + ax * t0, vec4f( 0.0 ), vec4f( 255.0 ) ); var B = clamp( mu + ax * t1, vec4f( 0.0 ), vec4f( 255.0 ) ); let op = amin > 254.5;
  var q = quant( A, B, op );
  {                                                                             // 固定索引后最小二乘再求一次端点
    var aa = 0.0; var ab = 0.0; var bb = 0.0; var ca = vec4f( 0.0 ); var cb = vec4f( 0.0 ); let P = dq( q.a, q.pa ); let R = dq( q.b, q.pb );
    for( var i = 0; i < 16; i++ ){ let k = W[ i32( pick( P, R, px[ i ] ).x ) ] / 64.0; let j = 1.0 - k; aa += j * j; ab += j * k; bb += k * k; ca += px[ i ] * j; cb += px[ i ] * k; }
    let det = aa * bb - ab * ab; if( abs( det ) > 1e-3 ){ let r = quant( clamp( ( ca * bb - cb * ab ) / det, vec4f( 0.0 ), vec4f( 255.0 ) ), clamp( ( cb * aa - ca * ab ) / det, vec4f( 0.0 ), vec4f( 255.0 ) ), op ); if( r.e < q.e ){ q = r; } }
  }
  if( pick( dq( q.a, q.pa ), dq( q.b, q.pb ), px[ 0 ] ).x > 7.5 ){ q = Q( q.b, q.a, q.pb, q.pa, q.e ); }
  let P = dq( q.a, q.pa ); let R = dq( q.b, q.pb ); w = vec4u( 0u ); pos = 0u; put( 64u, 7u );
  for( var c = 0; c < 4; c++ ){ put( q.a[ c ], 7u ); put( q.b[ c ], 7u ); } put( q.pa, 1u ); put( q.pb, 1u );
  for( var i = 0; i < 16; i++ ){ let k = u32( pick( P, R, px[ i ] ).x ); if( i == 0 ){ put( min( k, 7u ), 3u ); } else { put( k, 4u ); } }
  O[ g.y * U.x + g.x ] = w;
}`;
const BC5 = HEAD+/* wgsl */`
fn chan( c: i32 ) {
  var lo = 255.0; var hi = 0.0; for( var i = 0; i < 16; i++ ){ lo = min( lo, px[ i ][ c ] ); hi = max( hi, px[ i ][ c ] ); }
  let a = u32( hi + 0.5 ); let b = u32( lo + 0.5 ); put( a, 8u ); put( b, 8u );
  for( var i = 0; i < 16; i++ ){ var k = 0u; if( a > b ){ let t = u32( clamp( ( hi - px[ i ][ c ] ) / ( hi - lo ) * 7.0 + 0.5, 0.0, 7.0 ) ); k = select( t + 1u, select( 1u, 0u, t == 0u ), t == 0u || t == 7u ); } put( k, 3u ); }
}
@compute @workgroup_size( 4, 4 ) fn main( @builtin( global_invocation_id ) g: vec3u ) {
  let bs = ( textureDimensions( S ) + 3u ) / 4u; if( any( g.xy >= bs ) ){ return; } load( g.xy ); w = vec4u( 0u ); pos = 0u; chan( 0 ); chan( 1 ); O[ g.y * U.x + g.x ] = w;
}`;

/** @param {any} renderer 已 init 的 WebGPURenderer */
export function createCompressor(renderer){
  const dev = /** @type {GPUDevice} */ (renderer.backend.device);
  if(!dev.features.has('texture-compression-bc')) return null;                  // 没有 BC 的平台（移动端）退回 RGBA8
  const pipe = code => dev.createComputePipeline({ layout:'auto', compute:{ module:dev.createShaderModule({ code }), entryPoint:'main' } });
  const P = { mip:pipe(MIP), bc7:pipe(BC7), bc5:pipe(BC5) };
  // 同一资产的多张贴图按序提交，前一张拷走后才会写下一张。临时空间仅在本次同步调用期间复用。
  const stride = dev.limits.minUniformBufferOffsetAlignment;
  const rowOf = w => Math.ceil(w/64)*16;
  const blocks = v => Math.ceil(v/4);
  let scratch;
  function workspace(w, h, levels){
    if(scratch?.w===w && scratch.h===h) return scratch;
    const src = dev.createTexture({ size:[w,h], format:'rgba8unorm', mipLevelCount:levels, usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT|GPUTextureUsage.STORAGE_BINDING });
    const buffers = [];
    queueMicrotask(()=>{
      if(scratch?.src===src) scratch = null;
      for(const buffer of buffers) buffer.destroy();
      src.destroy();
    });
    const views = Array.from({ length:levels }, (_,l)=>src.createView({ baseMipLevel:l, mipLevelCount:1 }));
    const params = dev.createBuffer({ size:stride*(levels+1), usage:GPUBufferUsage.UNIFORM|GPUBufferUsage.COPY_DST, mappedAtCreation:true });
    buffers.push(params);
    const range = params.getMappedRange();
    for(let l=0;l<levels;l++) new Uint32Array(range,(l+1)*stride,1)[0] = rowOf(w>>l);
    params.unmap();
    const uniform = i=>({ buffer:params, offset:i*stride, size:16 });
    // 每级编码完先拷走再编码下一级，整条命令只需要一块最大级别的临时存储。
    const buf = dev.createBuffer({ size:rowOf(w)*blocks(h)*16, usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_SRC });
    buffers.push(buf);
    scratch = { w, h, src, views, buf, params, uniform };
    return scratch;
  }
  /** @param {import('three').Texture} tex 已加载图片的纹理 @param {'color'|'normal'} kind @param {any} [into] 给了就写进这张已有的压缩纹理（尺寸、种类须相同），引用它的材质不用动 */
  return (tex, kind, into) => {
    const img = /** @type {any} */ (tex.image), w = img.width, h = img.height, srgb = tex.colorSpace===SRGBColorSpace, levels = Math.floor(Math.log2(Math.min(w,h)))-1;        // 边长只要求是 4 的倍数；小级 mip 不足一块的按整块算
    let out = into;
    try{
      const { src, views, buf, params, uniform } = workspace(w, h, levels);
      dev.queue.writeBuffer(params, 0, new Float32Array([srgb ? 1 : 0, tex.userData.film ? 1 : 0]));
      dev.queue.copyExternalImageToTexture({ source:img, flipY:tex.flipY }, { texture:src, premultipliedAlpha:false, colorSpace:'srgb' }, [w,h]);
      const cmd = dev.createCommandEncoder();
      for(let l=1;l<levels;l++){
        const p = cmd.beginComputePass(); p.setPipeline(P.mip); p.setBindGroup(0, dev.createBindGroup({ layout:P.mip.getBindGroupLayout(0), entries:[{ binding:0, resource:views[l-1] },{ binding:1, resource:views[l] },{ binding:2, resource:uniform(0) }] }));
        p.dispatchWorkgroups(Math.ceil((w>>l)/8), Math.ceil((h>>l)/8)); p.end();
      }
      if(!out){
        // three r187 由 mip 数量分配存储。内容全部由下方计算通道写入，不分配或上传整套空数据。
        const mips = Array.from({ length:levels }, (_,l)=>({ data:null, width:w>>l, height:h>>l }));
        out = new CompressedTexture(/** @type {any} */ (mips), w, h, kind==='normal' ? RED_GREEN_RGTC2_Format : RGBA_BPTC_Format, UnsignedByteType);
        out.colorSpace = tex.colorSpace; out.wrapS = tex.wrapS; out.wrapT = tex.wrapT; out.anisotropy = tex.anisotropy; out.magFilter = LinearFilter; out.minFilter = LinearMipmapLinearFilter; out.generateMipmaps = false;
        out.source.dataReady = false; out.needsUpdate = true; renderer.initTexture(out);
      }
      const dst = renderer.backend.get(out).texture, pipeE = kind==='normal' ? P.bc5 : P.bc7;
      for(let l=0;l<levels;l++){
        const bw = blocks(w>>l), bh = blocks(h>>l), row = rowOf(w>>l);
        const p = cmd.beginComputePass(); p.setPipeline(pipeE); p.setBindGroup(0, dev.createBindGroup({ layout:pipeE.getBindGroupLayout(0), entries:[{ binding:0, resource:views[l] },{ binding:1, resource:{ buffer:buf } },{ binding:2, resource:uniform(l+1) }] }));
        p.dispatchWorkgroups(Math.ceil(bw/4), Math.ceil(bh/4)); p.end();
        cmd.copyBufferToTexture({ buffer:buf, bytesPerRow:row*16, rowsPerImage:bh }, { texture:dst, mipLevel:l }, [bw*4, bh*4]);
      }
      dev.queue.submit([cmd.finish()]);
      return out;
    }catch(err){
      if(!into) out?.dispose();
      throw err;
    }finally{
      tex.dispose(); img.close?.();
    }
  };
}
