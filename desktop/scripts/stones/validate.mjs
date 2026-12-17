// 用运行时相同的加载器检查磁盘上的 glTF，内联 bin 以便 Node 离线解析。
import fs from 'node:fs/promises';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
globalThis.ProgressEvent ??= class { constructor(type, data){ Object.assign(this, { type }, data); } };
const base = new URL('../../public/assets/models/', import.meta.url);
const loader = new GLTFLoader();
const selected = process.argv.slice(2);
for(const name of selected.length ? selected : (await fs.readdir(base)).filter(n=>/^(stone_|prop_)/.test(n))){
  const root = new URL(name+'/',base);
  const counts = [];
  for(const suffix of ['', '_lod']){
    const g = JSON.parse(await fs.readFile(new URL(name+suffix+'.gltf',root),'utf8'));
    const b = g.buffers[0];
    b.uri = 'data:application/octet-stream;base64,'+(await fs.readFile(new URL(b.uri,root))).toString('base64');
    const model = await loader.parseAsync(g,'');
    const geo = model.scene.children[0].geometry;
    const { position, normal, uv } = geo.attributes;
    const faces = geo.index.count/3;
    if(!normal || !uv || geo.boundingBox.min.y!==0 || faces>(suffix ? 9000 : 90000)) throw new Error(name);
    if(![position,normal,uv].every(a=>a.array.every(Number.isFinite))) throw new Error(name);
    counts.push(faces);
  }
  console.log(name, ...counts);
}
