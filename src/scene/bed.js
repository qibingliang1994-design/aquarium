// @ts-check
import * as THREE from 'three';
import { clamp, sstep, vnoise } from '../utils.js';

// 距离单位和场景一致。+z 是前玻璃，水流沿 +x。频率为每单位的噪声格数。
export const BED={
  cols:144, rows:64,
  frequency:0.78, relief:0.15,
  front:0.19, rise:0.18, plantedRise:0.32, ridge:0.21, pathWidth:0.26,
  channelBend:0.31, channelRise:0.50, basinRise:0.48, dune:0.055,
  lip:0.037, scour:0.024, contactAO:0.32, gravelMix:0.78, rippleNormal:0.13,
};

/** 三层二维 FBM，旋转采样轴以削弱方格方向性。 @param {number} x @param {number} z */
export function relief(x,z){
  const u=x*BED.frequency, v=z*BED.frequency;
  return BED.relief*(0.64*vnoise(u+5.3,v+7.1)+0.26*vnoise(2.4*u+1.8*v,1.8*u-2.4*v)
    +0.10*vnoise(u*8.1+2.4,v*8.1)-0.5);
}

/** 化妆砂近宽远窄，穿过前景草丛之间，后段收进谷底。 @param {number} x @param {number} z */
export function pathWeight(x,z){
  const center=0.24*Math.sin(z*5.5-2.85)-0.025;
  const width=BED.pathWidth*(0.27+0.73*sstep(-0.48,0.8,z));
  const d=Math.abs(x-center)+(vnoise(x*15,z*15)-0.5)*0.064;
  return (1-sstep(0.52*width,1.18*width,d))*sstep(-0.64,-0.24,z);
}

/** @param {number} x */
export const channelCenter=x=>BED.channelBend*Math.sin(x*1.55+0.18)+0.055*Math.sin(x*3.2);

/** 底床原始轮廓，仅在建网格时求值。 @param {string} kind @param {number} x @param {number} z */
export function bedHeight(kind,x,z){
  const n=relief(x,z), rear=sstep(0.85,-0.85,z);
  if(kind==='stream'){
    const across=z-channelCenter(x);
    return 0.14+n+BED.channelRise*sstep(0.06,1.15,Math.abs(across))
      +0.017*Math.sin(25*across+2.3*x+9*n);
  }
  if(kind==='pond' || kind==='zen'){
    const r=Math.hypot(x/2.45,z/1.12)+n*0.65;
    const shelf=kind==='zen'?0.25+0.26*rear:1;
    return 0.14+n+BED.basinRise*shelf*(0.63*sstep(0.18,1.1,r)+0.37*sstep(0.70,1.14,r));
  }
  if(kind==='river'){                                  // 左岸一道亮沙浅滩，往右落进深槽
    const bar=sstep(0.75,-1.35,x-0.45*z+1.6*n);
    return 0.16+n*0.8+0.5*bar+0.16*sstep(0.35,0.95,z);
  }
  if(kind==='reef'){
    const wave=0.7*Math.sin(7*z+1.8*x+7*n)+0.3*Math.sin(5*x-3*z+1);
    return 0.225+rear*0.095+n*0.68+BED.dune*wave;
  }
  if(kind==='rimless'){
    const bank=sstep(0.16,1.45,Math.abs(x-0.23*Math.sin(z*4))+1.3*n);
    return BED.front+n+rear*(BED.plantedRise+BED.ridge*(bank-0.64))
      +0.115*bank*Math.exp(-5*(z-0.06)**2)-0.034*pathWeight(x,z);
  }
  if(kind==='ming'){                                   // 两处桥头堆起缓坡，石桥从岸上长出来；桥洞一线不动
    const bank=(/** @type {number} */ cx, /** @type {number} */ cz, /** @type {number} */ rx, /** @type {number} */ rz)=>Math.exp(-(((x-cx)/rx)**2)-((z-cz)/rz)**2);
    return BED.front+n+BED.rise*rear+0.2*bank(-0.75,-0.3,0.5,0.42)+0.17*bank(1.6,-0.22,0.48,0.45);
  }
  return BED.front+n+BED.rise*rear;
}

