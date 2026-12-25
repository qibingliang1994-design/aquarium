// @ts-check
import * as THREE from 'three';

/* ================================================================
 * 一帧画面的全部输入，写进停渲闸门的快照（systems/render-gate.js）。
 * 直接读将要画的东西，不要求各处改动时来报信：物件、鱼、光点、选中圈、晚到的模型和贴图、
 * 设置滑杆、调试钩子，最后都落在下面几类里，新功能只要照常改场景就会被看见。
 *   场景图    可见物体的变换、几何与实例缓冲的版本号、绘制数量、灯光
 *   材质      全部数值属性、贴图（引用 + 版本号）、注入的 uniform（取编译后真正在用的那份）
 *   后期链    各 pass 的开关与 uniform、场景目标尺寸
 *   相机与渲染器  机位、投影、画布尺寸、裁剪面、阴影待更新标记
 * 场景里看不出来的只有“画布内容没了”：尺寸重设会清空画布（同尺寸也清），窗口重新露出、上下文恢复同理，
 * 由 epoch 计数；别处借同一个渲染器画过（缩略图、拍照）由 info.render.frame 看出来。
 * 有一条约定要守：改缓冲或贴图内容必须置 needsUpdate（不置的话 GPU 上本来也不会变）。
 * ================================================================ */

/** @typedef {import('../systems/render-gate.js').FrameSnapshot} Snapshot */

/** three 内置材质自己的 uniform 名：值来自材质属性和灯光，已在别处写过，不重复写 */
const BUILTIN=new Set(Object.values(THREE.ShaderLib).flatMap(s=>Object.keys(s.uniforms)));
/** 不影响画面或另有写法的材质字段 */
const SKIP=new Set(['uuid', 'name', 'type', 'userData', 'defines', 'uniforms', 'uniformsGroups', 'extensions', 'defaultAttributeValues', '_listeners']);

/** 任意 uniform / 材质属性值。字符串与函数不写：改它们必须 needsUpdate，版本号会变
 * @param {Snapshot} w @param {any} v */
export function writeValue(w, v){
  if(typeof v==='number'){ w.num(v); return; }
  if(typeof v==='boolean'){ w.num(v ? 1 : 0); return; }
  if(v===null || v===undefined){ w.ref(null); return; }
  if(typeof v!=='object') return;
  if(v.isTexture) writeTexture(w, v);
  else if(v.isColor){ w.num(v.r); w.num(v.g); w.num(v.b); }
  else if(v.isVector2){ w.num(v.x); w.num(v.y); }
  else if(v.isVector3 || v.isEuler){ w.num(v.x); w.num(v.y); w.num(v.z); }
  else if(v.isVector4 || v.isQuaternion){ w.num(v.x); w.num(v.y); w.num(v.z); w.num(v.w); }
  else if(v.elements) writeList(w, v.elements);
  else if(Array.isArray(v) || ArrayBuffer.isView(v)){ const a=/** @type {ArrayLike<any>} */ (/** @type {unknown} */ (v)); w.num(a.length); writeList(w, a); }
  else for(const k in v) writeValue(w, v[k]);     // 裁剪平面、结构体 uniform
}
/** @param {Snapshot} w @param {ArrayLike<any>} a */
function writeList(w, a){ for(let i=0; i<a.length && !w.differs; i++) writeValue(w, a[i]); }

/** @param {Snapshot} w @param {THREE.Texture} t */
function writeTexture(w, t){
  w.ref(t); w.num(t.version);
  w.num(t.offset.x); w.num(t.offset.y); w.num(t.repeat.x); w.num(t.repeat.y); w.num(t.rotation);
}
/** @param {Snapshot} w @param {Record<string, { value:any }>|undefined} uniforms */
function writeUniforms(w, uniforms){ if(uniforms) for(const k in uniforms) writeValue(w, uniforms[k].value); }

/** @param {Snapshot} w @param {any} a 顶点属性、索引或实例缓冲 */
function writeBuffer(w, a){
  w.ref(a ?? null);
  if(a) w.num(a.isInterleavedBufferAttribute ? a.data.version : a.version);
}
/** @param {Snapshot} w @param {any} o 自动更新矩阵的物体认位置 / 旋转 / 缩放，手动的认矩阵（改了位置没更新矩阵，画面不变） */
function writeTransform(w, o){
  if(!o.matrixAutoUpdate){ writeList(w, o.matrix.elements); return; }
  const p=o.position, q=o.quaternion, s=o.scale;
  w.num(p.x); w.num(p.y); w.num(p.z); w.num(q.x); w.num(q.y); w.num(q.z); w.num(q.w); w.num(s.x); w.num(s.y); w.num(s.z);
}
/** @param {Snapshot} w @param {any} l */
function writeLight(w, l){
  writeValue(w, l.color); writeValue(w, l.groundColor);
  w.num(l.intensity); w.num(l.distance ?? 0); w.num(l.angle ?? 0); w.num(l.penumbra ?? 0); w.num(l.decay ?? 0);
  const s=l.shadow;
  if(!s) return;
  w.ref(s.map); w.num(s.intensity); w.num(s.bias); w.num(s.normalBias); w.num(s.radius);
}

