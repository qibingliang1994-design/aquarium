import { describe as suite, expect, it } from 'vitest';
import { Color, Vector3 } from 'three/webgpu';
import { F, keepFrame } from '../desktop/src/frame.js';
import { carry, drift } from '../desktop/src/gi.js';
import { SEG } from '../desktop/src/lamps.js';
import { PRESETS, toState } from '../desktop/src/light/presets.js';
import { channelsOf, channelTable, createLight, mixLight, screenOf, segments, shiftOf } from '../desktop/src/light/rig.js';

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
  it('默认状态就是场景白光，一个数都不变', held(()=>{
    for(const def of [REEF,ADA]){
      const { lamps } = make(def); expect(lamps.color.value.toArray()).toEqual(def.lamp.col); expect(lamps.K.value.toArray()).toEqual(SEG.map(s=>s.k));
      expect([F.lamp.value, F.room.value, F.blue.value, ...F.screen.value.toArray()]).toEqual([1, 0.55, 0, 1,1,1,0]);
    }
  }));
  it('礁缸与淡水缸各有自己的五条通道', ()=>{ expect(channelsOf(REEF)).toEqual(['white','blue','royal','violet','moon']); expect(channelsOf(ADA)).toEqual(['white','red','green','blue','moon']); });
  it('通道相加：混合灯色与激发量都等于各通道单开之和；滤片不改变激发比例', ()=>{
    const T = channelTable(channelsOf(REEF), REEF.lamp.col), on = { white:0.6, blue:0.3, royal:0.9, violet:0.5, moon:0.2 }, one = c => mixLight(T, { ch:{ [c]:on[c] }, tint:[1,1,1], fluor:1 }), all = mixLight(T, { ch:on, tint:[1,1,1], fluor:1 }), parts = Object.keys(on).map(one);
    close(all.color, [0,1,2].map(i=>parts.reduce((s,p)=>s+p.color[i],0))); expect(all.blue*all.color[2]).toBeCloseTo(parts.reduce((s,p)=>s+p.blue*p.color[2],0),9);
    const warm = mixLight(T, { ch:on, tint:[1,0.8,0.5], fluor:1 }); expect(warm.blue).toBeCloseTo(all.blue,12); close(warm.color, all.color.map((v,i)=>v*[1,0.8,0.5][i]));
  });
  it('荧光：白光、月光、熄灯时恰好为 0，皇家蓝单开为 1，诊断开关剥掉它', ()=>{
    const T = channelTable(channelsOf(REEF), REEF.lamp.col), F1 = (ch, fluor=1) => mixLight(T, { ch, tint:[1,1,1], fluor }).blue;
    expect(F1({ white:1 })).toBe(0); expect(F1({ moon:1 })).toBe(0); expect(F1({})).toBe(0); expect(F1({ royal:0.3 })).toBeCloseTo(1,9); expect(F1({ royal:1 }, 0)).toBe(0); expect(F1({ white:1, royal:1 })).toBeCloseTo(0.5,9);
  });
  it('背光屏跟随主灯的颜色与总光量，也能独立', ()=>{
    const s = { master:1, zones:[1,1,1], ch:{}, screen:null, tint:[1,1,1], room:1, fluor:1 }, w = ADA.lamp.col;
    close(screenOf({ ...s, zones:[0.5,0.5,0.5] }, w, w), [0.5,0.5,0.5,0]); close(screenOf(s, w.map((v,i)=>v*[1,0.8,0.58][i]), w), [1,0.8,0.58,0]); close(screenOf({ ...s, screen:{ k:0.5, tint:[1,0.9,0.8] }, zones:[0,0,0] }, [0,0,0], w), [0.5,0.45,0.4,1]);
    close(screenOf({ ...s, screen:{ k:0.5, own:0.5 } }, w, w), [0.75,0.75,0.75,0.5]);                     // 跟随与独立各半
    const parts = [0,1,2].map(i=>screenOf({ ...s, zones:[0,1,2].map(j=>+(i===j)) }, w, w)[0]); expect(parts[0]+parts[1]+parts[2]).toBeCloseTo(1,12);
  });
  it('分区按左中右给，写成中左右三段光强', ()=>{ expect(segments([0,1,0.5])).toEqual([SEG[0].k, 0, SEG[2].k*0.5]); });
  it('set 按键合并通道；没提到室内光就不碰它；state 退得回去，reset 回默认', held(()=>{
    const { lamps, light } = make(REEF); F.room.value = 0; light.set({ ch:{ royal:0.5 }, master:0.4 }); expect(F.room.value).toBe(0); expect(light.state().ch).toEqual({ white:1, blue:0, royal:0.5, violet:0, moon:0 });
    const was = light.state(), col = lamps.color.value.toArray(); light.set({ ch:{ white:0 }, zones:[1,0,0], room:0.2, screen:{ k:0.3 }, tint:[1,0.5,0.2] }); expect(F.room.value).toBeCloseTo(0.11,12); expect(F.screen.value.w).toBe(1); expect(was.ch.white).toBe(1);
    light.set(was); expect(light.state()).toEqual(was); expect(lamps.color.value.toArray()).toEqual(col); expect(F.screen.value.w).toBe(0); light.reset(); expect(lamps.color.value.toArray()).toEqual(REEF.lamp.col); expect([F.lamp.value, F.room.value, F.blue.value]).toEqual([1, 0.55, 0]);
  }));
});

