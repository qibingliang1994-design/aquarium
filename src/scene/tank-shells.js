// @ts-check
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { sstep, vnoise } from '../utils.js';
import { isNatural } from '../scenes/tank-styles.js';
import { buildNaturalShell } from './natural-shells.js';
import { buildMing } from './ming-shell.js';
import { buildAda } from './ada-shell.js';
import { mergeStaticMeshes } from './static-merge.js';

/* ================================================================
 * 缸体外壳（随场景切换）：框 / 玻璃边 / 灯具 / 底柜
 * 玻璃面板、水面、沙床、房间地面在 tank.js 里，所有款式共用
 * 每个 build 返回 { group, lightMat }；lightMat = 灯具发光面（昼夜调光用）
 * ================================================================ */

let W=0, H=0, D=0, T=0;                 // 缸体外尺寸，由 buildShell 传入（避免与 tank.js 循环依赖）
const CAB_H=0.72, CAB_Y=-0.38;          // 柜体高度与中心（顶面 ≈ -0.02，地面 -0.75）

/* ---------- 程序化木纹（按 key 缓存，跨场景复用） ---------- */
/** @type {Map<string, {map:THREE.CanvasTexture, bumpMap:THREE.CanvasTexture, roughnessMap:THREE.CanvasTexture}>} */
const TEX=new Map();
/** @param {string} key @param {number} base @param {number} dark @param {any} [opts] */
function woodTexture(key, base, dark, opts={}){
  return woodMaps(key, base, dark, opts).map;
}
/** @param {string} key @param {number} base @param {number} dark @param {{lines?:number, warp?:number}} [opts] */
function woodMaps(key, base, dark, { lines=26, warp=2.2 }={}){
  const cached=TEX.get(key);
  if(cached) return cached;
  const w=1024, h=256;
  const layer=()=>{
    const cv=document.createElement('canvas'); cv.width=w; cv.height=h;
    const ctx=/** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
    const tex=new THREE.CanvasTexture(cv);
    tex.anisotropy=8;
    return { ctx, img:ctx.createImageData(w,h), tex };
  };
  const color=layer(), bump=layer(), rough=layer();
  const d=color.img.data, heights=bump.img.data, roughness=rough.img.data;
  // 画布字节是 sRGB：按温润漆面曲线适当压深（避免全转 sRGB 后红木发粉、白蜡发灰、橡木发飘）
  const toWood=(/** @type {number} */ hex)=>{
    const c=new THREE.Color(hex).convertLinearToSRGB();
    return { r:Math.pow(c.r,1.48), g:Math.pow(c.g,1.48), b:Math.pow(c.b,1.48) };
  };
  const a=toWood(base), b=toWood(dark);
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    // 顺纹扭曲共用同一坐标，晚材渐深，导管在早材处更显眼。
    const band=vnoise(x*0.003,y*0.016);
    const grain=y + (band-0.5)*warp*6 + (vnoise(x*0.012,y*0.034)-0.5)*1.7;
    const phase=grain/h*lines + vnoise(x*0.002,grain*0.07)*0.85;
    const ring=0.5-0.5*Math.cos(phase*Math.PI*2);
    const fiber=vnoise(x*0.033,grain*0.82);
    const pore=sstep(0.7,0.95,fiber)*(1-0.65*ring);
    const late=ring*ring*(0.6+0.4*band);
    const k=Math.min(1,0.08+0.44*late+0.20*fiber+0.24*pore+0.18*band);
    const warmth=(vnoise(x*0.004+7,grain*0.028)-0.5)*0.08;
    const i=(y*w+x)*4;
    d[i]=Math.min(255,(a.r+(b.r-a.r)*k)*(1+warmth)*255);
    d[i+1]=Math.min(255,(a.g+(b.g-a.g)*k)*255);
    d[i+2]=Math.min(255,(a.b+(b.b-a.b)*k)*(1-warmth)*255);
    d[i+3]=255;
    // 早材导管微凹偏哑，致密晚材微凸且更易抛光。高度和粗糙度都按线性值写入。
    heights[i]=heights[i+1]=heights[i+2]=Math.max(0,Math.min(255,(0.52+0.34*late-0.46*pore-0.10*fiber)*255));
    roughness[i]=roughness[i+1]=roughness[i+2]=Math.max(0,Math.min(255,(0.78-0.24*late+0.16*pore+0.09*fiber)*255));
    heights[i+3]=roughness[i+3]=255;
  }
  for(const { ctx, img } of [color,bump,rough]) ctx.putImageData(img,0,0);
  color.tex.colorSpace=THREE.SRGBColorSpace;
  bump.tex.colorSpace=rough.tex.colorSpace=THREE.NoColorSpace;
  const maps={ map:color.tex, bumpMap:bump.tex, roughnessMap:rough.tex };
  TEX.set(key, maps);
  return maps;
}

