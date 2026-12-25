// @ts-check
import * as THREE from 'three';
import { rrange } from '../../utils.js';
import { injectCaustics } from '../../scene/caustics.js';
import { shared, castAll, injectSurfaceDetail } from './common.js';

/* ================================================================
 * 石拱桥：江南园林的驼峰单孔桥——桥面隆起成弧，桥洞是半圆券，两侧栏板 + 望柱（莲苞柱头）。
 * 侧面轮廓（桥面驼峰 + 半圆桥洞）一笔画成 Shape 挤出；鱼可以从桥洞穿过（避障球只放在桥墩与券顶）。
 * 长度沿局部 x，原点 = 沙面中点
 * ================================================================ */

const L=1.32, W=0.26;                          // 桥长 / 桥宽
const R=0.27, ARCH_Y=-0.03;                   // 桥洞半径与圆心高度（略低于沙面，像券脚埋在沙里）
const deckY=(/** @type {number} */ x)=>0.03+0.4*(0.5+0.5*Math.cos(Math.PI*Math.min(1,Math.abs(x)/(L/2))**1.12));   // 驼峰桥面，两端一路落到草石里
const TREAD=0.052;                            // 踏步深
/** 桥面实际轮廓：桥心平台以外是一级级石阶（与 deckY 同势，落在栏板里侧） @param {number} x */
const stepY=x=>Math.abs(x)<0.11 ? deckY(0.06) : deckY((Math.floor((Math.abs(x)-0.11)/TREAD)+0.5)*TREAD+0.11);

let _tex=/** @type {THREE.CanvasTexture|null} */ (null);
/** 条石砌块：错缝的长条石 + 灰缝，块块色差 */
function stoneTex(){
  if(_tex) return _tex;
  const w=512, h=512, cv=document.createElement('canvas'); cv.width=w; cv.height=h;
  const ctx=/** @type {CanvasRenderingContext2D} */ (cv.getContext('2d'));
  ctx.fillStyle='#545b56'; ctx.fillRect(0,0,w,h);       // 灰缝
  const rows=7, bh=h/rows;
  let s=7;
  const rnd=()=>{ s=(s*16807)%2147483647; return s/2147483647; };
  for(let r=0;r<rows;r++){
    const offset=(r%2)*64, y=r*bh;
    let x=-offset;
    for(let j=0;j<4;j++){
      const end=(j+1)*128-offset+(j===3?0:rnd()*36-18), bw=end-x;
      const l=143+rnd()*36, tint=rnd()*10-5;
      const block=`rgb(${l-9+tint},${l+1},${l+3-tint})`, seed=s;
      // 错缝行首的半块延续到贴图右边，石边留浅茬和缝底积灰。
      for(const left of x<0?[x,x+w]:[x]){
        s=seed;
        ctx.fillStyle=block;
        ctx.fillRect(left+2,y+2,bw-4,bh-4);
        ctx.fillStyle='rgba(218,225,211,.38)'; ctx.fillRect(left+3,y+2,bw-6,2);
        ctx.fillStyle='rgba(35,44,40,.32)'; ctx.fillRect(left+2,y+bh-5,bw-4,3);
        for(let i=0;i<38;i++){
          ctx.fillStyle=rnd()<0.6?'rgba(53,63,59,.43)':'rgba(197,207,190,.38)';
          ctx.fillRect(left+rnd()*(bw-5),y+(rnd()<0.5?0:bh-5)+rnd()*2,1+rnd()*4,1+rnd()*3);
        }
        ctx.save(); ctx.beginPath(); ctx.rect(left+2,y+2,bw-4,bh-4); ctx.clip();
        for(let k=0;k<5;k++){
          const cx=left+rnd()*bw, cy=y+rnd()*bh, rr=10+rnd()*28, dark=rnd()<0.6;
          const g=ctx.createRadialGradient(cx,cy,0,cx,cy,rr);
          g.addColorStop(0, dark ? 'rgba(70,72,62,.22)' : 'rgba(225,222,210,.18)'); g.addColorStop(1,'rgba(0,0,0,0)');
          ctx.fillStyle=g; ctx.fillRect(cx-rr,cy-rr,2*rr,2*rr);
        }
        ctx.restore();
      }
      x=end;
    }
  }
  _tex=new THREE.CanvasTexture(cv);
  _tex.wrapS=_tex.wrapT=THREE.RepeatWrapping;
  _tex.repeat.set(1.5, 1.5);
  _tex.colorSpace=THREE.SRGBColorSpace; _tex.anisotropy=8;
  return _tex;
}

