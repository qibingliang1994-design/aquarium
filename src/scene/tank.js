// @ts-check
import * as THREE from 'three';
import { vnoise } from '../utils.js';
import { U } from '../uniforms.js';
import { WAVE_GLSL } from './water-wave.js';
import { injectCaustics, causticsTex } from './caustics.js';
import { buildShell, disposeShell } from './tank-shells.js';
import { DEPTH_MAX, applyShellDensity } from './natural-shells.js';
import { RIPPLE_GLSL, RIPPLE_MAX, setRockRipples } from './rock-ripples.js';
import { shellCount } from '../systems/shell-lod.js';
import { createSkirtMaterial, setSkirtStyle } from './substrate.js';
import { createSandGrains } from './sand-grains.js';
import { BED, bedHeight, createBed, pathWeight } from './bed.js';
import { injectBedMaterial } from './bed-material.js';
import { boundsFor } from '../scenes/tank-bounds.js';
import { setGround, groundY } from './ground.js';
import { TANK } from './tank-dims.js';

/* 水族箱尺寸常量在 tank-dims.js（无依赖），这里转导出保持旧的 import 路径可用 */
export { TANK };

export function createTank(/** @type {any} */ scene){
/* ================================================================
 * 水族箱本体：玻璃 / 边框 / 灯罩 / 水面 / 沙底
 * ================================================================ */
const tankGroup=new THREE.Group();
scene.add(tankGroup);

// 经典透明玻璃（非 transmission）：透射材质会把透明物体（气泡/光柱/悬浮物）
// 从缸外视角剔除，改为普通透明后全部可见，且省掉透射 pass 提升性能
const glassHigh=new THREE.MeshPhysicalMaterial({
  color:0xcfeef0, roughness:0.04, metalness:0, transparent:true, opacity:0.018,
  envMapIntensity:0.8, clearcoat:1, clearcoatRoughness:0.06,
  specularIntensity:1, depthWrite:false });
const glassLow=new THREE.MeshPhysicalMaterial({
  color:0xdff2f4, transparent:true, opacity:0.035, roughness:0.08, metalness:0, envMapIntensity:0.9, depthWrite:false });
// 玻璃不写深度：几乎全透明，写了反而让水体纵深后期（water-haze.js）只"看到"前玻璃
const glassMat=glassHigh;
/** @type {any[]} */ const glassPanes=[];      // 自然水域时隐藏
{
  const W=TANK.W, H=TANK.H, D=TANK.D, t=TANK.glass;
  const front=new THREE.Mesh(new THREE.BoxGeometry(W,H,t), glassMat);
  front.position.set(0,H/2, D/2-t/2);
  const back=front.clone(); back.position.z=-(D/2-t/2);
  const left=new THREE.Mesh(new THREE.BoxGeometry(t,H,D-2*t), glassMat);
  left.position.set(-(W/2-t/2),H/2,0);
  const right=left.clone(); right.position.x=W/2-t/2;
  const bottom=new THREE.Mesh(new THREE.BoxGeometry(W-2*t,t,D-2*t),
    new THREE.MeshStandardMaterial({color:0x0c1013, roughness:0.9}));
  bottom.position.y=t/2;
  tankGroup.add(front,back,left,right,bottom);
  glassPanes.push(front,back,left,right,bottom);

}

/* ---------- 水面 ---------- */
const waterUniforms={
  uTime:U.time,
  uSky:{value:new THREE.Color(0.45,0.62,0.72)},
  uDeep:{value:new THREE.Color(0.02,0.09,0.13)},
  uLightColor:{value:new THREE.Color(1.0,0.95,0.85)},
  uCMap:{value:causticsTex},
  uClear:{value:0},          // 0 = 缸（水面近乎不透明，主要从侧面看）；1 = 自然水域（俯视时清澈见底，掠射角才反光）
  uFlow:U.flow,              // 水流速度：波纹沿 +x 漂移（与水草倒伏、浮叶共用）
  uChop:U.chop,              // 波浪倍率（晴天 = 1）。水体合成 pass 共用同一个对象
  uMurk:{value:0},           // 额外茶色 0 = 不改水色；只在网格水面（自然水域）里混
  uReflectOn:{value:0},      // 1 = 采样平面反射（自然水域、画质档开着）。0 时下面的分支不走
  uReflectDim:{value:1},     // 雨 / 雾 / 夜把反射压暗
  uReflectMap:{value:(()=>{ const t=new THREE.DataTexture(new Uint8Array([190,210,220,255]),1,1); t.needsUpdate=true; return t; })()},
  uReflectMtx:{value:new THREE.Matrix4()},
  uDepthTex:{value:/** @type {THREE.Texture|null} */ (null)},   // 自然水域的水深贴图（natural-shells bakeDepth）
  uDepthBox:{value:new THREE.Vector4(0,0,1,1)},  // 贴图覆盖范围：x0, z0, 1/宽, 1/深
  uDepthOn:{value:0},
  uRipN:{value:0},           // 露石绕流（rock-ripples.js）：只有流水里有石头露出水面时 > 0
  uRip:{value:Array.from({ length:RIPPLE_MAX }, ()=>new THREE.Vector4())},
  // 灯带实形反射（学自 aquarium-editor 的 roomEnv）：各款式灯具发光面的矩形，水面着色器
  // 把经波面反射的视线打到灯平面、落在矩形内才亮——反射有"形状"而不是一团解析光斑
  uLampY:{value:2.24}, uLampHalf:{value:new THREE.Vector2(2.12,0.21)},
  uLampXZ:{value:new THREE.Vector2(0,-0.62)},     // 灯带中心 A（reef 双灯盘用 A/B 两块）
  uLampXZ2:{value:new THREE.Vector2(0,-0.62)},    // 灯带中心 B（单灯款式与 A 相同，max() 后等价单块）
  uLampCol:{value:new THREE.Color(0xfff2dd)},
  uLampK:{value:1},               // 灯带亮度（daynight 昼夜调光写，跟随灯具发光面变暗）
  uLampOn:{value:1},              // 玻璃缸才有灯带反射；自然水域 = 0
};
// 各款式灯带矩形（贴合 tank-shells.js / ming-shell.js 里发光面的真实位置与尺寸）
/** @type {Record<string, { y:number, half:[number,number], xz:[number,number], xz2?:[number,number], col:number }>} */
const LAMP_RECT={
  classic:{ y:2.24, half:[2.12,0.21], xz:[0,-0.62], col:0xfff2dd },   // 灯罩条 W*0.92×0.42 @H+0.039
  rimless:{ y:2.70, half:[2.07,0.075], xz:[0,-0.05], col:0xfff8ee },  // 吊灯细条 W*0.9×0.15 @H+0.504
  reef:{ y:2.63, half:[0.20,0.20], xz:[-1.15,-0.05], xz2:[1.15,-0.05], col:0xcfe0ff },  // 双灯盘 r0.2 @x±1.15
  zen:{ y:2.37, half:[2.12,0.25], xz:[0,-0.60], col:0xffdcae },       // 木质灯檐条 W*0.92×0.5 @H+0.168
  ming:{ y:2.41, half:[2.07,0.18], xz:[0,-0.55], col:0xffd6a0 },
  ada:{ y:2.714, half:[0.25,0.25], xz:[-1.15,-0.05], xz2:[1.15,-0.05], col:0xf4f8ff },   // 两盏方形吊灯 0.5×0.5（ada-shell.js）      // 翘头灯檐下的暖光条 W*0.9×0.36
};
const waterMesh=new THREE.Mesh(
  new THREE.PlaneGeometry(TANK.W-2*TANK.glass-0.01, TANK.D-2*TANK.glass-0.01, 48, 24).rotateX(-Math.PI/2),
  new THREE.ShaderMaterial({
    uniforms:waterUniforms, transparent:true, opacity:0.55, side:THREE.DoubleSide,
    depthWrite:false,          // 不写深度：镜头 pass（景深/水体纵深）要的是水面下物体的深度，俯视自然水域时尤其如此
    vertexShader:`
      uniform float uTime, uFlow, uChop;
      varying vec3 vW; varying vec2 vXZ;
      ${WAVE_GLSL}
      void main(){
        float t=uTime;
        vec4 wp=modelMatrix*vec4(position,1.0);          // 波形按世界坐标算：自然水域放大水面时波长不变
        vec2 q=vec2(wp.x-uFlow*t*0.9, wp.z);              // 顺流平移的波形坐标
        wp.y += waterWave(wp.xz, t, uFlow);               // 与浮叶共用（water-wave.js）
        vW=wp.xyz; vXZ=q;
        gl_Position=projectionMatrix*viewMatrix*wp;
      }`,
    fragmentShader:`
      uniform float uTime, uClear, uDepthOn, uLampY, uLampK, uLampOn, uChop, uMurk, uReflectOn, uReflectDim;
      uniform vec3 uSky, uDeep, uLightColor, uLampCol;
      uniform sampler2D uCMap, uDepthTex, uReflectMap;
      uniform mat4 uReflectMtx;
      uniform vec4 uDepthBox;
      uniform vec2 uLampHalf, uLampXZ, uLampXZ2;
      uniform float uFlow;
      varying vec3 vW; varying vec2 vXZ;
      ${RIPPLE_GLSL}
      void main(){
        float mk=clamp(uMurk, 0.0, 0.85);                  // 0 时后面的 mix 系数是 0，水色与改前逐值相同
        float depth=1.0;                                   // 水深（自然水域按贴图，缸里视为很深）
        if(uDepthOn>0.5) depth=texture2D(uDepthTex, (vW.xz-uDepthBox.xy)*uDepthBox.zw).r*${DEPTH_MAX.toFixed(2)};
        float t=uTime;
        // 自然水域大水面：几组正弦叠出来的波纹在雨天（uChop 放大）变成一排排等距白带，像搓衣板。
        // 用低频噪声扭曲波形坐标、再调制各处波幅，让条带断开、忽强忽弱；玻璃缸（uClear=0）原样
        vec2 wq=vXZ;
        float wamp=1.0;
        if(uClear>0.5){
          vec2 nA=vec2(texture2D(uCMap, vXZ*0.05+vec2(t*0.004, 0.0)).r, texture2D(uCMap, vXZ*0.05+vec2(0.37, 0.61-t*0.003)).r);
          wq+=(nA-0.5)*0.4;
          wamp=0.4+1.2*texture2D(uCMap, vXZ*0.032-vec2(0.0, t*0.003)).r;
        }
        vec2 g=uChop*wamp*vec2(
          7.0*cos(wq.x*7.0+t*1.3)*0.006 + 5.0*cos((wq.x+wq.y)*5.0+t*0.9)*0.006,
          9.0*cos(wq.y*9.0+t*1.7)*0.006 + 5.0*cos((wq.x+wq.y)*5.0+t*0.9)*0.006);
        vec3 rip=vec3(0.0);
        if(uRipN>0){ rip=rockFlow(vW.xz)*smoothstep(0.02,0.22,depth); g+=rip.xy; }
        // 法线 y 分量太小（此前缸模式 0.02，而波斜率可达 0.07）会让法线几乎水平，俯视时菲涅尔变成大块条纹
        vec3 n=normalize(vec3(-g.x,mix(0.32,0.54,uClear),-g.y));
        if(!gl_FrontFacing) n=-n;
        vec3 v=normalize(cameraPosition-vW);
        float fres=pow(1.0-max(dot(n,v),0.0),3.0);
        // 正面（俯视）：天光渐变；背面（仰视）：掠射角全内反射变亮 + 灯光透过波面的流动亮纹
        vec3 col;
        float alpha=0.93;
        if(gl_FrontFacing){
          col = mix(uDeep, uSky, fres*0.95);
          // 茶色先吃进水体。反射开着时不再在最后盖一层，免得倒影发浑。uMurk=0 时这一行是空操作
          col = mix(col, vec3(0.42, 0.50, 0.38), mk*step(0.5, uReflectOn));
          // 平面反射：有一层基础混合，掠射角再加强。uReflectOn=0（玻璃缸、最低画质）整段跳过
          if(uReflectOn>0.5){
            float rfres = pow(1.0-max(dot(n, v), 0.0), 1.7);
            vec2 gs = uChop*vec2(
              cos(vXZ.x*1.15+t*0.55)*0.034+cos(vXZ.y*0.7+t*0.4)*0.018,
              cos(vXZ.y*1.25+t*0.48)*0.034+cos(vXZ.x*0.6-t*0.35)*0.018);
            vec2 bend = clamp(gs+g*0.35, vec2(-0.055), vec2(0.055));
            vec4 rc = uReflectMtx*vec4(vW, 1.0);
            rc.xy += bend*1.55*rc.w;
            vec3 refl = texture2DProj(uReflectMap, rc).rgb;
            if(!(refl.r<=4.0 && refl.g<=4.0 && refl.b<=4.0)) refl = uSky;
            float rl = dot(refl, vec3(0.2126, 0.7152, 0.0722));
            // 自然水域：天空倒影少一点饱和、往青绿拉（原样的纯天蓝倒影把池水铺成一张蓝紫色塑料布），池底和鱼透得出来
            refl = mix(vec3(rl), refl, mix(1.42, 0.78, uClear));
            refl *= mix(vec3(1.0), vec3(0.8, 1.0, 0.9), uClear);
            refl = mix(refl, vec3(rl)*uSky*1.9, 0.5*uClear);      // 俯视时倒影取的是天顶深蓝；一半拉向主题水色（溪流青、河湾茶、池塘绿），各水域各有自己的水色而不是同一块钴蓝
            float fmix = (mix(0.38, 0.22, uClear)+0.58*clamp(rfres, 0.0, 1.0))*clamp(uReflectDim, 0.0, 1.0);
            col = mix(col, min(max(refl, vec3(0.0)), vec3(3.0)), clamp(fmix, 0.0, 0.96));
          }
          // 按视角：侧看（掠射）仍是反光的水面，俯视时透出缸里（此前缸模式恒 0.93，俯视机位和编辑器都被一块深色板挡住）
          alpha = mix(mix(0.32, 0.93, pow(fres,0.7)), mix(0.2, 0.92, pow(fres,0.8)), uClear);
          if(uDepthOn>0.5){
            // 岸线：越浅越透、贴岸处淡出到 0（不再是平面插进地形的硬边）；浅滩微微提亮
            float shallow=1.0-smoothstep(0.04, 0.5, depth);
            alpha *= smoothstep(0.0, 0.16, depth)*mix(1.0, 0.55, shallow);
            col = mix(col, uSky*0.85, shallow*0.22);
            // 湿边白沫：岸线内侧一窄条，焦散纹理当碎沫噪声，随时间缓慢流动
            // 带宽要比地形网格的三角面大，否则水深贴图（平滑插值）与分段线性的地形对不齐，白沫成锯齿折线
            float fo=(1.0-smoothstep(0.0, 0.09, depth))*smoothstep(0.0, 0.025, depth);
            float nz=texture2D(uCMap, vXZ*1.6+vec2(t*0.04, -t*0.03)).r;
            fo*=smoothstep(0.2, 0.8, nz);
            col += vec3(0.85,0.9,0.92)*fo*0.3;
            alpha = max(alpha, fo*0.28);
            if(uRipN>0){ float cr=clamp(rip.z,0.0,1.0); col=mix(col, uSky*1.45, cr*0.75); alpha=max(alpha, cr*0.62); }
          }
        }
        else {
          float graze = pow(1.0-abs(dot(n,v)), 2.2);
          float s1 = texture2D(uCMap, vXZ*0.8 + vec2(t*0.031, t*0.022)).r;
          float s2 = texture2D(uCMap, vXZ*1.3 - vec2(t*0.024,-t*0.017)).r;
          col = mix(uDeep*1.5, uSky*0.62, graze) + uLightColor*pow(s1*s2,0.7)*0.32*(1.0-graze*0.6);
          alpha = 0.82 + 0.15*graze;
        }
        // 灯带实形反射：视线经波面反射打到灯平面，落在灯具发光面矩形内才亮（双灯盘查 A/B 两块）。
        // 掠射角（菲涅尔高）反射强、俯视弱；距离衰减防远灯带过亮
        if(uLampOn>0.5){
          vec3 rr=reflect(-v,n);
          if(rr.y>0.03){
            float tt=(uLampY-vW.y)/rr.y;
            vec2 q=vW.xz+rr.xz*tt;
            vec2 e1=abs(q-uLampXZ)-uLampHalf, e2=abs(q-uLampXZ2)-uLampHalf;
            float hit=max(1.0-smoothstep(0.0,0.04,max(e1.x,e1.y)), 1.0-smoothstep(0.0,0.04,max(e2.x,e2.y)));
            col+=uLampCol*uLampK*hit*(gl_FrontFacing?mix(0.22,1.1,fres):0.6)*2.4*exp(-tt*0.1);
          }
        }
        // 弯月线：水面贴玻璃处一条银线收边（学自 aquarium-editor 的 meniscus），亮度随灯带昼夜调光
        if(uLampOn>0.5 && gl_FrontFacing){
          float edge=min(${(TANK.W/2-TANK.glass-0.005).toFixed(3)}-abs(vW.x), ${(TANK.D/2-TANK.glass-0.005).toFixed(3)}-abs(vW.z));
          float men=1.0-smoothstep(0.0,0.02,edge);
          col+=(uLampCol*uLampK*0.8+vec3(0.22))*vec3(0.55,0.6,0.62)*men*(0.5+0.5*fres);
          alpha=mix(alpha,0.95,men*0.8);
        }
        vec3 r=reflect(normalize(vec3(-0.05,-1.0,-0.22)),n);
        col+=uLightColor*pow(max(dot(r,v),0.0),90.0)*2.2;
        col=mix(col, vec3(0.42, 0.50, 0.38), mk*(1.0-step(0.5, uReflectOn)));
        alpha=mix(alpha, min(alpha+0.12, 0.96), mk);
        gl_FragColor=vec4(col,alpha);
      }`,
  }));
waterMesh.position.y=TANK.waterY;
tankGroup.add(waterMesh);

/* ---------- 沙底（颗粒纹理） ---------- */
const sandMat=new THREE.MeshStandardMaterial({vertexColors:true, roughness:0.95, metalness:0});
injectCaustics(sandMat, 0.38, 'sand');
const setSandPhoto=injectBedMaterial(sandMat,'classic');
const grains=createSandGrains({ heightAt:groundY, halfX:TANK.W/2-TANK.glass-0.016, halfZ:TANK.D/2-TANK.glass-0.016 });
const sandGeo=new THREE.PlaneGeometry(TANK.W-2*TANK.glass-0.004, TANK.D-2*TANK.glass-0.004, BED.cols, BED.rows).rotateX(-Math.PI/2);
sandGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(sandGeo.attributes.position.count*3),3));
/** @type {ReturnType<typeof createBed>} */
let bed;
// 底砂侧壁：贴着四面玻璃、从缸底到沙面的竖直截面——透过前玻璃看到的是一层层底砂，而不是缸底
const skirtGeo=(()=>{
  // 逐点复用沙面边界，保证近景和多采样下截面与沙面没有透光缝。
  const top=sandGeo.attributes.position;
  const {widthSegments:w,heightSegments:h}=sandGeo.parameters;
  const stride=w+1;
  /** @type {any[]} */ const parts=[];
  const side=(/** @type {number} */ start,/** @type {number} */ step,/** @type {number} */ n)=>{
    const g=new THREE.PlaneGeometry(1,1,n,3), p=g.attributes.position, sk=new Float32Array(p.count);
    for(let i=0;i<p.count;i++) sk[i]=p.getY(i)+0.5;
    g.userData.fit=()=>{
      for(let i=0;i<p.count;i++){
        const j=start+(i%(n+1))*step;
        p.setXYZ(i,top.getX(j),TANK.glass+(top.getY(j)-TANK.glass)*sk[i],top.getZ(j));
      }
      p.needsUpdate=true;
      g.computeVertexNormals();
      g.computeBoundingSphere();
    };
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(p.count*3),3));
    g.setAttribute('aSkD', new THREE.BufferAttribute(sk,1));
    parts.push(g);
  };
  side(h*stride,1,w); side(w,-1,w); side(0,stride,h); side(h*stride+w,-stride,h);
  return parts;
})();
/** @type {any[]} */ const sandParts=[];        // 沙床 + 侧裙：自然水域时由地形接管
const skirtMat=createSkirtMaterial();             // 分层底砂截面（substrate.js）
for(const g of skirtGeo){ const m=new THREE.Mesh(g, skirtMat); m.receiveShadow=true; tankGroup.add(m); sandParts.push(m); }
// 沙色（主题切换时重刷顶点色）：两色按噪声斑驳混合；侧壁越深越暗（湿砂 + 光线衰减）
// tex：底砂照片贴图名（public/tex/，缺省大磯沙），由主题 sandTex 传入；skirt：截面分层（主题 skirt，见 substrate.js）
function setSandColors(/** @type {number} */ a, /** @type {number} */ b, /** @type {string|undefined} */ tex, /** @type {import('./substrate.js').SkirtStyle|undefined} */ skirt){
  if(shell.group?.userData.bed) return;
  setSandPhoto(tex ?? 's_oiso', shell.id);
  setSkirtStyle(skirt);
  grains.setStyle(a,b,tex ?? 's_oiso',shell.id==='rimless');
  const c1=new THREE.Color(a), c2=new THREE.Color(b), tmp=new THREE.Color(), white=new THREE.Color(0xdac5a0);
  for(const g of [sandGeo, ...skirtGeo]){
    const p=g.attributes.position, col=g.attributes.color, skirt=g!==sandGeo;
    for(let i=0;i<p.count;i++){
      const x=p.getX(i), z=p.getZ(i);
      tmp.copy(c1).lerp(c2, vnoise(x*2.3+11,z*2.3+5)*0.8);
      if(skirt){
        const depth=1-g.attributes.aSkD.getX(i);
        if(shell.id==='rimless' && depth===0) tmp.lerp(white,0.8*pathWeight(x,z));
        tmp.multiplyScalar(0.92-depth*0.3);          // 越深越暗（颗粒与分层在 skirtMat 着色器里）
      }
      col.setXYZ(i, tmp.r, tmp.g, tmp.b);
    }
    col.needsUpdate=true;
  }
}
const sand=new THREE.Mesh(sandGeo, sandMat);
sand.name='sand-bed';
sand.receiveShadow=true;
tankGroup.add(sand);
sandParts.push(sand);
// 沙面立体颗粒（sand-grains.js）：主题切换随 setSandColors 换形态与颜色，画质档由 main 的 onLevel 调数量
tankGroup.add(grains.mesh);
sandParts.push(grains.mesh);

