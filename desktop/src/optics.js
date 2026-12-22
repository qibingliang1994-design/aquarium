/* ================================================================
 * 平板界面折射（空气 → 水）：不用屏幕空间近似，而是把每个水下顶点搬到它的"视位置"。
 *   - 相机 C 隔着一块平面看水下点 P：解费马 / 斯涅尔方程得到入水点 E，视位置落在 C→E 的延长线上
 *   - 正面、左右侧面、俯视水面各是一张独立的像，逐张绘制，片元只保留"视线确实从这一面进水"的部分，
 *     所以斜看缸角能看到两张互相错开的像（真实鱼缸如此），没有屏幕空间折射的重影和黑边
 *   - 水面与侧玻璃内侧的全内反射 = 先对该平面镜像、再做同样的搬移
 * JS 版给相机裁剪与单测用，WGSL 版给顶点 / 光照用，两份公式一一对应
 * ================================================================ */
import { HW, HD, WY, HX, HZ, IOR, OPEN } from './dims.js';

/** 四个入射面：外法线轴、符号、平面位置 */
const FACES = { 1:[2,1,HD], 2:[0,1,HW], 3:[0,-1,HW], 4:[1,1,WY] };

/** @param {number[]} P @param {number[]} cam @param {number} pane @returns {number[]} 视位置 */
export function warpPoint(P, cam, pane){
  const f = FACES[pane]; if(!f) return [...P];
  const [ax, s, pl] = f, a = cam[ax]*s-pl;
  if(a<=1e-4) return [...P];
  const d = Math.max(pl-P[ax]*s, 0), L = P.map((v,i)=>i===ax ? 0 : v-cam[i]), r = Math.hypot(...L);
  const u = solveEntry(r, a, d), k = r>1e-6 ? (a*u+u*d/IOR)/r : 0;
  return P.map((_,i)=>i===ax ? s*(pl-d/IOR) : cam[i]+L[i]*k);
}
/**
 * 解入射角正切 u：a·u + d·tanθ2(u) = r，tanθ2 = (u/n)/√(1+(1-1/n²)u²)。
 * 左式单调上凸，从下界（傍轴解与饱和解取大）出发的牛顿迭代单调逼近，不需要区间保护；
 * WGSL 版用同一公式同样 5 轮，CPU 剔除与顶点投影才对得上
 */
export const SOLVE_ITER = 5;
export function solveEntry(r, a, d){
  const k = 1-1/(IOR*IOR), T = 1/Math.sqrt(IOR*IOR-1); let u = Math.max(r/(a+d/IOR), (r-T*d)/a);
  for(let i=0;i<SOLVE_ITER;i++){ const q = Math.sqrt(1+k*u*u); u -= (a*u+d*u/IOR/q-r)/(a+d/IOR/(q*q*q)); }
  return u;
}
/**
 * 看一个（已镜像的）世界盒子的视线，入水点会不会落在这一面玻璃上。片元按同一条件丢弃（gbuffer.js 的 keepN），所以不会漏画。
 * 入水点相对相机的侧向偏移 = 侧向距离 × g(r,d)，g 随 r 增、随水深 d 减，盒子四条边界的极值能直接写出来，不用估余量。
 * 斜看缸角时每一面只露出缸内的一部分，按屏幕外接矩形剔除时斜四边形外的那大半都白过顶点
 * @param {number[]} lo @param {number[]} hi @param {number[]} cam @param {number} pane @param {number} pad 摆动与误差的余量
 */
