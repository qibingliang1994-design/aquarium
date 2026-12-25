// @ts-check
import * as THREE from 'three';
import { clamp, makeRng, rrange, fbm3, vnoise, vnoise3, sstep } from '../utils.js';
import { bedHeight, channelCenter, concentrateGrid, createBed, relief } from './bed.js';
import { injectBedMaterial } from './bed-material.js';
import { pondD, edgePoint, terrainHeight } from './pond-shape.js';
import { injectCaustics } from './caustics.js';
import { injectWet } from './wet.js';
import { injectSurfaceDetail } from '../scenes/items/common.js';
import { ribbons } from '../scenes/items/leaf-shapes.js';
import { bladeMat, bladeDepth } from '../scenes/items/blade-mat.js';
import { makeRockGeo } from '../scenes/items/natural-geo.js';
import { padGeo, padMaterial, reedGeo } from '../scenes/items/wetland.js';
import { shellCount } from '../systems/shell-lod.js';
import { createFarTrees } from './far-trees.js';
import { waterlineOf } from './rock-ripples.js';

/** 接在焦散和石纹之后。水膜在水线最亮，毛细湿痕更高，深水处交回水体吸收。 */
function wetStone(/** @type {THREE.MeshStandardMaterial} */ mat, /** @type {string} */ tag){
  injectWet(mat, tag);
  const prev=mat.onBeforeCompile, key=mat.customProgramCacheKey();
  mat.customProgramCacheKey=()=>`${key}_capillary`;
  mat.onBeforeCompile=(sh,renderer)=>{
    prev.call(mat,sh,renderer);
    sh.fragmentShader=sh.fragmentShader.replace('#include <lights_physical_fragment>', `{
      float h=vWPos.y-uCauA.z;
      vec3 p=vWPos*vec3(7.0,2.0,7.0);
      float grain=mix(dN3(p),0.5,smoothstep(0.3,1.0,length(fwidth(p))));
      float rise=0.045+0.115*grain;
      float band=smoothstep(-0.16,-0.015,h);
      float damp=band*(1.0-smoothstep(0.2*rise,rise,h));
      float film=band*(1.0-smoothstep(0.0,0.65*rise,h));
      diffuseColor.rgb*=mix(vec3(1.0),vec3(0.6,0.62,0.63),damp);
      roughnessFactor=mix(roughnessFactor,min(roughnessFactor,0.32+0.08*grain),film);
    }
    #include <lights_physical_fragment>`);
  };
}

/* ================================================================
 * 自然水域外壳：池塘 / 溪流 / 小河
 * 水体仍是缸内那块矩形（鱼与造景都在里面），四周换成土岸地形：
 *   矩形边缘与沙床齐平 → 水下缓坡（浅滩，透过清水可见）→ 不规则岸线 → 岸上起伏地面
 * 水面平面放大到覆盖浅滩，岸线以外的部分被地形挡住，于是岸线看起来是自然弯曲的
 * 岸上：草丛 / 芦苇香蒲 / 岸石 / 卵石 / 浮叶，按种类配比
 * ================================================================ */

// shore：水下坡宽区间；beach：近岸坡宽倍数；lift：岸顶高出水面；hill：岸上起伏；front：近岸（朝镜头一侧）起伏系数
const KINDS={
  pond:   { shore:[0.55,1.15], lift:0.14, hill:0.6, front:0.25, beach:2.2, under:[0x6f6248,0x4b4333], land:[0x4c7a2e,0x6e9038,0x7d6a46],
            grass:1100, reeds:120, rocks:9, pebbles:160, pads:34, seed:11 },
  stream: { shore:[0.90,1.24], lift:0.15, hill:0.8, front:0.3, beach:1.35, under:[0x9c9280,0x6b6353], land:[0x7e7b72,0x5e6d3c,0x948c7c],
            grass:300, reeds:0, rocks:34, pebbles:3600, pads:0, seed:23, channel:true, shingle:true },
  river:  { shore:[0.85,1.7], lift:0.13, hill:0.45, front:0.2, beach:1.6, under:[0xb39c72,0x8a7350], land:[0x5a7a32,0x88994e,0xb7a378],
            grass:850, reeds:80, rocks:7, pebbles:150, pads:8, seed:37, channel:true },
};
export const NATURAL_KINDS=Object.keys(KINDS);
export const WATER_EXTEND=1.8;
const TW=20, TD=17, TZ=1.5;                    // 地形网格：宽 / 深 / 向镜头一侧偏移（开场运镜从 z≈8.8 飞入）                 // 水面向四周多铺的宽度（盖住最宽的浅滩）

