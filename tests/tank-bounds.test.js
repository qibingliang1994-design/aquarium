import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { boundsFor } from '../src/scenes/tank-bounds.js';
import { createFishGrid } from '../src/entities/fish/steering.js';

describe('大户外池塘的鱼群网格', () => {
  const b = boundsFor('outdoor');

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