/* ---------- 背景幕（渐变，增加纵深） ---------- */
// 水景缸常见的"背光幕"：缸体正后方柔和青色辉光，四周压暗，鱼与水草在其上形成剪影层次
// 两种布局（同一块网格，单位平面按布局缩放 / 摆位）：
//  far  ：远处的背景板（缺省 / 水墨），离后玻璃 1.6，透过玻璃看过去有纵深；板面放大到 12.9×6.9，
//         不透明核心横向 ±4.5、纵向到 y≈3.6——默认机位和环绕机位看后玻璃四角都落在核心里，缸内不再露出暗边
//  near ：背光磨砂屏（art='screen'，ADA 作品照的标准做法），紧贴后玻璃、比缸宽出两侧各 0.5、高出缸沿 0.7，
//         整面后玻璃被均匀打亮；材质色 >1 让它像光源（ACES 在调色尾段压回），外缘一圈羽化成漏光
const BG_W=1024, BG_H=512;
const bgCanvas=document.createElement('canvas'); bgCanvas.width=BG_W; bgCanvas.height=BG_H;
const bgTex=new THREE.CanvasTexture(bgCanvas); bgTex.colorSpace=THREE.SRGBColorSpace;
const BG_FAR={ w:12.9, h:6.9, y:1.9, z:-2.5, k:1 };
// near 宽 8.4：作品照机位（z≈4.7）透过两侧玻璃看出去的视线在屏面落到 x≈±3.45，屏要比缸宽出这么多，侧玻璃里也是亮屏
const BG_NEAR={ w:8.4, h:3.1, y:1.4, z:-TANK.D/2-0.09, k:1.55 };
const BG_INK={ w:TANK.W, h:TANK.H, y:TANK.H/2, z:-TANK.D/2-0.01, k:1.45 };
/** 背光幕重绘（主题色 'r,g,b'）：缺省 = 暗底 + 主题色辉光；art='ink' 水墨远山；art='screen' 背光磨砂屏（screen 选光型）
 * @param {string} rgb @param {string} [art] @param {string} [screen] */
