// @ts-check
import * as THREE from 'three';

/* 贴图小样：一对缩小的 albedo + 法线放进一个文件，少一半请求。u32 头长 | 头 JSON | 两张 WebP（同鱼模小样，由 scripts/samples/build.mjs 生成） */

/** 改了格式或缩图参数就加一 */
export const TEX_SAMPLE_FORMAT=1;

/** @param {Uint8Array[]} images albedo、法线 @param {string[]} src 两张原图的 SHA-256 */
export function packTexSample(images, src){
  const head=new TextEncoder().encode(JSON.stringify({ format:TEX_SAMPLE_FORMAT, src, len:images.map(i=>i.length) }));
  const parts=[new Uint8Array(new Uint32Array([head.length]).buffer), head, ...images];
  const out=new Uint8Array(parts.reduce((n,p)=>n+p.length,0)); let at=0;
  for(const p of parts){ out.set(p,at); at+=p.length; }
  return out;
}

/** @param {Uint8Array} b @returns {{ head:any, images:Uint8Array[] }} */
export function unpackTexSample(b){
  const n=new DataView(b.buffer,b.byteOffset).getUint32(0,true), head=JSON.parse(new TextDecoder().decode(b.subarray(4,4+n)));
  if(head.format!==TEX_SAMPLE_FORMAT) throw new Error('贴图小样格式不符');
  let at=4+n;
  return { head, images:head.len.map((/** @type {number} */ l)=>b.subarray(at,at+=l)) };
}

/** 取小样，填进还空着的贴图对并通知已登记的材质。原图先到就不用了
 * @param {string} name @param {any} pair surfacePair 的条目 @param {THREE.TextureLoader} loader */
export async function loadTexSample(name, pair, loader){
  const res=await fetch(`samples/tex/${name}.bin`);
  if(!res.ok) throw new Error(`${res.status}`);
  const { images }=unpackTexSample(new Uint8Array(await res.arrayBuffer()));
  const maps=await Promise.all(images.map(async(b,i)=>{
    const url=URL.createObjectURL(new Blob([/** @type {any} */ (b)],{ type:'image/webp' }));
    try{
      const t=await loader.loadAsync(url);
      t.colorSpace=i ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      t.wrapS=t.wrapT=THREE.RepeatWrapping;
      t.anisotropy=8;
      return t;
    }finally{ URL.revokeObjectURL(url); }
  }));
  if(pair.loaded) return;
  if(pair.map.isDataTexture) pair.map=maps[0];
  if(pair.nor.isDataTexture) pair.nor=maps[1];
  pair.sample=maps;
  for(const f of pair.listeners) f(pair);
}
