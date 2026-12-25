// @ts-check
import * as THREE from 'three';
import { pathWeight } from './bed.js';
import { injectCaustics } from './caustics.js';

/* ================================================================
 * 沙面立体颗粒：在照片沙面上撒一层实例化小颗粒，打破"一张贴图"的平面感
 * 一次绘制（InstancedMesh，8 面八面体 + 平滑法线）。前沿（贴前玻璃、镜头最常看到的一带）加密，
 * 前沿最外一排压在侧裙顶边上，让沙面轮廓线也起伏；颗粒按优先级排序，画质降档时从后排先减。
 * 颗粒底部压暗（接触阴影），半埋进沙面；颜色取主题两色沙再逐粒抖动。
 * ================================================================ */

/** 每种底砂贴图对应的颗粒形态：r 半径区间，flat 纵向压扁，irr 不规则度，k 数量系数，jit 颜色抖动 */
const STYLES = {
  s_aquasoil:{ r:[0.0062,0.0088], flat:0.78, irr:0.1,  k:1,    jit:[0.52,1.12] },   // 水草泥：近乎等大的圆粒
  s_oiso:    { r:[0.006,0.0125],  flat:0.62, irr:0.35, k:0.8,  jit:[0.7,1.35] },   // 大磯砂：大小不一的扁圆碎石
  s_white:   { r:[0.0034,0.0055], flat:0.7,  irr:0.25, k:0.75, jit:[0.86,1.12] },  // 珊瑚白沙：细小碎粒
};
const BASE_N=13000, FRONT_N=7000;            // 全床均匀 + 前沿加密
const FRONT_BAND=0.34;                        // 前沿加密带深度（m）
const LOD=[1, 0.82, 0.64, 0.48, 0.34, 0.2, 0];   // 画质档 0..6 的保留比例，最低档不画

/**
 * @param {{ heightAt:(x:number,z:number)=>number, halfX:number, halfZ:number }} o
 */
