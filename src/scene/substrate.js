// @ts-check
import * as THREE from 'three';

/* ================================================================
 * 底砂截面（缸体四面玻璃后的竖直侧裙）：程序化分层底砂
 * 顶层细沙（波浪形分界）→ 下层卵石，越深颗粒越大、越暗；石缝深色、石头顶面受光。
 * 颜色基调仍来自顶点色（随主题切换），这里只调制明暗与少量色偏。
 * 不注入焦散：竖直面上的焦散会被拉成一道道竖条纹。
 * ================================================================ */

/**
 * 截面分层参数（主题 skirt 字段，缺省 = 细沙 + 卵石）：
 * edge 上层占截面高度的比例；gran 上层画成圆粒水草泥（而不是细沙）；base 下层底肥 / 火山石的颜色（缺省沿用沙色）
 * @typedef {{ edge?:number, gran?:boolean, base?:number }} SkirtStyle
 */
const SK={ uSkEdge:{ value:0.2 }, uSkGran:{ value:0 }, uSkBaseOn:{ value:0 }, uSkBase:{ value:new THREE.Color() } };
/** @param {SkirtStyle} [s] */
export function setSkirtStyle(s){
  SK.uSkEdge.value=s?.edge ?? 0.2;
  SK.uSkGran.value=s?.gran ? 1 : 0;
  SK.uSkBaseOn.value=s?.base!==undefined ? 1 : 0;
  if(s?.base!==undefined) SK.uSkBase.value.set(s.base);
}

