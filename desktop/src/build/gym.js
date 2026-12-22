/* 光学测试缸。只用程序化几何与线性反照率，走正式的折射、阴影与灯光。 */
import { BoxGeometry, DataTexture, Float32BufferAttribute, FloatType, LinearFilter, Matrix4, Mesh, PlaneGeometry, RepeatWrapping, RGBAFormat, SphereGeometry } from 'three/webgpu';
import { attribute, float, fract, max, mix, positionWorld, step, uv, vec2, vec3 } from 'three/tsl';
import { CALIB } from '../calib.js';
import { HX, HZ, TH, WY } from '../dims.js';
import { gMaterial } from '../gbuffer.js';

// 单色纹理沿用正式房间和缸体材质，无需下载扫描贴图。上亮下暗的环境给金属球留出反射层次。
export function surface(name){
  const pixel = (r,g,b) => {
    const t = new DataTexture(new Uint8Array([r,g,b,255]),1,1);
    t.minFilter = t.magFilter = LinearFilter; t.wrapS = t.wrapT = RepeatWrapping; t.needsUpdate = true; return t;
  };
  return { name, alb:pixel(46,46,46), nor:pixel(128,128,255), orm:pixel(255,160,128), mean:{ rgb:[0.18,0.18,0.18] } };
}

export function environment(){
  const data = new Float32Array(64*32*4);
  for(let i=0;i<64*32;i++){
    const v = i<64*16 ? 0.24 : 0.04;
    data.set([v,v,v,1],i*4);
  }
  return new DataTexture(data,64,32,RGBAFormat,FloatType);
}

export function flatBed({ add }){
  add(new BoxGeometry(HX*2,0.12,HZ*2,32,1,12),gMaterial({ albedo:vec3(0.18) }),new Matrix4().makeTranslation(0,0.06,0),'bed');
  return { refresh(){} };
}

/** 用几何的上下界给长鳍留边。交互预览原地摆尾，自动截图固定姿态。 */
export function showFish({ fish, camera, fishShot, clock }){
  const { spec, view } = fish.schools[0], geo = fish.meshes[0].geometry;
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox, radius = Math.max(-min.y,max.y)*view.k;
  const fill = Math.min(0.56, 0.42*spec.L/(radius*camera.aspect));
  fishShot('side', spec.id, { i:spec.count-1, fill, go:clock.manual ? null : [0,0,0] });
}

export function addOpticsRig(interior, exterior){
  const add = (group, name, geometry, surface, x,y,z) => {
    const m = new Mesh(geometry, gMaterial({ interior:group===interior, ...surface }));
    m.name = name; m.position.set(x,y,z); m.updateMatrix(); m.matrixAutoUpdate = false;
    group.add(m);
  };
  const floor = 0.124, tiles = positionWorld.xz.mul(4).floor();
  const checker = step(0.5, fract(tiles.x.add(tiles.y).mul(0.5)));
  add(interior, 'checker', new PlaneGeometry(4.5,1.7,36,14).rotateX(-Math.PI/2),
    { albedo:mix(vec3(0.055),vec3(0.48),checker) }, 0,floor,0);
  for(const [i,c] of CALIB.slice(0,2).entries()){
    add(interior, c.id, new SphereGeometry(0.346,32,20),
      { albedo:vec3(c.alb), rough:float(c.rough), metal:float(c.metal) }, (i-0.5)*0.92,0.47,0.22);
  }

  // 每格两片三角形独享六个顶点，色块之间不插值。上排红黄绿青蓝品红，下排由暗至亮。
  const card = new PlaneGeometry(2.4,0.8,6,2).toNonIndexed();
  const colors = [[1,0,0],[1,1,0],[0,1,0],[0,1,1],[0,0,1],[1,0,1]].map(rgb=>rgb.map(c=>c ? 0.70 : 0.025));
  const gray = [0.02,0.08,0.18,0.36,0.60,0.90].map(v=>[v,v,v]);
  card.setAttribute('gymPatch', new Float32BufferAttribute([...colors,...gray].flatMap(rgb=>Array(6).fill(rgb).flat()),3));
  const q = fract(uv().mul(vec2(6,2))).sub(0.5).abs();
  add(interior, 'chart', card, { albedo:mix(attribute('gymPatch','vec3'),vec3(0.018),step(0.47,max(q.x,q.y))), rough:float(1) }, 0,1.30,-0.50);

  // 两段共用同一把刻度，只有水下部分经折射和镜像代理绘制。
  const stripe = step(0.5, fract(positionWorld.y.sub(WY).mul(5).add(0.25)));
  const pole = { albedo:mix(vec3(0.86,0.75,0.42),vec3(0.025),stripe) };
  add(interior, 'poleWet', new BoxGeometry(0.14,WY-floor,0.14,1,16,1), pole, 1.72,(WY+floor)/2,-0.24);
  add(exterior, 'poleDry', new BoxGeometry(0.14,TH-WY,0.14), pole, 1.72,(TH+WY)/2,-0.24);
}
