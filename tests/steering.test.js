import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { smoothHeading, boidsAccumulate, crossSeparate, wanderAcc, boundaryAcc, obstacleAcc, huntTarget, SWIM, swimLimits, sepRadius, crossRadius,
  createFishGrid, rebuildFishGrid, columnBand, SEP_Y, COH_Y, wallFlat } from '../src/entities/fish/steering.js';

const V = (x=0, y=0, z=0) => new THREE.Vector3(x, y, z);
// 最小 spec（字段与 SPECIES 一致，只给本函数用到的）
const SPEC = { schoolRad: 0.6, wSep: 2.4, wAli: 1.15, wCoh: 0.85 };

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
  it('垂直上浮时保留原航向，避免竖直翻滚', () => {
    const h=V(1,0,0);
    expect(smoothHeading(h,Math.PI/2,V(0,1,0),4,1)).toBeCloseTo(Math.PI/2);
    expect(h.x).toBeGreaterThan(0.7);
  });
});

describe('boidsAccumulate', () => {
  it('靠太近 → 分离力把两条鱼推开（方向相反）', () => {
    const pos=[V(-0.05,1,0), V(0.05,1,0)], vel=[V(0.1,0,0), V(0.1,0,0)];
    const acc0=V(), acc1=V(), s=V(), a=V(), c=V();
    boidsAccumulate(0, pos, vel, SPEC, 1, acc0, s, a, c);
    boidsAccumulate(1, pos, vel, SPEC, 1, acc1, s, a, c);
    expect(acc0.x).toBeLessThan(0);             // 0 号在左侧 → 被推向 -x（远离 1 号）
    expect(acc1.x).toBeGreaterThan(0);
    expect(acc0.x).toBeCloseTo(-acc1.x, 5);
  });

  it('速度不同 → 对齐力朝平均速度方向', () => {
    const pos=[V(0,1,0), V(0.2,1,0)], vel=[V(1,0,0), V(-1,0,0)];
    const acc=V(), s=V(), a=V(), c=V();
    boidsAccumulate(0, pos, vel, SPEC, 1, acc, s, a, c);
    // 平均速度为 0：0 号（+1）应被减速 → 负 x
    expect(acc.x).toBeLessThan(0);
  });

  it('social 削弱对齐/聚合但不削弱分离', () => {
    const pos=[V(0,1,0), V(0.2,1,0)], vel=[V(1,0,0), V(-1,0,0)];
    const acc1=V(), acc0=V(), s=V(), a=V(), c=V();
    boidsAccumulate(0, pos, vel, SPEC, 1, acc1, s, a, c);
    boidsAccumulate(0, pos, vel, SPEC, 0, acc0, s, a, c);
    expect(Math.abs(acc0.x)).toBeLessThan(Math.abs(acc1.x));   // social=0：对齐/聚合消失，只剩分离
  });

  it('邻居在 schoolRad 之外（且不贴近）→ 无任何力', () => {
    const pos=[V(0,1,0), V(2,1,0)], vel=[V(0.1,0,0), V(0.2,0,0)];
    const acc=V(), s=V(), a=V(), c=V();
    const cnt=boidsAccumulate(0, pos, vel, SPEC, 1, acc, s, a, c);
    expect(cnt).toBe(0);
    expect(acc.length()).toBe(0);
  });
});

describe('鱼群贴墙压扁（不立成竖柱）', () => {
  it('flat=1：竖直分离弱于水平、聚合强于水平；flat=0 保持各向同性', () => {
    expect(SEP_Y).toBeLessThan(1); expect(COH_Y).toBeGreaterThan(1);
    const s=V(), a=V(), c=V(), vel=[V(), V()];
    const pair=(d, flat) => { const ah=V(), av=V();
      boidsAccumulate(0, [V(0,1,0), V(d,1,0)], vel, SPEC, 1, ah, s, a, c, null, null, flat);
      boidsAccumulate(0, [V(0,1,0), V(0,1+d,0)], vel, SPEC, 1, av, s, a, c, null, null, flat);
      return [ah.x, av.y]; };
    const [sx, sy]=pair(0.08, 1);               // 分离半径内：推开（负方向），竖直更弱
    expect(sx).toBeLessThan(0); expect(sy).toBeLessThan(0);
    expect(Math.abs(sy)).toBeLessThan(Math.abs(sx));
    const [cx, cy]=pair(0.4, 1);                // 分离半径外：只剩聚合，竖直拉得更紧
    expect(cx).toBeGreaterThan(0);
    expect(cy).toBeCloseTo(cx*COH_Y, 6);
    const [ix, iy]=pair(0.08, 0);
    expect(iy).toBeCloseTo(ix, 6);
  });

  it('wallFlat：缸中间 0，越靠左右玻璃越大，到弹簧起点封顶 1，与 z 无关', () => {
    const lim=swimLimits(0.15);
    expect(wallFlat(V(0,1,0), lim)).toBe(0);
    expect(wallFlat(V(lim.x-0.14,1,0), lim)).toBe(1);
    expect(wallFlat(V(-lim.x,1,0.5), lim)).toBe(1);
    const m=wallFlat(V(lim.x-0.44,1,0), lim);
    expect(m).toBeGreaterThan(0); expect(m).toBeLessThan(1);
  });
});

