import { describe, it, expect, vi, afterEach } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { sin, cos, atan2 } from '@clockwork2/engine/dmath';
import * as THREE from 'three';

/* ================================================================
 * 鱼群基准轨迹（迁移阶段 5 的回归闸门）
 * 固定种子替换 Math.random，跑一段含喂食 / 敲玻璃 / 逗鱼 / 夜眠 / 水流 / 吸玻璃 / 换气 / 趴底 / 领地 / 入缸的剧情，
 * 逐步对每条鱼的位置、速度、朝向、成长、咬食、停栖、吸附、换气、步态推力做哈希，与 fixtures 里拆分前录下的基准逐步比对。
 * 渲染模块全部替身：程序化与照片皮两种模式都在 Node 里跑（照片皮带真实 PhotoGait，它的推力会反馈进速度）。
 * 注意：three 的 generateUUID 也消耗 Math.random，构造期新增/减少 three 对象会错开随机序列。
 * 确认是有意的行为变化后，用 UPDATE_FIXTURE=1 npx vitest run tests/school-trajectory.test.js 重录。
 * ================================================================ */

vi.mock('../src/fish/textures.js', () => ({ scaleNormalTex: null, finAlphaTex: null }));
vi.mock('../src/fish/body.js', async () => {
  const T = await import('three');
  return {
    buildFishBody: () => new T.BufferGeometry(), buildFishFins: () => new T.BufferGeometry(),
    profileSampler: () => () => 0, injectSwim: () => {}, fishEyeLayout: () => ({ x: 0.01, y: 0.005, z: 0.03, re: 0.006 }),
  };
});
vi.mock('../src/fish/glb-style.js', () => ({ decorateFishMaterial: () => {} }));
vi.mock('../src/scene/caustics.js', () => ({ injectCaustics: () => {} }));
vi.mock('../src/fish/fish-vat.js', () => ({ VatFish: class {} }));
vi.mock('../src/fish/fish-pose.js', () => ({ bakeFishPose: () => null }));
vi.mock('../src/fish/photo-fish.js', async () => {
  const T = await import('three');
  class FakePhotoFish {
    constructor(_src, { capacity }) {
      this.group = new T.Group(); this.count = 0;
      this.matAttr = { array: new Float32Array(capacity * 16) };
      this.swimAttr = { array: new Float32Array(capacity * 4) }; this.finAttr = { array: new Float32Array(capacity * 4) };
    }
    setCount(n) { this.count = n; }
    setMatrix(i, m) { m.toArray(this.matAttr.array, i * 16); }
    flush() {} dispose() {}
  }
  return { PhotoFish: FakePhotoFish, photoSource: () => null };
});

const FIXTURE = new URL('./fixtures/school-trajectory.json', import.meta.url);
const STEPS = 900, DT = 1 / 60, SAMPLE = 60;