suite('窄带灯下的底色', ()=>{
  const T = channelTable(channelsOf(ADA), ADA.lamp.col), at = (ch, o={}) => shiftOf(T, { ch, master:1, room:0, ...o }), mul = (M, a) => M.map(r=>r[0]*a[0]+r[1]*a[1]+r[2]*a[2]), ONE = [[1,0,0],[0,1,0],[0,0,1]];
  const PLANT = PRESETS.fresh.plant.ch, leaf = [0.13,0.22,0.045], red = [0.30,0.07,0.05];
  it('白光、月光、熄灯时恰好是单位矩阵；礁缸始终是', ()=>{
    for(const ch of [{ white:1 },{ moon:1 },{}, { white:0.4, moon:1, red:0 }]) expect(at(ch)).toEqual(ONE);
    expect(at(PLANT, { master:0, room:1 })).toEqual(ONE); expect(shiftOf(channelTable(channelsOf(REEF), REEF.lamp.col), { ch:{ royal:1, blue:1 }, master:1, room:1 })).toEqual(ONE);
  });
  it('灰的不变色：每行合计 1', ()=>{ for(const ch of [PLANT,{ red:1 },{ green:1 },{ blue:1 },{ white:0.5, red:0.2 }]) for(const r of at(ch)) expect(r[0]+r[1]+r[2]).toBeCloseTo(1,9); });
  it('水草灯下红草更红、绿草更绿', ()=>{
    const r = mul(at(PLANT), red), g = mul(at(PLANT), leaf); expect(r[0]/r[1]).toBeGreaterThan(1.15*red[0]/red[1]); expect(g[1]/g[0]).toBeGreaterThan(1.15*leaf[1]/leaf[0]); for(const v of [...r,...g]) expect(v).toBeGreaterThan(0);
  });
  it('反射光仍然可加：两组灯分开照再相加 = 一起照（都在色域内时）', ()=>{
    const lit = (ch, a) => { const M = mul(at(ch), a); return M.map((v,i)=>v*mixLight(T, { ch, tint:[1,1,1], fluor:1 }).color[i]); };
    for(const a of [leaf,red]){ const x = lit({ white:0.5, red:0.4 }, a), y = lit({ white:0.5, green:0.3, blue:0.2 }, a); close(lit({ white:1, red:0.4, green:0.3, blue:0.2 }, a), x.map((v,i)=>v+y[i])); }
  });
  it('灯越暗，室内白光占得越多，修正越弱；写进 uniform 后退得回去', held(()=>{
    const k = m => at(PLANT, { master:m, room:1 })[0][0]-1; expect(k(1)).toBeGreaterThan(k(0.1)); expect(k(0.1)).toBeGreaterThan(k(0.01)); expect(k(0.01)).toBeGreaterThan(0);
    const { light } = make(ADA), read = () => F.see.map(r=>r.value.toArray()), back = keepFrame(); expect(read()).toEqual(ONE); light.set({ ch:PLANT }); expect(read()[0][0]).toBeGreaterThan(1.1); back(); expect(read()).toEqual(ONE);
  }));
});

suite('间接光跟上直射', ()=>{
  const lit = (k, room=0.55, blue=0) => [[0.9*k,0.96*k,k], [1.22,0.46,0.40], [room], [k,k,k], [blue]];
  it('灯没变时历史原样保留', ()=>{ expect(carry(lit(1), lit(1))).toEqual([[1,1,1],[1,1,1],1]); expect(drift(lit(1), lit(1))).toBe(0); });
  it('没有室内光时历史与灯同比例；关灯后留下室内光那份，室内探针几乎不动', ()=>{
    carry(lit(0.5,0), lit(1,0)).slice(0,2).forEach(g=>close(/** @type {number[]} */ (g), [0.5,0.5,0.5]));
    const [tank, room] = /** @type {number[][]} */ (carry(lit(0), lit(1))); expect(tank[1]).toBeGreaterThan(0.4); expect(tank[1]).toBeLessThan(0.75); expect(room[1]).toBeGreaterThan(0.93);
  });
  it('从全黑亮起时不会除以零，也不会放大到失控', ()=>{ for(const g of carry(lit(1,0.5,1), lit(0,0,0)).flat()) expect(g).toBe(1); for(const g of carry(lit(1,0,1), lit(1e-4,0,1)).flat()) expect(g).toBeLessThanOrEqual(8); });
  it('分区、室内光、荧光单独变也算在变；真实时间的日出不算', ()=>{
    const a = lit(1), z = lit(1); z[1] = [1.22,0.45,0.40]; expect(drift(z, a)).toBeGreaterThan(2e-4); expect(drift(lit(1,0.54), a)).toBeGreaterThan(2e-4); expect(drift(lit(1,0.55,0.01), a)).toBeGreaterThan(2e-4); expect(drift(lit(0.5+1/216000), lit(0.5))).toBeLessThan(2e-4);
  });
});
