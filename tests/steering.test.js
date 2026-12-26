import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { smoothHeading, boidsAccumulate, crossSeparate, boundaryAcc, swimLimits, createFishGrid, rebuildFishGrid, columnBand } from '../src/entities/fish/steering.js';

const V = (x=0, y=0, z=0) => new THREE.Vector3(x, y, z);
// 最小 spec（字段与 SPECIES 一致，只给本函数用到的）

describe('smoothHeading', () => {
  it('速度完全反向时沿水平弧线掉头，不会卡住或翻转', () => {
    const h=V(0,0,1), v=V(0,0,-1);
    let yaw=0;
    for(let i=0;i<120;i++){
      yaw=smoothHeading(h,yaw,v,3,1/60);
      expect(h.length()).toBeCloseTo(1,8);
      expect(h.y).toBe(0);
      if(i===0) expect(Math.abs(h.x)).toBeGreaterThan(0);
    }
    expect(h.z).toBeLessThan(-0.99);
  });
  it('跨越正负 π 时走短弧，帧率不改变结果', () => {
    const turn=fps=>{
      const h=V(), v=V(-0.1,0,-1);
      let yaw=Math.PI-0.1;
      for(let i=0;i<fps;i++) yaw=smoothHeading(h,yaw,v,3,1/fps);
      return h;
    };
    expect(turn(30).x).toBeLessThan(0);
    expect(turn(30).distanceTo(turn(120))).toBeLessThan(1e-6);
  });
});

describe('boundaryAcc', () => {

  it('传入速度：朝左右玻璃游 → 顺着自身 z 向拐弯，往回游或离墙远不加', () => {
    const lim=swimLimits(0.15), band=[0.6, 1.6], x=lim.x-0.2;
    const turn=(p, v) => { const a=V(), b=V(); boundaryAcc(p, band, a, lim); boundaryAcc(p, band, b, lim, band[0], v); return b.sub(a); };
    expect(turn(V(x,1,0), V(0.4,0,0.1)).z).toBeGreaterThan(0);        // 顺着自身 z 向
    expect(turn(V(-x,1,0), V(-0.4,0,-0.1)).z).toBeLessThan(0);
    expect(turn(V(x,1,0.3), V(0.4,0,0)).z).toBeLessThan(0);          // 正对玻璃：拐向缸心一侧
    const back=turn(V(x,1,0), V(-0.4,0,0.1)), far=turn(V(0.5,1,0), V(0.4,0,0.1));
    expect(back.length()).toBe(0); expect(far.length()).toBe(0);
    const d=turn(V(x,1,0), V(0.4,0,0.1)); expect(d.x).toBe(0); expect(d.y).toBe(0);   // 只改 z，不碰竖直
  });
});

/* ---------- 统一网格：与暴力遍历完全等价 ---------- */
// 确定性随机摆放的假鱼群（结构与 School 对齐：spec.count / pos[] / vel[]）
function fakeSchools(){
  const mk=(id, L, n, seed)=>{
    let s=seed;
    const rnd=()=>{ s=(s*1103515245+12345)>>>0; return (s>>>8)/16777216; };
    const pos=[], vel=[];
    for(let i=0;i<n;i++){
      pos.push(V(-2+rnd()*4, 0.3+rnd()*1.3, -0.6+rnd()*1.2));
      vel.push(V(rnd()-0.5, (rnd()-0.5)*0.1, rnd()-0.5));
    }
    return { spec:{ id, L, count:n, schoolRad:0.6, wSep:2.4, wAli:1.15, wCoh:0.85 }, pos, vel };
  };
  return [mk('tetra',0.17,20,7), mk('gold',0.34,5,99), mk('koi',0.42,3,1234)];
}

