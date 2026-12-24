// 大户外池塘：一圈压岸石围着的池子，后岸半岛上有松、枫、石灯。尺寸在模块载入时按地址定，所以先放好地址再导入
import { describe, expect, it, vi } from 'vitest';
vi.hoisted(()=>vi.stubGlobal('location', { search:'?scene=outdoor' }));
import { SphereGeometry } from 'three';
import { HX, HZ, OPEN, WY } from '../desktop/src/dims.js';
import { sceneAssets } from '../desktop/src/library.js';
import { curbOf, lanternShape, mapleFrame, pineFrame, rim } from '../desktop/src/nature/garden.js';
import { createTerrain } from '../desktop/src/terrain.js';
import { makeRng } from '../src/systems/random.js';
import def from '../desktop/src/scenes/outdoor.js';

const t = createTerrain(def), { edge, curb, garden } = def.land, depth = (/** @type {number} */ x, /** @type {number} */ z) => WY-t.bedY(x,z);
const lib = { models:{ [curb.a]:{ lods:[], geos:[new SphereGeometry(1,16,10)] } } };

describe('池子', () => {
  it('六米来长一整口，水体边界整圈在岸上；鱼的站点都在深水里', () => {
    expect(OPEN).toBe(true); let x0 = 9, x1 = -9; for(let x=-HX;x<HX;x+=0.1) for(let z=-HZ;z<HZ;z+=0.2) if(depth(x,z)>0){ x0 = Math.min(x0,x); x1 = Math.max(x1,x); } expect((x1-x0)*0.26).toBeGreaterThan(5.6);
    for(let a=0;a<1;a+=0.005) for(const [x,z] of [[(a*2-1)*HX,-HZ],[(a*2-1)*HX,HZ],[-HX,(a*2-1)*HZ],[HX,(a*2-1)*HZ]]) expect(edge(x,z)).toBeGreaterThan(0);
    for(const [x,z] of def.swim.tour) expect(depth(x,z), `${x},${z}`).toBeGreaterThan(1.1);
  });
  it('石头落地、编号不重，资产能归类；庭院里的东西都在岸上，不压着岸石', () => {
    for(const r of def.rocks) expect(t.itemY(r), r.id).toBeLessThan(t.bedY(r.x,r.z)); expect(new Set(def.rocks.map(r=>r.id)).size).toBe(def.rocks.length); expect(sceneAssets(def).models).toContain(curb.a);
    for(const l of Object.values(garden)) for(const o of l) expect(edge(o.x,o.z), `${o.x},${o.z}`).toBeGreaterThan(0.8);
  });
});

describe('压岸石', () => {
  it('沿岸线走一圈回到起点，离岸线处处一样远', () => {
    const P = rim(edge, 0.12, [0,0]); expect(P.length).toBeGreaterThan(600); expect(P.length).toBeLessThan(3999); const [a,b] = [P[0], P[P.length-1]]; expect(Math.hypot(a[0]-b[0], a[1]-b[1])).toBeLessThan(0.1);
    for(const [x,z] of P) expect(Math.abs(edge(x,z)-0.12), `${x},${z}`).toBeLessThan(0.30);
  });
  it('除了留出的草坡，一块挨一块不漏大缝；大小成组，叠上去的第二层退在岸上', () => {
    const { by } = curbOf({ def, lib, terrain:t }), all = by.flat(), l = all.filter((/** @type {any} */ o)=>o.d===0), P = rim(edge, curb.off, [0,0]); expect(l.length).toBeGreaterThan(30);
    const upper = all.filter((/** @type {any} */ o)=>o.d>0); expect(upper.length).toBeGreaterThan(5); for(const o of upper){ expect(edge(o.x,o.z)).toBeGreaterThan(0.1); expect(edge(o.x,o.z)).toBeLessThan(1.1); expect(o.y+o.s[1]).toBeGreaterThan(WY+0.3); }
    const long = l.map((/** @type {any} */ o)=>o.s[0]).sort((/** @type {number} */ a, /** @type {number} */ b)=>a-b); expect(long[Math.floor(long.length*0.9)]).toBeGreaterThan(long[Math.floor(long.length*0.2)]*2.5); for(const o of all) expect(curb.skip(o.x,o.z) && edge(o.x,o.z)<0.3, `${o.x},${o.z}`).toBe(false);
    for(const o of l){ expect(Math.abs(edge(o.x,o.z))).toBeLessThan(0.55); expect(o.y).toBeLessThan(WY); expect(o.y+o.s[1]).toBeGreaterThan(o.s[0]<0.62 ? WY-0.45 : WY+0.1); }
    let bare = 0; for(const [x,z] of P) if(!curb.skip(x,z) && !l.some((/** @type {any} */ o)=>Math.hypot(o.x-x,o.z-z)<o.s[0]*0.62)) bare++; expect(bare/P.length).toBeLessThan(0.08);
    const again = curbOf({ def, lib, terrain:t }).by.flat(); expect(again.map((/** @type {any} */ o)=>o.x)).toEqual(all.map((/** @type {any} */ o)=>o.x));
  });
});

describe('树和石灯', () => {
  const sound = (/** @type {any} */ g) => { for(const k of ['position','normal']) for(const v of g.attributes[k].array) if(!Number.isFinite(v)) return false; return true; };
  it('松和枫：根在地面，长到给定的高矮，叶簇都挂在树冠里', () => {
    for(const [f,h] of /** @type {[any,number][]} */ ([[pineFrame(makeRng(3), 4.5, -0.3), 4.5], [mapleFrame(makeRng(5), 5.6), 5.6]])){
      f.wood.computeBoundingBox(); const b = f.wood.boundingBox; expect(sound(f.wood)).toBe(true); expect(b.min.y).toBeGreaterThan(-0.3); expect(b.max.y).toBeGreaterThan(h*0.65); expect(b.max.y).toBeLessThan(h*1.25); expect(f.tufts.length).toBeGreaterThan(200);
      for(const q of f.tufts){ expect(q.p.y).toBeGreaterThan(h*0.15); expect(q.p.y).toBeLessThan(h*1.3); expect(Math.hypot(q.p.x,q.p.z)).toBeLessThan(h); }
    }
  });
  it('石灯：高约 1，笠比台宽，面都朝外', () => {
    const g = lanternShape(), p = g.attributes.position, n = g.attributes.normal; expect(sound(g)).toBe(true); expect(g.boundingBox.max.y).toBeCloseTo(1.015, 1); expect(g.boundingBox.min.y).toBeGreaterThan(-0.12);
    const wide = (/** @type {number} */ a, /** @type {number} */ b) => { let r = 0; for(let i=0;i<p.count;i++) if(p.getY(i)>a && p.getY(i)<b) r = Math.max(r, Math.hypot(p.getX(i),p.getZ(i))); return r; }; expect(wide(0.68,0.80)).toBeGreaterThan(wide(0.38,0.44)*1.25);
    let out = 0, m = 0; for(let i=0;i<p.count;i++){ const r = Math.hypot(p.getX(i),p.getZ(i)); if(p.getY(i)<0.68 || r<0.40) continue; m++; if(n.getX(i)*p.getX(i)+n.getZ(i)*p.getZ(i)+Math.abs(n.getY(i))*0.2>0) out++; } expect(out/m).toBeGreaterThan(0.95);
  });
});