/** 地形高度函数：槽底或盆地向浅滩、湿岸、岸上地面过渡 */
/** @param {any} K @param {any} dims @param {number} waterY @param {string} kind */
function heightField(K, { W, D, glass }, waterY, kind){
  const W2=W/2-glass, D2=D/2-glass, top=waterY+K.lift;
  // 小河在远处转弯；溪流的主槽直接贯穿鱼群活动区。
  const bend=(/** @type {number} */ x)=>K.channel ? Math.sign(x)*Math.sin(Math.max(0,Math.abs(x)-W2)*0.5)*0.55 : 0;
  return (/** @type {number} */ x, /** @type {number} */ z)=>{
    const zz=z-(kind==='stream' ? channelCenter(x) : bend(x));
    // 小河左后岸往前探出一块（倒木的根盘就长在上面）：坡脚只进到鱼群活动区边上，水下仍有够深的槽
    const cape=kind==='river' && zz<0 ? Math.exp(-(((x+1.6)/0.95)**2)) : 0;
    // 溪流两道卵石滩前后错开（右后、左前），把主槽夹成弯道
    const bar=kind==='stream' ? Math.exp(-(((zz<0 ? x-1.15 : x+1.25)/0.95)**2)) : 0;
    const d=K.channel ? Math.max(0,Math.abs(zz)-D2+cape*0.32+bar*0.08-(kind==='stream'?0.16:0))
      : Math.max(0,Math.cbrt((Math.abs(x)/W2)**3+(Math.abs(z)/D2)**3)-1.05)*1.32;
    const h0=bedHeight(kind,x,z);
    if(d===0) return h0;
    // 近岸连续放宽；池塘两端不随前滩展开，避免侧岸在中轴出现断崖。
    const beach=sstep(0,0.9,zz)*(K.channel ? 1 : sstep(W2,0.9,Math.abs(x)));
    const sw=(K.shore[0]+(K.shore[1]-K.shore[0])*fbm3(x*0.35,0.7,z*0.35+5,3))*(1+beach*(K.beach-1))*(1-0.5*cape)*(1-0.5*bar);
    const t=Math.min(1,d/sw), e=t*t*(3-2*t);
    let h=h0+(top-h0)*e+(vnoise3(x*3.1,0.5,z*3.1)-0.5)*0.035*Math.min(1,d*4);
    if(t>=1){
      const far=Math.min(1,(d-sw)/2.6), fk=z>0 ? K.front : 1;
      h=Math.max(top-0.03, h+(fbm3(x*0.22+3,1,z*0.22,4)*1.25-0.35)*K.hill*fk*far);
    }
    return h;
  };
}

/** 实际铺出来的地形高度：高度场在网格边缘压平接远景地面（terrain 网格与水深贴图共用） */
function meshHeight(/** @type {any} */ K, /** @type {any} */ H, /** @type {number} */ waterY){
  const flat=waterY+K.lift-0.03;
  return (/** @type {number} */ x, /** @type {number} */ z)=>{
    const edge=clamp(Math.min(TW/2-Math.abs(x), TD/2-Math.abs(z-TZ))/1.8, 0, 1);   // 边缘压平，接远景地面
    return flat+(H(x,z)-flat)*edge*edge*(3-2*edge);
  };
}

/** 水深贴图：水面范围内 (waterY - 地形高) / DEPTH_MAX 存成 R8，水面着色器据此做岸线淡出、浅滩与湿边白沫
 * （此前水面是一块平面硬插进地形，岸线是一条锐利的交线） */