function setBackdrop(rgb, art='', screen=''){
  const ctx=/** @type {CanvasRenderingContext2D} */ (bgCanvas.getContext('2d'));
  ctx.clearRect(0,0,BG_W,BG_H);
  const near=art==='screen';
  ctx.save(); ctx.scale(BG_W/512, BG_H/256);       // 绘制函数按 512×256 的设计尺寸写
  if(art==='ink') inkMountains(ctx, rgb);
  else if(near) frostedScreen(ctx, rgb, screen);
  else {
    const g=ctx.createLinearGradient(0,0,0,256);
    g.addColorStop(0,'#0c1824'); g.addColorStop(0.55,'#071220'); g.addColorStop(1,'#030507');
    ctx.fillStyle=g; ctx.fillRect(0,0,512,256);
    const dim=rgb.split(',').map((/** @type {string} */ v)=>Math.round(+v*0.45)).join(',');
    const r=ctx.createRadialGradient(256,150,10,256,150,250);
    r.addColorStop(0,`rgba(${rgb},0.55)`); r.addColorStop(0.45,`rgba(${dim},0.28)`); r.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=r; ctx.fillRect(0,0,512,256);
  }
  ctx.restore();
  if(art!=='ink') featherEdges(ctx, near);
  bgTex.needsUpdate=true;
  const L=art==='ink' ? BG_INK : near ? BG_NEAR : BG_FAR;
  backdrop.scale.set(L.w, L.h, 1); backdrop.position.set(0, L.y, L.z);
  backLit=L===BG_FAR ? 0 : 1; backK=L.k;
  dimBackdrop(backNight);
}
let backLit=0, backK=1, backNight=0;
/** 背光屏跟着昼夜调光：发光的背板（磨砂屏、水墨远山）夜里暗成月光蓝；暗底背板本来就暗，不动
 * @param {number} k 昼夜 0..1 */
