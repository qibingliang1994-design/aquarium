/* 复用景深临时目标，一次光栅化累加光学厚度加权的辐亮度、深度矩和屏幕位移。交叠鳍片不依赖提交顺序。 */
import { AddEquation, BlendMode, CustomBlending, OneFactor, DoubleSide, Group, MaterialBlending, Mesh, NodeMaterial, RenderTarget } from 'three/webgpu';
import { cameraProjectionMatrix, mrt, modelWorldMatrix, positionLocal, positionWorld, screenCoordinate, varying, vec2, vec4 } from 'three/tsl';
import { keepN, warpN } from '../gbuffer.js';
import { F } from '../frame.js';
import { membraneFn } from '../passes.wgsl.js';

export function createForward(images, light){
  const root = new Group(), mats = new Map();
  for(const source of images.root.children){
    const o = source.userData.src;
    if(!o.forward) continue;
    if(!mats.has(o)){
      const { position, prevPosition, color, alpha, thickness, rootDepth, eye, normal } = o.forward;
      const m = new NodeMaterial();
      m.transparent = true; m.side = DoubleSide; m.forceSinglePass = true;
      m.depthTest = m.depthWrite = m.lights = m.fog = false;
      m.blending = CustomBlending; m.blendSrc = m.blendDst = OneFactor; m.blendEquation = AddEquation;
      m.positionNode = position;
      const W = warpN(modelWorldMatrix.mul(vec4(positionLocal,1)).xyz,F.cam,F.pane,F.mirror);
      m.vertexNode = F.vp.mul(vec4(W,1));
      const seen = varying(W); m.maskNode = keepN(seen,positionWorld,F.cam,F.pane,F.mirror,F.multi).greaterThan(0.5);
      // 膜自己的屏幕位移，按光学厚度加权跟深度矩存在一起。TAA 靠它找到膜上一帧在哪
      // 顶点往片元最多传 16 组数，神仙鱼已经用满，所以裁剪坐标在片元里由位置重算
      const clip = F.vp.mul(vec4(seen,1)), was = varying(F.pvp.mul(vec4(warpN(prevPosition,F.pcam,F.pane,F.mirror),1)));
      const shift = clip.xy.div(clip.w).sub(was.xy.div(was.w)).mul(vec2(0.5,-0.5));
      const layer = membraneFn({ ...light, P:positionWorld, N:normal, pigment:color, alpha, thickness, rootDepth, projB:cameraProjectionMatrix.element(3).z, eye, px:screenCoordinate.xy,
        clip, pane:F.pane, mir:F.mirror, cam:F.cam, jitter:F.jitter, res:F.res, plain:F.plain }).toVar();
      m.fragmentNode = mrt({ radiance:layer.element(0), moments:layer.element(1).add(vec4(vec2(0),shift.mul(layer.element(0).w))) });
      mats.set(o,m);
    }
    const mesh = new Mesh(o.geometry,mats.get(o));
    mesh.userData = source.userData; mesh.source = source; mesh.drawn = []; mesh.frustumCulled = false;
    root.add(mesh);
  }
  if(!root.children.length) return null;
  const film = new RenderTarget(1,1,{ depthBuffer:false, count:0 });
  // three 把第二个附件的 alpha 默认清成 1，位移的 y 就存在那里，必须从 0 累加
  const slots = mrt({ radiance:vec4(0), moments:vec4(0) }), blend = new BlendMode(MaterialBlending);
  for(const name of ['radiance','moments']) slots.setBlendMode(name,blend).setClearColor(name,0x000000,0);
  const resize = (renderer,target,map)=>{
    // 颜色与深度矩各自借用景深的一个附件，尺寸与释放仍由景深负责。
    if(film.width!==target.width || film.height!==target.height || !film.textures.length){
      film.textures.length = 0;
      film.setSize(target.width,target.height);
      target.texture.name = 'radiance'; map.texture.name = 'moments';
      film.textures.push(target.texture,map.texture);
    }
    renderer.initRenderTarget(film);
  };
  function render(renderer,camera){
    for(const mesh of root.children){
      const { src } = mesh.userData, first = src.opaque;
      mesh.visible = mesh.source.visible;
      if(!mesh.visible) continue;
      mesh.drawn.length = 0;
      for(const {start,n} of mesh.source.drawn) mesh.drawn.push({ first, count:mesh.geometry.index.count-first, start, n });
    }
    // 可见性已包含折射和镜像，全部裁掉时不用清写两个全屏附件。
    if(!root.children.some(mesh=>mesh.visible)) return false;
    const auto = renderer.autoClear;
    renderer.autoClear = true;
    try {
      renderer.setRenderTarget(film); renderer.setMRT(slots); renderer.render(root,camera);
    }
    finally { renderer.setMRT(null); renderer.autoClear = auto; }
    return true;
  }
  return { resize, render };
}
