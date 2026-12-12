// @ts-check

/* ================================================================
 * 渲染目标读写审计（迁移阶段 6）：读写同一渲染目标 = 反馈环（WebGL 报错 / 黑屏）。
 * 包住 renderer.render：每次绘制记下"写哪个目标、绑定了哪些纹理"，若绑定的纹理里有当前目标自己的
 * 颜色 / 深度即为违规。只在调用 start() 到 stop() 之间生效（调试钩子 __aqDebug.renderAudit、Node 单测），
 * 平时零开销。纹理名来自各模块给渲染目标起的标签（scene.color / water.half / bloom.0 …）。
 * 绑定 ≠ 一定采样，所以判定是保守的：着色器里有这个采样器、目标又是它，就算违规。
 * 阴影 pass 走 renderer.shadowMap 内部绘制，不经过 render()，不在审计范围内。
 * ================================================================ */

/** @typedef {{ target:string, reads:string[] }} AuditDraw */
/** @typedef {{ target:string, texture:string, via:string }} AuditHit */

/** @param {any} t */
const texName=(t)=>t?.name || '(unnamed)';

/** 渲染目标自身的全部附件（颜色 / MRT / 深度） @param {any} rt */
export function targetTextures(rt){
  if(!rt) return [];
  const list=rt.textures ?? (rt.texture ? [rt.texture] : []);
  return rt.depthTexture ? [...list, rt.depthTexture] : [...list];
}

/** 一个材质这次绘制会绑定的纹理：材质自带的贴图属性 + 着色器 uniform（编译后取程序实际用的那份，含注入的 uniform）
 * @param {any} m @param {any} [props] renderer.properties（有则读编译后的 uniforms） @param {Map<any,string>} [out] @param {string} [tag] */
export function materialTextures(m, props, out=new Map(), tag=''){
  for(const [k, v] of Object.entries(m)) if(v?.isTexture) out.set(v, `${tag}${m.type}.${k}`);
  const compiled=props?.has?.(m) ? props.get(m).uniforms : null;
  for(const [k, u] of Object.entries(compiled ?? m.uniforms ?? {})){
    const v=u?.value;
    if(v?.isTexture) out.set(v, `${tag}${m.type}.${k}`);
    else if(Array.isArray(v)) for(const t of v) if(t?.isTexture) out.set(t, `${tag}${m.type}.${k}[]`);
  }
  return out;
}

/** 对象树里本次会画出来的东西（可见 + 相机图层可见）绑定的全部纹理 → 出处
 * @param {any} root @param {any} camera @param {any} [props] */
export function sampledTextures(root, camera, props){
  /** @type {Map<any,string>} */ const out=new Map();
  root.traverseVisible((/** @type {any} */ o)=>{
    if(!o.material || (camera?.layers && !o.layers.test(camera.layers))) return;
    for(const m of [o.material].flat()) if(m) materialTextures(m, props, out, `${o.name || o.type}:`);
    if(root.overrideMaterial) materialTextures(root.overrideMaterial, props, out, 'override:');
  });
  return out;
}

/** @param {any} renderer */
export function createRenderAudit(renderer){
  /** @type {AuditDraw[]} */ const draws=[];
  /** @type {AuditHit[]} */ const hits=[];
  /** @type {((scene:any, camera:any)=>void)|null} */ let orig=null;
  /** @param {any} scene @param {any} camera */
  function audited(scene, camera){
    const rt=renderer.getRenderTarget();
    const target=rt ? texName(rt.texture) : 'screen';
    const seen=sampledTextures(scene, camera, renderer.properties);
    draws.push({ target, reads:[...new Set([...seen.keys()].map(texName))] });
    for(const t of targetTextures(rt)) if(seen.has(t)) hits.push({ target, texture:texName(t), via:/** @type {string} */ (seen.get(t)) });
    return /** @type {any} */ (orig).call(renderer, scene, camera);
  }
  return {
    start(){ if(orig) return; draws.length=0; hits.length=0; orig=renderer.render; renderer.render=audited; },
    /** @returns {{ draws:AuditDraw[], hits:AuditHit[] }} */
    stop(){ if(orig){ renderer.render=orig; orig=null; } return { draws:[...draws], hits:[...hits] }; },
  };
}

/** 连续写同一目标的绘制合并成一段（报告用）：['scene.color','ao.raw','ao.blur', …] @param {AuditDraw[]} draws */
export function targetSequence(draws){
  /** @type {string[]} */ const seq=[];
  for(const d of draws) if(seq[seq.length-1]!==d.target) seq.push(d.target);
  return seq;
}
