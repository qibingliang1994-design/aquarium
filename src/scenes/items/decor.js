// @ts-check
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, rrange, vnoise } from '../../utils.js';
import { injectCaustics } from '../../scene/caustics.js';
import { shared, castAll, injectSurfaceDetail, UP } from './common.js';
import { injectSurfaceTex, injectUvTex, injectVeins, injectWetLine } from './surface-tex.js';
import { makeRockGeo } from './natural-geo.js';
import { cragGeo } from './stone-geo.js';
import { reefArchGeo } from './reef-arch-geo.js';
import { woodTube, growLimb, forkOf, exitOf } from './wood-geo.js';
import { fuseLimbs } from './wood-fuse.js';
import { addMossShells } from './moss-shell.js';

/* ================================================================
 * 硬景：圆石 / 立石（青龙石）/ 活石 / 沉木 / 苔球 / 气石
 * 每个构建函数返回 { object, obstacles }，坐标都是物件局部坐标（原点 = 沙面）
 * ================================================================ */

const rockMat = () => shared('mat:rock', ()=>{
  const m=new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.65, metalness:0});
  injectCaustics(m, 0.55, 'rock');
  injectSurfaceDetail(m, { freq:14, k:0.3, ao:0.35, key:'rockdet' });
  // 河石照片（Poly Haven dark_rock_02，CC0）：细颗粒、浅裂纹与风化斑；原图很暗（线性均值约 0.03），增益拉回原本的灰调
  injectSurfaceTex(m, { name:'r_dark', scale:2.8, k:1.3, gain:12.0, key:'riverrock', stoneMid:0.41 });
  return m;
});
// 照片级 PBR（素材来自 aquarium-editor，MIT）：三平面贴到程序化几何上，加载完成前保持程序化外观
const seiryuMat = () => shared('mat:rockSeiryu', ()=>{
  const m=new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.59, metalness:0});
  injectCaustics(m, 0.55, 'rock');
  injectSurfaceDetail(m, { freq:14, k:0.3, ao:0.3, key:'rockdet' });
  injectSurfaceTex(m, { name:'r_seiryu', scale:3.0, k:1.2, gain:1.9, key:'seiryu', stoneMid:0.40 });   // 青龙石灰蓝底
  injectVeins(m, { k:0.56, w:0.9 });      // 白筋让位给断面：细一点、淡一点，不盖过石面转折
  return m;
});
const lavaMat = () => shared('mat:rockLava', ()=>{
  const m=new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.82, metalness:0});
  injectCaustics(m, 0.55, 'rock');
  injectSurfaceDetail(m, { freq:14, k:0.3, ao:0.3, key:'rockdet' });
  injectSurfaceTex(m, { name:'r_lava', scale:2.55, k:0.84, gain:2.5, key:'lava', stoneMid:0.16 });       // 火山岩多孔红褐
  return m;
});

/** 圆石（河石 / 龙骨石）：基准半径 0.2，物件缩放决定大小 */
export function buildRock(/** @type {any} */ rng, /** @type {number} */ seed){
  const r=0.2, g=makeRockGeo(r, seed, 'river');
  g.scale(rrange(rng,0.95,1.25), rrange(rng,0.75,0.95), rrange(rng,0.9,1.15));
  g.translate(0, r*0.24, 0);
  const mesh=castAll(new THREE.Mesh(g, rockMat()));
  return { object:mesh, obstacles:[{ c:new THREE.Vector3(0,r*0.45,0), r:r*0.95 }] };
}

/** 立石（青龙石）：竖长、带竖向沟槽与白色石脉，石庭/山景的主石 */
export function buildRockTall(/** @type {any} */ rng, /** @type {number} */ seed){
  const r=0.14, sx=rrange(rng,0.86,1.1), sy=rrange(rng,2.5,3.05), sz=rrange(rng,0.8,1.04);
  // 岩峰几何：真平面、真棱，竖裂与层裂把主石分成错开的岩块
  const g=cragGeo(seed+31, { w:r*1.12, h:r*sy*1.12, tint:SEIRYU, taper:rrange(makeRng(seed+5),0.25,0.5), detail:17 });
  g.scale(sx, 1, sz); g.translate(0, -r*0.78, 0);
  const lean=rrange(rng,-0.44,0.44);
  g.rotateZ(lean);
  g.translate(0, r*0.6, 0);
  const mesh=castAll(new THREE.Mesh(g, seiryuMat()));
  const obstacles=[0.04,0.22].map((y,i)=>({
    c:new THREE.Vector3(-Math.sin(lean)*y, Math.cos(lean)*y+r*0.6, 0), r:i ? 0.11 : 0.13,
  }));
  return { object:mesh, obstacles };
}