function dimBackdrop(k){
  backNight=k;
  const t=k*backLit;
  backdrop.material.color.setRGB(1-0.88*t, 1-0.82*t, 1-0.7*t).multiplyScalar(backK);
}
/** 背光幕外缘羽化到透明：缸体外露出的那圈不是一张有硬边的卡片，而是光洒在后墙上、化进房间暗处。
 * far：核心（横向 15%~85%、纵向 25% 以下）不透明；near：只羽化最外一圈（x 超出 ±3.6 / 缸沿以上 0.45 起）
 * @param {CanvasRenderingContext2D} ctx @param {boolean} near */
function featherEdges(ctx, near){
  const ramp=(/** @type {CanvasGradient} */ g, /** @type {number[][]} */ stops)=>{
    for(const [t,a] of stops) g.addColorStop(/** @type {number} */ (t), `rgba(0,0,0,${a})`);
    return g;
  };
  const hx=near ? [[0,0],[0.03,0.3],[0.075,1],[0.925,1],[0.97,0.3],[1,0]]
                : [[0,0],[0.05,0.15],[0.1,0.6],[0.15,1],[0.85,1],[0.9,0.6],[0.95,0.15],[1,0]];
  const vy=near ? [[0,0],[0.05,0.4],[0.1,1],[1,1]]
                : [[0,0],[0.08,0.2],[0.17,0.75],[0.25,1],[1,1]];
  ctx.save();
  ctx.globalCompositeOperation='destination-in';
  ctx.fillStyle=ramp(ctx.createLinearGradient(0,0,BG_W,0), hx); ctx.fillRect(0,0,BG_W,BG_H);
  ctx.fillStyle=ramp(ctx.createLinearGradient(0,0,0,BG_H), vy); ctx.fillRect(0,0,BG_W,BG_H);
  ctx.restore();
}
/** 背光磨砂屏：缸后的磨砂膜被灯从背后打亮，没有图案，岩石与草的轮廓在上面成剪影。
 * 光型 ''（缺省，白光屏）：中部最亮近白、往上下略暗；'sky'（深蓝屏）：上亮下深的钴蓝，右上几团淡云似的亮斑
 * 画布下沿在缸底以下、上沿高出缸沿 0.7（BG_NEAR），水体（沙面到水面）约占纵向 36%~85%
 * @param {CanvasRenderingContext2D} ctx @param {string} rgb @param {string} screen */