export function boxEnters(lo, hi, cam, pane, pad=0){
  const f = FACES[pane]; if(!f) return true;
  const [ax, s, pl] = f, a = cam[ax]*s-pl; if(a<=1e-3) return true;
  const d0 = Math.max(pl-Math.max(lo[ax]*s, hi[ax]*s)-pad, 0), d1 = Math.max(pl-Math.min(lo[ax]*s, hi[ax]*s)+pad, 0);
  const g = (x, y, d) => { const r = Math.hypot(x,y); return r>1e-6 ? a*solveEntry(r,a,d)/r : a/(a+d/IOR); };
  for(let i=0;i<3;i++) if(i!==ax){
    const j = 3-ax-i, x0 = lo[i]-pad-cam[i], x1 = hi[i]+pad-cam[i], y0 = lo[j]-pad-cam[j], y1 = hi[j]+pad-cam[j], far = Math.max(-y0, y1), near = Math.max(y0, -y1, 0);
    if(cam[i]+x1*(x1>0 ? g(x1,far,d0) : g(x1,near,d1))<(i===1 ? 0 : i===0 ? -HW : -HD)-0.01 || cam[i]+x0*(x0<0 ? g(x0,far,d0) : g(x0,near,d1))>(i===1 ? WY : i===0 ? HW : HD)+0.01) return false;
  }
  return true;
}
/** 视线从哪一面进水；相机在水里返回 INSIDE，没碰到水体返回 -1 */
export function entryPane(cam, dir){
  if(OPEN){                                                             // 自然水域只有水面这一面
    if(cam[1]<=WY) return 5; if(dir[1]>-1e-6) return -1;
    const t = (WY-cam[1])/dir[1]; return Math.abs(cam[0]+dir[0]*t)<=HW && Math.abs(cam[2]+dir[2]*t)<=HD ? 4 : -1;
  }
  const lo = [-HW,0,-HD], hi = [HW,WY,HD]; let tn = -Infinity, tf = Infinity, ax = 0;
  for(let i=0;i<3;i++){
    const d = Math.abs(dir[i])<1e-9 ? 1e-9 : dir[i], t1 = (lo[i]-cam[i])/d, t2 = (hi[i]-cam[i])/d;
    const a = Math.min(t1,t2), b = Math.max(t1,t2);
    if(a>tn){ tn = a; ax = i; } tf = Math.min(tf, b);
  }
  if(tn>tf || tf<0) return -1;
  if(tn<0) return 5;
  if(ax===2) return dir[2]<0 ? 1 : 6;
  if(ax===0) return dir[0]<0 ? 2 : 3;
  return dir[1]<0 ? 4 : 7;
}
/** 给定机位要画哪些像：[入射面, 镜像面]。相机不在某面外侧时那张像不存在。
 *  缸背贴膜靠墙，相机由 main.js 限制在墙前，从背后看不受支持；[0,0] 是水线以上、没有折射的那一段，见 images.js */
export function activeImages(cam){
  if(OPEN) return cam[1]>WY ? [[4,0],[0,0]] : [[5,0],[5,1]];
  const inside = Math.abs(cam[0])<=HW && Math.abs(cam[2])<=HD && cam[1]<=WY && cam[1]>0;        // 恰好在界面上按水里算，不能一张像都没有
  if(inside) return [[5,0],[5,1],[5,2],[5,3],[5,4],[5,5]];
  const out = [];
  if(cam[2]>HD) out.push([1,0],[1,1],[1,2],[1,3],[1,4],[1,5]);
  if(cam[0]>HW) out.push([2,0],[2,1],[2,3],[2,5]);
  if(cam[0]<-HW) out.push([3,0],[3,1],[3,2],[3,4]);
  if(cam[1]>WY) out.push([4,0],[4,2],[4,3]);
  if(out.length) out.push([0,0]);
  return out;
}

/** 水里一条射线先碰到缸的哪一面（与 WGSL exitOf 同义）：[距离, 1 水面 / 2 右 / 3 左 / 8 前后 / 9 底] */
function exitFace(E, d){
  const t = (e,v,lo,hi) => { const k = Math.abs(v)<1e-7 ? 1e-7 : v; return Math.max((lo-e)/k, (hi-e)/k); }, x = t(E[0],d[0],-HX,HX), y = t(E[1],d[1],0,WY), z = t(E[2],d[2],-HZ,HZ);
  return y<=x && y<=z ? [y, d[1]>0 ? 1 : 9] : x<=z ? [x, d[0]>0 ? 2 : 3] : [z, 8];
}
/** 从入射面上的 E 看进去，会看到哪几张镜像（0 总在，另加至多一张单次镜像与一张双重镜像） @returns {number[]} */
export function mirrorsAt(E, cam, pane){
  if(OPEN) return [0];
  const [ax, s] = FACES[pane], v = E.map((x,i)=>x-cam[i]), l = Math.hypot(...v), c = -v[ax]*s/l, e = 1/IOR, k = e*c-Math.sqrt(1-e*e*(1-c*c)), d = v.map((x,i)=>x/l*e+(i===ax ? s*k : 0));
  const [t, a] = exitFace(E, d); if(a>3) return [0];
  const r = d.map((x,i)=>i===(a===1 ? 1 : 0) ? -x : x), [, b] = exitFace(E.map((x,i)=>x+d[i]*t+r[i]*1e-4), r);
  return a===1 && (b===2 || b===3) ? [0,1,b+2] : a!==1 && b===1 ? [0,a,a+2] : [0,a];
}
/** 每张像在屏幕上占的矩形（NDC：[x0,y0,x1,y1]，外扩一格）。没有落点 = 空；null = 不裁（水里的相机、水线以上、入射面跨到相机背后）
 *  @param {[number,number][]} imgs @param {number[]} cam @param {ArrayLike<number>} vp 列主序 */