export const DEPTH_MAX=0.6;
function bakeDepth(/** @type {(x:number,z:number)=>number} */ hAt, /** @type {number} */ waterY, /** @type {{x:number,z:number}} */ ext){
  // NZ 封顶：旧的池塘/溪流/小河本来就在 384 以下，大户外池塘不再把水深贴图拉到 500+
  const NX=Math.min(512, Math.round(ext.x*2*28)), NZ=Math.min(384, Math.round(ext.z*2*28)), data=new Uint8Array(NX*NZ);
  for(let j=0;j<NZ;j++) for(let i=0;i<NX;i++){
    const x=-ext.x+(i+0.5)/NX*ext.x*2, z=-ext.z+(j+0.5)/NZ*ext.z*2;
    data[j*NX+i]=Math.round(clamp((waterY-hAt(x,z))/DEPTH_MAX,0,1)*255);
  }
  const tex=new THREE.DataTexture(data, NX, NZ, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter=tex.minFilter=THREE.LinearFilter; tex.needsUpdate=true;
  return { tex, box:new THREE.Vector4(-ext.x, -ext.z, 1/(ext.x*2), 1/(ext.z*2)) };
}

function terrain(/** @type {string} */ kind, /** @type {any} */ K, /** @type {any} */ H, /** @type {number} */ waterY){
  const g=new THREE.PlaneGeometry(TW,TD,250,190).rotateX(-Math.PI/2).translate(0,0,TZ);
  concentrateGrid(g,0.39);
  const hAt=meshHeight(K, H, waterY);
  const p=g.attributes.position, col=new Float32Array(p.count*3);
  const u0=new THREE.Color(K.under[0]), u1=new THREE.Color(K.under[1]);
  const l0=new THREE.Color(K.land[0]), l1=new THREE.Color(K.land[1]), l2=new THREE.Color(K.land[2]), c=new THREE.Color();
  // 湿泥：水下泥色与岸上裸土之间偏暗一点（此前 under[1]×0.72 很黑，水面淡出后在粗网格上显成一圈黑色锯齿）
  const cu=new THREE.Color(), cl=new THREE.Color(), cw=new THREE.Color(K.under[1]).lerp(new THREE.Color(K.land[2]),0.45).multiplyScalar(0.82);
  for(let i=0;i<p.count;i++){
    const x=p.getX(i), z=p.getZ(i);
    const h=hAt(x,z);
    p.setY(i,h);
    // 水下泥沙 → 水线湿泥 → 岸上（草地/土块/近岸裸土）按高度平滑过渡（此前三段硬切，岸线成一条锐利的色带边）
    cu.copy(u0).lerp(u1, fbm3(x*1.3,2,z*1.3,3)).multiplyScalar(1-Math.min(0.4,Math.max(0,waterY-h)*0.3));
    cl.copy(l0).lerp(l1, fbm3(x*0.7,3,z*0.7,3));
    const bare=Math.max(fbm3(x*0.45+9,4,z*0.45,3)*1.6-0.75, 1-(h-waterY-0.05)/0.1, K.shingle ? sstep(2.9,1.7,Math.abs(z)) : 0);    // 水线上方一窄条裸土
    cl.lerp(l2, clamp(bare,0,1));
    const w1=sstep(waterY-0.22, waterY-0.01, h), w2=sstep(waterY+0.02, waterY+0.1, h);
    c.copy(cu).lerp(cw, w1).lerp(cl, w2);
    col[i*3]=c.r; col[i*3+1]=c.g; col[i*3+2]=c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col,3));
  g.computeVertexNormals();
  const mat=new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.96, metalness:0 });
  injectCaustics(mat, 0.55, 'terrain');
  injectBedMaterial(mat,kind);
  injectWet(mat, 'terrain');   // uWet=0 时与干燥材质逐值相同
  const m=new THREE.Mesh(g, mat);
  m.userData.bed=createBed(g,kind);
  m.receiveShadow=true;
  // 远景地面：一圈大圆盘接在地形边缘外，任何缩放距离都看不到地形的边
  const far=new THREE.Mesh(new THREE.RingGeometry(8,60,48,1).rotateX(-Math.PI/2),
    new THREE.MeshStandardMaterial({ color:new THREE.Color(K.land[0]).lerp(new THREE.Color(K.land[1]),0.5).multiplyScalar(0.85), roughness:1 }));
  far.position.set(0, waterY+K.lift-0.05, TZ);   // 与 meshHeight 的压平高度 flat 对齐（flat-0.02）
  m.add(far);
  return m;
}

/** 按条件撒点：在大范围内随机取样，离水越近越密 */
function scatter(/** @type {any} */ rng, /** @type {any} */ H, /** @type {number} */ waterY, /** @type {number} */ n, /** @type {(h:number,d:number)=>boolean} */ ok, /** @type {number} */ falloff=3, /** @type {number} 镜头前的近岸丢掉多少 */ clear=0.92){
  const out=[];
  for(let tries=0; out.length<n && tries<n*30; tries++){
    const x=rrange(rng,-8.6,8.6), z=rrange(rng,-6.2,7.5), h=H(x,z);
    const d=Math.hypot(Math.max(Math.abs(x)-2.3,0), Math.max(Math.abs(z)-0.9,0));
    if(d<0.05 || !ok(h,d) || (z>1.25 && Math.abs(x)<4.2 && rng()<clear)) continue;   // 镜头前的近岸基本留空，不挡视线
    if(rng()>Math.exp(-d/falloff)) continue;
    out.push({ x, z, h, d });
  }
  return out;
}

