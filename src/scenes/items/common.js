// @ts-check
import * as THREE from 'three';
import { U } from '../../uniforms.js';
import { causticsOn, CAU_U, CAUSTICS_GLSL, CAUSTIC_LIFT_GLSL } from '../../scene/caustics.js';
import { TANK } from '../../scene/tank-dims.js';

/* ================================================================
 * 造景物件公共件：共享材质缓存、摆动着色、渐变顶点色
 * 约定：材质按类型共享、永不释放；几何每个物件独有，物件移除时释放
 * ================================================================ */

const MATS = new Map();
/** 按 key 懒创建并缓存的共享材质 */
export function shared(/** @type {string} */ key, /** @type {()=>any} */ make){
  if(!MATS.has(key)) MATS.set(key, make());
  return MATS.get(key);
}

export const UP = new THREE.Vector3(0,1,0);

// 摆动 + 叶片透光 + 焦散；深度材质只做摆动。hNorm = 摆动满幅所在的局部高度
export function injectSway(/** @type {any} */ mat, /** @type {number} */ amp, /** @type {number} */ freq, /** @type {string} */ key, /** @type {boolean} */ shade=false, /** @type {number} */ hNorm=1.1){
  mat.customProgramCacheKey=()=> `sway_${key}${shade?'_s':''}`;
  mat.onBeforeCompile=(/** @type {any} */ sh)=>{
    sh.uniforms.uTimeS=U.time;
    sh.uniforms.uAmp={value:amp};
    sh.uniforms.uFreq={value:freq};
    sh.uniforms.uHN={value:hNorm};
    sh.uniforms.uFlowS=U.flow;
    sh.vertexShader=`uniform float uTimeS, uAmp, uFreq, uHN, uFlowS;\nattribute float aPhase;\nvarying vec3 vSwW;\n${shade ? 'varying float vSwH;\n' : ''}`
      + sh.vertexShader.replace('#include <begin_vertex>',
      `#include <begin_vertex>
      {
        float hh = clamp( transformed.y / uHN, 0.0, 1.0 );
        ${shade ? 'vSwH = hh;' : ''}
        // 软硬：aPhase 的整圈数是档位（plants.js 的 SOFT），没有标档的（岸草、香蒲、海葵）= 0 档，摆幅不变
        float lvl = floor( aPhase/6.2832 );
        float soft = lvl < 0.5 ? 1.0 : lvl < 1.5 ? 0.26 : lvl < 2.5 ? 0.55 : 1.3;
        float ss = pow( hh, 1.45 ) * soft;
        // 水流：水下的草顺流（世界 +x）倒伏、摆得更急；实例和物件各自随机转过，倒伏方向要换到局部空间
        mat3 toW = mat3( modelMatrix );
        vec4 base = modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        #ifdef USE_BATCHING
          toW = toW * mat3( batchingMatrix );
          base = modelMatrix * batchingMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        #endif
        #ifdef USE_INSTANCING
          toW = toW * mat3( instanceMatrix );
          base = modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 );
        #endif
        float fl = uFlowS * step( base.y, ${TANK.waterY.toFixed(2)} );   // 岸上的草不受水流影响
        float pulse=sin( uTimeS*0.72 - base.x*1.6 + base.z*0.9 );
        float gust = 0.82 + 0.18*pulse + fl*2.5;
        transformed.x += sin( uTimeS*1.15*( 1.0 + fl*2.0 ) + aPhase + transformed.y*uFreq ) * ss * uAmp * gust;
        transformed.z += cos( uTimeS*0.93 + aPhase*1.31 + transformed.y*uFreq*0.9 ) * ss * uAmp * 0.6;
        vec3 lean = vec3(toW[0].x,toW[1].x,toW[2].x);
        transformed += normalize( lean ) * ss * (uHN*fl*1.4 + uAmp*0.42*pulse);
      }
      #ifdef USE_BATCHING
        vSwW = ( modelMatrix * batchingMatrix * vec4( transformed, 1.0 ) ).xyz;
      #elif defined( USE_INSTANCING )
        vSwW = ( modelMatrix * instanceMatrix * vec4( transformed, 1.0 ) ).xyz;
      #else
        vSwW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;
      #endif`);
    if(!shade) return;
    Object.assign(sh.uniforms, CAU_U, { uCOn:causticsOn, uNightS:U.night });
    sh.fragmentShader='uniform float uCOn, uNightS;\nvarying vec3 vSwW;\nvarying float vSwH;\n' + CAUSTICS_GLSL + CAUSTIC_LIFT_GLSL
      + sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        // 焦散：实时波面生成图（caustics-gen.js）；叶片薄、两面都受光，不按朝向衰减
        diffuseColor.rgb += diffuseColor.rgb*cauLift(vSwW)*smoothstep(1.75,1.0,vSwW.y)*1.2*uCOn;`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * ( 0.015 + 0.032 * smoothstep( 0.25, 0.95, vSwH ) ) * ( 1.0 - 0.85 * uNightS );`);
  };
}

/** three 物理光照里逐盏直射光的入口（MeshStandard / MeshPhysical 共用）；单测守着它在升级后仍存在 */
export const DIRECT_ANCHOR = 'vec3 irradiance = dotNL * directLight.color;';