export function imageRects(imgs, cam, vp, pad=0.004){
  const U = 48, V = 20, box = new Map(), bad = new Set();
  for(const pane of new Set(imgs.map(i=>i[0]))){
    const f = FACES[pane]; if(!f) continue; const [ax, s, pl] = f, pts = [], hits = [];
    for(let j=0;j<=V;j++) for(let i=0;i<=U;i++){
      const a = i/U*2-1, b = j/V, E = ax===2 ? [a*HW, b*WY, s*pl] : ax===0 ? [s*pl, b*WY, a*HD] : [a*HW, pl, (b*2-1)*HD], w = vp[3]*E[0]+vp[7]*E[1]+vp[11]*E[2]+vp[15];
      pts.push(w>0.02 ? [(vp[0]*E[0]+vp[4]*E[1]+vp[8]*E[2]+vp[12])/w, (vp[1]*E[0]+vp[5]*E[1]+vp[9]*E[2]+vp[13])/w] : null); hits.push(mirrorsAt(E, cam, pane));
    }
    hits.forEach((ms,n)=>{ const i = n%(U+1), j = (n-i)/(U+1); for(const m of ms){
      const key = pane*8+m; let r = box.get(key); if(!r) box.set(key, r = [9,9,-9,-9]);
      for(let y=Math.max(0,j-1);y<=Math.min(V,j+1);y++) for(let x=Math.max(0,i-1);x<=Math.min(U,i+1);x++){ const q = pts[y*(U+1)+x]; if(!q){ bad.add(key); continue; } r[0] = Math.min(r[0],q[0]); r[1] = Math.min(r[1],q[1]); r[2] = Math.max(r[2],q[0]); r[3] = Math.max(r[3],q[1]); }
    } });
  }
  return imgs.map(([p,m])=>{
    if(!FACES[p] || bad.has(p*8+m)) return null; const r = box.get(p*8+m); if(!r) return [0,0,0,0];
    const q = [Math.max(-1,r[0]-pad), Math.max(-1,r[1]-pad), Math.min(1,r[2]+pad), Math.min(1,r[3]+pad)]; return q[2]>q[0] && q[3]>q[1] ? q : [0,0,0,0];
  });
}

