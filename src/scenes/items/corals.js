// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rrange, vnoise } from '../../utils.js';
import { injectCaustics } from '../../scene/caustics.js';
import { shared, injectSway, injectTranslucency, setPhase, castAll, injectSurfaceDetail, UP } from './common.js';

/* ================================================================
 * 珊瑚：鹿角珊瑚（立体分叉）/ 海扇（平面分叉 + 摆动）/ 脑珊瑚（沟回半球）/ 海葵（触手摆动）
 * 配色按 seed 从调色板里挑，同一预设每次打开都长得一样
 * ================================================================ */

export const pick = (/** @type {any} */ rng, /** @type {any[]} */ arr) => arr[Math.floor(rng()*arr.length)];
const _q=new THREE.Quaternion(), _d=new THREE.Vector3(), _axis=new THREE.Vector3();

/** 递归分叉：返回线段 { a, b, r0, r1, k }（k = 末梢程度 0..1） */
/** @param {any} rng @param {any} opts */
function growBranches(rng, { len, rad, depth, kids, spread, planar, thin=0.72 }){
  /** @type {any[]} */ const segs=[];
  const grow=(/** @type {any} */ a, /** @type {any} */ dir, /** @type {number} */ l, /** @type {number} */ r, /** @type {number} */ d)=>{
    const b=a.clone().addScaledVector(dir, l);
    segs.push({ a, b, r0:r, r1:r*thin, k0:d/(depth+1), k1:(d+1)/(depth+1) });
    if(d>=depth) return;
    const n = d===0 ? kids[0] : (rng()<kids[2] ? kids[1] : 1);
    for(let i=0;i<n;i++){
      const nd=dir.clone();
      if(planar){ nd.applyAxisAngle(_axis.set(0,0,1), (n===1?0:(i/(n-1)-0.5)*2)*spread + rrange(rng,-0.25,0.25)); }
      else{
        _axis.set(rng()-0.5, 0, rng()-0.5).normalize();
        nd.applyAxisAngle(_axis, rrange(rng,0.3,1)*spread);
        nd.y+=0.35; nd.normalize();
      }
      grow(b, nd, l*rrange(rng,0.7,0.88), r*thin, d+1);
    }
  };
  grow(new THREE.Vector3(0,-0.02,0), UP.clone(), len, rad, 0);
  return segs;
}

/** 线段 → 合并的圆柱 + 末梢圆头，按 k 上渐变色 */
function branchGeometry(/** @type {any[]} */ segs, /** @type {any} */ cBase, /** @type {any} */ cTip, /** @type {number} */ radial, nubs=0){
  const a=new THREE.Color(cBase), b=new THREE.Color(cTip), tmp=new THREE.Color();
  const parts=[];
  const paint=(/** @type {any} */ g, /** @type {number} */ k0, /** @type {number} */ k1, /** @type {number} */ y0, /** @type {number} */ y1)=>{
    const p=g.attributes.position, col=new Float32Array(p.count*3);
    for(let i=0;i<p.count;i++){
      const t=Math.min(1,Math.max(0,(p.getY(i)-y0)/(y1-y0||1)));
      tmp.copy(a).lerp(b, Math.pow(k0+(k1-k0)*t, 1.3));
      col[i*3]=tmp.r; col[i*3+1]=tmp.g; col[i*3+2]=tmp.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col,3));
  };
  for(const s of segs){
    _d.subVectors(s.b, s.a); const l=_d.length(); _d.normalize();
    _q.setFromUnitVectors(UP, _d);
    // 侧生的杯状小突起：鹿角珊瑚枝面不是光杆
    for(let i=0;i<nubs;i++){
      const y=l*(i+0.6)/nubs, a=i*2.39996+s.b.x*91, r=(s.r0+(s.r1-s.r0)*y/l), h=r*0.6+0.003;
      const nub=new THREE.CylinderGeometry(0.0034, 0.0068, h, 5, 1).translate(0, h*0.5, 0).rotateZ(-0.95).translate(r*0.75, y, 0).rotateY(a);
      paint(nub, Math.min(1, s.k0+0.25), Math.min(1, s.k1+0.3), 0, l);
      parts.push(nub.applyQuaternion(_q).translate(s.a.x, s.a.y, s.a.z));
    }
    const cyl=new THREE.CylinderGeometry(s.r1, s.r0, l, radial, 3, true).translate(0,l/2,0);
    // 节点保持重合，中段弯向不同方向，打破直管状分叉。
    const p=cyl.attributes.position, phase=s.b.x*37+s.b.z*53+s.b.y*29;
    for(let i=0;i<p.count;i++){
      const arc=Math.sin(Math.PI*p.getY(i)/l)*l*0.085;
      p.setXYZ(i,p.getX(i)+arc*Math.cos(phase),p.getY(i),p.getZ(i)+arc*Math.sin(phase));
    }
    cyl.computeVertexNormals();
    paint(cyl, s.k0, s.k1, 0, l);
    cyl.applyQuaternion(_q).translate(s.a.x, s.a.y, s.a.z);
    parts.push(cyl);
    const cap=new THREE.SphereGeometry(s.r1, radial, 3);
    paint(cap, s.k1, s.k1, -1, 1);
    cap.translate(s.b.x, s.b.y, s.b.z);
    parts.push(cap);
  }
  const g=mergeGeometries(parts);           // 圆柱与圆头都是索引几何，法线随变换保留（不重算，免得接缝出棱）
  parts.forEach(p=>p.dispose());
  return g;
}

