// @ts-check
import * as THREE from 'three';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';

/* 隐式场 → 网格（Marching Cubes）：普通位移网格做不出贯穿的孔，太湖石与礁拱用这条路 */

/** @type {Map<number, MarchingCubes>} */ const pool=new Map();

/**
 * 场 f>0 在物体里，坐标 [-1,1]³（网格空间）。返回非索引的位置（每三个顶点一个三角形）
 * @param {(x:number, y:number, z:number)=>number} f @param {number} res 网格分辨率 @param {number} [gain] 场值放大（越大表面越贴近零等值面）
 */
export function marchPositions(f, res, gain=400){
  // 每种分辨率一个共享实例反复用：它的缓冲区很大（按 maxPolyCount 预分配），结果拷出来再交给物件
  let m=pool.get(res);
  if(!m) pool.set(res, m=new MarchingCubes(res, new THREE.MeshBasicMaterial(), false, false, 60000));
  const half=res/2;
  m.reset();
  for(let zi=0;zi<res;zi++) for(let yi=0;yi<res;yi++) for(let xi=0;xi<res;xi++){
    const v=f((xi-half)/half, (yi-half)/half, (zi-half)/half);
    m.field[zi*res*res+yi*res+xi]=80+Math.max(-60, Math.min(60, v*gain));
  }
  m.update();
  return new Float32Array(/** @type {Float32Array} */ (m.geometry.attributes.position.array).subarray(0, m.count*3));
}

/**
 * 同上，并给出法线。法线用解析场的梯度重算：MarchingCubes 按（被截断的）网格场差分求法线，场饱和处梯度为 0 → NaN 法线（底面一片花斑）
 * @param {(x:number, y:number, z:number)=>number} f @param {number} res 网格分辨率 @param {number} [gain] 场值放大（越大表面越贴近零等值面）
 */
export function marchField(f, res, gain=400){
  const pos=marchPositions(f, res, gain), n=pos.length/3;
  const nrm=new Float32Array(n*3), e=0.01;
  for(let i=0;i<n;i++){
    const x=pos[i*3], y=pos[i*3+1], z=pos[i*3+2];
    let gx=f(x-e,y,z)-f(x+e,y,z), gy=f(x,y-e,z)-f(x,y+e,z), gz=f(x,y,z-e)-f(x,y,z+e);   // 场向内增大：负梯度朝外
    const l=Math.hypot(gx,gy,gz);
    if(l<1e-9){ gx=0; gy=1; gz=0; } else { gx/=l; gy/=l; gz/=l; }
    nrm[i*3]=gx; nrm[i*3+1]=gy; nrm[i*3+2]=gz;
  }
  return { pos, nrm, n };
}
