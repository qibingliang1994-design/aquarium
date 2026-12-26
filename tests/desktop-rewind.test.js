import { afterEach, expect, test } from 'vitest';
import { keepState, tapeRandom } from '../desktop/src/fish/rewind.js';
import { FishSim } from '../src/entities/fish/fish-sim.js';
import { createFishGrid, rebuildFishGrid } from '../src/entities/fish/steering.js';
import { SPECIES } from '../src/entities/fish/species.js';
import { seedRandom } from '../src/systems/random.js';

afterEach(()=>seedRandom(null));

test('模拟退回再跑，轨迹逐位相同（含趴底、吸壁、换气的种类）', () => {
  seedRandom(40); const schools = ['cory','oto','gourami'].map(id=>SPECIES.find(s=>s.id===id)).map(spec=>{ const sim = new FishSim(spec, [], { glass:{ x:2.1, z:0.8 } }); return { spec, sim, pos:sim.pos, vel:sim.vel }; }), grid = createFishGrid(0.7);
  let t = 0; const view = { fish(){}, finish(){} }, run = n => { for(let k=0;k<n;k++){ t += 1/60; const ctx = { obstacles:[], passages:[], pellets:[], feeder:{ consume:()=>false }, excite:0, time:t, schools, current:0, appetite:1, fear:0, sleep:0, grid }; rebuildFishGrid(grid, schools); for(const s of schools) s.sim.step(1/60, ctx, view, s); } return schools.flatMap(s=>s.sim.pos.flatMap(p=>p.toArray())); };
  run(300); const t0 = t, back = keepState(schools.map(s=>s.sim), new Set(['spec','spawnObstacles'])), rewind = tapeRandom(), a = run(600); back(); rewind(); t = t0;
  expect(run(600)).toEqual(a);
});
