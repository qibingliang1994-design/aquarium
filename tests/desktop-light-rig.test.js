import { describe as suite, expect, it } from 'vitest';
import { Color, Vector3 } from 'three/webgpu';
import { F, keepFrame } from '../desktop/src/frame.js';
import { carry } from '../desktop/src/gi.js';
import { PRESETS, toState } from '../desktop/src/light/presets.js';
import { channelsOf, channelTable, createLight, mixLight } from '../desktop/src/light/rig.js';

const REEF = { shell:'reef', corals:[{}], lamp:{ col:[0.90,0.96,1], k:1.22 }, room:{ k:0.55 } }, ADA = { shell:'ada', lamp:{ col:[0.97,0.985,0.97], k:1.14 }, room:{ k:0.55 } };
const make = def => { const lamps = /** @type {any} */ ({ color:{ value:new Color(0,0,0) }, K:{ value:new Vector3() } }); return { lamps, light:createLight({ def, lamps }) }; };
const held = fn => () => { const back = keepFrame(); try { fn(); } finally { back(); } };
const close = (a, b) => { expect(a).toHaveLength(b.length); a.forEach((v,i)=>expect(v).toBeCloseTo(b[i],9)); };

suite('缸灯状态 → uniform', ()=>{
  it('日光只调低跟随主灯的背光板，独立背光板仍能开满', held(()=>{
    const { light } = make(ADA);
    light.set(toState(PRESETS.fresh.day, light.channels));
    expect(light.backlight()).toBeCloseTo(0.72);
    light.set({ screen:{ k:1 }, master:0 }); expect(light.backlight()).toBe(1);
    light.set({ ...toState(PRESETS.fresh.plant, light.channels), screen:null });
    expect(F.day.value).toBe(1); expect(light.backlight()).toBeCloseTo(0.72,1);
  }));
  it('荧光：白光、月光、熄灯时恰好为 0，皇家蓝单开为 1，诊断开关剥掉它', ()=>{
    const T = channelTable(channelsOf(REEF), REEF.lamp.col), F1 = (ch, fluor=1) => mixLight(T, { ch, tint:[1,1,1], fluor }).blue;
    expect(F1({ white:1 })).toBe(0); expect(F1({ moon:1 })).toBe(0); expect(F1({})).toBe(0); expect(F1({ royal:0.3 })).toBeCloseTo(1,9); expect(F1({ royal:1 }, 0)).toBe(0); expect(F1({ white:1, royal:1 })).toBeCloseTo(0.5,9);
  });
  it('set 按键合并通道；没提到室内光就不碰它；state 退得回去，reset 回默认', held(()=>{
    const { lamps, light } = make(REEF); F.room.value = 0; light.set({ ch:{ royal:0.5 }, master:0.4 }); expect(F.room.value).toBe(0); expect(light.state().ch).toEqual({ white:1, blue:0, royal:0.5, violet:0, moon:0 });
    const was = light.state(), col = lamps.color.value.toArray(); light.set({ ch:{ white:0 }, zones:[1,0,0], room:0.2, screen:{ k:0.3 }, tint:[1,0.5,0.2] }); expect(F.room.value).toBeCloseTo(0.11,12); expect(F.screen.value.w).toBe(1); expect(was.ch.white).toBe(1);
    light.set(was); expect(light.state()).toEqual(was); expect(lamps.color.value.toArray()).toEqual(col); expect(F.screen.value.w).toBe(0); light.reset(); expect(lamps.color.value.toArray()).toEqual(REEF.lamp.col); expect([F.lamp.value, F.room.value, F.blue.value]).toEqual([1, 0.55, 0]);
  }));
});

suite('间接光跟上直射', ()=>{
  const lit = (k, room=0.55, blue=0) => [[0.9*k,0.96*k,k], [1.22,0.46,0.40], [room], [k,k,k], [blue]];
  it('没有室内光时历史与灯同比例；关灯后留下室内光那份，室内探针几乎不动', ()=>{
    carry(lit(0.5,0), lit(1,0)).slice(0,2).forEach(g=>close(/** @type {number[]} */ (g), [0.5,0.5,0.5]));
    const [tank, room] = /** @type {number[][]} */ (carry(lit(0), lit(1))); expect(tank[1]).toBeGreaterThan(0.4); expect(tank[1]).toBeLessThan(0.75); expect(room[1]).toBeGreaterThan(0.93);
  });
  it('从全黑亮起时不会除以零，也不会放大到失控', ()=>{ for(const g of carry(lit(1,0.5,1), lit(0,0,0)).flat()) expect(g).toBe(1); for(const g of carry(lit(1,0,1), lit(1e-4,0,1)).flat()) expect(g).toBeLessThanOrEqual(8); });
});
