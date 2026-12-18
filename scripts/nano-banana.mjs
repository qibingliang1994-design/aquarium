// Nano Banana 3（Gemini 生图）命令行客户端：经 agy-gemini-app（npm 包 mcp-gemini-app）的 MCP 服务调用，用法见 docs/reference/nano-banana.md
//   node scripts/nano-banana.mjs list                       列出工具与参数
//   node scripts/nano-banana.mjs call <工具> [参数.json]     调一个工具，参数写在 JSON 文件里（生图用 gemini_generate_image）
//   node scripts/nano-banana.mjs quota                      查额度（= call gemini_quota）
// 环境变量：GEMINI_APP_CLI 指定 cli.js 路径（默认在 npx 缓存里找最新版）；GEMINI_APP_PROFILE 账号档（默认 antigravity）；NB_TIMEOUT_MS 超时（默认 280000）
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

function findCli(){
  if(process.env.GEMINI_APP_CLI) return process.env.GEMINI_APP_CLI;
  const root = join(process.env.LOCALAPPDATA ?? join(process.env.HOME ?? '', '.cache'), 'npm-cache', '_npx'); const hits = [];
  for(const d of existsSync(root) ? readdirSync(root) : []){
    const pkg = join(root, d, 'node_modules', 'mcp-gemini-app'), cli = join(pkg, 'extensions', 'mcp', 'cli.js');
    if(!existsSync(cli)) continue;
    const v = JSON.parse(readFileSync(join(pkg, 'package.json'), 'utf8')).version.split('.').map(Number); hits.push({ cli, v });
  }
  hits.sort((a, b)=>b.v[0]-a.v[0] || b.v[1]-a.v[1] || b.v[2]-a.v[2]);
  if(!hits.length) throw new Error('找不到 mcp-gemini-app：先装一次 agy-gemini-app（见 docs/reference/nano-banana.md），或用 GEMINI_APP_CLI 指定 cli.js');
  return hits[0].cli;
}

const [mode0, tool0, file] = process.argv.slice(2); const mode = mode0==='quota' ? 'call' : mode0, tool = mode0==='quota' ? 'gemini_quota' : tool0;
if(!['list', 'call'].includes(mode) || (mode==='call' && !tool)){ console.error('用法：node scripts/nano-banana.mjs list | call <工具> [参数.json] | quota'); process.exit(2); }
const args = file ? JSON.parse(readFileSync(file, 'utf8')) : {};
const c = spawn(process.execPath, [findCli(), '--profile', process.env.GEMINI_APP_PROFILE ?? 'antigravity'], { stdio:['pipe', 'pipe', 'pipe'], windowsHide:true });
const send = (id, method, params)=>c.stdin.write(JSON.stringify({ jsonrpc:'2.0', id, method, params })+'\n');
const timer = setTimeout(()=>{ console.error('超时'); c.kill(); process.exitCode = 1; }, Number(process.env.NB_TIMEOUT_MS ?? 280000));
let err = ''; c.stderr.on('data', d=>{ err += d; });
c.on('exit', code=>{ clearTimeout(timer); if(code){ console.error('退出', code, err.slice(-600)); process.exitCode = 1; } });
createInterface({ input:c.stdout }).on('line', line=>{
  let r; try{ r = JSON.parse(line); }catch{ return; }
  if(r.error){ console.error('错误', r.error.message); process.exitCode = 1; c.kill(); return; }
  if(r.id===1){ send(undefined, 'notifications/initialized', {}); send(2, mode==='list' ? 'tools/list' : 'tools/call', mode==='list' ? {} : { name:tool, arguments:args }); }
  if(r.id===2){
    if(mode==='list') for(const o of r.result.tools) console.log(o.name, JSON.stringify(o.inputSchema?.properties ?? {}));
    else { for(const o of r.result.content ?? []) console.log(o.type==='text' ? o.text : `[${o.type}]`); if(r.result.isError) process.exitCode = 1; }
    c.kill();
  }
});
send(1, 'initialize', { protocolVersion:'2025-03-26', capabilities:{}, clientInfo:{ name:'aquarium-nb', version:'1' } });
