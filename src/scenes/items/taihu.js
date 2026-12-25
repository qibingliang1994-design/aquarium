// @ts-check
import * as THREE from 'three';
import { rrange, fbm3, vnoise3, sstep } from '../../utils.js';
import { injectCaustics } from '../../scene/caustics.js';
import { shared, castAll, injectSurfaceDetail } from './common.js';
import { injectSurfaceTex } from './surface-tex.js';
import { marchField } from './implicit.js';

/* ================================================================
 * 太湖石：园林叠石之首，讲究"瘦、皱、漏、透"——细高扭转、表面褶皱、孔洞相通。
 * 普通位移网格做不出贯穿的孔，这里用隐式场 + Marching Cubes：
 *   主体 = 沿一条扭动竖轴的变径截面（上大下小，腰部收细）；褶皱 = 分形噪声；
 *   孔洞 = 若干横穿主体的胶囊体从场里减掉。
 * 场坐标在 [-1,1]³（MarchingCubes 的网格空间），输出后整体缩放到物件尺寸。
 * ================================================================ */

const RES=46;                 // 网格分辨率：46³ 约 10 万格，单件构建几十毫秒
const HEIGHT=0.78;            // 未缩放时的高度（物件局部单位）

/** 隐式场：>0 在石头里。p 为 [-1,1]³ 坐标 @param {any} P */
function makeField(P){
  const { ph, holes, o }=P;
  return (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ z)=>{
    const t=(y+0.92)/1.82;
    const cx=0.22*Math.sin(y*2.1+ph[0]), cz=0.14*Math.sin(y*1.7+ph[1]);
    const r=0.43+0.08*Math.sin(y*3.4+ph[2])+0.05*t-0.26*sstep(0.5,0.94,y);
    const dx=x-cx, dz=(z-cz)/0.72;
    let d=r-Math.hypot(dx, dz);
    d+=(fbm3(x*2.6+o, y*2.2, z*2.6-o, 3)-0.5)*0.3;                       // 大褶皱（"皱"）
    d+=(vnoise3(x*9+o, y*7, z*9)-0.5)*0.05;
    d=Math.min(d, y+0.9, (0.9-y)*0.7);                                   // 底面平切（坐在沙上），顶部收圆
    for(const h of holes){                                               // 横穿的孔（"漏""透"）
      const qx=x-h.x, qy=y-h.y, qz=z-h.z;
      const k=Math.max(-h.len, Math.min(h.len, qx*h.dx+qy*h.dy+qz*h.dz));
      const ex=qx-h.dx*k, ey=qy-h.dy*k, ez=qz-h.dz*k;
      d=Math.min(d, Math.hypot(ex,ey,ez)-h.r*(0.72+0.56*vnoise3(x*4.2+o+h.y*9, y*4.2, z*2.2)));   // 孔缘随噪声收放，不是圆规画的洞
    }
    return d;
  };
}

