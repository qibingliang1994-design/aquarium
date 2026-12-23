/* 喂食：鱼食颗粒的模拟与画面。行为接口同主应用的 Feeder（pellets / consume），鱼群模拟直接认 */
import { DodecahedronGeometry, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, Sphere, Vector3 } from 'three/webgpu';
import { attribute, float, normalGeometry, positionGeometry, varying, vec3 } from 'three/tsl';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { HX, HZ, REACH, WY, cm } from './dims.js';
import { mulberry } from './build/kit.js';
import { gMaterial } from './gbuffer.js';
import { DYN_LAYER } from './lamps.js';
import { swallowPoint } from './fish/pellet-contact.js';

const N = 72, LIFE = 26, clamp = (v,a,b) => Math.min(b, Math.max(a, v));
/** @param {{ bedY:(x:number,z:number)=>number, ripple?:any, studio?:boolean, flow?:import('./nature/current.js').Current|null, reach?:number }} o flow：有水流就跟着漂，漂过 reach 不算了 */
export function createFeed({ bedY, ripple, studio=false, flow=null, reach=HX }){
  const q = new Vector3();
  const src = mergeVertices(new DodecahedronGeometry(1, studio ? 2 : 0).deleteAttribute('uv').deleteAttribute('normal')); src.computeVertexNormals();
  const g = new InstancedBufferGeometry(); g.index = src.index; g.setAttribute('position', src.attributes.position); g.setAttribute('normal', src.attributes.normal); g.instanceCount = N; g.boundingSphere = new Sphere(new Vector3(0,WY/2,0), REACH);
  const now = new InstancedBufferAttribute(new Float32Array(N*4), 4), was = new InstancedBufferAttribute(new Float32Array(N*4), 4); g.setAttribute('aNow', now); g.setAttribute('aWas', was);
  const at = n => { const a = attribute(n,'vec4'); return positionGeometry.mul(a.w).add(a.xyz); };
  const mesh = new Mesh(g, gMaterial({ albedo:vec3(0.30,0.15,0.055), rough:float(0.75), position:at('aNow'), prevPosition:at('aWas'), normal:varying(normalGeometry).normalize() }));
  mesh.name = 'food'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.layers.set(DYN_LAYER); mesh.visible = false;
  const items = /** @type {any[]} */ (Array(N).fill(null)), live = /** @type {any[]} */ ([]); let head = 0;
  const feed = {
    mesh, ripple, get pellets(){ live.length = 0; for(const p of items) if(p && !p.eaten && p.age<LIFE) live.push(p); return live; },
    consume(p){ if(p.eaten) return false; p.eaten = 1e-6; return true; },
    /** 在 (x, z) 撒一撮：wafers 片沉底的给底栖鱼 */
    drop(x, z, { n=10, wafers=0, seed }={}){
      ripple?.(x, z);
      const r = seed===undefined ? Math.random : mulberry(seed);
      // 试制礁缸用直径 0.7–1 mm 的浮料，模拟、碰撞和绘制共用尺寸，沉底片仍用原规格。
      for(let k=0;k<n+wafers;k++){ const a = r()*6.283, d = Math.sqrt(r())*0.16; items[head] = { p:new Vector3(clamp(x+Math.cos(a)*d,-HX+0.08,HX-0.08), WY-0.02, clamp(z+Math.sin(a)*d,-HZ+0.08,HZ-0.08)), v:new Vector3(0,-0.03-0.03*r(),0), age:0, eaten:0, ph:r()*6.283, bottom:k>=n, r:studio && k<n ? cm(0.035+0.015*r()) : 0.0085+0.005*r() }; head = (head+1)%N; }
    },
    update(dt, t){
      was.array.set(now.array); was.needsUpdate = true; let any = false;
      for(let i=0;i<N;i++){
        const p = items[i]; if(!p){ now.array[i*4+3] = 0; continue; } any = true; p.age += dt; let s = p.r;
        if(p.eaten){
          p.eaten += dt;
          if(p.eaten>=0.125) s = 0;
          else if(!p.mouth) s *= 1-p.eaten*8;
        } else { s *= clamp((LIFE+2-p.age)/2, 0, 1);
          const floor = bedY(p.p.x,p.p.z)+p.r+0.010;
          if(flow && p.p.y>floor+0.004){ const d = WY-floor, h = clamp((p.p.y-floor)/Math.max(d,0.05),0,1); flow.at(p.p.x, p.p.z, q); q.multiplyScalar((0.40+0.70*h**0.45)*dt); p.p.x += q.x; p.p.z += q.z; if(p.p.x>reach){ items[i] = null; now.array[i*4+3] = 0; continue; } }
          if(p.p.y>floor){ p.v.y += ((p.bottom ? -0.34 : -0.10)-p.v.y)*Math.min(1,dt*2.2); p.p.x = clamp(p.p.x+Math.sin(t*1.7+p.ph)*dt*0.02, -HX+0.05, HX-0.05); p.p.z = clamp(p.p.z+Math.cos(t*1.3+p.ph)*dt*0.014, -HZ+0.05, HZ-0.05); p.p.y = Math.max(floor, p.p.y+p.v.y*dt); }
        }
        if(s<=0){ items[i] = null; now.array[i*4+3] = 0; continue; }
        now.array.set([p.p.x,p.p.y,p.p.z,s], i*4);
      }
      now.needsUpdate = true; mesh.visible = any;
    },
    /** 鱼游完再调：吸食和推开都会挪动颗粒，画面要用同一帧的位置 */
    sync(){
      for(let i=0;i<N;i++){
        const p = items[i]; if(!p) continue;
        // 已吞下的颗粒仍渲染 1/8 秒。先对准唇缝，随后沿弯曲的口腔轴线收进嘴里。
        if(p.mouth) swallowPoint(p.mouth,p.eaten*8,p.r,p.p);
        p.p.toArray(now.array,i*4);
      }
      now.needsUpdate = true;
    },
  };
  return feed;
}