describe('wanderAcc', () => {
  it('同参数结果确定，且确实加了力', () => {
    const a1=V(), a2=V();
    wanderAcc(a1, 3.2, 4, 0.28);
    wanderAcc(a2, 3.2, 4, 0.28);
    expect(a1.equals(a2)).toBe(true);
    expect(a1.length()).toBeGreaterThan(0);
  });
});

describe('boundaryAcc', () => {
  it('越界 → 弹簧把鱼推回（左右 / 上下）', () => {
    const acc=V();
    boundaryAcc(V(-SWIM.x, 1, 0), [0.6, 1.6], acc);
    expect(acc.x).toBeGreaterThan(0);           // 左界外 → 向右推
    const acc2=V();
    boundaryAcc(V(0, 1.7, 0), [0.6, 1.6], acc2);
    expect(acc2.y).toBeLessThan(0);             // 水层带上界之上 → 向下压
    const acc3=V();
    boundaryAcc(V(0, 1.0, 0), [0.6, 1.6], acc3);
    expect(acc3.length()).toBe(0);              // 界内无弹力
  });

  it('活动范围覆盖缸内腔大部分：小鱼能到 x≈±1.8 / z≈±0.55，大鱼离玻璃更远', () => {
    for(const [x,z] of [[1.75,0],[-1.75,0],[0,0.5],[0,-0.5]]){
      const a=V(); boundaryAcc(V(x, 1, z), [0.6, 1.6], a, swimLimits(0.17));
      expect(a.length()).toBe(0);
    }
    expect(swimLimits(0.42).x).toBeLessThan(swimLimits(0.17).x);
    expect(SWIM.x).toBeLessThan(2.265);         // 缸内腔半宽
    expect(SWIM.z).toBeLessThan(0.865);
  });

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

  it('floor 抬高下界（底栖种贴沙面）', () => {
    const a=V(); boundaryAcc(V(0, 0.4, 0), [0.3, 0.9], a, SWIM, 0.45);
    expect(a.y).toBeGreaterThan(0);
    const b=V(); boundaryAcc(V(0, 0.4, 0), [0.3, 0.9], b, SWIM, 0.25);
    expect(b.y).toBe(0);
  });
});

describe('obstacleAcc', () => {
  it('进入障碍包围球 → 沿连线向外推', () => {
    const acc=V();
    obstacleAcc(V(0.1, 0.9, 0), [{ c:V(0,0.9,0), r:0.3 }], acc);
    expect(acc.x).toBeGreaterThan(0);
    const acc2=V();
    obstacleAcc(V(1.5, 0.9, 0), [{ c:V(0,0.9,0), r:0.3 }], acc2);
    expect(acc2.length()).toBe(0);              // 球外无推力
  });
});

describe('huntTarget', () => {
  const pellets=[{ p:V(0.5,1,0), eaten:1 }, { p:V(0.3,1,0) }, { p:V(1.2,1,0) }];
  it('选感知半径内最近的未吃饲料', () => {
    expect(huntTarget(V(0,1,0), pellets, 2.4)).toBe(pellets[1]);
  });
  it('已吃的跳过；半径外为空', () => {
    expect(huntTarget(V(0,1,0), [{ p:V(0.1,1,0), eaten:1 }], 2)).toBeNull();
    expect(huntTarget(V(0,1,0), pellets, 0.2)).toBeNull();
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

  it('远在网格外的点查不到，超大半径覆盖全场', () => {
    const schools=fakeSchools();
    const grid=createFishGrid(0.7);
    rebuildFishGrid(grid, schools);
    let count=0;
    grid.forNeighbors(V(-10, 0.2, 0), 0.3, ()=>{ count++; });
    expect(count).toBe(0);
    let all=0;
    grid.forNeighbors(V(0, 1, 0), 10, ()=>{ all++; });
    expect(all).toBe(grid.size);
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

describe('体型相关的分离半径', () => {
  it('小鱼保持 0.16，大鱼按体长放大且不超过聚群半径', () => {
    expect(sepRadius({ L:0.17, schoolRad:0.6 })).toBeCloseTo(0.16);
    expect(sepRadius({ L:0.42, schoolRad:1.4 })).toBeGreaterThan(0.3);
    expect(sepRadius({ L:0.42, schoolRad:0.2 })).toBe(0.2);
    expect(crossRadius(0.42, 0.34)).toBeGreaterThan(0.3);   // 锦鲤 vs 金鱼：至少半身长之和
    expect(crossRadius(0.17, 0.15)).toBe(0.2);
  });

  it('同种大鱼贴得越近推力越大', () => {
    const SPECB={ L:0.42, schoolRad:1.4, wSep:1, wAli:0, wCoh:0 };
    const mk=d=>{ const pos=[V(0,1,0), V(d,1,0)], vel=[V(), V()], acc=V();
      boidsAccumulate(0, pos, vel, SPECB, 1, acc, V(), V(), V()); return -acc.x; };
    expect(mk(0.3)).toBeGreaterThan(0);           // 0.3 < 0.357：大鱼之间也会分开（此前 0.16 外完全不推）
    expect(mk(0.05)).toBeGreaterThan(mk(0.3));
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