/** 同样的总面数，河床与水线加密，远景放宽。 @param {THREE.PlaneGeometry} g @param {number} focus */
export function concentrateGrid(g,focus){
  const p=g.attributes.position, {width}=g.parameters;
  const back=-p.getZ(0), front=p.getZ(p.count-1);
  for(let i=0;i<p.count;i++){
    const x=p.getX(i), z=p.getZ(i);
    p.setX(i,x*(focus+(1-focus)*(2*x/width)**2));
    p.setZ(i,z*(focus+(1-focus)*(z/(z<0?back:front))**2));
  }
  p.needsUpdate=true;
}

/** @param {Float32Array} axis @param {number} v */
function cell(axis,v){
  let lo=0, hi=axis.length-1;
  while(hi-lo>1){
    const mid=(lo+hi)>>1;
    if(axis[mid]<=v) lo=mid; else hi=mid;
  }
  return lo;
}

/** @typedef {{x:number,z:number,r:number,stone:boolean,seed:number}} Foot */
/** @param {THREE.PlaneGeometry} geo @param {string} kind */
export function createBed(geo,kind){
  const { widthSegments:w, heightSegments:h }=geo.parameters, stride=w+1;
  const p=geo.attributes.position, base=new Float32Array(p.count);
  const xs=Float32Array.from({length:stride},(_,i)=>p.getX(i));
  const zs=Float32Array.from({length:h+1},(_,j)=>p.getZ(j*stride));
  // 噪声、化妆砂、接地遮蔽均随顶点插值，无需额外遮罩贴图。
  const mask=geo.getAttribute('aBed') ?? new THREE.BufferAttribute(new Float32Array(p.count*3),3);
  geo.setAttribute('aBed',mask);
  for(let i=0;i<p.count;i++){
    const x=p.getX(i), z=p.getZ(i);
    base[i]=p.getY(i);
    mask.setXYZ(i,vnoise(x*3.8,z*3.8+4),kind==='rimless'?pathWeight(x,z):0,0);
  }
  // PlaneGeometry 每格沿右上—左下切分，双线性插值在坡折处会悬空。
  function sample(/** @type {number} */ x,/** @type {number} */ z){
    const i=cell(xs,x), j=cell(zs,z), k=i+stride*j;
    const u=clamp((x-xs[i])/(xs[i+1]-xs[i]),0,1), v=clamp((z-zs[j])/(zs[j+1]-zs[j]),0,1);
    const b=p.getY(k+1), c=p.getY(k+stride);
    return u+v<=1 ? p.getY(k)*(1-u-v)+b*u+c*v : p.getY(k+stride+1)*(u+v-1)+b*(1-v)+c*(1-u);
  }
  let previous='';
  /** 只在硬景变化时重算。先恢复无压痕的高度，重叠区域限幅，避免反复移动累加。
   * @param {Foot[]} feet */
  function sculpt(feet){
    const key=JSON.stringify(feet);
    if(key===previous) return false;
    previous=key;
    for(let i=0;i<p.count;i++){ p.setY(i,base[i]); mask.setZ(i,0); }
    for(const f of feet){
      const reach=f.r*1.62;
      const i0=cell(xs,f.x-reach), i1=cell(xs,f.x+reach)+1;
      const j0=cell(zs,f.z-reach), j1=cell(zs,f.z+reach)+1;
      for(let j=j0;j<=j1;j++) for(let i=i0;i<=i1;i++){
        const k=j*stride+i;
        // 避开水深图的浅水段（0..0.6），不改变已烘焙的岸线。
        if(base[k]>1.12) continue;
        const noise=mask.getX(k)-0.5;
        const d=Math.hypot(xs[i]-f.x,zs[j]-f.z)/f.r+noise*0.19;
        const foot=1-sstep(0.45,1.44,d);
        const rim=sstep(0.57,1.04,d)*(1-sstep(1.04,1.52,d));
        const strength=clamp(f.r/0.27,0.35,1)*sstep(1.12,0.92,base[k]);
        const delta=(BED.lip*rim*(0.88+noise)-BED.scour*foot*(kind==='reef'?1.65:0.85))*strength;
        p.setY(k,base[k]+clamp(p.getY(k)-base[k]+delta,-0.058,0.054));
        mask.setZ(k,Math.max(mask.getZ(k),foot));
      }
    }
    mask.needsUpdate=p.needsUpdate=true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    return true;
  }
  return { sample, sculpt };
}
