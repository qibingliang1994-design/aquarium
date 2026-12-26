import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BED, bedHeight, concentrateGrid, createBed } from '../src/scene/bed.js';
import { contactFeet } from '../src/scenes/bed-contact.js';

function surface(kind){
  const geo=new THREE.PlaneGeometry(4.526,1.726,BED.cols,BED.rows).rotateX(-Math.PI/2);
  const p=geo.attributes.position;
  for(let i=0;i<p.count;i++) p.setY(i,bedHeight(kind,p.getX(i),p.getZ(i)));
  return { geo, ...createBed(geo,kind) };
}

describe('底床轮廓',()=>{
  it('加密后四边不动，非均匀网格的两个三角面均与射线求交一致',()=>{
    const g=new THREE.PlaneGeometry(20,17,50,38).rotateX(-Math.PI/2).translate(0,0,1.5);
    const p=g.attributes.position;
    concentrateGrid(g,0.39);
    expect([p.getZ(0),p.getZ(p.count-1)]).toEqual([-7,10]);
    for(let i=0;i<p.count;i++) p.setY(i,bedHeight('stream',p.getX(i),p.getZ(i)));
    const bed=createBed(g,'stream'), mesh=new THREE.Mesh(g);
    for(const [x,z] of [[-1.73,0.47],[0.1,-0.02],[0.035,0.01],[2.07,-0.55],[8,7.8]]){
      const ray=new THREE.Raycaster(new THREE.Vector3(x,3,z),new THREE.Vector3(0,-1,0));
      expect(bed.sample(x,z)).toBeCloseTo(ray.intersectObject(mesh)[0].point.y,6);
    }
    expect(bed.sample(99,99)).toBeCloseTo(p.getY(p.count-1));
  });
});

describe('造景接地',()=>{
  const stone={type:'liveRock',x:0,z:0,s:1,rot:0,seed:35};
  it('沙窝、堆砂和遮蔽在移动或移除时可逆，重叠限幅且法线始终有效',()=>{
    const b=surface('reef'), p=b.geo.attributes.position, mask=b.geo.attributes.aBed;
    const base=p.array.slice(), y=b.sample(0,0), edge=b.sample(0.31,0);
    const feet=contactFeet(stone);
    expect(b.sculpt(feet)).toBe(true);
    expect(b.sculpt(feet)).toBe(false);
    expect(b.sample(0,0)).toBeLessThan(y-0.02);
    expect(b.sample(0.31,0)).toBeGreaterThan(edge);
    expect(mask.getZ((p.count-1)/2)).toBe(1);
    b.sculpt(Array(8).fill(feet[0]));
    expect(y-b.sample(0,0)).toBeLessThanOrEqual(0.058001);
    expect(b.geo.attributes.normal.array.every(Number.isFinite)).toBe(true);
    b.sculpt(contactFeet({...stone,x:1.1}));
    expect(b.sample(0,0)).toBe(y);
    expect(mask.getZ((p.count-1)/2)).toBe(0);
    b.sculpt([]);
    expect(p.array.every((v,i)=>v===base[i])).toBe(true);
  });
});
