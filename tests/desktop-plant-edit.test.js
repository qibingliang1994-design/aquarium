import { expect, it, vi } from 'vitest';
import { BoxGeometry, PlaneGeometry, Texture } from 'three/webgpu';
import { buildAquascape } from '../desktop/src/aquascape.js';
import { installBatch } from '../desktop/src/batch.js';
import { createWorld } from '../desktop/src/world.js';
import { pickFields, withSaved } from '../desktop/src/store.js';

// 只省掉床面三角形和 GI 体素化，实走硬景、地形、播种、批次、体素件与撤回。
vi.mock('../desktop/src/build/bed.js', ()=>({ buildBed:()=>({ refresh(){} }) }));
vi.mock('../desktop/src/voxelize.js', ()=>({ voxelize:()=>({}), fillBelow:()=>{} }));

function scene(saved){
  const model = geo=>({ geos:[geo], lods:[geo], alb:new Texture(), nor:new Texture(), orm:new Texture(), mean:{ rgb:[.3,.3,.3], coverage:1 } });
  const rock = model(new BoxGeometry(.36,.42,.24)), lib = { models:{ stone_seiryu_1:rock, plant_rotala:model(new PlaneGeometry(.1,1,1,16)) }, surfaces:{ dirt:rock } };
  const soil = { a:'dirt', tint:[1,1,1] }, xs = [0,.26,1.1], def = {
    seed:7, bed:{ soil, sand:soil, path:()=>0, height:()=>.3 }, backdrop:{ kind:'film', top:[0,0,0], bottom:[0,0,0] },
    rocks:[-1,-1.6].map(x=>({ a:'stone_seiryu_1', x, z:0, sink:.04, s:1 })),
    plants:xs.map((x,i)=>['rotala',x,0,.25,2,.008,[i+1,1,1]]),
    grass:xs.map(x=>({ x,z:0,h:.09,n:32,rx:.01,rz:.01 })),
  };
  const tank = buildAquascape(withSaved(def,saved),lib,null,def);
  const world = createWorld({ tank, images:{ refresh(){} }, lamps:{ invalidate(){} }, pipe:{ cut(){} }, gi:{ revoxel(){} } });
  const meshes = tank.group.children.filter(o=>o.name==='plant'||o.name==='grass');
  function snapshot(){
    const all = {};
    for(const o of meshes){
      const a = o.geometry.attributes, m = o.instanceMatrix.array;
      all[o.name] = o.drawn.flatMap(p=>Array.from({ length:p.n },(_,j)=>{
        const i = p.start+j;
        return [m[16*i+12],p.first,...m.slice(16*i,16*i+16),...a.aPh.array.slice(i*4,i*4+4),...a.aTone?.array.slice(i*3,i*3+3) ?? []];
      }));
      for(const p of o.parts) expect(p.n).toBe(o.drawn.find(v=>v.start===p.start).n);
      expect(tank.stats.instances[o.name==='plant'?'rotala':'grass']).toBe(all[o.name].length);
    }
    all.vox = tank.voxParts().filter(p=>p.leaf).map(p=>[p.matrix[12],...p.matrix]);
    return all;
  }
  return { world, tank, snapshot, meshes };
}

const outside = (s,x)=>Object.fromEntries(Object.entries(s).map(([k,rows])=>[k,rows.filter(([u])=>u>x)]));

it('编辑后株数变成零的分段不提交给 WebGPU，后续分段仍用原偏移', ()=>{
  const drawIndexed = vi.fn(), pass = Object.create({ drawIndexed });
  const backend = { get:()=>({ currentPass:pass }), draw:()=>pass.drawIndexed() };
  installBatch({ backend });
  const drawn = [{ count:6894, n:0, first:6522, start:11 }, { count:186, n:3, first:13416, start:17 }];
  backend.draw({ object:{ userData:{}, drawn } });
  expect(drawIndexed.mock.calls).toEqual([[186,3,13416,0,17]]);
  expect(pass.drawIndexed).toBe(drawIndexed);
});

it('拖动不重排，落定后只移除受压株，缩放、撤回、移走和删掉改动后按原株复原', ()=>{
  const { world, snapshot, meshes } = scene(), base = snapshot(), id = 'rock-0';
  expect([base.plant.length,base.grass.length]).toEqual([6,96]);
  const versions = ()=>meshes.map(o=>o.instanceMatrix.version), v = versions();
  for(let i=0;i<20;i++) world.edit(id,{ x:(i-19)*.05 },{ live:true,record:i===0 });
  expect(versions()).toEqual(v); expect(world.commit()).toBe(true); expect(world.commit()).toBe(false);
  expect(versions()).toEqual(v.map(n=>n+1));
  expect(snapshot()).toEqual(outside(base,.1));
  world.edit(id,{ s:1.8 });
  expect(snapshot()).toEqual(outside(base,.7));
  world.undo(); expect(snapshot()).toEqual(outside(base,.1));
  world.edit(id,{ y:1.2 });
  expect(snapshot()).toEqual(base);
  world.edit(id,{}, { drop:['y'] });
  expect(snapshot()).toEqual(outside(base,.1));
  world.undo(3); expect(snapshot()).toEqual(base);
});

it('读旧存档与现场编辑逐株一致，移出后恢复原有变体、色调、摆幅和 GI 样本', ()=>{
  const { world, snapshot } = scene(), id = 'rock-0', base = snapshot();
  world.edit(id,{ x:0, rot:[0,Math.PI/2,0] });
  const saved = { [id]:pickFields(world.get(id)) }, loaded = scene(saved);
  expect(loaded.snapshot()).toEqual(snapshot());
  loaded.world.edit(id,{ x:-1 },{ drop:['rot'] });
  expect(loaded.snapshot()).toEqual(base);
});

it('只压在叶片高度也要让位，移除占位后不误删另一块悬空石下的草', ()=>{
  const { world,tank,snapshot } = scene(), base = snapshot();
  world.edit('rock-1',{ x:0,y:1.2 });
  world.edit('rock-0',{ x:0,y:.45 });
  expect(snapshot().plant).toEqual(outside(base,.1).plant);
  expect(snapshot().grass).toEqual(base.grass);
  // 桌面端没有整件删除按钮，在结算入口直接移除占位。
  tank.hard.list.splice(0,1);
  world.edit('rock-1',{ x:.02 });
  expect(snapshot()).toEqual(base);
});

it('两件分居上下时保留中间的空隙，旋转长边后释放短边外的株', ()=>{
  const { world,snapshot } = scene(), base = snapshot();
  world.edit('rock-1',{ x:0,y:1.2 });
  world.edit('rock-0',{ x:0,y:-.22 });
  expect(snapshot()).toEqual(base);
  world.edit('rock-0',{ s:1.5 },{ drop:['y'] });
  expect(snapshot().plant).toEqual(outside(base,.7).plant);
  world.edit('rock-0',{ rot:[0,Math.PI/2,0] });
  expect(snapshot()).toEqual(outside(base,.1));
});

it('整段实例被覆盖后还能逐步恢复，撤销其中一件不会让另一件压着的草复活', ()=>{
  const { world,snapshot } = scene(), base = snapshot();
  world.edit('rock-0',{ x:.13,s:1.5 });
  world.edit('rock-1',{ x:1.1 });
  expect(snapshot()).toEqual({ plant:[], grass:[], vox:[] });
  world.undo(); expect(snapshot()).toEqual(outside(base,.7));
  world.undo(); expect(snapshot()).toEqual(base);
});
