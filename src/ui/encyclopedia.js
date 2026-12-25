// @ts-check
import * as THREE from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { SPECIES } from '../entities/fish/species.js';
import { SPECIES_META } from '../entities/fish/species-meta.js';
import { scaleNormalTex, finAlphaTex } from '../fish/textures.js';
import { buildFishBody, buildFishFins, profileSampler, fishEyeLayout } from '../fish/body.js';
import { decorateFishMaterial } from '../fish/glb-style.js';
import { ecologyTags, mixNote } from '../entities/fish/ecology.js';
import { speciesModelPath } from '../entities/fish/species-models.js';

/* ---------- 鱼类图鉴数据与视图 ---------- */
export { SPECIES_META };   // 数据已移到 entities/fish/species-meta.js，这里保留旧导出
/** 当前鱼群的混养冷知识（体长与显示名取自物种表） @param {Record<string, number>} fish */
export function mixNoteFor(fish){
  return mixNote(fish, { lengths:Object.fromEntries(SPECIES.map(s=>[s.id, s.L])),
    names:Object.fromEntries(Object.entries(SPECIES_META).map(([id,m])=>[id, m.name])) });
}
const speciesGrid=/** @type {HTMLElement} */ (document.getElementById('speciesGrid'));
function renderEncyclopedia(){
  speciesGrid.innerHTML=SPECIES.map(spec=>{
    const m=SPECIES_META[spec.id];
    return `<article class="species-card">
      <div class="species-art ${m.className}"><canvas class="species-preview" data-species="${spec.id}" aria-label="${m.name}三维模型预览"></canvas></div>
      <div class="species-body">
        <div class="species-title"><h3>${m.name}</h3><span class="species-count" data-count="${spec.id}"></span></div>
        <p class="species-latin">${m.latin}</p>
        <p class="species-eco">${(ecologyTags(spec.id) ?? []).map(t=>`<span>${t}</span>`).join('')}</p>
        <p class="species-desc">${m.desc}</p>
        <dl class="species-meta">
          <div><dt>活动水层</dt><dd>${m.zone}</dd></div>
          <div><dt>成鱼体长</dt><dd>${m.size}</dd></div>
          <div><dt>性格</dt><dd>${m.behavior}</dd></div>
          <div><dt>食性</dt><dd>${m.diet}</dd></div>
        </dl>
      </div>
    </article>`;
  }).join('');
}

/** 条数与"当前水族箱已收录"跟随当前水景（此前写死物种默认条数与 9 种）。只改文字，不重建卡片——
 * 重建会换掉预览 canvas，渲染缓存全部失效 @param {Record<string, number>} fish */
export function syncEncyclopediaCounts(fish){
  if(!speciesGrid.childElementCount) renderEncyclopedia();
  let present=0;
  for(const el of /** @type {NodeListOf<HTMLElement>} */ (speciesGrid.querySelectorAll('[data-count]'))){
    const n=fish[el.dataset.count ?? ''] ?? 0;
    el.textContent=n>0 ? `${n} 条` : '不在此缸';
    el.classList.toggle('is-absent', n<=0);
    el.closest('.species-card')?.classList.toggle('is-absent', n<=0);
    if(n>0) present++;
  }
  const sc=document.getElementById('speciesCount'); if(sc) sc.textContent=String(present);
  const mn=document.getElementById('mixNote');
  if(mn){ const t=mixNoteFor(fish); mn.textContent=t ?? ''; mn.hidden=!t; }
}
/* ---------- 图鉴与鱼缸共用模板。克隆骨架和材质，摆预览姿态不会改动缸里的鱼 ---------- */
function procedural(/** @type {any} */ spec){
  const bodyGeo=buildFishBody(spec);
  const finGeo=buildFishFins(spec, profileSampler(spec.profileH), profileSampler(spec.profileW));
  const bodyMat=new THREE.MeshPhysicalMaterial({
    vertexColors:true, roughness:spec.rough, metalness:spec.metal, envMapIntensity:0.85,
    normalMap:scaleNormalTex, normalScale:new THREE.Vector2(spec.scaleI,spec.scaleI),
    iridescence:spec.irid, iridescenceIOR:1.3, clearcoat:0.55, clearcoatRoughness:0.35,
  });
  const finMat=new THREE.MeshStandardMaterial({
    vertexColors:true, roughness:0.6, metalness:0.05, transparent:true, opacity:spec.finOpacity,
    alphaMap:finAlphaTex, side:THREE.DoubleSide, depthWrite:false,
  });
  const group=new THREE.Group();
  group.add(new THREE.Mesh(bodyGeo,bodyMat));
  group.add(new THREE.Mesh(finGeo,finMat));
  const eye=fishEyeLayout(spec);
  const eyeGeo=new THREE.SphereGeometry(1,12,8);
  const eyeMat=new THREE.MeshPhysicalMaterial({color:0x111216,roughness:0.22,metalness:0.05,clearcoat:0.9,clearcoatRoughness:0.12});
  for(const side of [1,-1]){
    const e=new THREE.Mesh(eyeGeo,eyeMat);
    e.position.set(side*eye.x,eye.y,eye.z);
    e.scale.setScalar(eye.re*0.74);
    group.add(e);
  }
  return group;
}

