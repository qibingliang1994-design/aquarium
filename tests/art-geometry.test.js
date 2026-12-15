import { expect, it, vi } from 'vitest';
import { Vector3 } from 'three';
import { stubCanvasDocument } from './fixtures/shader-env.js';

it('水草合并后保留叶片 UV，茎和蒲棒不采样叶脉', async () => {
  stubCanvasDocument(vi);
  const { buildItem } = await import('../src/scenes/catalog.js');
  const { PLANT_TYPES } = await import('../src/scenes/items/plants.js');
  for(const type of [...PLANT_TYPES, 'reeds']){
    const { uv, position } = buildItem(type, 417).object.geometry.attributes;
    expect(uv?.count, type).toBe(position.count);
    expect(uv.array.some((v,i) => i%2 && v===1), type).toBe(true);
    if(['red','stemGreen','rotala','pearl','star','reeds'].includes(type)){
      const offset = type==='reeds' ? 8*13*3 : 0;
      expect(uv.array.slice(offset*2, offset*2+12).every(v => v===0), type).toBe(true);
    }
  }
});

it('苔球核闭合，每条边都由两个三角形共用', async () => {
  stubCanvasDocument(vi);
  const { buildItem } = await import('../src/scenes/catalog.js');
  const g = buildItem('mossBall', 417).object.geometry;
  const edges = new Map();
  for(let i=0;i<g.index.count;i+=3){
    for(let j=0;j<3;j++){
      const a=g.index.getX(i+j), b=g.index.getX(i+(j+1)%3);
      const key = a<b ? [a,b].join() : [b,a].join();
      edges.set(key, (edges.get(key) ?? 0)+1);
    }
  }
  expect(new Set(edges.values())).toEqual(new Set([2]));
});

it('秋枫枝从主干向外长入树冠', async () => {
  stubCanvasDocument(vi);
  const { buildItem } = await import('../src/scenes/catalog.js');
  const tree = buildItem('maple', 417).object;
  for(const branch of tree.children.slice(1,4)){
    const half = branch.geometry.parameters.height/2;
    const root = branch.localToWorld(new Vector3(0,-half,0));
    const tip = branch.localToWorld(new Vector3(0,half,0));
    expect(Math.hypot(root.x,root.z)).toBeLessThan(0.06);
    expect(tip.y).toBeGreaterThan(1.55);
  }
});
