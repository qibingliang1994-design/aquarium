// @ts-check
import * as THREE from 'three';
import { media, RANK, isCached } from '../../systems/media-queue.js';
import { loadTexSample } from './tex-sample.js';

/* ================================================================
 * 照片级 PBR 表面贴图（素材：SkentSun/aquarium-editor，MIT，public/tex/）
 * - 三平面映射（triplanar）按物件局部坐标采样 albedo+法线：程序化几何没有 UV 也能贴，
 *   纹理跟着物件走（拖动/旋转不游移），实例共享几何时同贴图
 * - 加载完成前用 1×1 占位（albedo 关闭、法线全平），材质保持原本的程序化外观；
 *   uniform 是共享引用，贴图到位后改 value 热替换，不触发重编译
 * - 组合式注入：与 injectCaustics / injectSurfaceDetail 叠加（各自重发
 *   `#include <…>` 锚点，顺序无关），customProgramCacheKey 串接防程序串味
 * - 2048² WebP 交给浏览器后台线程解码：直接上传 <img> 会在主线程同步解码，老设备每张卡近半秒
 * ================================================================ */

const loader=new THREE.TextureLoader();

/** 旧 Safari / Firefox 不认下面的解码选项，门槛与 three 的 GLTFLoader 相同 */
function canDecodeOffThread(){
  if(typeof createImageBitmap!=='function') return false;
  const ua=navigator.userAgent, v=Number(/(?:Firefox|Version)\/(\d+)/.exec(ua)?.[1] ?? 0);
  if(ua.includes('Firefox')) return v>=98;
  return !/^((?!chrome|android).)*safari/i.test(ua) || v>=17;
}

/** 位图进显卡后换回压缩原图：位图每张常驻 16 MB，<img> 只占文件大小，上下文恢复时 three 照样能重传
 * @param {THREE.Texture} t @param {ImageBitmap} bitmap @param {Blob} blob */
function releaseAfterUpload(t,bitmap,blob){
  t.onUpdate=()=>{
    t.onUpdate=null;
    const img=new Image(), url=URL.createObjectURL(blob);
    img.onload=()=>{ URL.revokeObjectURL(url); t.image=img; t.flipY=true; bitmap.close(); };   // 不加版本号，不会重传
    img.onerror=()=>URL.revokeObjectURL(url);   // 换不回来就留着位图
    img.src=url;
  };
}

/** 加载一张贴图。后台解码走不通（不支持、断网、解码失败）都退回 <img>，由它决定成败
 * @param {string} url @param {(t:THREE.Texture)=>void} ok @param {()=>void} fail */
function loadTexture(url,ok,fail){
  const viaImg=()=>{ loader.load(url,ok,undefined,fail); };
  if(!canDecodeOffThread()) return viaImg();
  // 低优先级与 <img> 相同，慢网下不和首帧要用的模型抢带宽
  fetch(url,/** @type {RequestInit} */ ({ priority:'low' })).then(async r=>{
    if(!r.ok) throw new Error(`${r.status}`);
    const blob=await r.blob();
    // WebGL 上传 ImageBitmap 时不理会 flipY / 预乘 / 色彩转换，都在解码时定好
    const bitmap=await createImageBitmap(blob,{ imageOrientation:'flipY', premultiplyAlpha:'none', colorSpaceConversion:'none' });
    const t=new THREE.Texture(bitmap);
    t.flipY=false; t.needsUpdate=true;
    releaseAfterUpload(t,bitmap,blob);
    return t;
  }).then(ok,viaImg);
}

/** @type {Map<string, { map:THREE.Texture, nor:THREE.Texture, loaded:boolean, failed:boolean, sample?:THREE.Texture[], listeners:((p:any)=>void)[] }>} */
const cache=new Map();

const placeholder=(/** @type {number[]} */ rgba,/** @type {boolean} */ srgb)=>{
  const t=new THREE.DataTexture(new Uint8Array(rgba),1,1);
  t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;
  t.needsUpdate=true;
  return t;
};