function frostedScreen(ctx, rgb, screen){
  const [r,g,b]=rgb.split(',').map(Number);
  const c=(/** @type {number} */ k, /** @type {number} */ a=1)=>`rgba(${Math.min(255,r*k)|0},${Math.min(255,g*k)|0},${Math.min(255,b*k)|0},${a})`;
  const v=ctx.createLinearGradient(0,0,0,256);
  if(screen==='sky'){
    v.addColorStop(0,c(1.5)); v.addColorStop(0.2,c(1.3)); v.addColorStop(0.45,c(1.0)); v.addColorStop(0.75,c(0.72)); v.addColorStop(1,c(0.5));
  } else {
    v.addColorStop(0,c(0.7)); v.addColorStop(0.25,c(0.95)); v.addColorStop(0.55,c(1.05)); v.addColorStop(0.8,c(0.95)); v.addColorStop(1,c(0.6));
  }
  ctx.fillStyle=v; ctx.fillRect(0,0,512,256);
  const blob=(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ rx, /** @type {number} */ ry, /** @type {number} */ a)=>{
    ctx.save(); ctx.translate(x,y); ctx.scale(1, ry/rx);
    const q=ctx.createRadialGradient(0,0,0,0,0,rx);
    q.addColorStop(0,`rgba(255,255,255,${a})`); q.addColorStop(0.55,`rgba(255,255,255,${a*0.35})`); q.addColorStop(1,'rgba(255,255,255,0)');
    ctx.fillStyle=q; ctx.fillRect(-rx,-rx,rx*2,rx*2); ctx.restore();
  };
  if(screen==='sky'){
    // 原作右侧水面下有一片发白的亮带、左上光线更强：几团压扁的柔光斑，像隔着磨砂膜的灯管
    blob(380,92,120,34,0.22); blob(440,128,80,26,0.16); blob(150,70,150,40,0.14); blob(300,60,90,22,0.12);
  } else {
    blob(256,120,260,90,0.42);                     // 屏后灯管的大光斑：中部近白
    blob(330,110,120,40,0.14);
  }
}
/** 水墨远山：雾色天光底 + 三重山（由远及近墨色渐浓，山脚化入雾里留白）+ 一轮淡日。
 * 画幅贴合背板，避免山脊伸出两侧缸框。
 * @param {CanvasRenderingContext2D} ctx @param {string} rgb */
