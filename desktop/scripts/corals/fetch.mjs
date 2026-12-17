/* 按 manifest.json 下载史密森尼扫描原件到 desktop/.assets-src/corals/（不入 Git）。md5 一致的跳过，不一致即失败
 * 用法：node scripts/corals/fetch.mjs            下载
 *       node scripts/corals/fetch.mjs --license  重新向 Open Access 接口核对每件的 CC0 字段（可用环境变量 SI_API_KEY，缺省 DEMO_KEY，每小时限 10 次，一次查询即够） */
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), OUT = path.resolve(HERE, '../../.assets-src/corals');
const HEADERS = { 'User-Agent':'asset-fetch' }, MAN = JSON.parse(await fs.readFile(path.join(HERE,'manifest.json'),'utf8'));
const md5 = async f => { try { return crypto.createHash('md5').update(await fs.readFile(f)).digest('hex'); } catch { return null; } };
/** 线路时断时续：单次限时 5 分钟，失败重试 8 次 @param {string} url */
async function get(url){
  for(let i=0;;i++){
    try { const r = await fetch(url, { headers:HEADERS, signal:AbortSignal.timeout(300_000) }); if(!r.ok) throw new Error(`HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); }
    catch(e){ if(i>=8) throw new Error(`${url.replace(/api_key=[^&]*/,'api_key=…')}: ${e}`, { cause:e }); await new Promise(r=>setTimeout(r, 1500*(i+1))); }
  }
}
if(process.argv.includes('--license')){
  const q = new URLSearchParams({ q:'3d_voyager AND unit_code:NMNHINV', rows:'1000', api_key:process.env.SI_API_KEY ?? 'DEMO_KEY' });
  const rows = JSON.parse((await get(`https://api.si.edu/openaccess/api/v1.0/search?${q}`)).toString('utf8')).response.rows; let bad = 0;
  for(const [name, a] of Object.entries(MAN.assets)) if(a.package){
    const d = rows.map(r=>r.content.descriptiveNonRepeating).find(x=>x.record_ID===a.record), m = d?.online_media?.media?.find(x=>x.id===`3d_package:${a.package}`);
    const ok = m?.usage?.access==='CC0' && d.metadata_usage?.access==='CC0'; if(!ok) bad++;
    console.log(`${ok ? '✓' : '✗'} ${name}  ${a.record}  模型 ${m?.usage?.access ?? '未找到'}，元数据 ${d?.metadata_usage?.access ?? '未找到'}  ${a.record_link}`);
  }
  process.exit(bad ? 1 : 0);
}
await fs.mkdir(OUT, { recursive:true });
const jobs = Object.entries(MAN.assets).filter(([,a])=>a.url); let bytes = 0; const n = jobs.length;
await Promise.all(Array.from({ length:4 }, async()=>{
  for(;;){
    const j = jobs.shift(); if(!j) return; const [name, a] = j, f = path.join(OUT, `${name}.glb`);
    if(a.usage?.access!=='CC0') throw new Error(`${name} 没有 CC0 依据，拒绝下载`);
    if(await md5(f)!==a.md5){ await fs.writeFile(f, await get(a.url)); if(await md5(f)!==a.md5) throw new Error(`md5 不符: ${name}`); console.log('下载', name); }
    bytes += a.size;
  }
}));
console.log(`${n} 件扫描原件，${(bytes/1e6).toFixed(1)} MB → ${OUT}`);