/** albedo+法线 对：tex/<name>.webp + tex/<name>_n.webp，立即可用（加载完成前是占位） */
export function surfacePair(/** @type {string} */ name){
  let p=cache.get(name);
  if(p) return p;
  /** @type {any} */
  p={ map:placeholder([255,255,255,255],true), nor:placeholder([128,128,255,255],false), loaded:false, failed:false, listeners:[] };
  cache.set(name,p);
  let left=2, settle=()=>{};
  const done=()=>{
    if(--left>0) return;
    p.loaded=true; p.failed&&=!p.sample;           // 原图没取到但有小样：留着小样
    for(const f of p.listeners.splice(0)) f(p);
    for(const t of p.sample ?? []) if(t!==p.map && t!==p.nor) t.dispose();
    settle();
  };
  const load=(/** @type {boolean} */ srgb)=>{
    loadTexture(`tex/${name}${srgb?'':'_n'}.webp`,t=>{
      t.colorSpace=srgb?THREE.SRGBColorSpace:THREE.NoColorSpace;
      t.wrapS=t.wrapT=THREE.RepeatWrapping;
      t.anisotropy=8;
      if(srgb) p.map=t; else p.nor=t;
      done();
    },()=>{ p.failed=true; done(); });   // 仍通知监听者，着色时不放大白色占位图
  };
  // 首访先贴小样，原图排在后面；原图已在离线缓存里就不取小样
  media.add(RANK.TEX_SAMPLE,async()=>{ if(!await isCached(`tex/${name}.webp`)) await loadTexSample(name,p,loader); }).catch(()=>{});
  media.add(RANK.TANK,()=>new Promise(ok=>{ settle=()=>ok(undefined); load(true); load(false); }));
  return p;
}

/** 贴图到位回调（已加载则立即执行；先到的是小样时会调两次） */
export function onTexPair(/** @type {any} */ p,/** @type {(pair:any)=>void} */ f){
  if(p.loaded || p.sample) f(p);
  if(!p.loaded) p.listeners.push(f);
}

/**
 * 三平面 PBR 表面：albedo 乘进漫反射（uTexGain 补偿贴图平均亮度），法线按主轴平面 UV 采样、
 * 屏幕导数重建切线系后扰动。scale：每单位长度的平铺次数；k：法线强度；gain：albedo 增益；
 * world：按世界坐标而不是物件局部坐标采样（实例化小单元用）
 */