function inkMountains(ctx, rgb){
  const [r,g,b]=rgb.split(',').map(Number);
  const sky=ctx.createLinearGradient(0,0,0,256);
  sky.addColorStop(0,`rgb(${r*0.67|0},${g*0.67|0},${b*0.67|0})`); sky.addColorStop(0.62,`rgb(${r},${g},${b})`);
  sky.addColorStop(1,`rgb(${r*0.5|0},${g*0.5|0},${b*0.5|0})`);
  ctx.fillStyle=sky; ctx.fillRect(0,0,512,256);
  ctx.fillStyle=`rgba(${Math.min(255,r+70)},${Math.min(255,g+60)},${Math.min(255,b+40)},0.35)`;   // 淡日
  ctx.beginPath(); ctx.arc(352,70,20,0,Math.PI*2); ctx.fill();
  const ridge=(/** @type {number} */ x, /** @type {number} */ base, /** @type {number} */ hgt, /** @type {number} */ f, /** @type {number} */ o)=>
    base - hgt*(0.55*vnoise(x*f+o, o)+0.3*vnoise(x*f*2.3+o, o*1.7)+0.15*vnoise(x*f*6+o, o*2.3))
      - hgt*0.6*Math.max(0, 1-Math.abs(x-o*37%512)/140)**2;     // 每重山一座主峰
  const layers=[
    // 远淡近浓、远虚近实：最远一重化在天光里（blur），近处低丘只露一道，中间留白雾
    { base:150, hgt:92,  f:0.009, o:21.4, ink:0.14, mist:0.6,  blur:2.2 },
    { base:176, hgt:104, f:0.012, o:3.1, ink:0.28, mist:0.5,  blur:1.1 },
    { base:204, hgt:78,  f:0.017, o:8.7, ink:0.46, mist:0.4,  blur:0.5 },
    { base:236, hgt:44,  f:0.026, o:15.3, ink:0.62, mist:0.5, blur:0 },
  ];
  for(const L of layers){
    ctx.filter=L.blur ? `blur(${L.blur*BG_W/512}px)` : 'none';
    // 山体：墨色自山脊向下渐淡（山腰起雾），山脊一道略深的皴线
    const top=L.base-L.hgt*1.2;
    const grad=ctx.createLinearGradient(0,top,0,L.base+10);
    const d=1-L.ink;
    grad.addColorStop(0,`rgba(${r*d*0.35|0},${g*d*0.4|0},${b*d*0.4|0},${0.55+L.ink*0.4})`);
    grad.addColorStop(L.mist,`rgba(${r*d*0.5|0},${g*d*0.55|0},${b*d*0.55|0},${0.25+L.ink*0.3})`);
    grad.addColorStop(1,`rgba(${r*0.7|0},${g*0.7|0},${b*0.7|0},0)`);
    ctx.fillStyle=grad;
    ctx.beginPath(); ctx.moveTo(0,256);
    for(let x=0;x<=512;x++) ctx.lineTo(x, ridge(x, L.base, L.hgt, L.f, L.o));
    ctx.lineTo(512,256); ctx.closePath(); ctx.fill();
    ctx.strokeStyle=`rgba(${r*0.12|0},${g*0.15|0},${b*0.15|0},${0.08+L.ink*0.2})`; ctx.lineWidth=0.65;
    ctx.beginPath();
    for(let x=0;x<=512;x++) x ? ctx.lineTo(x, ridge(x, L.base, L.hgt, L.f, L.o)) : ctx.moveTo(x, ridge(x, L.base, L.hgt, L.f, L.o));
    ctx.stroke();
  }
  ctx.filter='none';
  // 四周压暗（与其他主题同样的暗角，避免整面墙发亮抢戏）
  const v=ctx.createRadialGradient(256,140,60,256,140,300);
  v.addColorStop(0,'rgba(0,0,0,0)'); v.addColorStop(1,'rgba(0,0,0,0.75)');
  ctx.fillStyle=v; ctx.fillRect(0,0,512,256);
}
const backdrop=new THREE.Mesh(new THREE.PlaneGeometry(1,1),
  new THREE.MeshBasicMaterial({map:bgTex, fog:false, transparent:true}));   // 边缘羽化到透明（featherEdges）；仍写深度，镜头 pass 的景深不变
