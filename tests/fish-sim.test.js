import { describe, it, expect, vi, afterEach } from 'vitest';
import * as THREE from 'three';

/* ================================================================
 * 鱼群模拟 FishSim（迁移阶段 5）
 * - 不加任何渲染替身直接跑：证明模拟本身不碰 WebGL / document
 * - 换模型（程序化 → 照片皮 / 实例化蒙皮）接手同一份模拟：换的那一刻状态逐位不变，之后继续步进
 * - 步进不新建逐鱼对象（位置 / 速度向量、停栖状态原地复用）
 * ================================================================ */

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const BOX = { swim: { x: 2.13, z: 0.74 }, yCeil: 1.66, waterY: 1.84, glass: { x: 2.265, z: 0.865 } };
const ctxOf = (schools, t, extra = {}) => ({ obstacles: [], pellets: [], excite: 0, time: t, schools, appetite: 1, fear: 0, sleep: 0, ...extra });

/** 模拟的可比快照（数值全部转成普通数组） */
function snap(sim) {
  const n = sim.spec.count;
  return JSON.stringify({
    pos: sim.pos.slice(0, n).map(p => p.toArray()), vel: sim.vel.slice(0, n).map(v => v.toArray()),
    yaw: sim.yaw.slice(0, n), bank: sim.bank.slice(0, n), growth: [...sim.growth.slice(0, n)], biteT: [...sim.biteT.slice(0, n)],
    rest: sim.rest, cling: sim.cling, breath: sim.breath, avg: sim.avgSpeed, pSpd: [...sim.pSpd.slice(0, n)],
  });
}

afterEach(() => { vi.restoreAllMocks(); vi.doUnmock('../src/fish/fish-vat.js'); vi.resetModules(); });

describe('FishSim：无 WebGL 的鱼群模拟', () => {
  it('同一页重开吸附鱼群，首帧不继承上一轮的啃藻加速度', async () => {
    const { FishSim } = await import('../src/entities/fish/fish-sim.js');
    const { SPECIES } = await import('../src/entities/fish/species.js');
    const rand = vi.spyOn(Math, 'random');
    function run() {
      rand.mockImplementation(mulberry32(7));
      const sim = new FishSim({ ...SPECIES.find(s => s.id === 'oto'), count: 1 }, [], BOX);
      sim.cling[0].t = 0;
      for (let f = 0; f < 2; f++) sim.step(1 / 60, ctxOf([sim], f / 60));
      expect(sim.cling[0].mode).toBe(1);
      return sim.vel[0].toArray();
    }
    expect(run()).toEqual(run());
  });

  it('不加渲染替身也能构造与步进；喂食被吃掉、位置始终在活动范围内', async () => {
    vi.resetModules();
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(7));
    const { FishSim } = await import('../src/entities/fish/fish-sim.js');
    const { SPECIES } = await import('../src/entities/fish/species.js');
    const { createFishGrid, rebuildFishGrid } = await import('../src/entities/fish/steering.js');
    const sims = ['tetra', 'cory', 'oto', 'gourami'].map(id => new FishSim({ ...SPECIES.find(s => s.id === id), count: 5 }, [], { ...BOX, capacity: 6 }));
    const grid = createFishGrid(0.7);
    const pellets = Array.from({ length: 8 }, (_, k) => ({ p: new THREE.Vector3(-1 + k * 0.3, 1.2, 0), eaten: false }));
    let eaten = 0;
    const feeder = { consume(p) { if (p.eaten) return false; p.eaten = true; pellets.splice(pellets.indexOf(p), 1); eaten++; return true; } };
    for (let k = 0; k < 600; k++) {
      rebuildFishGrid(grid, sims);
      for (const s of sims) s.step(1 / 60, ctxOf(sims, k / 60, { pellets, feeder, grid }));
    }
    expect(eaten).toBeGreaterThan(0);
    for (const s of sims) for (let i = 0; i < s.spec.count; i++) {
      const p = s.pos[i];
      expect(Number.isFinite(p.x + p.y + p.z)).toBe(true);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(BOX.glass.x);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(BOX.glass.z);
      expect(p.y).toBeLessThanOrEqual(BOX.waterY);
    }
  });

  it('步进原地复用逐鱼对象（不新建向量 / 停栖状态），入缸后照常', async () => {
    vi.resetModules();
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(11));
    const { FishSim } = await import('../src/entities/fish/fish-sim.js');
    const { SPECIES } = await import('../src/entities/fish/species.js');
    const sim = new FishSim({ ...SPECIES.find(s => s.id === 'cory'), count: 4 }, [], { ...BOX, capacity: 5 });
    const refs = [...sim.pos, ...sim.vel, ...sim.smv, ...sim.rest];
    for (let k = 0; k < 300; k++) sim.step(1 / 60, ctxOf([sim], k / 60));
    expect([...sim.pos, ...sim.vel, ...sim.smv, ...sim.rest]).toEqual(refs);
    expect([...sim.pos, ...sim.vel, ...sim.smv, ...sim.rest].every((o, k) => o === refs[k])).toBe(true);
    expect(sim.addFish()).toBe(4);
    expect(sim.addFish()).toBe(-1);                 // 容量满
    sim.step(1 / 60, ctxOf([sim], 5));
    expect(sim.pos).toHaveLength(5);
  });
});

