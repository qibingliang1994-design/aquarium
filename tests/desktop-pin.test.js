import { describe, expect, it } from 'vitest';
import { lagOf } from '../desktop/src/fish/body.js';
import { createPin } from '../desktop/src/fish/pin.js';
import { STRIDE } from '../desktop/src/fish/world.js';

describe('移动定姿的摆尾相位', () => {
  it.each([2, -2])('每秒 %i 圈，跨周后前后两帧都不携带尾段弯曲', beat => {
    const inst = new Float32Array(STRIDE);
    const school = { spec:{ id:'cardinal', count:1 }, view:{ inst, gait:{}, k:1 }, sim:{ growth:[1] } };
    const fish = { schools:[school], update(){}, touch(){} };
    const { pin } = createPin({ fish });
    pin({ id:'cardinal', p:[0,1,0], cyc:1-1e-9 });
    expect(inst[8]).toBe(0);
    pin({ id:'cardinal', p:[0,1,0], go:[0.01,0,0], beat, cyc:0.15, amp:0, bend:0 });
    for(let i=0;i<3600;i++) fish.update(1/60);
    expect(inst[0]).toBeCloseTo(0.6, 5);
    for(const offset of [0, STRIDE/2]) expect(lagOf(inst[offset+8])).toBe(0);
    expect(inst[8]).toBeCloseTo(0.15, 5);
    expect(inst[STRIDE/2+8]).toBeCloseTo(0.15-beat/60, 5);
  });
});
