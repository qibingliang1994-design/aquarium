// @ts-check
import * as THREE from 'three';
import { rrange, vnoise } from '../../utils.js';
import { injectCaustics } from '../../scene/caustics.js';
import { shared, injectSurfaceDetail } from './common.js';
import { injectSurfaceTex } from './surface-tex.js';

/* ================================================================
 * 化妆砂：ADA 岩组缸里在深色水草泥上铺出的一条浅色细砂（小径 / 河道的意象）
 * 一片不规则的长椭圆薄层，中间微微隆起、边缘压进水草泥。
 * 网格是极坐标环带（有内部顶点），摆放后由 scene-runtime 调 onGround 按沙面起伏贴合
 * 外圈逐粒散开：越靠外留下的砂粒越稀，落在深色底床上，没有一条裁切出来的边
 * ================================================================ */

const RINGS=10, SEG=72;
const sandMat=()=>shared('mat:sandPath', ()=>{
  const m=new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.96, metalness:0 });
  injectCaustics(m, 0.32, 'sandpath');
  injectSurfaceDetail(m, { freq:70, k:0.2, ao:0.1, key:'sandpathdet' });
  // 白沙照片（世界坐标三平面）：一粒粒细砂与碎贝，取代原来平涂的一整片浅色
  injectSurfaceTex(m, { name:'s_white', scale:3.2, k:1.3, gain:1.3, key:'sandpathtex', world:true });
  const prev=m.onBeforeCompile, key=m.customProgramCacheKey();
  m.customProgramCacheKey=()=>`${key}_grain_edge`;
  m.onBeforeCompile=(sh, r)=>{
    prev.call(m, sh, r);
    sh.vertexShader='attribute float aRim;\nvarying float vRim;\n'+sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRim=aRim;');
    // vOPos 是 injectSurfaceTex 给的世界坐标：砂粒钉在底床上，两片砂交叠时散粒也对得上
    sh.fragmentShader=`varying float vRim;
float sandGrain(vec2 p){
  vec2 c=floor(p), f=fract(p);
  vec3 h=fract(sin(vec3(dot(c,vec2(127.1,311.7)),dot(c,vec2(269.5,183.3)),dot(c,vec2(419.2,371.9))))*43758.5453);
  return h.z+1.6*max(0.,length(f-0.3-0.4*h.xy)-0.24);
}
`+sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      {
        float back=1.-smoothstep(-0.64,0.08,vOPos.z);
        float edge=smoothstep(0.4,1.,vRim);
        // 近处保留明净沙心，远处逐渐收窄。粒径小于像素时由粗粒接替细粒。
        float px=length(fwidth(vOPos.xz));
        float fine=1.-smoothstep(0.45,1.4,px*118.);
        float grain=min(sandGrain(vOPos.xz*118.)+(1.-fine),sandGrain(vOPos.zx*76.+9.)+0.1*fine);
        grain=mix(grain,0.62,smoothstep(0.8,1.7,px*76.));
        float keep=1.-smoothstep(0.49-0.20*back,0.99-0.09*back,vRim);
        diffuseColor.rgb*=mix(vec3(1.02,1.0,0.97),vec3(0.32,0.38,0.42),back);
        diffuseColor.rgb*=1.-edge*(0.46+0.12*back);
        if(keep<1. && grain>keep*1.18) discard;
      }`);
  };
  return m;
});

/** @param {any} rng @param {number} seed */
export function buildSandPath(rng, seed){
  const a=0.58, b=rrange(rng,0.21,0.285), o=seed%97;
  /** @type {number[]} */ const pos=[];
  /** @type {number[]} */ const col=[];
  /** @type {number[]} */ const base=[];
  /** @type {number[]} */ const rims=[];
  /** @type {number[]} */ const idx=[];
  const c=new THREE.Color(), lo=new THREE.Color(0xa6967d), hi=new THREE.Color(0xc6b89d);
  const push=(/** @type {number} */ x, /** @type {number} */ z, /** @type {number} */ t)=>{
    // 外圈略暗、贴近底床，砂粒的疏密由材质按 aRim 处理。
    const rim=Math.pow(t,5), grain=vnoise(x*43+o,z*43);
    const y=0.003+0.012*(1-Math.pow(t,3)) - rim*0.004*grain;
    pos.push(x, y, z); base.push(y); rims.push(t);
    c.copy(lo).lerp(hi, vnoise(x*9+o, z*9)).multiplyScalar((0.89+0.18*grain)*(1-rim*0.3));
    col.push(c.r, c.g, c.b);
  };
  push(0, 0, 0);
  for(let i=1;i<=RINGS;i++){
    const t=i/RINGS;
    for(let j=0;j<SEG;j++){
      const th=j/SEG*Math.PI*2;
      const wob=1+0.2*(vnoise(Math.cos(th)*1.6+o, Math.sin(th)*1.6)-0.5)*2;   // 不规则的岸线：沙流随意地收放
      push(Math.cos(th)*a*t*wob, Math.sin(th)*b*t*wob, t);
    }
  }
  for(let j=0;j<SEG;j++) idx.push(0, 1+(j+1)%SEG, 1+j);
  for(let i=1;i<RINGS;i++){
    const r0=1+(i-1)*SEG, r1=1+i*SEG;
    for(let j=0;j<SEG;j++){
      const j1=(j+1)%SEG;
      idx.push(r0+j, r0+j1, r1+j, r0+j1, r1+j1, r1+j);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setAttribute('aRim', new THREE.Float32BufferAttribute(rims, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo, sandMat());
  mesh.receiveShadow=true;
  /** 摆放后贴合沙面：h(lx, lz) = 该局部点处的沙面相对物件原点的高度（物件局部单位） */
  mesh.userData.onGround=(/** @type {(x:number,z:number)=>number} */ h)=>{
    const p=geo.attributes.position;
    for(let i=0;i<p.count;i++) p.setY(i, base[i]+h(p.getX(i), p.getZ(i)));
    p.needsUpdate=true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
  };
  return { object:mesh, obstacles:[] };
}
