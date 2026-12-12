// @ts-check
import * as THREE from 'three';
import { rand } from '../../utils.js';
import { scaleNormalTex, finAlphaTex } from '../../fish/textures.js';
import { buildFishBody, buildFishFins, profileSampler, injectSwim, fishEyeLayout } from '../../fish/body.js';
import { injectCaustics } from '../../scene/caustics.js';
import { POSE } from './school-views.js';

/* ================================================================
 * 程序化鱼视图（模型加载失败或还没到位时的兜底）：体 / 鳍 / 眼三个 InstancedMesh，
 * 游动形变在顶点着色器里（fish/body.js injectSwim），这里只摆实例矩阵与累加摆尾相位。
 * 接口同 school-views.js；构造里 rand() 与 three 对象的创建顺序同拆分前，别调换。
 * ================================================================ */

/** @typedef {import('./fish-sim.js').FishSim} FishSim */
/** @typedef {import('./species.js').FishSpec} FishSpec */

const _dummy=POSE, _v2=new THREE.Vector3(), _v3=new THREE.Vector3();
const _eyeLocal=new THREE.Matrix4(), _eyeM=new THREE.Matrix4();

export class ProceduralView {
  kind='procedural';
  /** @param {THREE.Group} group @param {FishSpec} spec @param {number} capacity */
  constructor(group, spec, capacity){
    const N=spec.count;
    const bodyGeo=buildFishBody(spec);          // 眼睛已烘入体网格
    const finGeo=buildFishFins(spec, profileSampler(spec.profileH), profileSampler(spec.profileW));
    const anim=new Float32Array(capacity*2);
    for(let i=0;i<N;i++){ anim[i*2]=rand(6.283); anim[i*2+1]=rand(0.8,1.2); }
    for(const g of [bodyGeo, finGeo])
      g.setAttribute('aAnim', new THREE.InstancedBufferAttribute(anim,2));

    this.phaseU={ value: rand(10) };
    const matBody=new THREE.MeshPhysicalMaterial({
      vertexColors:true, roughness:spec.rough, metalness:spec.metal, envMapIntensity:0.9,
      normalMap:scaleNormalTex, normalScale:new THREE.Vector2(spec.scaleI,spec.scaleI),
      iridescence:spec.irid, iridescenceIOR:1.3,
      clearcoat:0.55, clearcoatRoughness:0.35 });
    injectSwim(matBody, spec, this.phaseU, spec.id, false);
    const matFin=new THREE.MeshStandardMaterial({
      vertexColors:true, roughness:0.6, metalness:0.05,
      transparent:true, opacity:spec.finOpacity, alphaMap:finAlphaTex,
      side:THREE.DoubleSide, depthWrite:false });
    injectSwim(matFin, spec, this.phaseU, spec.id, true);

    // 焦散叠加到鱼体（与游动形变合成同一个 onBeforeCompile）
    const swimCompile=matBody.onBeforeCompile;
    injectCaustics(matBody, 0.22, 'fish_'+spec.id);
    const causticCompile=matBody.onBeforeCompile;
    matBody.onBeforeCompile=(/** @type {any} */ sh, /** @type {any} */ r)=>{ causticCompile.call(matBody, sh, r); swimCompile.call(matBody, sh, r); };
    matBody.customProgramCacheKey=()=> 'swimcau_'+spec.id;
    const depthMat=new THREE.MeshDepthMaterial({ depthPacking:THREE.RGBADepthPacking });
    injectSwim(depthMat, spec, this.phaseU, spec.id, false);

    this.mesh=new THREE.InstancedMesh(bodyGeo, matBody, capacity);
    this.mesh.count=N;
    this.mesh.castShadow=true;
    this.mesh.customDepthMaterial=depthMat;
    this.mesh.frustumCulled=false;
    this.finMesh=new THREE.InstancedMesh(finGeo, matFin, capacity);
    this.finMesh.count=N;
    this.finMesh.frustumCulled=false;
    const eye=fishEyeLayout(spec);
    const eyeGeo=new THREE.SphereGeometry(1,10,8);
    const eyeMat=new THREE.MeshPhysicalMaterial({color:0x111216,roughness:0.22,metalness:0.05,clearcoat:0.9,clearcoatRoughness:0.12});
    this.eyeMesh=new THREE.InstancedMesh(eyeGeo, eyeMat, capacity*2);
    this.eyeMesh.count=N*2;
    this.eyeMesh.castShadow=true;
    this.eyeMesh.frustumCulled=false;
    this.eyeInfo=eye;
    /** @type {{value:number}|null} */ this.causticK=matBody.userData.causticK||null;
    group.add(this.mesh); group.add(this.finMesh); group.add(this.eyeMesh);
  }
  adopt(){}
  /** @param {FishSim} sim @param {number} i */
  fish(sim, i){
    const p=sim.pos[i];
    _dummy.position.copy(p);
    _dummy.scale.setScalar(sim.growth[i]);
    _v2.copy(p).add(sim.smv[i]);
    _dummy.lookAt(_v2);
    _dummy.rotateZ(sim.bank[i]);
    _dummy.updateMatrix();
    this.mesh.setMatrixAt(i,_dummy.matrix);
    this.finMesh.setMatrixAt(i,_dummy.matrix);
    const eye=this.eyeInfo;
    for(let ei=0;ei<2;ei++){
      const side=ei===0?1:-1;
      _eyeLocal.makeTranslation(side*eye.x,eye.y,eye.z);
      _eyeLocal.scale(_v3.set(eye.re*0.74,eye.re*0.74,eye.re*0.74));
      _eyeM.multiplyMatrices(_dummy.matrix,_eyeLocal);
      this.eyeMesh.setMatrixAt(i*2+ei,_eyeM);
    }
  }
  /** @param {FishSim} sim */
  finish(sim){
    this.phaseU.value+=sim.phaseStep;
    this.mesh.instanceMatrix.needsUpdate=true;
    this.finMesh.instanceMatrix.needsUpdate=true;
    this.eyeMesh.instanceMatrix.needsUpdate=true;
  }
  /** @param {FishSim} _sim @param {number} i */
  added(_sim, i){ this.mesh.count=i+1; this.finMesh.count=i+1; this.eyeMesh.count=(i+1)*2; }
  /** 亲密度光泽：环境反射与水膜清漆 @param {number} k */
  setGloss(k){
    this.mesh.material.envMapIntensity=0.9+0.7*k;
    this.mesh.material.clearcoat=Math.min(1,0.55+0.3*k);
  }
  pickRay(){ return null; }                    // 程序化鱼按 instanceId 识别（fish-card.js）
  dispose(){
    for(const mesh of [this.mesh, this.finMesh, this.eyeMesh]){
      mesh.geometry.dispose(); mesh.material.dispose(); mesh.customDepthMaterial?.dispose(); mesh.dispose();
    }
  }
}