const SEIRYU={ base:0x8b8983, dark:0x3a3a37, light:0xb6b4ac };   // 照片贴图本身偏蓝，底色取暖灰压回青灰
/** 卧石（青龙石）：低阔、斜埋进砂里的岩块，层面断口朝上，给主石当陪衬与石脚 */
export function buildRockLow(/** @type {any} */ rng, /** @type {number} */ seed){
  const w=rrange(rng,0.17,0.2), h=rrange(rng,0.2,0.27), lean=rrange(rng,0.2,0.42)*(rng()<0.5 ? -1 : 1);
  const a=cragGeo(seed+53, { w, h, tint:SEIRYU, taper:rrange(rng,0.2,0.45), detail:13 });
  a.scale(1.35, 1, 0.9); a.rotateZ(lean); a.translate(0, -0.035, 0);
  const b=cragGeo(seed+91, { w:w*0.5, h:h*0.5, tint:SEIRYU, taper:0.3, detail:8 }), sx=Math.sign(lean);
  b.scale(1.3, 1, 1); b.rotateZ(lean*0.6); b.translate(sx*w*1.15, -0.02, rrange(rng,-0.05,0.09));
  const g=mergeGeometries([a, b], false);
  if(!g) throw new Error('buildRockLow: merge failed');
  a.dispose(); b.dispose();
  return { object:castAll(new THREE.Mesh(g, seiryuMat())), obstacles:[{ c:new THREE.Vector3(0, h*0.35, 0), r:w*0.95 }] };
}

/** 活石：同一组里有低平的裙礁和托起珊瑚的高礁。 */
export function buildLiveRock(/** @type {any} */ rng, /** @type {number} */ seed){
  const r=0.22, g=makeRockGeo(r, seed+77, 'live');
  const width=rrange(rng,1.1,1.4), height=rrange(rng,0.65,1.95);
  g.scale(width, height, rrange(rng,0.9,1.15));
  g.translate(0, r*height*0.24, 0);
  const mesh=castAll(new THREE.Mesh(g, lavaMat()));
  return { object:mesh, obstacles:[{ c:new THREE.Vector3(0,r*height*0.42,0), r:r*1.1 }] };
}

/** 礁拱：两柱一顶，中间的洞鱼能穿过去（几何见 reef-arch-geo.js），与活石同材质 */
export function buildReefArch(/** @type {any} */ _rng, /** @type {number} */ seed){
  const { geometry, obstacles, gap }=reefArchGeo(seed);
  return { object:castAll(new THREE.Mesh(geometry, lavaMat())), obstacles, passages:[{ c:gap.c, w:gap.w, h:gap.h, len:0.18 }] };
}

/** 沉木材质（沉木拱 / 红沉木枝 / 灰沉木枝共用，一个批次画完）：几何自带顺枝条的 UV，漂木照片的木纹顺着枝条走；
 *  残留的树皮片按顶点属性 aBark 换成树皮照片；色相走顶点色（红沉木栗红褐、灰沉木灰褐）。
 *  照片：漂木 = w_drift，树皮 = Poly Haven bark_brown_02（b_log） */
export const woodMat = () => shared('mat:wood', ()=>{
  const m=new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.64, metalness:0});
  injectCaustics(m, 0.4, 'wood');
  injectSurfaceDetail(m, { freq:6, k:0.07, ao:0.23, key:'wooddet' });     // 只留低频的明暗斑驳，打散照片的重复
  injectUvTex(m, { name:'w_drift', k:1.3, gain:2.0, key:'woodUv', bark:{ name:'b_log', scale:2, k:2.2, gain:3.0 } });
  injectWetLine(m);                                                  // 倒木露出水面的一段：沿水线一圈湿痕
  return m;
});

const WOOD_TINT={ base:0x5d412c, dark:0x22160d, light:0x9c8670 };
/** 沉木拱的侧枝（growLimb 参数；拱顶本身就高，不限高） @type {import('./wood-geo.js').TreeOpts} */
const ARCH_TWIG={ tint:WOOD_TINT, spread:[0.4,0.6], kids:[0,2], curl:0.16, top:1.3, tipK:0.1, brk:0.3, stub:[0.35,0.6],
  twigs:0.5, density:2.4, oval:0.16, ridgeK:0.06 };

