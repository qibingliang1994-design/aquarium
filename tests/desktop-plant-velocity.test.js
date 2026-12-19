import { expect, it } from 'vitest';
import { Mesh, PerspectiveCamera, PlaneGeometry, RenderTarget, Scene, Texture, WebGPURenderer } from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { buildPlants } from '../desktop/src/build/plants.js';
import { HX } from '../desktop/src/dims.js';
import { F } from '../desktop/src/frame.js';
import { gMaterial, gMRT } from '../desktop/src/gbuffer.js';

// 只生成 WGSL，不创建设备。按 uniform 的节点身份区分前后帧，不依赖编号。
function swayPosition(mesh){
  const r = new WebGPURenderer({ canvas:{ width:16, height:16 } });
  r._bindings = undefined;
  r.hasFeature = ()=>false;
  r.backend.capabilities.getUniformBufferLimit = ()=>65536;
  const target = new RenderTarget(16,16,{ count:4 });
  target.textures.forEach((t,i)=>{ t.name = ['gAlb','gNor','gMat','gVel'][i]; });
  r.setRenderTarget(target); r.setMRT(gMRT);
  const b = r.backend.createNodeBuilder(mesh,r);
  b.scene = new Scene(); b.camera = new PerspectiveCamera(); b.material = b.context.material = mesh.material;
  b.build();
  const name = u => 'render.'+b.uniforms.vertex.find(v=>v.node===u).name;
  // 展开两次 warpN 的世界位置实参。定格时除了时间 uniform，完整表达式应一致。
  const vars = new Map(), positions = new Map();
  for(const [,key,rhs] of b.vertexShader.split('fn main')[1].matchAll(/^\s*(?:let )?(\w+) = (.+);$/gm)){
    const expr = rhs.replace(/\b(?:nodeConst\d+|positionLocal)\b/g, k=>vars.get(k) ?? k);
    vars.set(key,expr);
    const warp = expr.match(/warpN\( (.+), (render\.\w+), object\.\w+, object\.\w+ \)/);
    if(warp) positions.set(warp[2],warp[1]);
  }
  const now = positions.get(name(F.cam)), prev = positions.get(name(F.pcam));
  expect(prev).toContain(name(F.ptime));
  expect(prev.replaceAll(name(F.ptime),name(F.time))).toBe(now);
  return now;
}

it.each(['plant','grass'])('%s 前后帧从原顶点各摆动一次，再乘同一实例矩阵和世界矩阵', kind=>{
  const meshes = {}, crown = { geos:[new PlaneGeometry(.2,1)], lods:[], alb:new Texture(), nor:new Texture(), orm:new Texture() };
  buildPlants({
    def:{ seed:9, plants:[['amazon',0,0,.2,4,.02]], grass:[{ n:1600,x:0,z:0,h:.1,rx:.1,rz:.1 }] },
    lib:{ models:{ plant_crown:crown } }, rng:()=>.5, terrain:{ path:()=>0,bedY:()=>.3 }, occ:{ inside:()=>false,top:()=>0 },
    stats:{ variants:{},instances:{} }, add:(mesh,m,a,name)=>{ meshes[name] = mesh; },
  });
  const p = swayPosition(meshes[kind]);
  expect(p).toMatch(/^\( object\.\w+ \* vec4<f32>\( \( mat4x4<f32>\( nodeAttribute/);
  expect(p).toContain('position +');
  if(kind==='grass') expect(p).toContain(`.x, ${0.0008-HX}, ${HX-0.0008} )`);
});

it('非实例化的软珊瑚上一帧只乘世界矩阵', ()=>{
  const m = gMaterial({ albedo:vec3(1), sway:t=>vec3(t,0,0) });
  expect(swayPosition(new Mesh(new PlaneGeometry(),m))).toMatch(/^\( object\.\w+ \* vec4<f32>\( \( position \+/);
});
