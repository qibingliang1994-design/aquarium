// @ts-check
import { surfacePair, onTexPair } from '../scenes/items/surface-tex.js';
import { BED } from './bed.js';

/** 沙床与水下地形共用。接在 injectCaustics 之后，保留原有接收焦散和湿岸逻辑。
 * @param {import('three').MeshStandardMaterial} mat @param {string} kind */
export function injectBedMaterial(mat,kind){
  const tex={
    uFine:{value:surfacePair('s_oiso').map}, uFineN:{value:surfacePair('s_oiso').nor},
    uChip:{value:surfacePair('r_pale').map}, uChipN:{value:surfacePair('r_pale').nor},
    uWhite:{value:surfacePair('s_white').map}, uWhiteN:{value:surfacePair('s_white').nor},
    uGain:{value:1}, uRipple:{value:0}, uRock:{value:BED.gravelMix}, uFootAO:{value:BED.contactAO},
  };
  onTexPair(surfacePair('r_pale'),p=>{ tex.uChip.value=p.map; tex.uChipN.value=p.nor; });
  onTexPair(surfacePair('s_white'),p=>{ tex.uWhite.value=p.map; tex.uWhiteN.value=p.nor; });
  let current='';
  /** @param {string} name @param {string} style */
  function setStyle(name,style){
    tex.uRipple.value=BED.rippleNormal*(style==='reef'?1:style==='stream'?0.85:0.24);
    if(name===current) return;
    current=name;
    onTexPair(surfacePair(name),p=>{
      if(name!==current) return;
      tex.uFine.value=p.map; tex.uFineN.value=p.nor;
      tex.uGain.value=name==='s_white'?1.25:name==='s_aquasoil'?2.2:1.8;
    });
  }
  setStyle('s_oiso',kind);
  const prev=mat.onBeforeCompile, key=mat.customProgramCacheKey();
  mat.customProgramCacheKey=()=>key+'_bed';
  mat.onBeforeCompile=(sh,r)=>{
    prev.call(mat,sh,r);
    Object.assign(sh.uniforms,tex);
    sh.vertexShader='attribute vec3 aBed; varying vec3 vBed;\n'+sh.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n vBed=aBed;');
    sh.fragmentShader=`
      varying vec3 vBed;
      uniform sampler2D uFine,uFineN,uChip,uChipN,uWhite,uWhiteN;
      uniform float uGain,uRipple,uRock,uFootAO;
    `+sh.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      {
        vec2 q=vWPos.xz;
        float wet=1.-smoothstep(uCauA.z-0.17,uCauA.z+0.08,vWPos.y);
        float noise=vBed.x-0.5;
        vec3 axis=abs(inverseTransformDirection(normal,viewMatrix));
        float slope=1.-axis.y;
        float ledge=smoothstep(0.018,0.18,slope+0.08*noise);
        float high=smoothstep(0.22,0.75,vWPos.y);
        float chip=clamp(uRock*(ledge+0.28*high+0.32*vBed.z+0.24*noise),0.,1.);
        vec2 uv=vec2(q.x,-q.y)+0.042*vec2(noise,sin(3.4*q.x+q.y));
        vec2 coarse=uv*2.19+vec2(0.31,0.67);
        float blend=0.33+noise*0.42;
        vec3 sand=mix(texture2D(uFine,uv).rgb,texture2D(uFine,coarse).rgb,blend)*uGain;
        vec3 rock=texture2D(uChip,uv*1.48).rgb;
        vec3 stoneN=vec3(texture2D(uChipN,uv*1.48).xy*2.-1.,0.).xzy;
        stoneN.z=-stoneN.z;
        // 陡岸按世界法线混合两个竖向投影，平缓区只采顶面。
        float cliff=smoothstep(0.12,0.52,slope);
        vec3 q3=vWPos*1.48, gx=dFdx(q3), gy=dFdy(q3);
        if(cliff>0.){
          vec2 w=axis.xz*axis.xz;
          float side=w.x*w.x/max(dot(w,w),0.0001);
          vec3 rx=textureGrad(uChip,q3.zy,gx.zy,gy.zy).rgb;
          vec3 rz=textureGrad(uChip,q3.xy,gx.xy,gy.xy).rgb;
          vec2 nx=textureGrad(uChipN,q3.zy,gx.zy,gy.zy).xy*2.-1.;
          vec2 nz=textureGrad(uChipN,q3.xy,gx.xy,gy.xy).xy*2.-1.;
          rock=mix(rock,mix(rz,rx,side),cliff);
          stoneN=mix(stoneN,mix(vec3(nz,0.),vec3(0.,nx.yx),side),cliff);
          chip=mix(chip,1.,cliff*uRock);
        }
        rock*=1.85;
        vec3 albedo=diffuseColor.rgb*mix(sand,rock*vec3(0.77,0.8,0.82),chip);
        vec2 detail=mix(texture2D(uFineN,uv).xy,texture2D(uFineN,coarse).xy,blend);
        chip*=1.-vBed.y;
        vec2 dx=dFdx(coarse), dy=dFdy(coarse);
        if(vBed.y>0.){
          albedo=mix(albedo,vec3(0.65,0.51,0.33)*textureGrad(uWhite,coarse,dx,dy).rgb,vBed.y);
          detail=mix(detail,textureGrad(uWhiteN,coarse,dx,dy).xy,vBed.y);
        }
        float deposit=1.-smoothstep(0.1,0.36,vWPos.y+noise*0.07);
        albedo*=(1.-deposit*0.19)*(1.-uFootAO*vBed.z);
        float cover=0.32+0.68*wet;
        diffuseColor.rgb=mix(diffuseColor.rgb,albedo,cover);
        // 顺流沙脊的解析法线。投影宽度接近半周期前淡出，避免远处闪烁。
        float phase=64.*q.y+2.2*sin(q.x*4.2+q.y*2.)+5.*noise;
        float ripple=cos(phase)*uRipple*(1.-chip)*(1.-smoothstep(1.,3.1,fwidth(phase)));
        vec2 bump=(detail*2.-1.)*0.68+vec2(0.12*ripple,ripple);
        vec3 delta=mat3(viewMatrix)*mix(vec3(bump.x,0.,-bump.y),stoneN*0.68,chip);
        normal=normalize(normal+(delta-normal*dot(normal,delta))*cover);
        roughnessFactor=clamp(roughnessFactor-wet*(0.07+0.12*chip+0.06*noise),0.42,1.);
      }`);
  };
  return setStyle;
}
