import fs from 'node:fs';
import { expect, it } from 'vitest';
import { BufferAttribute, BufferGeometry } from 'three';
import { photoShape } from '../desktop/src/fish/body.js';
import { createWorld } from '../desktop/src/fish/world.js';
import { speciesOf } from '../desktop/src/fish/species.js';

const file = (id, dir='') => new URL(`../desktop/public/assets/models/${dir}fish_${id}/fish_${id}.gltf`, import.meta.url);

function geometry(id, dir){
  const model = file(id,dir);
  const doc = JSON.parse(fs.readFileSync(model, 'utf8')), bin = fs.readFileSync(new URL(doc.buffers[0].uri, model));
  const mesh = doc.meshes[0].primitives[0];
  function read(i){
    const a = doc.accessors[i], view = doc.bufferViews[a.bufferView];
    const Type = { 5123:Uint16Array, 5125:Uint32Array, 5126:Float32Array }[a.componentType];
    return new Type(bin.buffer, bin.byteOffset + view.byteOffset, a.count * (a.type==='SCALAR' ? 1 : 3));
  }
  const {swim,sl} = doc.nodes[0].extras;
  return {pos:read(mesh.attributes.POSITION), fin:read(mesh.attributes._FIN), piv:read(mesh.attributes._PIV), idx:read(mesh.indices), swim, sl};
}

it('马夫鱼原照的胸鳍窄根对应躯干关节，鳍尖沿鱼身向后展开', ()=>{
  const {photo:p} = JSON.parse(fs.readFileSync(new URL('../desktop/scripts/fish/species/bannerfish.json', import.meta.url),'utf8'));
  const {at,root,tip} = p.fins.pectoral, length = p.tip[0]-p.snout[0];
  const x = p.snout[0] + (0.5-at[0])*length, y = p.snout[1] - at[1]*length;
  const distance = ([u,v])=>Math.hypot(u-x,v-y);
  expect(distance(root)).toBeLessThan(distance(tip));
  expect(tip[0]).toBeGreaterThan(root[0]);
});

it.skipIf(!fs.existsSync(file('panda')))('熊猫鼠前后两对鼻孔的边缘都不跨过头顶中线', ()=>{
  const {photo} = JSON.parse(fs.readFileSync(new URL('../desktop/scripts/fish/species/panda.json', import.meta.url),'utf8'));
  const {pos,fin} = geometry('panda'), [sx,sy] = photo.snout, length = photo.tip[0]-sx;
  expect(photo.mouth.nostril).toHaveLength(2);
  for(const [u,v,r] of photo.mouth.nostril){
    // 与 photo.py 的鼻孔高度图同单位，外唇中心 1.35 倍半径，衰减宽度 0.45。
    let q = Infinity;
    for(let i=0;i<pos.length;i+=3){
      if(fin[i]!==0 || Math.abs(pos[i+2])>0.0001) continue;
      q = Math.min(q,Math.hypot(pos[i]-0.5+(u-sx)/length,1.25*(pos[i+1]-(sy-v)/length))/r);
    }
    expect(q).toBeGreaterThan(1.35+0.45);
    expect(Number.isFinite(q)).toBe(true);
  }
});

for(const id of ['pearl','stiphodon']){
  it.skipIf(!fs.existsSync(file(id)))(`${id} 真模型能完成换气或贴壁，再离开`, ()=>{
    const {pos,fin,swim} = geometry(id), spec = speciesOf(id);
    const g = new BufferGeometry().setAttribute('position',new BufferAttribute(pos,3)).setAttribute('_fin',new BufferAttribute(fin,3));
    const world = createWorld([{ spec, shape:photoShape(g,swim), k:spec.L/swim.length, swim }], { ground:()=>0.2, rngSeed:40 });
    const {sim} = world.schools[0], states = sim.breath ?? sim.cling;
    const active = new Set(), ended = new Set();
    for(let i=1;i<=3600;i++){
      world.step(1/60,i/60);
      for(const c of states){
        if(c.mode===2) active.add(c);
        if(c.mode===0 && active.has(c)) ended.add(c);
      }
    }
    expect(ended.size).toBeGreaterThan(0);
  });
}

it.skipIf(!fs.existsSync(file('koi')))('锦鲤腹中线 UV 在两边分开，顶点仍须重合',()=>{
  const {pos} = geometry('koi');
  const cfg = JSON.parse(fs.readFileSync(new URL('../desktop/scripts/fish/species/koi.json', import.meta.url),'utf8'));
  const [rows,cols] = cfg.mesh ?? [112,60];
  let gap = 0;
  // 吻尖整圈合到一个点，导出时末端的退化面及其唯一顶点被剔除。
  for(let r=1;r<rows+6;r++){
    const i = (r*(cols+1)-1)*3;
    for(let a=i;a<i+3;a++) gap = Math.max(gap,Math.abs(pos[a]-pos[a+3*cols]));
  }
  expect(gap).toBe(0);
});

