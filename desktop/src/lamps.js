/* ================================================================
 * 缸灯：一条 LED 灯带按三组灯珠算光（主 / 左 / 右），各有一张深度图，PCSS 求接触硬化的半影
 * 灯在水面上方，水下看它的方向被折射拉高 → 用等效高度（水面 + 实际高度 × 1.333）代替逐点求折射
 * ================================================================ */
import { Color, PerspectiveCamera, Vector3, Matrix4, RenderTarget, DepthTexture, FloatType, NoBlending, WebGPUCoordinateSystem, NearestFilter, RedFormat, UnsignedByteType } from 'three/webgpu';
import { float, mix, uniform, vec4, renderGroup } from 'three/tsl';
import { TankMaterial } from './gbuffer.js';
import { F } from './frame.js';
import { OPEN, WY, cm } from './dims.js';
import { SUN } from './nature/sun.js';

export const LAYER = 1;                                   // 灯壳所在图层：不进灯自己的阴影图
export const DYN_LAYER = 3;                               // 会动的（水草、鱼）：每帧叠加到静态深度上
export const LAMP_Y = OPEN ? SUN.pos[1] : 2.62, NEAR = OPEN ? SUN.near : 0.35, FAR = OPEN ? SUN.far : 7.2, FOV = OPEN ? Math.atan(SUN.tan)*360/Math.PI : 118;
export const EFF_Y = OPEN ? SUN.pos[1] : WY+(LAMP_Y-WY)*1.333, LAMP_Z = OPEN ? SUN.pos[2] : 0.02;
/** 三段灯珠，依次是中、左、右：x 是位置，k 是全开时的光强。着色器里只有位置是常量，光强读 lamps.K（k × 分区倍率，由 light/rig.js 写） */
export const SEG = OPEN ? [ { x:SUN.pos[0], k:1.22 }, { x:SUN.pos[0], k:0 }, { x:SUN.pos[0], k:0 } ] : [ { x:0.15, k:1.22 }, { x:-1.35, k:0.46 }, { x:1.45, k:0.40 } ];
/** 有几段在发光。自然水域只有太阳一盏，另两段不画深度图、着色器里也不算 */
export const LAMPS = OPEN ? 1 : 3;
/** 灯面分区的边界：左 | 中 | 右。礁缸两只灯盘的内侧同属中区 */
export const ZONE_X = [-0.6, 0.8];

export function createLamps(renderer, { size=2560, col=[1,1,1] }={}){
  const shadowMat = new TankMaterial(); shadowMat.colorNode = vec4(0,0,0,1); shadowMat.isShadowPassMaterial = true; shadowMat.lights = false;
  shadowMat.blending = NoBlending;  // 只用深度，单通道颜色附件没有可混合的 alpha
  const lamps = SEG.map(({ x }, i)=>{
    const cam = new PerspectiveCamera(FOV, 1, NEAR, FAR); cam.coordinateSystem = WebGPUCoordinateSystem; if(OPEN) cam.setViewOffset(1, 1, SUN.lean[0]/(2*SUN.tan), SUN.lean[1]/(2*SUN.tan), 1, 1); cam.updateProjectionMatrix();
    cam.position.set(x, EFF_Y, LAMP_Z); cam.up.set(0,0,-1); cam.lookAt(x, 0, LAMP_Z); cam.updateMatrixWorld();
    const dyn = cam.clone(); dyn.layers.set(DYN_LAYER); dyn.updateMatrixWorld();
    const make = name => { const n = i>=LAMPS ? 4 : i ? size*0.75 : size, t = new RenderTarget(n, n, { format:RedFormat, type:UnsignedByteType, generateMipmaps:false, minFilter:NearestFilter, magFilter:NearestFilter }); t.depthTexture = new DepthTexture(n, n, FloatType); t.depthTexture.name = `${name}${i}`; return t; };
    const rt = make('lampDepth'), still = make('lampStatic');
    const m = new Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorld.clone().invert());
    return { cam, dyn, rt, still, pos:uniform(new Vector3(x,EFF_Y,LAMP_Z)).setGroup(renderGroup), mat:uniform(m).setGroup(renderGroup) };
  });
  let dirty = 2, tick = 0;                                           // 静物深度只在布局变动时重画
  // 灯的亮度与颜色只有这一份，全部 pass 读同一组 uniform：光 = color × F.lamp × intensity × K（三段），灯面 = color × F.lamp × 分区倍率
  const color = uniform(new Color(...col)).setGroup(renderGroup), intensity = uniform(19), K = uniform(new Vector3(...SEG.map(s=>s.k))).setGroup(renderGroup), face = color.mul(F.lamp);
  return {
    lamps, color, intensity, K, face, light:face.mul(intensity),
    /** 背光屏的灯色：w = 0 跟随主灯（随 F.lamp 明暗），1 独立 */
    screen:F.screen.xyz.mul(mix(F.lamp, float(1), F.screen.w)),
    invalidate(){ dirty = 1; },
    /** 退回刚建好时：静物深度要重画，侧灯轮换从头数 */
    reset(){ dirty = 2; tick = 0; }, emitter:uniform(OPEN ? SUN.disc : cm(2.6)),                        // 灯珠等效直径：半影宽度与它成正比
    render(scene){
      const bg = scene.background; scene.background = null; scene.overrideMaterial = shadowMat;
      renderer.setMRT(null); renderer.setClearColor(0x000000,0);
      tick++;
      for(const [i,l] of lamps.entries()){
        if(i>=LAMPS) break;
        if(i && !dirty && (tick+i)%3) continue;              // 两盏侧灯弱得多：动态阴影每三帧轮流更新一次，50 ms 内草叶与鱼只挪几毫米
        if(dirty){ renderer.autoClear = true; renderer.setRenderTarget(l.still); renderer.render(scene, l.cam); renderer.setRenderTarget(l.rt); renderer.render(scene, l.cam); }
        renderer.copyTextureToTexture(l.still.depthTexture, l.rt.depthTexture);
        renderer.autoClear = false; renderer.setRenderTarget(l.rt); renderer.render(scene, l.dyn);
      }
      renderer.autoClear = true; if(dirty) dirty--;
      scene.overrideMaterial = null; scene.background = bg; renderer.setRenderTarget(null);
    },
    get triangles(){ return renderer.info.render.triangles; },
  };
}
