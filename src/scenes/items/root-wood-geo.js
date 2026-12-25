// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, rrange, clamp, sstep } from '../../utils.js';
import { woodTube, growLimb, forkOf, exitOf } from './wood-geo.js';
import { fuseLimbs } from './wood-fuse.js';

/* ================================================================
 * 老根沉木的几何（纯几何，Node 可测）：一整棵带板根的树桩——粗干斜起、分出几根大枝，根从干脚四散扎进砂里
 * 枝、根仍是 wood-geo 的管子（木纹 UV、合批都沿用），再用 fuseLimbs 把交汇处推成平滑的并集、颜色与树皮连过去。
 * 板根从干壁上贴着往下走、到脚边才拱出去：根的木纹与干的木纹平行汇合，两根之间自然留下竖沟（不是从轴心横插出来）
 * ================================================================ */

/** @typedef {import('./wood-geo.js').Limb} Limb */

/** 主干上高度最接近 y 的位置 @param {THREE.Curve<THREE.Vector3>} c @param {number} y */
function atHeight(c, y){
  let t=0, e=Infinity;
  for(let i=0;i<=36;i++){ const d=Math.abs(c.getPointAt(i/60).y-y); if(d<e){ e=d; t=i/60; } }
  return t;
}

/** 树桩骨架：粗干 + 大枝（growLimb 逐级分杈）+ 板根 @param {() => number} rng @param {number} seed @param {import('./wood-geo.js').WoodTint} tint
 * @param {boolean} [crown] 伸枝变体：干更直，大枝高高地往 +x 长长伸出去，避障球沿大枝放（鱼群绕开枝冠，轮廓露得出来） */