function previewOf(/** @type {any} */ spec, /** @type {any} */ model, /** @type {number} */ aspect){
  const photo=!!model?.photo;
  const group=model ? clone(photo ? model.template : model.template.children[0]) : procedural(spec);
  if(model){
    group.traverse((/** @type {any} */ obj)=>{
      if(!obj.isMesh) return;
      obj.visible=true; obj.frustumCulled=false;
      obj.material=obj.material.clone();
      obj.material.side=THREE.DoubleSide;
      if(photo){ obj.material.transparent=false; obj.material.alphaTest=0.5; obj.material.depthWrite=true; }
      else decorateFishMaterial(obj.material);
    });
    const clips=/** @type {THREE.AnimationClip[]} */ (model.animations);
    const idle=clips.find(c=>/swimming_normal/i.test(c.name)) ?? clips.find(c=>/swim/i.test(c.name))
      ?? clips.find(c=>c.name.toLowerCase()==='idle') ?? clips[0];
    if(idle){
      const mixer=new THREE.AnimationMixer(group);
      mixer.clipAction(idle).play();
      mixer.update(0.136);
    }
  }
  const bounds=new THREE.Box3().setFromObject(group);
  const size=bounds.getSize(new THREE.Vector3());
  const max=Math.max(size.x,size.y,size.z);
  if(!Number.isFinite(max)||max<=0) throw new Error('鱼模型尺寸无效');
  group.position.sub(bounds.getCenter(new THREE.Vector3()));
  const root=new THREE.Group();
  root.add(group);
  // 当前机位可见高度约 1.10，给高鳍和有厚度的鱼留出透视余量。转向后侧视宽度取 z。
  root.scale.setScalar(Math.min(1.38/max, 0.93/size.y, 0.93*aspect/(photo ? size.x : size.z)));
  root.rotation.y=photo ? 0 : Math.PI/2;
  return root;
}

// 所有卡片共用一个离屏上下文。卡片只留静帧，内容或尺寸没变时不再绘制。
const entries=new Map();
let pendingFrame=0;
/** @type {THREE.WebGLRenderer|null} */
let renderer=null;
const camera=new THREE.PerspectiveCamera(28,1,0.01,10);
const scene=new THREE.Scene();
function setup(){
  camera.position.set(0,0.04,2.2);
  camera.lookAt(0,0,0);
  const key=new THREE.DirectionalLight(0xffffff,2.4);
  key.position.set(1.5,2.2,3.2);
  const fill=new THREE.DirectionalLight(0x55c9e8,1.15);
  fill.position.set(-2,0.7,-1.4);
  scene.add(new THREE.HemisphereLight(0xbfefff,0x10232c,1.7),key,fill);
  const r=new THREE.WebGLRenderer({ antialias:true, alpha:true, powerPreference:'low-power' });
  r.setClearColor(0x000000,0);
  r.toneMapping=THREE.ACESFilmicToneMapping;
  r.toneMappingExposure=1.08;
  return r;
}

function releasePreviewRenderer(){
  if(!renderer) return;
  renderer.dispose();
  renderer.forceContextLoss();
  renderer=null;
  scene.clear();
}

/** @param {Record<string,any>} models */
export function renderEncyclopediaPreviews(models){
  cancelAnimationFrame(pendingFrame);
  let index=0;
  function draw(){
    if(!speciesGrid.getClientRects().length){ releasePreviewRenderer(); return; }
    while(index<SPECIES.length){
      const spec=SPECIES[index++], id=spec.id, model=models[id];
      const canvas=/** @type {HTMLCanvasElement} */ (speciesGrid.querySelector(`canvas[data-species="${id}"]`));
      const dpr=Math.min(window.devicePixelRatio,2), w=Math.round(canvas.clientWidth*dpr), h=Math.round(canvas.clientHeight*dpr);
      const prev=entries.get(id);
      if(!w || !h || (prev?.model===model && prev?.w===w && prev?.h===h)) continue;
      const label=SPECIES_META[id].name;
      try{
        renderer ??= setup();
        const fish=previewOf(spec,model,w/h);
        scene.add(fish);
        try{
          if(renderer.domElement.width!==w || renderer.domElement.height!==h) renderer.setSize(w,h,false);
          camera.aspect=w/h; camera.updateProjectionMatrix();
          renderer.render(scene,camera);
          canvas.width=w; canvas.height=h;
          canvas.getContext('2d')?.drawImage(renderer.domElement,0,0);
        }finally{
          scene.remove(fish);
          fish.traverse((/** @type {any} */ o)=>{
            if(!o.isMesh) return;
            o.material.dispose(); o.skeleton?.dispose();
            if(!model) o.geometry.dispose();
          });
        }
        entries.set(id,{ model,w,h,loaded:!!model && !model.sample,error:model===null });
        canvas.setAttribute('aria-label',label+(model && !model.sample?'模型预览':model===null?'示意模型，原模型加载失败':'示意模型，正在加载'));
      }catch(err){
        entries.set(id,{ error:true });
        canvas.setAttribute('aria-label',label+'预览失败');
        console.warn('[fish] 图鉴预览失败',id,err);
      }
      // 每帧一张，打开时先交还交互，关掉后不再占用显卡。
      if(index<SPECIES.length){ pendingFrame=requestAnimationFrame(draw); return; }
      break;
    }
    releasePreviewRenderer();
  }
  pendingFrame=requestAnimationFrame(draw);
}
export function modelPreviewStats(){
  return SPECIES.filter(spec=>speciesModelPath(spec.id)).map(({id})=>{
    const entry=entries.get(id);
    return { id, loaded:!!entry?.loaded, error:!!entry?.error };
  });
}
