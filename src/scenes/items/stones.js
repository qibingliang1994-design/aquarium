// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, rrange, sstep, vnoise } from '../../utils.js';
import { injectCaustics } from '../../scene/caustics.js';
import { shared, castAll, injectSurfaceDetail, UP } from './common.js';
import { cragGeo, slateGeo } from './stone-geo.js';
import { injectSurfaceTex, injectVeins } from './surface-tex.js';
import { mossTuftMat, makeMossTuftMat, tuftGeo } from './hardscape.js';
import { addMossShells } from './moss-shell.js';

/* ================================================================
 * 棱角石材：苔石（带竖裂的岩峰 + 苔垫）/ 板岩（错开叠放的石板）/ 碎岩（岩脚崩落的棱角石块）
 * 几何在 stone-geo.js
 * ================================================================ */

/** 苔石的砂岩 / 经典混养的青灰板岩（顶点色，乘在照片贴图上；砂岩照片本身偏橙，底色取冷灰压回赭黄） */
const CRAG={ base:0x9f9585, dark:0x2c2620, light:0xc4bcae }, SLATE={ base:0x5b616b, dark:0x1f2227, light:0x868c96 };

// 照片贴图（public/tex/，CC0）：层岩 = Poly Haven marble_cliff_04，苔藓 = ambientCG Moss002
const paleMat = () => shared('mat:rockPale', ()=>{
  const m=new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.72, metalness:0});
  injectCaustics(m, 0.55, 'rock');
  injectSurfaceDetail(m, { freq:14, k:0.12, ao:0.3, key:'rockdet' });      // 照片法线已给足细节，程序噪声只留一点凹处积暗
  injectSurfaceTex(m, { name:'r_pale', scale:1.7, k:0.8, gain:1.75, key:'pale', stoneMid:0.69 });
  injectVeins(m, { color:'diffuseColor.rgb*0.22', k:0.85, f:2.1, w:0.75, key:'crack' });   // 细裂隙
  return m;
});
/** 苔石：一座带竖裂的棱角岩峰，脚下靠着一两块矮的（局部高 0.34~0.68，形态见 stone-geo.js）。
 * 苔藓只长在肩台、缓坡和岩块交接的缝里，陡壁露出赭黄岩面 */
export function buildMossRock(/** @type {any} */ rng, /** @type {number} */ seed){
  const group=new THREE.Group(), o=(seed%389)*0.61, deep=new THREE.Color(0x35482a), tc=new THREE.Color();
  /** @type {{c:THREE.Vector3, r:number}[]} */ const obstacles=[];
  /** @type {{p:THREE.Vector3, n:THREE.Vector3}[]} */ const pick=[];
  // 高瘦的岩峰到低阔的岩块连续变化：越矮越宽
  const a=rng()*6.283, two=rng()<0.6, H=rrange(rng,0.34,0.68);
  const blocks=[{ x:0, z:0, w:0.165+(0.68-H)*0.28+rrange(rng,0,0.03), h:H, taper:rrange(rng,0.2,0.42), lean:rrange(rng,-0.1,0.1) },
    { x:Math.cos(a)*0.12, z:Math.sin(a)*0.07, w:rrange(rng,0.1,0.13), h:H*rrange(rng,0.5,0.7), taper:rrange(rng,0.1,0.4), lean:-Math.cos(a)*0.16 }];
  if(two) blocks.push({ x:Math.cos(a+2.6)*0.13, z:Math.sin(a+2.6)*0.08, w:rrange(rng,0.08,0.11), h:H*rrange(rng,0.28,0.44), taper:rrange(rng,0.2,0.5), lean:-Math.cos(a+2.6)*0.2 });
  const parts=blocks.map((b, i)=>{
    const g=cragGeo(seed+i*37, { w:b.w, h:b.h, taper:b.taper, tint:CRAG, detail:i ? 10 : 15 });
    g.rotateZ(b.lean); g.translate(b.x, -0.02, b.z);
    obstacles.push({ c:new THREE.Vector3(b.x-b.lean*b.h*0.4, b.h*(i ? 0.5 : 0.42), b.z), r:b.w*(i ? 0.85 : 1.05) });
    const p=g.attributes.position, nr=g.attributes.normal, gc=g.attributes.color;
    for(let k=0;k<p.count;k++){
      const up=nr.getY(k), x=p.getX(k), y=p.getY(k), z=p.getZ(k);
      if(up<0.3 || y<0.04) continue;
      const m=sstep(0.52, 0.64, vnoise(x*7+o, z*7+y*9)+(0.62-up)*0.2-sstep(H*0.72, H*0.95, y)*0.22)*sstep(0.3, 0.5, up);   // 聚在肩台和裂隙，峰顶留出岩面
      if(m<=0) continue;
      tc.fromBufferAttribute(gc, k).lerp(deep, m*0.85); gc.setXYZ(k, tc.r, tc.g, tc.b);
      if(m>0.45) pick.push({ p:new THREE.Vector3(x,y,z), n:new THREE.Vector3(nr.getX(k),up,nr.getZ(k)) });
    }
    return g;
  });
  const geo=mergeGeometries(parts, false);
  if(!geo) throw new Error('buildMossRock: merge failed');
  for(const g of parts) g.dispose();
  group.add(new THREE.Mesh(geo, paleMat()));
  const N=Math.min(230, Math.round(pick.length*1.3));
  if(!N) return { object:castAll(group), obstacles };
  const tuft=new THREE.InstancedMesh(tuftGeo(), mossTuftMat(), N);
  const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), pos=new THREE.Vector3(), n=new THREE.Vector3(), col=new THREE.Color();
  const pr=makeRng(seed*3+11);
  for(let k=0;k<N;k++){
    const pk=pick[Math.floor(pr()*pick.length)], sz=rrange(pr,0.009,0.02);
    n.copy(pk.n);
    pos.copy(pk.p).addScaledVector(n, sz*rrange(pr,-0.1,0.2));
    pos.x+=rrange(pr,-0.01,0.01); pos.z+=rrange(pr,-0.01,0.01);
    q.setFromUnitVectors(UP, n.lerp(UP,0.4).normalize());
    s.set(sz*rrange(pr,1.0,1.5), sz*rrange(pr,0.5,0.85), sz*rrange(pr,1.0,1.5));
    tuft.setMatrixAt(k, m.compose(pos,q,s));
    tuft.setColorAt(k, col.setRGB(rrange(pr,0.6,0.82), rrange(pr,0.66,0.85), rrange(pr,0.4,0.58)));
  }
  group.add(tuft);
  castAll(group);
  // 绒毛壳层：单位球苔团外推 0.32 半径，每半径 16 格茎；castAll 之后加，壳层不投影
  addMossShells(tuft, 'mossTuft', makeMossTuftMat, { len:0.32, freq:16 });
  return { object:group, obstacles };
}

