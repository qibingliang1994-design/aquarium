/* 硬景占位图：把实体三角形栅格化成每列的 [最低, 最高]，用来判断叶片顶点有没有扎进石头、木头。草根、碎石也靠它避开实体 */
import { HX, HZ } from '../dims.js';

const N = 226, M = 87;                                      // 约 0.02 单位一格
/** @param {{ geometry:any, matrixWorld:any }[]} solids */
export function buildOccupancy(solids){
  const lo = new Float32Array(N*M).fill(9), hi = new Float32Array(N*M).fill(-9);
  for(const { geometry, matrixWorld } of solids){
    const p = geometry.attributes.position.array, idx = geometry.index.array, m = matrixWorld.elements, v = new Float32Array(p.length);
    for(let i=0;i<p.length;i+=3) for(let k=0;k<3;k++) v[i+k] = m[k]*p[i]+m[4+k]*p[i+1]+m[8+k]*p[i+2]+m[12+k];
    for(let t=0;t<idx.length;t+=3){
      const a = idx[t]*3, b = idx[t+1]*3, c = idx[t+2]*3, n = Math.max(1, Math.ceil(Math.max(Math.hypot(v[a]-v[b],v[a+2]-v[b+2]), Math.hypot(v[a]-v[c],v[a+2]-v[c+2]), Math.hypot(v[b]-v[c],v[b+2]-v[c+2]))/0.014));
      for(let i=0;i<=n;i++) for(let j=0;j<=n-i;j++){
        const u = i/n, w = j/n, s = 1-u-w, x = v[a]*s+v[b]*u+v[c]*w, y = v[a+1]*s+v[b+1]*u+v[c+1]*w, z = v[a+2]*s+v[b+2]*u+v[c+2]*w;
        const g = Math.floor((x/HX+1)/2*N), h = Math.floor((z/HZ+1)/2*M); if(g<0||h<0||g>=N||h>=M) continue;
        const o = h*N+g; if(y<lo[o]) lo[o] = y; if(y>hi[o]) hi[o] = y;
      }
    }
  }
  const at = (x,z) => { const g = Math.floor((x/HX+1)/2*N), h = Math.floor((z/HZ+1)/2*M); return g<0||h<0||g>=N||h>=M ? -1 : h*N+g; };
  return {
    inside(x, y, z){ const o = at(x,z); return o>=0 && y>lo[o]+0.006 && y<hi[o]-0.006; },
    top(x, z){ const o = at(x,z); return o<0 ? -9 : hi[o]; },
    /** 悬空：下方有空隙（长枝底下能长草） */
    bottom(x, z){ const o = at(x,z); return o<0 ? 9 : lo[o]; },
  };
}