/** 合批后用世界坐标保持拉丝间距，不随各个盒子的 UV 拉伸。
 * @param {number} color @param {number} roughness @param {number} metalness */
function brushedMetal(color, roughness, metalness){
  const mat=new THREE.MeshStandardMaterial({ color, roughness, metalness });
  mat.customProgramCacheKey=()=>'shell_brushed';
  mat.onBeforeCompile=sh=>{
    sh.fragmentShader=sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      vec3 brushPos = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
      vec3 brushN = abs((vec4(vNormal, 0.0) * viewMatrix).xyz);
      float track = (brushN.y > 0.7 ? brushPos.z : brushPos.y) * 180.0;
      float fadeBrush = 1.0 - smoothstep(0.22, 0.8, fwidth(track));
      float stripe = mix(rand(vec2(floor(track), 0.0)), rand(vec2(floor(track)+1.0, 0.0)),
                         smoothstep(0.0, 1.0, fract(track))) - 0.5;
      roughnessFactor += stripe * 0.15 * fadeBrush;
      diffuseColor.rgb *= 1.0 + stripe * 0.12 * fadeBrush;`);
  };
  return mat;
}

/** 保留物理材质的环境高光，掠射时提高它在透明混合中的权重。
 * @param {number} color @param {number} opacity */
function polishedGlass(color, opacity){
  const mat=new THREE.MeshPhysicalMaterial({ color, roughness:0.065, ior:1.5, clearcoat:0.42, clearcoatRoughness:0.08,
    transparent:true, opacity, depthWrite:false, envMapIntensity:1.2 });
  mat.customProgramCacheKey=()=>'shell_polished_glass';
  mat.onBeforeCompile=sh=>{
    sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>', `
      float grazing = 1.0 - clamp(abs(dot(geometryNormal, geometryViewDir)), 0.0, 1.0);
      float rim = pow(max(grazing, 0.0), 5.0) * (1.0 - smoothstep(0.35, 0.9, fwidth(grazing)));
      diffuseColor.a = mix(diffuseColor.a, 0.76, rim);
      #include <opaque_fragment>`);
  };
  return mat;
}

