/* ================================================================
 * 首帧前把管线编好。three 正常渲染时逐条同步创建管线，显卡进程排着队一条条编，首帧要黑 3–8 秒；
 * 这里把完整的一帧走一遍，但只建管线不绘制（compileAsync 的做法，它自己只认一个场景，管不到我们的多道全屏通道），
 * 浏览器就能多线程并行编译。用的是 three 0.187 的后端接口，升级 three 要重新核对
 * ================================================================ */

/** @param {any} renderer @param {()=>void} frame 画一帧。历史帧、焦点都是两张轮换，所以走两遍 */
export async function warm(renderer, frame){
  const jobs = /** @type {Promise<void>[]} */ ([]), pipelines = [], { backend, compute } = renderer, { createRenderPipeline, draw } = backend;
  // r187 每次 render 都重设物件处理函数。直接给后端传入任务数组，让它异步编译，已缓存的管线也跳过绘制。
  backend.createRenderPipeline = ro => {
    createRenderPipeline.call(backend, ro, jobs);
    pipelines.push(backend.get(ro.pipeline));
  };
  backend.draw = renderer.compute = ()=>{};
  try { frame(); frame(); }
  finally { backend.createRenderPipeline = createRenderPipeline; backend.draw = draw; renderer.compute = compute; }
  await Promise.all(jobs);
  // r187 编译失败也会兑现 Promise，具体原因由 three 输出到控制台。
  if(pipelines.some(p=>p.error)) throw new Error('WebGPU 渲染管线编译失败，详见控制台');
  return jobs.length;
}
