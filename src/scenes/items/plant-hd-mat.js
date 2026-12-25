// @ts-check
import * as THREE from 'three';
import { U } from '../../uniforms.js';
import { shared, injectSway, injectTranslucency } from './common.js';
import { LEAF_BUBBLE_GLSL, pearlOn } from './blade-mat.js';

/* ================================================================
 * 程序化高模水草 · 着色。不用贴图：叶脉、叶肉隆起、斑驳、老叶斑和叶缘枯黄都在叶片坐标里算，
 * 叶脉同时决定高度（扰动法线）、颜色和厚薄（透光）。几何与 aLeaf 的含义见 plant-hd-geo.js
 * ================================================================ */

const VERT_HEAD = 'attribute vec4 aLeaf;\nvarying vec2 vLfUV;\nvarying vec4 vLeaf;\nuniform float uTimeH;\n';
// 整丛随水流摆动由 injectSway 管；这里只加单片叶子自己的颤动：叶尖幅度最大，每片相位不同
const VERT_BODY = `#include <begin_vertex>
      vLfUV = uv; vLeaf = aLeaf;
      {
        float lk = floor( uv.x )*1.7;
        transformed += normal * ( aLeaf.x > 9.0 ? -1.0 : 1.0 ) * aLeaf.w * uv.y*uv.y * ( sin( uTimeH*1.31 + lk ) + 0.5*sin( uTimeH*2.17 + lk*2.3 + uv.y*3.0 ) );
      }`;

const NOISE = `
float hdH( vec2 p ){ p = fract( p*vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx+33.33 ); return fract( ( p.x+p.y )*p.x ); }
float hdN( vec2 x ){ vec2 i = floor( x ), f = fract( x ); f = f*f*( 3.0-2.0*f );
  return mix( mix( hdH( i ), hdH( i+vec2( 1, 0 ) ), f.x ), mix( hdH( i+vec2( 0, 1 ) ), hdH( i+vec2( 1, 1 ) ), f.x ), f.y ); }
// 周期 1 的细线：线心在整数处，w 半宽；一个像素装不下一根线时淡出，远看不闪
float hdLine( float x, float w, float px ){ float d = 0.5-abs( fract( x )-0.5 ); return ( 1.0-smoothstep( w, w+max( px, 0.05 ), d ) )*( 1.0-smoothstep( 0.22, 0.6, px ) ); }
`;