describe('createFishGrid / rebuildFishGrid', () => {
  it('查询结果与暴力距离筛选一致', () => {
    const schools=fakeSchools();
    const grid=createFishGrid(0.7);
    rebuildFishGrid(grid, schools);
    expect(grid.size).toBe(28);
    const p=V(0.4, 1.0, 0.1);
    for(const r of [0.16, 0.5, 1.4]){
      const got=[];
      grid.forNeighbors(p, r, e=>{ got.push(e); });
      const brute=[];
      for(const s of schools) for(let i=0;i<s.spec.count;i++){
        if(p.distanceToSquared(s.pos[i])<=r*r) brute.push({ s, i });
      }
      expect(got.length).toBe(brute.length);
      for(const e of got) expect(brute.some(b=>b.s===e.school && b.i===e.i)).toBe(true);
    }
  });
});

describe('网格路径与线性路径等价', () => {
  it('boidsAccumulate：同一条鱼两种路径输出一致', () => {
    const schools=fakeSchools();
    const grid=createFishGrid(0.7);
    rebuildFishGrid(grid, schools);
    for(const s of schools){
      for(let i=0;i<s.spec.count;i+=3){
        const a1=V(), a2=V(), s1=V(), s2=V(), al1=V(), al2=V(), c1=V(), c2=V();
        const n1=boidsAccumulate(i, s.pos, s.vel, s.spec, 0.8, a1, s1, al1, c1);
        const n2=boidsAccumulate(i, s.pos, s.vel, s.spec, 0.8, a2, s2, al2, c2, grid, s);
        expect(n2).toBe(n1);
        expect(a2.x).toBeCloseTo(a1.x, 9);
        expect(a2.y).toBeCloseTo(a1.y, 9);
        expect(a2.z).toBeCloseTo(a1.z, 9);
      }
    }
  });
});

describe('crossSeparate', () => {
  it('确定性场景：小鱼被大鱼推开且两路径一致；大鱼不被小鱼推动', () => {
    const big={ spec:{ id:'koi', L:0.42, count:2, schoolRad:1.4, wSep:1.6, wAli:0.15, wCoh:0.5 },
      pos:[V(0.1,1,0), V(0,1,0.3)], vel:[V(0.1,0,0), V(0,0,0.1)] };
    const small={ spec:{ id:'tetra', L:0.17, count:1, schoolRad:0.6, wSep:2.4, wAli:1.15, wCoh:0.85 },
      pos:[V(0.15,1,0.05)], vel:[V(0.2,0,0)] };
    const schools=[big, small];
    const grid=createFishGrid(0.7);
    rebuildFishGrid(grid, schools);
    const a1=V(), a2=V();
    crossSeparate(small, 0, schools, a1);
    crossSeparate(small, 0, schools, a2, grid);
    expect(a1.length()).toBeGreaterThan(0);
    expect(a2.distanceTo(a1)).toBeLessThan(1e-9);
    const b1=V(), b2=V();                        // 0.17 < 0.42*0.7：大鱼直接跳过小鱼
    crossSeparate(big, 0, schools, b1);
    crossSeparate(big, 0, schools, b2, grid);
    expect(b1.length()).toBe(0);
    expect(b2.length()).toBe(0);
  });
});

describe('columnBand', () => {
  it('经典沙面保持原水层和 0.4 硬下限，深碗才拉开', () => {
    const band = /** @type {[number,number]} */ ([0.73, 1.6]);
    const classic = columnBand(band, 0.28, 1.66, 0.05, undefined);
    expect(classic.band).toEqual(band);
    expect(classic.floor).toBeGreaterThanOrEqual(0.4);
    const deep = columnBand(band, 0.12, 1.66, 0.05, undefined);
    expect(deep.band[0]).toBeLessThan(band[0]);
    expect(deep.band[1]).toBeLessThanOrEqual(1.66);
    expect(deep.floor).toBeLessThan(0.4);
    const hug = columnBand(band, 0.12, 1.66, 0.05, 0.03);
    expect(hug.band).toEqual(band);
    expect(hug.floor).toBeCloseTo(0.12 + 0.025 + 0.02, 5);
  });
});
