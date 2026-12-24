/* 外置过滤桶的进出水管，几种缸壳共用：桶在柜里，只露出翻过缸沿的弯管、软管和水里那一截。
 * 水上在 build 里画（outer），浸水的在 inside 里随水体折射（wet），两截在 WY 处断开。只做摆设，水流仍由各场景自己定 */
import { CatmullRomCurve3, CylinderGeometry, LatheGeometry, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { float, positionWorld, vec3 } from 'three/tsl';
import { HD, HW, HX, HZ, TH, WY } from '../dims.js';
import { gMaterial } from '../gbuffer.js';
import { noise3 } from '../build/kit.js';

/**
 * 三种管：steel 拉丝不锈钢；black 注塑的墨绿灰管；smoke 烟灰亚克力，衬浅色背景不抢眼。
 * side 走侧壁（进水左、出水右，出水是朝前的弯嘴）；不给就走后壁，出水是一根横的雨淋管，bar = [左端 x, 右端 x]；intake 进水管的 x；sponge 滤头外套海绵，养大鱼的缸用
 * @typedef {{ kind:'steel'|'black'|'smoke', side?:number, bar?:[number,number], intake?:number, sponge?:boolean, clear?:number }} Filter
 */
const mat = (/** @type {Filter['kind']} */ kind, interior) => {
  const age = noise3(positionWorld.mul(vec3(14,9,14))).mul(0.5).add(noise3(positionWorld.mul(46)).mul(0.5));      // 用过一阵的管子：深浅和反光都不匀
  if(kind==='steel') return gMaterial({ interior, albedo:vec3(0.50,0.50,0.49).mul(age.mul(0.25).add(0.85)), rough:age.mul(0.16).add(0.20), metal:float(0.85) });
  if(kind==='black') return gMaterial({ interior, albedo:vec3(0.020,0.027,0.024).mul(age.mul(0.7).add(0.65)), rough:age.mul(0.22).add(0.26) });
  return gMaterial({ interior, albedo:vec3(0.155,0.150,0.135).mul(age.mul(0.35).add(0.80)), rough:age.mul(0.12).add(0.12), trans:float(0.45) });
};
const foam = () => { const n = noise3(positionWorld.mul(120)).mul(0.6).add(noise3(positionWorld.mul(260)).mul(0.4)); return gMaterial({ albedo:vec3(0.030,0.031,0.030).mul(n.mul(1.5).add(0.25)), rough:float(0.95) }); };
const R = 0.026, V = (/** @type {number[][]} */ P) => P.map(p=>new Vector3(...p));
const tube = (/** @type {number[][]} */ P, r=R, n=40) => new TubeGeometry(new CatmullRomCurve3(V(P), false, 'centripetal'), n, r, 18);
const merge = (/** @type {any[]} */ L) => mergeGeometries(L.map(g=>g.index ? g.toNonIndexed() : g));
const collar = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z, k=0.007) => new CylinderGeometry(R+k,R+k,0.030,20).translate(x,y,z);

/** 一根管的落脚点：贴壁的 x、z，和朝外翻的方向 @param {Filter} f @param {boolean} out */
function seat(f, out){
  if(f.side!=null){ const s = out ? 1 : -1; return { x:s*(HX-0.045), z:f.side, dx:s, dz:0 }; }
  return { x:out ? /** @type {number[]} */ (f.bar)[1]+0.02 : f.intake ?? -2.12, z:-HZ+0.050, dx:0, dz:-1 };
}

/** 水上与缸外 @param {any} k @param {Filter} f */
export function outer(k, f){
  const pipe = mat(f.kind, false), hose = k.plain([0.030,0.036,0.034], 0.42), span = (f.side!=null ? HW-HX : HD-HZ)+0.045+0.050, top = TH+(f.clear ?? 0.050), r = span/2;
  for(const out of [false,true]){
    const { x, z, dx, dz } = seat(f, out), at = (/** @type {number} */ d, /** @type {number} */ y) => [x+dx*d, y, z+dz*d];
    const arc = Array.from({ length:9 }, (_,i)=>{ const t = i/8*Math.PI; return at(r-Math.cos(t)*r, top+Math.sin(t)*r*0.8); });
    k.add(merge([tube([at(0,WY+0.0002), at(0,WY+0.05), ...arc, at(span,TH-0.10), at(span,TH-0.34)], R, 72), collar(...at(0,TH-0.055)), collar(...at(span,TH-0.12))]), pipe);
    k.add(tube([at(span,TH-0.28), at(span+0.006,1.1), at(span+0.020,0.30), at(span+0.016,-0.30), at(span-0.04,-0.58), at(span-0.16,-0.66)], R+0.007, 64), hose);
  }
}