scene.add(backdrop);
setBackdrop('58,138,160');

/* ---------- 缸体外壳（框 / 灯具 / 底柜，随场景款式切换，见 tank-shells.js） ---------- */
/** @type {{id:string, group:THREE.Group|null, lightMat:THREE.MeshStandardMaterial|null}} */
const shell={ id:'', group:null, lightMat:null };
/** @type {any[]} */ const room=[];             // 房间地面 / 漏光 / 背光幕：自然水域时隐藏（换成户外地形与天空）
function setShell(/** @type {string} */ id){
  if(shell.id===id) return;
  if(shell.group){ tankGroup.remove(shell.group); disposeShell(shell.group); }
  const vol=boundsFor(id).volume;
  const built=buildShell(id, vol, { waterY:vol.waterY });
  if(built.natural) bed=built.group.userData.bed;
  else{
    const p=sandGeo.attributes.position;
    for(let i=0;i<p.count;i++) p.setY(i,bedHeight(id,p.getX(i),p.getZ(i)));
    bed=createBed(sandGeo,id);
    for(const g of skirtGeo) g.userData.fit();
  }
  setGround(bed.sample);
  waterMesh.position.y=vol.waterY;
  U.snowY.value=vol.waterY+0.02;
  Object.assign(shell, { id, ...built });
  tankGroup.add(built.group);
  const nat=built.natural;
  for(const m of glassPanes) m.visible=!nat;
  for(const m of room) m.visible=!nat;
  for(const m of sandParts) m.visible=!nat;
  const wx=built.group.userData.water;          // 自然水域：水面铺到浅滩上（河道铺满），岸线由地形自然遮挡
  waterMesh.scale.set(nat ? wx.x*2/TANK.W : 1, 1, nat ? wx.z*2/TANK.D : 1);
  waterUniforms.uClear.value=nat ? 1 : 0;
  // 灯带反射矩形跟随款式（几何取自各外壳的发光面；自然水域没有灯具，反射与弯月线一并关闭）
  const lr=LAMP_RECT[id] ?? LAMP_RECT.classic;
  waterUniforms.uLampOn.value=nat ? 0 : 1;
  if(!nat){
    waterUniforms.uLampY.value=lr.y;
    waterUniforms.uLampHalf.value.set(/** @type {[number,number]} */ (lr.half)[0], /** @type {[number,number]} */ (lr.half)[1]);
    waterUniforms.uLampXZ.value.set(/** @type {[number,number]} */ (lr.xz)[0], /** @type {[number,number]} */ (lr.xz)[1]);
    const b=/** @type {[number,number]} */ (lr.xz2 ?? lr.xz);
    waterUniforms.uLampXZ2.value.set(b[0], b[1]);
    waterUniforms.uLampCol.value.set(lr.col);
  }
  waterUniforms.uDepthTex.value?.dispose();      // 上一个自然水域的水深贴图
  const dp=built.group.userData.depth;
  waterUniforms.uDepthTex.value=dp?.tex ?? null;
  if(dp) waterUniforms.uDepthBox.value.copy(dp.box);
  waterUniforms.uDepthOn.value=dp ? 1 : 0;
  itemRocks=[]; fitRipples();
}
/** 水里露头的造景石（运行时给）；外壳岸石由 natural-shells 量好，低画质档藏起来的不算 @type {import('./rock-ripples.js').WetRock[]} */
let itemRocks=[];
let shellLevel=0;
function fitRipples(){
  const own=/** @type {{ i:number, n:number, rock:import('./rock-ripples.js').WetRock }[]} */ (shell.group?.userData.ripples ?? []);
  setRockRipples(waterUniforms, shell.group?.userData.flowing ? [...itemRocks, ...own.filter(o=>o.i<shellCount(o.n, shellLevel)).map(o=>o.rock)] : []);
}

