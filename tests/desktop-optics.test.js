import { describe, it, expect } from 'vitest';
import { warpPoint, solveEntry, entryPane, activeImages, SOLVE_ITER } from '../desktop/src/optics.js';
import { HD, WY, HW, IOR } from '../desktop/src/dims.js';

const norm = v => { const l = Math.hypot(...v); return v.map(x=>x/l); };

describe('桌面端折射光学', () => {
  it('入水点满足斯涅尔定律（含掠射），单精度同轮数也成立 —— GPU 用的就是这个公式', () => {
    const fr = Math.fround, k = 1-1/IOR**2, T = 1/Math.sqrt(IOR**2-1);
    for(const [r,a,d] of [[0.5,4,1],[3,6,1.8],[4,0.4,1.7],[6,0.05,0.3],[2,9,0.001],[2.5,0.02,1.8],[0,3,1]]){
      const u = solveEntry(r,a,d), err = u => Math.abs(a*u+d*u/IOR/Math.sqrt(1+k*u*u)-r); expect(err(u)).toBeLessThan(2e-3);
      let g = fr(Math.max(r/(a+d/IOR), (r-T*d)/a)); for(let i=0;i<SOLVE_ITER;i++){ const q = fr(Math.sqrt(1+k*g*g)); g = fr(g-fr(fr(a*g+d*g/IOR/q-r)/fr(a+d/IOR/(q*q*q)))); } expect(err(g)).toBeLessThan(2e-3);
      const s1 = u/Math.hypot(1,u), x = r-a*u, s2 = d>0.01 ? x/Math.hypot(x,d) : s1/IOR; expect(Math.abs(s1-IOR*s2)).toBeLessThan(5e-3);
    }
  });
  it('正视时水深压缩到 1/1.333', () => {
    expect(warpPoint([0,1,-0.5],[0,1,6],1)[2]).toBeCloseTo(HD-(HD+0.5)/IOR, 5);
  });
  it('视位置、入水点、相机共线，且折射后的光线真的打到原来的点', () => {
    const cam=[2.5,2.1,5.5], P=[-1.4,0.3,-0.6], A=warpPoint(P,cam,1), dir=norm(A.map((v,i)=>v-cam[i]));
    const t=(HD-cam[2])/dir[2], E=cam.map((v,i)=>v+dir[i]*t);
    const cosi=-dir[2], k=1/IOR, ct=Math.sqrt(1-k*k*(1-cosi*cosi));            // 折射方向
    const R=dir.map((v,i)=>v*k+(i===2 ? k*cosi-ct : 0)), s=(P[2]-E[2])/R[2];
    E.forEach((v,i)=>expect(v+R[i]*s).toBeCloseTo(P[i],3));
  });
  it('靠近玻璃的点不搬动，界面处两种介质连续', () => {
    const P=[1,0.8,HD]; warpPoint(P,[0,2,7],1).forEach((v,i)=>expect(v).toBeCloseTo(P[i],5));
  });
  it('入射面判定与机位对应的成像清单', () => {
    expect(entryPane([0,1,6],[0,0,-1])).toBe(1);
    expect(entryPane([6,1,0],[-1,0,0])).toBe(2);
    expect(entryPane([0,5,0],[0,-1,0])).toBe(4);
    expect(entryPane([0,1,0],[0,0,-1])).toBe(5);
    expect(entryPane([0,WY+0.5,6],[0,0,-1])).toBe(-1);
    for(const c of [[0,1,HD],[0,WY,0],[HW,1,0]]) expect(activeImages(c).length).toBeGreaterThanOrEqual(4);          // 恰好在界面上也有像
    expect(activeImages([0,1,6]).map(String)).toEqual(['1,0','1,1','1,2','1,3','1,4','1,5','0,0']);
    expect(activeImages([HW+3,WY+2,5]).map(v=>v[0])).toEqual([1,1,1,1,1,1,2,2,2,2,4,4,4,0]);
  });
});
