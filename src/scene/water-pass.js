// @ts-check
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { U } from '../uniforms.js';
import { causticsOn } from './caustics.js';
import { CAU_U, CAUSTICS_GLSL, compileCaustics } from './caustics-gen.js';

/* ================================================================
 * 水体合成 + 镜头 pass（v2.2.4 合并：原 water-pass 与 lens-pass 合为一体）
 * 水面不再是场景网格，而是紧跟场景渲染的全屏光线合成——
 *   俯视：波面折射偏移采样场景色 + 菲涅尔混入灯带/房间环境反射
 *   水中：按路径长 exp(-σL) 吸收；沿视线 march 阴影图 + 烘焙焦散网纹的灯内散射（光柱被造景剪影切开；步数随画质档 4..14）
 *   仰视水面：全内反射显示缸内镜像（水面平面镜像 RT，仅相机在水下且位于缸体 x/z 范围内时渲染）
 *   侧玻璃：掠射角变平面镜（左右两块镜像 RT，仅相机整个位于缸内时渲染）
 *   水面贴玻璃处：弯月线
 * 玻璃缸走盒相交，池塘/溪流/小河保留网格水面，本 pass 补水下吸收与太阳高光。
 *
 * 合并动机：两个独立全屏 pass 意味着一次全分辨率中间 RT 的写+读（5M 像素下 ~86MB/帧带宽）。
 * 合并后单着色器顺序：折射偏移 → 景深螺旋（围绕偏移后的中心采样，散景与折射物理正确地复合）
 *   → 水体全合成 → 水体纵深雾化。景深螺旋读半分辨率副本（颜色+深度打包），见 lens 注释。
 *
 * 通道结构（避免深度反馈环，这是本项目后期的硬红线）：
 *   RenderPass(场景+深度 → composer A) → 本 pass 读 A 的颜色+深度 + 自己的半分辨率副本，
 *   写 writeBuffer（needsSwap=true）。从不写任何被自己采样的目标；
 *   镜像 RT 渲染期间冻结阴影更新（阴影复用主相机的）。
 * ================================================================ */

/** WAVE_GLSL 的解析梯度（与 water-wave.js 的 waterWave 完全一致，浮叶也贴在同一波面上） */
const GRAD_GLSL = `
vec2 waterGrad(vec2 xz, float t, float flow){
  float qx=xz.x-flow*t*0.9, y=xz.y, a=0.006*uChop;
  return vec2( a*( 7.0*cos(qx*7.0+t*1.3) + 5.0*cos((qx+y)*5.0+t*0.9) ),
               a*( 9.0*cos(y*9.0+t*1.7) + 5.0*cos((qx+y)*5.0+t*0.9) ) );
}`;

/** 景深的弥散圆与螺旋采样都读半分辨率副本（tHalf：rgb=场景色，a=原始深度）：
 *  散焦像素每点 2 次全分辨率随机采样在 4M 像素下带宽爆炸（实测 +29 FPS），
 *  半分辨率让采样量减半且缓存命中翻两番——散景本来就是模糊，视觉无损 */
/** 弥散圆强度（像素 / 屈光度，按 1000 px 画面高归一）与最大半径（像素） */
const DOF_K=26, DOF_MAX=11;
/** 俯视水面的折射晃动倍率（1 = 物理值：波面折射方向差 × 水中路径长） */
const REFR_K=1.0;
/** 下行光程吸收相对视线吸收的倍率：光从水面到物体这段的衰减（1 = 与视线同一吸收系数） */
const LIGHT_ATT=0.9;
/** 水中每单位路径的雾化系数与上限（上限防止背景整片糊成单色） */
const HAZE_K=0.24, HAZE_MAX=0.42;

/**
 * @param {{ camera:THREE.PerspectiveCamera, scene:THREE.Scene, light:THREE.SpotLight,
 *   waterY:number, box:{min:THREE.Vector3, max:THREE.Vector3},
 *   waterUniforms:any, sourceRT?:{ texture:THREE.Texture, depthTexture:THREE.DepthTexture|null }|null }} opts
 *   waterUniforms：tank.js 的水面 uniforms（uTime/uFlow/uSky/uDeep/uLamp* 直接共享引用，昼夜/款式更新自动流入）
 *   sourceRT：渲染尺度分离（render-scale.js）的场景 RT；提供时颜色/深度都从它读（composer 目标不再需要深度纹理）
 */