/* ---------- 房间地面 ---------- */
let floorGlowMat;
{
  // 地面圆盘边缘羽化：远处原来露出一道清晰的圆弧地平线（圆盘外是纯色背景），径向 alphaMap 让地面化进房间暗处
  const floorFade=(()=>{
    const cv=document.createElement('canvas'); cv.width=cv.height=128;
    const ctx=/** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    const g=ctx.createRadialGradient(64,64,0,64,64,64);
    g.addColorStop(0,'#fff'); g.addColorStop(0.5,'#fff'); g.addColorStop(0.78,'#777'); g.addColorStop(1,'#000');
    ctx.fillStyle=g; ctx.fillRect(0,0,128,128);
    return new THREE.CanvasTexture(cv);
  })();
  const floor=new THREE.Mesh(new THREE.CircleGeometry(14,48).rotateX(-Math.PI/2),
    new THREE.MeshStandardMaterial({color:0x0e0f12, roughness:0.62, metalness:0.2, alphaMap:floorFade, transparent:true}));
  floor.position.y=-0.75;
  floor.receiveShadow=true;
  floor.renderOrder=-10;                          // 变透明后仍要先于玻璃 / 水面画，否则缸后的地面会盖在玻璃上
  scene.add(floor); room.push(floor);
  // 柜脚接地阴影：柜子底下一圈柔和的暗晕（椭圆径向渐变，沿缸的长边拉长），柜子不再像悬在地面上。
  // 先于下面的漏光加色绘制，漏光仍压在它上面
  const aoTex=(()=>{
    const cv=document.createElement('canvas'); cv.width=cv.height=128;
    const ctx=/** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    const g=ctx.createRadialGradient(64,64,10,64,64,64);
    g.addColorStop(0,'rgba(0,0,0,0.85)'); g.addColorStop(0.55,'rgba(0,0,0,0.45)'); g.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=g; ctx.fillRect(0,0,128,128);
    return new THREE.CanvasTexture(cv);
  })();
  const ao=new THREE.Mesh(new THREE.PlaneGeometry(7.6,3.9).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({map:aoTex, transparent:true, depthWrite:false, fog:false}));
  ao.position.y=-0.7495;
  scene.add(ao); room.push(ao);
  // 地面光晕：缸体透出的水色漏光，把柜子"落"在地上
  const glowTex=(()=>{
    const cv=document.createElement('canvas'); cv.width=cv.height=256;
    const ctx=/** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    const r=ctx.createRadialGradient(128,128,0,128,128,128);
    r.addColorStop(0,'rgba(70,170,200,0.32)'); r.addColorStop(0.5,'rgba(40,110,140,0.12)'); r.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=r; ctx.fillRect(0,0,256,256);
    const tex=new THREE.CanvasTexture(cv); tex.colorSpace=THREE.SRGBColorSpace;
    return tex;
  })();
  floorGlowMat=new THREE.MeshBasicMaterial({map:glowTex, transparent:true, depthWrite:false,
    blending:THREE.AdditiveBlending, fog:false});
  const glow=new THREE.Mesh(new THREE.PlaneGeometry(9,5).rotateX(-Math.PI/2), floorGlowMat);
  glow.position.y=-0.748;
  scene.add(glow); room.push(glow);
}
room.push(backdrop);
setShell('classic');
/** @param {import('./bed.js').Foot[]} feet */
function sculpt(feet){
  if(!bed.sculpt(feet)) return false;
  if(!shell.group?.userData.bed){
    for(const g of skirtGeo) g.userData.fit();
    grains.fit();
  }else shell.group.userData.fitPebbles?.();
  return true;
}
  return { tankGroup, waterUniforms, glassHigh, glassLow, sandMat, waterMesh, floorGlowMat, setSandColors, setBackdrop, dimBackdrop, shell, setShell, sculpt,
    /** 自然水域外壳的草/石密度跟画质档。玻璃缸上没有标记，遍历是空操作 @param {number} level */
    applyDensity(level){ shellLevel=level; if(shell.group) applyShellDensity(shell.group, level); fitRipples(); },
    /** 造景石里露出水面的那些（只有流水的水域会用） @param {import('./rock-ripples.js').WetRock[]} rocks */
    setWetRocks(rocks){ itemRocks=rocks; fitRipples(); },
    get flowing(){ return !!shell.group?.userData.flowing; },
    /** 沙面立体颗粒数量跟画质档（最低档不画） @param {number} level */
    setGrainLevel(level){ grains.setLevel(level); } };
}