/** 沉木：渐细的主干拱 + 主侧枝 + 随机细枝 + 根部扎沙；原经典布局中位于 (0,-0.57)，坐标已减去该处沙面 */
export function buildWood(/** @type {any} */ rng, /** @type {number} */ seed){
  const mossMat=shared('mat:woodMoss', ()=>{
    const m=new THREE.MeshStandardMaterial({color:0x49642d, roughness:0.78});
    injectCaustics(m, 0.38, 'woodMoss');
    injectSurfaceDetail(m, { freq:105, k:0.18, ao:0.31, key:'woodMossDet' });
    return m;
  });
  const V=(/** @type {number} */ x,/** @type {number} */ y,/** @type {number} */ z)=>new THREE.Vector3(x, y-0.3, z+0.57);
  const curve=new THREE.CatmullRomCurve3([V(-0.74,0.27,-0.54), V(-0.62,0.52,-0.57), V(-0.38,0.82,-0.6), V(0,1.0,-0.58),
    V(0.42,0.78,-0.6), V(0.66,0.42,-0.55), V(0.76,0.26,-0.53)]);
  const len=curve.getLength();
  /** @type {THREE.BufferGeometry[]} */ const geos=[];
  /** @type {import('./wood-geo.js').Limb[]} */ const trace=[];
  const shape={ flute:0.45, oval:0.22, ridgeK:0.10 };
  const twigOpts={ ...ARCH_TWIG, ...shape, kink:0.25, trace };
  /** @type {{t:number, r:number, w:number}[]} */ const forks=[];
  const mainR=(/** @type {number} */ t)=>0.034+0.032*(1-t)+0.05*Math.max(0,1-t/0.07)**2+0.02*Math.max(0,(t-0.94)/0.06)**2;
  // 侧枝：从主干轴心长出（埋着的一段收细、出主干处鼓起颈圈），按持续转向弯出去；主侧枝再分一级杈，有的折断成短桩
  const twig=(/** @type {number} */ t0, /** @type {THREE.Vector3} */ dir, /** @type {number} */ l, /** @type {number} */ r0, /** @type {number} */ depth)=>{
    const rp=mainR(t0), ang=curve.getTangentAt(t0).angleTo(dir);
    forks.push(forkOf(t0, r0, rp));
    growLimb(rng, seed, twigOpts, geos, curve.getPointAt(t0), dir, l, r0, depth, false, exitOf(rp, Math.min(ang, Math.PI-ang)));
  };
  twig(0.36, new THREE.Vector3(-0.45,0.9,-0.05), 0.48, 0.026, 1);
  const n=2+Math.floor(rng()*2);
  for(let i=0;i<n;i++){
    const t=rrange(rng,0.45,0.85);
    twig(t, new THREE.Vector3(rrange(rng,-0.3,0.6), 1, rrange(rng,-0.3,0.3)), rrange(rng,0.18,0.32), 0.012, 0);
  }
  // 主干：左端是粗根（喇叭口扎进沙里），向右逐渐变细；纵向裂缝、树瘤，两头埋沙处是劈裂断口
  geos.push(woodTube(curve, mainR, { ...shape, segs:Math.round(len*40), radial:16, seed, tint:WOOD_TINT, ridges:5, furrows:2,
    cracks:1, knots:2, end:'break', start:'break', forks }));
  trace.push({ curve, rad:mainR });
  // 根须：粗端向两侧扎进沙里
  for(const dz of [-1,1]){
    const a=curve.getPointAt(0.02);
    const pts=[a.clone(), a.clone().add(new THREE.Vector3(-0.08,-0.06,dz*0.08)), a.clone().add(new THREE.Vector3(-0.14,-0.11,dz*0.16))];
    const root=new THREE.CatmullRomCurve3(pts), rad=(/** @type {number} */ t)=>0.024*(1-t*0.6);
    geos.push(woodTube(root, rad, { ...shape, segs:8, radial:8, seed:seed+20+dz, tint:WOOD_TINT, ridges:2, knots:0, end:'break', pinch:0.3, flareAt:0.03 }));
    trace.push({ curve:root, rad });
  }
  fuseLimbs(geos, trace);
  const group=new THREE.Group();
  const merged=mergeGeometries(geos, false);
  for(const g of geos) g.dispose();
  if(merged) group.add(new THREE.Mesh(merged, woodMat()));
  // 苔藓压成薄片，嵌进主干上方的木脊
  const ts=[0.2,0.34,0.5,0.63];
  const moss=new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.32,1), mossMat, ts.length);
  const mm=new THREE.Matrix4(), mq=new THREE.Quaternion(), ms=new THREE.Vector3(), mp=new THREE.Vector3();
  ts.forEach((t,i)=>{
    mp.copy(curve.getPointAt(t)); mp.y+=mainR(t)*0.72;
    mp.x+=rrange(rng,-0.04,0.04); mp.z+=rrange(rng,-0.015,0.015);
    const s=rrange(rng,0.03,0.05);
    ms.set(s*2.3,s*0.20,s*1.65);
    mq.setFromAxisAngle(UP, rng()*6.283);
    moss.setMatrixAt(i, mm.compose(mp,mq,ms));
  });
  group.add(moss);
  castAll(group);
  return { object:group, obstacles:[0.25,0.5,0.75].map(t=>({ c:curve.getPointAt(t), r:0.13 })) };
}