const slateMat = () => shared('mat:slate', ()=>{
  const m=new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.56, metalness:0});
  injectCaustics(m, 0.45, 'rock');
  injectSurfaceDetail(m, { freq:9, k:0.22, ao:0.3, stretch:[1,9,1], key:'slatedet' });   // 竖向压密的噪声 = 顺层的细纹
  injectSurfaceTex(m, { name:'r_dark', scale:2.2, k:0.92, gain:11, key:'slate', stoneMid:0.38 });
  return m;
});

/** 板岩：几片石板错开叠成一摞，越往上越小，每片略有倾斜 */
export function buildSlate(/** @type {any} */ rng, /** @type {number} */ seed){
  const n=2+Math.floor(rng()*2.4), yaw=rng()*6.283, parts=[];
  /** @type {{c:THREE.Vector3, r:number}[]} */ const obstacles=[];
  let y=-0.012, r=rrange(rng,0.2,0.24), x=0, z=0;
  for(let i=0;i<n;i++){
    const h=rrange(rng,0.038,0.066), g=slateGeo(seed+i*41, { r, h, tint:SLATE, long:rrange(rng,1.25,1.9) });
    g.rotateZ(rrange(rng,-0.07,0.07)*(i ? 1.3 : 0.7)); g.rotateX(rrange(rng,-0.05,0.05));
    g.rotateY(yaw+rrange(rng,-0.5,0.5)); g.translate(x, y, z);
    parts.push(g);
    y+=h*0.82; r*=rrange(rng,0.66,0.84); x+=rrange(rng,-0.05,0.05); z+=rrange(rng,-0.035,0.035);
  }
  const geo=mergeGeometries(parts, false);
  if(!geo) throw new Error('buildSlate: merge failed');
  for(const g of parts) g.dispose();
  obstacles.push({ c:new THREE.Vector3(0, y*0.4, 0), r:0.17 });
  return { object:castAll(new THREE.Mesh(geo, slateMat())), obstacles };
}

/** 碎岩：和苔石同一种砂岩，大小不一的棱角石块铺成一片，各自贴着底床 */
export function buildRubble(/** @type {any} */ rng, /** @type {number} */ seed){
  /** @type {THREE.BufferGeometry[]} */ const parts=[];
  /** @type {{x:number,z:number,start:number,count:number}[]} */ const spots=[];
  const n=46+Math.floor(rng()*10);
  let start=0;
  for(let i=0;i<n;i++){
    const d=Math.sqrt(rng())*0.31, a=rng()*6.283, k=(i<8 ? rrange(rng,0.05,0.078) : rrange(rng,0.018,0.04))*(1.1-d);
    const g=cragGeo(seed+i*23, { w:k, h:k*rrange(rng,0.9,1.4), taper:0.3, tint:CRAG, detail:i<8 ? 4 : 2 }), x=Math.cos(a)*d, z=Math.sin(a)*d;
    const c=g.attributes.color, t=rrange(rng,0.85,1.25);
    for(let j=0;j<c.count;j++) c.setXYZ(j, c.getX(j)*t, c.getY(j)*t, c.getZ(j)*t);
    g.translate(0, -k*0.5, 0); g.rotateX(rng()*6.283); g.rotateZ(rng()*6.283); g.translate(x, k*0.3, z);
    spots.push({ x, z, start, count:g.attributes.position.count });
    start+=g.attributes.position.count;
    parts.push(g);
  }
  const geo=mergeGeometries(parts, false);
  if(!geo) throw new Error('buildRubble: merge failed');
  for(const g of parts) g.dispose();
  const mesh=castAll(new THREE.Mesh(geo, paleMat()));
  const p=geo.attributes.position, base=Float32Array.from({ length:p.count }, (_, i)=>p.getY(i));
  mesh.userData.onGround=(/** @type {(x:number,z:number)=>number} */ height)=>{
    for(const s of spots){
      const y=height(s.x, s.z);
      for(let j=s.start;j<s.start+s.count;j++) p.setY(j, base[j]+y);
    }
    p.needsUpdate=true;
    geo.computeBoundingSphere();
  };
  return { object:mesh, obstacles:[] };
}