/** mulberry32：小而稳定的种子随机数 */
function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** FNV-1a over Float64 位模式：逐位一致才相等 */
function fnv(values) {
  const b = new Uint8Array(new Float64Array(values).buffer);
  let h = 0x811c9dc5;
  for (let k = 0; k < b.length; k++) { h ^= b[k]; h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const PHOTO_SWIM = { length: 0.04, freq: 4.5 };
/** [物种, 条数, 照片皮?]：覆盖 burst 步态、领地、趴底 + 贴底、吸玻璃、迷鳃换气 */
const CAST = [['tetra', 10, true], ['angel', 3, false], ['cory', 5, false], ['betta', 1, true], ['oto', 4, true], ['ram', 2, true], ['gourami', 2, false]];

/** @param {{ seed?:number, noise?:boolean }} [o] seed：改走 systems/random.js 的种子源（不 mock Math.random）；
 * noise：途中多调 Math.random、多建 three 对象（模拟外的随机消耗），种子回放不该受影响 */
async function runScenario({ seed, noise = false } = {}) {
  vi.resetModules();
  // 先载入随机源，再替换 Math.random；基准回放同时覆盖默认源的晚绑定。
  const { seedRandom } = await import('../src/systems/random.js');
  if (seed === undefined) vi.spyOn(Math, 'random').mockImplementation(mulberry32(20261212));
  else seedRandom(seed);
  const { setGround } = await import('../src/scene/ground.js');
  const { SPECIES } = await import('../src/entities/fish/species.js');
  const { School } = await import('../src/entities/fish/school.js');
  const { createFishGrid, rebuildFishGrid } = await import('../src/entities/fish/steering.js');
  setGround((x, z) => 0.3 + 0.05 * x + 0.03 * Math.sin(z * 3));

  const obstacles = [{ c: new THREE.Vector3(0.5, 0.5, 0), r: 0.3 }, { c: new THREE.Vector3(-1.2, 0.45, 0.2), r: 0.25 }];
  const schools = CAST.map(([id, count, photo]) => {
    const base = SPECIES.find(s => s.id === id);
    const growth = Array.from({ length: count }, (_, i) => (i % 3 === 0 ? 0.6 : 1));
    return new School({ ...base, count }, obstacles, photo ? { template: new THREE.Group(), animations: [], photo: { swim: PHOTO_SWIM } } : null,
      { growth, capacity: count + 2, gloss: 0, swim: { x: 2.13, z: 0.74 }, yCeil: 1.66, waterY: 1.84, glass: { x: 2.265, z: 0.865 } });
  });
  const grid = createFishGrid(0.7);
  /** @type {any[]} */ const pellets = [];
  const stats = { eaten: 0, gulps: 0, nibbles: 0 };
  const feeder = { consume(p) { if (p.eaten) return false; p.eaten = true; pellets.splice(pellets.indexOf(p), 1); stats.eaten++; return true; } };
  const lure = { p: new THREE.Vector3(0.3, 1.2, 0.1), k: 0.8, range: 1.2, nibble() { stats.nibbles++; } };
  const hashes = [], samples = [];
  let fear = 0;
  for (let step = 0; step < STEPS; step++) {
    const t = step * DT;
    if (step === 30) for (const s of schools) { s.cling?.forEach(c => { c.t = 0; }); s.breath?.forEach(b => { b.t = 0; }); }
    if (step === 120) for (let k = 0; k < 14; k++)
      pellets.push({ p: new THREE.Vector3(-1.5 + k * 0.22, 1.7 - (k % 4) * 0.1, ((k * 7) % 5 - 2) * 0.12), bottom: k % 5 === 0, eaten: false });
    for (const p of pellets) p.p.y = Math.max(0.35, p.p.y - (p.bottom ? 0.25 : 0.06) * DT);
    if (step === 200) { fear = 1; for (const s of schools) s.startle(new THREE.Vector3(2.2, 1.0, 0)); }
    if (step > 200) fear = Math.max(0, fear - DT / 2);
    if (step === 250) { schools[0].addFish(); schools[1].addFish(); }
    if (step === 260) schools[2].setGrowth(1, 0.7);
    if (noise && step % 50 === 7) { for (let k = 0; k < 13; k++) Math.random(); new THREE.Mesh(); THREE.MathUtils.generateUUID(); }
    const sleep = step >= 600 && step < 720 ? 0.7 : 0;
    const flow = step >= 720 ? 0.12 : 0;
    const ctx = { obstacles, pellets, feeder, excite: pellets.length ? 0.6 : 0, time: t, schools, current: flow,
      appetite: 0.9, fear, sleep, grid, lure: step >= 400 && step < 560 ? lure : null,
      onEat: () => {}, onGulp: () => { stats.gulps++; } };
    rebuildFishGrid(grid, schools);
    for (const s of schools) s.update(DT, ctx);

    const vals = [];
    for (const s of schools) for (let i = 0; i < s.spec.count; i++) {
      const p = s.pos[i], v = s.vel[i];
      vals.push(p.x, p.y, p.z, v.x, v.y, v.z, s.yaw[i], s.bank[i], s.growth[i], s.biteT[i],
        s.rest ? s.rest[i].on : -1, s.cling ? s.cling[i].mode : -1, s.breath ? s.breath[i].mode : -1, s.gait ? s.gait.thrust[i] : 0);
    }
    hashes.push(fnv(vals));
    if (step % SAMPLE === SAMPLE - 1) samples.push(vals.map(x => +x.toPrecision(10)));
  }
  vi.restoreAllMocks();
  return { hashes, samples, stats, counts: schools.map(s => s.spec.count) };
}

describe('鱼群基准轨迹', () => {
  afterEach(() => vi.restoreAllMocks());

  it('逐步逐鱼与拆分前录下的基准一致', async () => {
    // ARM64 的原生三角函数与录制机存在末位差异。只在这次逐位比对使用录制算法，
    // 下一项仍用本机原生数学跑两遍，并逐值核对原始采样。
    if (process.arch === 'arm64') vi.stubGlobal('Math', Object.assign(Object.create(Math), { sin, cos, atan2 }));
    const run = await runScenario();
    if (process.env.UPDATE_FIXTURE === '1') {
      mkdirSync(new URL('./fixtures/', import.meta.url), { recursive: true });
      writeFileSync(FIXTURE, JSON.stringify(run));
    }
    const base = JSON.parse(readFileSync(FIXTURE, 'utf8'));
    // 剧情本身要真的覆盖到各行为（否则基准一致也说明不了什么）
    expect(base.stats.eaten).toBeGreaterThan(5);
    expect(base.stats.gulps).toBeGreaterThan(0);
    expect(base.stats.nibbles).toBeGreaterThan(0);
    expect(run.counts).toEqual(base.counts);
    expect(run.hashes).toHaveLength(base.hashes.length);
    const firstBad = run.hashes.findIndex((h, k) => h !== base.hashes[k]);
    if (firstBad >= 0) {
      const si = Math.floor(firstBad / SAMPLE);
      expect(run.samples[si], `第 ${firstBad} 步起轨迹偏离（下面是之后最近一次采样）`).toEqual(base.samples[si]);
    }
    expect(firstBad).toBe(-1);
    expect(run.stats).toEqual(base.stats);
  });

  it('原生数学下两遍可复现，逐鱼采样、计数和事件均与录制值相同', async () => {
    const base = JSON.parse(readFileSync(FIXTURE, 'utf8'));
    const a = await runScenario(), b = await runScenario();
    expect(a.hashes).toEqual(b.hashes);
    expect(a.samples).toEqual(base.samples);
    expect(a.counts).toEqual(base.counts);
    expect(a.stats).toEqual(base.stats);
  });
});

describe('种子回放（迁移阶段 8：systems/random.js）', () => {
  afterEach(async () => { vi.restoreAllMocks(); (await import('../src/systems/random.js')).seedRandom(null); });

  it('回放不受额外随机消耗和 three 对象影响，换种子才改变轨迹', async () => {
    const a = await runScenario({ seed: 7 }), b = await runScenario({ seed: 7, noise: true });
    expect(b.hashes).toEqual(a.hashes);
    expect(b.stats).toEqual(a.stats);
    expect(a.stats.eaten).toBeGreaterThan(5);
    const c = await runScenario({ seed: 8 });
    expect(c.hashes[STEPS - 1]).not.toBe(a.hashes[STEPS - 1]);
  });
});