function swayInstances(/** @type {any} */ geo, /** @type {any[]} */ pts, /** @type {any} */ rng, /** @type {any} */ scale, /** @type {number} */ sink=0.01){
  const mesh=new THREE.InstancedMesh(geo, bladeMat(), pts.length);
  mesh.customDepthMaterial=bladeDepth();
  mesh.userData.sharedMat=true;
  mesh.frustumCulled=false;
  const ph=new Float32Array(pts.length), m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), v=new THREE.Vector3(), up=new THREE.Vector3(0,1,0), c=new THREE.Color();
  pts.forEach((pt,i)=>{
    const k=rrange(rng,scale[0],scale[1]);
    q.setFromAxisAngle(up, rng()*6.283);
    mesh.setMatrixAt(i, m.compose(v.set(pt.x,pt.h-sink,pt.z), q, s.set(k,k*rrange(rng,0.85,1.2),k)));
    const t=rrange(rng,0.82,1.1); mesh.setColorAt(i, c.setRGB(t*rrange(rng,0.95,1.08),t,t*0.95));
    ph[i]=rng()*6.283;
  });
  geo.setAttribute('aPhase', new THREE.InstancedBufferAttribute(ph,1));
  mesh.userData.shellFull=pts.length;
  return mesh;
}

/** 按画质档减外壳实例（草/芦苇/卵石/浮叶/成组岸石）。地形网格不动。
 * @param {THREE.Object3D|null|undefined} root @param {number} level */
export function applyShellDensity(root, level){
  if(!root) return;
  root.traverse((/** @type {any} */ o)=>{
    const full=o.userData?.shellFull;
    if(o.isInstancedMesh && full) o.count=shellCount(full, level);
    const rock=o.userData?.shellRock;
    if(rock) o.visible=rock.i<shellCount(rock.n, level);
  });
}

/** 大户外池塘：不规则岸线 + 石缘 + 碗形底 + 四周地面。鱼的矩形内腔由 volume 决定，这里只负责看得到的地形。
 * @param {number} waterY */
