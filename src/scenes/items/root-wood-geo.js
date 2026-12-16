// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rrange, clamp } from '../../utils.js';
import { woodTube, branchCurve, growLimb, forkOf, exitOf } from './wood-geo.js';

/* ================================================================
 * 老根沉木的几何（纯几何，Node 可测）：一整棵带板根的树桩——粗干斜起、分出几根大枝，根从干脚四散扎进砂里
 * 枝、根仍是 wood-geo 的管子（木纹 UV、合批都沿用），再用 fuseLimbs 把交汇处推成平滑的并集：
 * 看上去是从一块木头里长出来的，没有管子互相穿插的硬折线
 * ================================================================ */

/** @typedef {import('./wood-geo.js').Limb} Limb */

const _a=new THREE.Vector3(), _q=new THREE.Vector3(), _d=new THREE.Vector3(), _n=new THREE.Vector3();

/**
 * 融合一组枝条：每个顶点看自己到其他枝条表面的距离，两面越接近就越往外推（多项式平滑并集的填角），
 * 法线按同样的权重混到对方去——两根枝在交线上法线一致，光照连续
 * @param {THREE.BufferGeometry[]} geos @param {Limb[]} limbs 与 geos 一一对应 @param {number} soft 填角宽度 / 较细一方的半径
 * @returns {number[]} 每个顶点所在处的枝条半径（按 geos 顺序接起来，合并后的几何可直接按下标取）
 */
export function fuseLimbs(geos, limbs, soft=1.1){
  const chains=limbs.map(({ curve, rad })=>{
    const n=clamp(Math.round(curve.getLength()/0.035), 4, 26), box=new THREE.Box3();
    const pts=Array.from({ length:n+1 }, (_, i)=>curve.getPointAt(i/n)), rs=pts.map((_, i)=>rad(i/n));
    pts.forEach(p=>box.expandByPoint(p));
    return { pts, rs, box:box.expandByScalar(Math.max(...rs)*(1+soft)) };
  });
  /** 点到一根枝表面的有符号距离；最近的轴上点写进 _q，半径作返回值第二项 @param {THREE.Vector3} p @param {typeof chains[0]} c */
  const near=(p, c)=>{
    let d=Infinity, r=0;
    for(let i=0;i<c.pts.length-1;i++){
      const A=c.pts[i], B=c.pts[i+1];
      _d.subVectors(B, A);
      const t=clamp(_a.subVectors(p, A).dot(_d)/_d.lengthSq(), 0, 1), R=c.rs[i]+(c.rs[i+1]-c.rs[i])*t;
      const e=_a.copy(A).addScaledVector(_d, t).distanceTo(p)-R;
      if(e<d){ d=e; r=R; _q.copy(_a); }
    }
    return { d, r };
  };
  /** @type {number[]} */ const girth=[];
  const p=new THREE.Vector3(), best=new THREE.Vector3();
  geos.forEach((g, gi)=>{
    const pos=g.attributes.position, nrm=g.attributes.normal;
    const w=new Float32Array(pos.count), to=new Float32Array(pos.count*3);
    for(let i=0;i<pos.count;i++){
      p.fromBufferAttribute(pos, i); _n.fromBufferAttribute(nrm, i);
      const own=near(p, chains[gi]).r;
      let push=0;
      girth.push(own);
      for(let k=0;k<chains.length;k++){
        if(k===gi || !chains[k].box.containsPoint(p)) continue;
        const { d, r }=near(p, chains[k]);
        const width=soft*Math.min(own, r)+0.004, h=Math.max(0, 1-Math.abs(d)/width);
        if(h*h*width*0.25<=push) continue;
        push=h*h*width*0.25; w[i]=h;
        best.subVectors(p, _q).normalize().toArray(to, i*3);
      }
      if(push>0) pos.setXYZ(i, p.x+_n.x*push, p.y+_n.y*push, p.z+_n.z*push);
    }
    g.computeVertexNormals();
    for(let i=0;i<pos.count;i++) if(w[i]>0){
      _n.fromBufferAttribute(nrm, i).lerp(_q.fromArray(to, i*3), w[i]*0.5).normalize();
      nrm.setXYZ(i, _n.x, _n.y, _n.z);
    }
  });
  return girth;
}

/** 树桩骨架：粗干 + 大枝（growLimb 逐级分杈）+ 板根 @param {() => number} rng @param {number} seed @param {import('./wood-geo.js').WoodTint} tint
 * @param {boolean} [crown] 伸枝变体：干更直，大枝高高地往 +x 长长伸出去，避障球沿大枝放（鱼群绕开枝冠，轮廓露得出来） */
