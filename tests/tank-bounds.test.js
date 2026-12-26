import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { boundsFor, DEFAULT_BOUNDS } from '../src/scenes/tank-bounds.js';
import { pondD, edgePoint, terrainHeight, POND_RX, POND_RZ, rOf } from '../src/scene/pond-shape.js';
import { createFishGrid } from '../src/entities/fish/steering.js';

describe('大户外池塘边界内接在岸线内', () => {
  const b = boundsFor('outdoor');

  it('岸上摆放范围盖过水面，默认缸岸线等于摆放框', () => {
    expect(DEFAULT_BOUNDS.shore).toEqual(DEFAULT_BOUNDS.place);
    expect(boundsFor('classic').shore).toEqual(boundsFor('classic').place);
    expect(b.shore.x).toBeGreaterThan(12);
    expect(b.shore.x).toBeGreaterThan(b.place.x);
    expect(b.shore.z).toBeGreaterThan(b.place.z);
  });

  it('大网格能查到默认缸网格装不下的邻居', () => {
    const grid = createFishGrid(0.7, b.grid);
    const A = new THREE.Vector3(4.2, 1, 2.4), B = new THREE.Vector3(4.5, 1, 2.5);
    const school = { id:'t' };
    grid.insert(school, 0, A);
    grid.insert(school, 1, B);
    let seen = 0;
    grid.forNeighbors(A, 0.8, () => { seen++; });
    expect(seen).toBe(2);
  });
});

describe('池塘轮廓', () => {
  it('名义尺度约 17×12，岸线 pondD≈1，中心是深碗', () => {
    expect(POND_RX*2).toBeCloseTo(17, 5);
    expect(POND_RZ*2).toBeCloseTo(12, 5);
    expect(pondD(0, 0)).toBe(0);
    expect(rOf(0)).toBeGreaterThan(0.8);
    for(let i=0;i<8;i++){
      const a = i/8*Math.PI*2;
      const [x, z] = edgePoint(a, 1);
      expect(pondD(x, z)).toBeCloseTo(1, 5);
    }
    expect(terrainHeight(0, 0)).toBeLessThan(-1.5);
    const [ex, ez] = edgePoint(0.4, 1);
    expect(terrainHeight(ex, ez)).toBeCloseTo(-0.22, 1);
  });
});
