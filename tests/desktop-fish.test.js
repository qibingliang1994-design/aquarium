import { describe, it, expect } from 'vitest';
import { BoxGeometry, Vector3 } from 'three';
import { buildSDF } from '../desktop/src/fish/sdf.js';
import { CELL, createField, prepareSync } from '../desktop/src/fish/field.js';
import { createWorld } from '../desktop/src/fish/world.js';
import { bedY } from '../desktop/src/layout.js';
import { collisionCases, fake, hardscape, kindOf, place, referee, run } from './fixtures/fish-world.js';

describe('桌面端鱼群：距离场', () => {
  it('盒子：内外号与距离正确，尖棱不判反', () => {
    const g = new BoxGeometry(1, 0.6, 0.4), s = buildSDF({ pos:g.attributes.position.array, nor:g.attributes.normal.array, idx:g.index.array, cell:0.05 }); let worst = 0;
    for(let i=0;i<s.d.length;i++){ const p = [i%s.n[0], Math.floor(i/s.n[0])%s.n[1], Math.floor(i/s.n[0]/s.n[1])].map((v,k)=>Math.abs(s.o[k]+v*0.05)-[0.5,0.3,0.2][k]), e = Math.hypot(...p.map(v=>Math.max(v,0)))+Math.min(0, Math.max(...p)); worst = Math.max(worst, Math.abs(e-s.d[i])); }
    expect(worst).toBeLessThan(0.004);
  });
  it('避障球盖住形体，又几乎不外凸（石缝不会被堵）', () => {
    const geometry = fake('stone')[0], matrix = place([0,0.9,0], [0.2,1,0], 0.5), f = createField({ x:2.265, y:1.84, z:0.865 }, ()=>0.1); prepareSync([{ geometry, matrix }]); f.set([{ geometry, matrix }], (x,y,z,r)=>({ c:new Vector3(x,y,z), r }));
    const far = referee([{ geometry, matrix }]), p = new Vector3(), n = new Vector3(), pos = geometry.attributes.position, nor = geometry.attributes.normal;
    expect(f.spheres.length).toBeGreaterThan(5); expect(f.spheres.length).toBeLessThan(200);
    for(let i=0;i<pos.count;i+=37){ p.fromBufferAttribute(pos,i).applyMatrix4(matrix); expect(Math.min(...f.spheres.map(s=>p.distanceTo(s.c)-s.r))).toBeLessThan(0.085); n.fromBufferAttribute(nor,i).transformDirection(matrix); p.addScaledVector(n, 0.05); if(far(p.x,p.y,p.z,0.05)>0.045) expect(Math.min(...f.spheres.map(s=>p.distanceTo(s.c)-s.r))).toBeGreaterThan(0); }
  });
  it('查询只会偏保守：不大于到三角形的真实距离', () => {
    const solids = hardscape(fake); prepareSync(solids); const f = createField({ x:2.265, y:1.84, z:0.865 }, bedY), far = referee(solids); f.set(solids, (x,y,z,r)=>({ c:new Vector3(x,y,z), r })); let n = 0, loose = 0;
    for(let i=0;i<9000;i++){ const x = (i*0.7548777%1*2-1)*2.1, y = 0.3+(i*0.5698403%1)*1.4, z = (i*0.3247179%1*2-1)*0.8, d = f.dist(x,y,z); if(d<0 || d>0.12) continue; const t = far(x,y,z,0.25); expect(d).toBeLessThanOrEqual(t+1e-4); n++; loose += t-d; }
    expect(n).toBeGreaterThan(200); expect(loose/n).toBeLessThan(CELL*1.6);
  });
});

describe('桌面端鱼群：60 秒逐帧零穿模', () => {
  it('负对照：模拟不知道有石头时，裁判必须报穿模', () => { const world = createWorld([kindOf('tetra',12), kindOf('cory',4)], { ground:bedY, rngSeed:3 }); expect(run(world, 900, referee(hardscape(fake))).bad.solid).toBeGreaterThan(50); }, 60000);
  collisionCases('合成硬景', hardscape(fake), [3]);
});
