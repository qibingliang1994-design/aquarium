import { describe, expect, it } from 'vitest';
import { Vector3 } from 'three';
import { SCENES } from '../desktop/src/scenes/index.js';
import { HX, HZ, WY } from '../desktop/src/dims.js';
import { FACTS, lengthOf } from '../desktop/src/fish/facts.js';
import { place } from '../desktop/src/fish/card.js';
import { pickFish } from '../desktop/src/fish/ident.js';
import { FishState } from '../desktop/src/fish/world.js';
import { lureSpot } from '../desktop/src/lure.js';
import { photoName, photoScale } from '../desktop/src/photo.js';
import { knockClip, plopClip, sipClip, waterLoop } from '../desktop/src/sound.js';

const fish = (id, spec, spots) => ({ spec:{ id, count:spots.length, ...spec }, sim:{ pos:spots.map(p=>new Vector3(...p)), smv:spots.map(()=>new Vector3(1,0,0)), growth:spots.map(()=>1) } });

describe('识鱼卡', () => {
  it('九缸养的鱼都有资料，每项都写了', async () => {
    const defs = await Promise.all(Object.values(SCENES).map(async f=>(await f()).default)), kept = new Set(defs.flatMap(s=>Object.keys(s.fish))); expect(kept.size).toBe(17);
    for(const id of kept) for(const k of ['latin','size','zone','food','text']) expect(FACTS[id]?.[k], `${id}.${k}`).toBeTruthy();
    expect(lengthOf({ L:1 }, 0.5)).toBeCloseTo(13);                                                       // 1 场景单位 26 厘米
  });
  it('放得下就在右边，靠近主栏改放左边，上下不出窗口', () => {
    const o = { w:200, h:160, wide:1000, high:700, gap:50, edge:16 };
    expect(place({ ...o, x:300, y:350 })).toEqual([350,270]);
    expect(place({ ...o, x:900, y:350 })).toEqual([650,270]);
    expect(place({ ...o, x:300, y:10 })[1]).toBe(16); expect(place({ ...o, x:300, y:690 })[1]).toBe(700-16-160);
    expect(place({ ...o, x:100, y:350, wide:280 })[0]).toBe(16);                                          // 两边都放不下，贴着左缘
  });
});

describe('点鱼', () => {
  const near = fish('a', { L:0.4, H:0.2 }, [[0,1,0.3]]), far = fish('b', { L:0.4, H:0.2 }, [[0,1,-0.3],[1,1,-0.3]]), ray = (x, y) => ({ o:[x,y,1], d:[0,0,-1] });
  it('前后重叠点到前面那条，点在鱼外是空', () => {
    expect(pickFish(ray(0,1), [far,near])?.school).toBe(near); expect(pickFish(ray(1.1,1.05), [far,near])).toMatchObject({ school:far, i:1 });
    expect(pickFish(ray(0,1.4), [far,near])).toBe(null); expect(pickFish(ray(0.4,1), [near])).toBe(null);
  });
  it('挡在石头后面的点不到，石头前面的照样点得到', () => {
    const wall = { count:1, dist:(x,y,z)=>Math.abs(z)-0.05 };
    expect(pickFish(ray(1,1), [far], wall)).toBe(null); expect(pickFish(ray(0,1), [near], wall)?.school).toBe(near);
  });
});

describe('敲玻璃和逗鱼', () => {
  const flock = tap => {
    const n = 60, spec = { id:'chromis', count:n, L:0.2, H:0.08, minSpeed:0.1, maxSpeed:0.4, turn:3 }, view = new FishState(spec, { n:1, s:[0,0,0,0.04], R:0.04, body:[1] }, { k:1 }), sim = { pos:Array.from({ length:n }, (_,i)=>new Vector3((i%10-4.5)*0.4, 1, 0)), smv:Array.from({ length:n }, (_,i)=>new Vector3(0,0,i%2 ? 1 : -1)) };
    view.tap = tap; view.flee.fill(0); for(let i=0;i<n;i++) view.dodge(sim, i, 1); return { view, sim, n };
  };
  it('往背离敲击点的一侧转；近处的都跑，远处有的不理', () => {
    const tap = new Vector3(-HX,1,HZ), { view, sim, n } = flock(tap); let idle = 0, left = 0;
    for(let i=0;i<n;i++){
      const h = sim.smv[i], s = view.turnSide[i], away = new Vector3(sim.pos[i].x-tap.x, 0, sim.pos[i].z-tap.z), side = new Vector3(h.z,0,-h.x).multiplyScalar(s);
      expect(side.dot(away)).toBeGreaterThanOrEqual(0);
      if(view.flee[i]===9){ idle++; if(sim.pos[i].distanceTo(tap)<1) left++; }
    }
    expect(left).toBe(0); expect(idle).toBeGreaterThan(0); expect(idle).toBeLessThan(n/2);
  });
  it('光点落在靠前的竖直面上，视线朝外时没有落点', () => {
    const q = lureSpot({ o:[0.3,1.2,HZ], d:[0.1,-0.2,-0.97] }); expect(q?.[2]).toBeGreaterThan(0); expect(q?.[2]).toBeLessThan(HZ); expect(q?.[1]).toBeLessThan(1.2);
    expect(lureSpot({ o:[0,WY,HZ], d:[0,0,1] })).toBe(null);
  });
});

describe('声音', () => {
  const sr = 16000, peak = c => c.reduce((m,v)=>Math.max(m,Math.abs(v)), 0);
  it('水声首尾相接听不出接缝，左右不同，不爆音', () => {
    for(const air of [false,true]){
      const [l,r] = waterLoop({ sr, sec:6, seed:7, air }); let step = 0; for(let i=1;i<l.length;i++) step = Math.max(step, Math.abs(l[i]-l[i-1]));
      expect(Math.abs(l[0]-l[l.length-1])).toBeLessThan(step); expect(peak(l)).toBeGreaterThan(0.02); expect(peak(l)).toBeLessThan(0.9); expect(l.some((v,i)=>v!==r[i])).toBe(true); expect(l.every(Number.isFinite)).toBe(true);
    }
  });
  it('短音从零开始、收到零，不咔嗒', () => {
    for(const clip of [sipClip,knockClip,plopClip]) for(let seed=1;seed<4;seed++) for(const c of clip(sr,seed)){
      expect(Math.abs(c[c.length-1])).toBeLessThan(0.003); expect(peak(c)).toBeGreaterThan(0.01); expect(peak(c)).toBeLessThan(1);
    }
  });
});

describe('拍照', () => {
  it('文件名能存进 Windows；不够 4K 的补到 4K，不超过显卡上限', () => {
    expect(photoName('珊瑚礁', new Date(2026,0,5,3,7,9))).toBe('珊瑚礁 2026-01-05 03.07.09.png');
    expect(photoScale(1920,1080,16384)).toBe(2); expect(photoScale(5120,2880,16384)).toBe(1); expect(photoScale(1920,1080,2160)).toBeCloseTo(1.125); expect(photoScale(1000,3000,8192)*3000).toBeLessThanOrEqual(8192);
  });
});
