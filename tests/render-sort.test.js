import { describe, it, expect } from 'vitest';
import { installProgramSort } from '../src/scene/render-sort.js';

/** 假渲染器：只记录 setOpaqueSort 与 properties.get */
function fakeRenderer(programOf){
  let cmp = null;
  return {
    properties: { get: (m) => ({ currentProgram: programOf(m) }) },
    setOpaqueSort: (f) => { cmp = f; },
    get cmp(){ return cmp; },
  };
}
const item = (id, matId, z, extra = {}) => ({ id, z, groupOrder:0, renderOrder:0, material:{ id:matId }, ...extra });

describe('不透明物体按着色器程序分组', () => {
  it('先按组和指定顺序，再聚合同程序的绘制，同材质从近到远', () => {
    const prog = { 1:{ id:10 }, 2:{ id:20 }, 3:{ id:10 }, 4:{ id:20 } };
    const r = fakeRenderer(m => prog[m.id]); installProgramSort(r);
    const list = [
      item(1, 1, 5), item(2, 2, 5), item(3, 3, 5), item(4, 4, 5),
      item(5, 1, 1), item(6, 4, 9, { renderOrder:-1 }), item(7, 1, 0, { groupOrder:1 }),
    ];
    list.sort(r.cmp);
    expect(list.map(o => o.id)).toEqual([6, 5, 1, 3, 2, 4, 7]);
  });
});
