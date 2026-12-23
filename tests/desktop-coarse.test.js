import { describe, expect, it } from 'vitest';
import { BufferAttribute, IcosahedronGeometry } from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { coarse } from '../desktop/src/nature/coarse.js';

/** 压扁的石子：上下两面离得近 */
const pebble = () => { const g = mergeVertices(new IcosahedronGeometry(1, 9)); g.scale(1, 0.25, 0.7); g.computeVertexNormals(); return g; };

describe('小石子减面', () => {
  it('减到定额以内，只换索引，外形不塌', () => {
    const g = pebble(), c = coarse(g, 150), n = c.index.count/3; expect(g.index.count/3).toBeGreaterThan(1500);
    expect(n).toBeLessThanOrEqual(150); expect(n).toBeGreaterThan(60); expect(c.attributes.position.array).toEqual(g.attributes.position.array);
    const P = c.attributes.position, used = [...c.index.array], y = used.map(i=>P.getY(i)), x = used.map(i=>P.getX(i));
    expect(Math.max(...y)-Math.min(...y)).toBeGreaterThan(0.5*0.7); expect(Math.max(...x)-Math.min(...x)).toBeGreaterThan(2*0.8);
  });
  it('没有洞：每条边都恰好被两个三角形共用', () => {
    const id = coarse(pebble(), 150).index.array, edge = new Map(); for(let t=0;t<id.length;t+=3) for(const [a,b] of [[0,1],[1,2],[2,0]]){ const k = [id[t+a],id[t+b]].sort((p,q)=>p-q).join(); edge.set(k, (edge.get(k) ?? 0)+1); }
    expect([...edge.values()].filter(v=>v<2).length).toBe(0);
  });
  it('本来就少的原样返回', () => { const g = new IcosahedronGeometry(1, 0); g.setIndex(new BufferAttribute(new Uint16Array(60).map((_,i)=>i),1)); expect(coarse(g, 150)).toBe(g); });
});
