// @ts-check
import { surfacePair, onTexPair } from '../scenes/items/surface-tex.js';
import { BED } from './bed.js';

/** 有岩岸的自然水域 */
const NATURAL=new Set(['pond','stream','river','outdoor']);

/** 沙床与水下地形共用。接在 injectCaustics 之后，保留原有接收焦散和湿岸逻辑。
 * @param {import('three').MeshStandardMaterial} mat @param {string} kind */
export function injectBedMaterial(mat,kind){
  const tex={
    uFine:{value:surfacePair('s_oiso').map}, uFineN:{value:surfacePair('s_oiso').nor},
    uChip:{value:surfacePair('r_pale').map}, uChipN:{value:surfacePair('r_pale').nor},
    uWhite:{value:surfacePair('s_white').map}, uWhiteN:{value:surfacePair('s_white').nor},
    uGain:{value:1}, uRipple:{value:0}, uRock:{value:BED.gravelMix}, uFootAO:{value:BED.contactAO},
    uBedType:{value:[0,0]},   // 白沙、水草泥权重，均为零时用大磯砂
    uDry:{value:kind==='stream'?0.9:kind==='river'?0.6:0.32},      // 水线以上还留多少砂石贴图：卵石滩最多，草岸只透一点
  };
  onTexPair(surfacePair('r_pale'),p=>{ tex.uChip.value=p.map; tex.uChipN.value=p.nor; });
  onTexPair(surfacePair('s_white'),p=>{ tex.uWhite.value=p.map; tex.uWhiteN.value=p.nor; });
  let current='';
  /** @param {string} name @param {string} style */
  function setStyle(name,style){
    tex.uRock.value=NATURAL.has(style) ? BED.gravelMix : BED.gravelMix*0.2;   // 缸里是一整床同样的砂土，斜坡不露岩
    tex.uRipple.value=BED.rippleNormal*(style==='reef'?1:style==='stream'?0.85:0.24);
    if(name===current) return;
    current=name;
    onTexPair(surfacePair(name),p=>{
      if(name!==current) return;
      tex.uFine.value=p.map; tex.uFineN.value=p.nor;
      tex.uGain.value=name==='s_white'?1.25:name==='s_aquasoil'?2.2:1.8;
      tex.uBedType.value=[name==='s_white'?1:0,name==='s_aquasoil'?1:0];
    });
  }
  setStyle(kind==='river'?'s_white':'s_oiso',kind);   // 小河是细沙底，其余自然水域是砾石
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
      uniform float uGain,uRipple,uRock,uFootAO,uDry;
      uniform vec2 uBedType;
      // 两个立面各自叠混旋转过的第二层，再按坡向混颜色和法线，避免主轴交界跳变。
      vec3 bedSide(vec2 a, vec2 ax, vec2 ay, float lay, out vec2 n){
        mat2 rot=mat2(0.82,0.57,-0.57,0.82);
        vec2 b=rot*a*1.9+0.37, bx=rot*ax*1.9, by=rot*ay*1.9;
        n=mix(textureGrad(uFineN,a,ax,ay).xy*2.-1.,(textureGrad(uFineN,b,bx,by).xy*2.-1.)*rot,lay);
        return mix(textureGrad(uFine,a,ax,ay).rgb,textureGrad(uFine,b,bx,by).rgb,lay);
      }
    `+sh.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      {
        vec2 q=vWPos.xz;
        float wet=1.-smoothstep(uCauA.z-0.17,uCauA.z+0.08,vWPos.y);
        float noise=vBed.x-0.5;
        vec3 axis=abs(transformNormalByInverseViewMatrix(normal,viewMatrix));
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
        vec2 detail=mix(texture2D(uFineN,uv).xy,texture2D(uFineN,coarse).xy,blend)*2.-1.;
        vec3 bumpN=vec3(detail.x,0.,-detail.y);
        // 陡岸按世界法线混合两个竖向投影，平缓区只采顶面。
        // 砾石用两层不同尺度、互相转开的投影叠混，岩块只成片露头，远岸不再像整面平铺的墙纸。
        float cliff=smoothstep(0.05,0.24,slope);
        vec3 p3=vWPos+0.05*sin(vWPos.yzx*vec3(5.3,4.1,4.7)+noise*2.);
        vec3 px=dFdx(p3), py=dFdy(p3);
        vec3 q3=p3*1.13, gx=px*1.13, gy=py*1.13;
        if(cliff>0.){
          vec2 w=axis.xz*axis.xz;
          float side=w.x*w.x/max(dot(w,w),0.0001);
          vec3 rx=textureGrad(uChip,q3.zy,gx.zy,gy.zy).rgb;
          vec3 rz=textureGrad(uChip,q3.xy,gx.xy,gy.xy).rgb;
          vec2 nx=textureGrad(uChipN,q3.zy,gx.zy,gy.zy).xy*2.-1.;
          vec2 nz=textureGrad(uChipN,q3.xy,gx.xy,gy.xy).xy*2.-1.;
          rock=mix(rock,mix(rz,rx,side),cliff);
          stoneN=mix(stoneN,mix(vec3(nz,0.),vec3(0.,nx.yx),side),cliff);
          vec2 a0=vec2(p3.x+p3.z,p3.y);
          float patchy=0.5+0.27*sin(2.1*a0.x+1.7*sin(2.6*a0.y))+0.23*sin(3.9*a0.y+1.4*sin(1.7*a0.x)+1.);
          float lay=0.2+0.6*patchy;
          vec2 sx,sz;
          vec3 fx=bedSide(p3.zy,px.zy,py.zy,lay,sx);
          vec3 fz=bedSide(p3.xy,px.xy,py.xy,lay,sz);
          sand=mix(sand,mix(fz,fx,side)*uGain*1.6,cliff);
          bumpN=mix(bumpN,mix(vec3(sz,0.),vec3(0.,sx.yx),side),cliff);
          chip=mix(chip,uRock*smoothstep(0.6,0.88,patchy)*0.8,cliff);
        }
        rock*=1.85;
        vec3 albedo=diffuseColor.rgb*mix(sand,rock*vec3(0.77,0.8,0.82),chip);
        chip*=1.-vBed.y;
        vec2 dx=dFdx(coarse), dy=dFdy(coarse);
        if(vBed.y>0.){
          albedo=mix(albedo,vec3(0.65,0.51,0.33)*textureGrad(uWhite,coarse,dx,dy).rgb,vBed.y);
          vec2 whiteN=textureGrad(uWhiteN,coarse,dx,dy).xy*2.-1.;
          bumpN=mix(bumpN,vec3(whiteN.x,0.,-whiteN.y),vBed.y);
        }
        float deposit=1.-smoothstep(0.1,0.36,vWPos.y+noise*0.07);
        float foot=vBed.z*(0.44+0.38*vBed.z);
        albedo*=(1.-deposit*0.19)*(1.-uFootAO*foot);
        float cover=mix(uDry,1.,wet);
        diffuseColor.rgb=mix(diffuseColor.rgb,albedo,cover);
        // 湿面粗糙度降幅、法线强度、沙脊强度。化妆砂沿原遮罩过渡到白沙。
        vec3 finish=mix(vec3(0.26,0.76,0.68),vec3(0.2,0.65,0.32),uBedType.y);
        finish=mix(finish,vec3(0.12,0.55,1.),max(uBedType.x,vBed.y));
        // 基波和收窄脊顶的二次谐波各自在半周期前淡出。
        float bend=q.x*4.2+q.y*2.;
        float phase=64.*q.y+2.2*sin(bend)+5.*noise;
        float span=fwidth(phase);
        float ridge=cos(phase)*(1.-smoothstep(1.,3.1,span));
        ridge+=0.26*cos(2.*phase+0.6)*(1.-smoothstep(1.,3.1,2.*span));
        float ripple=ridge*uRipple*mix(1.,finish.z,wet)*(1.-cliff);
        vec3 bump=bumpN*mix(0.68,finish.y,wet)+vec3(-0.144*cos(bend),0.,-1.)*ripple;
        vec3 delta=mat3(viewMatrix)*mix(bump,stoneN*0.68,chip);
        normal=normalize(normal+(delta-normal*dot(normal,delta))*cover);
        float facets=clamp(dot(bumpN,bumpN)*3.,0.,1.)*(1.-smoothstep(0.004,0.018,length(fwidth(vWPos))));
        float polish=mix(finish.x*(1.+0.44*facets)+0.16*ripple,0.21,chip);
        roughnessFactor=clamp(roughnessFactor-wet*(polish+0.06*noise),0.42,1.);
      }`);
  };
  return setStyle;
}
