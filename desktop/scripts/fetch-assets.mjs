/* 按 assets.manifest.json 从 Poly Haven 下载扫描原件到 desktop/.assets-src/（不入 Git）
 * 已存在且 md5 一致的跳过；下载后逐个校验 md5，不一致即失败 */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, '.assets-src');
const HEADERS = { 'User-Agent':'asset-fetch' };
const manifest = JSON.parse(await fs.readFile(path.join(ROOT, 'assets.manifest.json'), 'utf8'));

const md5 = async f => { try { return crypto.createHash('md5').update(await fs.readFile(f)).digest('hex'); } catch { return null; } };
/** 单个连接偶尔会挂死：每次请求限时 90 s，失败重试 8 次 @param {string} url */
async function get(url){
  for(let i=0;;i++){
    try {
      const r = await fetch(url, { headers:HEADERS, signal:AbortSignal.timeout(90_000) });
      if(!r.ok) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch(e){ if(i>=8) throw new Error(`${url}: ${e}`, { cause:e }); }
  }
}
const cache = new Map();
const api = async id => {
  if(!cache.has(id)) cache.set(id, JSON.parse((await get(`https://api.polyhaven.com/files/${id}`)).toString('utf8')));
  return cache.get(id);
};
/** @type {{ url:string, md5:string, size:number, file:string }[]} */
const jobs = [];
const push = (f, file) => jobs.push({ url:f.url, md5:f.md5, size:f.size, file:path.join(OUT, file) });

for(const [id, { res }] of Object.entries(manifest.models)){
  const g = (await api(id)).gltf[res].gltf;
  push(g, `models/${id}/${id}.gltf`);
  for(const [rel, f] of Object.entries(g.include)) push(f, `models/${id}/${rel}`);
  const j = await api(id);
  for(const [map, out] of [['Alpha','alpha'],['Displacement','disp'],['opacity','alpha'],['translucency','trans']]){
    const f = j[map]?.[res]?.png ?? j[map]?.[res]?.jpg;
    if(f) push(f, `models/${id}/textures/${id}_${out}_${res}${path.extname(f.url)}`);
  }
}
for(const [id, { res }] of Object.entries(manifest.textures)){
  const j = await api(id);
  for(const [map, out] of [['Diffuse','diff'],['nor_gl','nor_gl'],['arm','arm'],['Displacement','disp']]){
    const f = j[map]?.[res]?.jpg ?? j[map]?.[res]?.png;
    if(!f) throw new Error(`${id} 缺少 ${map}`);
    push(f, `textures/${id}/${id}_${out}_${res}${path.extname(f.url)}`);
  }
}
for(const [id, { res }] of Object.entries(manifest.hdris)) push((await api(id)).hdri[res].hdr, `hdris/${id}_${res}.hdr`);

let done = 0, bytes = 0;
async function worker(){
  for(;;){
    const j = jobs.shift(); if(!j) return;
    if(await md5(j.file)!==j.md5){
      await fs.mkdir(path.dirname(j.file), { recursive:true });
      await fs.writeFile(j.file, await get(j.url));
      if(await md5(j.file)!==j.md5) throw new Error(`md5 不符: ${j.file}`);
    }
    done++; bytes += j.size;
  }
}
await Promise.all(Array.from({ length:4 }, worker));
console.log(`${done} 个文件，${(bytes/1e6).toFixed(1)} MB → ${OUT}`);