/** 桥体与券脸的局部坐标已对齐，独立柱头和望柱都在各自原点附近，不套桥脚湿痕。 */
function weatherStone(/** @type {THREE.MeshStandardMaterial} */ m){
  const prev=m.onBeforeCompile, key=m.customProgramCacheKey();
  m.customProgramCacheKey=()=>`${key}_archWet`;
  m.onBeforeCompile=(sh,renderer)=>{
    prev.call(m,sh,renderer);
    sh.vertexShader='varying vec3 vBridge;\n'+sh.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n vBridge=position;');
    sh.fragmentShader='varying vec3 vBridge;\n'+sh.fragmentShader.replace('#include <lights_physical_fragment>', `{
      float radius=length(vBridge.xy-vec2(0.,${ARCH_Y}));
      float arch=1.-smoothstep(${R},${(R+0.038).toFixed(3)},radius);
      float tunnel=arch*(1.-smoothstep(0.04,0.15,abs(vBridge.z)));
      float foot=1.-smoothstep(0.,0.12,vBridge.y);
      float wet=max(foot,0.55*arch+0.45*tunnel)*smoothstep(0.1,0.22,radius);
      vec3 p=vBridge*vec3(18.,34.,21.);
      float fade=1.-smoothstep(0.22,0.85,length(fwidth(p)));
      float moss=wet*mix(0.35,smoothstep(0.38,0.78,dN3(p)),fade);
      diffuseColor.rgb*=mix(vec3(1.),vec3(0.62,0.79,0.5),moss)*(1.-wet*(0.19+0.24*tunnel));
      roughnessFactor=mix(roughnessFactor,0.48+0.13*moss,wet);
    }
    #include <lights_physical_fragment>`);
  };
  return m;
}

