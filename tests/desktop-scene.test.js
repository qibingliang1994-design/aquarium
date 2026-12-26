import { describe, it, expect } from 'vitest';
import { BoxGeometry, Matrix4, Texture, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildAquascape } from '../desktop/src/aquascape.js';
import { createField, nested, prepareSync, withClearance } from '../desktop/src/fish/field.js';
import { fitSpheres } from '../desktop/src/fish/sdf.js';
import { buildOccupancy } from '../desktop/src/build/occupancy.js';
import { voxelize, fillBelow, GRID, gridIndex } from '../desktop/src/voxelize.js';
import { loadScene } from '../desktop/src/scenes/index.js';
import { createTerrain } from '../desktop/src/terrain.js';
import { sceneAssets } from '../desktop/src/library.js';
import { waveSet } from '../desktop/src/waves.js';
import { HW, HD, HX, HZ, WY } from '../desktop/src/dims.js';

const I = [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];

describe('桌面端体素化', () => {
  it('小丑鱼能进海葵的真实空隙，但不能穿过触手或口盘', ()=>{
    // 低模封住缺口，高模留下约两条鱼宽的缝。两种鱼看到的实体触手必须相同。
    const stalk = x=>new BoxGeometry(.06,.4,.12,1,4,1).translate(x,.2,0);
    const full = mergeGeometries([stalk(-.12),stalk(.12),new BoxGeometry(.3,.08,.12).translate(0,.04,0)]);
    const host = { geos:[full], lods:[new BoxGeometry(.3,.4,.12)], alb:new Texture(), nor:new Texture(), orm:new Texture(), mean:{ rgb:[.3,.3,.3] } };
    const soil = { a:'dirt', tint:[1,1,1] }, def = { seed:7, bed:{ soil, sand:soil, path:()=>0, height:()=>.3 },
      backdrop:{ kind:'film', top:[0,0,0], bottom:[0,0,0] }, corals:[{ a:'coral_anemone', x:0, y:.6, z:0, s:1 }] };
    const tank = buildAquascape(def,{ models:{coral_anemone:host}, surfaces:{dirt:host} },null,def,()=>({}));
    const parts = tank.voxParts(), rock = { ...parts[0], matrix:new Matrix4().makeTranslation(1,.6,0).toArray(), nest:false };
    const field = createField({x:HX,y:WY,z:HZ},()=>0), install = list=>field.set(list,(x,y,z,r)=>({c:new Vector3(x,y,z),r}));
    for(const vox of [[...parts,rock],parts]){
      const solids = withClearance(tank.solids(),voxelize(vox));
      prepareSync(solids); install(solids);
      expect(field.dist(0,.99,0)).toBeLessThan(0);
      install(nested(solids));
      expect(field.dist(.12,.95,0)).toBeLessThan(0);
      expect(field.dist(0,.64,0)).toBeLessThan(0);
      expect(field.dist(0,.99,0)).toBeGreaterThan(.04);
      if(vox.includes(rock)) expect(field.dist(1,.99,0)).toBeLessThan(0);
    }
    // 放大三倍后，触手顶端能随水流横移约 0.022。摆动经过的位置也要挡住鱼体。
    tank.edit('coral-0',{ s:3 },{ live:true });
    const moving = tank.solids();
    prepareSync(moving); install(moving);
    expect(field.dist(.47,1.78,0)).toBeLessThan(0);
    expect(field.dist(0,1.78,0)).toBeGreaterThan(.1);
  });
  it('鱼群感知水草的实际高度，能从悬叶下穿过，移除后原处不再挡路', ()=>{
    const leaf = { position:[-0.4,1,-0.4, 0.4,1,-0.4, 0,1,0.4], index:null, matrix:I, albedo:[0.1,0.3,0.1], leaf:true };
    const field = createField({x:HX,y:WY,z:HZ},()=>0);
    const install = parts=>{
      const solids = withClearance([],voxelize(parts));
      prepareSync(solids); field.set(solids,(x,y,z,r)=>({ c:new Vector3(x,y,z), r }));
      return solids[0]?.sdf;
    };
    install([leaf]);
    // 避障和入缸沿用 FishSim 对障碍球的感知，先绕开草丛，避免夹进石缝再硬推。
    expect(field.spheres.some(({c,r})=>c.distanceTo(new Vector3(0,1,0))<r+0.12)).toBe(true);
    expect(field.dist(0,1,0)).toBeLessThan(0);
    expect(field.dist(0,0.7,0)).toBeGreaterThan(0.15);
    expect(field.dist(0,1.3,0)).toBeGreaterThan(0.15);
    const normal = new Vector3();
    field.grad(normal,0,1.1,0);
    expect(normal.y).toBeGreaterThan(0.95);
    // 静态叶尖到不了右侧这一点，顶端摆动 0.12 后会扫到。叶下的鱼仍能通过。
    const tip = { ...leaf, position:[0,1,0, 0.01,1,0, 0,1,0.01] };
    install([tip]);
    expect(field.dist(0.11,1,0)).toBeGreaterThan(0);
    install([{ ...tip, sway:0.12 }]);
    expect(field.dist(0.11,1,0)).toBeLessThan(0);
    expect(field.dist(0.11,0.7,0)).toBeGreaterThan(0.15);
    // 一整片靠玻璃的草墙，薄缝能塞下鱼心，却没有转身空间。不能把整列封到水面。
    const x = HX-0.23;
    install([{ ...leaf, position:[x,0.4,-0.6, x,1.6,-0.6, x,1,0.6] }]);
    expect(field.dist(HX-0.09,1,0)).toBeLessThan(0);
    expect(field.dist(HX-0.09,1.76,0)).toBeGreaterThan(0.10);
    // 木墙和叶墙之间的夹缝也需要留出转身空间，宽通道保持畅通。
    const wall = (x, solid) => ({ ...leaf, solid, leaf:!solid, position:[x,0.25,-0.8, x,1.75,-0.8, x,1,0.8] });
    const gap = install([wall(-0.16,true), wall(0.16,false)]);
    // 离散深度分桶必须与连续距离的稳定排序同序，否则相同场景也会分出不同的鱼群轨迹。
    expect(gap.spheres).toEqual(fitSpheres(gap,null,null,0.06));
    expect(field.dist(0,1,0)).toBeLessThan(0);
    install([wall(-0.4,true), wall(0.4,false)]);
    expect(field.dist(0,1,0)).toBeGreaterThan(0.2);
    install([{ ...leaf, leaf:false, emit:1 }]);
    expect(field.count).toBe(0);
    expect(field.spheres).toHaveLength(0);
  });
  it('大三角形不漏格，法线与反照率正确，叶片只给部分遮挡', () => {
    const position=[-1,1,-0.5, 1,1,-0.5, 1,1,0.5, -1,1,-0.5, 1,1,0.5, -1,1,0.5];
    const { A, N }=voxelize([{ position, index:null, matrix:I, albedo:[0.5,0.2,0.1] }]);
    const j=Math.floor(1/GRID.cell); let holes=0;
    for(let x=-0.95;x<0.95;x+=GRID.cell) for(let z=-0.45;z<0.45;z+=GRID.cell){
      const o=gridIndex(Math.floor((x+HW)/GRID.cell), j, Math.floor((z+HD)/GRID.cell))*4;
      if(A[o+3]<0.5) holes++; else { expect(A[o]).toBeCloseTo(0.5,4); expect(Math.abs(N[o+1])).toBeCloseTo(1,4); }
    }
    expect(holes).toBe(0);
    const leaf=voxelize([{ position, index:null, matrix:I, albedo:[0.1,0.3,0.1], coverage:0.5, leaf:true }]).A;
    const o=gridIndex(Math.floor(HW/GRID.cell), j, Math.floor(HD/GRID.cell))*4;
    expect(leaf[o+3]).toBeGreaterThan(0.1); expect(leaf[o+3]).toBeLessThan(0.6);
  });
  it('底床以下填实', () => {
    const v=voxelize([]); fillBelow(v, ()=>0.3, [0.1,0.1,0.1]);
    expect(v.A[gridIndex(60,2,20)*4+3]).toBe(1); expect(v.A[gridIndex(60,20,20)*4+3]).toBe(0);
  });
});

