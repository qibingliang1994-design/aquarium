// @ts-check
import * as THREE from 'three';

/* ================================================================
 * 露石绕流：流水（溪流）里露出水面的石头，迎流面压出几道贴着石头的驻波，
 * 两侧甩出两条向下游张开的水纹，石后是一段顺流拉长的碎纹。
 * 石头的位置和大小取自网格与水面的真实交线，不手填；石头数为 0 的水域整段跳过，画面逐值不变。
 * ================================================================ */

export const RIPPLE_MAX=12;
/** 水面处的石头：中心 x z、半宽 rx rz @typedef {{ x:number, z:number, rx:number, rz:number }} WetRock */

const _a=new THREE.Vector3(), _b=new THREE.Vector3(), _box=new THREE.Box3();

/** 网格与水平面 y 的交线外框；没有露出水面（或整块在水上）返回 null
 * @param {THREE.Mesh} mesh matrixWorld 已更新 @param {number} y @returns {WetRock|null} */
export function waterlineOf(mesh, y){
  const g=mesh.geometry, p=g.attributes.position, idx=g.index;
  if(!g.boundingBox) g.computeBoundingBox();
  _box.copy(/** @type {THREE.Box3} */ (g.boundingBox)).applyMatrix4(mesh.matrixWorld);
  if(_box.min.y>y || _box.max.y<y+0.015) return null;
  let x0=Infinity, x1=-Infinity, z0=Infinity, z1=-Infinity;
  const n=idx ? idx.count : p.count, at=(/** @type {number} */ i)=>idx ? idx.getX(i) : i;
  for(let i=0;i<n;i+=3) for(let k=0;k<3;k++){
    _a.fromBufferAttribute(p, at(i+k)).applyMatrix4(mesh.matrixWorld);
    _b.fromBufferAttribute(p, at(i+(k+1)%3)).applyMatrix4(mesh.matrixWorld);
    if((_a.y>=y)===(_b.y>=y)) continue;
    const t=(y-_a.y)/(_b.y-_a.y), x=_a.x+(_b.x-_a.x)*t, z=_a.z+(_b.z-_a.z)*t;
    x0=Math.min(x0,x); x1=Math.max(x1,x); z0=Math.min(z0,z); z1=Math.max(z1,z);
  }
  return x1-x0>0.04 ? { x:(x0+x1)/2, z:(z0+z1)/2, rx:(x1-x0)/2, rz:Math.max(0.02,(z1-z0)/2) } : null;
}