it.skipIf(!fs.existsSync(file('gold','studio/')))('新版琉金额顶低于半峰高，正面腹宽大于背宽',()=>{
  const {pos,fin,sl} = geometry('gold','studio/');
  let forehead = 0, peak = 0, back = 0, belly = 0;
  for(let i=0;i<pos.length;i+=3){
    if(fin[i]!==0) continue;
    // 以标准体长为单位，在肩腹段取距体轴相同高度的两条水平带。
    const s = (0.5-pos[i])/sl, y = pos[i+1]/sl, w = Math.abs(pos[i+2]);
    if(s<0.28) forehead = Math.max(forehead,y);
    if(s<0.4 || s>0.65) continue;
    peak = Math.max(peak,y);
    if(Math.abs(y-0.2)<0.025) back = Math.max(back,w);
    if(Math.abs(y+0.2)<0.025) belly = Math.max(belly,w);
  }
  expect(forehead).toBeGreaterThan(0);
  expect(forehead).toBeLessThan(peak/2);
  expect(back).toBeGreaterThan(0);
  expect(belly).toBeGreaterThan(back);
});

it.skipIf(!fs.existsSync(file('gold')))('琉金两片尾鳍停游收拢时仍分居尾柄两侧',()=>{
  const {pos,fin,piv} = geometry('gold');
  const count = [0,0];
  let gap = Infinity;
  for(let i=0;i<pos.length;i+=3){
    if(fin[i]!==3) continue;
    const side = Math.sign(-piv[i+1]);
    const yaw = side*fin[i+1], fold = fin[i+2]*0.22;
    const x = Math.cos(fold)*(pos[i]-piv[i])-Math.sin(fold)*(pos[i+1]-piv[i+2]);
    const z = Math.cos(yaw)*(pos[i+2]+piv[i+1])-Math.sin(yaw)*x-piv[i+1];
    gap = Math.min(gap,side*pos[i+2],side*z);
    if(fin[i+1]<0) count[side>0 ? 0 : 1]++;
  }
  expect(count[0]).toBeGreaterThan(0);
  expect(count[1]).toBe(count[0]);
  expect(gap).toBeGreaterThan(0);
});

for(const id of ['chromis','mandarin']){
  it.skipIf(!fs.existsSync(file(id)))(`${id} 的嘴槽不能折回穿过吻端`,()=>{
    const {pos,fin,idx} = geometry(id);
    // 共边两侧的面应按相反顺序经过端点。旧版按法线翻回自穿面，导致相同有向边出现两遍。
    const edges = new Set(), repeated = [];
    for(let t=0;t<idx.length;t+=3) for(let j=0;j<3;j++){
      const a = idx[t+j], b = idx[t+(j+1)%3];
      if(fin[3*a]!==0 || pos[3*a]<0.47) continue;
      const key = a+','+b;
      if(edges.has(key)) repeated.push(key);
      edges.add(key);
    }
    expect(edges.size).toBeGreaterThan(0);
    expect(repeated).toHaveLength(0);
  });
}

it.skipIf(!fs.existsSync(file('angelfish'))).each([['背鳍',1],['臀鳍',2]])('神仙鱼%s向后收拢时，鳍膜三角形始终保持朝向',(name,part)=>{
  const {pos,fin,piv,idx} = geometry('angelfish');
  const area = (p,a,b,c) => (p[b]-p[a])*(p[c+1]-p[a+1]) - (p[c]-p[a])*(p[b+1]-p[a+1]);
  // 复现 photoV 在体轴弯曲之前的旋转。位置已换到 glTF 坐标，枢轴仍为加工坐标。
  const p = pos.slice();
  let tip = -1;
  for(let i=0;i<pos.length;i+=3) if(fin[i]===part && (tip<0 || Math.abs(pos[i+1])>Math.abs(pos[tip+1]))) tip = i;
  expect(tip).toBeGreaterThanOrEqual(0);
  for(const fold of [0.25,0.5,0.75,1]){
    for(let i=0;i<p.length;i+=3) if(fin[i]===part){
      const x = pos[i]-piv[i], y = pos[i+1]-piv[i+2], a = fin[i+2]*fold;
      p[i] = piv[i]+x*Math.cos(a)-y*Math.sin(a);
      p[i+1] = piv[i+2]+x*Math.sin(a)+y*Math.cos(a);
    }
    expect(p[tip]).toBeLessThan(pos[tip]);
    let min = Infinity;
    for(let i=0;i<idx.length;i+=3){
      const a = idx[i]*3, b = idx[i+1]*3, c = idx[i+2]*3;
      if(fin[a]===part) min = Math.min(min, area(p,a,b,c)/area(pos,a,b,c));
    }
    expect(Number.isFinite(min)).toBe(true);
    expect(min, `${name}收拢 ${fold}`).toBeGreaterThan(0);
  }
});
