import { describe as suite, expect, it } from 'vitest';
import { fitBeside } from '../desktop/src/light/dock.js';
import { cleanSaved, planFor, PRESETS, toState } from '../desktop/src/light/presets.js';
import { clockText, DAY, lightAt, makePlan, minuteOf, phaseOf, previewMinute } from '../desktop/src/light/schedule.js';
import { readStore, writeStore } from '../desktop/src/store.js';
import { createDirector, sleepOf } from '../desktop/src/light/director.js';
import { describe, fitWhite, intoGamut, integrate, LEDS, power, SEE, toRGB, uv } from '../desktop/src/light/spectrum.js';

suite('缸灯光谱', ()=>{
  it('窄带光折进色域后没有负值，最大分量是 1，色相方向不变', ()=>{
    const white = uv([1,1,1]);
    for(const id of ['violet','royal','blue','green','red']){
      const raw = toRGB(integrate(LEDS[id]).xyz), { color } = describe(LEDS[id]);
      expect(Math.min(...raw)).toBeLessThan(0);
      expect(Math.min(...color)).toBeGreaterThanOrEqual(0); expect(Math.max(...color)).toBeCloseTo(1,9);
      const dir = c => { const [u,v] = uv(c); return Math.atan2(v-white[1], u-white[0]); };
      expect(Math.abs(Math.sin(dir(raw)-dir(color)))).toBeLessThan(0.02);
    }
  });
  it('积分可相加：两种灯珠混合 = 各自积分之和', ()=>{
    const a = integrate(LEDS.royal), b = integrate(LEDS.red), m = integrate([...LEDS.royal, ...LEDS.red]);
    m.xyz.forEach((v,i)=>expect(v).toBeCloseTo(a.xyz[i]+b.xyz[i],6)); expect(m.photons).toBeCloseTo(a.photons+b.photons,4);
  });
  it('等能白的亮度积分对得上 CIE 1931：X、Y、Z 都约 106.9', ()=>{
    const flat = [0,0,0]; for(let l=380;l<=780;l++) integrate([[l,0.01,1]]).xyz.forEach((v,i)=>{ flat[i] += v; });
    for(const v of flat) expect(Math.abs(v/106.9-1)).toBeLessThan(0.02);
  });
  it('激发：每个光子里皇家蓝最强，紫与天蓝次之，红光没有', ()=>{
    expect(describe(LEDS.royal).excite).toBeCloseTo(1,9);
    for(const id of ['violet','blue']){ const d = describe(LEDS[id]), e = d.excite/d.photons; expect(e).toBeGreaterThan(0.2); expect(e).toBeLessThan(1); }
    expect(describe(LEDS.red).excite).toBeLessThan(1e-6);
  });
  it('窄带反射率：灰的照旧；真叶子（ANGERS 库 45 片的中位光谱）预测误差 ≤ 16%', ()=>{
    const R = [0.038,0.040,0.043,0.046,0.046,0.048,0.049,0.050,0.050,0.051,0.056,0.067,0.093,0.123,0.132,0.138,0.138,0.127,0.107,0.097,0.092,0.084,0.073,0.070,0.063,0.057,0.053,0.051,0.056,0.071,0.145];      // 400–700 nm，每 10 nm
    const at = l => { const x = Math.max(0, Math.min(29.999, (l-400)/10)), i = Math.floor(x); return R[i]+(R[i+1]-R[i])*(x-i); }, leaf = [0.084,0.118,0.039];
    for(const [id,b] of Object.entries(SEE)){
      let s = 0, w = 0; for(let l=400;l<=700;l++){ const p = power(LEDS[id], l); s += p*at(l); w += p; }
      expect(b[0]+b[1]+b[2]).toBeCloseTo(1,9); expect(Math.abs((b[0]*leaf[0]+b[1]*leaf[1]+b[2]*leaf[2])/(s/w)-1)).toBeLessThan(0.16);
    }
  });
  it('已在色域内的颜色原样通过；暖灯缸拟合出更多暖白', ()=>{
    expect(intoGamut([0.2,0.5,0.1])).toEqual([0.2,0.5,0.1]);
    expect(fitWhite([1,0.915,0.79]).warm).toBeGreaterThan(fitWhite([0.90,0.96,1]).warm);
  });
});

const REEF = ['white','blue','royal','violet','moon'], FRESH = ['white','red','green','blue','moon'];
const sum = s => Object.values(s.ch).reduce((a,b)=>a+b,0);