const COLOR = `#include <color_fragment>
      lfH = 0.0; lfThin = 0.0; lfRough = 0.62; lfFade = 0.0;
      {
        float kind = vLeaf.x > 9.0 ? vLeaf.x-10.0 : vLeaf.x, under = vLeaf.x > 9.0 || ! gl_FrontFacing ? 1.0 : 0.0;
        float u = fract( vLfUV.x ), v = vLfUV.y, id = floor( vLfUV.x+0.001 ), age = clamp( vLeaf.y, 0.0, 1.0 ), x = u-0.5, ax = abs( x );
        vec2 q = vec2( x, v*vLeaf.z );                       // 以叶宽为单位、两个方向等比的叶面坐标
        vec2 dq = fwidth( q );
        float px = max( dq.x, dq.y );                        // 一个像素跨过多少叶宽
        float hue = hdN( q*2.3+id*7.1 );
        float fine = mix( hdN( q*11.0+id*3.7 ), 0.5, smoothstep( 0.025, 0.085, px ) );
        if( kind > 2.5 ){
          // 极小的圆叶：等宽窄条裁成倒卵形，拉深团块高低阴影（Canopy AO），略收纯绿荧光感
          float cx = abs( x )*2.0, cy = v*2.0-1.0, e = pow( max( cx/max( 0.82+0.18*cy, 0.01 ), 0.0 ), 2.2 )+pow( max( abs( cy ), 0.0 ), 2.6 );
          if( e > 1.0 ) discard;
          float mid = 1.0-smoothstep( 0.0, 0.05+px, ax );
          float clump = hdN( vSwW.xz*6.8 );
          float micro = hdN( vSwW.xz*21.0+vSwW.y*9.0 );
          // 草毯叶面集中在局部高度 0.025～0.06，按实际冠层高度分出嫩梢。
          float matAO = mix( 0.42, 0.98, clamp( smoothstep( 0.024, 0.064, vSwH )*0.48+clump*0.36+micro*0.16, 0.0, 1.0 ) );
          diffuseColor.rgb *= vec3( 0.82, 0.86, 0.78 )*( 0.86+0.24*hue )*( 1.0-0.22*smoothstep( 0.52, 1.0, e ) )*( 0.74+0.26*smoothstep( 0.0, 0.34, v ) )*matAO;
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb*vec3( 1.2, 1.16, 0.9 ), mid*0.3 );
          lfThin = 0.6+0.2*age; lfRough = mix( 0.54-0.13*age+0.08*e, 0.81, under )+0.12*( fine-0.5 );
        } else if( kind > 0.5 ){
          float mid = ( 1.0-smoothstep( 0.012, 0.03+px, ax*( 1.0+v*1.6 ) ) )*( 1.0-smoothstep( 0.2, 0.7, px*8.0 ) ), side = 0.0, net = 0.0, swell;
          if( kind < 1.5 ){
            // 羽状脉：侧脉从主脉斜着弯向叶尖，左右错半格；侧脉之间的叶肉微微鼓起
            float lat = q.y*3.4-ax*( 2.1+2.6*ax )+( x > 0.0 ? 0.5 : 0.0 )+( hue-0.5 )*0.22;
            float lpx = px*4.6;
            side = hdLine( lat, 0.035, lpx )*( 1.0-smoothstep( 0.34, 0.5, ax ) );
            swell = ( 1.0-smoothstep( 0.2, 0.6, lpx ) )*abs( sin( lat*3.14159 ) );
            // 侧脉之间的网状细脉：两组错位的横线，只在近看时出现
            float row = floor( lat ), cell = ( ax*9.0+hdH( vec2( row, id ) )*3.0 );
            net = hdLine( cell+0.35*sin( lat*6.2832+row ), 0.05, px*11.0 )*0.6+hdLine( lat*3.0+0.3*sin( cell*4.0 ), 0.06, px*13.0 )*0.4;
          } else {
            // 平行脉：沿叶长的细线，中间夹稀疏的横隔
            float n = vLeaf.z > 16.0 ? 9.0 : 7.0, lane = floor( u*n );
            side = hdLine( u*n+0.5, 0.05, dq.x*n );
            net = hdLine( q.y*2.6+hdH( vec2( lane, id ) )*5.0, 0.04, px*2.6 );
            swell = ( 1.0-smoothstep( 0.2, 0.6, dq.x*n ) )*( 0.5+0.5*cos( u*n*6.2832 ) );
          }
          float vein = clamp( mid+side*0.7+net*0.28, 0.0, 1.0 );
          lfFade = 1.0-smoothstep( 0.05, 0.2, px );
          lfH = swell*0.5-mid*0.9-side*0.55-net*0.16+fine*0.18;           // 叶面：脉是沟；叶背：脉是棱（法线随面翻转，正好相反）
          // 叶色：大块斑驳 + 细颗粒 + 更深的冠层自遮挡；收掉过艳荧光黄绿
          float canopyAO = ( 0.54+0.46*smoothstep( 0.06, 0.72, vSwH ) )*( 0.84+0.24*hdN( vSwW.xz*5.2+vSwW.y*2.4 ) );
          float gYel = smoothstep( 0.06, 0.24, diffuseColor.g-diffuseColor.r );
          diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.88, 0.90, 0.92 ), gYel*0.6 );
          diffuseColor.rgb *= ( 0.84+0.3*hue )*( 0.94+0.12*fine )*canopyAO;
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb*vec3( 1.42, 1.3, 1.05 )+vec3( 0.006, 0.007, 0.002 ), vein*0.55 );
          // 老叶：褐斑、藻点，叶缘和叶尖先枯黄
          float old = 1.0-smoothstep( 0.02, 0.3, age ), blot = smoothstep( 0.68, 0.84, hdN( q*vec2( 3.1, 1.9 )+id*13.7 )*0.7+fine*0.3 );
          float rim = smoothstep( 0.36+0.1*hue, 0.52, ax )*0.6+smoothstep( 0.86, 1.02, v+0.08*hue );
          diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.085, 0.058, 0.02 )*( 0.7+0.6*fine ), old*clamp( blot*0.55+rim*0.45, 0.0, 0.7 ) );
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb*vec3( 1.12, 1.06, 0.8 ), smoothstep( 0.8, 1.0, v )*0.4 );
          diffuseColor.rgb *= 0.74+0.26*smoothstep( 0.0, 0.24, v );        // 叶基在丛里，暗一些
          diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb*vec3( 1.09, 1.07, 1.10 )+0.002, under*0.7 );   // 叶背稍浅，保留阴影色
          lfThin = mix( 0.62, 1.1, age )*( 1.0-0.62*vein )*( 0.84+0.32*hue )*( 1.0-0.5*old*blot );
          lfRough = mix( mix( 0.55, 0.34, age ), 0.79, under )+0.12*( fine-0.5 )+0.1*vein;
        } else {
          diffuseColor.rgb *= 0.82+0.34*hdN( vec2( vSwW.y*60.0, ( vSwW.x+vSwW.z )*240.0 ) );   // 茎：纵向纤维
        }
      }`;