export const coralMat = () => shared('mat:coral', ()=>{
  const m=new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.62, metalness:0, emissive:0x000000});
  injectCaustics(m, 0.5, 'coral');
  injectSurfaceDetail(m, { freq:70, k:0.55, ao:0.4, key:'coraldet' });   // 珊瑚虫孔（corallite）般的细密颗粒
  injectTranslucency(m, { k:0.28, tint:[1,0.8,0.9] });
  const prev=m.onBeforeCompile;
  m.onBeforeCompile=(sh,r)=>{
    prev.call(m,sh,r);
    sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>', `
      float tip=smoothstep(0.35,0.95,max(vColor.r,max(vColor.g,vColor.b)));
      outgoingLight+=vColor.rgb*tip*0.18;
      #include <opaque_fragment>
      gl_FragColor.a=1.0-tip;
    `);
  };
  return m;
});

/** 鹿角珊瑚 */
export function buildCoralBranch(/** @type {any} */ rng){
  const [c0,c1]=pick(rng, [[0x9c4a5a,0xf4b6b4],[0x5f4a8c,0xc8b2e6],[0x9a6a38,0xeccd9a],[0x3c8278,0xb6e4d6]]);
  const segs=growBranches(rng, { len:0.18, rad:0.036, thin:0.83, depth:4, kids:[5,2,0.9], spread:0.86, planar:false });
  const mesh=castAll(new THREE.Mesh(branchGeometry(segs, c0, c1, 8, 5), coralMat()));
  return { object:mesh, obstacles:[{ c:new THREE.Vector3(0,0.2,0), r:0.2 }] };
}

/** 海扇：同一平面内的细密分叉，随水流整体轻摆 */
export function buildCoralFan(/** @type {any} */ rng){
  const mat=shared('mat:fan', ()=>{
    const m=new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.7, side:THREE.DoubleSide});
    injectSway(m, 0.045, 3.0, 'fan', true, 0.7);
    injectTranslucency(m, { k:0.55, tint:[1.15, 0.95, 0.8] });   // 海扇是薄网：逆光透出本色
    return m;
  });
  const [c0,c1]=pick(rng, [[0x9a2a40,0xff7a6a],[0x5e3496,0xc890ff],[0xb07f26,0xffe08a]]);
  const segs=growBranches(rng, { len:0.135, rad:0.014, depth:5, kids:[3,2,0.9], spread:0.55, planar:true });
  const g=branchGeometry(segs, c0, c1, 4);
  setPhase(g, rng()*6.283);
  const mesh=new THREE.Mesh(g, mat);
  mesh.receiveShadow=true;
  return { object:mesh, obstacles:[{ c:new THREE.Vector3(0,0.3,0), r:0.2 }] };
}

/** 脑珊瑚：半球 + 噪声沟回，沟深色、脊浅色 */
export function buildCoralBrain(/** @type {any} */ rng, /** @type {number} */ seed){
  const [cg,cr]=pick(rng, [[0x4f5a26,0xc9d07a],[0x6e3452,0xf0a8c8],[0x6a4a2a,0xe8c890]]);
  const r=0.17, g=new THREE.SphereGeometry(r, 64, 32, 0, Math.PI*2, 0, Math.PI*0.56);
  const p=g.attributes.position, v=new THREE.Vector3(), o=(seed%613)*0.71;
  const col=new Float32Array(p.count*3), a=new THREE.Color(cg), b=new THREE.Color(cr), tmp=new THREE.Color();
  for(let i=0;i<p.count;i++){
    v.set(p.getX(i),p.getY(i),p.getZ(i));
    const n=vnoise(v.x*16+o, v.z*16+v.y*11)*0.7+vnoise(v.x*7+o, v.z*7-v.y*5)*0.3;
    const ridge=Math.pow(Math.abs(Math.sin(n*22)), 0.6);
    v.multiplyScalar(1+ridge*0.05);
    v.y*=0.72;
    p.setXYZ(i,v.x,v.y,v.z);
    tmp.copy(a).lerp(b, ridge);
    col[i*3]=tmp.r; col[i*3+1]=tmp.g; col[i*3+2]=tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col,3));
  g.computeVertexNormals();
  g.translate(0,-0.025,0);
  const mesh=castAll(new THREE.Mesh(g, coralMat()));
  return { object:mesh, obstacles:[{ c:new THREE.Vector3(0,0.04,0), r:0.15 }] };
}

/** 渐细管（按长度给半径），尾端加圆头；颜色按 t 从 cb 渐变到 ct */
/** @param {any} curve @param {any} rFn @param {any} cb @param {any} ct @param {any} [opts] */
function taperTube(curve, rFn, cb, ct, { segs=10, radial=6, tipK=0.9 }={}){
  const g=new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const p=g.attributes.position, col=new Float32Array(p.count*3), a=new THREE.Color(cb), b=new THREE.Color(ct), c=new THREE.Color();
  for(let i=0;i<=segs;i++){
    const t=i/segs, ctr=curve.getPointAt(t), r=rFn(t);
    c.copy(a).lerp(b, Math.pow(t,1.6));
    for(let j=0;j<=radial;j++){
      const k=i*(radial+1)+j;
      _d.fromBufferAttribute(p,k).sub(ctr);
      p.setXYZ(k, ctr.x+_d.x*r, ctr.y+_d.y*r, ctr.z+_d.z*r);
      col[k*3]=c.r; col[k*3+1]=c.g; col[k*3+2]=c.b;
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(col,3));
  g.deleteAttribute('uv');
  const end=curve.getPointAt(1), tip=new THREE.SphereGeometry(rFn(1)*tipK*1.6, radial, 4).translate(end.x,end.y,end.z);
  const tc=new Float32Array(tip.attributes.position.count*3).map((_,i)=>[b.r,b.g,b.b][i%3]*1.15);
  tip.setAttribute('color', new THREE.BufferAttribute(tc,3)); tip.deleteAttribute('uv');
  const out=mergeGeometries([g, tip]);
  g.dispose(); tip.dispose();
  out.computeVertexNormals();
  return out;
}

/** 半透明触手（海葵、皮革珊瑚共用） */
export const tentacleMat=()=>shared('mat:tentacle', ()=>{
  const m=new THREE.MeshPhysicalMaterial({vertexColors:true, roughness:0.49, sheen:0.32, sheenColor:new THREE.Color(0xffe5ef), sheenRoughness:0.5});
  injectSway(m, 0.035, 6.0, 'tentacle', true, 0.2);
  injectTranslucency(m, { k:0.7, tint:[1.1, 1.0, 1.0] });       // 海葵触手半透明
  return m;
});

/** 海葵：带纵纹的柱体 + 口盘 + 一圈弯曲渐细、末端圆头的触手（实例化，各自摆动），小丑鱼最爱 */
export function buildAnemone(/** @type {any} */ rng){
  const [cc,cb,ct]=pick(rng, [[0x7a4a3a,0xb04a86,0xffc2ec],[0x4a5a3a,0x3a9a6a,0xd2ffe2],[0x7a4a2e,0xc8643a,0xffe0b4],[0x5a4a5e,0x8a62c8,0xf2dcff]]);
  const tentMat=tentacleMat();
  const colMat=shared('mat:anemoneCol', ()=>new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.55}));
  const group=new THREE.Group();
  // 柱体：底部略外扩，竖向条纹
  const column=new THREE.CylinderGeometry(0.064,0.09,0.075,28,4).translate(0,0.015,0);
  { const p=column.attributes.position, col=new Float32Array(p.count*3), a=new THREE.Color(cc), b=new THREE.Color(cb), c=new THREE.Color();
    for(let i=0;i<p.count;i++){
      const ang=Math.atan2(p.getZ(i),p.getX(i)), stripe=Math.pow(Math.abs(Math.sin(ang*9)),4);
      const h=(p.getY(i)+0.0225)/0.075;
      const fold=1-0.18*Math.sin(h*Math.PI)+0.08*Math.sin(ang*5+h)+stripe*0.045;
      p.setXYZ(i,p.getX(i)*fold,p.getY(i),p.getZ(i)*fold);
      c.copy(a).lerp(b,h*0.75).multiplyScalar(0.64+0.28*h+stripe*0.18);
      col[i*3]=c.r; col[i*3+1]=c.g; col[i*3+2]=c.b;
    }
    column.computeVertexNormals();
    column.setAttribute('color', new THREE.BufferAttribute(col,3)); }
  group.add(new THREE.Mesh(column, colMat));
  // 触手模板：同一海葵用 3 种弯度的触手混合
  const n=96, variants=[0,1,2].map(v=>{
    const lean=0.032+v*0.02, len=0.16+v*0.028;
    const curve=new THREE.CatmullRomCurve3([new THREE.Vector3(0,0,0), new THREE.Vector3(0.012*(v-1),len*0.4,lean*0.35),
      new THREE.Vector3(0.01*(1-v),len*0.75,lean*0.84), new THREE.Vector3(0,len,lean)]);
    return taperTube(curve, (/** @type {number} */ t)=>0.0068*(1-t*0.5), cb, ct);
  });
  const m=new THREE.Matrix4(), q=new THREE.Quaternion(), q2=new THREE.Quaternion(), s=new THREE.Vector3(), pv=new THREE.Vector3(), c=new THREE.Color();
  for(let v=0;v<3;v++){
    const cnt=n/3, geo=variants[v], mesh=new THREE.InstancedMesh(geo, tentMat, cnt);
    mesh.frustumCulled=false;
    const phases=new Float32Array(cnt);
    for(let i=0;i<cnt;i++){
      const idx=i*3+v, ring=Math.sqrt((idx+0.5)/n), ang=idx*2.39996+rng()*0.3;   // 黄金角铺满口盘
      pv.set(Math.cos(ang)*ring*0.052, 0.049, Math.sin(ang)*ring*0.052);
      q2.setFromAxisAngle(UP, -ang+Math.PI/2);                       // 弯曲方向朝外
      _axis.set(-Math.sin(ang), 0, Math.cos(ang));
      q.setFromAxisAngle(_axis, -(0.05+ring*1.05)).multiply(q2);        // 外圈触手更外翻
      s.setScalar(rrange(rng,0.72,1.16)*(1-0.14*ring));
      mesh.setMatrixAt(i, m.compose(pv,q,s));
      phases[i]=ang*1.7+rng();
      c.setScalar(rrange(rng,0.88,1.08));
      mesh.setColorAt(i, c);
    }
    geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(phases,1));
    if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    group.add(mesh);
  }
  castAll(group);
  return { object:group, obstacles:[{ c:new THREE.Vector3(0,0.08,0), r:0.13 }] };
}
