/* 珊瑚与活石资产一键重建：下载（md5 校验）→ Blender 加工与烘焙 → 软体件建模 → 贴图合成 → 审计 → 审片图
 * 用法：node scripts/corals/build.mjs [资产名...] [--keep] [--no-review]
 *   --keep 保留中间量（.assets-src/corals/work，每件约 0.7 GB），改颜色时只需重跑 compose.py
 * 环境变量 BLENDER 指定 Blender 5.x 路径，PYTHON 指定带 numpy 与 Pillow 的 Python；CORAL_JOBS 为合成并行数（每件约 6 GB 内存） */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, '../..'), args = process.argv.slice(2);
const MAN = JSON.parse(fs.readFileSync(path.join(HERE,'manifest.json'),'utf8')).assets, want = args.filter(a=>!a.startsWith('--')), names = want.length ? want : Object.keys(MAN);
const bad = names.filter(n=>!MAN[n]); if(bad.length) throw new Error(`清单里没有：${bad.join(' ')}`);
const BLENDER = process.env.BLENDER ?? 'D:/Blender/blender-5.3.0-windows-x64/blender.exe', PY = process.env.PYTHON ?? 'python';
if(!fs.existsSync(BLENDER)) throw new Error(`找不到 Blender：${BLENDER}（用环境变量 BLENDER 指定）`);
/** 输出全部转存日志，终端只留要点；出错时打印尾部 @param {string} title @param {string} cmd @param {string[]} a @param {RegExp} keep */
function run(title, cmd, a, keep=/./, env={}){
  const t = Date.now(), r = spawnSync(cmd, a, { cwd:HERE, encoding:'utf8', maxBuffer:1<<28, env:{ ...process.env, PYTHONUTF8:'1', ...env } }), out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
  console.log(`— ${title}（${((Date.now()-t)/1000).toFixed(0)} s）`); for(const l of out.split(/\r?\n/)) if(keep.test(l)) console.log('  '+l);
  if(r.error || r.status!==0 || /^Traceback/m.test(out)) throw new Error(`${title} 失败\n${r.error ?? out.slice(-3000)}`);
}
const bl = (script, a) => ['-b','--factory-startup','--python-exit-code','1','-P',path.join(HERE,script),'--',...a];
const scans = names.filter(n=>MAN[n].url), soft = names.filter(n=>!MAN[n].url), work = path.join(ROOT,'.assets-src/corals/work');
run('下载与校验', process.execPath, [path.join(HERE,'fetch.mjs')]);
for(const n of scans) run(`加工 ${n}`, BLENDER, bl('prep.py',[n]), /^(PREP|水螅体|绒毛|中模)/);
for(const n of soft) run(`建模 ${n}`, BLENDER, bl('soft.py',[n]), /^(PREP|水螅体|绒毛|中模)/);
run('合成贴图', PY, [path.join(HERE,'compose.py'),...names], /^COMPOSE/);
run('审计', PY, [path.join(HERE,'audit.py'),...names]);
if(!args.includes('--no-review')){
  const tmp = path.join(work,'review'); run('审片渲染', BLENDER, bl('review.py',[tmp,...names]), /^REVIEW/);
  run('拼总览', PY, [path.join(HERE,'sheet.py'), tmp, path.resolve(ROOT,'../docs/desktop-phase1/corals'), ...names]);
}
if(!args.includes('--keep')) fs.rmSync(work, { recursive:true, force:true });
console.log('完成：public/assets/models/coral_*');