export function growStump(rng, seed, tint, crown=false){
  /** @type {THREE.BufferGeometry[]} */ const geos=[];
  /** @type {Limb[]} */ const trace=[];
  const V=(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z)=>new THREE.Vector3(x, y, z);
  const r0=rrange(rng, 0.08, 0.094), lean=rrange(rng, 0.72, 1.02), len=rrange(rng, 1.02, 1.18);
  /** @type {import('./wood-geo.js').TreeOpts} */
  const limb={ tint, trace, spread:[0.5,0.72], kids:[0,3,4], curl:0.3, top:0.74, tipK:0.12, brk:0.1, stub:[0.25,0.5], twigs:0.5, up:0.75,
    zMax:0.3, density:2.6, oval:0.16, ridgeK:0.09, knots:2, bark:0.1 };
  if(crown) Object.assign(limb, { spread:[0.4,0.6], kids:[0,2,4], curl:0.26, top:0.82, brk:0.04, twigs:0.6, up:0.95, zMax:0.27 });
  // 粗干从砂里斜起，越往上越平，一路渐细成领头枝
  const trunk=branchCurve(rng, V(-0.06,-0.07,0), V(Math.cos(crown ? 1.2 : lean),Math.sin(crown ? 1.2 : lean),rrange(rng,-0.1,0.1)), crown ? 0.86 : len, { curl:0.15, top:crown ? 0.78 : 0.7, ground:true, zMax:0.26 });
  const side=rng()<0.5 ? -1 : 1;
  /** 大枝：t 干上位置、yaw 绕竖轴偏角、elev 仰角、l 长、k 粗细比 @type {{ t:number, yaw:number, elev:number, l:number, k:number, depth:number }[]} */
  const heads=crown ? [
    { t:0.3, yaw:Math.PI+rrange(rng,-0.25,0.25), elev:rrange(rng,0.85,1), l:rrange(rng,0.5,0.58), k:0.56, depth:2 },
    { t:0.4, yaw:rrange(rng,0.05,0.22)*side, elev:rrange(rng,0.3,0.42), l:rrange(rng,0.95,1.08), k:0.68, depth:2 },
    { t:0.54, yaw:rrange(rng,0.12,0.3)*-side, elev:rrange(rng,0.5,0.62), l:rrange(rng,0.9,1), k:0.76, depth:2 },
    { t:0.7, yaw:Math.PI+rrange(rng,0.3,0.7)*side, elev:rrange(rng,0.6,0.9), l:rrange(rng,0.34,0.42), k:0.66, depth:1 },
  ] : [
    { t:rrange(rng,0.2,0.25), yaw:rrange(rng,-0.45,0.45), elev:rrange(rng,0.08,0.25), l:rrange(rng,0.6,0.75), k:0.5, depth:1 },
    { t:rrange(rng,0.27,0.32), yaw:Math.PI+rrange(rng,-0.35,0.35), elev:rrange(rng,0.7,0.95), l:rrange(rng,0.5,0.62), k:0.64, depth:2 },
    { t:rrange(rng,0.36,0.41), yaw:rrange(rng,0.2,0.6)*side, elev:rrange(rng,0.95,1.15), l:rrange(rng,0.5,0.6), k:0.62, depth:2 },
    { t:rrange(rng,0.47,0.52), yaw:rrange(rng,0.3,0.65)*-side, elev:rrange(rng,0.3,0.55), l:rrange(rng,0.56,0.68), k:0.68, depth:2 },
    { t:rrange(rng,0.62,0.68), yaw:rrange(rng,0.2,0.5)*side, elev:rrange(rng,0.7,1), l:rrange(rng,0.36,0.46), k:0.7, depth:2 },
    { t:rrange(rng,0.78,0.86), yaw:rrange(rng,0.2,0.6)*-side, elev:rrange(rng,0.1,0.5), l:rrange(rng,0.26,0.36), k:0.7, depth:1 },
  ];
  // 分一次杈细一截；干脚再鼓一圈接板根
  const rad=(/** @type {number} */ t)=>{
    let k=r0*(1-0.5*Math.pow(t, 0.9))*(1-0.75*Math.max(0, (t-0.72)/0.28)**1.4)+0.034*Math.max(0, 1-t/0.17)**2;
    if(crown) k*=1-0.62*clamp((t-0.7)/0.2, 0, 1);                 // 末段抽细成一根直梢，不留粗钝的尖角
    for(const h of heads) k*=1-(1-Math.sqrt(1-0.5*h.k*h.k))*clamp((t-h.t)/0.08, 0, 1);
    return k;
  };
  const forks=heads.map(h=>forkOf(h.t, rad(h.t)*h.k, rad(h.t)));
  geos.push(woodTube(trunk, rad, { segs:46, radial:20, seed, tint, density:2.4, oval:0.14, ridges:7, ridgeK:0.09, cracks:2, knots:4, bark:0.1, end:'tip', start:'none', forks }));
  trace.push({ curve:trunk, rad });
  /** @type {THREE.Curve<THREE.Vector3>[]} */ const arms=[];
  for(const h of heads){
    const rp=rad(h.t), dir=V(Math.cos(h.yaw)*Math.cos(h.elev), Math.sin(h.elev), Math.sin(h.yaw)*Math.cos(h.elev));
    const ang=trunk.getTangentAt(h.t).angleTo(dir);
    arms[arms.length]=growLimb(rng, seed, limb, geos, trunk.getPointAt(h.t), dir, h.l, rp*h.k, h.depth, false, exitOf(rp, Math.min(ang, Math.PI-ang)));
  }
  // 板根：贴着砂面拱出去再扎下去，粗细不一，长的再分一根须根
  const n=6+Math.floor(rng()*2), a0=rng()*6.283;
  const root=(/** @type {THREE.Vector3} */ s, /** @type {number} */ a, /** @type {number} */ l, /** @type {number} */ r, /** @type {number} */ rise)=>{
    const c=Math.cos(a), z=Math.sin(a)*0.72, bend=rrange(rng,-0.16,0.16)*l/0.5;
    const at=(/** @type {number} */ k, /** @type {number} */ y)=>V(s.x+c*l*k-z*bend*Math.sin(k*3.6), y, s.z+z*l*k+c*bend*Math.sin(k*3.6));
    const curve=new THREE.CatmullRomCurve3([s, at(0.22, rise), at(0.48, rise*0.62), at(0.76, 0.004), at(1, -0.1)], false, 'centripetal');
    const rr=(/** @type {number} */ t)=>r*(1-0.74*Math.pow(t, 0.8));
    geos.push(woodTube(curve, rr, { segs:clamp(Math.round(l*38), 8, 24), radial:r>0.03 ? 12 : 8, seed:seed+geos.length*31, tint, density:2.6, oval:0.2,
      ridges:4, ridgeK:0.08, knots:r>0.03 ? 1 : 0, end:'tip', start:'none' }));
    trace.push({ curve, rad:rr });
    return curve;
  };
  for(let i=0;i<n;i++){
    const a=a0+(i+rrange(rng,-0.28,0.28))*6.283/n, big=i%2===0;
    const l=big ? rrange(rng,0.4,0.54) : rrange(rng,0.24,0.36), r=big ? rrange(rng,0.042,0.052) : rrange(rng,0.026,0.034);
    const c=root(V(-0.02,rrange(rng,0.05,0.1),0), a, l, r, rrange(rng,0.055,0.095));
    if(big) root(c.getPointAt(0.45), a+rrange(rng,0.4,0.7)*(rng()<0.5?-1:1), l*0.5, r*0.5, 0.03);
  }
  // 伸枝款朝前多三条高拱的长根：跨上脚边的石板再扎下去，根压着石头
  if(crown) for(const [a, l, r, rise] of [[0.62,0.62,0.046,0.2],[1.45,0.5,0.052,0.21],[2.35,0.55,0.042,0.19]]){
    const c=root(V(0.01,0.15,0.03), a+rrange(rng,-0.1,0.1), l, r, rise);
    root(c.getPointAt(0.5), a+rrange(rng,0.35,0.6)*(a<1.5 ? -1 : 1), l*0.45, r*0.5, rise*0.62);
  }
  const girth=fuseLimbs(geos, trace);
  const geometry=mergeGeometries(geos, false);
  if(!geometry) throw new Error('growStump: merge failed');
  for(const g of geos) g.dispose();
  const obstacles=[{ c:V(0,0.08,0), r:0.16 }, { c:trunk.getPointAt(0.32), r:0.13 }, { c:trunk.getPointAt(0.62), r:0.1 }];
  if(crown) for(const a of arms) for(const t of [0.3,0.55,0.8]) obstacles.push({ c:a.getPointAt(t), r:0.11 });
  return { geometry, girth, obstacles };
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
  const r0=rrange(rng, 0.092, 0.102), sway=rrange(rng, -0.1, 0.1);
  const trunk=new THREE.CatmullRomCurve3([V(-1.3,0.1,0), V(-0.95,0.13,0.01), V(-0.45,0.2,sway), V(0.05,0.2,sway*0.4), V(0.5,0.13,-sway*0.6), V(1,0.03,-sway)], false, 'centripetal');
  /** @type {import('./wood-geo.js').TreeOpts} */
  const limb={ tint, trace, spread:[0.45,0.68], kids:[0,3,4], curl:0.34, top:0.95, tipK:0.12, brk:0.1, stub:[0.3,0.55], twigs:0.5, up:0.45,
    zMax:0.95, density:2.6, oval:0.16, ridgeK:0.09, knots:1, bark:0.3 };
  const side=rng()<0.5 ? -1 : 1;
  /** @type {{ t:number, yaw:number, elev:number, l:number, k:number, depth:number }[]} */
  const heads=[
    { t:0.3, yaw:rrange(rng,0.8,1.05)*side,  elev:rrange(rng,0.2,0.4),  l:rrange(rng,0.7,0.85), k:0.5, depth:2 },
    { t:0.42, yaw:rrange(rng,0.6,0.85)*-side, elev:rrange(rng,0.35,0.55), l:rrange(rng,0.95,1.1), k:0.66, depth:2 },
    { t:0.54,  yaw:rrange(rng,0.45,0.7)*side, elev:rrange(rng,0.3,0.5),  l:rrange(rng,0.85,1),  k:0.7, depth:2 },
    { t:0.7, yaw:rrange(rng,0.4,0.7)*-side,  elev:rrange(rng,0.1,0.3),  l:rrange(rng,0.55,0.7), k:0.7, depth:2 },
  ];
  const rad=(/** @type {number} */ t)=>{
    let k=r0*(1-0.5*Math.pow(t, 0.95))*(1-0.7*Math.max(0, (t-0.8)/0.2)**1.4)+0.045*Math.max(0, 1-t/0.16)**2;
    for(const h of heads) k*=1-(1-Math.sqrt(1-0.5*h.k*h.k))*clamp((t-h.t)/0.08, 0, 1);
    return k;
  };
  geos.push(woodTube(trunk, rad, { segs:52, radial:18, seed, tint, density:2.4, oval:0.14, ridges:7, ridgeK:0.1, cracks:2, knots:4, bark:0.45, end:'tip', start:'none',
    forks:heads.map(h=>forkOf(h.t, rad(h.t)*h.k, rad(h.t))) }));
  trace.push({ curve:trunk, rad });
  for(const h of heads){
    const rp=rad(h.t), dir=V(Math.cos(h.yaw)*Math.cos(h.elev), Math.sin(h.elev), Math.sin(h.yaw)*Math.cos(h.elev));
    growLimb(rng, seed, limb, geos, trunk.getPointAt(h.t), dir, h.l, rp*h.k, h.depth, false, exitOf(rp, trunk.getTangentAt(h.t).angleTo(dir)));
  }
  // 根盘：从干脚向后、向两侧、向下摊开，末端扎进岸土
  const n=8, a0=rng()*6.283;
  for(let i=0;i<n;i++){
    const a=a0+(i+rrange(rng,-0.25,0.25))*6.283/n, l=rrange(rng,0.3,0.48), r=rrange(rng,0.026,0.046);
    const y=Math.sin(a)>0 ? Math.sin(a)*0.45 : Math.sin(a), z=Math.cos(a), s=V(-1.16,0.1,0);
    const curve=new THREE.CatmullRomCurve3([s, V(s.x-0.08,s.y+y*l*0.3,z*l*0.35), V(s.x-0.14,s.y+y*l*0.45,z*l*0.72), V(s.x-0.1,-0.16,z*l*1.05)], false, 'centripetal');
    const rr=(/** @type {number} */ t)=>r*(1-0.72*Math.pow(t, 0.8));
    geos.push(woodTube(curve, rr, { segs:16, radial:9, seed:seed+geos.length*31, tint, density:2.6, oval:0.2, ridges:4, ridgeK:0.08, knots:0, end:'tip', start:'none' }));
    trace.push({ curve, rad:rr });
  }
  const girth=fuseLimbs(geos, trace), geometry=mergeGeometries(geos, false);
  if(!geometry) throw new Error('growFallen: merge failed');
  for(const g of geos) g.dispose();
  const obstacles=[0.25,0.42,0.58,0.74].map(t=>({ c:trunk.getPointAt(t), r:rad(t)+0.07 }));
  return { geometry, girth, obstacles };
}
