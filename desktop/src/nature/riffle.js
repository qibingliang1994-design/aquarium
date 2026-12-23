/* ================================================================
 * 有水流的水面：在静水的波谱上叠三样东西，写进同一张水面贴图，折射、倒影、焦散自动跟着变
 *   碎波：一张可平铺的细纹顺着流速图往下游漂，两份错开半拍轮流淡入淡出，漂多久都不会被拉花
 *   石头前：几道原地站着的弓形波，上游越贴石头越密
 *   石头后：向下游张开的两道水纹；石背那段水面乱，碎波加重
 * ================================================================ */
import { DataTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, RepeatWrapping } from 'three/webgpu';
import { DataUtils } from 'three';
import { wgslFn } from 'three/tsl';
import { HD, HW } from '../dims.js';
import { mulberry } from '../build/kit.js';

/** 最多几块石头有自己的水纹 */
export const N_STONE = 14;
/** 细纹一格多大（场景单位），一份漂多久换另一份（秒） */
const TILE = 2.6, SPAN = 2.2;

/** 可平铺的沫子花纹 0..1：大小两层泡，泡壁亮、泡心空，再被一层慢噪声弄得有厚有薄。值按名次摊匀，阈值取几成就露出几成 @param {number} N */
function froth(N){
  const r = mulberry(57), cells = (/** @type {number} */ n) => { const P = Array.from({ length:n*n }, ()=>[r(),r()]); return (/** @type {number} */ x, /** @type {number} */ y) => { const u = x*n, v = y*n, i = Math.floor(u), j = Math.floor(v); let a = 9, b = 9; for(let q=-1;q<=1;q++) for(let p=-1;p<=1;p++){ const c = P[((j+q+n)%n)*n+(i+p+n)%n], d = Math.hypot(i+p+c[0]-u, j+q+c[1]-v); if(d<a){ b = a; a = d; } else if(d<b) b = d; } return b-a; }; };
  const big = cells(13), small = cells(40), W = Array.from({ length:14 }, ()=>({ i:Math.round(r()*8-4), j:Math.round(r()*8-4), p:r()*6.283 })), v = new Float32Array(N*N);
  for(let y=0;y<N;y++) for(let x=0;x<N;x++){ const s = x/N, t = y/N; let slow = 0; for(const w of W) slow += Math.sin((w.i*s+w.j*t)*6.2832+w.p); v[y*N+x] = 0.9*Math.exp(-big(s,t)*4.5)+0.6*Math.exp(-small(s,t)*4)+0.16*slow; }
  const order = Array.from(v.keys()).sort((a,b)=>v[a]-v[b]), out = new Float32Array(N*N); order.forEach((o,k)=>{ out[o] = k/(N*N-1); }); return out;
}
/** 可平铺的碎波：h, dh/dx, dh/dz，第 4 个数是沫子花纹。整数波数，四边接得上；斜率按均方根归一到 1 @param {number} [N] */
export function chop(N=256){
  const r = mulberry(31), W = Array.from({ length:46 }, ()=>{ const k = 4+22*r()**1.5, a = r()*Math.PI*2, i = Math.round(k*Math.cos(a)), j = Math.round(k*Math.sin(a)); return { i, j, a:Math.hypot(i,j)**-1.55*(0.6+0.8*r()), p:r()*Math.PI*2 }; }).filter(w=>w.i||w.j), f = new Float32Array(N*N*3), K = Math.PI*2/TILE; let s = 0;
  for(let y=0;y<N;y++) for(let x=0;x<N;x++){ let h = 0, gx = 0, gz = 0; for(const w of W){ const q = (w.i*x+w.j*y)/N*Math.PI*2+w.p, c = Math.cos(q)*w.a; h += Math.sin(q)*w.a; gx += c*w.i*K; gz += c*w.j*K; } const o = (y*N+x)*3; f[o] = h; f[o+1] = gx; f[o+2] = gz; s += gx*gx+gz*gz; }
  const k = 1/Math.sqrt(s/(N*N)), lace = froth(N), out = new Uint16Array(N*N*4); for(let i=0;i<N*N;i++){ for(let c=0;c<3;c++) out[i*4+c] = DataUtils.toHalfFloat(f[i*3+c]*k); out[i*4+3] = DataUtils.toHalfFloat(lace[i]); }
  const t = new DataTexture(out, N, N, RGBAFormat, HalfFloatType); t.wrapS = t.wrapT = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
/** 石头 → 着色器用的表：[x, z, 半径, 强度] [朝下游的方向 x, z, 相位, 0] @param {import('./current.js').Current['stones']} stones */
export function stoneTable(stones){
  const l = stones.filter(s=>s.u>0.12).slice(0, N_STONE).flatMap((s,i)=>[[s.x, s.z, s.r, Math.min(1.3, s.u/0.6)*Math.min(1, 0.35+s.r)], [s.fx, s.fz, i*2.1, 0]]); while(l.length<N_STONE*2) l.push([0,0,0,0]); return l;
}

const f = (/** @type {number} */ v) => { const s = String(v); return /[.e]/.test(s) ? s : `${s}.0`; };
/** @param {boolean} foam 有白水：流速图第 4 个数是白沫的多少，盖住水面的份额写在结果的第 4 个数里 */
export const riverWave = foam => wgslFn(/* wgsl */`fn riverWave( still: vec4f, p: vec2f, t: f32, tF: texture_2d<f32>, sF: sampler, tN: texture_2d<f32>, sN: sampler, S: ptr<uniform, array<vec4<f32>, ${N_STONE*2}>> ) -> vec4f {
  let F = textureSampleLevel( tF, sF, p / vec2f( ${f(HW*2)}, ${f(HD*2)} ) + 0.5, 0.0 );
  var h = still.x; var g = still.yz;
  // 顺流漂的碎波
  let a = fract( t / ${f(SPAN)} ); let b = fract( a + 0.5 ); let ka = floor( t / ${f(SPAN)} ); let kb = floor( t / ${f(SPAN)} + 0.5 );
  let na = textureSampleLevel( tN, sN, ( p - F.xy * ( a - 0.5 ) * ${f(SPAN)} ) / ${f(TILE)} + ka * vec2f( 0.371, 0.617 ), 0.0 );
  let nb = textureSampleLevel( tN, sN, ( p - F.xy * ( b - 0.5 ) * ${f(SPAN)} ) / ${f(TILE)} + kb * vec2f( 0.371, 0.617 ) + 0.43, 0.0 );
  let wa = 1.0 - abs( 2.0 * a - 1.0 ); let wb = 1.0 - wa; let c = ( na.xyz * wa + nb.xyz * wb ) / sqrt( wa * wa + wb * wb ) * ( ${foam ? '0.018 + 0.125 * F.z' : '0.022 + 0.050 * F.z + 0.018 * min( F.w, 2.0 )'} );${foam ? `
  let thin = 1.0 - F.w; // 沫子花纹另取一次，顺着水流压长，拖成条
  let la = textureSampleLevel( tN, sN, ( p - F.xy * ( a - 0.5 ) * ${f(SPAN)} ) * vec2f( 0.62, 1.55 ) / ${f(TILE)} + ka * vec2f( 0.371, 0.617 ), 0.0 ).w; let lb = textureSampleLevel( tN, sN, ( p - F.xy * ( b - 0.5 ) * ${f(SPAN)} ) * vec2f( 0.62, 1.55 ) / ${f(TILE)} + kb * vec2f( 0.371, 0.617 ) + 0.43, 0.0 ).w;
  let lace = max( la * smoothstep( 0.0, 0.6, wa ), lb * smoothstep( 0.0, 0.6, wb ) ); let froth = 0.78 * smoothstep( thin, thin + 0.47, lace ) * smoothstep( 0.03, 0.45, F.w ) + 0.16 * F.w; // 一颗颗的沫子，底下衬一层裹着细气泡的水` : ''}
  h += c.x; g += c.yz;
  for( var i = 0; i < ${N_STONE}; i++ ){
    let q = (*S)[ i * 2 ]; let v = p - q.xy; let r = q.z; let d = length( v ); if( q.w <= 0.0 || d > r * 7.0 + 1.2 ){ continue; }
    let e = (*S)[ i * 2 + 1 ]; let along = dot( v, e.xy ); let side = vec2f( - e.y, e.x ); let off = dot( v, side ); let sway = 0.55 * sin( t * 1.7 + e.z ) + 0.35 * sin( t * 3.1 + e.z * 2.3 ) + 0.5 * still.x * 60.0;
    // 上游的弓形波：站在原地，只前后轻轻晃
    let gap = d - r; let fore = smoothstep( 0.35, -0.45, along / max( d, 1e-3 ) ) * smoothstep( -0.06, 0.04, gap ) * exp( - max( gap, 0.0 ) / ( 0.16 + 0.22 * r ) );
    let k1 = 30.0; let ph = k1 * gap + sway; let a1 = 0.0052 * q.w * fore; h += a1 * cos( ph ); g -= v / max( d, 1e-3 ) * ( a1 * k1 * sin( ph ) );
    // 下游张开的两道
    let s = sign( off ); let y = abs( off ) - r * 0.80; let n2 = vec2f( -0.41, 0.91 ); let across = dot( vec2f( along, y ), n2 ); let down = along * 0.91 + y * 0.41;
    if( down > 0.0 ){
      let wide = 0.09 + 0.10 * down; let k2 = 27.0 / ( 1.0 + 0.22 * down ); let a2 = 0.0050 * q.w * exp( - across * across / ( wide * wide ) ) * exp( - down / ( 2.6 * r + 0.6 ) ) * smoothstep( 0.0, 0.18, down );
      let p2 = k2 * across + sway * 0.8 + 1.2; h += a2 * cos( p2 ); g -= ( e.xy * n2.x + side * ( s * n2.y ) ) * ( a2 * k2 * sin( p2 ) );
    }
  }
  return vec4f( h, g, ${foam ? 'froth' : '1.0'} );
}`);