/** 浸在水里的一截 @param {{ def:import('../scenes/schema.js').SceneDef, add:(geo:any, mat:any, solid?:boolean)=>any }} c @param {Filter} f */
export function wet({ def, add }, f){
  const pipe = mat(f.kind, true), y1 = WY-0.0002, L = [];
  { // 进水：直管到离底一拃，滤头一圈竖缝；套海绵的只露上下两圈
    const { x, z } = seat(f, false), bed = def.bed.height(x, z, 0), y0 = Math.max(bed+0.16, 0.56), h = 0.22, w = R+0.006;
    L.push(tube([[x,y1,z],[x,(y1+y0+h)/2,z],[x,y0+h,z]], R, 10), collar(x,y0+h+0.010,z), new CylinderGeometry(R*0.80,R*0.80,h,18).translate(x,y0+h/2,z), new SphereGeometry(w,18,10).scale(1,0.55,1).translate(x,y0,z));
    if(f.sponge) add(new LatheGeometry([[0.030,0.004],[0.058,0.006],[0.064,0.016],[0.064,h-0.022],[0.058,h-0.010],[0.030,h-0.008]].map(p=>new Vector2(...p)), 32).translate(x,y0,z+0.018), foam(), false);
    else { for(let i=0;i<16;i++){ const a = i/16*Math.PI*2; L.push(new CylinderGeometry(0.0034,0.0034,h,6).translate(x+Math.cos(a)*w, y0+h/2, z+Math.sin(a)*w)); } for(const t of [0.33,0.66]) L.push(new TorusGeometry(w,0.0034,8,24).rotateX(Math.PI/2).translate(x,y0+h*t,z)); }
  }
  { const { x, z } = seat(f, true);
    if(f.side!=null){ // 侧壁出水：弯到朝前，口沿略外翻
      const c = WY-0.17; L.push(tube([[x,y1,z],[x,c+0.07,z],[x,c+0.026,z+0.010],[x,c+0.004,z+0.036],[x,c,z+0.080]], R, 36), new LatheGeometry([[R,0],[R+0.003,0.022],[R+0.010,0.050],[R+0.009,0.052],[R-0.003,0.020]].map(p=>new Vector2(...p)), 28).rotateX(Math.PI/2).translate(x,c,z+0.078));
    } else { // 后壁雨淋管：水面下 2 cm 一根横管，朝前一排出水孔，两只吸盘托着
      const [a,b] = /** @type {number[]} */ (f.bar), y = WY-0.085, q = R*0.86;
      L.push(tube([[x,y1,z],[x,y+0.050,z],[x-0.008,y+0.014,z],[x-0.036,y,z],[x-0.070,y,z]], R, 28), new CylinderGeometry(q,q,b-a-0.02,18).rotateZ(Math.PI/2).translate((a+b)/2-0.03,y,z), new SphereGeometry(q,16,10).translate(a-0.02,y,z), collar(0,0,0).rotateZ(Math.PI/2).translate(x-0.075,y,z));
      const n = Math.round((b-a-0.16)/0.060); for(let i=0;i<=n;i++) L.push(new CylinderGeometry(0.0062,0.0074,0.010,10).rotateX(Math.PI/2).translate(a+0.04+(b-a-0.18)*i/n, y+0.004, z+q));
      for(const t of [0.16,0.74]) L.push(new CylinderGeometry(0.030,0.034,0.014,20).rotateX(Math.PI/2).translate(a+(b-a)*t,y,-HZ+0.010), new TorusGeometry(q+0.003,0.004,8,20).rotateY(Math.PI/2).translate(a+(b-a)*t,y,z));
    }
  }
  add(merge(L), pipe, false);
}
