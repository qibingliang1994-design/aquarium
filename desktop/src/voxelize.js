/* ================================================================
 * CPU 体素化（纯函数，可单测）：缸内实体 → 反照率 / 遮挡率 / 平均法线
 * 给 gi.js 的辐照度探针追光用。叶片按覆盖面积给部分遮挡率，草丛因此是"半透"的，光能渗进去
 * ================================================================ */
import { HW, HD, OPEN, TH } from './dims.js';

const NX = OPEN ? 192 : 128, CELL = HW*2/NX;
export const GRID = OPEN ? { x:NX, y:Math.ceil((TH+0.3)/CELL), z:Math.ceil(HD*2/CELL), cell:CELL } : { x:128, y:62, z:50, cell:CELL };
export const gridIndex = (i,j,k) => i+GRID.x*(j+GRID.y*k);

/**
 * @param {{ position:ArrayLike<number>, index:ArrayLike<number>|null, matrix:number[], albedo:[number,number,number], coverage?:number, solid?:boolean, nest?:boolean, leaf?:boolean, sway?:number, stiff?:number, emit?:number, fluor?:number[]|null }[]} parts
 * matrix 为列主序 4×4；coverage 是轮廓贴图的平均覆盖率；emit = 自发光亮度（背光屏），存进 N.w = 2 + emit
 * fluor = 荧光发射色均值（线性 RGB，珊瑚）；返回的 F 每体素一个 vec4，没有任何荧光件时为 null
 */
export function voxelize(parts){
  const n = GRID.x*GRID.y*GRID.z, A = new Float32Array(n*4), N = new Float32Array(n*4), G = new Float32Array(n), F = parts.some(p=>p.fluor) ? new Float32Array(n*4) : null, c = GRID.cell, area1 = c*c;
  // 碰撞单独记录可夹住鱼的硬景和叶片的水平扫掠半径。照明仍用静止时的面积和法线。
  const solid = new Uint8Array(n), sweep = new Uint8Array(n);
  const v = [[0,0,0],[0,0,0],[0,0,0]];
  for(const p of parts){
    const m = p.matrix, idx = p.index, count = idx ? idx.length : p.position.length/3, cov = p.coverage ?? 1;
    for(let t=0;t<count;t+=3){
      let tip = 0;
      for(let q=0;q<3;q++){
        const o = (idx ? idx[t+q] : t+q)*3, x = p.position[o], y = p.position[o+1], z = p.position[o+2];
        if(p.sway && y>tip) tip = y;
        v[q][0] = m[0]*x+m[4]*y+m[8]*z+m[12]; v[q][1] = m[1]*x+m[5]*y+m[9]*z+m[13]; v[q][2] = m[2]*x+m[6]*y+m[10]*z+m[14];
      }
      const ax = v[1][0]-v[0][0], ay = v[1][1]-v[0][1], az = v[1][2]-v[0][2], bx = v[2][0]-v[0][0], by = v[2][1]-v[0][1], bz = v[2][2]-v[0][2];
      const nx = ay*bz-az*by, ny = az*bx-ax*bz, nz = ax*by-ay*bx, len = Math.hypot(nx,ny,nz); if(len<1e-12) continue;
      const area = len/2, edge = Math.max(Math.hypot(ax,ay,az), Math.hypot(bx,by,bz), Math.hypot(bx-ax,by-ay,bz-az));
      const swing = p.sway ? Math.round(p.sway*Math.pow(Math.min(1.2,tip),p.stiff ?? 1.6)/c) : 0;
      const s = Math.max(1, Math.ceil(edge/(c*0.6))), w = area/(s*s);
      for(let a=0;a<s;a++) for(let b=0;b<s-a;b++) for(let h=0;h<(b<s-a-1 ? 2 : 1);h++){          // 细分三角形的重心
        const u = (a+(h ? 2/3 : 1/3))/s, r = (b+(h ? 2/3 : 1/3))/s;
        const i = Math.floor((v[0][0]+ax*u+bx*r+HW)/c), j = Math.floor((v[0][1]+ay*u+by*r)/c), k = Math.floor((v[0][2]+az*u+bz*r+HD)/c);
        if(i<0||j<0||k<0||i>=GRID.x||j>=GRID.y||k>=GRID.z) continue;
        const o = gridIndex(i,j,k)*4, wc = w*cov;
        if(p.solid && solid[o/4]!==1) solid[o/4] = p.nest ? 2 : 1;                                  // 2 = 只有海葵触手占着，小丑鱼进得去
        if(swing>sweep[o/4]) sweep[o/4] = swing;
        A[o] += p.albedo[0]*wc; A[o+1] += p.albedo[1]*wc; A[o+2] += p.albedo[2]*wc; A[o+3] += wc;
        N[o] += nx/len*wc; N[o+1] += ny/len*wc; N[o+2] += nz/len*wc; if(p.leaf) N[o+3] += wc; if(p.emit) G[o/4] += p.emit*wc;
        if(F && p.fluor){ F[o] += p.fluor[0]*wc; F[o+1] += p.fluor[1]*wc; F[o+2] += p.fluor[2]*wc; }
      }
    }
  }
  for(let o=0;o<n*4;o+=4){
    const w = A[o+3]; if(w<=0) continue;
    const leaf = N[o+3]/w; A[o] /= w; A[o+1] /= w; A[o+2] /= w; if(F){ F[o] /= w; F[o+1] /= w; F[o+2] /= w; }
    A[o+3] = 1-Math.exp(-w/area1*(leaf>0.5 ? 0.6 : 3));                                         // 实体表面基本不透，叶片按覆盖率
    const l = Math.hypot(N[o],N[o+1],N[o+2]); if(l>1e-9){ N[o] /= l; N[o+1] /= l; N[o+2] /= l; } N[o+3] = G[o/4]>0 ? 2+G[o/4]/w : leaf;
  }
  return { A, N, F, solid, sweep };
}

/** 高度场以下填实：底砂、石头内部不该有光穿过。albedo 可按 (x,z) 给：白砂路要当白砂反光，不能按水草泥算
 * @param {(x:number,z:number)=>number} height @param {number[]|((x:number,z:number)=>number[])} albedo */
export function fillBelow({ A, N, F=null }, height, albedo){
  const at = typeof albedo==='function' ? albedo : () => albedo;
  for(let k=0;k<GRID.z;k++) for(let i=0;i<GRID.x;i++){
    const x = (i+0.5)*GRID.cell-HW, z = (k+0.5)*GRID.cell-HD, h = height(x,z), c = at(x,z);
    for(let j=0;j<GRID.y && (j+0.5)*GRID.cell<h;j++){
      const o = gridIndex(i,j,k)*4; A[o] = c[0]; A[o+1] = c[1]; A[o+2] = c[2]; A[o+3] = 1; N[o] = 0; N[o+1] = 1; N[o+2] = 0; N[o+3] = 0; if(F) F[o] = F[o+1] = F[o+2] = 0;
    }
  }
}