/**
 * 叶片透光（学自 tidewater VegMaterials 的 translucency：透射光 = 光色 × 本色 × 透光率，光色已含阴影）：
 * 光从叶子背面照来时，叶片透出偏黄的亮绿——顶灯下平看、仰看水草，叶子不再像不透光的塑料片。
 * 改的是 three 的 RE_Direct_Physical（每盏直射光调用一次，directLight.color 已乘过阴影与聚光衰减），
 * 所以被石头、沉木挡住的叶子不会透光。双面材质的法线已朝向观察者：-N·L > 0 即光在叶子背后；
 * 再按"看向光源"加一点前向散射。mask：GLSL 表达式（0..1），例如茎没有叶片 UV 时不透光。
 * @param {any} mat @param {{ k:number, mask?:string, tint?:[number,number,number] }} opts
 */
export function injectTranslucency(mat, { k, mask='1.0', tint=[1.0, 1.15, 0.5] }){
  const prev=mat.onBeforeCompile, prevKey=mat.customProgramCacheKey?.() ?? '';
  mat.customProgramCacheKey=()=>`${prevKey}_tl`;
  mat.onBeforeCompile=(/** @type {any} */ sh, /** @type {any} */ r)=>{
    prev?.(sh, r);
    sh.uniforms.uLeafTr={ value:k };
    mat.userData.leafTr=sh.uniforms.uLeafTr;
    const chunk=THREE.ShaderChunk.lights_physical_pars_fragment.replace(DIRECT_ANCHOR, `${DIRECT_ANCHOR}
      {
        float tlBack = saturate( -dot( geometryNormal, directLight.direction ) );
        float tlFwd = pow( saturate( dot( geometryViewDir, -directLight.direction ) ), 4.0 );
        reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( material.diffuseColor )
          * vec3( ${tint.map(v=>v.toFixed(3)).join(', ')} ) * ( tlBack * ( 0.35 + 1.4 * tlFwd ) ) * uLeafTr * ( ${mask} );
      }`);
    sh.fragmentShader='uniform float uLeafTr;\n'+sh.fragmentShader.replace('#include <lights_physical_pars_fragment>', chunk);
  };
}

/** 非实例网格的 aPhase（整件同相位） */
export function setPhase(/** @type {any} */ geo, /** @type {number} */ phase){
  geo.setAttribute('aPhase', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(phase),1));
}

/** 给几何体整体刷一层"自下而上"的渐变顶点色 */
export function paintGradient(/** @type {any} */ geo, /** @type {any} */ cBase, /** @type {any} */ cTip, /** @type {number} */ y0, /** @type {number} */ y1){
  const p=geo.attributes.position, col=new Float32Array(p.count*3);
  const a=new THREE.Color(cBase), b=new THREE.Color(cTip), tmp=new THREE.Color();
  for(let i=0;i<p.count;i++){
    tmp.copy(a).lerp(b, Math.min(1,Math.max(0,(p.getY(i)-y0)/(y1-y0))));
    col[i*3]=tmp.r; col[i*3+1]=tmp.g; col[i*3+2]=tmp.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col,3));
  return geo;
}

export function castAll(/** @type {any} */ obj){
  obj.traverse((/** @type {any} */ o)=>{ if(o.isMesh){ o.castShadow=true; o.receiveShadow=true; } });
  return obj;
}

/** 表面细节（在已注入焦散的材质上叠加）：按世界坐标的 3D 分形噪声扰动法线并压暗凹处，
 *  无需 UV —— 岩石/沉木近看不再像塑料。freq：每单位长度的噪声频率；k：起伏强度 */
/** @param {any} mat @param {any} [opts] */
export function injectSurfaceDetail(mat, { freq=16, k=0.35, ao=0.3, stretch=[1,1,1], key='detail' }={}){
  const prev=mat.onBeforeCompile, prevKey=mat.customProgramCacheKey?.() ?? '';
  mat.customProgramCacheKey=()=>`${prevKey}_${key}`;
  mat.onBeforeCompile=(/** @type {any} */ sh)=>{
    prev?.(sh);
    sh.uniforms.uDetF={ value:freq }; sh.uniforms.uDetK={ value:k }; sh.uniforms.uDetAO={ value:ao };
    sh.uniforms.uDetS={ value:new THREE.Vector3(...stretch) };
    sh.fragmentShader='uniform float uDetF, uDetK, uDetAO; uniform vec3 uDetS;\n'
      +`float dH3(vec3 p){ p=fract(p*0.3183099+0.1); p*=17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float dN3(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(dH3(i),dH3(i+vec3(1,0,0)),f.x), mix(dH3(i+vec3(0,1,0)),dH3(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(dH3(i+vec3(0,0,1)),dH3(i+vec3(1,0,1)),f.x), mix(dH3(i+vec3(0,1,1)),dH3(i+vec3(1,1,1)),f.x),f.y), f.z); }
float dF3(vec3 p){ return dN3(p)*0.5+dN3(p*2.13)*0.3+dN3(p*4.37)*0.2; }\n`
      +sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      {
        vec3 P=vWPos*uDetF*uDetS; float h0=dF3(P);
        // 复用相邻片元的高度差代替额外三次分形噪声；远处亚像素细节逐渐淡出。
        vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition);
        vec3 a=cross(dy,normal), b=cross(normal,dx);
        float det=dot(dx,a);
        float fade=1.-smoothstep(0.35,1.5,length(fwidth(P)));
        vec3 slope=(a*dFdx(h0)+b*dFdy(h0))*sign(det)/max(abs(det)*uDetF,1e-8);
        normal=normalize(normal-slope*(uDetK*fade));
        roughnessFactor=clamp(roughnessFactor+0.16*(0.5-h0),0.32,1.);
        h0=mix(0.54,h0,fade);
        diffuseColor.rgb*=1.0-uDetAO+uDetAO*1.6*smoothstep(0.2,0.75,h0);
      }`);
  };
}
