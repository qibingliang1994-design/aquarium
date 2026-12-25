// @ts-check
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

// 水体 pass 在 alpha 写入光源覆盖率。先筛选再降采样，避免把旁边的白砂混入光晕。
// 两级柔光交给链尾调色合成，不回写场景，不需要全分辨率混合 pass。
/** @param {import('three/addons/postprocessing/ShaderPass.js').ShaderPass} grade */
export function createBloom(grade){
  const levels=Array.from({length:3},()=>new THREE.WebGLRenderTarget(1,1,{ type:THREE.HalfFloatType, depthBuffer:false }));
  levels.forEach((rt,i)=>{ rt.texture.name=`bloom.${i}`; });
  const mat=new THREE.ShaderMaterial({
    depthTest:false, depthWrite:false,
    uniforms:{ tSrc:{ value:null }, uStep:{ value:new THREE.Vector2() }, uExtract:{ value:true } },
    vertexShader:`varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`,
    fragmentShader:`
      varying vec2 vUv;
      uniform sampler2D tSrc;
      uniform vec2 uStep;
      uniform bool uExtract;
      vec3 tap(vec2 offset){
        vec4 s=texture2D(tSrc,vUv+uStep*offset);
        if(!uExtract) return s.rgb;
        float peak=max(s.r,max(s.g,s.b));
        return min(s.rgb,vec3(4.))*s.a*smoothstep(0.45,1.15,peak);
      }
      void main(){
        vec3 c=tap(vec2(-1.,-1.))+tap(vec2(-1.,1.))+tap(vec2(1.,-1.))+tap(vec2(1.,1.));
        gl_FragColor=vec4(c*0.25,1.);
      }`,
  });
  const quad=new FullScreenQuad(mat);
  class Bloom extends Pass {
    needsSwap=false;
    /** @param {number} w @param {number} h */
    setSize(w,h){
      levels.forEach((rt,i)=>rt.setSize(Math.max(1,Math.round(w/(4<<i))),Math.max(1,Math.round(h/(4<<i)))));
    }
    /** @param {THREE.WebGLRenderer} renderer @param {THREE.WebGLRenderTarget} write @param {THREE.WebGLRenderTarget} read */
    render(renderer,write,read){
      for(const rt of levels){
        mat.uniforms.tSrc.value=read.texture;
        mat.uniforms.uExtract.value=rt===levels[0];
        mat.uniforms.uStep.value.set(0.25/rt.width,0.25/rt.height);
        renderer.setRenderTarget(rt);
        quad.render(renderer);
        read=rt;
      }
    }
    dispose(){ levels.forEach(rt=>rt.dispose()); mat.dispose(); quad.dispose(); }
  }
  const pass=Object.assign(new Bloom(), { material:mat });
  grade.uniforms.tGlow={ value:levels[1].texture };
  grade.uniforms.tHalo={ value:levels[2].texture };
  grade.uniforms.uBloom={ get value(){ return pass.enabled ? 0.22 : 0; } };
  return pass;
}