export function buildBridge(/** @type {any} */ rng){
  const mat=shared('mat:bridge', ()=>{
    const m=new THREE.MeshStandardMaterial({ map:stoneTex(), color:0xdce0db, roughness:0.91, metalness:0 });
    injectCaustics(m, 0.5, 'bridge');
    injectSurfaceDetail(m, { freq:16, k:0.35, ao:0.3, key:'bridgedet' });
    return weatherStone(m);
  });
  const capMat=shared('mat:bridgeCap', ()=>{
    const m=new THREE.MeshStandardMaterial({ color:0xadb7b5, roughness:0.54 });
    injectCaustics(m, 0.5, 'bridgecap');
    injectSurfaceDetail(m, { freq:22, k:0.14, ao:0.14, key:'bridgecapdet' });
    return weatherStone(m);
  });
  const group=new THREE.Group();

  // 侧面轮廓：左脚 → 驼峰桥面 → 右脚 → 沿半圆桥洞回到左脚
  const sh=new THREE.Shape();
  const foot=-0.06, N=28;
  sh.moveTo(-L/2, foot);
  const n=Math.floor((L/2-0.11)/TREAD), xs=Array.from({ length:n+1 }, (_, i)=>0.11+i*TREAD);
  for(const x of [...xs].reverse()){ sh.lineTo(-x, stepY(x+0.001)); sh.lineTo(-x, stepY(x-0.001)); }
  for(const x of xs){ sh.lineTo(x, stepY(x-0.001)); sh.lineTo(x, stepY(x+0.001)); }
  sh.lineTo(L/2, foot);
  sh.lineTo(R+0.035, foot);
  for(let i=0;i<=24;i++){ const a=Math.PI*i/24; sh.lineTo(Math.cos(a)*R, ARCH_Y+Math.sin(a)*R); }
  sh.lineTo(-R-0.035, foot);
  const body=new THREE.ExtrudeGeometry(sh, { depth:W, bevelEnabled:true, bevelSize:0.008, bevelThickness:0.008, bevelSegments:2, curveSegments:4 });
  body.translate(0,0,-W/2);
  group.add(new THREE.Mesh(body, mat));

  // 券脸：桥洞外沿一圈略凸出的拱石（两侧各一道），让半圆券读得出来
  for(const sz of [-1,1]){
    const ring=new THREE.Shape();
    ring.absarc(0, ARCH_Y, R+0.045, 0, Math.PI, false);
    ring.lineTo(-R, ARCH_Y);
    ring.absarc(0, ARCH_Y, R, Math.PI, 0, true);
    const rg=new THREE.ExtrudeGeometry(ring, { depth:0.014, bevelEnabled:false, curveSegments:28 });
    rg.translate(0,0,sz>0 ? W/2+0.006 : -W/2-0.02);
    group.add(new THREE.Mesh(rg, capMat));
  }

  // 栏板：沿桥面的一条带状轮廓挤出成薄板，两侧各一道；望柱均布，柱头是莲苞
  const PH=0.065, PT=0.022, X0=-L/2+0.06, X1=L/2-0.06;
  for(const sz of [-1,1]){
    const band=new THREE.Shape();
    band.moveTo(X0, deckY(X0));
    for(let i=1;i<=N;i++){ const x=X0+(X1-X0)*i/N; band.lineTo(x, deckY(x)); }
    for(let i=N;i>=0;i--){ const x=X0+(X1-X0)*i/N; band.lineTo(x, deckY(x)+PH); }
    const bg=new THREE.ExtrudeGeometry(band, { depth:PT, bevelEnabled:true, bevelSize:0.004, bevelThickness:0.004, bevelSegments:1 });
    bg.translate(0,0,sz*(W/2-PT/2)-PT/2);
    group.add(new THREE.Mesh(bg, mat));
    const posts=7;
    for(let i=0;i<posts;i++){
      const x=X0+(X1-X0)*i/(posts-1), y=deckY(x);
      const post=new THREE.Mesh(new THREE.BoxGeometry(0.03, PH+0.035, 0.032), capMat);
      post.position.set(x, y+(PH+0.035)/2, sz*(W/2-PT/2));
      const bud=new THREE.Mesh(new THREE.SphereGeometry(0.019, 10, 8).scale(1,1.35,1), capMat);
      bud.position.set(x, y+PH+0.035+0.018, sz*(W/2-PT/2));
      group.add(post, bud);
    }
  }
  // 两端抱鼓石般的小石墩，压住栏板尾端
  for(const sx of [-1,1]) for(const sz of [-1,1]){
    const g=new THREE.CylinderGeometry(0.03, 0.036, 0.05, 12).rotateX(Math.PI/2);
    const m=new THREE.Mesh(g, capMat);
    m.position.set(sx*(L/2-0.025), deckY(L/2-0.025)+0.03, sz*(W/2-PT/2));
    group.add(m);
  }
  group.rotation.y=rrange(rng,-0.04,0.04);
  castAll(group);
  const obstacles=[
    { c:new THREE.Vector3(-0.43,0.08,0), r:0.14 }, { c:new THREE.Vector3(0.43,0.08,0), r:0.14 },
    { c:new THREE.Vector3(0,0.38,0), r:0.12 }, { c:new THREE.Vector3(-0.22,0.3,0), r:0.1 }, { c:new THREE.Vector3(0.22,0.3,0), r:0.1 },
  ];
  return { object:group, obstacles, passages:[{ c:new THREE.Vector3(0, (ARCH_Y+R)*0.5, 0), w:R*1.7, h:ARCH_Y+R, len:W/2 }] };
}
