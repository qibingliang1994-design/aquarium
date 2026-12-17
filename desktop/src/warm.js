/* ================================================================
 * 首帧前把管线编好。three 正常渲染时逐条同步创建管线，显卡进程排着队一条条编，首帧要黑 3–8 秒；
 * 这里把完整的一帧走一遍，但只建管线不绘制（compileAsync 的做法，它自己只认一个场景，管不到我们的多道全屏通道），
 * 浏览器就能多线程并行编译。用的是 three 0.180 的内部接口，升级 three 要重新核对
 * ================================================================ */

/** @param {any} renderer @param {()=>void} frame 画一帧。历史帧、焦点都是两张轮换，所以走两遍 */
export async function warm(renderer, frame){
  const jobs = /** @type {Promise<void>[]} */ ([]), { _handleObjectFunction:draw, _compilationPromises:before, compute } = renderer, device = renderer.backend.device, make = device.createRenderPipelineAsync;
  // three 不处理编译失败，会一直等下去；在这里截住，交给 boot() 显示
  let fail = /** @type {(e:any)=>void} */ (()=>{}); const broken = new Promise((_, no)=>{ fail = no; });
  device.createRenderPipelineAsync = d => make.call(device, d).catch(e=>{ fail(e); return new Promise(()=>{}); });
  renderer._handleObjectFunction = renderer._createObjectPipeline; renderer._compilationPromises = jobs; renderer.compute = ()=>{};
  try { frame(); frame(); }
  finally { renderer._handleObjectFunction = draw; renderer._compilationPromises = before; delete renderer.compute; if(renderer.compute!==compute) renderer.compute = compute; delete device.createRenderPipelineAsync; }
  await Promise.race([Promise.all(jobs), broken]);
  return jobs.length;
}
