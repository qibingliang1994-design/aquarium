// @ts-check
import * as THREE from 'three';
import { OrbitControls }   from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { installProgramSort } from './render-sort.js';
import { SHADOW_ONLY_LAYER } from './shadow-layer.js';

/** @param {THREE.WebGLRenderer} renderer */
function roomMap(renderer){
  const pmrem = new THREE.PMREMGenerator(renderer), room = new RoomEnvironment();
  try{ return pmrem.fromScene(room, 0.04); }
  finally{ room.dispose(); pmrem.dispose(); }
}

/** 上下文丢失时解除旧缓冲和贴图的释放监听，保留 CPU 数据供恢复后重传。
 * @param {THREE.Scene} scene @param {THREE.WebGLRenderer} renderer */
function releaseScene(scene, renderer){
  const seen = new Set();
  scene.traverse(o=>{
    if(o instanceof THREE.InstancedMesh) o.dispose();
    const { material, geometry:g } = /** @type {THREE.Mesh} */ (o);
    // 从已编译的 uniform 取贴图，也覆盖 onBeforeCompile 注入的共享纹理。
    for(const m of Array.isArray(material) ? material : [material]){
      if(!m || seen.has(m)) continue;
      seen.add(m);
      const uniforms = /** @type {any} */ (renderer.properties.get(m)).uniforms;
      for(const { value:t } of Object.values(uniforms ?? {})){
        if(t?.isTexture && !t.isRenderTargetTexture && !seen.has(t)){ seen.add(t); t.dispose(); }
      }
    }
    if(!g || seen.has(g)) return;
    seen.add(g);
    // 水草的 dispose 会摘掉借自模板的属性。这里仍需用同一丛草。
    const attrs = o.userData.plant && { ...g.attributes }, index = g.index;
    g.dispose();
    if(attrs){ g.attributes = attrs; g.setIndex(index); }
  });
}

export function createWorld(){
const app = document.getElementById('app'); if(!app) throw new Error('missing #app');
const renderer = new THREE.WebGLRenderer({ antialias:false });
// 触屏设备（手机/平板）GPU 余量小：像素比上限从 2 收到 1.5，交给自动画质阶梯细调
const coarse = matchMedia?.('(pointer:coarse)').matches ?? false;
renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false;             // 由 quality-effects 的 shadowTick 按当前画质档的 shadowHz 限频置 needsUpdate（post-chain 每帧调用）
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.98;
installProgramSort(renderer);                      // 不透明物体按着色器程序分组，少切程序
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x070b10);
scene.fog = new THREE.FogExp2(0x0a2430, 0.052);

const camera = new THREE.PerspectiveCamera(45, innerWidth && innerHeight ? innerWidth/innerHeight : 16/9, 0.015, 60);   // 隐藏窗口里启动时尺寸为 0，无效比例 会传到机位与焦点，恢复后也回不来
camera.position.set(0, 2.6, 8.8);

const controls = new OrbitControls(camera, renderer.domElement);
controls.target.set(0, 0.95, 0);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.08;
controls.maxDistance = 11;
controls.maxPolarAngle = Math.PI * 0.49;

let room = roomMap(renderer);
scene.environment = room.texture;
scene.environmentIntensity = 0.45;

/* ---------- 灯光 ---------- */
const hemi = new THREE.HemisphereLight(0x8fb8c8, 0x1a1410, 0.35);
scene.add(hemi);

const hoodSpot = new THREE.SpotLight(0xfff2dc, 16, 8, 1.02, 0.88, 2);   // 吊灯光源
hoodSpot.position.set(0, 2.06, -0.15);
hoodSpot.castShadow = true;
hoodSpot.shadow.camera.layers.enable(SHADOW_ONLY_LAYER);  // 主相机仍只看第 0 层
hoodSpot.shadow.mapSize.set(1024, 1024);
hoodSpot.shadow.bias = -0.0004;
hoodSpot.shadow.normalBias = 0.02;
hoodSpot.shadow.camera.near = 0.4;
hoodSpot.shadow.camera.far = 6;
const spotTarget = new THREE.Object3D();
spotTarget.position.set(0, 0.7, 0.1);
scene.add(spotTarget);
hoodSpot.target = spotTarget;
scene.add(hoodSpot);

const fillLight = new THREE.DirectionalLight(0xbfd8e0, 0.5);
fillLight.position.set(2, 3, 6);
scene.add(fillLight);

const waterGlow = new THREE.PointLight(0x2e8fb0, 0.9, 5, 2);
waterGlow.position.set(0, 1.45, 0);
scene.add(waterGlow);

const rim = new THREE.DirectionalLight(0x4a6f8a, 0.35);   // 冷色背光，勾轮廓
rim.position.set(-2.5, 2.5, -3.5);
scene.add(rim);

  // 后期链（降尺度场景 → 水体镜头 → 泛光 → 调色）在 post-chain.js，由 main 在建缸之后组装
  return { renderer, scene, camera, controls, hemi, hoodSpot, fillLight, waterGlow, rim,
    releaseGPU(){ room.dispose(); releaseScene(scene, renderer); hoodSpot.shadow.dispose(); },
    restoreGPU(){
      installProgramSort(renderer);
      room = roomMap(renderer);
      renderer.shadowMap.needsUpdate = true;
      return room.texture;
    },
  };
}