// 分别抽查礁石、坡地和池塘。自然水域由各自的地形用例覆盖。
describe.each(await Promise.all(['reef', 'donha', 'pond'].map(loadScene)))('桌面端场景数据 $id', def => {
  const t=createTerrain(def);
  it('底床在水下且不穿底，落地石头都埋进砂里', () => {
    for(let x=-HX;x<=HX;x+=0.05) for(let z=-HZ;z<=HZ;z+=0.05){ const h=t.bedY(x,z); expect(h).toBeGreaterThan(0.05); expect(h).toBeLessThan(WY*0.75); }
    for(const r of def.rocks) if(r.y==null && !r.on) expect(t.itemY(r)).toBeLessThan(t.bedY(r.x,r.z)-0.02);
  });
  // 礁缸同时有大石、叠石和珊瑚，用它核对堆沙与物件边界。
  if (def.id !== 'reef') return;
  it('大石脚外一圈有堆沙', () => {
    const large = def.rocks.filter(r=>r.r>0.25);
    expect(large.length).toBeGreaterThan(0);
    for(const r of large){
      let near=0, far=0; for(let a=0;a<6.28;a+=0.2){ const at=k=>t.bedY(r.x+Math.cos(a)*r.r*k, r.z+Math.sin(a)*r.r*k*0.89)-t.base(r.x+Math.cos(a)*r.r*k, r.z+Math.sin(a)*r.r*k*0.89); near+=at(0.95); far+=at(1.5); }
      expect(near).toBeGreaterThan(far);
    }
  });
  it('坐标都在玻璃内，物种已登记，引用的资产能归类', () => {
    for(const o of [...def.rocks, ...(def.props??[]), ...(def.corals??[])]){ expect(Math.abs(o.x)).toBeLessThan(HX); expect(Math.abs(o.z)).toBeLessThan(HZ); }
    for(const g of def.grass??[]) expect(g.h).toBeLessThan(WY);
    expect(() => sceneAssets(def)).not.toThrow(); expect(def.water.sigma[0]).toBeGreaterThan(0);
  });
});