/** 苔球：毛茸茸的绿色小球，半埋在沙里 */
export function buildMossBall(/** @type {any} */ rng, /** @type {number} */ seed){
  const make=()=>{
    const m=new THREE.MeshStandardMaterial({vertexColors:true, roughness:1});
    injectCaustics(m, 0.45, 'moss');
    return m;
  };
  const mat=shared('mat:moss', make);
  // 位移前先焊接同一点，避免相邻三角形各自抖动，绒毛壳层也沿共用的平滑法线生长。
  const r=0.075, base=new THREE.IcosahedronGeometry(r,4), o=(seed%577)*0.53;
  const g=mergeVertices(base.deleteAttribute('uv').deleteAttribute('normal'));
  const p=g.attributes.position, v=new THREE.Vector3(), col=new Float32Array(p.count*3);
  const c1=new THREE.Color(0x1f3818), c2=new THREE.Color(0x4f7030), tmp=new THREE.Color();
  for(let i=0;i<p.count;i++){
    v.set(p.getX(i),p.getY(i),p.getZ(i));
    const fuzz=vnoise(v.x*90+o, v.y*90+v.z*70)*0.5+vnoise(v.x*30+o, v.z*30+v.y*20)*0.5;
    v.multiplyScalar(1+(fuzz-0.5)*0.16+rng()*0.03);
    v.y*=0.88;
    p.setXYZ(i,v.x,v.y,v.z);
    tmp.copy(c1).lerp(c2, fuzz*0.8+Math.max(0,v.y/r)*0.3);
    col[i*3]=tmp.r; col[i*3+1]=tmp.g; col[i*3+2]=tmp.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col,3));
  g.computeVertexNormals();
  g.translate(0, r*0.62, 0);
  const mesh=castAll(new THREE.Mesh(g, mat));
  // 绒毛壳层：外推 8 mm 量级（球半径 0.075），每格约半径的 1/16
  addMossShells(mesh, 'mossBall', make, { len:0.009, freq:16/r });
  return { object:mesh, obstacles:[{ c:new THREE.Vector3(0,r*0.62,0), r:r }] };
}

/** 气石 + 气管（气泡发射点由运行时取第一个气石的位置） */
export function buildAirstone(){
  const stoneMat=shared('mat:airstone', ()=>new THREE.MeshStandardMaterial({color:0x3a3f45, roughness:0.9}));
  const tubeMat=shared('mat:airtube', ()=>new THREE.MeshStandardMaterial({color:0x14181c, roughness:0.6}));
  const group=new THREE.Group();
  const stone=new THREE.Mesh(new THREE.CylinderGeometry(0.055,0.045,0.035,10), stoneMat);
  stone.position.y=0.02;
  group.add(stone);
  // 气管从侧壁接出，弯回底砂下，避免管口截在半水中。
  const tube=new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.035,0.021,0), new THREE.Vector3(-0.09,0.036,-0.01),
    new THREE.Vector3(-0.14,0.015,-0.02), new THREE.Vector3(-0.16,-0.12,-0.02),
  ]), 12, 0.009, 6), tubeMat);
  group.add(tube);
  return { object:group, obstacles:[] };
}