export function growStump(rng, seed, tint, crown=false){
  /** @type {THREE.BufferGeometry[]} */ const geos=[];
  /** @type {Limb[]} */ const trace=[];
  const V=(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z)=>new THREE.Vector3(x, y, z);
  const field=(seed%97)*1.37, r2=makeRng(seed*41+9);
  const r0=crown ? rrange(rng,0.08,0.094) : rrange(rng,0.088,0.102);
  /** @type {import('./wood-geo.js').TreeOpts} */
  const limb={ tint, trace, spread:[0.4,0.6], kids:crown ? [0,3,4] : [0,2,3], curl:crown ? 0.28 : 0.34, top:crown ? 0.8 : 0.76, tipK:0.12, brk:0.04, stub:[0.25,0.5],
    flow:crown ? [1,0.12,0] : [1,0.06,0], flowK:crown ? 0.08 : 0.11, arch:crown ? 0.05 : 0.08, fan:crown ? 0.22 : 0.24, up:crown ? 0.68 : 0.55, twigs:crown ? 0.72 : 0.65,
    zMax:0.3, density:2.6, oval:0.16, ridgeK:0.09, flute:0.45, knots:2, bark:0.1, kink:0.3, field, thick:crown ? 20 : 15 };
  // 伸枝款先回身再向右上挑，老根款压低肩部，腰部横过山谷后重新抬头。
  const lean=rrange(rng,0.50,0.64), len=rrange(rng,1.08,1.18), sway=rrange(rng,-0.09,0.09);
  const x=len*Math.cos(lean), y=len*Math.sin(lean);
  const trunk=new THREE.CatmullRomCurve3(crown ? [
    V(-0.06,-0.07,0), V(0,0.12,0.02), V(-0.035,0.28,sway), V(0.035,0.46,-0.025),
    V(0.22,0.6,-sway), V(0.31,0.72,-0.04), V(0.39,0.76,0),
  ] : [
    V(-0.06,-0.11,0), V(0.04,0.065,0.01), V(x*0.21,y*0.35,sway), V(x*0.47,y*0.43,0.02),
    V(x*0.64,y*0.59,-sway), V(x*0.8,y*0.88,-0.04), V(x,y,0),
  ], false, 'centripetal');
  const side=rng()<0.5 ? -1 : 1;
  /** 大枝：t 干上位置、yaw 绕竖轴偏角、elev 仰角、l 长、k 粗细比 @type {{ t:number, yaw:number, elev:number, l:number, k:number, depth:number }[]} */
  const heads=crown ? [
    { t:0.24, yaw:0.42, elev:0.09, l:rrange(rng,0.56,0.68), k:0.39, depth:1 },
    { t:0.32, yaw:Math.PI+0.26*side, elev:rrange(rng,0.86,1.02), l:rrange(rng,0.49,0.56), k:0.61, depth:2 },
    { t:0.40, yaw:0.42*side, l:rrange(rng,0.72,0.82), elev:rrange(rng,0.22,0.30), k:0.62, depth:2 },
    { t:0.52, yaw:-0.26*side, elev:rrange(rng,0.42,0.54), l:rrange(rng,0.96,1.08), k:0.74, depth:2 },
    { t:0.68, yaw:0.54*side, elev:0.16, l:rrange(rng,0.42,0.53), k:0.52, depth:1 },
  ] : [
    { t:0.2, yaw:-0.52, elev:rrange(rng,0.04,0.15), l:rrange(rng,0.77,0.88), k:0.49, depth:1 },
    { t:0.31, yaw:0.55*side, elev:rrange(rng,0.18,0.28), l:rrange(rng,0.98,1.08), k:0.74, depth:2 },
    { t:0.47, yaw:-0.48*side, elev:rrange(rng,0.31,0.42), l:rrange(rng,0.88,1), k:0.68, depth:1 },
    { t:0.56, yaw:0.32*side, elev:rrange(rng,0.48,0.56), l:rrange(rng,0.82,0.92), k:0.76, depth:2 },
    { t:0.71, yaw:-0.42*side, elev:rrange(rng,0.56,0.66), l:rrange(rng,0.72,0.8), k:0.61, depth:1 },
  ];
  // 分一次杈细一截；干脚再鼓一圈接板根
  const rad=(/** @type {number} */ t)=>{
    let k=r0*(1-0.5*Math.pow(t, 0.9))*(1-0.75*Math.max(0, (t-0.72)/0.28)**1.4)+0.034*Math.max(0, 1-t/0.17)**2;
    if(crown) k*=1-0.62*clamp((t-0.7)/0.2, 0, 1);                 // 末段抽细成一根直梢，不留粗钝的尖角
    for(const h of heads) k*=1-(1-Math.sqrt(1-0.5*h.k*h.k))*clamp((t-h.t)/0.08, 0, 1);
    return k;
  };
  const forks=heads.map(h=>forkOf(h.t, rad(h.t)*h.k, rad(h.t)));
  geos.push(woodTube(trunk, rad, { segs:crown ? 56 : 50, radial:crown ? 36 : 30, seed, tint, density:2.4, oval:0.22, ridges:7, ridgeK:0.12, flute:crown ? 0.6 : 0.65, cracks:3, knots:4, bark:0.1, end:'tip', start:'none', forks, furrows:4, field }));
  trace.push({ curve:trunk, rad });
  /** @type {THREE.Curve<THREE.Vector3>[]} */ const arms=[];
  const trunkLen=trunk.getLength();
  for(const h of heads){
    const rp=rad(h.t), dir=V(Math.cos(h.yaw)*Math.cos(h.elev), Math.sin(h.elev), Math.sin(h.yaw)*Math.cos(h.elev));
    const ang=trunk.getTangentAt(h.t).angleTo(dir);
    // 回抱枝随自身方向展开，避免被主流势拉成竖直的钩。
    const opts=dir.x<0 ? { ...limb, flowK:0, arch:0.04 } : limb;
    arms[arms.length]=growLimb(rng, seed, opts, geos, trunk.getPointAt(h.t), dir, h.l, rp*h.k, h.depth, false, exitOf(rp, Math.min(ang, Math.PI-ang)),
      trunk.getPointAt(Math.max(0.02, h.t-rp*rrange(r2,1,1.7)/trunkLen)));
  }
  // 板根贴着干壁下行，沿石肩折到石脚，再伸进砂里。
  const n=crown ? 4 : 7+Math.floor(rng()*2), a0=crown ? Math.PI : rng()*6.283;
  /** top：在干壁上起头的高度；from：须根改从母根上退回的一点起头
   * @param {THREE.Vector3} s @param {number} a @param {number} l @param {number} r @param {number} rise @param {number} top @param {THREE.Vector3} [from] */
  const root=(s, a, l, r, rise, top, from)=>{
    const c=Math.cos(a), z=Math.sin(a)*0.72, bend=rrange(rng,-0.16,0.16)*l/0.5;
    const at=(/** @type {number} */ k, /** @type {number} */ y)=>V(s.x+c*l*k-z*bend*Math.sin(k*3.6), y, s.z+z*l*k+c*bend*Math.sin(k*3.6));
    const wall=(/** @type {number} */ y, /** @type {number} */ k)=>{ const t=atHeight(trunk, y), R=rad(t)*k, p=trunk.getPointAt(t); return V(p.x+c*R, p.y, p.z+Math.sin(a)*R); };
    const head=from ? [from, at(0.24, rise)] : [wall(top, 0.12), wall(rise+(top-rise)*0.55, 0.58), at(0.25, rise*0.8)];
    const curve=new THREE.CatmullRomCurve3([...head, at(0.45, rise*0.68), at(0.56, rise*0.16), at(0.72, 0.002), at(1, -0.11)], false, 'centripetal');
    const t1=from ? 0.3 : 0.34;                                    // 起头埋在干里的一段细，出干壁处最粗
    const rr=(/** @type {number} */ t)=>r*(0.3+0.7*sstep(0, t1, t))*(1-0.74*Math.pow(Math.max(0, (t-t1*0.6)/(1-t1*0.6)), 0.85));
    geos.push(woodTube(curve, rr, { segs:clamp(Math.round(curve.getLength()*(crown ? 46 : 32)), 9, crown ? 34 : 24), radial:r>0.03 ? (crown ? 18 : 13) : (crown ? 10 : 7), seed:seed+geos.length*31, tint, density:2.6, oval:0.2, flute:0.5,
      ridges:r>0.03 ? 5 : 3, ridgeK:0.1, knots:r>0.03 ? 2 : 1, end:'tip', start:'none', furrows:r>0.03 ? 2 : 0, cracks:r>0.04 ? 1 : 0, bark:0.1, field,
      uv0:[Math.floor(r2()*16)/16, r2()*3] }));
    trace.push({ curve, rad:rr });
    return curve;
  };
  for(let i=0;i<n;i++){
    const a=a0+(i+rrange(rng,-0.28,0.28))*(crown ? Math.PI/(n-1) : 6.283/n), big=i%2===0;
    const l=big ? rrange(rng,0.39,0.51) : rrange(rng,0.24,0.34), r=big ? rrange(rng,0.046,0.062) : rrange(rng,0.019,0.029);
    const s=V(-0.02,0,0), rise=rrange(rng,0.065,0.11), c=root(s, a, l, r, rise, rise+(big ? rrange(r2,0.08,0.13) : rrange(r2,0.05,0.09)));
    if(big) root(c.getPointAt(0.58), a+rrange(rng,0.4,0.7)*(rng()<0.5?-1:1), l*0.5, r*0.42, 0.03, 0, c.getPointAt(0.46));
  }
  // 前侧三根压低贴住板岩，错开落点。
  if(crown) for(const [a, l, r, rise] of [[0.62,0.62,0.046,0.15],[1.45,0.5,0.052,0.1],[2.35,0.62,0.042,0.12]]){
    const c=root(V(0.01,0,0.03), a+rrange(rng,-0.1,0.1), l, r, rise, rise+rrange(r2,0.08,0.13));
    root(c.getPointAt(0.6), a+rrange(rng,0.35,0.6)*(a<1.5 ? -1 : 1), l*0.45, r*0.42, rise*0.42, 0, c.getPointAt(0.46));
  }
  const { girth, crease }=fuseLimbs(geos, trace);
  const geometry=mergeGeometries(geos, false);
  if(!geometry) throw new Error('growStump: merge failed');
  geometry.userData.tube=geos[0].userData.tube;                    // 最前面一段是主干侧面（接缝回归按它取样）
  for(const g of geos) g.dispose();
  const obstacles=[{ c:V(0,0.08,0), r:0.16 }, { c:trunk.getPointAt(0.32), r:0.13 }, { c:trunk.getPointAt(0.62), r:0.1 }];
  if(crown) for(const a of arms) for(const t of [0.3,0.55,0.8]) obstacles.push({ c:a.getPointAt(t), r:0.11 });
  return { geometry, girth, crease, obstacles };
}

