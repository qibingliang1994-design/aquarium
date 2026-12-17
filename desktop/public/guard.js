/* 启动失败时把原因写在画面上。单独成文件：桌面壳的 CSP 不许内联脚本；放在 public 里不经打包，模块没加载成也照样工作 */
const page = globalThis;
page.addEventListener('error', e => {
  if(page.__dtReady) return;
  page.__dtError = String(e.message || `模块加载失败：${e.target?.src ?? ''}`);
  const msg = page.document.getElementById('msg'); if(msg) msg.textContent = `启动失败：${page.__dtError}`;
}, true);