export function buildTaihu(/** @type {any} */ rng, /** @type {number} */ seed){
  const mat=shared('mat:taihu', ()=>{
    const m=new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.86, metalness:0.02 });
    injectCaustics(m, 0.5, 'taihu');
    injectSurfaceDetail(m, { freq:20, k:0.4, ao:0.3, key:'taihudet' });
    injectSurfaceTex(m, { name:'r_pale', scale:2.0, k:0.8, gain:1.7, key:'taihupale' });   // 浅色层岩（与苔石同一张，CC0）：灰白偏暖，不带龙王石贴图的橙
    const prev=m.onBeforeCompile, key=m.customProgramCacheKey();
    m.customProgramCacheKey=()=>`${key}_limestone`;
    m.onBeforeCompile=(sh,renderer)=>{
      prev.call(m,sh,renderer);
      // 顶点色已经区分孔壁与凸脊，不让照片贴图的明暗反过来控制湿光。
      sh.fragmentShader=sh.fragmentShader.replace('#include <lights_physical_fragment>', `{
        float hollow=1.-smoothstep(0.12,0.32,vColor.g);
        float ridge=smoothstep(0.4,0.55,vColor.g);
        float foot=1.-smoothstep(0.,0.105,vOPos.y);
        vec3 p=vOPos*vec3(19.,28.,19.);
        float fade=1.-smoothstep(0.22,0.85,length(fwidth(p)));
        float patchiness=mix(0.5,dN3(p),fade);
        float moss=max(hollow,foot)*smoothstep(0.38,0.72,patchiness);
        diffuseColor.rgb*=mix(vec3(1.),vec3(0.65,0.8,0.48),moss)*(1.-0.27*foot);
        roughnessFactor=mix(roughnessFactor,0.51,ridge*(0.55+0.4*patchiness));
        roughnessFactor=mix(roughnessFactor,0.65,hollow);
      }
      #include <lights_physical_fragment>`);
    };
    return m;
  });
  const ph=[rng()*6.28, rng()*6.28, rng()*6.28];
  const holes=[];
  // 贯穿孔：左右交错地从下往上排三个，几乎正对局部 z（摆放时转角小，正面就看得透）
  const flip=rng()<0.5 ? -1 : 1;
  for(let i=0;i<3;i++){
    const y=[-0.42,0.06,0.5][i]+rrange(rng,-0.06,0.06), r=[0.19,0.17,0.12][i]*rrange(rng,0.9,1.12);
    const dir=new THREE.Vector3(rrange(rng,-0.16,0.16), rrange(rng,-0.14,0.14), 1).normalize();
    holes.push({ x:0.22*Math.sin(y*2.1+ph[0])+(i%2 ? -1 : 1)*flip*rrange(rng,0.1,0.17), y, z:0, dx:dir.x, dy:dir.y, dz:dir.z, len:0.75, r });
  }
  // 一道横穿的侧孔，再加几处没打穿的涡窝，绕着石身散开
  { const y=rrange(rng,-0.2,0.35); holes.push({ x:0.22*Math.sin(y*2.1+ph[0]), y, z:0, dx:0.94, dy:rrange(rng,-0.3,0.3), dz:0.2, len:0.6, r:rrange(rng,0.08,0.11) }); }
  for(let i=0;i<7;i++){
    const a=i*2.4+rng(), y=-0.62+1.25*(i+rng()*0.6)/7, R=0.4;
    holes.push({ x:0.22*Math.sin(y*2.1+ph[0])+Math.cos(a)*R, y, z:0.14*Math.sin(y*1.7+ph[1])+Math.sin(a)*R*0.72, dx:0, dy:1, dz:0, len:0.02, r:rrange(rng,0.08,0.13) });
  }
  const P={ ph, holes, o:(seed%613)*0.41 };
  const f=makeField(P);

  const { pos, nrm, n }=marchField(f, RES);

  // 顶点色：浅灰白石面，凹处/孔内积暗，底部带一点水绿
  const col=new Float32Array(n*3);
  const light=new THREE.Color(0xbfc4c6), base=new THREE.Color(0x90959a), dark=new THREE.Color(0x45433d), moss=new THREE.Color(0x5d6b4a);
  const c=new THREE.Color();
  for(let i=0;i<n;i++){
    const x=pos[i*3], y=pos[i*3+1], z=pos[i*3+2];
    const nx=nrm[i*3], ny=nrm[i*3+1], nz=nrm[i*3+2];
    // 沿法线外探：外面仍在石头里 = 处于凹处/孔内
    const cav=Math.max(0, Math.min(1, f(x+nx*0.09, y+ny*0.09, z+nz*0.09)*8+0.5));
    // 贯穿孔中间沿法线探出去仍可能是空气，用到扭轴的椭圆距离补足孔深。
    const radial=Math.hypot(x-0.22*Math.sin(y*2.1+ph[0]), (z-0.14*Math.sin(y*1.7+ph[1]))/0.72);
    const depth=(1-sstep(0.11,0.41,radial))*(1-sstep(0.55,0.85,y))*sstep(-0.91,-0.79,y);
    const shade=Math.max(cav,depth), grain=fbm3(x*4+P.o, y*4, z*4, 2);
    c.copy(base).lerp(light, Math.min(1,grain*0.85+0.24*sstep(0.36,0.56,radial)));
    c.lerp(dark, shade*0.88);
    c.lerp(moss, Math.max(shade*0.42,sstep(0.55,0.92,-y)*0.68)*grain*(0.7+0.3*ny));
    col[i*3]=c.r; col[i*3+1]=c.g; col[i*3+2]=c.b;
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos,3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm,3));
  g.setAttribute('color', new THREE.BufferAttribute(col,3));
  const k=HEIGHT/1.82;
  g.scale(k,k,k);
  g.translate(0, 0.9*k-0.015, 0);                    // 底面略埋进沙里
  const mesh=castAll(new THREE.Mesh(g, mat));
  // 避障：沿扭动主轴放几颗球
  const obstacles=[-0.6,-0.1,0.4].map(y=>({ c:new THREE.Vector3(0.22*Math.sin(y*2.1+P.ph[0])*k, (y+0.9)*k, 0), r:0.13 }));
  return { object:mesh, obstacles };
}