export function createSandGrains({ heightAt, halfX, halfZ }){
  const N=BASE_N+FRONT_N;
  // 八面体（8 面）：颗粒只有 1~2 cm、又埋掉下三分之一，平滑法线下与二十面体看不出差别，三角形少 60%
  const geo=new THREE.OctahedronGeometry(1, 0);
  // 默认是非索引的平面法线：按位置合并后算平滑法线，小颗粒才显得圆润
  const pos=geo.attributes.position, uniq=/** @type {number[]} */ ([]), idx=/** @type {number[]} */ ([]);
  /** @type {Map<string, number>} */ const map=new Map();
  for(let i=0;i<pos.count;i++){
    const key=`${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    let j=map.get(key);
    if(j===undefined){ j=uniq.length/3; map.set(key,j); uniq.push(pos.getX(i),pos.getY(i),pos.getZ(i)); }
    idx.push(j);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(uniq,3));
  g.setIndex(idx);
  g.rotateX(0.95).rotateZ(0.62);                                    // 放倒：尖顶不朝上，否则近看是一床小金字塔
  g.computeVertexNormals();
  geo.dispose();

  const mat=new THREE.MeshStandardMaterial({ roughness:0.82, metalness:0 });
  injectCaustics(mat, 0.38, 'grain');
  const finish={ value:new THREE.Vector3() };   // 颗粒顶面亮度、湿润降粗糙度、矿物色差
  // 接触阴影：颗粒朝下的半边压暗，像半埋在沙里（接在焦散注入之后）
  const caustic=mat.onBeforeCompile;
  mat.onBeforeCompile=(/** @type {any} */ sh, /** @type {any} */ r)=>{
    caustic.call(mat, sh, r);
    sh.uniforms.uGrFinish=finish;
    sh.vertexShader='varying vec3 vGrN;\n'+sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vGrN = normal;`);
    sh.fragmentShader='varying vec3 vGrN;\nuniform vec3 uGrFinish;\n'+sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      {
        // 沿用逐粒配色作矿物明暗差。投影不足几个像素时收回额外反差和顶面高光。
        float detail=1.-smoothstep(0.32,1.05,length(fwidth(vGrN)));
        float up=smoothstep(-0.55,0.75,vGrN.y);
        float crown=smoothstep(0.08,0.84,vGrN.y)*detail;
        float tone=clamp((diffuseColor.g-0.24)*4.,-1.,1.);
        diffuseColor.rgb*=mix(0.38,uGrFinish.x,up)*(1.+uGrFinish.z*tone*detail);
        roughnessFactor=clamp(roughnessFactor-uGrFinish.y*crown*(1.+0.28*tone),0.5,1.);
      }`);
  };
  mat.customProgramCacheKey=()=>'sandgrain';

  const mesh=new THREE.InstancedMesh(g, mat, N);
  mesh.receiveShadow=true; mesh.castShadow=false;
  mesh.frustumCulled=false;
  mesh.name='sandGrains';

  // 位置与优先级按固定种子生成一次（主题切换只改大小 / 颜色，不重新撒）
  let s=0x2f6b1d;
  const rnd=()=>((s=Math.imul(s^(s>>>15), 0x2c1b3c6d)+0x6d2b79f5|0)>>>0)/4294967296;
  /** @type {{x:number,z:number,pri:number,a:number,b:number,c:number,rot:number,t:number,u:number}[]} */ const grains=[];
  for(let i=0;i<N;i++){
    const front=i>=BASE_N;
    let x=(rnd()*2-1)*halfX, z;
    if(!front) z=(rnd()*2-1)*halfZ;
    else if(i<BASE_N+700) z=halfZ-rnd()*0.012;               // 最外一排压在前沿顶边上
    else z=halfZ-Math.pow(rnd(),1.6)*FRONT_BAND;            // 越靠玻璃越密
    x=Math.max(-halfX, Math.min(halfX, x));
    grains.push({ x, z, pri:rnd()*(front ? 0.35 : 1), a:rnd(), b:rnd(), c:rnd(), rot:rnd()*6.283, t:rnd(), u:rnd() });
  }
  grains.sort((p,q)=>p.pri-q.pri);

  const m=new THREE.Matrix4(), q=new THREE.Quaternion(), e=new THREE.Euler(), sc=new THREE.Vector3(), p=new THREE.Vector3();
  const c1=new THREE.Color(), c2=new THREE.Color(), col=new THREE.Color();
  let level=0, keep=1;
  const pale=new THREE.Color(0xdac5a0);

  /** 主题切换：两色沙 + 底砂贴图名决定颗粒形态与颜色 @param {number} a @param {number} b @param {string} [tex] */
  function setStyle(a, b, tex, path=false){
    const st=/** @type {any} */ (STYLES)[tex ?? 's_oiso'] ?? STYLES.s_oiso;
    if(st===STYLES.s_white) finish.value.set(1.0,0.07,0);
    else if(st===STYLES.s_aquasoil) finish.value.set(1.03,0.19,0);
    else finish.value.set(1.1,0.24,0.18);
    c1.set(a); c2.set(b);
    for(let i=0;i<N;i++){
      const gr=grains[i];
      const r=st.r[0]+(st.r[1]-st.r[0])*gr.a;
      const ir=st.irr;
      sc.set(r*(1+ir*(gr.b-0.5)*2), r*st.flat*(1+ir*(gr.c-0.5)), r*(1-ir*(gr.b-0.5)*1.4));
      e.set((gr.c-0.5)*0.6*ir, gr.rot, (gr.t-0.5)*0.6*ir);
      p.set(gr.x, 0, gr.z);
      m.compose(p, q.setFromEuler(e), sc);
      mesh.setMatrixAt(i, m);
      const j=st.jit[0]+(st.jit[1]-st.jit[0])*gr.u;
      col.copy(c1).lerp(c2, gr.t).multiplyScalar(j);
      if(path) col.lerp(pale,pathWeight(gr.x,gr.z)*0.92);
      mesh.setColorAt(i, col);
    }
    fit();
    if(mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    keep=st.k; applyCount();                                  // 细沙 / 碎石颗粒少一些
  }
  function applyCount(){
    mesh.count=Math.round(N*keep*(LOD[level] ?? 0));   // 不动 visible：自然水域由 setShell 统一隐藏沙床
  }
  /** 画质档 0..6 @param {number} lv */
  function setLevel(lv){ level=Math.max(0, Math.min(LOD.length-1, lv|0)); applyCount(); }

  // 只重贴高度，保持颗粒的随机位置、配色、朝向与 LOD 顺序。
  function fit(){
    const a=mesh.instanceMatrix.array;
    for(let i=0;i<N;i++){
      const j=i*16;
      a[j+13]=heightAt(a[j+12],a[j+14])-0.35*a[j+5];
    }
    mesh.instanceMatrix.needsUpdate=true;
  }
  return { mesh, setStyle, setLevel, fit };
}
