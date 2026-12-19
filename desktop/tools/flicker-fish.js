/* 仅在 T6.2 的同鱼诊断页加载。沿用网页自己的鱼材质和游动着色器，网格、底色、实例和步态来自桌面。 */
import { SRGBColorSpace, TextureLoader } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { PhotoFish } from '/src/fish/photo-fish.js';

export async function matchedSchools(schools, roster){
  const models = new GLTFLoader(), textures = new TextureLoader(), parent = schools[0].group.parent;
  for(const s of schools) s.group.visible = false;
  return Promise.all(roster.map(async ({ id, model, count, L })=>{
    if(!model){
      const original = schools.find(s=>s.spec.id===id);
      if(!original?.photo) throw Error('网页缺少原鱼模型 '+id);
      return original;
    }
    const name = 'fish_'+model, path = '/desktop/public/assets/models/'+name+'/';
    const [gltf,map] = await Promise.all([models.loadAsync(path+name+'.gltf'), textures.loadAsync(path+'alb.webp')]);
    const mesh = gltf.scene.getObjectByProperty('isMesh', true);
    const geometry = mesh.geometry, swim = mesh.userData.swim;
    map.flipY = false;
    map.colorSpace = SRGBColorSpace;
    const photo = new PhotoFish({ geometry, swim, map }, { capacity:count, castShadow:L>=0.2, causticK:{ value:0.22 }, speciesId:id });
    // 桌面网格已有眼球、鳃和侧鳍枢轴，保留原始顶点，跳过网页版的补眼与贴鳍。
    for(const key of ['position','normal','uv','_fin','_piv']) photo.geo.setAttribute(key,geometry.getAttribute(key));
    photo.geo.setAttribute('_partDetail',geometry.getAttribute('_detail'));
    photo.geo.setIndex(geometry.index);
    parent.add(photo.group);
    return { spec:{ id }, group:photo.group, photo };
  }));
}
