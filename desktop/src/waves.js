/* ================================================================
 * 水面波谱与焦散
 *   波谱：40 个方向随机、波数按重力-毛细色散关系的分量直接求和（等价于稀疏频谱的逆变换），
 *         覆盖整个缸面不做平铺，波数两两不可公度 → 没有重复图块，也没有循环点
 *   气石冒顶：每个气泡破裂发一圈衰减波包；过滤器出水口：沿 +x 的短毛细波随距离衰减
 *   焦散：把水面网格按折射方向投到三个深度层，亮度 = 原面积 / 投影面积，加法叠加（折叠处自然变亮）
 * ================================================================ */
import { DataTexture, FloatType, RenderTarget, HalfFloatType, RGBAFormat, RGFormat, RedFormat, NodeMaterial, QuadMesh, Scene, OrthographicCamera, Mesh, PlaneGeometry, CustomBlending, OneFactor, AddEquation,
  LinearFilter, LinearMipmapLinearFilter, NoBlending, Vector3, Vector4, ClampToEdgeWrapping, WebGPUCoordinateSystem, DoubleSide } from 'three/webgpu';
import { uniformArray, wgslFn, sampler, texture, screenCoordinate, uv, varying, vec4, vec2, vec3, positionGeometry, dFdx, dFdy, abs, min, float } from 'three/tsl';
import { HW, HD, OPEN } from './dims.js';
import { N_STONE, chop, riverWave, stoneTable } from './nature/riffle.js';
import { F } from './frame.js';