describe('桌面端器物脚边的砂堆', () => {
  const bed={ path:()=>1, height:()=>0.2 }, at=o=>createTerrain(/** @type {any} */ ({ bed, rocks:[], props:[{ a:'prop_x', s:1, ...o }] }));
  const lift=(o,x,z)=>at({ ...o, skirt:[[0.5,0,0.1,0.1,0.04]] }).bedY(x,z)-at(o).bedY(x,z);
  it('只抬高脚边，跟着器物平移和转向', () => {
    expect(lift({ x:0, z:0 }, 0.5, 0)).toBeGreaterThan(0.025); expect(lift({ x:0, z:0 }, 0, 0)).toBeCloseTo(0,6);
    expect(lift({ x:0.3, z:0.1 }, 0.8, 0.1)).toBeGreaterThan(0.025);
    const m=new Matrix4().makeRotationY(0.7), p=new Vector3(0.5,0,0).applyMatrix4(m); expect(lift({ x:0, z:0, rot:[0,0.7,0] }, p.x, p.z)).toBeGreaterThan(0.025);   // 与物件矩阵同一转向
  });
});

describe('桌面端占位图', () => {
  it('柱体内算压住，外面不算，悬空件底下留空', () => {
    const g=new BoxGeometry(0.4,0.3,0.4), box=y=>buildOccupancy([{ geometry:g, matrixWorld:new Matrix4().makeTranslation(0,y,0) }]), a=box(0.2), b=box(0.8);
    expect(a.inside(0,0.2,0)).toBe(true); expect(a.inside(0.5,0.2,0)).toBe(false); expect(b.bottom(0,0)).toBeGreaterThan(0.6);
  });
});

