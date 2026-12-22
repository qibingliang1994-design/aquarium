/* ================================================================
 * 自然水域替换掉的那几段着色：太阳代替灯带，天空和岸代替房间。同名函数、同样的参数，passes 与 gi 的其余部分不用改
 * ================================================================ */
import { WY } from '../dims.js';
import { SUN, SUN_AIR } from './sun.js';

const f = v => { const s = String(v); return /[.e]/.test(s) ? s : `${s}.0`; }, v3 = a => `vec3f( ${a.map(v=>f(+v.toFixed(5))).join(', ')} )`;
/** 岸面的平均高度 */
const GROUND = WY+0.22;
/** 平行光：各处照度相同，不随远近衰减 */
export const SUN_LAMP = /* wgsl */`fn lampGeom( P: vec3f, L: vec3f ) -> vec4f { return vec4f( normalize( L - P ), ${f(SUN.k)} ); }`;

/** 探针的光线离开水面之后：往上是天空，往下落在岸上 @param {{ PR:any[], ENV_W:number, ENV_H:number }} o PR = 水上探针组的格数、范围、起始编号 */
export const skyBounce = ({ PR:[n,lo,hi,off], ENV_W, ENV_H }) => /* wgsl */`if( outside && T.y > 0.02 ){
      if( march ){ d = normalize( vec3f( d.x * NW, sqrt( max( 1.0 - NW * NW * ( 1.0 - d.y * d.y ), 1e-4 ) ), d.z * NW ) ); if( tank ){ T *= NW * NW; } }      // 出水时折一下，整片天空才压进临界角的那个圆里。圆小了，辐亮度按折射率平方变大，水下的天光才和太阳直射用同一套能量
      if( d.y < -1e-3 ){
        let H = p + d * max( ( p.y - ${f(GROUND)} ) / -d.y, 0.0 ); let N = vec3f( 0.0, 1.0, 0.0 ); let q = lampGeom( H, P0 );
        L += T * floorA * 0.31830989 * ( shE( H + N * 0.1, N, sh, ${n}, ${lo}, ${hi}, ${off} ) + lampCol * K.x * q.w * q.y * shadow1( H, N, M0, T0 ) );
      } else {
        let u = fract( atan2( d.z, d.x ) * 0.15915494 + 0.5 + yaw ); let w = 0.5 - asin( clamp( d.y, -1.0, 1.0 ) ) * 0.31830989;
        let e = u32( min( i32( u * ${ENV_W}.0 ), ${ENV_W-1} ) + ${ENV_W} * min( i32( w * ${ENV_H}.0 ), ${ENV_H-1} ) );
        L += T * (*env)[ e ].xyz * room;
      }
    }`;

/** 灯面那几个函数：太阳不当成有形状的灯，水面上的闪光由 sunGlint 单独加。瓣宽放到 1.7° 并按能量归一，一格像素里的碎波才不会时有时无 @param {number} k0 太阳全开时的光强 */
export const sunFace = k0 => /* wgsl */`fn zoneAt( x: f32 ) -> f32 { return gK.x * ${f(1/k0)}; }
fn lampPanel( ro: vec3f, rd: vec3f ) -> vec2f { return vec2f( 0.0 ); }
fn lampSeen( c: vec3f, H: vec3f, o: vec3f ) -> vec3f { return c; }
fn scaleLamp( H: vec3f, o: vec3f, rough: f32 ) -> vec3f { return vec3f( 0.0 ); }
fn sunGlint( r: vec3f ) -> vec3f { let a2 = 0.0009; return gLampE * ( gK.x * ${f(SUN.k)} * 0.31830989 / a2 ) * exp( -2.0 * ( 1.0 - dot( r, ${v3(SUN_AIR)} ) ) / a2 ); }`;
/** 没有玻璃立柱，也没有背膜 */
export const NO_EDGE = /* wgsl */`fn edgeSeen( H: vec3f, face: f32, sh: ptr<storage, array<vec4f>, read> ) -> vec4f { return vec4f( 0.0 ); }`;
export const NO_BACK = /* wgsl */`fn backSeen( x: f32, y: f32, sh: ptr<storage, array<vec4f>, read> ) -> vec3f { return vec3f( 0.0 ); }`;
/** 往外看：天空贴图；朝下的反射是岸 @param {number[]} shore 岸面平均反照率 */
export const skyRoom = shore => ['roomRad0','roomRad','roomOut'].map((name,i)=>/* wgsl */`fn ${name}( ro: vec3f, rd: vec3f, rough: f32, room: f32, yaw: f32, sh: ptr<storage, array<vec4f>, read>, T: texture_2d<f32>, S: sampler, F: texture_2d<f32> ) -> vec3f {
  ${i ? 'return roomRad0( ro, rd, rough, room, yaw, sh, T, S, F );' : `let sp = 0.02 + rough * rough * 0.9; let c = envSpec( rd, rough, yaw, T, S ) * room; let k = smoothstep( sp, -sp, rd.y ); if( k <= 0.0 ){ return c; }
  return mix( c, ${v3(shore)} * 0.3183 * ( giE( vec3f( ro.x, ${f(WY+0.6)}, ro.z ), vec3f( 0.0, 1.0, 0.0 ), sh ) + 0.4 * gLampE * gK.x * ${f(SUN.k)} ), k );`}
}`).join('\n');
