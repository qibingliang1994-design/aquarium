/* npm run shell 的入口：启动 Electron；启动即崩时说清原因。
 * 项目目录若带“低完整性”标签（AI 工具的沙箱会加），目录里的 exe 会以低权限运行，Chromium 在开窗口前就退出，什么也不打印 */
const { spawn } = require('node:child_process');
const path = require('node:path');
const exe = /** @type {any} */ (require('electron')), env = { ...process.env }, t0 = Date.now();
delete env.ELECTRON_RUN_AS_NODE;                       // 从 VS Code 一类 Electron 程序的终端里启动时会被带进来，带着它就不开窗口
spawn(exe, [path.join(__dirname, '..'), ...process.argv.slice(2)], { stdio:'inherit', env })
  .on('error', e=>{ console.error(`Electron 启动失败：${e.message}`); process.exitCode = 1; })
  .on('close', code=>{
    process.exitCode = code ?? 1; if(!code || code<0 || Date.now()-t0>8000) return;
    console.error(`Electron 启动即退出（代码 ${code}）。多半是程序目录被标成了低完整性，恢复默认后重试：\n  icacls "${path.dirname(exe)}" /setintegritylevel (OI)(CI)M   （PowerShell 里给 (OI)(CI)M 加引号）`);
  });
