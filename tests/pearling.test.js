import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { createPearling } from '../src/systems/pearling.js';

describe('草尖气泡线', () => {
  const make = () => createPearling({ parent: new THREE.Group(), material: new THREE.MeshBasicMaterial(), waterY: 1.84 });
  const alive = p => { let n = 0; const m = new THREE.Matrix4(); for (let i = 0; i < p.mesh.count; i++) { p.mesh.getMatrixAt(i, m); if (m.elements[0] > 0) n++; } return n; };
  const run = (p, sec, light) => { for (let t = 0; t < sec; t += 0.05) p.update(0.05, t, light); };
  it('白天冒泡、夜里不冒，越过水面即消失，清空后归零', () => {
    const day = make(), night = make(), at = () => [new THREE.Vector3(0, 0.6, 0), new THREE.Vector3(1, 0.4, 0.1)];
    day.setSpots(at()); night.setSpots(at());
    run(day, 6, 1); run(night, 6, 0);
    expect(alive(day)).toBeGreaterThan(5);
    expect(alive(night)).toBe(0);
    const m = new THREE.Matrix4();
    for (let i = 0; i < day.mesh.count; i++) { day.mesh.getMatrixAt(i, m); expect(m.elements[13]).toBeLessThan(1.84); }
    day.reset(); expect(alive(day)).toBe(0);
  });
  it('没有出泡点也能更新', () => { const p = make(); p.setSpots([]); run(p, 1, 1); expect(alive(p)).toBe(0); });
});
