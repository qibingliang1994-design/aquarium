/* 启动失败时把原因写在画面上。单独成文件：桌面壳的 CSP 不许内联脚本；放在 public 里不经打包，模块没加载成也照样工作 */
const page = globalThis;
page.__dtFail = error => {
  if(page.__dtReady) return;
  page.__dtError = String(error?.stack ?? error);
  const msg = page.document.getElementById('msg');
  if(!msg) return;
  msg.setAttribute('role', 'alert');
  msg.textContent = String(error?.message ?? error);
  const retry = page.document.createElement('button');
  retry.textContent = '重新加载';
  retry.addEventListener('click', () => page.location.reload());
  msg.append(retry);
};
page.addEventListener('error', e => page.__dtFail(e.error || e.message || `模块加载失败：${e.target?.src ?? ''}`), true);