/* ---------- 小工具 ---------- */
function kit(/** @type {any} */ group){
  const box=(/** @type {any} */ mat,/** @type {number} */ w,/** @type {number} */ h,/** @type {number} */ d,/** @type {number} */ x,/** @type {number} */ y,/** @type {number} */ z,/** @type {number} */ round=0)=>{
    const g=round ? new RoundedBoxGeometry(w,h,d,3,round) : new THREE.BoxGeometry(w,h,d);
    const m=new THREE.Mesh(g,mat); m.position.set(x,y,z);
    m.castShadow=m.receiveShadow=true; group.add(m); return m;
  };
  return { box };
}
const lightPanel=(/** @type {any} */ color)=>new THREE.MeshStandardMaterial({ color:0x111111, emissive:color, emissiveIntensity:2.8 });
// 底柜通用：柜体 + 三扇门板（门缝即阴影）+ 内凹踢脚
/** @param {any} group @param {any} opts */
function cabinet(group, { body, door, kick=0x050506, doors=3, handle=null, inset=0.04, CW=W+0.3, CD=D+0.3 }){
  const { box }=kit(group);
  box(body, CW, CAB_H-0.06, CD, 0, CAB_Y+0.03, 0, 0.02);
  box(new THREE.MeshStandardMaterial({ color:kick, roughness:0.9 }), CW-inset*2, 0.06, CD-inset*2, 0, CAB_Y-CAB_H/2+0.03, 0);
  const dw=(CW-0.04)/doors;
  for(let i=0;i<doors;i++){
    const x=-CW/2+0.02+dw*(i+0.5);
    box(door, dw-0.012, CAB_H-0.11, 0.022, x, CAB_Y+0.035, CD/2+0.011, 0.006);
    if(handle) box(handle, 0.012, 0.16, 0.018, x+(i<doors/2?dw/2-0.07:-dw/2+0.07), CAB_Y+0.12, CD/2+0.03, 0.005);
  }
}
// 超白玻璃的边：迎光处透出淡淡的青绿色（低铁玻璃的真实特征）
function glassEdges(/** @type {any} */ group){
  const mat=polishedGlass(0x91ded0, 0.44);
  const { box }=kit(group);
  for(const sz of [-1,1]) box(mat, W, 0.006, T, 0, H+0.003, sz*(D/2-T/2));
  for(const sx of [-1,1]) box(mat, T, 0.006, D-2*T, sx*(W/2-T/2), H+0.003, 0);
  for(const sx of [-1,1]) for(const sz of [-1,1]) box(mat, T*0.9, H, 0.004, sx*(W/2-T/2), H/2, sz*(D/2+0.001));
}
// 玻璃内角默认用透明硅胶，礁缸传入黑胶。
function siliconeSeams(/** @type {any} */ group, mat=new THREE.MeshStandardMaterial({
  color:0xb5d6ce, roughness:0.34, transparent:true, opacity:0.25, depthWrite:false,
})){
  const { box }=kit(group);
  const r=0.012;
  for(const sx of [-1,1]) for(const sz of [-1,1]) box(mat, r, H-0.01, r, sx*(W/2-T-r/2), H/2, sz*(D/2-T-r/2));
  for(const sz of [-1,1]) box(mat, W-2*T, r, r, 0, T+r/2, sz*(D/2-T-r/2));
  for(const sx of [-1,1]) box(mat, r, r, D-2*T, sx*(W/2-T-r/2), T+r/2, 0);
}
// 吊线：从灯具两端直上天花（画面外）
function cables(/** @type {any} */ group, /** @type {any} */ xs, /** @type {number} */ y0, /** @type {number} */ z){
  const mat=new THREE.MeshStandardMaterial({ color:0x2a2c30, roughness:0.4, metalness:0.6 });
  for(const x of xs){
    const c=new THREE.Mesh(new THREE.CylinderGeometry(0.004,0.004,6,5), mat);
    c.position.set(x, y0+3, z); group.add(c);
  }
}

