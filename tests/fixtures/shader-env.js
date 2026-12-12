import * as THREE from 'three';

/* ================================================================
 * Node 里模拟"着色器编译前"的环境（测试共用，不是测试文件）：
 * - stubCanvasDocument：程序化贴图用的 2D canvas 替身（只要能构造，不关心像素）
 * - compileMaterial：照 three 的做法给材质拼出 { uniforms, vertexShader, fragmentShader }，再跑 onBeforeCompile，
 *   同时记下每一次 replace / replaceAll 没命中的锚点（锚点失配 = 注入静默失效，画面少一块效果但不报错）
 * - shaderIssues：拼完的着色器里的重复声明、vWPos 未声明就使用
 * - fakeRenderer：后期链在 Node 里能跑完一帧的最小渲染器（不画任何东西，只记目标切换）
 * ================================================================ */

const LIB = { MeshStandardMaterial: 'standard', MeshPhysicalMaterial: 'physical', MeshDepthMaterial: 'depth',
  MeshDistanceMaterial: 'distance', MeshBasicMaterial: 'basic', MeshLambertMaterial: 'lambert', MeshPhongMaterial: 'phong',
  PointsMaterial: 'points', MeshNormalMaterial: 'normal', ShadowMaterial: 'shadow' };

/** @param {import('vitest').VitestUtils} vi */
export function stubCanvasDocument(vi) {
  const ctx2d = new Proxy({}, { set: () => true, get: (_t, k) =>
    k === 'createImageData' ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
      : k === 'getImageData' ? (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) })
        : k.startsWith?.('create') ? () => ({ addColorStop() {} }) : () => {} });
  const el = () => ({ width: 0, height: 0, style: {}, getContext: () => ctx2d, addEventListener() {}, removeEventListener() {}, setAttribute() {} });
  vi.stubGlobal('document', { createElement: el, createElementNS: el });
}

/** @param {any} m */
export function compileMaterial(m) {
  const id = LIB[m.type];
  const sh = id
    ? { name: m.type, uniforms: THREE.UniformsUtils.clone(THREE.ShaderLib[id].uniforms), vertexShader: THREE.ShaderLib[id].vertexShader, fragmentShader: THREE.ShaderLib[id].fragmentShader, defines: {} }
    : { name: m.type, uniforms: m.uniforms, vertexShader: m.vertexShader, fragmentShader: m.fragmentShader, defines: m.defines ?? {} };
  const misses = [];
  const orig = String.prototype.replace, origAll = String.prototype.replaceAll;
  const check = function (p) {
    const s = String(this);
    const hit = typeof p === 'string' ? s.includes(p) : (p.lastIndex = 0, p.test(s));
    if (!hit) misses.push(String(p).slice(0, 60));
  };
  String.prototype.replace = function (p, r) { check.call(this, p); return orig.call(this, p, r); };
  String.prototype.replaceAll = function (p, r) { check.call(this, p); return origAll.call(this, p, r); };
  try { m.onBeforeCompile(sh, {}); } finally { String.prototype.replace = orig; String.prototype.replaceAll = origAll; }
  return { sh, misses };
}

const DECL = /^\s*(?:uniform|varying|attribute)\s+(?:highp |mediump |lowp )?\w+\s+([\w, ]+?)(?:\[\w+\])?;/gm;
/** @param {{ vertexShader:string, fragmentShader:string }} sh */
export function shaderIssues(sh) {
  const out = [];
  for (const k of ['vertexShader', 'fragmentShader']) {
    const names = [...sh[k].matchAll(DECL)].flatMap(x => x[1].split(',').map(t => t.trim()));
    const dup = names.filter((x, i) => names.indexOf(x) !== i);
    if (dup.length) out.push(`${k} 重复声明 ${[...new Set(dup)].join(',')}`);
    if (/\bvWPos\b/.test(sh[k]) && !/varying vec3 vWPos/.test(sh[k])) out.push(`${k} 用了 vWPos 却没声明`);
  }
  return out;
}

/** 渲染器的 properties 替身：get(m).uniforms = 编译后程序实际用的那份（含注入的 uniform），按材质缓存 */
export function compiledProperties() {
  const cache = new Map();
  return {
    has: () => true,
    get(m) { if (!cache.has(m)) cache.set(m, { uniforms: compileMaterial(m).sh.uniforms }); return cache.get(m); },
  };
}

/** 后期链在 Node 里跑一帧所需的最小渲染器：render() 什么也不画 */
export function fakeRenderer(w = 800, h = 600) {
  let rt = null;
  return {
    domElement: { width: w, height: h }, autoClear: true, autoClearColor: true, autoClearDepth: true, autoClearStencil: true,
    shadowMap: { autoUpdate: false, needsUpdate: false, enabled: true }, xr: { enabled: false },
    extensions: { has: () => true }, properties: compiledProperties(), state: { buffers: { stencil: {} } },
    getContext: () => ({}), getPixelRatio: () => 1,
    getSize: v => v.set(w, h), getDrawingBufferSize: v => v.set(w, h),
    getViewport: v => v.set(0, 0, w, h), setViewport() {},
    getRenderTarget: () => rt, setRenderTarget(t) { rt = t; },
    getClearColor: c => c.set(0), getClearAlpha: () => 1, setClearColor() {},
    render() {}, clear() {}, readRenderTargetPixels() {},
  };
}