/**
 * 倒木骨架：根盘朝 -x 抓着岸土，主干沿 +x 伸出去，越往前分杈越密，枝梢探到水底。
 * 局部 y=0 是两个落点 (∓1,0) 的连线；运行时按两端地面高差整体倾斜（scene-runtime 的 place），所以枝条都在这条线以上
 * @param {() => number} rng @param {number} seed @param {import('./wood-geo.js').WoodTint} tint
 */
export function growFallen(rng, seed, tint){
  /** @type {THREE.BufferGeometry[]} */ const geos=[];
  /** @type {Limb[]} */ const trace=[];
  const V=(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z)=>new THREE.Vector3(x, y, z);
  const field=(seed%97)*1.37, r2=makeRng(seed*41+9);
  const r0=rrange(rng, 0.092, 0.102), sway=rrange(rng, -0.1, 0.1);
  const trunk=new THREE.CatmullRomCurve3([V(-1.2,0.065,-0.02), V(-1,0.11,0.015), V(-0.68,0.18,0.055+sway*0.2), V(-0.32,0.2,0.08), V(0.08,0.18,-sway), V(0.46,0.12,-0.08), V(0.74,0.1,0.03), V(1,0,0)], false, 'centripetal');
  /** @type {import('./wood-geo.js').TreeOpts} */
  const limb={ tint, trace, spread:[0.4,0.61], kids:[0,3,4], curl:0.27, top:0.49, tipK:0.12, brk:0.16, stub:[0.3,0.55], twigs:0.65, up:0.26,
    flow:[0.92,-0.05,0], flowK:0.11, fan:0.26, flute:0.45, zMax:0.67, density:2.6, oval:0.18, ridgeK:0.1, knots:1, bark:0.3, kink:0.3, field, sink:false, thick:16 };
  const side=rng()<0.5 ? -1 : 1;
  // 水线处只留主干，过了岸坡再向两侧分杈。
  /** @type {{ t:number, yaw:number, elev:number, l:number, k:number, depth:number, brk?:number }[]} */
  const heads=[
    { t:0.34, yaw:rrange(rng,1.1,1.32)*-side, elev:-0.12, l:rrange(rng,0.68,0.8), k:0.62, depth:1, brk:0 },
    { t:0.43, yaw:rrange(rng,0.85,1.15)*side, elev:0.08, l:rrange(rng,0.92,1.06), k:0.73, depth:2, brk:0 },
    { t:0.57, yaw:rrange(rng,0.62,0.86)*-side, elev:-0.06, l:rrange(rng,0.76,0.88), k:0.69, depth:2, brk:0 },
    { t:0.68, yaw:1.06*side, elev:0.21, l:rrange(rng,0.43,0.54), k:0.52, depth:1 },
    { t:0.80, yaw:-0.68*side, elev:0.04, l:rrange(rng,0.38,0.5), k:0.61, depth:1, brk:0 },
  ];
  const rad=(/** @type {number} */ t)=>{
    let k=r0*(1-0.5*Math.pow(t, 0.95))*(1-0.7*Math.max(0, (t-0.8)/0.2)**1.4)+0.036*Math.max(0, 1-t/0.32)**2;
    for(const h of heads) k*=1-(1-Math.sqrt(1-0.5*h.k*h.k))*clamp((t-h.t)/0.08, 0, 1);
    return k;
  };
  geos.push(woodTube(trunk, rad, { segs:60, radial:32, seed, tint, density:2.4, oval:0.21, ridges:7, ridgeK:0.12, flute:0.6, cracks:3, knots:4, bark:0.55, end:'tip', start:'break', tear:0.8,
    furrows:4, field, sink:false,
    forks:heads.map(h=>forkOf(h.t, rad(h.t)*h.k, rad(h.t))) }));
  trace.push({ curve:trunk, rad });
  const trunkLen=trunk.getLength();
  for(const h of heads){
    const rp=rad(h.t), dir=V(Math.cos(h.yaw)*Math.cos(h.elev), Math.sin(h.elev), Math.sin(h.yaw)*Math.cos(h.elev));
    growLimb(rng, seed, { ...limb, brk:h.brk ?? limb.brk }, geos, trunk.getPointAt(h.t), dir, h.l, rp*h.k, h.depth, false, exitOf(rp, trunk.getTangentAt(h.t).angleTo(dir)),
      trunk.getPointAt(Math.max(0.02, h.t-rp*rrange(r2,1,1.7)/trunkLen)));
  }
  // 根盘和须根都向岸后或两侧贴坡入泥，避开水线。
  /** @param {THREE.Vector3[]} points @param {number} r */
  const root=(points, r)=>{
    const curve=new THREE.CatmullRomCurve3(points, false, 'centripetal');
    const rr=(/** @type {number} */ t)=>r*(0.35+0.65*sstep(0, 0.3, t))*(1-0.78*Math.max(0, (t-0.25)/0.75));
    geos.push(woodTube(curve, rr, { segs:r>0.04 ? 24 : 12, radial:r>0.04 ? 15 : 9, seed:seed+geos.length*31, tint, density:2.6, oval:0.22, ridges:4, ridgeK:0.11, flute:0.5, knots:1, end:'tip', start:'none',
      furrows:1, bark:0.35, field, sink:false, uv0:[Math.floor(r2()*16)/16, r2()*3] }));
    trace.push({ curve, rad:rr });
    return curve;
  };
  for(const [t, x, z, r] of [[0.09,-1.21,-0.42,0.062],[0.07,-1.42,-0.34,0.054],[0.04,-1.44,-0.18,0.043]]){
    const p=trunk.getPointAt(t), dx=x-p.x, elbow=rrange(rng,-0.025,0.025);
    const c=root([p, V(p.x+dx*0.22,0.055,z*0.25), V(p.x+dx*0.5+elbow,0.005,z*0.62),
      V(p.x+dx*0.82,-0.078,z*0.86), V(x,-0.18,z)], r);
    const q=c.getPointAt(0.48);
    root([c.getPointAt(0.36), q, V(q.x-0.08,-0.075,q.z+z*0.12), V(q.x-0.18,-0.18,q.z+z*0.24)], r*0.39);
  }
  const { girth, crease }=fuseLimbs(geos, trace), geometry=mergeGeometries(geos, false);
  if(!geometry) throw new Error('growFallen: merge failed');
  geometry.userData.tube=geos[0].userData.tube;
  for(const g of geos) g.dispose();
  const obstacles=[0.25,0.42,0.58,0.74].map(t=>({ c:trunk.getPointAt(t), r:rad(t)+0.07 }));
  return { geometry, girth, crease, obstacles };
}