describe('桌面端水面波谱', () => {
  const W=waveSet();
  it('斜率均方根归一，波向覆盖四个象限', () => {
    expect(Math.sqrt(W.reduce((s,o)=>s+(o.a*Math.hypot(o.kx,o.kz))**2/2,0))).toBeCloseTo(0.092,6);
    expect(new Set(W.map(o=>`${Math.sign(o.kx)}${Math.sign(o.kz)}`)).size).toBe(4);
  });
  it('T5.1：一片水面的法线序列 3 秒内没有循环点', () => {
    const n=180, pts=Array.from({length:24},(_,i)=>[((i*0.618)%1-0.5)*2*HW, ((i*0.414)%1-0.5)*2*HD]);
    const frame=i=>pts.flatMap(([x,z])=>{ let gx=0,gz=0; for(const o of W){ const c=o.a*Math.cos(o.kx*x+o.kz*z-o.w*i/60+o.p); gx+=o.kx*c; gz+=o.kz*c; } return [gx,gz]; });
    const f=Array.from({length:n},(_,i)=>frame(i)), sim=(a,b)=>{ let s=0,p=0,q=0; a.forEach((v,i)=>{ s+=v*b[i]; p+=v*v; q+=b[i]**2; }); return s/Math.sqrt(p*q); };
    let peak=-1; for(let i=0;i<n;i++) for(let j=i+20;j<n;j++) peak=Math.max(peak,sim(f[i],f[j]));
    expect(peak).toBeLessThan(0.75);
  });
});

describe('桌面端荧光体素', () => {
  const quad=(z,o)=>({ position:[-1,0.5,z, 1,0.5,z, 1,1.5,z, -1,0.5,z, 1,1.5,z, -1,1.5,z], index:null, matrix:I, albedo:[0.3,0.2,0.1], ...o }), at=z=>gridIndex(GRID.x/2, Math.floor(1/GRID.cell), Math.floor((z+HD)/GRID.cell))*4;
  it('没有荧光件时 F 为 null；加了荧光件，A、N 逐位不变，只有珊瑚所在体素有发射色', () => {
    const a=voxelize([quad(0.2),quad(-0.3)]), b=voxelize([quad(0.2,{ fluor:[0.1,0.3,0.2] }),quad(-0.3)]); expect(a.F).toBeNull(); const same=(p,q)=>Buffer.from(p.buffer).equals(Buffer.from(q.buffer)); expect(same(b.A,a.A)).toBe(true); expect(same(b.N,a.N)).toBe(true);   // 整块比字节：toEqual 逐元素比几百万项要好几秒
    expect([...b.F.slice(at(0.2),at(0.2)+3)].map(v=>+v.toFixed(5))).toEqual([0.1,0.3,0.2]); expect(b.F[at(-0.3)+1]).toBe(0);
  });
  it('同一体素里按面积平均，床下清零', () => {
    const v=voxelize([quad(0.2,{ fluor:[0.2,0.4,0] }),quad(0.2)]); expect(v.F[at(0.2)+1]).toBeCloseTo(0.2,4);
    fillBelow(v, ()=>1.2, [0.5,0.5,0.5]); expect(v.F[at(0.2)+1]).toBe(0); expect(v.A[at(0.2)+3]).toBe(1);
  });
  it('再发射不超过吸收的蓝光', async () => {
    const { emission }=await import('../desktop/src/gi.js'), e=emission({ A:[0,0,0.4,1, 0,0,0.1,1], F:new Float32Array([0.9,0.9,0.9,0, 0.01,0.05,0.02,0]) });
    expect(e[0]+e[1]+e[2]).toBeCloseTo(0.6,4); expect(e[5]).toBeCloseTo(0.11,4); expect(emission({ A:new Float32Array(8), F:null }).every(x=>x===0)).toBe(true);
  });
});