/** aSkD：侧裙顶点的纵向比例（0 = 缸底，1 = 沙面），由 tank.js 写入 */
export function createSkirtMaterial(){
  const mat=new THREE.MeshStandardMaterial({ vertexColors:true, roughness:0.92, metalness:0 });
  mat.customProgramCacheKey=()=>'skirt';
  mat.onBeforeCompile=(/** @type {any} */ sh)=>{
    Object.assign(sh.uniforms, SK);
    sh.vertexShader='attribute float aSkD;\nvarying float vSkD;\nvarying vec3 vSkW;\n'
      +sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
        vSkD = aSkD;
        vSkW = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`);
    sh.fragmentShader='varying float vSkD;\nvarying vec3 vSkW;\nuniform float uSkEdge, uSkGran, uSkBaseOn;\nuniform vec3 uSkBase;\n'+`
vec2 skH2(vec2 p){ p=vec2(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3))); return fract(sin(p)*43758.5453); }
// 在连续坐标上估算像素覆盖的格宽，避免 fract 跨格跳变干扰导数。
float skWidth(vec2 p){ vec2 w=fwidth(p); return max(w.x,w.y); }
float skN(vec2 p){
  float fade=smoothstep(0.28,0.92,skWidth(p));
  vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  float n=mix(mix(skH2(i).x, skH2(i+vec2(1,0)).x, f.x), mix(skH2(i+vec2(0,1)).x, skH2(i+vec2(1,1)).x, f.x), f.y);
  return mix(n,0.5,fade);
}
// 最近两颗的距离差标出粒间缝，像素越大，缝和圆粒轮廓越柔和。
vec4 skPebble(vec2 p, out float width, out float seam){
  width=skWidth(p);
  vec2 i=floor(p), f=fract(p); float f1=8.0, f2=8.0; vec2 best=vec2(0.0), off=vec2(0.0);
  for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){
    vec2 g=vec2(float(x),float(y)), o=0.2+0.6*skH2(i+g), r=g+o-f;
    float d=dot(r,r);
    f2=min(f2,max(d,f1));
    if(d<f1){ f1=d; best=i+g; off=r; }
  }
  vec2 h=skH2(best*1.37);
  float dist=sqrt(f1);
  seam=1.0-smoothstep(0.0,0.09+width,sqrt(f2)-dist);
  return vec4(dist, h.x, -off.y, h.y);
}
`+sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      {
        float depth = 1.0 - vSkD;                                   // 0 = 沙面，1 = 缸底
        vec2 q = vec2( vSkW.x + vSkW.z, vSkW.y );                   // 沿玻璃的展开坐标
        float edge = uSkEdge + 0.07*sin( q.x*5.3 ) + 0.06*skN( q*vec2(9.0,1.0) );
        edge += 0.08*(skN(q*vec2(32.0,8.0))-0.5);
        float grain = skN( q*vec2(260.0,320.0) )*0.6 + skN( q*vec2(90.0,110.0) )*0.4;
        vec3 sandC = diffuseColor.rgb * ( 0.9 + (grain-0.5)*0.28 );
        float film=0.0;
        if( uSkGran > 0.5 ){
          // 水草泥：近乎等大的圆颗粒紧密堆叠，颗粒顶面一点湿亮，粒间深缝
          float gw,gs;
          vec4 gp=skPebble(q*vec2(72.0,80.0),gw,gs);
          float visible=1.0-smoothstep(0.18,0.56,gw);
          float radius=0.44+0.08*gp.w;
          float gr=gp.x/max(radius,0.001), gd=sqrt(max(0.0,1.0-gr*gr));
          float body=1.0-smoothstep(radius-0.075-0.5*gw,radius+0.5*gw,gp.x);
          vec3 g=diffuseColor.rgb*mix(0.8,1.3,gp.y)*(0.5+0.5*gd+0.35*clamp(gp.z*2.2,-1.0,1.0)*gd);
          film=body*gd*gd*smoothstep(-0.04,0.22,gp.z)*(1.0-gs)*visible;
          vec3 pellet=mix(diffuseColor.rgb*0.29,g,body)*(1.0-0.42*gs);
          sandC=mix(diffuseColor.rgb*0.66,pellet,visible)+vec3(0.016,0.015,0.013)*film;
        }
        // 卵石格子用固定尺度：尺度若随深度连续变化，纵向频率被导数项放大几倍，卵石会被压成一道道横纹
        float pw,ps;
        vec4 pb=skPebble(q*vec2(30.0,34.0),pw,ps);
        float resolved=1.0-smoothstep(0.18,0.56,pw);
        float rad = max(0.001,0.3 + 0.18*pb.w + 0.08*smoothstep( min(edge,0.99), 1.0, depth ));
        float r = pb.x / rad;
        float inside = 1.0 - smoothstep( 0.86*rad-0.5*pw, rad+0.5*pw, pb.x );
        float dome = sqrt( max( 0.0, 1.0 - r*r ) );
        // 下层底色：主题给了 base（底肥 / 火山石层）就用它，否则沿用沙色
        vec3 baseC = mix( diffuseColor.rgb, uSkBase*( 0.95 - 0.3*depth ), uSkBaseOn );
        vec3 stone = baseC * mix( vec3(0.6,0.58,0.56), vec3(1.2,1.12,1.02), pb.y );
        stone = mix( stone, vec3( dot(stone, vec3(0.33)) ), ( 0.3 + 0.3*pb.w )*( 1.0 - 0.6*uSkBaseOn ) );   // 卵石比细沙更灰
        float pore=skN(q*vec2(140.0));
        float pits=0.32*smoothstep(0.46,0.74,pore)+0.68*smoothstep(0.66,0.86,pore);
        stone *= 1.0 - mix(0.15,0.54,uSkBaseOn)*pits;
        stone *= 0.55 + 0.35*dome + 0.3*clamp( pb.z/rad, -1.0, 1.0 )*dome;      // 圆润 + 顶面受光
        vec3 between = mix( sandC, baseC*0.85, uSkBaseOn ) * ( 0.5 + 0.25*smoothstep( 1.0, 1.6, r ) );   // 石缝，贴近石头处偏暗
        stone=mix(baseC*0.61,mix(between,stone,inside)*(1.0-0.28*ps),resolved);
        // 分层随卵石外缘起伏，贴玻璃的湿砂在顶缘和缸底渐暗。
        float band=0.065+fwidth(depth);
        float layer=smoothstep(edge-band,edge+band,depth+0.055*resolved*(inside-0.5));
        float contact=0.09*(1.0-smoothstep(0.0,0.13+band,depth))+0.16*smoothstep(0.72,1.0,depth);
        diffuseColor.rgb=mix(sandC,stone,layer)*(1.0-contact);
        roughnessFactor=clamp(roughnessFactor-contact-mix(0.25*film,0.13*inside*dome*resolved*(1.0-pits),layer),0.56,1.0);
      }`);
  };
  return mat;
}
