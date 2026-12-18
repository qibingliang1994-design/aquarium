import { afterEach, expect, test } from 'vitest';
import { Vector3 } from 'three';
import { keepState, tapeRandom } from '../desktop/src/fish/rewind.js';
import { FishSim } from '../src/entities/fish/fish-sim.js';
import { createFishGrid, rebuildFishGrid } from '../src/entities/fish/steering.js';
import { SPECIES } from '../src/entities/fish/species.js';
import { random, seedRandom } from '../src/systems/random.js';

afterEach(()=>seedRandom(null));

test('退回后：数值、向量、数组长度、换掉的引用都复原，函数与跳过的字段不碰', () => {
  const v = new Vector3(1,2,3), o = { n:1, v, list:[v, null], f:new Float32Array([1,2]), shared:{ k:1 }, fn:()=>1 }, back = keepState([o], new Set(['shared']));
  o.n = 5; v.x = 9; o.v = new Vector3(); o.list.push(new Vector3()); o.list[1] = v; o.f[0] = 7; o.shared.k = 2; back();
  expect(o.n).toBe(1); expect(o.v).toBe(v); expect(v.toArray()).toEqual([1,2,3]); expect(o.list).toEqual([v, null]); expect([...o.f]).toEqual([1,2]); expect(o.shared.k).toBe(2);
});

test('随机数录带：倒带前后同一串，且与没录时相同', () => {
  seedRandom(3); const raw = Array.from({ length:6 }, random); seedRandom(3); const rewind = tapeRandom(), a = [random(), random(), random()]; rewind(); const b = Array.from({ length:6 }, random);
  expect(a).toEqual(raw.slice(0,3)); expect(b).toEqual(raw);
});

test('模拟退回再跑，轨迹逐位相同（含趴底、吸壁、换气的种类）', () => {
  seedRandom(40); const schools = ['cory','oto','gourami','neon'].map(id=>SPECIES.find(s=>s.id===id)).filter(Boolean).map(spec=>{ const sim = new FishSim(spec, [], { glass:{ x:2.1, z:0.8 } }); return { spec, sim, pos:sim.pos, vel:sim.vel }; }), grid = createFishGrid(0.7);
  expect(schools.length).toBeGreaterThan(2);
  let t = 0; const view = { fish(){}, finish(){} }, run = n => { for(let k=0;k<n;k++){ t += 1/60; const ctx = { obstacles:[], passages:[], pellets:[], feeder:{ consume:()=>false }, excite:0, time:t, schools, current:0, appetite:1, fear:0, sleep:0, grid }; rebuildFishGrid(grid, schools); for(const s of schools) s.sim.step(1/60, ctx, view, s); } return schools.flatMap(s=>s.sim.pos.flatMap(p=>p.toArray())); };
  run(300); const t0 = t, back = keepState(schools.map(s=>s.sim), new Set(['spec','spawnObstacles'])), rewind = tapeRandom(), a = run(600); back(); rewind(); t = t0;
  expect(run(600)).toEqual(a);
});
