/* 扫描网格减面：碎石直接用减面版；主石 / 副石另存一份代理网格（阴影图、内壁镜像、体素 GI 用），近景仍画原始扫描网格
 * 误差上限按模型包围盒的比例给，边界锁定，保证轮廓与 UV 接缝不裂 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MeshoptSimplifier as S } from 'meshoptimizer';
await S.ready; S.useExperimentalFeatures = true;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public/assets/models');
const JOBS = { namaqualand_stones_01:[1100, 0.02], boulder_01:[9000, 0.01], namaqualand_boulder_05:[7000, 0.01] };
const TYPE = { 5123:Uint16Array, 5125:Uint32Array, 5126:Float32Array };
for(const [name, [target, err]] of Object.entries(JOBS)){
  const g = JSON.parse(await fs.readFile(path.join(ROOT,name,`${name}.gltf`),'utf8')), bin = await fs.readFile(path.join(ROOT,name,g.buffers[0].uri));
  const acc = i => { const a = g.accessors[i], v = g.bufferViews[a.bufferView], n = { SCALAR:1, VEC2:2, VEC3:3 }[a.type]; return new TYPE[a.componentType](bin.buffer.slice(bin.byteOffset+(v.byteOffset??0)+(a.byteOffset??0)).slice(0, a.count*n*TYPE[a.componentType].BYTES_PER_ELEMENT)); };
  const chunks = [], views = [], accs = []; let off = 0;
  const put = (arr, type, extra={}) => { const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength); views.push({ buffer:0, byteOffset:off, byteLength:b.length }); accs.push({ bufferView:views.length-1, componentType:arr instanceof Float32Array ? 5126 : 5125, count:arr.length/{ SCALAR:1, VEC2:2, VEC3:3 }[type], type, ...extra }); chunks.push(b); off += b.length; return accs.length-1; };
  const meshes = [];
  for(const m of g.meshes){
    const p = m.primitives[0], pos = acc(p.attributes.POSITION), nor = acc(p.attributes.NORMAL), uv = acc(p.attributes.TEXCOORD_0), idx = new Uint32Array(acc(p.indices));
    const attr = new Float32Array(pos.length/3*5); for(let i=0;i<pos.length/3;i++){ attr.set(nor.subarray(i*3,i*3+3), i*5); attr.set(uv.subarray(i*2,i*2+2), i*5+3); }
    const [out, e] = S.simplifyWithAttributes(idx, pos, 3, attr, 5, [0.4,0.4,0.4,0.6,0.6], null, target*3, err, []);
    const map = new Map(), ni = new Uint32Array(out.length); for(let i=0;i<out.length;i++){ if(!map.has(out[i])) map.set(out[i], map.size); ni[i] = map.get(out[i]); }
    const np = new Float32Array(map.size*3), nn = new Float32Array(map.size*3), nu = new Float32Array(map.size*2); for(const [o,k] of map){ np.set(pos.subarray(o*3,o*3+3),k*3); nn.set(nor.subarray(o*3,o*3+3),k*3); nu.set(uv.subarray(o*2,o*2+2),k*2); }
    const lo = [1e9,1e9,1e9], hi = [-1e9,-1e9,-1e9]; for(let i=0;i<np.length;i++){ lo[i%3] = Math.min(lo[i%3],np[i]); hi[i%3] = Math.max(hi[i%3],np[i]); }
    meshes.push({ name:m.name, primitives:[{ attributes:{ POSITION:put(np,'VEC3',{ min:lo, max:hi }), NORMAL:put(nn,'VEC3'), TEXCOORD_0:put(nu,'VEC2') }, indices:put(ni,'SCALAR'), material:0 }] });
    console.log(name, m.name, `${idx.length/3} → ${out.length/3} 面，相对误差 ${e.toFixed(4)}`);
  }
  const buf = Buffer.concat(chunks); await fs.writeFile(path.join(ROOT,name,`${name}_lod.bin`), buf);
  await fs.writeFile(path.join(ROOT,name,`${name}_lod.gltf`), JSON.stringify({ ...g, meshes, accessors:accs, bufferViews:views, buffers:[{ uri:`${name}_lod.bin`, byteLength:buf.length }] }));
}
