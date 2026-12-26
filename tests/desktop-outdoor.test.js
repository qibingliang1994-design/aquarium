// 大户外池塘：一圈压岸石围着的池子，后岸半岛上有松、枫、石灯。尺寸在模块载入时按地址定，所以先放好地址再导入
import { describe, expect, it, vi } from 'vitest';
vi.hoisted(()=>vi.stubGlobal('location', { search:'?scene=outdoor' }));
import { SphereGeometry } from 'three';
import { WY } from '../desktop/src/dims.js';
import { sceneAssets } from '../desktop/src/library.js';
import { curbOf, rim } from '../desktop/src/nature/garden.js';
import { createTerrain } from '../desktop/src/terrain.js';
import def from '../desktop/src/scenes/outdoor.js';

const t = createTerrain(def), { edge, curb, garden } = def.land;
const lib = { models:{ [curb.a]:{ lods:[], geos:[new SphereGeometry(1,16,10)] } } };

describe('池子', () => {
  it('石头落地、编号不重，资产能归类；庭院里的东西都在岸上，不压着岸石', () => {
    for(const r of def.rocks) expect(t.itemY(r), r.id).toBeLessThan(t.bedY(r.x,r.z)); expect(new Set(def.rocks.map(r=>r.id)).size).toBe(def.rocks.length); expect(sceneAssets(def).models).toContain(curb.a);
    for(const l of Object.values(garden)) for(const o of l) expect(edge(o.x,o.z), `${o.x},${o.z}`).toBeGreaterThan(0.8);
  });
});

describe('压岸石', () => {
  it('除了留出的草坡，一块挨一块不漏大缝；大小成组，叠上去的第二层退在岸上', () => {
    const { by } = curbOf({ def, lib, terrain:t }), all = by.flat(), l = all.filter((/** @type {any} */ o)=>o.d===0), P = rim(edge, curb.off, [0,0]); expect(l.length).toBeGreaterThan(30);
    const upper = all.filter((/** @type {any} */ o)=>o.d>0); expect(upper.length).toBeGreaterThan(5); for(const o of upper){ expect(edge(o.x,o.z)).toBeGreaterThan(0.1); expect(edge(o.x,o.z)).toBeLessThan(1.1); expect(o.y+o.s[1]).toBeGreaterThan(WY+0.3); }
    const long = l.map((/** @type {any} */ o)=>o.s[0]).sort((/** @type {number} */ a, /** @type {number} */ b)=>a-b); expect(long[Math.floor(long.length*0.9)]).toBeGreaterThan(long[Math.floor(long.length*0.2)]*2.5); for(const o of all) expect(curb.skip(o.x,o.z) && edge(o.x,o.z)<0.3, `${o.x},${o.z}`).toBe(false);
    for(const o of l){ expect(Math.abs(edge(o.x,o.z))).toBeLessThan(0.55); expect(o.y).toBeLessThan(WY); expect(o.y+o.s[1]).toBeGreaterThan(o.s[0]<0.62 ? WY-0.45 : WY+0.1); }
    let bare = 0; for(const [x,z] of P) if(!curb.skip(x,z) && !l.some((/** @type {any} */ o)=>Math.hypot(o.x-x,o.z-z)<o.s[0]*0.62)) bare++; expect(bare/P.length).toBeLessThan(0.08);
    const again = curbOf({ def, lib, terrain:t }).by.flat(); expect(again.map((/** @type {any} */ o)=>o.x)).toEqual(all.map((/** @type {any} */ o)=>o.x));
  });
});
