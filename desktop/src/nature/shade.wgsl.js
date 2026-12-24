/* ================================================================
 * 自然水域替换掉的那几段着色：太阳代替灯带，天空和岸代替房间。同名函数、同样的参数，passes 与 gi 的其余部分不用改
 * ================================================================ */
import { HD, HW, WY } from '../dims.js';
import { SUN, SUN_AIR, SUN_WATER } from './sun.js';

const f = v => { const s = String(v); return /[.e]/.test(s) ? s : `${s}.0`; }, v3 = a => `vec3f( ${a.map(v=>f(+v.toFixed(5))).join(', ')} )`;
/** 岸面的平均高度 */
const GROUND = WY+0.22;
/** 平行光：不随远近衰减。岸边有树时，头顶的树冠把阳光筛成一块块软边的光斑：顺着光线走到树冠那么高，在那里查两层噪声，一层管哪里有树，一层管叶隙
 * @param {{ y:number, cover:number, dark:number, clear:number[] }} [c] y 树冠高度；cover 越大树荫越多；dark 荫里还剩几成阳光；clear = [x, z, 半宽, 半深] 池心上方敞开的一块 */
export const sunLamp = c => c ? /* wgsl */`fn leafHash( p: vec2f ) -> f32 { var q = fract( p.xyx * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
fn leafNoise( p: vec2f ) -> f32 { let i = floor( p ); let t = p - i; let u = t * t * ( 3.0 - 2.0 * t ); return mix( mix( leafHash( i ), leafHash( i + vec2f( 1.0, 0.0 ) ), u.x ), mix( leafHash( i + vec2f( 0.0, 1.0 ) ), leafHash( i + vec2f( 1.0, 1.0 ) ), u.x ), u.y ); }
fn leafShade( P: vec3f ) -> f32 {
  let q = P.xz + vec2f( ${f(+(SUN_WATER[0]/SUN_WATER[1]).toFixed(5))}, ${f(+(SUN_WATER[2]/SUN_WATER[1]).toFixed(5))} ) * ( ${f(c.y)} - P.y ) + 64.0; let o = ( P.xz - vec2f( ${f(c.clear[0])}, ${f(c.clear[1])} ) ) / vec2f( ${f(c.clear[2])}, ${f(c.clear[3])} );
  let r = mat2x2f( 0.8, 0.6, -0.6, 0.8 ) * q;                      // 隔层转个角度，光斑才不会顺着噪声的方格子排
  let tree = smoothstep( 0.0, 0.24, leafNoise( r * 0.17 ) * 0.68 + leafNoise( q * 0.43 + 9.0 ) * 0.32 + ${f(c.cover)} - 0.85 * exp( - dot( o, o ) ) );
  if( tree <= 0.0 ){ return 1.0; }
  return mix( 1.0, ${f(c.dark)} + ${f(1-c.dark)} * smoothstep( 0.42, 0.70, leafNoise( q * 0.85 + 3.0 ) * 0.5 + leafNoise( r * 2.1 + 17.0 ) * 0.5 ), tree );
}
fn lampGeom( P: vec3f, L: vec3f ) -> vec4f { return vec4f( normalize( L - P ), ${f(SUN.k)} * leafShade( P ) ); }` : /* wgsl */`fn lampGeom( P: vec3f, L: vec3f ) -> vec4f { return vec4f( normalize( L - P ), ${f(SUN.k)} ); }`;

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

/** 灯面那几个函数：太阳不当成有形状的灯，水面上的闪光由 sunGlint 单独加。瓣宽放到 2.3°，一格像素里的碎波才不会时有时无；能量只留四成，照实给的话平静水面上的倒影会整片剪成硬边白块 @param {number} k0 太阳全开时的光强 */
export const sunFace = k0 => /* wgsl */`fn zoneAt( x: f32 ) -> f32 { return gK.x * ${f(1/k0)}; }
fn lampPanel( ro: vec3f, rd: vec3f ) -> vec2f { return vec2f( 0.0 ); }
fn lampSeen( c: vec3f, H: vec3f, o: vec3f ) -> vec3f { return c; }
fn scaleLamp( H: vec3f, o: vec3f, rough: f32 ) -> vec3f { return vec3f( 0.0 ); }
fn sunGlint( r: vec3f, a2: f32 ) -> vec3f { let w = a2 * 1.8; return gLampE * ( gK.x * ${f(SUN.k)} * 0.31830989 * 0.40 / w ) * exp( -2.0 * ( 1.0 - dot( r, ${v3(SUN_AIR)} ) ) / w ); }`;
/** 白水盖在水面上的那一层：泡沫自己受光（太阳加天光），盖住多少写在水面贴图的第 4 个数里。E 水面上的点，n 波面法线 */
export const foamOver = /* wgsl */`{
      let fo = textureSampleLevel( tW, cS, h.E.xz / vec2f( ${f(HW*2)}, ${f(HD*2)} ) + 0.5, 0.0 ).w;
      if( fo > 0.004 ){
        let up = normalize( n * vec3f( 2.2, 1.0, 2.2 ) ); let E = h.E + vec3f( 0.0, 0.03, 0.0 ); let q = lampGeom( E, ${v3(SUN.pos)} );
        let irr = giE( E + vec3f( 0.0, 0.5, 0.0 ), vec3f( 0.0, 1.0, 0.0 ), sh ) + gLampE * ( gK.x * q.w * max( dot( up, ${v3(SUN_AIR)} ), 0.0 ) * shadow1( E, vec3f( 0.0, 1.0, 0.0 ), M0, T0 ) );
        col = mix( col, irr * ( 0.31830989 * 0.66 ), min( fo, 0.90 ) );
      }
    }`;
/** 没有玻璃立柱，也没有背膜 */
export const NO_EDGE = /* wgsl */`fn edgeSeen( H: vec3f, face: f32, sh: ptr<storage, array<vec4f>, read> ) -> vec4f { return vec4f( 0.0 ); }`;
export const NO_BACK = /* wgsl */`fn backSeen( x: f32, y: f32, sh: ptr<storage, array<vec4f>, read> ) -> vec3f { return vec3f( 0.0 ); }`;
/** 往外看：天空贴图；朝下的反射是岸 @param {number[]} shore 岸面平均反照率 */
export const skyRoom = shore => ['roomRad0','roomRad','roomOut'].map((name,i)=>/* wgsl */`fn ${name}( ro: vec3f, rd: vec3f, rough: f32, room: f32, yaw: f32, sh: ptr<storage, array<vec4f>, read>, T: texture_2d<f32>, S: sampler, F: texture_2d<f32> ) -> vec3f {
  ${i ? 'return roomRad0( ro, rd, rough, room, yaw, sh, T, S, F );' : `let sp = 0.02 + rough * rough * 0.9; let c = envSpec( rd, rough, yaw, T, S ) * room; let k = smoothstep( sp, -sp, rd.y ); if( k <= 0.0 ){ return c; }
  return mix( c, ${v3(shore)} * 0.3183 * ( giE( vec3f( ro.x, ${f(WY+0.6)}, ro.z ), vec3f( 0.0, 1.0, 0.0 ), sh ) + 0.4 * gLampE * gK.x * ${f(SUN.k)} ), k );`}
}`).join('\n');
