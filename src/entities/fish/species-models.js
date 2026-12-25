// @ts-check
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { prepareFishModel } from '../../fish/glb-style.js';
import { photoSource } from '../../fish/photo-fish.js';
import { sampleToGlb } from '../../fish/fish-sample.js';
import { media, RANK } from '../../systems/media-queue.js';
import { speciesModelPath, speciesSamplePath } from './catalog.js';

// 物种 → GLB 清单在物种目录（catalog.js MODEL_FILES）；这里只负责加载与模板整理
export { speciesModelPath };

/** GLTF → 模板：照片皮原样交出，骨骼模型调色、居中并归一化到物种体长
 * @param {any} gltf @param {{ id:string, L:number }} spec */
function toTemplate(gltf, spec){
  const photo=photoSource(gltf.scene);         // 照片皮：几何/贴图/游动参数原样交给 PhotoFish（头朝 +X，米制，School 按 L 缩放）
  if(photo) return { template:gltf.scene, animations:[], photo };
  const root=prepareFishModel(gltf.scene, spec.id);   // 调色/平滑法线/湿润皮肤
  root.updateMatrixWorld(true);
  const box=new THREE.Box3().setFromObject(root);
  const size=box.getSize(new THREE.Vector3());
  const center=box.getCenter(new THREE.Vector3());
  root.position.set(-center.x,-center.y,-center.z);
  const wrap=new THREE.Group();
  wrap.add(root);
  wrap.scale.setScalar(spec.L/(size.z||size.x||1));
  return { template:wrap, animations:gltf.animations||[] };
}

/** 下载小样（占下载队列的部分）。失败抛错，由调用方改等原件 @param {string} id */
export async function fetchSpeciesSample(id){
  const res=await fetch(/** @type {string} */ (speciesSamplePath(id)));
  if(!res.ok || !res.body) throw new Error(`${res.status}`);
  return new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
}

/** 小样 → 模板，带 sample 标记，原件到了据此替换 @param {Uint8Array} raw @param {{ id:string, L:number }} spec */
export async function parseSpeciesSample(raw, spec){
  return { ...toTemplate(await new GLTFLoader().parseAsync(sampleToGlb(raw), ''), spec), sample:true };
}

// 预加载；返回 map[id]={template,animations,photo?}，失败项为 null（School 回退程序化鱼）
// only/skip 限定物种；rank 是下载级别，先后见 systems/media-queue.js
/** @param {{ id:string, L:number }[]} species
 * @param {{ only?:string[], skip?:string[], onResult?:(id:string,model:any)=>void, rank?:(id:string)=>number }} [opts] */
export function loadSpeciesModels(species, { only, skip, onResult, rank=()=>RANK.OTHER }={}){
  const loader=new GLTFLoader();
  const wanted=species.filter(s=>speciesModelPath(s.id) && (!only||only.includes(s.id)) && (!skip||!skip.includes(s.id)));
  // 每个物种各自兜底：加载器同步抛错（非法地址）、解析失败、整理模板时抛错都以 null 收尾，
  // 不让一种鱼拖垮 Promise.all（启动 await 在等它），该物种回退程序化鱼
  const jobs=wanted.map((/** @type {{id:string,L:number}} */ spec)=>media.add(rank(spec.id), ()=>new Promise((/** @type {(v:any)=>void} */ resolve)=>{
    const fail=(/** @type {any} */ err)=>{ console.warn('[fish] load fail:', spec.id, err?.message ?? err); resolve(null); };
    try{
      loader.load(/** @type {string} */ (speciesModelPath(spec.id)), gltf=>{
        try{ resolve(toTemplate(gltf, spec)); }catch(err){ fail(err); }
      }, undefined, fail);
    }catch(err){ fail(err); }
  }), spec.id).then(model=>{ onResult?.(spec.id,model); return model; }));
  return Promise.all(jobs).then(list=>{
    /** @type {Record<string, any>} */
    const map={};
    wanted.forEach((s,i)=>map[s.id]=list[i]);
    return map;
  });
}