const f = v => { const s = String(v); return /[.e]/.test(s) ? s : `${s}.0`; };
/** 所有 WGSL 函数共用的一段；wgslFn 的 includes 会去重 */
export const OPTICS_WGSL = /* wgsl */`
const BMIN = vec3f(${f(-HW)}, 0.0, ${f(-HD)});
const BMAX = vec3f(${f(HW)}, ${f(WY)}, ${f(HD)});
const IMIN = vec3f(${f(-HX)}, 0.0, ${f(-HZ)});
const IMAX = vec3f(${f(HX)}, ${f(WY)}, ${f(HZ)});
const NW = ${f(IOR)};
fn paneN( p: f32 ) -> vec3f {
  if( p < 1.5 ){ return vec3f(0.0,0.0,1.0); }
  if( p < 2.5 ){ return vec3f(1.0,0.0,0.0); }
  if( p < 3.5 ){ return vec3f(-1.0,0.0,0.0); }
  return vec3f(0.0,1.0,0.0);
}
fn paneO( p: f32 ) -> f32 {
  if( p < 1.5 ){ return ${f(HD)}; }
  if( p < 3.5 ){ return ${f(HW)}; }
  return ${f(WY)};
}
fn isPane( p: f32 ) -> bool { return p > 0.5 && p < 4.5; }
fn mirrorP( P: vec3f, m: f32 ) -> vec3f {
  if( m < 0.5 ){ return P; }
  if( m < 1.5 ){ return vec3f( P.x, ${f(2*WY)} - P.y, P.z ); }
  if( m < 2.5 ){ return vec3f( ${f(2*HX)} - P.x, P.y, P.z ); }
  if( m < 3.5 ){ return vec3f( ${f(-2*HX)} - P.x, P.y, P.z ); }
  return vec3f( select( ${f(-2*HX)}, ${f(2*HX)}, m < 4.5 ) - P.x, ${f(2*WY)} - P.y, P.z );       // 4 / 5：水面与右 / 左玻璃各反射一次（缸角上方那一块）
}
fn mirrorD( D: vec3f, m: f32 ) -> vec3f {
  if( m < 0.5 ){ return D; }
  if( m < 1.5 ){ return vec3f( D.x, -D.y, D.z ); }
  if( m < 3.5 ){ return vec3f( -D.x, D.y, D.z ); }
  return vec3f( -D.x, -D.y, D.z );
}
fn warpP( P: vec3f, cam: vec3f, p: f32 ) -> vec3f {
  if( ! isPane( p ) ){ return P; }
  let N = paneN( p ); let pl = paneO( p );
  let a = dot( cam, N ) - pl;
  if( a <= 1e-4 ){ return P; }
  let d = max( pl - dot( P, N ), 0.0 );
  let C = cam - N * dot( cam, N );
  let L = P - N * dot( P, N ) - C;
  let r = length( L );
  var u = max( r / ( a + d / NW ), ( r - d * ${f(1/Math.sqrt(IOR*IOR-1))} ) / a );
  for( var i = 0; i < ${SOLVE_ITER}; i++ ){ let q = sqrt( 1.0 + ${f(1-1/(IOR*IOR))} * u * u ); u -= ( a * u + d * u / NW / q - r ) / ( a + d / NW / ( q * q * q ) ); }
  let k = select( 0.0, ( a * u + u * d / NW ) / r, r > 1e-6 );
  return C + L * k + N * ( pl - d / NW );
}
fn entryOf( cam: vec3f, dir: vec3f ) -> vec4f {
  ${OPEN ? `if( cam.y <= ${f(WY)} ){ return vec4f( cam, 5.0 ); } if( dir.y > -1e-6 ){ return vec4f( cam, -1.0 ); }
  let W = cam + dir * ( ( ${f(WY)} - cam.y ) / dir.y ); return vec4f( W, select( -1.0, 4.0, abs( W.x ) <= ${f(HW)} && abs( W.z ) <= ${f(HD)} ) );
}
fn entryBox( cam: vec3f, dir: vec3f ) -> vec4f {
  ` : ''}let dd = select( dir, vec3f( 1e-7 ), abs( dir ) < vec3f( 1e-7 ) );
  let t1 = ( BMIN - cam ) / dd; let t2 = ( BMAX - cam ) / dd;
  let tn = min( t1, t2 ); let tf = max( t1, t2 );
  let a = max( tn.x, max( tn.y, tn.z ) ); let b = min( tf.x, min( tf.y, tf.z ) );
  if( a > b || b < 0.0 ){ return vec4f( cam, -1.0 ); }
  if( a < 0.0 ){ return vec4f( cam, 5.0 ); }
  let E = cam + dir * a;
  if( tn.z >= tn.x && tn.z >= tn.y ){ return vec4f( E, select( 6.0, 1.0, dir.z < 0.0 ) ); }
  if( tn.x >= tn.y ){ return vec4f( E, select( 3.0, 2.0, dir.x < 0.0 ) ); }
  return vec4f( E, select( 7.0, 4.0, dir.y < 0.0 ) );
}
fn refrIn( dir: vec3f, p: f32 ) -> vec3f {
  if( ! isPane( p ) ){ return dir; }
  return refract( dir, paneN( p ), 1.0 / NW );
}
fn exitOf( E: vec3f, d: vec3f ) -> vec2f {
  let dd = select( d, vec3f( 1e-7 ), abs( d ) < vec3f( 1e-7 ) );
  let t = max( ( IMIN - E ) / dd, ( IMAX - E ) / dd );
  if( t.y <= t.x && t.y <= t.z ){ return vec2f( t.y, select( 9.0, 1.0, d.y > 0.0 ) ); }
  if( t.x <= t.z ){ return vec2f( t.x, select( 3.0, 2.0, d.x > 0.0 ) ); }
  return vec2f( t.z, 8.0 );
}
/* 双重镜像：先后各碰一次水面与侧玻璃，次序不限。返回是否成立 */
fn exitTwice( E: vec3f, d: vec3f, m: f32 ) -> bool {
  let side = m - 2.0; let a = exitOf( E, d ); if( a.y != 1.0 && a.y != side ){ return false; }
  let H = E + d * a.x; let r = mirrorD( d, a.y ); let b = exitOf( H + r * 1e-4, r ); return b.y == select( 1.0, side, a.y == 1.0 );
}
fn fresnelD( ci: f32, eta: f32 ) -> f32 {
  let s2 = eta * eta * ( 1.0 - ci * ci );
  if( s2 >= 1.0 ){ return 1.0; }
  let ct = sqrt( 1.0 - s2 );
  let rs = ( eta * ci - ct ) / ( eta * ci + ct ); let rp = ( ci - eta * ct ) / ( ci + eta * ct );
  return 0.5 * ( rs * rs + rp * rp );
}
fn ign( p: vec2f, fr: f32 ) -> f32 {
  let q = p + 5.588238 * fr;
  return fract( 52.9829189 * fract( dot( q, vec2f( 0.06711056, 0.00583715 ) ) ) );
}
fn h13( p: vec3f ) -> f32 { var q = fract( p * 0.1031 ); q += dot( q, q.zyx + 31.32 ); return fract( ( q.x + q.y ) * q.z ); }
fn h22( p: vec2f ) -> vec2f { var q = fract( vec3f( p.xyx ) * vec3f( .1031, .1030, .0973 ) ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.xx + q.yz ) * q.zy ); }
`;