suite('光周期', ()=>{
  const plan = planFor('reef', { on:'10:00', off:'20:00', ramp:60, moon:120 });
  it('深夜全灭，正午全开，日落后只剩月光', ()=>{
    expect(sum(lightAt(plan, 3*60))).toBe(0);
    expect(lightAt(plan, 15*60)).toMatchObject({ ch:{ white:0.8, royal:0.40, moon:0 }, room:PRESETS.reef.day.room, day:1 });
    const moon = lightAt(plan, 20*60+30); expect(moon.ch.moon).toBe(1); expect(moon.ch.white).toBe(0);
    expect(sum(lightAt(plan, 22*60))).toBeCloseTo(0,9);
  });
  it('日光与作息白天共用室内光和曝光，切换到观赏灯、黄昏和夜间逐级变暗', ()=>{
    for(const kind of /** @type {const} */ (['fresh','reef'])){
      const p = PRESETS[kind], cycle = planFor(kind), noon = lightAt(cycle, 900), dawn = lightAt(cycle, 627);
      expect(noon).toMatchObject({ room:p.day.room, day:1 });
      expect(dawn).toMatchObject({ room:p.dusk.room, day:0 });
      const lights = [p.day, p.plant ?? p.coral, p.dusk, PRESETS.reef.deep, p.night];
      expect(lights.map(v=>v.day ?? 0)).toEqual([1,1,0,0,0]);
      for(let i=1;i<lights.length;i++){
        const effective = v => v.room*(1-0.2*(v.day ?? 0));
        expect(lights[i].room).toBeLessThan(lights[i-1].room);
        expect(effective(lights[i])).toBeLessThan(effective(lights[i-1]));
      }
    }
  });
  it('日出先蓝后白', ()=>{ const s = lightAt(plan, 10*60+27); expect(s.ch.royal).toBeGreaterThan(s.ch.white*5); });
  it('全天连续：相邻一秒的变化都小于 1/255，首尾相接', ()=>{
    let prev = lightAt(plan, 0), worst = 0; for(let s=1;s<=86400;s++){ const now = lightAt(plan, s/60); for(const c of REEF) worst = Math.max(worst, Math.abs(now.ch[c]-prev.ch[c])); worst = Math.max(worst, Math.abs(now.day-prev.day), Math.abs(now.room-prev.room)); prev = now; } expect(worst).toBeLessThan(1/255);
    expect(lightAt(plan, DAY)).toEqual(lightAt(plan, 0)); expect(lightAt(plan, -60)).toEqual(lightAt(plan, DAY-60));
  });
  it('夜班作息跨午夜也成立；开关同一时刻或写错时间时没有计划', ()=>{
    const p = planFor('fresh', { on:'22:00', off:'6:00', ramp:45, moon:60 });
    expect(lightAt(p, 2*60).ch.white).toBe(1); expect(sum(lightAt(p, 12*60))).toBe(0); expect(p.map(v=>v.t)).toEqual([...p.map(v=>v.t)].sort((a,b)=>a-b));
    for(const t of [{ on:'8:00', off:'8:00' }, { on:'x', off:'9:00' }, { on:'25:00', off:'9:00' }]) expect(makePlan({ ramp:45, moon:0, ...t }, { noon:{ white:1 }, dawn:{} })).toEqual([]);
    expect(lightAt([], 5)).toBe(null);
  });
  it('只由时刻决定：连续走到某时刻与直接算那一刻相同；休眠一夜不影响', ()=>{
    const at = new Date(2026,11,19,18,31,7,250); let live; for(let m=0;m<=minuteOf(at);m+=7.3) live = lightAt(plan, m); live = lightAt(plan, minuteOf(at));
    expect(live).toEqual(lightAt(plan, minuteOf(new Date(2026,11,25,18,31,7,250))));
  });
  it('时间太短时不会算出倒退的时间点；60 秒预览正好走一圈', ()=>{
    const p = makePlan({ on:'8:00', off:'8:10', ramp:240, moon:600 }, { noon:{ white:1 }, dawn:{ white:0.2 } }); for(let m=0;m<DAY;m++) for(const v of Object.values(lightAt(p, m).ch)){ expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
    expect(previewMinute(600, 60)).toBe(600); expect(previewMinute(600, 30)).toBe((600+720)%DAY); expect(clockText(605)).toBe('10:05');
  });
});

suite('灯光预设与存档', ()=>{
  const box = v => { let s = v===undefined ? null : typeof v==='string' ? v : JSON.stringify(v); return { getItem:()=>s, setItem:(k,x)=>{ s = x; } }; };
  it('旧存档的三个预设都能读，新字段缺省', ()=>{
    for(const id of ['day','dusk','night']){ const d = readStore(box({ light:id, scenes:{ reef:{} } })); expect(d.lamps).toEqual({}); for(const ch of [REEF,FRESH]) expect(cleanSaved(d.lamps.reef, ch, d.light)).toMatchObject({ mode:'preset', preset:id }); }
    expect(cleanSaved(undefined, REEF, null)).toMatchObject({ mode:'preset', preset:'day', master:1, zones:[1,1,1], ch:{ white:1, royal:0 } });
  });
  it('坏数据退回默认，不抛错', ()=>{
    for(const v of ['{', '[]', 'null', '7', { light:3, sound:'开', lamps:[], scenes:5 }]) expect(readStore(box(v))).toEqual({ light:null, sound:false, scenes:{}, lamps:{} });
    const c = cleanSaved({ mode:'x', preset:'__proto__', ch:{ white:NaN, royal:9, evil:1 }, zones:[1,2], master:'1', times:{ on:'99:99', off:'8', ramp:-5 } }, REEF, 'constructor');
    expect(c).toMatchObject({ mode:'preset', preset:'day', master:1, zones:[1,1,1], times:{ on:'10:00', off:'20:00', ramp:5 } }); expect(c.ch).toEqual({ white:1, blue:0, royal:1, violet:0, moon:0 });
  });
  it('存进去再读出来不变；写失败返回 false', ()=>{
    const s = box(), saved = cleanSaved({ mode:'custom', ch:{ white:0.2, royal:0.7 }, zones:[0,1,0.5], times:{ on:'9:30', off:'19:00', ramp:30, moon:0 } }, REEF);
    expect(writeStore({ light:'day', scenes:{}, lamps:{ reef:saved } }, s)).toBe(true); expect(cleanSaved(readStore(s).lamps.reef, REEF)).toEqual(saved);
    expect(writeStore({}, { setItem(){ throw new Error('满了'); } })).toBe(false);
  });
  it('每个预设只用本缸有的通道', ()=>{ for(const [kind, ch] of /** @type {const} */ ([['reef',REEF],['fresh',FRESH]])) for(const p of Object.values(PRESETS[kind])){ expect(Object.keys(p.ch).every(c=>ch.includes(c))).toBe(true); expect(Object.keys(toState(p, ch).ch)).toEqual(ch); } });
});

suite('灯光控制器', ()=>{
  const make = (saved, at=new Date(2026,11,19,15,0,0), channels=REEF) => { const log = [], clock = { at }, light = { channels, set:s=>log.push(s) }, d = createDirector({ light, saved:cleanSaved(saved, channels), now:()=>clock.at }); return { d, log, clock, last:()=>log.at(-1) }; };
  it('开场直接到位，不从别的灯渐变过来', ()=>{ const { last } = make({ mode:'preset', preset:'night' }); expect(last().ch).toMatchObject({ white:0, moon:1 }); });
  it('礁缸白光偏冷，手动调光与作息白天都保留日光曝光', ()=>{
    const { d, last } = make({ mode:'preset', preset:'day', room:1, tint:[1,1,1] });
    expect(last()).toMatchObject({ day:1, room:PRESETS.reef.day.room, ch:{ white:1, royal:0 } });
    expect(last().tint[0]).toBeLessThan(last().tint[2]);
    expect(make({}, undefined, FRESH).last()).toMatchObject({ room:PRESETS.fresh.day.room, tint:[1,1,1] });
    d.tune({ master:0.7 }); expect(make(d.saved).last()).toEqual(last());
    d.pick('night'); d.update(0.75); expect(last().day).toBeCloseTo(0.5);
    d.update(1); expect(last()).toMatchObject({ day:0, room:0.035, tint:[1,1,1] });
    d.pick('day'); d.update(2); d.follow(true); d.update(2); expect(last()).toMatchObject({ day:1, room:PRESETS.reef.day.room });
  });
  it('换预设约一秒半到位，中途单调；滑杆当帧到位', ()=>{
    const { d, last } = make({}); d.pick('deep'); let prev = 1; for(let i=0;i<120;i++){ d.update(1/60); expect(last().ch.white).toBeLessThanOrEqual(prev+1e-12); prev = last().ch.white; }
    expect(last().ch).toMatchObject(PRESETS.reef.deep.ch); d.tune({ ch:{ royal:0.25 } }); d.update(1/60); expect(last().ch.royal).toBe(0.25); expect(d.saved.mode).toBe('custom'); expect(d.saved.ch.violet).toBe(PRESETS.reef.deep.ch.violet);
  });
  it('跟随时间：连续运行到某时刻与那一刻新开，灯完全相等', ()=>{
    const a = make({ mode:'plan' }, new Date(2026,11,19,9,50,0)); for(let i=0;i<400;i++){ a.clock.at = new Date(+a.clock.at+7000); a.d.update(1/60); }
    expect(a.last()).toEqual(make({ mode:'plan' }, a.clock.at).last());
  });
  it('预览走完一天后回到原来的灯；预览中停下也回去', ()=>{
    const { d, last } = make({ mode:'preset', preset:'day' }), seen = new Set(); d.preview(true); expect(d.minute).toBe(9*60); for(let i=0;i<60*62;i++){ d.update(1/60); seen.add(last().ch.white>0.7 ? '亮' : last().ch.white<0.01 ? '暗' : '中'); }
    expect([...seen].sort()).toEqual(['中','亮','暗']); expect(d.previewing).toBe(false); for(let i=0;i<120;i++) d.update(1/60); expect(last().ch.white).toBe(1);
  });
  it('调过亮度或通道后换走，再换回来是预设原样；点当前预设也回原样', ()=>{
    const { d, last } = make({}, undefined, FRESH); d.pick('plant'); d.update(2); const plain = last(); d.tune({ master:0.4, ch:{ red:0.1 } }); expect(d.tuned).toBe(true);
    d.pick('day'); d.update(2); d.pick('plant'); d.update(2); expect(d.tuned).toBe(false); expect(last()).toEqual(plain); expect(d.saved).toMatchObject({ mode:'preset', preset:'plant', master:1 });
    d.tune({ master:0.5 }); d.pick('plant'); expect(d.saved.master).toBe(1); d.tune({ master:0.5 }); d.reset(); expect(d.saved).toMatchObject({ mode:'preset', preset:'plant', master:1 });
    expect(cleanSaved(JSON.parse(JSON.stringify(d.saved)), FRESH)).toEqual(d.saved);
  });
  it('刚换预设就拖滑杆：不会把渐变到一半的灯记下来，其余通道照常走完', ()=>{
    const { d, last } = make({}); d.pick('deep'); for(let i=0;i<20;i++) d.update(1/60); const mid = last().ch.white; d.tune({ master:0.5 });
    expect(last().master).toBe(0.5); expect(last().ch.white).toBeCloseTo(mid,9); expect(d.saved.ch).toEqual(toState(PRESETS.reef.deep, REEF).ch); for(let i=0;i<120;i++) d.update(1/60); expect(last().ch.white).toBeCloseTo(0.03,9);
  });
  it('跟随时间时调总亮度和分区不打断作息；关掉后回到调整过的预设', ()=>{
    const { d, last } = make({}); d.tune({ master:0.7 }); d.follow(true); d.tune({ master:0.4 }); d.tune({ zones:[0.5,1,1] }); d.update(2); expect(d.saved.mode).toBe('plan'); expect(last()).toMatchObject({ master:0.4, zones:[0.5,1,1], ch:{ white:0.8 } });
    d.follow(false); d.update(2); expect(d.tuned).toBe(true); expect(last()).toMatchObject({ master:0.7, ch:{ white:1 } }); d.follow(true); d.update(2); expect(last().master).toBe(0.4);
  });
  it('存档里记过的各预设调整不再读；当前预设的调整重开还在', ()=>{
    const s = cleanSaved({ mode:'custom', preset:'dusk', ch:{ white:0.2 }, master:0.9, tweaks:{ night:{ master:0.3 } }, dim:NaN }, REEF); expect(s).toMatchObject({ mode:'custom', preset:'dusk', ch:{ white:0.2 }, master:0.9, dim:1 }); expect(s).not.toHaveProperty('tweaks');
    const { d } = make(s); d.pick('night'); expect(d.saved).toMatchObject({ mode:'preset', master:1 });
  });
  it('作息分段与灯对得上，跨午夜也成立', ()=>{
    const t = { on:'10:00', off:'20:00', ramp:60, moon:120 }; expect([600,700,1150,1230,1330,100].map(m=>phaseOf(t, m))).toEqual(['日出','白天','日落','月光','熄灯','熄灯']);
    expect(phaseOf({ on:'22:00', off:'6:00', ramp:45, moon:0 }, 120)).toBe('白天'); expect(phaseOf({ on:'22:00', off:'6:00', ramp:45, moon:0 }, 400)).toBe('熄灯');
  });
  it('背光板独立：换预设、调主灯、跟随时间、还原都不动它；回到跟随时平滑过去', ()=>{
    const { d, last } = make({}); expect(last().screen).toBeNull(); d.backlight(0.4); expect(last().screen).toEqual({ k:0.4 }); expect(d.tuned).toBe(false);
    for(const act of [()=>d.pick('night'), ()=>d.tune({ master:0.1 }), ()=>d.reset(), ()=>d.follow(true), ()=>d.tune({ master:0.5 }), ()=>d.follow(false)]){ act(); for(let i=0;i<60;i++){ d.update(1/30); expect(last().screen.k).toBe(0.4); expect(last().screen.own ?? 1).toBe(1); } }
    expect(cleanSaved(JSON.parse(JSON.stringify(d.saved)), REEF).screen).toBe(0.4); d.backlight(null); let was = 1; for(let i=0;i<40;i++){ d.update(1/30); const own = last().screen?.own ?? 0; expect(own).toBeLessThanOrEqual(was); expect(was-own).toBeLessThan(0.1); was = own; } for(let i=0;i<20;i++) d.update(1/30); expect(last().screen).toBeNull();
    expect(cleanSaved({ screen:'1' }, REEF).screen).toBeNull(); expect(cleanSaved({ screen:7 }, REEF).screen).toBe(1);
  });
  it('换灯渐变到一半拖背光板：背光当帧到位，主灯照常走完', ()=>{
    const { d, last } = make({}); d.pick('night'); for(let i=0;i<20;i++) d.update(1/60); const mid = last().ch.white; d.backlight(0.7); expect(last().screen.k).toBe(0.7); expect(last().ch.white).toBeCloseTo(mid,9); for(let i=0;i<120;i++) d.update(1/60); expect(last().ch.white).toBe(0);
  });
  it('关掉主灯、背光板还亮着时鱼不睡', ()=>{ const { d } = make({ preset:'night' }); expect(d.sleep()).toBe(1); d.backlight(0.8); expect(d.sleep()).toBe(0); d.backlight(0); expect(d.sleep()).toBe(1); });
  it('没有变化时不重复写灯', ()=>{ const { d, log } = make({}); const n = log.length; for(let i=0;i<30;i++) d.update(1/60); expect(log.length).toBe(n); });
  it('月光与熄灯时睡，白光三成以上醒着；六十天不开灯，存档不变', ()=>{
    const sleep = (ch, master=1) => sleepOf({ ch, master }); expect(sleep({ moon:1 })).toBe(1); expect(sleep({})).toBe(1); expect(sleep({ white:0.3 })).toBe(0); expect(sleep({ royal:0.6 })).toBe(0); expect(sleep({ white:1 }, 0.2)).toBeCloseTo(0.5,9);
    const { d, clock } = make({ mode:'custom', ch:{ white:0 }, master:0 }), was = JSON.stringify(d.saved); for(let i=0;i<60;i++){ clock.at = new Date(+clock.at+864e5); d.update(0.05); } expect(JSON.stringify(d.saved)).toBe(was);
  });
});

suite('面板让位', ()=>{
  it('放得下就不动；压住了才缩小左移，缩完右缘正好让开面板', ()=>{
    expect(fitBeside(375, 1545, 1634)).toBeNull(); const q = /** @type {{ k:number, from:number, to:number }} */ (fitBeside(50, 1870, 1634)); expect(q.k).toBeLessThan(1); expect(q.to+(1870-50)*q.k/2).toBeCloseTo(1618, 6); expect(q.to-(1870-50)*q.k/2).toBeCloseTo(16, 6);
  });
  it('窗口很窄时最多缩到六成', ()=>{ expect(fitBeside(0, 1800, 500)?.k).toBe(0.6); });
});