export function injectSurfaceTex(/** @type {any} */ mat,/** @type {{ name:string, scale?:number, k?:number, gain?:number, key?:string, world?:boolean, stoneMid?:number }} */
  { name, scale=2.6, k=1.1, gain=1.8, key='stex', world=false, stoneMid=0 }){
  const pair=surfacePair(name);
  // 共享 uniform 引用：贴图加载完成后只改 .value，所有已编译的程序立即生效
  const uni={ tMap:{ value:pair.map }, tNor:{ value:pair.nor }, uTexOn:{ value:pair.loaded && !pair.failed?1:0 },
    uTexS:{ value:scale }, uTexK:{ value:k }, uTexGain:{ value:gain } };
  onTexPair(pair,(/** @type {any} */ t)=>{ uni.tMap.value=t.map; uni.tNor.value=t.nor; uni.uTexOn.value=t.failed?0:1; });
  const prev=mat.onBeforeCompile, prevKey=mat.customProgramCacheKey?.() ?? '';
  mat.customProgramCacheKey=()=>`${prevKey}_${key}${stoneMid ? '_stone'+stoneMid : ''}`;
  mat.onBeforeCompile=(/** @type {any} */ sh)=>{
    prev?.(sh);
    Object.assign(sh.uniforms, uni);
    sh.vertexShader='varying vec3 vOPos, vONrm;\n'
      +sh.vertexShader.replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      ${world ? `// 世界坐标：实例化的小单元（苔藓绒团）各自采到不同的一块，不会每团贴同一片
      #ifdef USE_INSTANCING
        vOPos = ( modelMatrix * instanceMatrix * vec4( position, 1.0 ) ).xyz;
      #else
        vOPos = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
      #endif` : 'vOPos = position;'}
      vONrm = objectNormal;`);
    sh.fragmentShader=`uniform sampler2D tMap, tNor; uniform float uTexS, uTexK, uTexGain, uTexOn;
varying vec3 vOPos, vONrm;
vec3 planeSlope(vec2 uv, vec3 a, vec3 b){
  vec2 dx=dFdx(uv), dy=dFdy(uv);
  vec3 T=a*dx.x+b*dy.x, B=a*dx.y+b*dy.y;
  vec2 slope=texture2D(tNor,uv).xy*2.-1.;
  return (T*slope.x+B*slope.y)*inversesqrt(max(max(dot(T,T),dot(B,B)),1e-18));
}\n`
      +sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 w3 = vONrm*vONrm; w3 *= w3; w3 /= max(w3.x + w3.y + w3.z, 1e-6);
        vec2 uvx = vOPos.zy * uTexS, uvy = vOPos.xz * uTexS, uvz = vOPos.xy * uTexS;
        vec3 alb = texture2D( tMap, uvx ).rgb * w3.x + texture2D( tMap, uvy ).rgb * w3.y + texture2D( tMap, uvz ).rgb * w3.z;
        diffuseColor.rgb *= mix( vec3( 1.0 ), alb * uTexGain, uTexOn );
        // 每个投影面独立转到观察空间再混合。直接混合 UV 会在转角拉花。
        vec3 a=cross(dFdy(-vViewPosition),normal), b=cross(normal,dFdx(-vViewPosition));
        vec3 slope=planeSlope(uvx,a,b)*w3.x+planeSlope(uvy,a,b)*w3.y+planeSlope(uvz,a,b)*w3.z;
        normal=normalize(normal+slope*(0.72*uTexK*uTexOn));
        ${stoneMid ? `// 按各石材线性亮度中位数区分湿润断面和吸光孔隙。局部原点随摆放贴底。
        float level=dot(alb,vec3(0.3333))*uTexGain;
        float relief=smoothstep(0.5*${stoneMid},1.35*${stoneMid},level);
        float resolved=1.-smoothstep(0.012,0.055,length(fwidth(vOPos))*uTexS);
        float face=mix(0.5,relief,uTexOn*resolved);
        float foot=1.-smoothstep(-0.01,0.064,vOPos.y+0.016*(face-0.5));
        diffuseColor.rgb*=(0.73+0.34*face)*(1.-0.29*foot);
        roughnessFactor=clamp(roughnessFactor+0.1+0.09*foot-0.32*face,0.36,1.);`
        : 'roughnessFactor=clamp(roughnessFactor+uTexOn*(0.08-0.19*clamp(alb.g*uTexGain,0.,1.)),0.42,1.);'}
      }`);
  };
  return mat;
}

/**
 * UV 照片表面（沉木：几何自带顺枝条的 UV，u 绕枝一周、v 沿弧长，木纹顺着枝条走）：albedo+法线按 uv 采样，
 * 屏幕导数重建切线系。bark：第二对贴图按顶点属性 aBark 混合（沉木上残留的树皮片），scale 须为整数（绕一周无接缝）
 * aBark<0 是断口端面：vTexUv 换成以半径为单位的截面坐标，不采侧面照片，画年轮与径向裂纹
 * @param {any} mat
 * @param {{ name:string, k?:number, gain?:number, key?:string, bark?:{ name:string, scale:number, k:number, gain:number } }} o
 */