/** 高模水草的共享材质（按画面里所有高模草共用一份） */
export const bladeHdMat = () => shared('mat:blade_hd', ()=>{
  const m=new THREE.MeshPhysicalMaterial({ vertexColors:true, roughness:0.6, metalness:0, side:THREE.DoubleSide,
    sheen:0.25, sheenRoughness:0.5, sheenColor:new THREE.Color(0xc4e09a), specularIntensity:0.64 });
  injectSway(m, 0.1, 2.1, 'blade_hd', true);
  injectVeins(m);
  injectTranslucency(m, { k:1.15, mask:'lfThin' });
  return m;
});

function injectVeins(/** @type {any} */ mat){
  const prev=mat.onBeforeCompile, prevKey=mat.customProgramCacheKey();
  mat.customProgramCacheKey=()=>`${prevKey}_veins_wax`;
  mat.onBeforeCompile=(/** @type {any} */ sh, /** @type {any} */ r)=>{
    prev(sh, r);
    sh.uniforms.uTimeH=U.time; sh.uniforms.uTimeP=U.time; sh.uniforms.uPearl=pearlOn; sh.uniforms.uNightP=U.night;
    sh.vertexShader=VERT_HEAD+sh.vertexShader.replace('#include <begin_vertex>', VERT_BODY);
    sh.fragmentShader='varying vec2 vLfUV;\nvarying vec4 vLeaf;\nuniform float uPearl, uNightP, uTimeP;\nfloat lfH, lfThin, lfRough, lfFade;\n'+NOISE+sh.fragmentShader
      .replace('#include <color_fragment>', COLOR)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp( lfRough, 0.3, 0.95 );`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      if( vLeaf.x > 0.5 && vLeaf.x < 13.0 ){
        // 由屏幕空间的高度差求坡度；高度以叶宽为单位，换算成实际尺寸要乘叶宽
        vec3 dpx = dFdx( -vViewPosition ), dpy = dFdy( -vViewPosition );
        vec3 ra = cross( dpy, normal ), rb = cross( normal, dpx );
        float det = dot( dpx, ra ), uw = abs( dFdx( vLfUV.x ) )+abs( dFdy( vLfUV.x ) );
        float wide = uw > 1e-6 ? ( length( dpx )+length( dpy ) )*0.5/uw : 0.0;
        vec3 grad = ( ra*dFdx( lfH )+rb*dFdy( lfH ) )*sign( det )/max( abs( det ), 1e-10 );
        grad *= min( wide, 0.12 )*0.03*lfFade;
        normal = normalize( normal-grad*min( 1.0, 0.7/max( length( grad ), 1e-5 ) ) );
      }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      ${LEAF_BUBBLE_GLSL}`);
  };
}

/** 阴影：摆动和叶片颤动要与画面一致，否则叶子会在自己身上投出错位的影子 */
export const bladeHdDepth = () => shared('mat:blade_hd_d', ()=>{
  const m=/** @type {any} */ (new THREE.MeshDepthMaterial({ depthPacking:THREE.RGBADepthPacking, side:THREE.DoubleSide }));
  injectSway(m, 0.1, 2.1, 'blade_hd_d');
  const prev=m.onBeforeCompile;
  m.onBeforeCompile=(/** @type {any} */ sh, /** @type {any} */ r)=>{
    prev(sh, r);
    sh.uniforms.uTimeH=U.time;
    sh.vertexShader=VERT_HEAD+sh.vertexShader.replace('#include <begin_vertex>', VERT_BODY);
  };
  return m;
});
