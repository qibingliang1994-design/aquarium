// @ts-check
import * as THREE from 'three';
import { U } from '../../uniforms.js';
import { shared, injectSway, injectTranslucency } from './common.js';

/* ================================================================
 * 叶片着色的公共件：岸草与香蒲的材质，以及附在叶面上的小气泡（沉水草 plant-hd-mat.js 也用）
 * ================================================================ */

/** 叶面气泡开关（设置里的「气泡」） */
export const pearlOn={ value:1 };
/** 叶面小气泡的片元段，沉水草与岸草共用。依赖 vLfUV / vSwW / uPearl / uNightP / uTimeP */
export const LEAF_BUBBLE_GLSL = `if( uPearl > 0.0 && uNightP < 0.6 && vLfUV.y > 0.0 && vSwW.y < 1.8 ){
        // 由屏幕导数反推叶面上 u、v 各方向的真实长度，气泡才是圆的
        vec3 px = dFdx( vSwW ), py = dFdy( vSwW );
        vec2 ux = dFdx( vLfUV ), uy = dFdy( vLfUV );
        float det = ux.x*uy.y - uy.x*ux.y;
        if( abs( det ) > 1e-9 ){
          vec2 len = vec2( length( ( px*uy.y - py*ux.y )/det ), length( ( py*ux.x - px*uy.x )/det ) );
          vec2 grid = vec2( 3.0, 8.0 ), id = floor( vLfUV*grid );
          vec4 h = fract( sin( vec4( dot(id,vec2(127.1,311.7)), dot(id,vec2(269.5,183.3)), dot(id,vec2(419.2,371.9)), dot(id,vec2(87.3,223.1)) ) )*43758.5453 );
          float life = fract( uTimeP*( 0.012+0.02*h.y ) + h.w );
          float r = min( mix( 0.0026, 0.006, h.z )*sqrt( life ), 0.4*min( len.x/grid.x, len.y/grid.y ) );
          vec2 q = ( vLfUV - ( id+0.32+0.36*h.yz )/grid )*len/max( r, 1e-5 );
          float pix = r/max( length( fwidth( vSwW ) ), 1e-6 );
          float on = step( 0.87, h.x )*smoothstep( 0.45, 1.3, pix )*( 1.0-smoothstep( 0.2, 0.6, uNightP ) )*uPearl;
          float d = length( q ), body = on*( 1.0-smoothstep( 0.82, 1.08, d ) );
          float spark = 1.0-smoothstep( 0.0, 0.42, length( q-vec2( -0.28, 0.34 ) ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb*0.7+vec3( 0.1, 0.13, 0.13 ), body );
          totalEmissiveRadiance += vec3( 0.75, 0.9, 0.95 )*body*( 0.34*smoothstep( 0.45, 0.95, d )+0.9*spark );
        }
      }`;
/** 岸草、香蒲的叶片材质（沉水草用 plant-hd-mat.js） */
export const bladeMat = () => shared('mat:blade', ()=>{
  const m=new THREE.MeshPhysicalMaterial({vertexColors:true, roughness:0.5, metalness:0, side:THREE.DoubleSide,
    sheen:0.5, sheenRoughness:0.45, sheenColor:new THREE.Color(0xb8f08a), specularIntensity:0.45});
  injectSway(m, 0.1, 2.1, 'blade', true);
  injectLeafDetail(m);
  injectTranslucency(m, { k:1.2, mask:'step( 0.0001, vLfUV.y )' });   // 茎的 UV 为零，不透光
  return m;
});

/**
 * 叶面细节（叶片 UV：u 横跨叶宽、v 沿叶长；茎没有 UV，读到 0 时整段跳过）：
 * 平行叶脉细线 + 中脉提亮 + 叶面斑驳（世界坐标噪声）+ 叶尖略黄、叶基略暗；叶脉同时轻微扰动法线，近看有起伏；
 * 光合作用的小气泡附在叶面上：按叶片 UV 分格，慢慢长大再脱落；只在水下、白天，远到不足一个像素时淡出
 */
function injectLeafDetail(/** @type {any} */ mat){
  const prev=mat.onBeforeCompile, prevKey=mat.customProgramCacheKey?.() ?? '';
  mat.customProgramCacheKey=()=>`${prevKey}_leaf`;
  mat.onBeforeCompile=(/** @type {any} */ sh, /** @type {any} */ r)=>{
    prev?.(sh, r);
    sh.uniforms.uPearl=pearlOn; sh.uniforms.uNightP=U.night; sh.uniforms.uTimeP=U.time;
    sh.vertexShader='varying vec2 vLfUV;\n'+sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vLfUV = uv;`);
    sh.fragmentShader='varying vec2 vLfUV;\nuniform float uPearl, uNightP, uTimeP;\n'+sh.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
      // 叶宽投影不足以分辨细脉时淡出，避免细草随水流闪烁。
      vec2 leafDU = vec2( dFdx( vLfUV.x ), dFdy( vLfUV.x ) );
      float vein = 1.0 - smoothstep( 0.025, 0.075, abs(leafDU.x)+abs(leafDU.y) );
      if( vLfUV.y > 0.0 ){
        float u = fract( vLfUV.x ), v = vLfUV.y;
        float lines = pow( abs( sin( u*3.14159*9.0 ) ), 10.0 ) * vein;
        float mid = ( 1.0 - smoothstep( 0.0, 0.05, abs( u-0.5 ) ) ) * vein;
        float mott = fract( sin( dot( floor( vSwW.xz*90.0 + vSwW.y*40.0 ), vec2( 12.9898, 78.233 ) ) )*43758.5 );
        diffuseColor.rgb *= 0.9 + 0.12*mott - 0.1*lines;
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb*vec3( 1.25, 1.22, 0.9 ), mid*0.5 );
        diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb*vec3( 1.18, 1.1, 0.72 ), smoothstep( 0.8, 1.0, v )*0.45 );   // 叶尖泛黄
        diffuseColor.rgb *= 0.78 + 0.22*smoothstep( 0.0, 0.25, v );                // 叶基压暗（丛内自遮挡）
      }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${LEAF_BUBBLE_GLSL}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec3 dpx = dFdx( -vViewPosition ), dpy = dFdy( -vViewPosition );
      if( vLfUV.y > 0.0 && vein > 0.0 ){
        vec3 T = normalize( dpx*leafDU.x + dpy*leafDU.y + 1e-8 );
        normal = normalize( normal + T * cos( vLfUV.x*3.14159*9.0 ) * 0.12 * vein );
      }`);
  };
}
export const bladeDepth = () => shared('mat:blade_d', ()=>{
  const m=new THREE.MeshDepthMaterial({depthPacking:THREE.RGBADepthPacking, side:THREE.DoubleSide});
  injectSway(m, 0.1, 2.1, 'blade_d');
  return m;
});