/* ================================================================ */
const BUILDERS={
  // 经典黑框：金属包边立柱 + 一体灯罩 + 深色烤漆柜（v1.0 以来的外观）
  classic(/** @type {any} */ group){
    const { box }=kit(group);
    const trim=brushedMetal(0x1e2228, 0.32, 0.68);
    box(trim, W+0.06, 0.07, D+0.06, 0, 0.02, 0);
    for(const sx of [-1,1]) for(const sz of [-1,1]) box(trim, 0.06, H, 0.06, sx*(W/2+0.005), H/2, sz*(D/2+0.005));
    box(trim, W+0.08, 0.12, 0.6, 0, H+0.1, -(D/2-0.28));
    const lightMat=lightPanel(0xfff2dd);
    const strip=new THREE.Mesh(new THREE.PlaneGeometry(W*0.92,0.42), lightMat);
    strip.rotation.x=Math.PI/2; strip.position.set(0,H+0.039,-(D/2-0.28)); group.add(strip);
    const paint=new THREE.MeshPhysicalMaterial({ color:0x1b1e24, roughness:0.36, clearcoat:0.62, clearcoatRoughness:0.22 });
    cabinet(group, { body:paint, door:paint });
    return lightMat;
  },

  // 超白开缸：无框玻璃 + 硅胶缝 + 发泡垫 + 吊装铝灯 + 橡木柜
  rimless(/** @type {any} */ group){
    const { box }=kit(group);
    glassEdges(group);
    siliconeSeams(group);
    box(new THREE.MeshStandardMaterial({ color:0x1b1d20, roughness:0.95 }), W+0.02, 0.022, D+0.02, 0, -0.009, 0);
    // 吊灯：拉丝铝灯体 + 下方发光面 + 两根吊线
    const alu=brushedMetal(0xb9bec4, 0.32, 0.9);
    const ly=H+0.52;
    box(alu, W*0.94, 0.03, 0.2, 0, ly, -0.05, 0.012);
    const lightMat=lightPanel(0xfff8ee);
    const panel=new THREE.Mesh(new THREE.PlaneGeometry(W*0.9,0.15), lightMat);
    panel.rotation.x=Math.PI/2; panel.position.set(0, ly-0.016, -0.05); group.add(panel);
    cables(group, [-W*0.4, W*0.4], ly, -0.05);
    const oak=woodMaps('oak', 0xc9a173, 0x8e653f);
    const body=new THREE.MeshStandardMaterial({ ...oak, bumpScale:0.72, roughness:0.68 });
    const door=new THREE.MeshStandardMaterial({ ...oak, bumpScale:0.64, roughness:0.60 });
    cabinet(group, { body, door, doors:2, kick:0x1a120b });
    return lightMat;
  },

  // 海水礁缸：加强顶框 + 回水弯管 + 造浪泵 + 双灯盘（蓝白）+ 白色烤漆柜
  reef(/** @type {any} */ group){
    const { box }=kit(group);
    const black=new THREE.MeshStandardMaterial({ color:0x0d0f12, roughness:0.45, metalness:0.2 });
    const bw=0.07;
    for(const sz of [-1,1]) box(black, W+0.02, 0.035, bw, 0, H-0.012, sz*(D/2-bw/2+0.01));
    for(const sx of [-1,1]) box(black, bw, 0.035, D-2*bw+0.02, sx*(W/2-bw/2+0.01), H-0.012, 0);
    box(black, W+0.04, 0.06, D+0.04, 0, 0.015, 0);
    siliconeSeams(group, black);
    // 回水弯管（挂在后玻璃上沿，喷口朝前下）
    const pipe=new THREE.MeshPhysicalMaterial({ color:0x191d22, roughness:0.39, clearcoat:0.36, clearcoatRoughness:0.21 });
    for(const x of [-1.2, 1.25]){
      const curve=new THREE.CatmullRomCurve3([new THREE.Vector3(x,H+0.12,-D/2-0.05), new THREE.Vector3(x,H+0.1,-D/2+0.06),
        new THREE.Vector3(x,H-0.12,-D/2+0.07), new THREE.Vector3(x+0.02,H-0.22,-D/2+0.16)]);
      const m=new THREE.Mesh(new THREE.TubeGeometry(curve,20,0.022,10), pipe); m.castShadow=true; group.add(m);
    }
    // 造浪泵：吸在后玻璃上的圆形泵体 + 格栅
    const pump=new THREE.Mesh(new THREE.CylinderGeometry(0.075,0.085,0.09,24).rotateX(Math.PI/2), pipe);
    pump.position.set(-1.75, 1.45, -D/2+T+0.045); pump.castShadow=true; group.add(pump);
    const grill=new THREE.Mesh(new THREE.TorusGeometry(0.055,0.006,6,24), new THREE.MeshStandardMaterial({ color:0x31373d, roughness:0.3 }));
    grill.position.set(-1.75, 1.45, -D/2+T+0.092); group.add(grill);
    // 双灯盘：深色灯壳 + 蓝白发光面 + 吊杆
    const shell=brushedMetal(0x1c1f24, 0.35, 0.5);
    const lightMat=lightPanel(0xcfe0ff);
    const ly=H+0.46;
    for(const x of [-1.15, 1.15]){
      box(shell, 0.62, 0.05, 0.5, x, ly, -0.05, 0.02);
      const p=new THREE.Mesh(new THREE.CircleGeometry(0.2,32), lightMat);
      p.rotation.x=Math.PI/2; p.position.set(x, ly-0.026, -0.05); group.add(p);
    }
    cables(group, [-1.15, 1.15], ly, -0.05);
    const lacquer=new THREE.MeshPhysicalMaterial({ color:0xe1e4e6, roughness:0.34, clearcoat:0.78, clearcoatRoughness:0.19 });
    cabinet(group, { body:lacquer, door:lacquer, doors:3, kick:0x101114 });
    return lightMat;
  },

  // 和风木框：胡桃木上下框与立柱 + 木质灯檐（暖光）+ 竖格栅柜
  zen(/** @type {any} */ group){
    const { box }=kit(group);
    const walnut=woodMaps('walnut', 0x8c5f3c, 0x4a2c18, { lines:18, warp:3 });
    const CW=W+0.3, CD=D+0.3;
    for(const tex of Object.values(walnut)) tex.wrapT=THREE.MirroredRepeatWrapping;
    const wood=new THREE.MeshPhysicalMaterial({ ...walnut, bumpScale:0.34, roughness:0.59, clearcoat:0.3, clearcoatRoughness:0.32 });
    // 合批后只有格栅突出柜面。沿竖条取连续木纹，避免每根都缩放并重复整张贴图。
    wood.customProgramCacheKey=()=>'shell_walnut_maps';
    wood.onBeforeCompile=sh=>{
      sh.uniforms.uCabFront={ value:CD/2 };
      sh.vertexShader='uniform float uCabFront;\n'+sh.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        if(position.z > uCabFront + 0.0005) {
          vMapUv = vec2(0.75 + position.y, position.x * 1.6);
          vBumpMapUv = vMapUv;
          vRoughnessMapUv = vMapUv;
        }`);
    };
    for(const sz of [-1,1]) box(wood, W+0.14, 0.09, 0.07, 0, H+0.01, sz*(D/2+0.02), 0.01);
    for(const sx of [-1,1]) box(wood, 0.07, 0.09, D+0.11, sx*(W/2+0.035), H+0.01, 0, 0.01);
    box(wood, W+0.16, 0.12, D+0.14, 0, 0.04, 0, 0.012);
    for(const sx of [-1,1]) for(const sz of [-1,1]) box(wood, 0.07, H, 0.07, sx*(W/2+0.035), H/2, sz*(D/2+0.02), 0.008);
    // 灯檐：架在后框上的木板 + 暖光灯条
    box(wood, W+0.2, 0.06, 0.7, 0, H+0.2, -(D/2-0.3), 0.01);
    for(const sx of [-1,1]) box(wood, 0.06, 0.16, 0.06, sx*(W/2-0.1), H+0.11, -(D/2-0.06));
    const lightMat=lightPanel(0xffdcae);
    const strip=new THREE.Mesh(new THREE.PlaneGeometry(W*0.92,0.5), lightMat);
    strip.rotation.x=Math.PI/2; strip.position.set(0, H+0.168, -(D/2-0.3)); group.add(strip);
    // 格栅柜：深色柜体 + 竖木条
    const dark=new THREE.MeshStandardMaterial({ color:0x140d08, roughness:0.8 });
    box(wood, CW, CAB_H-0.06, CD, 0, CAB_Y+0.03, 0, 0.02);
    box(dark, CW-0.12, CAB_H-0.2, 0.01, 0, CAB_Y+0.03, CD/2+0.002);
    const n=34, gap=(CW-0.12)/n;
    for(let i=0;i<n;i++) box(wood, gap*0.55, CAB_H-0.2, 0.03, -CW/2+0.06+gap*(i+0.5), CAB_Y+0.03, CD/2+0.016);
    const stone=new THREE.MeshStandardMaterial({ color:0x756f66, roughness:0.84 });
    stone.customProgramCacheKey=()=>'shell_stone';
    stone.onBeforeCompile=sh=>{
      sh.fragmentShader=sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        vec3 stoneP = cameraPosition + (vec4(-vViewPosition, 0.0) * viewMatrix).xyz;
        vec2 mineral = (stoneP.xy + stoneP.z * vec2(0.43, 0.88)) * 86.0;
        float speck = (rand(floor(mineral)) - 0.5) * (1.0 - smoothstep(0.2, 0.7, length(fwidth(mineral))));
        diffuseColor.rgb *= 1.0 + 0.32 * speck;
        roughnessFactor -= 0.16 * speck;`);
    };
    box(stone, CW+0.08, 0.05, CD+0.08, 0, CAB_Y-CAB_H/2+0.02, 0);   // 石材底座
    return lightMat;
  },

  // 明式红木：紫檀推光漆框 + 翘头灯檐 + 宫灯 + 回纹牙板、团花门心、马蹄足的明式柜（ming-shell.js）
  ming(/** @type {any} */ group){
    return buildMing(group, { W, H, D, CAB_H, CAB_Y, box:kit(group).box, woodTexture, woodMaps, lightPanel });
  },

  // ADA 水景缸：超白无框 + 玻璃 Lily Pipe + 方形铝吊灯 + 白蜡木柜（ada-shell.js）
  ada(/** @type {any} */ group){
    return buildAda(group, { W, H, D, T, CAB_H, CAB_Y, box:kit(group).box, woodTexture, woodMaps, lightPanel, cabinet, glassEdges, siliconeSeams, cables, polishedGlass, brushedMetal });
  },
};