const N_WAVE = 40, N_RING = 8;
const G = 9.81/0.26, TENSION = 7.3e-5/0.26**3;            // 重力与表面张力（换算到场景单位）
/** 伪随机序列固定种子：水面是确定性的，连拍对照可复现 */
const rng = s => () => { s = (s+0x6D2B79F5)|0; let t = Math.imul(s^s>>>15, 1|s); t = t+Math.imul(t^t>>>7, 61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };

/** 波分量：k 在 [2.2, 42] 内按对数分层抖动，振幅谱 ∝ k^-1.75（再陡就会被最长的一两个分量主导，3 秒内近似循环），再按斜率均方根归一 */
export function waveSet(seed=7, rmsSlope=0.092){
  const r = rng(seed), out = [];
  for(let i=0;i<N_WAVE;i++){
    const k = 2.2*Math.pow(42/2.2, (i+r())/N_WAVE), th = r()*Math.PI*2;
    out.push({ kx:k*Math.cos(th), kz:k*Math.sin(th), w:Math.sqrt(G*k+TENSION*k**3), a:Math.pow(k,-1.75)*(0.6+0.8*r()), p:r()*Math.PI*2 });
  }
  const s = Math.sqrt(out.reduce((q,o)=>q+(o.a*Math.hypot(o.kx,o.kz))**2/2, 0));
  for(const o of out) o.a *= rmsSlope/s;
  return out;
}

const spectrum = wgslFn(/* wgsl */`fn waveSpectrum( p: vec2f, t: f32, A: ptr<uniform, array<vec4<f32>, ${N_WAVE*2}>>, R: ptr<uniform, array<vec4<f32>, ${N_RING}>>, flow: f32 ) -> vec4f {
  var h = 0.0; var g = vec2f( 0.0 );
  for( var i = 0; i < ${N_WAVE}; i++ ){
    let a = (*A)[ i * 2 ]; let b = (*A)[ i * 2 + 1 ];
    let ph = dot( a.xy, p ) - a.z * t + a.w;
    h += b.x * sin( ph ); g += a.xy * ( b.x * cos( ph ) );
  }
  for( var i = 0; i < ${N_RING}; i++ ){                                // 气泡破裂的波包
    let q = (*R)[ i ]; let tau = t - q.z;
    if( tau > 0.0 && tau < 2.4 ){
      let v = p - q.xy; let r = length( v ) + 1e-4; let c = 1.15; let k = 34.0;
      let env = q.w * exp( - pow( ( r - c * tau ) / 0.11, 2.0 ) ) * exp( - tau * 1.9 ) / sqrt( 1.0 + r * 9.0 );
      let ph = k * ( r - c * tau );
      h += env * sin( ph ); g += v / r * ( env * k * cos( ph ) );
    }
  }
  let o = p - vec2f( -2.2, -0.45 ); let r = length( o );               // 过滤器出水：左后角，短毛细波
  let e = ${OPEN ? '0.0' : 'flow * 0.0011'} * exp( - r * 1.5 ); let ph = 30.0 * r - 34.0 * t + 1.7 * sin( 3.1 * atan2( o.y, o.x ) );
  h += e * sin( ph ); g += o / ( r + 1e-3 ) * ( e * 30.0 * cos( ph ) );
  return vec4f( h, g, 1.0 );
}`);

/** @param {any} renderer @param {{ x:number, z:number }|null} [airAt] @param {number} [flow] 有水流的水域：平均流速。载入完造景后用 stream() 交来流速图 @param {boolean} [foam] 有白水 @param {number} [slope] 波面斜率的均方根，场景写了才换 */
export function createWater(renderer, airAt={ x:1.6, z:0.55 }, flow=0, foam=false, slope=OPEN ? 0.032 : undefined){
  const W = OPEN ? 2048 : 1024, H = Math.round(W*HD/HW);
  const opt = { type:HalfFloatType, format:RGBAFormat, depthBuffer:false, minFilter:LinearFilter, magFilter:LinearFilter };
  const wave = new RenderTarget(W, H, opt); wave.texture.name = 'wave'; wave.texture.wrapS = wave.texture.wrapT = ClampToEdgeWrapping;
  const A = []; for(const o of waveSet(7, slope)) A.push(new Vector4(o.kx,o.kz,o.w+o.kx*flow,o.p), new Vector4(o.a,0,0,0));                    // 水整体在走，波跟着被带走
  const R = Array.from({ length:N_RING }, ()=>new Vector4(0,0,-99,0));
  const mat = new NodeMaterial(); mat.blending = NoBlending; mat.depthTest = mat.depthWrite = false;
  const p = uv().sub(0.5).mul(vec2(HW*2, HD*2));
  const still = spectrum(p, F.time, uniformArray(A,'vec4'), uniformArray(R,'vec4'), F.flow), S = Array.from({ length:N_STONE*2 }, ()=>new Vector4()), blank = new DataTexture(new Float32Array(4), 1, 1, RGBAFormat, FloatType); blank.needsUpdate = true; const tFlow = texture(blank), tChop = flow ? texture(chop()) : null;
  mat.fragmentNode = flow ? riverWave(foam)({ still, p, t:F.time, tF:tFlow, sF:sampler(tFlow), tN:tChop, sN:sampler(/** @type {any} */ (tChop)), S:uniformArray(S,'vec4') }) : still;
  const quad = new QuadMesh(mat);

  // 焦散图集：3 个深度层竖排，每层 W×H；uv.y 分层
  const CW = W, CH = H, caustic = new RenderTarget(CW, CH*3, { ...opt, format:RGFormat, generateMipmaps:true, minFilter:LinearMipmapLinearFilter });
  caustic.texture.name = 'caustic';
  // 两帧都按原来的单色强度叠加，生成 mip 前把前后帧放在同一纹素，光照一次取齐。
  const raw = [0,1].map(()=>new RenderTarget(CW, CH*3, { ...opt, format:RedFormat }));
  const pair = raw.map((t,i)=>{
    const m = new NodeMaterial(); m.blending = NoBlending; m.depthTest = m.depthWrite = false;
    const px = screenCoordinate.xy;
    m.fragmentNode = vec4(texture(t.texture).load(px).r, texture(raw[1-i].texture).load(px).r, 0, 1);
    return new QuadMesh(m);
  });
  let flip = 0, init = true;
  const depths = [0.55, 1.1, 1.65];
  const scene = new Scene(), cam = new OrthographicCamera(-1,1,1,-1,-1,1); cam.coordinateSystem = WebGPUCoordinateSystem; cam.updateProjectionMatrix();
  for(let l=0;l<3;l++){
    const m = new NodeMaterial(); m.blending = CustomBlending; m.blendSrc = m.blendDst = OneFactor; m.blendEquation = AddEquation; m.transparent = true; m.depthTest = m.depthWrite = false; m.side = DoubleSide;
    const st = positionGeometry.xy.add(0.5), s = texture(wave.texture, st).level(0), n = vec3(s.y.negate(), 1, s.z.negate()).normalize();
    const eta = 1/1.333, ci = n.y, k = float(eta).mul(ci).sub(float(1).sub(float(eta*eta).mul(ci.mul(ci).oneMinus())).sqrt());
    const d = vec3(0,-eta,0).add(n.mul(k)), q = st.sub(0.5).mul(vec2(HW*2,HD*2)), hit = q.add(d.xz.div(d.y.negate()).mul(depths[l]));
    const ndc = hit.div(vec2(HW,HD)), layer = ndc.y.mul(0.5).add(0.5).add(l).div(3).mul(2).sub(1);
    m.vertexNode = vec4(ndc.x, layer.negate(), 0.5, 1);
    const o = varying(q), hy = varying(ndc.y);
    const oa = abs(dFdx(o).x.mul(dFdy(o).y).sub(dFdx(o).y.mul(dFdy(o).x)));
    const pixel = (HW*2/CW)*(HD*2/CH);
    m.maskNode = abs(hy).lessThan(1);
    m.fragmentNode = vec4(vec3(min(oa.div(pixel), 12)), 1);
    const mesh = new Mesh(new PlaneGeometry(1,1,...(OPEN ? [600,420] : [400,172])), m); mesh.frustumCulled = false; scene.add(mesh);
  }
  let ri = 0, next = 0, r = rng(99); const air = airAt ?? (flow ? { x:99, z:99 } : { x:9, z:9 }), q = new Vector3(); let current = /** @type {import('./nature/current.js').Current|null} */ (null), last = 0;                       // 没有气石的缸：把冒顶涟漪移到缸外
  return {
    wave:wave.texture, caustic:caustic.texture, rt:caustic, depths, air,
    /** 交来流速图和露出水面的石头，水面从此往下游走 @param {import('./nature/current.js').Current} c */
    stream(c){ current = c; const m = new DataTexture(c.data, c.nx, c.nz, RGBAFormat, FloatType); m.minFilter = m.magFilter = LinearFilter; m.needsUpdate = true; tFlow.value = m; stoneTable(c.stones).forEach((v,i)=>S[i].fromArray(v)); },
    /** 水面某处冒一圈涟漪（撒食） */
    ripple(x, z){ R[ri++%N_RING].set(x, z, F.time.value, 0.0042); },
    /** 倒带同时重置涟漪和两帧焦散，第一次更新先清空上一帧。 */
    reset(){ flip = 0; init = true; ri = next = 0; r = rng(99); for(const v of R) v.set(0,0,-99,0); },
    update(time){
      if(time<next-5) next = 0;
      if(current){ const dt = Math.min(0.1, Math.max(0, time-last)); last = time; for(const v of R) if(time-v.z<2.4){ current.at(v.x, v.y, q); v.x += q.x*dt; v.y += q.z*dt; } }      // 涟漪圈也被水带着走
      while(time>=next){ R[ri++%N_RING].set(air.x+(r()-0.5)*0.16, air.z+(r()-0.5)*0.12, next, 0.0016+0.0022*r()); next += 0.09+0.3*r(); }
      renderer.setMRT(null);
      renderer.setRenderTarget(wave); quad.render(renderer);
      renderer.setClearColor(0x000000,1);
      if(init){ renderer.setRenderTarget(raw[1]); renderer.clear(); init = false; }
      renderer.setRenderTarget(raw[flip]); renderer.render(scene, cam);
      renderer.setRenderTarget(caustic); pair[flip].render(renderer); flip = 1-flip;
      renderer.setRenderTarget(null);
    },
    dispose(){ wave.dispose(); caustic.dispose(); for(const t of raw) t.dispose(); for(const q of pair) q.material.dispose(); },
  };
}