/** GLSL：返回 (坡度 x, 坡度 z, 亮纹)。流向恒为 +x；调用方已声明 uTime / uFlow */
export const RIPPLE_GLSL=`
uniform int uRipN;
uniform vec4 uRip[${RIPPLE_MAX}];
float ripH(vec2 c){ vec3 q=fract(vec3(c.xyx)*0.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float ripN(vec2 p){                                                  // 平滑值噪声 0..1
  vec2 c=floor(p), f=fract(p); f=f*f*f*(f*(f*6.0-15.0)+10.0);
  return mix(mix(ripH(c),ripH(c+vec2(1.0,0.0)),f.x), mix(ripH(c+vec2(0.0,1.0)),ripH(c+vec2(1.0,1.0)),f.x), f.y);
}
vec3 rockFlow(vec2 p){
  vec3 acc=vec3(0.0);
  for(int i=0;i<${RIPPLE_MAX};i++){
    if(i>=uRipN) break;
    vec4 R=uRip[i];
    vec2 d=p-R.xy;
    float a=min(R.z,R.w), len=0.5+a*2.6;
    if(d.x<-R.z-0.3 || d.x>R.z+len*1.8 || abs(d.y)>R.w+0.2+0.25*max(0.0,d.x)) continue;
    float id=float(i)*7.31;
    vec2 e=d/R.zw;
    float r=max(length(e),1e-3), s=(r-1.0)*a;                       // s：离石边的距离
    float wob=ripN(p*3.1+vec2(id,-uTime*0.11));
    // 迎流面：紧贴石头的两三道驻波，越靠石头越密；只在上游扇面，强弱和间距随噪声参差，不成整圈
    float bow=smoothstep(0.05,-0.85,e.x/r)*exp(-max(s,0.0)*17.0)*smoothstep(-0.06,0.0,s)*smoothstep(0.15,0.8,wob);
    float ph=135.0*s/(1.0+3.0*s)+wob*3.5+0.4*sin(uTime*0.9+id);
    acc.xy+=normalize(d)*cos(ph)*bow*0.22;
    acc.z+=pow(max(0.0,cos(ph)),5.0)*bow*0.9;
    // 两侧水纹：从石头最宽处起向下游缓缓张开；强弱的团块顺流漂
    float x=max(d.x,0.0), fade=smoothstep(-0.7,0.15,e.x)*exp(-x/len*1.5);
    float adv=p.x-uFlow*uTime*1.4;
    float bend=(ripN(vec2(adv*2.3+id, sign(d.y)*3.7))-0.5)*0.13*smoothstep(0.0,0.6,x);
    float side=R.w*sqrt(max(0.0,1.0-min(e.x,0.0)*min(e.x,0.0)));
    float arm=abs(d.y)-(side+0.014+0.13*x)+bend, w=0.011+0.016*x;
    float ridge=exp(-arm*arm/(w*w))*fade*smoothstep(0.12,0.7,ripN(vec2(adv*4.2-id, d.y*3.0)));
    acc.y-=sign(d.y)*arm/w*ridge*0.22;
    acc.z+=ridge*0.7;
    // 石后与水纹之间：顺流拉长的细脊线，随流下移并慢慢散掉
    float tail=smoothstep(0.03,-0.07,arm)*smoothstep(0.55,1.05,e.x)*exp(-max(0.0,d.x-R.z)/len*1.9);
    vec2 tq=vec2(adv*1.7+id, d.y*15.0+1.6*ripN(vec2(adv*2.1,d.y*2.0+id)));
    float n0=ripN(tq)-0.5, n1=ripN(tq+vec2(0.0,0.35))-0.5;
    float line=pow(max(0.0,1.0-abs(n0)*3.4),6.0);
    acc.y+=(n1-n0)*tail*0.3;
    acc.z+=line*tail*0.42*smoothstep(0.25,0.65,ripN(vec2(adv*2.6+id, d.y*4.0)));
  }
  return acc;
}
`;

/** 挤在一起的石头并成一块：水绕着整堆走，不会每块各甩一套互相穿插的水纹 @param {WetRock[]} rocks @returns {WetRock[]} */
export function mergeRocks(rocks){
  const out=rocks.map(r=>({ ...r }));
  for(let i=0;i<out.length;i++) for(let j=i+1;j<out.length;j++){
    const A=out[i], B=out[j];
    if(((A.x-B.x)/(A.rx+B.rx))**2+((A.z-B.z)/(A.rz+B.rz))**2>0.8) continue;
    const x0=Math.min(A.x-A.rx,B.x-B.rx), x1=Math.max(A.x+A.rx,B.x+B.rx), z0=Math.min(A.z-A.rz,B.z-B.rz), z1=Math.max(A.z+A.rz,B.z+B.rz);
    out[i]={ x:(x0+x1)/2, z:(z0+z1)/2, rx:(x1-x0)/2, rz:(z1-z0)/2 };
    out.splice(j,1); j=i;                                             // 变大了，从头再比一遍
  }
  return out;
}

/** 把石头列表写进 uniform（多出的丢掉） @param {any} uniforms @param {WetRock[]} list */
export function setRockRipples(uniforms, list){
  const rocks=mergeRocks(list);
  const n=Math.min(RIPPLE_MAX, rocks.length);
  for(let i=0;i<n;i++) uniforms.uRip.value[i].set(rocks[i].x, rocks[i].z, rocks[i].rx, rocks[i].rz);
  uniforms.uRipN.value=n;
}