/** 构建外壳；未知款式回退经典。自然水域没有灯具发光面（lightMat=null），natural=true 时 tank.js 隐藏玻璃与房间
 * @param {string} id @param {{W:number,H:number,D:number,glass:number}} dims @param {{waterY:number}} world */
export function buildShell(id, dims, world){
  ({ W, H, D, glass:T }=dims);
  if(isNatural(id)){
    const group=buildNaturalShell(id, dims, world);
    group.name=`tank-shell-${id}`;
    return { group, lightMat:null, natural:true };
  }
  const group=new THREE.Group();
  group.name=`tank-shell-${id}`;
  const lightMat=(/** @type {any} */ (BUILDERS)[id] ?? /** @type {any} */ (BUILDERS).classic)(group);
  // HDR 场景色的 1-alpha 标记泛光源，普通不透明表面保持 alpha=1。
  lightMat.onBeforeCompile=(/** @type {any} */ sh)=>{
    sh.fragmentShader=sh.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.a=0.;');
  };
  mergeStaticMeshes(group);                        // 共用材质的小盒子合成一个网格：少绘制（阴影 pass 同样受益）
  return { group, lightMat, natural:false };
}

/** 释放外壳（木纹贴图按 key 缓存，不释放） */
export function disposeShell(/** @type {any} */ group){
  group.traverse((/** @type {any} */ o)=>{
    if(!o.isMesh) return;
    o.geometry.dispose();
    if(!o.userData.sharedMat) o.material.dispose();     // 水草材质是跨物件共享的
    if(o.isInstancedMesh) o.dispose();
  });
}