export function createWaterPass({ camera, scene, light, waterY, box, waterUniforms, sourceRT=null }){
  const u = {
    tScene:{value:/** @type {THREE.Texture|null} */ (null)}, tDepth:{value:/** @type {THREE.Texture|null} */ (null)},
    tHalf:{value:/** @type {THREE.Texture|null} */ (null)},
    uProjInv:{value:new THREE.Matrix4()}, uViewInv:{value:new THREE.Matrix4()}, uVP:{value:new THREE.Matrix4()},
    uRes:{value:new THREE.Vector2(1,1)}, uCam:{value:new THREE.Vector3()}, uFrame:{value:0},
    // —— 与场景水面共享的 uniform 对象（daynight / setShell / ambience 更新即生效）——
    uTime:waterUniforms.uTime, uFlow:waterUniforms.uFlow, uChop:waterUniforms.uChop,
    uSky:waterUniforms.uSky, uDeep:waterUniforms.uDeep,
    uLampY:waterUniforms.uLampY, uLampHalf:waterUniforms.uLampHalf,
    uLampXZ:waterUniforms.uLampXZ, uLampXZ2:waterUniforms.uLampXZ2,
    uLampCol:waterUniforms.uLampCol, uLampK:waterUniforms.uLampK,
    // —— 水体自己的 ——
    uNatural:waterUniforms.uClear, uCaustics:causticsOn, uWaterOn:{value:1}, uTurb:{value:0},              // 开缸浊度 0..1（ambience 每帧写）
    uWaterY:{value:waterY}, uNight:U.night,
    uMin:{value:box.min.clone()}, uMax:{value:box.max.clone()},
    uSigma:{value:new THREE.Vector3(0.5,0.18,0.24)}, uSigmaK:{value:0.4},
    uShafts:{value:0.1}, uShaftCol:{value:new THREE.Vector3(1,0.95,0.85)},
    uLightAtt:{value:LIGHT_ATT},                      // 下行光程吸收倍率（0 = 关）
    uSteps:{value:14}, ...CAU_U,   // march 步数随画质档缩放；焦散调制读实时波面生成的焦散图（caustics-gen.js）
    uShadowOn:{value:0}, tShadow:{value:/** @type {THREE.Texture|null} */ (null)}, uShadowM:{value:new THREE.Matrix4()},
    uLightDir:{value:new THREE.Vector3(0.05,-1,0.1)},
    uMirrorOn:{value:0}, tMirror:{value:/** @type {THREE.Texture|null} */ (null)}, uMirrorVP:{value:new THREE.Matrix4()},
    uSideOn:{value:0}, tMirrorL:{value:/** @type {THREE.Texture|null} */ (null)}, tMirrorR:{value:/** @type {THREE.Texture|null} */ (null)},
    uMirrorLVP:{value:new THREE.Matrix4()}, uMirrorRVP:{value:new THREE.Matrix4()},
    // —— 镜头（景深 + 水体纵深雾化；原 lens-pass 迁入）——
    uTexel:{value:new THREE.Vector2()}, uScale:{value:1},
    uDofOn:{value:1}, uFocus:{value:5}, uK:{value:DOF_K}, uMaxR:{value:DOF_MAX}, uTaps:{value:24},
    uHazeOn:{value:0}, uColor:{value:new THREE.Color()}, uDensity:{value:HAZE_K}, uMaxMix:{value:HAZE_MAX},
  };

  const mat=new THREE.ShaderMaterial({
    uniforms:u, depthTest:false, depthWrite:false,
    vertexShader:`varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
    fragmentShader:`
      uniform sampler2D tScene, tDepth, tHalf;
      uniform mat4 uProjInv, uViewInv, uVP;
      uniform vec2 uRes, uLampHalf, uLampXZ, uLampXZ2, uTexel;
      uniform vec3 uCam, uSky, uDeep, uLampCol, uSigma, uShaftCol, uLightDir, uMin, uMax, uColor;
      uniform float uFrame, uTime, uFlow, uChop, uWaterY, uLampY, uLampK, uSigmaK, uShafts, uShadowOn, uTurb, uLightAtt,
                    uMirrorOn, uSideOn, uWaterOn, uNatural, uCaustics, uNight,
                    uScale, uDofOn, uFocus, uK, uMaxR, uTaps, uHazeOn, uDensity, uMaxMix;
      uniform mat4 uShadowM, uMirrorVP, uMirrorLVP, uMirrorRVP;
      uniform sampler2D tShadow, tMirror, tMirrorL, tMirrorR;
      ${CAUSTICS_GLSL}
      uniform float uSteps;
      varying vec2 vUv;
      #define REFR_K ${REFR_K.toFixed(2)}
      ${GRAD_GLSL}
      // 毛细波只扰动光学法线。掠射时每像素覆盖更远，先衰减短波，避免远端闪烁。
      vec2 opticalGrad(vec2 xz, float dist, float cosView){
        vec2 q=xz-vec2(uFlow*uTime*0.9,0.);
        float footprint=dist*uTexel.y/max(abs(cosView),0.025);
        vec2 a=vec2(27.,19.), b=vec2(-21.,43.);
        vec2 fine=a*0.00032*cos(dot(q,a)+3.2*uTime)*(1.-smoothstep(0.025,0.085,footprint))
                 +b*0.00015*cos(dot(q,b)-4.6*uTime)*(1.-smoothstep(0.018,0.062,footprint));
        return waterGrad(xz,uTime,uFlow)+fine*uChop;
      }
      // 水面投影压缩了倒影，按斜率展开细半径交叉采样，保留珊瑚枝条与水草轮廓而不糊成团。景深关闭时也只读场景色。
      vec3 surfaceReflection(vec2 uv, vec2 slope){
        vec2 radius=vec2(0.85,1.25)+min(abs(slope)*18.,vec2(1.2));
        vec2 a=uTexel*uScale*radius*vec2(0.86,0.5);
        vec2 b=uTexel*uScale*radius*vec2(-0.5,0.86);
        return texture2D(tScene,uv).rgb*0.36+0.16*(
          texture2D(tScene,clamp(uv+a,vec2(0.001),vec2(0.999))).rgb+
          texture2D(tScene,clamp(uv-a,vec2(0.001),vec2(0.999))).rgb+
          texture2D(tScene,clamp(uv+b,vec2(0.001),vec2(0.999))).rgb+
          texture2D(tScene,clamp(uv-b,vec2(0.001),vec2(0.999))).rgb);
      }
      float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056,0.00583715)))); }
      float coc(float depth){
        // 逆投影的齐次 w 就是视深的倒数，景深采样不必逐点求两次倒数。
        float invZ=uProjInv[2].w*(depth*2.0-1.0)+uProjInv[3].w;
        return min(abs(1.0/uFocus-invZ)*uK*uScale, uMaxR*uScale);
      }
      // 光柱用的焦散调制：水柱中这一点的焦散光强（实时波面生成图，单通道、固定模糊档）——
      // 近水面光还没聚焦（≈1），往下网纹逐渐成形，光柱被切成一缕缕
      float cauLite(vec3 w){
        float c=cauMono(w, 1.5);
        return mix(1.0, clamp(c,0.15,3.2), 0.72*uCaustics);
      }
      // 主相机阴影图上的可见性（光柱被石头/沉木/鱼剪影切开）
      float shadowVis(vec3 p){
        if(uShadowOn<0.5) return 1.0;
        vec4 sc=uShadowM*vec4(p,1.0);
        if(sc.w<=1e-5) return 1.0;
        sc.xyz/=sc.w;
        if(sc.x<0.0||sc.x>1.0||sc.y<0.0||sc.y>1.0) return 1.0;
        float d=textureLod(tShadow, sc.xy, 0.0).x;
        return step(sc.z-0.0035, d);
      }
      // 房间 + 灯带：俯视水面反射的环境（灯带查 A/B 两块矩形，跟随昼夜调光）
      vec3 roomEnv(vec3 o, vec3 r){
        vec3 c=mix(vec3(0.012), vec3(0.04), smoothstep(-0.2,0.7,r.y));
        if(r.y>0.01){
          float t=(uLampY-o.y)/r.y;
          vec2 q=o.xz+r.xz*t;
          vec2 e1=abs(q-uLampXZ)-uLampHalf, e2=abs(q-uLampXZ2)-uLampHalf;
          float hit=max(1.0-smoothstep(0.0,0.05,max(e1.x,e1.y)), 1.0-smoothstep(0.0,0.05,max(e2.x,e2.y)));
          c+=uLampCol*uLampK*0.55*hit*exp(-t*0.08);
        }
        return c;
      }
      vec2 boxHit(vec3 o, vec3 d, out int f0, out int f1){
        vec3 inv=mix(vec3(-1.),vec3(1.),step(0.,d))/max(abs(d),vec3(1e-6));
        vec3 ta=(uMin-o)*inv, tb=(uMax-o)*inv;
        vec3 tmin=min(ta,tb), tmax=max(ta,tb);
        float t0=max(max(tmin.x,tmin.y),tmin.z), t1=min(min(tmax.x,tmax.y),tmax.z);
        f0=tmin.x>=tmin.y&&tmin.x>=tmin.z?0:(tmin.y>=tmin.z?1:2);
        f1=tmax.x<=tmax.y&&tmax.x<=tmax.z?0:(tmax.y<=tmax.z?1:2);
        return vec2(t0,t1);
      }
      void main(){
        float z=texture2D(tDepth, vUv).x;
        if(z>=1.0){ gl_FragColor=vec4(texture2D(tScene,vUv).rgb,0.); return; }
        vec4 vp=uProjInv*vec4(vec3(vUv,z)*2.0-1.0,1.0);
        vec3 P=(uViewInv*vec4(vp.xyz/vp.w,1.0)).xyz;
        vec3 o=uCam, d=normalize(P-o);
        float tSc=distance(P,o);
        int f0, f1;
        vec2 th=boxHit(o,d,f0,f1);
        float tIn=max(th.x,0.0), tOut=min(th.y,tSc);
        bool inWater=uWaterOn>0.5 && tOut>tIn;
        bool fromTop=inWater && th.x>0.0 && f0==1 && d.y<0.0;
        bool outTop=inWater && f1==1 && d.y>0.0 && th.y<tSc;
        // ---- 俯视水面的折射偏移量（先算：景深螺旋要围绕偏移后的中心采样）----
        vec3 pIn=o+d*tIn;
        vec2 refrUv=vUv;
        vec3 refrN=vec3(0.0,1.0,0.0);
        if(fromTop){
          vec2 gr=opticalGrad(pIn.xz,tIn,d.y);
          refrN=normalize(vec3(-gr.x,1.0,-gr.y));
          // 物理折射：用平滑连续的水体盒路径（不依赖 tDepth(vUv)，杜绝前景鱼与深背景间的深度跳变重影与波面折叠），
          // 再以折射采样点的真实深度同步 P/tSc/tOut，确保光柱散射 S、吸收 T 与画面像素严格对齐、无原位暗剪影
          vec3 tw=refract(d, refrN, 0.75), tf=refract(d, vec3(0.0,1.0,0.0), 0.75);
          float Lbox=max(th.y-tIn, 0.0);
          float edgeFade=smoothstep(0.0, 0.06, min(min(pIn.x-uMin.x, uMax.x-pIn.x), min(pIn.z-uMin.z, uMax.z-pIn.z)));
          float dEff=min(Lbox*0.42, 0.55)*edgeFade;
          vec4 sc=uVP*vec4(pIn+(d+(tw-tf)*REFR_K)*dEff, 1.0);
          vec2 uv=clamp(sc.xy/max(sc.w,1e-4)*0.5+0.5, vec2(0.001), vec2(0.999));
          vec2 duv=uv-vUv;
          float duvLen=length(duv);
          if(duvLen>0.018) uv=vUv+duv*(0.018/duvLen);
          float zR=texture2D(tDepth, uv).x;
          if(zR<1.0){
            vec4 vpR=uProjInv*vec4(vec3(uv, zR)*2.0-1.0, 1.0);
            vec3 PR=(uViewInv*vec4(vpR.xyz/vpR.w, 1.0)).xyz;
            float tScR=distance(PR, o);
            if(PR.y<uWaterY+0.002 && tScR>tIn+1e-4){
              refrUv=uv;
              P=PR;
              tSc=tScR;
              tOut=min(th.y, tScR);
            }
          }
        }
        else if(inWater && th.x>0.0 && f0!=1){
          // 平行玻璃的横向位移：使用平滑水体参考距离（不依赖 tDepth(vUv) 且不做非单调回退），
          // 消除近景斜看玻璃时前景鱼重影，并同步折射采样点深度
          vec3 n=f0==0 ? vec3(-sign(d.x),0.,0.) : vec3(0.,0.,-sign(d.z));
          vec3 ray=refract(d,n,1.0/1.5);
          float eH=f0==0 ? min(pIn.z-uMin.z, uMax.z-pIn.z) : min(pIn.x-uMin.x, uMax.x-pIn.x);
          float eV=min(pIn.y-uMin.y, uWaterY-pIn.y);
          float edgeFade=smoothstep(0.,0.095,eH)*smoothstep(0.,0.07,eV);
          float dRef=max(tIn+0.5*max(th.y-tIn, 0.0), 0.8);
          vec4 sc=uVP*vec4(o+d*dRef+(ray-d)*(0.028*edgeFade), 1.0);
          vec2 uv=clamp(sc.xy/max(sc.w,1e-4)*0.5+0.5, vec2(0.001), vec2(0.999));
          vec2 duv=uv-vUv;
          float duvLen=length(duv);
          if(duvLen>0.008) uv=vUv+duv*(0.008/duvLen);
          float zR=texture2D(tDepth, uv).x;
          if(zR<1.0){
            vec4 vpR=uProjInv*vec4(vec3(uv, zR)*2.0-1.0, 1.0);
            vec3 PR=(uViewInv*vec4(vpR.xyz/vpR.w, 1.0)).xyz;
            float tScR=distance(PR, o);
            // 玻璃入射点已在水下，远处背板穿过水位时也应连续折射，否则玻璃棱会错开数像素。
            if(tScR>tIn+1e-4){
              refrUv=uv;
              P=PR;
              tSc=tScR;
              tOut=min(th.y, tScR);
            }
          }
        }
        vec4 center=texture2D(tScene,refrUv);
        float glow=clamp(1.-center.a,0.,1.);
        vec3 col=center.rgb;
        // ---- 景深：黄金角螺旋聚集，样本只有自己的弥散圆够大才计入（清晰的鱼不被晕到背景上）----
        if(uDofOn>0.5){
          float c0=coc(texture2D(tDepth,refrUv).x);
          if(c0>=0.5){
            vec3 acc=col;
            float wsum=1.0;
            // 采样点自适应：弥散圆越大，单点覆盖越大、需要的点数越少（散景本来就在糊）；
            // 小弥散圆必须密采样（否则出螺旋环纹）。典型背景（c0≈0.6·max）省 ~1/3 采样
            float taps=clamp(max(uTaps,8.0)*(0.45+0.55*clamp(c0/max(uMaxR*uScale,1.0),0.0,1.0)), 8.0, uTaps);
            for(int i=0;i<40;i++){                 // 上限 40（最高档满配），低档提前 break
              if(float(i)>=taps) break;
              float fi=float(i)+0.5;
              float r=sqrt(fi/taps)*c0;            // 螺旋半径按实际点数归一，散点覆盖不变
              float a=fi*2.39996323;
              vec2 uv=refrUv+vec2(cos(a),sin(a))*r*uTexel;
              vec4 sampleHalf=textureLod(tHalf,uv,0.0);
              float w=smoothstep(r-1.0, r+0.5, coc(sampleHalf.a));   // 样本自己的弥散圆覆盖到这里才计入
              acc+=sampleHalf.rgb*w; wsum+=w;
            }
            col=acc/wsum;
          }
        }
        // ---- 俯视水面：菲涅尔混入灯带/房间反射（颜色已带折射偏移与景深）----
        if(fromTop){
          float cosI=clamp(dot(-d,refrN),0.0,1.0);
          float F=0.02+0.98*pow(1.0-cosI,5.0);
          vec3 reflected=roomEnv(pIn, reflect(d,refrN));
          col=mix(col,reflected,F);
          glow=max(glow,smoothstep(0.045,0.28,reflected.g)*sqrt(F));
        }
        float L=max(tOut-tIn,0.0);
        // ---- 仰视水面：全内反射显示缸内镜像（镜像 RT 只在相机入水时渲染）----
        if(outTop){
          vec3 h=o+d*th.y;
          vec2 gr=opticalGrad(h.xz,th.y,d.y);
          vec3 n=normalize(vec3(gr.x,-1.0,gr.y));
          float cosI=clamp(dot(-d,n),0.0,1.0);
          float sinT=1.333*sqrt(max(1.0-cosI*cosI,0.0));
          // 斯涅尔窗临界角附近，像素内的微法线陆续进入全反射。
          float cosT=sqrt(max(1.0-sinT*sinT,0.0));
          float R=mix(0.02+0.98*pow(max(1.-cosT,0.),5.),1.,smoothstep(0.93,1.,sinT));
          vec3 refl;
          if(uMirrorOn>0.5){
            vec4 mc=uMirrorVP*vec4(h+vec3(gr.x,0.0,gr.y)*0.06,1.0);
            vec2 muv=clamp(mc.xy/max(mc.w,1e-4)*0.5+0.5, vec2(0.001), vec2(0.999));
            refl=texture2D(tMirror, muv).rgb;
          }else{
            // 缸外仰视：沿反射线做 6 步屏幕空间深度命中（加一次中点细化），优先映出前/中/后景真实近水面珊瑚、水草与鱼。
            vec3 rd=mix(vec3(d.x,-d.y,d.z),reflect(d,n),smoothstep(0.,0.36,d.y));
            rd.y=min(rd.y,-0.2*d.y);
            vec3 tq=abs(mix(uMin,uMax,step(0.,rd))-h)/max(abs(rd),vec3(1e-5));
            float tx=min(min(tq.x,tq.y),tq.z);
            float tHit=tx*0.72, prevT=0.0;
            vec2 hitUv=vec2(0.5);
            float hitW=0.0, hitOk=0.0;
            for(int i=1;i<=6;i++){
              float ft=(float(i)-0.25)/6.0;
              float tr=tx*(0.06+0.86*ft*ft);
              vec3 q=h+rd*tr;
              vec4 sc=uVP*vec4(q,1.0);
              if(sc.w>0.05){
                vec2 uv=sc.xy/sc.w*0.5+0.5;
                if(uv.x>0.002 && uv.x<0.998 && uv.y>0.002 && uv.y<0.998){
                  float zs=texture2D(tDepth,uv).x;
                  if(zs<0.9999){
                    vec4 vps=uProjInv*vec4(vec3(uv,zs)*2.0-1.0,1.0);
                    vec3 ps=(uViewInv*vec4(vps.xyz/max(abs(vps.w),1e-5)*sign(vps.w+1e-6),1.0)).xyz;
                    float ds=distance(ps,o), dq=distance(q,o);
                    float thick=0.22+0.26*ft;
                    if(ps.y<uWaterY-0.003 && dq>=ds-0.05 && dq<=ds+thick){
                      // 命中后二分一次细化边界，消除步进硬阶
                      float tm=0.5*(prevT+tr);
                      vec3 qm=h+rd*tm;
                      vec4 scm=uVP*vec4(qm,1.0);
                      if(scm.w>0.05){
                        vec2 uvm=scm.xy/scm.w*0.5+0.5;
                        float zm=texture2D(tDepth,clamp(uvm,vec2(0.001),vec2(0.999))).x;
                        if(zm<0.9999){
                          vec4 vpm=uProjInv*vec4(vec3(uvm,zm)*2.0-1.0,1.0);
                          vec3 pm=(uViewInv*vec4(vpm.xyz/max(abs(vpm.w),1e-5)*sign(vpm.w+1e-6),1.0)).xyz;
                          if(pm.y<uWaterY-0.003 && distance(qm,o)>=distance(pm,o)-0.05){ uv=uvm; tr=tm; }
                        }
                      }
                      hitUv=uv; tHit=tr; hitOk=1.0;
                      vec2 bd=min(uv,1.0-uv);
                      hitW=smoothstep(0.0,0.035,min(bd.x,bd.y));
                      break;
                    }
                  }
                }
              }
              prevT=tr;
            }
            if(hitOk>0.5){
              vec3 sampleCol=surfaceReflection(clamp(hitUv,vec2(0.001),vec2(0.999)),gr);
              float peak=max(sampleCol.r,max(sampleCol.g,sampleCol.b));
              float fade=exp(-tHit*0.42);
              refl=mix(uColor*0.78,sampleCol/(1.0+0.95*peak),0.74*hitW*fade);
            }else{
              vec4 sc=uVP*vec4(h+rd*tx*0.62,1.0);
              vec2 uv=sc.xy/max(sc.w,1e-4)*0.5+0.5;
              vec2 bd=min(uv,1.0-uv);
              float vis=smoothstep(0.0,0.04,min(bd.x,bd.y))*smoothstep(0.0,0.05,sc.w);
              vec3 bg=surfaceReflection(clamp(uv,vec2(0.001),vec2(0.999)),gr);
              float peak=max(bg.r,max(bg.g,bg.b));
              refl=mix(uColor*0.78,bg/(1.0+1.4*peak),0.26*vis);
            }
            // 后玻璃交线处逐渐接回原画面，避免倒影带切断玻璃棱。
            R*=smoothstep(0.,0.20,tx)*smoothstep(0.,0.25,L);
          }
          vec2 lampEdge=min(abs(h.xz-uLampXZ),abs(h.xz-uLampXZ2))-uLampHalf;
          float glint=smoothstep(0.025,0.095,dot(gr,d.xz))*(1.-smoothstep(0.,0.48,length(max(lampEdge,vec2(0.)))));
          refl+=uLampCol*uLampK*(1.-uNight)*0.028*glint;
          refl*=exp(-uSigma*uSigmaK*L*0.9);
          col=mix(col,refl,R);
        }
        // ---- 侧玻璃：缸内看掠射角是平面镜（左右镜像 RT 只在相机入缸时渲染）----
        bool outSide=inWater && f1==0 && th.y<tSc;
        if(outSide && uSideOn>0.5){
          vec3 h=o+d*th.y;
          float cosI=abs(d.x);
          float R=1.0-smoothstep(0.6,0.72,cosI);
          if(R>0.0){
            vec4 mc=d.x>0.0 ? uMirrorRVP*vec4(h,1.0) : uMirrorLVP*vec4(h,1.0);
            vec2 muv=clamp(mc.xy/max(mc.w,1e-4)*0.5+0.5, vec2(0.001), vec2(0.999));
            vec3 refl=d.x>0.0 ? texture2D(tMirrorR,muv).rgb : texture2D(tMirrorL,muv).rgb;
            refl*=exp(-uSigma*uSigmaK*(L+(uMax.x-uMin.x)*0.5));
            col=mix(col,refl,R*0.92);
          }
        }
        // ---- 吸收 + 灯内散射（光柱）：march 阴影图 × 焦散调制，HG 相函数 ----
        if(inWater){
          vec3 sig=uSigma*uSigmaK*(1.0+3.0*clamp(uTurb,0.0,1.0));
          vec3 T=exp(-sig*L);
          vec3 S=vec3(0.0);
          // 散射色要亮（青白打底，掺主题水色）；夜间光柱由 uShaftCol 跟随主灯变暗
          vec3 scat=mix(vec3(0.75,0.95,1.0), uSky, 0.45)*1.6;
          if(L>0.02 && uShafts>0.01){
            float n=max(uSteps, 4.0);              // 步数随画质档缩放（dt 跟着放大，积分量不变）
            float j=fract(ign(gl_FragCoord.xy)+uFrame*0.618034);
            float dt=L/n;
            float cosP=dot(uLightDir,d);
            float ph=0.55;
            float hg=(1.0-ph*ph)/pow(max(1.0+ph*ph-2.0*ph*cosP,1e-4),1.5)/12.566;
            float phase=0.35/12.566+hg*0.65;
            // 光程 down+t 沿射线线性增长，递推透射率，避免每步计算三次 exp。
            vec3 falloff=exp(-sig*(1.-d.y)*dt);
            vec3 energy=uShaftCol*dt*exp(-sig*(max(uWaterY-pIn.y,0.)+(1.-d.y)*j*dt));
            for(int i=0;i<28;i++){                 // 上限 28（最高档接近满配），低档提前 break
              if(float(i)>=n) break;
              float t=(float(i)+j)*dt;
              vec3 p=pIn+d*t;
              // 由真实灯盘边界扩散，水面下两束光逐渐汇合，条灯也沿自身长轴扩展。
              vec2 edge=min(abs(p.xz-uLampXZ),abs(p.xz-uLampXZ2))-uLampHalf;
              float spread=0.16+0.52*max(uLampY-p.y,0.);
              float cone=1.-smoothstep(0.,spread,length(max(edge,vec2(0.))));
              // 入水处的柔光跟随灯盘和阴影，往下渐收，让深处保留对比。
              float shallow=(1.-uNight)*(1.-smoothstep(0.,1.35,uWaterY-p.y));
              S+=energy*shadowVis(p)*cauLite(p)*(0.12+cone*(1.45+shallow*(0.36+0.65*cone)));
              energy*=falloff;
            }
            S*=phase*uShafts*3.4*scat;
            S+=scat*(1.0-T.g)*0.05*uShafts;   // 深水微弱悬浮纱
          }
          // 下行光程（学自 tidewater Underwater 的"按水深衰减的日光/天光"）：照到缸内物体上的光
          // 先从水面走下来 dn 深——红光丢得最快，越深越暗、越偏青，缸里自然上亮下暗。
          // 只对落在水体盒内的命中点（背光幕、房间不经过水）；视线那一段由下面的 T 负责
          if(tSc<=th.y+1e-3 && uLightAtt>0.0){
            float dn=max(uWaterY-P.y, 0.0);
            col*=exp(-sig*dn*uLightAtt);
          }
          col=col*T+S+uDeep*(1.-T)*0.32;
          // ---- 弯月线：表面张力把水沿玻璃提起一道薄边，上缘断续反光、下缘压一条折射暗带 ----
          if(th.x>0.0 && f0!=1){
            float along=pIn.x+pIn.z*1.3;
            float swell=0.5+0.5*sin(along*3.1+sin(along*7.7+uTime*0.23)*1.1+uTime*0.31);
            float dy=pIn.y-uWaterY+0.004+0.0022*sin(along*9.0+uTime*0.7);
            float thick=mix(0.006,0.010,swell);
            col*=1.0-0.3*smoothstep(-0.034,-0.012,dy)*(1.0-smoothstep(-0.010,0.0,dy));
            col+=(uLampCol*uLampK*0.8+vec3(0.2))*vec3(0.5,0.55,0.56)
                *(1.0-smoothstep(0.0,thick,abs(dy)))*mix(0.08,0.46,swell*swell)*smoothstep(0.,0.035,L);
          }
        }
        // ---- 水体纵深雾化（自然水域的水面着色器已按水深处理通透度，玻璃缸由上面的吸收接管；
        //      本段只在 uHazeOn 打开时起效，正常接线恒关，留给调试钩子 haze(on) 做 A/B）----
        if(uHazeOn>0.5){
          float Lh=inWater ? L : 0.0;
          if(!inWater && uWaterOn>0.5){ /* 与水体盒不相交的像素：路径长 0 */ }
          float tb=clamp(uTurb, 0.0, 1.0);
          vec3 hc=mix(uColor, uColor*vec3(1.08,1.04,0.82)+0.03, tb*0.6);
          col=mix(col, hc, min(1.0-exp(-Lh*uDensity*(1.0+3.0*tb)), min(uMaxMix+0.3*tb, 0.8)));
        }
        if(uNatural>0.5 && P.y<uWaterY && o.y>uWaterY){
          // 自然水域只计算视线在水下的那一段，岸上景物保持清晰。
          float path=(uWaterY-P.y)/max(-d.y,0.001);
          vec3 trans=exp(-uSigma*uSigmaK*path*0.45);
          col=col*trans+uDeep*(1.-trans);
          vec2 slope=waterGrad((P-d*path).xz,uTime,uFlow);
          vec3 n=normalize(vec3(-slope.x,0.52,-slope.y));
          float sun=pow(max(0.,dot(reflect(uLightDir,n),-d)),360.)*smoothstep(0.,0.14,path);
          if(uCaustics>0.5) sun*=0.32+0.68*smoothstep(0.8,1.8,cauMono(P,1.5));
          col+=uShaftCol*sun*1.5;
          glow=max(glow,sun);
        }
        gl_FragColor=vec4(col,glow);
      }`,
  });
  const quad=new FullScreenQuad(mat);

  /* ---------- 私有目标：半分辨率副本与三块镜像（减分辨率，条件渲染） ---------- */
  const hdr=(/** @type {number} */ w,/** @type {number} */ h)=>
    new THREE.WebGLRenderTarget(Math.max(1,Math.round(w)),Math.max(1,Math.round(h)),{type:THREE.HalfFloatType,depthBuffer:false});
  const rtHalf=hdr(2,2), rtMirror=hdr(1,1), rtSide=[hdr(1,1), hdr(1,1)];   // 先占位，首帧按绘制缓冲 setSize
  u.tHalf.value=rtHalf.texture;
  rtHalf.texture.name='water.half'; rtMirror.texture.name='water.mirror'; rtSide[0].texture.name='water.side0'; rtSide[1].texture.name='water.side1';
  // 半分辨率副本的降采样：颜色 + 深度打包进 alpha
  const downMat=new THREE.ShaderMaterial({
    uniforms:{ tDiffuse:{value:null}, tDepth:{value:null} },
    vertexShader:`varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.0,1.0); }`,
    fragmentShader:`uniform sampler2D tDiffuse, tDepth; varying vec2 vUv;
      void main(){ gl_FragColor=vec4(texture2D(tDiffuse,vUv).rgb, texture2D(tDepth,vUv).x); }`,
    depthTest:false, depthWrite:false });
  const downQuad=new FullScreenQuad(downMat);
  const _db=new THREE.Vector2();
  /** @param {any} renderer */
  function alloc(renderer){
    renderer.getDrawingBufferSize(_db);
    // 原地 setSize（不重建纹理对象）：tHalf 的引用已挂进主 uniform
    rtHalf.setSize(Math.max(2,Math.round(_db.x/2)), Math.max(2,Math.round(_db.y/2)));
    rtMirror.setSize(Math.max(1,Math.round(_db.x/2)), Math.max(1,Math.round(_db.y/2)));
    rtSide[0].setSize(Math.max(1,Math.round(_db.x*0.55)), Math.max(1,Math.round(_db.y*0.55)));
    rtSide[1].setSize(Math.max(1,Math.round(_db.x*0.55)), Math.max(1,Math.round(_db.y*0.55)));
    u.uRes.value.set(_db.x,_db.y);
    u.uTexel.value.set(1/_db.x, 1/_db.y);
    u.uScale.value=_db.y/1000;
  }

  /* ---------- 平面镜像渲染（学自 aquarium-editor renderMirror）：冻结阴影，复用主相机投影 ---------- */
  const mirrorCam=new THREE.PerspectiveCamera();
  const _v=new THREE.Vector3(), _t=new THREE.Vector3(), clearColor=new THREE.Color();
  /** @param {any} renderer @param {'x'|'y'} axis @param {number} k @param {any} target @param {THREE.Matrix4} vpOut */
  function renderMirror(renderer, axis, k, target, vpOut){
    mirrorCam.copy(camera);
    camera.getWorldPosition(_v);
    camera.getWorldDirection(_t).add(_v);
    _v[axis]=2*k-_v[axis]; _t[axis]=2*k-_t[axis];
    mirrorCam.position.copy(_v);
    mirrorCam.up.set(0, axis==='y'?-1:1, 0);
    mirrorCam.lookAt(_t);
    mirrorCam.updateMatrixWorld(true);
    const bg=scene.background; scene.background=null;
    const oc=renderer.getClearColor(clearColor), oa=renderer.getClearAlpha();
    const su=renderer.shadowMap.autoUpdate, sn=renderer.shadowMap.needsUpdate;
    renderer.shadowMap.autoUpdate=false; renderer.shadowMap.needsUpdate=false;   // 镜像复用主相机的阴影
    const prev=renderer.getRenderTarget();
    try{
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000,1); renderer.clear();
      renderer.render(scene, mirrorCam);
    }catch(err){ renderer.setRenderTarget(prev); throw err; }
    finally{
      renderer.shadowMap.autoUpdate=su; renderer.shadowMap.needsUpdate=sn;
      renderer.setClearColor(oc,oa);
      scene.background=bg;
    }
    vpOut.multiplyMatrices(mirrorCam.projectionMatrix, mirrorCam.matrixWorldInverse);
  }

  let frame=0;
  class TankLensPass extends Pass {
    /** @param {any} renderer @param {any} writeBuffer @param {any} readBuffer */
    render(renderer, writeBuffer, readBuffer){
      if(rtHalf.width!==Math.round(renderer.domElement.width/2) || rtHalf.height!==Math.round(renderer.domElement.height/2)) alloc(renderer);
      u.tScene.value=sourceRT ? sourceRT.texture : readBuffer.texture;
      u.tDepth.value=sourceRT ? /** @type {THREE.DepthTexture} */ (sourceRT.depthTexture) : readBuffer.depthTexture;
      u.uProjInv.value.copy(camera.projectionMatrixInverse);
      u.uViewInv.value.copy(camera.matrixWorld);
      u.uVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      u.uCam.value.setFromMatrixPosition(camera.matrixWorld);
      u.uFrame.value=frame++%64;
      // 雾色就是当前水色（昼夜/主题都由 daynight 改 scene.fog.color），稍提亮免得后排发黑
      if(scene.fog) u.uColor.value.copy(scene.fog.color).multiplyScalar(1.35);
      // 主灯：光柱颜色/方向、阴影图（首次阴影渲染前 map 为空 → 光柱退化为无遮挡）
      u.uShaftCol.value.set(light.color.r, light.color.g, light.color.b).multiplyScalar(light.intensity/16);
      u.uLightDir.value.copy(light.target.position).sub(light.position).normalize();
      const sm=/** @type {any} */ (light).shadow;
      if(sm?.map){ u.uShadowOn.value=light.castShadow?1:0; u.tShadow.value=sm.map.texture; u.uShadowM.value.copy(sm.matrix); }
      else u.uShadowOn.value=0;
      // 条件镜像：镜像 = 一整次场景重渲（含全部蒙皮鱼网格），只在着色器真的会采样时才渲。
      // 水面镜像：相机在水下且位于缸体 x/z 范围内；侧玻璃镜像：相机整个位于缸内。
      const cp=camera.position;
      const inXZ=u.uWaterOn.value>0 && cp.x>box.min.x && cp.x<box.max.x && cp.z>box.min.z && cp.z<box.max.z;
      const below=cp.y<waterY+0.02 && inXZ;
      u.uMirrorOn.value=below?1:0;
      if(below) renderMirror(renderer,'y',waterY,rtMirror,u.uMirrorVP.value);
      u.tMirror.value=rtMirror.texture;
      const inTank=inXZ && cp.y>box.min.y;
      u.uSideOn.value=inTank?1:0;
      if(inTank){
        renderMirror(renderer,'x',box.min.x,rtSide[0],u.uMirrorLVP.value);
        renderMirror(renderer,'x',box.max.x,rtSide[1],u.uMirrorRVP.value);
      }
      u.tMirrorL.value=rtSide[0].texture; u.tMirrorR.value=rtSide[1].texture;
      // 半分辨率副本（景深开着才需要）
      if(u.uDofOn.value>0.5){
        downMat.uniforms.tDiffuse.value=u.tScene.value;
        downMat.uniforms.tDepth.value=u.tDepth.value;
        renderer.setRenderTarget(rtHalf);
        downQuad.render(renderer);
      }
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      quad.render(renderer);
    }
    dispose(){ rtHalf.dispose(); rtMirror.dispose(); rtSide[0].dispose(); rtSide[1].dispose(); mat.dispose(); quad.dispose(); downMat.dispose(); downQuad.dispose(); }
  }
  const pass=new TankLensPass();

  let focus=-1;
  const fv=new THREE.Vector3();
  return Object.assign(pass, {
    uniforms:u,
    /** 在模型下载时提交水体、景深与焦散着色器，复用尚未扩容的离屏目标。 @param {THREE.WebGLRenderer} renderer */
    precompile(renderer){
      const prev=renderer.getRenderTarget();
      try{
        renderer.setRenderTarget(rtHalf);
        // r187 的程序键包含顶点属性。与 FullScreenQuad 一致，保留 position 和 uv，不带 normal。
        renderer.compile(new THREE.Mesh(new THREE.PlaneGeometry().deleteAttribute('normal'), [mat, downMat]), camera);
        compileCaustics(renderer);
      }finally{ renderer.setRenderTarget(prev); }
    },
    /** 光柱强度（画质最低档关） @param {number} k */
    setShafts(k){ u.uShafts.value=k; },
    /** 光柱 march 步数（画质档驱动：高清 14 → 低档 4..7） @param {number} n */
    setSteps(n){ u.uSteps.value=Math.max(4, Math.min(28, Math.round(n))); },
    /** 水体合成开关（自然水域 / 编辑器俯视时关；自然水域仍按水深计算吸收） @param {boolean} on */
    setWaterOn(on){ u.uWaterOn.value=on?1:0; },
    /** 景深开关 @param {boolean} on */
    setDof(on){ u.uDofOn.value=+on; },
    /** 景深强度倍率（缸型驱动：ADA 作品照是全景深，后景草要和前景一样清楚） @param {number} k */
    setDofScale(k){ u.uK.value=DOF_K*k; },
    /** 水体纵深雾化（调试 A/B 用；正常接线恒关——玻璃缸由吸收接管，自然水域水面自管） @param {boolean} on */
    setHaze(on){ u.uHazeOn.value=+on; },
    /** 景深采样点数（画质档驱动：高清 24 → 低档 10） @param {number} n */
    setTaps(n){ u.uTaps.value=Math.max(8, Math.min(40, Math.round(n))); },
    /** 每帧调用：对焦距离平滑拉向目标点（相机到该点的视向距离） @param {THREE.Vector3} target @param {number} dt */
    focusOn(target, dt){
      const want=Math.max(0.2, -fv.copy(target).applyMatrix4(camera.matrixWorldInverse).z);
      if(!Number.isFinite(want)) return;          // 机位无效的帧不动焦点，免得 NaN 再也缓动不回来
      focus = focus<0 ? want : focus+(want-focus)*(1-Math.exp(-dt*4));
      u.uFocus.value=focus;
    },
  });
}