/**
 * @param {{ renderer:any, scene:THREE.Scene, camera:THREE.PerspectiveCamera, composer:{ passes:any[] } }} o
 */
export function createFrameInputs({ renderer, scene, camera, composer }){
  let epoch=0;
  // setPixelRatio 内部也走 setSize，两个入口就包全了
  for(const k of ['setSize', 'setDrawingBufferSize']){
    const set=renderer[k];
    renderer[k]=function(/** @type {any[]} */ ...a){ epoch++; return set.apply(this, a); };
  }

  /** 材质的字段名与注入的 uniform，按材质版本和编译结果缓存；值每次现读
   * @type {WeakMap<any, { version:number, compiled:any, keys:string[], injected:{ value:any }[] }>} */
  const plans=new WeakMap();
  /** 本次扫描已写过的材质 / 几何（大量物件共用） */
  const seen=new Set();

  /** @param {any} m */
  function planOf(m){
    const compiled=renderer.properties.has(m) ? renderer.properties.get(m).uniforms : undefined;
    let p=plans.get(m);
    if(p && p.version===m.version && p.compiled===compiled) return p;
    // ShaderMaterial 编译后用的就是自己的 uniforms；内置材质编译后的那份里挑出 onBeforeCompile 注入的
    const own=m.isShaderMaterial ? m.uniforms : compiled ?? {};
    p={ version:m.version, compiled, keys:Object.keys(m).filter(k=>!SKIP.has(k)),
      injected:Object.keys(own).filter(k=>m.isShaderMaterial || !BUILTIN.has(k)).map(k=>own[k]) };
    plans.set(m, p);
    return p;
  }
  /** @param {Snapshot} w @param {any} m */
  function writeMaterial(w, m){
    w.ref(m);
    if(!m || seen.has(m)) return;
    seen.add(m);
    const p=planOf(m);
    for(const k of p.keys) writeValue(w, m[k]);
    for(const u of p.injected) writeValue(w, u.value);
  }
  /** @param {Snapshot} w @param {any} g */
  function writeGeometry(w, g){
    w.ref(g);
    if(seen.has(g)) return;
    seen.add(g);
    w.num(g.drawRange.start); w.num(g.drawRange.count);
    writeBuffer(w, g.index);
    for(const k in g.attributes) writeBuffer(w, g.attributes[k]);
  }
  /** @param {Snapshot} w @param {any} o */
  function writeObject(w, o){
    if(w.differs || !o.visible) return;            // 藏起来的整支不画；显隐变化体现在后面整串错位
    w.ref(o); w.num(o.layers.mask); w.num(o.renderOrder); w.num((o.castShadow ? 1 : 0)+(o.receiveShadow ? 2 : 0));
    writeTransform(w, o);
    if(o.isLight) writeLight(w, o);
    else if(o.geometry){
      writeGeometry(w, o.geometry);
      if(Array.isArray(o.material)) for(const m of o.material) writeMaterial(w, m); else writeMaterial(w, o.material);
      if(o.isInstancedMesh){ w.num(o.count); writeBuffer(w, o.instanceMatrix); writeBuffer(w, o.instanceColor); }
      if(o.isBatchedMesh){ writeValue(w, o._matricesTexture); writeValue(w, o._colorsTexture); writeValue(w, o._visibilityChanged); }
      if(o.morphTargetInfluences) writeList(w, o.morphTargetInfluences);
    }
    for(const c of o.children) writeObject(w, c);
  }
  /** @param {Snapshot} w @param {any} p */
  function writePass(w, p){
    w.ref(p); writeValue(w, p.enabled);
    writeUniforms(w, p.uniforms);
    if(p.ao){ writeUniforms(w, p.ao.uniforms); w.num(p.aoK); }
    if(p.source) writeValue(w, p.source.texture);   // 抗锯齿开关决定后面的 pass 读哪张
    if(p.target){ w.num(p.target.width); w.num(p.target.height); w.num(p.target.samples); }
  }

  return {
    /** 画布内容可能已经没了：无论输入是否相同都要重画 */
    invalidate(){ epoch++; },
    /** 镜头级：相机、后期链、渲染器状态、背景与雾 @param {Snapshot} w */
    writeView(w){
      w.num(epoch); w.num(renderer.info.render.frame);
      writeTransform(w, camera); writeList(w, camera.projectionMatrix.elements); w.num(camera.layers.mask);
      for(const p of composer.passes) writePass(w, p);
      const sm=renderer.shadowMap;
      writeValue(w, sm.needsUpdate); writeValue(w, sm.enabled);
      w.num(renderer.toneMapping); w.num(renderer.toneMappingExposure); writeValue(w, renderer.clippingPlanes);
      const s=/** @type {any} */ (scene);
      writeValue(w, s.background); writeValue(w, s.environment); writeValue(w, s.fog); w.ref(s.overrideMaterial);
      w.num(s.environmentIntensity); w.num(s.backgroundIntensity); w.num(s.backgroundBlurriness);
    },
    /** 场景级：场景图里会画出来的全部物体、材质与灯光 @param {Snapshot} w */
    writeScene(w){
      writeObject(w, scene);
      seen.clear();                               // 不攥着已删掉的物件
    },
  };
}