function buildOutdoor(waterY){
  const rng=makeRng(71);
  const rawHeight=(/** @type {number} */ x, /** @type {number} */ z)=>{
    const h=waterY+terrainHeight(x, z)+relief(x,z)*sstep(0.85,0.38,pondD(x,z));
    return Number.isFinite(h) ? h : waterY-0.2;
  };
  const group=new THREE.Group();
  const TW=42, TD=34, flat=waterY+0.42;
  const g=new THREE.PlaneGeometry(TW, TD, 192, 144).rotateX(-Math.PI/2);
  concentrateGrid(g,0.54);
  const p=g.attributes.position, col=new Float32Array(p.count*3);
  const mud0=new THREE.Color(0x6d6248), mud1=new THREE.Color(0x4a4334);
  const stone=new THREE.Color(0x8a8478), grass0=new THREE.Color(0x555f36), grass1=new THREE.Color(0x8b9051), dry=new THREE.Color(0x9e8158);
  const meadow=new THREE.Color(0xa8a35e), lush=new THREE.Color(0x354e2a);
  const c=new THREE.Color();
  const hMesh=(/** @type {number} */ x, /** @type {number} */ z)=>{
    const edge=clamp(Math.min(TW/2-Math.abs(x), TD/2-Math.abs(z))/2.4, 0, 1);
    const h=rawHeight(x, z);
    const e=edge*edge*(3-2*edge);                 // 只在网格最外圈压平，碗底和岸线不动
    return flat+(h-flat)*e;
  };
  for(let i=0;i<p.count;i++){
    const x=p.getX(i), z=p.getZ(i), h=hMesh(x, z), d=pondD(x, z);
    p.setY(i, h);
    const n=fbm3(x*0.35, 2, z*0.35, 3);
    if(d<0.9) c.copy(mud0).lerp(mud1, n).multiplyScalar(0.72+0.28*(1-Math.min(1, (waterY-h)*0.35)));
    else if(d<1.08) c.copy(mud1).lerp(stone, sstep(0.9, 1.08, d));
    else{
      // 草地分三层颜色：大尺度的深浅斑块（阴湿的浓绿 ↔ 向阳的黄绿）、中尺度的枯黄草窝、细碎的明暗斑点；
      // 贴岸一圈更湿更深（水汽滋养的浓绿），原来单一的亮绿一整片平铺像块地毯
      const macro=fbm3(x*0.09, 7.3, z*0.09, 3), fine=fbm3(x*1.7, 3.1, z*1.7, 2);
      c.copy(grass0).lerp(grass1, n).lerp(meadow, sstep(0.45, 0.8, macro)*0.7).lerp(lush, sstep(0.55, 0.3, macro)*0.6);
      c.lerp(dry, Math.max(0, n*1.4-0.85)).multiplyScalar(0.9+0.2*fine);
      c.lerp(lush, (1-sstep(1.08, 1.5, d))*0.55);
    }
    col[i*3]=c.r; col[i*3+1]=c.g; col[i*3+2]=c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const mat=new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.96, metalness:0 });
  injectCaustics(mat, 0.45, 'outdoor');
  injectBedMaterial(mat,'outdoor');
  const grid=createBed(g,'outdoor'), bed=grid.sample;
  injectWet(mat, 'outdoor');
  const mesh=new THREE.Mesh(g, mat);
  mesh.receiveShadow=true;
  // 远景地面：近处受得到太阳，用草地本色；越远越照不到（太阳光锥有限），只剩天光，底色渐渐提亮偏暖，接上近处草地
  const farGeo=new THREE.RingGeometry(16, 90, 48, 6).rotateX(-Math.PI/2);
  const fp=farGeo.attributes.position, fc=new Float32Array(fp.count*3), near0=new THREE.Color(0x8b8a52).multiplyScalar(0.85), far0=new THREE.Color(1.5, 1.2, 0.36);
  for(let i=0;i<fp.count;i++) c.copy(near0).lerp(far0, sstep(24, 42, Math.hypot(fp.getX(i), fp.getZ(i)))).toArray(fc, i*3);
  farGeo.setAttribute('color', new THREE.BufferAttribute(fc, 3));
  const far=new THREE.Mesh(farGeo, new THREE.MeshStandardMaterial({ vertexColors:true, roughness:1, envMapIntensity:0.35 }));
  far.position.y=flat-0.02;
  far.receiveShadow=true;
  mesh.add(far);
  group.add(mesh);

  const rockMat=new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.9 });
  injectCaustics(rockMat, 0.4, 'orock');
  injectSurfaceDetail(rockMat, { freq:12, k:0.4, ao:0.3, key:'orockdet' });
  wetStone(rockMat, 'orock');
  const rockN=20;
  for(let k=0;k<3;k++){
    const geo=makeRockGeo(0.46, 800+k*91, 'river');
    const im=new THREE.InstancedMesh(geo, rockMat, rockN);
    const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), v=new THREE.Vector3(), up=new THREE.Vector3(0,1,0);
    for(let i=0;i<rockN;i++){
      // 三种石形交错排一圈，再按低频噪声收放：石岬和几处岸段叠成堆，别处只剩零星几块，露出草坡入水
      const a0=(k*rockN+i)/(rockN*3)*Math.PI*2, cape=Math.exp(-((((a0-5.08+9.425)%6.283-3.1416)/0.34)**2));
      const a=a0+0.16*Math.sin(a0*5+1.3)+0.07*Math.sin(a0*11+0.4)+rrange(rng, -0.06, 0.06);
      const heap=Math.max(cape, vnoise(a0*2.1+3, 0.7)), second=rng()<heap*0.45;
      const [x, z]=edgePoint(a, second ? rrange(rng, 1.1, 1.19) : rrange(rng, 1.03, 1.1)-cape*0.04);
      const sc=rrange(rng, 0.55, 0.9)+heap*rrange(rng, 0.35, z>3 ? 0.6 : 1.05)+cape*0.45;   // 近岸的石头离镜头近，别长太大
      q.setFromAxisAngle(up, rng()*6.283);
      im.setMatrixAt(i, m.compose(v.set(x, bed(x, z)-sc*0.025, z), q, s.set(sc, sc*rrange(rng, 0.58, 0.92), sc*rrange(rng, 0.8, 1.15))));
    }
    im.castShadow=im.receiveShadow=true;
    im.userData.shellFull=rockN;
    group.add(im);
  }

  group.add(createFarTrees({ seed:19, n:150, r:[16.5,27], height:[3.6,6.4], arc:[-Math.PI*1.12,Math.PI*0.12], ground:(x,z)=>Math.abs(x)<TW/2 && Math.abs(z)<TD/2 ? bed(x,z) : flat-0.02 }));

  // 水下卵石（岸线以内），一网格实例化
  {
    const pts=[];
    for(let tries=0; pts.length<220 && tries<4000; tries++){
      const x=rrange(rng, -9, 9), z=rrange(rng, -6.5, 6.5), d=pondD(x, z);
      if(d<0.72 || d>0.97) continue;
      pts.push({ x, z, h:bed(x, z) });
    }
    const pebMat=new THREE.MeshStandardMaterial({ roughness:0.72 });
    injectCaustics(pebMat, 0.36, 'pebble');
    injectSurfaceDetail(pebMat, { freq:32, k:0.14, ao:0.12, key:'shorePebble' });
    wetStone(pebMat, 'opeb');
    const im=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), pebMat, pts.length);
    const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), v=new THREE.Vector3(), e=new THREE.Euler(), c=new THREE.Color();
    const pal=[0x9a958a, 0x7d776c, 0xb4ab98, 0x6a645b];
    pts.forEach((pt, i)=>{
      const sc=rrange(rng, 0.025, 0.07);
      q.setFromEuler(e.set(rrange(rng, -0.3, 0.3), rng()*6.283, rrange(rng, -0.3, 0.3)));
      im.setMatrixAt(i, m.compose(v.set(pt.x, pt.h+sc*0.2, pt.z), q, s.set(sc*rrange(rng, 1, 1.4), sc*0.55, sc)));
      im.setColorAt(i, c.setHex(pal[i%pal.length]).multiplyScalar(rrange(rng, 0.42, 0.75)));
    });
    im.receiveShadow=true;
    im.userData.shellFull=pts.length;
    group.add(im);
  }

  const grassPts=[];
  for(let tries=0; grassPts.length<1900 && tries<16000; tries++){
    const x=rrange(rng, -16, 16), z=rrange(rng, -13, 13), d=pondD(x, z), h=bed(x, z);
    if(d<1.06 || h<waterY+0.02) continue;
    if(z>5 && Math.abs(x)<6 && rng()<0.45) continue;     // 镜头这一侧少挡视线
    if(vnoise(x*0.55+4, z*0.55)<0.42+0.2*rng() && d>1.16) continue;      // 成片聚散，不均匀撒
    grassPts.push({ x, z, h, d });
  }
  const grassGeo=ribbons(rng, { n:5, len:[0.16, 0.34], width:0.016, twist:0.3, spread:0.05,
    colors:[[0x3d5e22, 0x86a848], [0x4a6a28, 0x9ab85a]], segs:4, cols:1 });
  if(grassPts.length) group.add(swayInstances(grassGeo, grassPts, rng, [0.75, 1.45]));

  const reedPts=[];
  for(let tries=0; reedPts.length<70 && tries<2000; tries++){
    const a=rng()*Math.PI*2, [x, z]=edgePoint(a, rrange(rng, 0.9, 1.06)), h=bed(x, z);
    if(h<waterY-0.25 || h>waterY+0.18) continue;
    if(z>3.5 && Math.abs(x)<4) continue;
    reedPts.push({ x, z, h, d:pondD(x, z) });
  }
  if(reedPts.length) group.add(swayInstances(reedGeo(rng, true), reedPts, rng, [0.7, 1.15], 0.02));

  const padPts=[];
  for(let tries=0; padPts.length<18 && tries<800; tries++){
    const x=rrange(rng, -6, 6), z=rrange(rng, -4, 3), d=pondD(x, z);
    if(d<0.45 || d>0.82) continue;
    padPts.push({ x, z });
  }
  if(padPts.length){
    const pad=padGeo();
    const padMat=padMaterial('outPad');
    const im=new THREE.InstancedMesh(pad, padMat, padPts.length);
    const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), v=new THREE.Vector3(), up=new THREE.Vector3(0,1,0), c=new THREE.Color();
    padPts.forEach((pt, i)=>{
      const sc=rrange(rng, 0.16, 0.32);
      q.setFromAxisAngle(up, rng()*6.283);
      im.setMatrixAt(i, m.compose(v.set(pt.x, waterY+0.004, pt.z), q, s.setScalar(sc)));
      im.setColorAt(i, c.setHex(rng()<0.3 ? 0x7a5a2e : 0x3f6a2a).multiplyScalar(rrange(rng, 0.85, 1.12)));
    });
    im.receiveShadow=true;
    im.userData.shellFull=padPts.length;
    group.add(im);
  }

  // 半宽给 tank.setShell 放大水面。网格半宽 ≈ water.x * (几何宽 / TANK.W)，略放大才盖住最凸的岸线
  group.userData.water={ x:13, z:9.6 };
  group.userData.depth=bakeDepth(bed, waterY, group.userData.water);
  group.userData.bed=grid;
  return group;
}

