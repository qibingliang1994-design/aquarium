import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { threadState, stepThread } from '../src/entities/fish/habits.js';

const seq = () => { let s = 11; return () => ((s = (s * 16807) % 2147483647) / 2147483647); };
const hole = (o = {}) => ({ c: new THREE.Vector3(0, 0.5, 0), n: new THREE.Vector3(0, 0, 1), w: 0.5, h: 0.4, len: 0.27, ...o });
const O = { H: 0.12, speed: 0.4, floor: 0.4, lim: { x: 1.9, z: 0.72 } };
/** 简化积分，返回各帧位置 */
function run(T, p, list, sec, { calm = () => true, o = O } = {}) {
  const rng = seq(), v = new THREE.Vector3(0.1, 0, 0), acc = new THREE.Vector3(), path = [];
  for (let t = 0; t < sec; t += 1 / 60) {
    if (stepThread(T, p, v, acc, 1 / 60, list, o, calm(t), rng)) { v.addScaledVector(acc, 1 / 60); p.addScaledVector(v, 1 / 60); }
    path.push({ mode: T.mode, p: p.clone() });
  }
  return path;
}

describe('钻洞', () => {
  for (const side of [1, -1]) it(`从${side > 0 ? '前' : '后'}侧进、对侧出，穿行时始终在净空内`, () => {
    const T = { t: 0.01, mode: 0, side: 1, at: null }, p = new THREE.Vector3(0.7, 1.1, side * 0.5), g = hole();
    const path = run(T, p, [g], 12);
    expect(path.some(f => f.mode === 2)).toBe(true);
    expect(T.mode).toBe(0);
    expect(p.z * side).toBeLessThan(-g.len);
    expect(T.t).toBeGreaterThan(40);                          // 歇一两分钟再去
    for (const f of path) if (Math.abs(f.p.z) < g.len * 0.8) {
      expect(Math.abs(f.p.x)).toBeLessThan(g.w / 2 - 0.05);
      expect(f.p.y + O.H / 2).toBeLessThan(g.c.y + g.h / 2);
      expect(f.p.y).toBeGreaterThan(O.floor - 0.02);
    }
  });
  it('体型过大、洞太远、受打扰都不去；途中洞被移走会放弃', () => {
    const start = () => ({ t: 0.01, mode: 0, side: 1, at: null });
    const went = (T, p, list, opt) => run(T, p, list, 4, opt).some(f => f.mode > 0);
    const p = () => new THREE.Vector3(0.5, 1, 0.4);
    expect(went(start(), p(), [hole()], { o: { ...O, H: 0.4 } })).toBe(false);
    expect(went(start(), p(), [hole({ c: new THREE.Vector3(3, 0.5, 0) })])).toBe(false);
    expect(went(start(), p(), [hole()], { calm: () => false })).toBe(false);
    const T = start(), list = [hole()];
    run(T, p(), list, 0.5); expect(T.mode).toBe(1);
    list.length = 0; run(T, p(), list, 0.1); expect(T.mode).toBe(0); expect(T.at).toBeNull();
  });
  it('初始等待错开', () => { const r = seq(), ts = Array.from({ length: 8 }, () => threadState(r).t); expect(new Set(ts).size).toBe(8); expect(Math.min(...ts)).toBeGreaterThan(5); });
});
