// @ts-check
import * as THREE from 'three';
import { clamp } from '../../utils.js';

/* ================================================================
 * 沉木枝段的融合（纯几何，Node 可测）：木管各自扫掠出来只是互相穿插，这里把交汇处做成一块木头——
 *  - 形：按各枝的距离场把顶点往外推成平滑并集（填角），法线按同权重混到对方去
 *  - 色与树皮：越靠近交线越往两边的平均值靠，交线处恰好各占一半 → 没有换色、换皮的界线
 *  - 暗凹：交线正好落在腋窝里，只把那一窄条压暗（不是整根压黑）
 *  - 缝：computeVertexNormals 会把纵缝两列当成两个点各算各的，重算之后必须再同步一次（weldSeam）
 * ================================================================ */

/** @typedef {import('./wood-geo.js').Limb} Limb */

const _a=new THREE.Vector3(), _q=new THREE.Vector3(), _d=new THREE.Vector3(), _n=new THREE.Vector3();

/** 木管侧面的纵缝：每圈首末两个顶点位置相同，法线取平均，高光不在缝上跳线
 * @param {THREE.BufferGeometry} g 侧面排在最前，共 segs+1 圈、每圈 radial+1 个顶点 @param {number} segs @param {number} radial */
export function weldSeam(g, segs, radial){
  const n=g.attributes.normal;
  for(let i=0;i<=segs;i++){
    const a=i*(radial+1), b=a+radial;
    _n.set(n.getX(a)+n.getX(b), n.getY(a)+n.getY(b), n.getZ(a)+n.getZ(b)).normalize();
    n.setXYZ(a, _n.x, _n.y, _n.z); n.setXYZ(b, _n.x, _n.y, _n.z);
  }
}

/** 每圈的平均颜色与树皮权重 [r,g,b,bark]×圈 @param {THREE.BufferGeometry} g */
function ringTones(g){
  const { segs, radial }=g.userData.tube, c=g.attributes.color, b=g.attributes.aBark, out=new Float32Array((segs+1)*4);
  for(let i=0;i<=segs;i++) for(let j=0;j<radial;j++){
    const v=i*(radial+1)+j;
    out[i*4]+=c.getX(v)/radial; out[i*4+1]+=c.getY(v)/radial; out[i*4+2]+=c.getZ(v)/radial; out[i*4+3]+=b.getX(v)/radial;
  }
  return out;
}

/**
 * 融合一组枝条（就地改 position / normal / color / aBark）
 * @param {THREE.BufferGeometry[]} geos woodTube 的产物 @param {Limb[]} limbs 与 geos 一一对应
 * @param {{ soft?:number, crease?:number }} [o] soft：填角宽度 / 较细一方的半径；crease：腋窝压暗的程度
 * @returns {{ girth:number[], crease:number[] }} 每个顶点处的枝条半径、离交线的远近（1 = 正在腋窝里），按 geos 顺序接起来
 */
export function fuseLimbs(geos, limbs, { soft=1.1, crease:ck=0.62 }={}){
  const chains=limbs.map(({ curve, rad }, i)=>{
    const n=clamp(Math.round(curve.getLength()/0.035), 4, 30), box=new THREE.Box3();
    const pts=Array.from({ length:n+1 }, (_, k)=>curve.getPointAt(k/n)), rs=pts.map((_, k)=>rad(k/n));
    pts.forEach(p=>box.expandByPoint(p));
    return { pts, rs, box:box.expandByScalar(Math.max(...rs)*(1+soft)), tones:ringTones(geos[i]), segs:geos[i].userData.tube.sideSegs };
  });
  /** 点到一根枝表面的有符号距离；最近的轴上点写进 _q @param {THREE.Vector3} p @param {typeof chains[0]} c */
  const near=(p, c)=>{
    let d=Infinity, r=0, at=0;
    for(let i=0;i<c.pts.length-1;i++){
      const A=c.pts[i], B=c.pts[i+1];
      _d.subVectors(B, A);
      const t=clamp(_a.subVectors(p, A).dot(_d)/_d.lengthSq(), 0, 1), R=c.rs[i]+(c.rs[i+1]-c.rs[i])*t;
      const e=_a.copy(A).addScaledVector(_d, t).distanceTo(p)-R;
      if(e<d){ d=e; r=R; at=(i+t)/(c.pts.length-1); _q.copy(_a); }
    }
    return { d, r, at };
  };
  /** @type {number[]} */ const girth=[];
  /** @type {number[]} */ const crease=[];
  const p=new THREE.Vector3(), best=new THREE.Vector3();
  geos.forEach((g, gi)=>{
    const { position:pos, normal:nrm, color:col, aBark:bark }=g.attributes;
    const w=new Float32Array(pos.count), to=new Float32Array(pos.count*3);
    for(let i=0;i<pos.count;i++){
      p.fromBufferAttribute(pos, i); _n.fromBufferAttribute(nrm, i);
      const own=near(p, chains[gi]).r;
      let push=0, tone=-1, host=0;
      for(let k=0;k<chains.length;k++){
        if(k===gi || !chains[k].box.containsPoint(p)) continue;
        const { d, r, at }=near(p, chains[k]);
        const width=soft*Math.min(own, r)+0.004, h=Math.max(0, 1-Math.abs(d)/width);
        if(h*h*width*0.25<=push) continue;
        push=h*h*width*0.25; w[i]=h; host=k; tone=Math.round(at*chains[k].segs)*4;
        best.subVectors(p, _q).normalize().toArray(to, i*3);
      }
      girth.push(own); crease.push(w[i]);
      if(push<=0) continue;
      pos.setXYZ(i, p.x+_n.x*push, p.y+_n.y*push, p.z+_n.z*push);
      const m=chains[host].tones, b=bark.getX(i), h=w[i], mix=h*0.5, ao=1-ck*h*h*h;
      col.setXYZ(i, (col.getX(i)*(1-mix)+m[tone]*mix)*ao, (col.getY(i)*(1-mix)+m[tone+1]*mix)*ao, (col.getZ(i)*(1-mix)+m[tone+2]*mix)*ao);
      if(b>=0) bark.setX(i, b*(1-mix)+m[tone+3]*mix);               // 负值是断口端面的标记，不参与混合
    }
    g.computeVertexNormals();
    weldSeam(g, g.userData.tube.segs, g.userData.tube.radial);
    for(let i=0;i<pos.count;i++) if(w[i]>0){
      _n.fromBufferAttribute(nrm, i).lerp(_q.fromArray(to, i*3), w[i]*0.5).normalize();
      nrm.setXYZ(i, _n.x, _n.y, _n.z);
    }
    weldSeam(g, g.userData.tube.segs, g.userData.tube.radial);
  });
  return { girth, crease };
}