/** 构建自然水域外壳 @param {string} kind @param {{W:number,D:number,glass:number}} dims */
/** @param {string} kind @param {any} dims @param {any} opts */
export function buildNaturalShell(kind, dims, { waterY }){
  if(kind==='outdoor') return buildOutdoor(waterY);
  const K=(/** @type {any} */ (KINDS))[kind] ?? KINDS.pond, rng=makeRng(K.seed);
  const group=new THREE.Group();
  const ground=terrain(kind,K,heightField(K,dims,waterY,kind),waterY);
  group.add(ground);
  group.userData.bed=ground.userData.bed;
  const H=group.userData.bed.sample;

  // 草丛：岸上
  const grassGeo=ribbons(rng, { n:6, len:[0.12,0.3], width:0.014, twist:0.35, spread:0.04,
    colors:[[0x3d5e22,0x86a848],[0x4a6a28,0x9ab85a],[0x5a6a30,0xb0a868]], segs:5, cols:1 });   // 成片岸草：低面数
  group.add(swayInstances(grassGeo, scatter(rng, H, waterY, K.grass, (/** @type {number} */ h)=>h>waterY+0.03, 3.5, kind==='pond' ? 0.6 : 0.92), rng, [0.7,1.5]));
  // 芦苇香蒲：水线附近（一半站在浅水里）
  if(K.reeds) group.add(swayInstances(reedGeo(rng, true), scatter(rng, H, waterY, K.reeds, (h,d)=>d<1.6 && h>waterY-0.16 && h<waterY+0.12, 2), rng, [0.55,0.95], 0.02));

  // 岸石：水线上下的大石块
  const rockMat=new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.9 });
  injectCaustics(rockMat, 0.55, 'rock');
  injectSurfaceDetail(rockMat, { freq:14, k:0.45, ao:0.35, key:'rockdet' });
  wetStone(rockMat, 'rock');
  const rockPts=scatter(rng, H, waterY, K.rocks, (h)=>h>waterY-0.35 && h<waterY+0.35, 1.6);
  // 溪流：滩头压两堆露出水面的石头，干石 → 湿石 → 水下一路连着
  if(kind==='stream') for(const [x,z] of [[0.55,-1.3],[0.95,-1.18],[1.5,-1.22],[2.0,-1.5],[-0.75,1.42],[-1.2,1.3],[-1.75,1.18],[-2.3,1.45]]) rockPts.unshift({ x, z, h:H(x,z), d:0.5 });
  rockPts.forEach((pt,i)=>{
    const r=rrange(rng,0.22,0.5), g=makeRockGeo(r, Math.floor(rng()*1e6), 'river');
    g.scale(1, rrange(rng,0.55,0.85), rrange(rng,0.8,1.1));
    const m=new THREE.Mesh(g, rockMat);
    m.position.set(pt.x, pt.h-r*0.18, pt.z); m.rotation.y=rng()*6.283;
    m.castShadow=m.receiveShadow=true;
    m.userData.shellRock={ i, n:rockPts.length };
    group.add(m);
    if(kind!=='stream') return;
    // 露石绕流：只收四周确实有水的石头，量它与静水面的交线
    m.updateMatrixWorld(true);
    const w=waterlineOf(m, waterY);
    if(w && [[-1.3,0],[0,1.3],[0,-1.3]].some(([a,b])=>H(w.x+a*w.rx,w.z+b*w.rz)<waterY-0.08)) (group.userData.ripples??=[]).push({ i, n:rockPts.length, rock:w });
  });
  group.userData.flowing=kind==='stream';
  // 卵石：浅滩与水线
  {
    // 溪流的干滩也铺满卵石：从岸上一直铺进水里
    const pts=scatter(rng, H, waterY, K.pebbles, (h)=>h<waterY+(kind==='stream'?0.2:0.1), kind==='stream'?1.6:1.2, kind==='stream'?0.35:0.92)
      .filter(({x,z})=>Math.hypot(H(x+0.04,z)-H(x-0.04,z),H(x,z+0.04)-H(x,z-0.04))<0.08*0.85);
    const pebMat=new THREE.MeshStandardMaterial({ roughness:0.7 });
    injectCaustics(pebMat, 0.36, 'pebble');
    injectSurfaceDetail(pebMat, { freq:32, k:0.14, ao:0.12, key:'shorePebble' });
    wetStone(pebMat, 'peb');
    const mesh=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1,1), pebMat, pts.length);
    const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), v=new THREE.Vector3(), e=new THREE.Euler(), c=new THREE.Color();
    const pal=[0x9a958a,0x7d776c,0xb4ab98,0x6a645b,0xa38f72];
    pts.forEach((pt,i)=>{
      const k=kind==='stream' ? 0.011+0.07*rng()**4 : 0.014+0.042*rng()**1.6;     // 溪流多是碎砾，偶有大卵石
      q.setFromEuler(e.set(rrange(rng,-0.3,0.3), rng()*6.283, rrange(rng,-0.3,0.3)));
      mesh.setMatrixAt(i, m.compose(v.set(pt.x,pt.h+k*0.10,pt.z), q, s.set(k*rrange(rng,1,1.5),k*rrange(rng,0.45,0.7),k)));
      mesh.setColorAt(i, c.setHex(pal[Math.floor(rng()*pal.length)]).multiplyScalar(rrange(rng,0.33,0.72)));
    });
    mesh.receiveShadow=true; mesh.castShadow=true;
    mesh.userData.shellFull=pts.length;
    group.userData.fitPebbles=()=>{
      const a=mesh.instanceMatrix.array;
      pts.forEach((pt,i)=>{
        const y=H(pt.x,pt.z);
        a[16*i+13]+=y-pt.h;
        pt.h=y;
      });
      mesh.instanceMatrix.needsUpdate=true;
      mesh.boundingSphere=null;
    };
    group.add(mesh);
  }
  // 浮叶：浅滩水面上零星的睡莲叶（矩形外，不挡鱼）
  if(K.pads){
    const pts=scatter(rng, H, waterY, K.pads, (h,d)=>h<waterY-0.12 && d>0.15, 1.5);
    const pad=padGeo();
    const padMat=padMaterial('shorePad');
    const mesh=new THREE.InstancedMesh(pad, padMat, pts.length);
    const m=new THREE.Matrix4(), q=new THREE.Quaternion(), s=new THREE.Vector3(), v=new THREE.Vector3(), up=new THREE.Vector3(0,1,0), c=new THREE.Color();
    mesh.userData.shellFull=pts.length;
    pts.forEach((pt,i)=>{
      const k=rrange(rng,0.055,0.115);
      q.setFromAxisAngle(up, rng()*6.283);
      mesh.setMatrixAt(i, m.compose(v.set(pt.x,waterY+0.004,pt.z), q, s.setScalar(k)));
      mesh.setColorAt(i, c.setHex(rng()<0.25 ? 0x667137 : 0x3f6a2a).multiplyScalar(rrange(rng,0.85,1.15)));
    });
    mesh.receiveShadow=true;
    group.add(mesh);
  }
  // 远林挡住草场直接切到天际的那道线，低机位的水面也有树影可倒映
  group.add(createFarTrees({ seed:K.seed, n:105, r:[9,16], cz:TZ, height:[2.2,3.7], arc:[-Math.PI*1.15,Math.PI*0.15],
    ground:(x,z)=>Math.abs(x)<TW/2 && Math.abs(z-TZ)<TD/2 ? H(x,z) : waterY+K.lift-0.05 }));
  // 水面需要铺开的半宽（tank.setShell 读取）：河道一直铺到地形边缘
  const bend=K.channel ? 0.56 : 0;
  group.userData.water={ x:K.channel ? 9 : dims.W, z:dims.D/2+Math.max(WATER_EXTEND, K.shore[1]*K.beach+bend+0.2) };
  group.userData.depth=bakeDepth(H, waterY, group.userData.water);   // tank.setShell 接到水面，换壳时释放
  return group;
}