describe('换模型接手模拟：习性与咬食不中断', () => {
  async function load() {
    vi.resetModules();
    vi.spyOn(Math, 'random').mockImplementation(mulberry32(42));
    vi.doMock('../src/fish/textures.js', () => ({ scaleNormalTex: null, finAlphaTex: null }));
    vi.doMock('../src/fish/body.js', () => ({
      buildFishBody: () => new THREE.BufferGeometry(), buildFishFins: () => new THREE.BufferGeometry(),
      profileSampler: () => () => 0, injectSwim: () => {}, fishEyeLayout: () => ({ x: 0.01, y: 0.005, z: 0.03, re: 0.006 }),
    }));
    vi.doMock('../src/fish/glb-style.js', () => ({ decorateFishMaterial: () => {} }));
    vi.doMock('../src/scene/caustics.js', () => ({ injectCaustics: () => {} }));
    vi.doMock('../src/fish/fish-pose.js', () => ({ bakeFishPose: () => ({ slots: { swim: { dur: 1 }, fast: { dur: 0.6 }, bite: { dur: 0.5 } } }) }));
    vi.doMock('../src/fish/fish-vat.js', () => ({ VatFish: class {
      constructor(bake, { capacity }) { this.bake = bake; this.group = new THREE.Group(); this.matAttr = { array: new Float32Array(capacity * 16) }; this.anim = []; }
      setCount(n) { this.count = n; } setTint() {} setMatrix(i, m) { m.toArray(this.matAttr.array, i * 16); }
      setAnim(i, ...a) { this.anim[i] = a; } flush() {} dispose() { this.disposed = true; }
    } }));
    vi.doMock('../src/fish/photo-fish.js', () => ({ photoSource: () => null, PhotoFish: class {
      constructor(_s, { capacity }) { this.group = new THREE.Group(); this.matAttr = { array: new Float32Array(capacity * 16) };
        this.swimAttr = { array: new Float32Array(capacity * 4) }; this.finAttr = { array: new Float32Array(capacity * 4) }; }
      setCount(n) { this.count = n; } setMatrix(i, m) { m.toArray(this.matAttr.array, i * 16); } flush() {} dispose() {}
    } }));
    const { School } = await import('../src/entities/fish/school.js');
    const { SPECIES } = await import('../src/entities/fish/species.js');
    return { School, SPECIES };
  }
  const run = (s, from, n, schools = [s]) => { for (let k = 0; k < n; k++) s.update(1 / 60, ctxOf(schools, (from + k) / 60)); };

  it('程序化 → 实例化蒙皮：换的那一刻模拟状态逐位不变，咬到一半的鱼接着播咬食', async () => {
    const { School, SPECIES } = await load();
    const old = new School({ ...SPECIES.find(s => s.id === 'cory'), count: 5 }, [], null, { ...BOX, capacity: 6 });
    let t = 0;
    while (t < 3000 && !old.rest.some(r => r.on)) run(old, t++, 1);
    expect(old.rest.some(r => r.on)).toBe(true);     // 有鱼正趴在沙上
    old.biteT[1] = 0.2;                              // 正咬到一半
    const before = snap(old.sim);
    const now = new School(old.spec, [], { template: new THREE.Group(), animations: [{ name: 'Swimming_Normal', duration: 1 }] }, { sim: old.sim });
    old.dispose();
    expect(now.vat).toBeTruthy();
    expect(now.sim).toBe(old.sim);
    expect(now.rest).toBe(old.rest);
    expect(snap(now.sim)).toBe(before);              // 接手只摆姿态，不步进
    expect(now.view.vatT[1 * 3 + 2]).toBeCloseTo(1 - 0.2 / 0.35, 5);
    expect(now.vat.anim[1][5]).toBeGreaterThan(0);   // 咬食权重 > 0
    // 首帧姿态已对上当前位置（实例矩阵的平移 = 鱼的位置）
    const m = new THREE.Matrix4().fromArray(now.vat.matAttr.array, 0);
    expect(new THREE.Vector3().setFromMatrixPosition(m).distanceTo(now.pos[0])).toBeLessThan(1e-6);
    run(now, t, 60);
    expect(now.pos.slice(0, 5).every(p => Number.isFinite(p.x + p.y + p.z))).toBe(true);
  });

  it('程序化 → 照片皮：吸玻璃 / 换气状态原样延续，步态推力接上', async () => {
    const { School, SPECIES } = await load();
    const oto = new School({ ...SPECIES.find(s => s.id === 'oto'), count: 4 }, [], null, { ...BOX, capacity: 4 });
    const gourami = new School({ ...SPECIES.find(s => s.id === 'gourami'), count: 2 }, [], null, { ...BOX, capacity: 2 });
    oto.cling.forEach(c => { c.t = 0; }); gourami.breath.forEach(b => { b.t = 0; });
    const both = [oto, gourami];
    for (let k = 0; k < 90; k++) for (const s of both) s.update(1 / 60, ctxOf(both, k / 60));
    expect(oto.cling.some(c => c.mode > 0)).toBe(true);
    expect(gourami.breath.some(b => b.mode > 0)).toBe(true);
    const photo = { template: new THREE.Group(), animations: [], photo: { swim: { length: 0.04, freq: 4.5 } } };
    for (const s of both) {
      const before = snap(s.sim);
      const now = new School(s.spec, [], photo, { sim: s.sim });
      s.dispose();
      expect(snap(now.sim)).toBe(before);
      expect(now.cling).toBe(s.cling); expect(now.breath).toBe(s.breath);
      expect(now.sim.thrust).toBe(now.gait.thrust);
    }
  });
});