export function injectUvTex(mat, { name, k=1, gain=1.8, key='uvtex', bark }){
  const pair=surfacePair(name), bp=bark ? surfacePair(bark.name) : pair;
  const uni={ tUvMap:{ value:pair.map }, tUvNor:{ value:pair.nor }, uUvOn:{ value:pair.loaded && !pair.failed?1:0 }, uUvK:{ value:k }, uUvGain:{ value:gain },
    tBkMap:{ value:bp.map }, tBkNor:{ value:bp.nor }, uBkOn:{ value:bark && bp.loaded && !bp.failed?1:0 },
    uBkS:{ value:bark?.scale ?? 1 }, uBkK:{ value:bark?.k ?? 1 }, uBkGain:{ value:bark?.gain ?? 1 } };
  onTexPair(pair,(/** @type {any} */ t)=>{ uni.tUvMap.value=t.map; uni.tUvNor.value=t.nor; uni.uUvOn.value=t.failed?0:1; });
  if(bark) onTexPair(bp,(/** @type {any} */ t)=>{ uni.tBkMap.value=t.map; uni.tBkNor.value=t.nor; uni.uBkOn.value=t.failed?0:1; });
  const prev=mat.onBeforeCompile, prevKey=mat.customProgramCacheKey?.() ?? '';
  mat.customProgramCacheKey=()=>`${prevKey}_${key}_fiber`;
  mat.onBeforeCompile=(/** @type {any} */ sh)=>{
    prev?.(sh);
    Object.assign(sh.uniforms, uni);
    sh.vertexShader='attribute float aBark;\nvarying vec2 vTexUv; varying float vBark, vWoodY;\n'
      +sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vTexUv = uv; vBark = aBark; vWoodY = position.y;');
    sh.fragmentShader=`uniform sampler2D tUvMap, tUvNor, tBkMap, tBkNor; uniform float uUvOn, uUvK, uUvGain, uBkOn, uBkS, uBkK, uBkGain;
varying vec2 vTexUv; varying float vBark, vWoodY;\n`
      +sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      // 湿带沿同一批深沟上爬，水线两侧共用一个浸水权重。
      float woodHeight = vWPos.y - uCauA.z;
      float submerged = 1.0 - smoothstep( -0.018, 0.0, woodHeight );
      float woodGroove;
      {
        vec3 alb = texture2D( tUvMap, vTexUv ).rgb * uUvGain;
        vec3 tn = texture2D( tUvNor, vTexUv ).xyz * 2.0 - 1.0; tn.xy *= uUvK;
        float bk = clamp( vBark, 0.0, 1.0 );
        vec3 bc = texture2D( tBkMap, vTexUv * uBkS ).rgb * uBkGain;
        // 过渡带按树皮自己的裂片高低啃出边界，不是一条均匀的渐变线
        bk = smoothstep( 0.32, 0.68, bk + ( dot( bc, vec3( 0.333 ) ) - 0.5 ) * 2.8 * bk * ( 1.0 - bk ) ) * uBkOn;
        vec3 bn = texture2D( tBkNor, vTexUv * uBkS ).xyz * 2.0 - 1.0; bn.xy *= uBkK;
        alb = mix( alb, bc, bk );
        tn = mix( tn, bn, bk );
        float px = length( fwidth( vTexUv ) );
        float resolved = 1.0 - smoothstep( 0.014, 0.075, px * mix( 1.0, uBkS, bk ) );
        float up = transformNormalByInverseViewMatrix( normal, viewMatrix ).y;
        float shade = 1.0 - smoothstep( -0.85, 0.02, up );
        float crown = smoothstep( 0.12, 0.85, up );
        const vec3 lum = vec3( 0.2126, 0.7152, 0.0722 );
        // 漂木与树皮乘增益后的线性亮度中位数分别约 0.66、0.28，不能把整片树皮当深沟。
        float relief = dot( alb, lum ) / max( mix( 0.66, 0.28, bk ), 0.01 );
        woodGroove = ( 1.0 - smoothstep( 0.38, 0.84, relief ) ) * resolved * uUvOn;
        float ridge = smoothstep( 0.91, 1.26, relief ) * ( 1.0 - bk ) * resolved;
        float woodRough = roughnessFactor + 0.08 * bk + 0.16 * woodGroove - ( 0.2 + 0.04 * crown ) * ridge;
        tn.xy *= resolved;
        float eg = clamp( -vBark, 0.0, 1.0 );
        if( eg > 0.5 ){
          float r = length( vTexUv ), th = atan( vTexUv.y, abs( vTexUv.x ) < 1e-6 ? 1e-6 : vTexUv.x );
          float sap = smoothstep( 0.24, 0.8, r );
          float n = dN3( vec3( vTexUv * 2.3, 3.0 ) ), phase = ( r + n * 0.22 ) * 34.0;
          float ring = sin( phase ) * resolved;
          float check = smoothstep( 0.93, 1.0, abs( cos( th * 3.5 + n * 5.0 ) ) ) * smoothstep( 0.12, 0.6, r ) * resolved;
          woodGroove = check * uUvOn;
          alb = vec3( 0.84 + 0.16 * sap + 0.13 * ring ) * ( 1.0 - 0.55 * check );
          // 年轮高度的径向斜率决定微法线；朽心吸光，边材磨润。
          tn = vec3( -0.22 * cos( phase ) * resolved * vTexUv / max( r, 1e-4 ), 1.0 );
          woodRough = 0.76 - 0.21 * sap - 0.09 * ring + 0.12 * check;
        }
        diffuseColor.rgb *= mix( vec3( 1.0 ), alb, uUvOn );
        diffuseColor.rgb *= mix( 0.76, 1.0, smoothstep( 0.0, 0.14, vWoodY ) ) * ( 1.0 + 0.07 * crown - 0.2 * shade );
        // 同一指数让弱通道略多吸光，保留顶点色的栗红与灰褐差异。
        vec3 soaked = pow( max( diffuseColor.rgb, vec3( 0.0 ) ), vec3( 1.018 + 0.035 * woodGroove ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, soaked, submerged * uUvOn );
        float film = submerged * crown * woodGroove * smoothstep( 0.56, 0.82, dN3( vWPos * 5.3 ) );
        diffuseColor.rgb = mix( diffuseColor.rgb, dot( diffuseColor.rgb, lum ) * vec3( 0.56, 0.59, 0.36 ), 0.16 * film );
        roughnessFactor = mix( roughnessFactor, clamp( woodRough + 0.09 * shade + 0.12 * film, 0.44, 0.96 ), uUvOn );
        tn = mix( vec3( 0.0, 0.0, 1.0 ), tn, uUvOn );
        vec3 dp1 = dFdx( -vViewPosition ), dp2 = dFdy( -vViewPosition );
        vec2 duv1 = dFdx( vTexUv ), duv2 = dFdy( vTexUv );
        vec3 dp2perp = cross( dp2, normal ), dp1perp = cross( normal, dp1 );
        vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
        vec3 B = dp2perp * duv1.y + dp1perp * duv2.y;
        float invmax = inversesqrt( max( dot( T, T ), dot( B, B ) ) + 1e-12 );
        normal = normalize( T * invmax * tn.x + B * invmax * tn.y + normal * max( tn.z, 0.2 ) );
      }`);
  };
  return mat;
}

/** 岩脉 / 裂隙：三组斜插岩体的薄面与表面相交成的细线，随噪声弯折、时断时续（青龙石的方解石白筋、砂岩的暗裂缝）。
 * 接在 injectSurfaceDetail 与 injectSurfaceTex 之后，用到它们的 dN3 与 vOPos
 * @param {any} m @param {{ color?:string, k?:number, f?:number, w?:number, key?:string }} [o] color GLSL 颜色；k 浓度；f 疏密倍率；w 线宽倍率 */
export function injectVeins(m, { color='vec3(0.56,0.57,0.54)', k=0.72, f=1, w=1, key:tag='vein' }={}){
  const prev=m.onBeforeCompile, key=m.customProgramCacheKey();
  m.customProgramCacheKey=()=>`${key}_${tag}`;
  m.onBeforeCompile=(/** @type {any} */ sh, /** @type {any} */ rd)=>{
    prev.call(m, sh, rd);
    sh.fragmentShader=sh.fragmentShader.replace('#include <lights_physical_fragment>', `{
        vec3 q=vOPos+0.07*(vec3(dN3(vOPos*7.),dN3(vOPos*7.+17.),dN3(vOPos*7.+31.))-0.5);
        vec3 fq=vec3(4.3,3.1,3.7)*${f.toFixed(2)};
        vec3 f=vec3(dot(q,vec3(0.52,0.78,0.35)), dot(q,vec3(-0.71,0.46,0.53)), dot(q,vec3(0.28,-0.35,0.89)))*fq+vec3(0.,0.3,0.6);
        vec3 d=abs(fract(f)-0.5)/max(fq,vec3(1e-5));
        vec3 on=smoothstep(0.42,0.62,vec3(dN3(vOPos*3.3),dN3(vOPos*3.3+9.),dN3(vOPos*3.3+23.)));
        vec3 w=(0.001+0.0032*on*(0.5+dN3(vOPos*11.)))*${w.toFixed(2)};
        vec3 px=fwidth(f)/max(fq,vec3(1e-5));
        vec3 line=(1.-smoothstep(w*0.45,w+px*0.5,d))*on*(1.-smoothstep(w,4.*w,px));
        float v=max(line.x,max(line.y,line.z));
        diffuseColor.rgb=mix(diffuseColor.rgb,${color},v*${k.toFixed(2)});
      }
      #include <lights_physical_fragment>`);
  };
}

/** 露出水面的木头沿水线一圈湿痕（毛细上升，高低不齐）：压暗、变光滑；再往上是干木头，水下不动——水下的颜色已由水体吸收处理。
 * 按世界高度与实时水面高算，拖动、缩放、倾斜后自动跟着走。接在 injectCaustics 与 injectSurfaceDetail 之后（用 vWPos / uCauA / dN3） @param {any} m */
export function injectWetLine(m){
  const prev=m.onBeforeCompile, key=m.customProgramCacheKey();
  m.customProgramCacheKey=()=>`${key}_wetLine`;
  m.onBeforeCompile=(/** @type {any} */ sh, /** @type {any} */ rd)=>{
    prev.call(m, sh, rd);
    sh.fragmentShader=sh.fragmentShader.replace('#include <lights_physical_fragment>', `{
        // 毛细前沿高出水面 2–9 cm，深裂隙比相邻凸脊爬得更高；水下近岸平稳接暗，避免水线处跳出亮红橙带。
        float patchNoise = dN3( vWPos * vec3( 9.0, 2.0, 9.0 ) );
        float top = 0.02 + 0.045 * patchNoise + 0.025 * woodGroove;
        float edge = max( 0.008, fwidth( woodHeight ) );
        float dry = smoothstep( top - edge, top + edge, woodHeight );
        float deepFade = smoothstep( -0.01, -0.14, woodHeight );
        float gray = dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
        vec3 bark = mix( diffuseColor.rgb, vec3( gray ), 0.54 ) * 1.18;
        vec3 band = diffuseColor.rgb * vec3( 0.50, 0.46, 0.44 );
        vec3 under = diffuseColor.rgb * mix( vec3( 0.62, 0.57, 0.53 ), vec3( 0.92, 0.90, 0.88 ), deepFade );
        diffuseColor.rgb = mix( mix( band, bark, dry ), under, submerged );
        float surfaceRough = mix( 0.34 + 0.08 * woodGroove, 0.86 + 0.08 * patchNoise, dry );
        roughnessFactor = mix( surfaceRough, roughnessFactor, submerged );
      }
      #include <lights_physical_fragment>`);
  };
}
