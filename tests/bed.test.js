import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { BED, bedHeight, concentrateGrid, createBed } from '../src/scene/bed.js';
import { contactFeet, createGravel } from '../src/scenes/bed-contact.js';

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

  it('拱木随旋转使用两个落脚点，拱下保留通道',()=>{
    const [left,right]=contactFeet({...stone,type:'wood',rot:Math.PI/2,s:0.8});
    expect(left.z).toBeCloseTo(0.74*0.8);
    expect(right.z).toBeCloseTo(-0.76*0.8);
    expect(left.stone || right.stone).toBe(false);
  });

  it('实例碎石单批、可重现，贴边石块的碎石不越过玻璃',()=>{
    const group=new THREE.Group(), scatter=createGravel(group);
    const feet=contactFeet({...stone,x:2,z:0.64}), box={x:2.26,z:0.86};
    scatter(feet,[0x999999],box,false);
    const mesh=group.children[0], a=mesh.instanceMatrix.array.slice();
    expect(mesh.isInstancedMesh).toBe(true);
    expect(mesh.count).toBeGreaterThan(56);
    for(let i=0;i<mesh.count;i++){
      const m=new THREE.Matrix4().fromArray(a,i*16);
      const r=m.getMaxScaleOnAxis();
      expect(Math.abs(m.elements[12])+r).toBeLessThan(box.x);
      expect(Math.abs(m.elements[14])+r).toBeLessThan(box.z);
    }
    scatter(feet,[0x999999],box,false);
    expect(mesh.instanceMatrix.array.every((v,i)=>v===a[i])).toBe(true);
    expect(group.children).toHaveLength(1);
  });
});
