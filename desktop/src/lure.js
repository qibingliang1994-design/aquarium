/* 逗鱼的光点：跟着光标在水里走的一小粒亮光。追逐由共用模拟的 lureAcc 算，这里只管它在哪、长什么样 */
import { IcosahedronGeometry, Mesh, Sphere, Vector3 } from 'three/webgpu';
import { float, positionGeometry, uniform, vec3 } from 'three/tsl';
import { GLOW, HX, HZ, OPEN, REACH, WY, cm } from './dims.js';
import { F } from './frame.js';
import { warpPoint } from './optics.js';
import { gMaterial } from './gbuffer.js';
import { DYN_LAYER } from './lamps.js';

/** 半径约 4 毫米；活动的竖直面靠近前景，鱼从后面过来也看得清 */
const R = cm(GLOW ? 0.2 : 0.4), DEPTH = HZ*0.42, RANGE = 1.25, UNDER = WY-0.24;          // 俯看池塘时活动面是水面下一层
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** 水里的射线落在光点活动面上的位置 @param {{ o:number[], d:number[] }} ray @returns {number[]|null} */
export function lureSpot({ o, d }){
  if(OPEN ? d[1]>-1e-3 : d[2]>-1e-3) return null; const t = Math.max(0, OPEN ? (UNDER-o[1])/d[1] : (DEPTH-o[2])/d[2]);
  return [o[0]+d[0]*t, o[1]+d[1]*t, o[2]+d[2]*t];
}

/** @param {{ bedY:(x:number,z:number)=>number }} o */
export function createLure({ bedY }){
  const at = uniform(new Vector3()), was = uniform(new Vector3()), size = uniform(0), before = uniform(0), glow = uniform(1), g = new IcosahedronGeometry(R, 3); g.boundingSphere = new Sphere(new Vector3(0,WY/2,0), REACH);
  const mesh = new Mesh(g, gMaterial({ albedo:GLOW ? vec3(1,0.62,0.26) : vec3(1,0.80,0.42), emissive:float(GLOW ? 45 : 60).mul(glow), position:positionGeometry.mul(size).add(at), prevPosition:positionGeometry.mul(before).add(was) }));
  mesh.name = 'lure'; mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.layers.set(DYN_LAYER); mesh.visible = false;
  const goal = new Vector3(), p = new Vector3(); let on = false, placed = false, k = 0, flash = 0, flare = 0; const push = new Vector3();
  const lure = {
    mesh, p, range:RANGE, onNibble:/** @type {(()=>void)|null} */ (null),
    /** 鱼读的强度，还没落点时为 0 */
    get k(){ return placed ? k : 0; }, get on(){ return on; },
    /** 光晕的强度，随呼吸和被咬时的一闪变 */ get shine(){ return mesh.visible ? glow.value : 0; },
    set(/** @type {boolean} */ v){ on = v; if(v) placed = false; },
    /** 指到哪里 @param {number[]|null} q @param {any} [field] 硬景距离场，光点不进石头 */
    aim(q, field){
      if(!q) return; goal.set(clamp(q[0], -HX+0.1, HX-0.1), q[1], clamp(q[2], -HZ+0.1, HZ-0.1)); goal.y = clamp(goal.y, bedY(goal.x,goal.z)+0.1, WY-0.08);
      if(field?.count) for(let i=0;i<4;i++){ const gap = field.dist(goal.x, goal.y, goal.z)-0.08; if(gap>=0 || field.grad(push, goal.x, goal.y, goal.z)<1e-9) break; goal.addScaledVector(push, -gap); }
      if(!placed){ p.copy(goal); placed = true; }
    },
    nibble(){ flash = 1; lure.onNibble?.(); },
    /** 拍片用的光强，与缸灯同一单位；scale 是光点的大小，池塘里离得远要放大 */ power:0.05, scale:1, /** 拍片用：看得见的光相对鱼追的那个点错开多少 */ shift:new Vector3(),
    /** 拍片用：不受活动面限制，直接放到那里 @param {number[]} q */ put(q){ p.set(q[0], q[1], q[2]); goal.copy(p); placed = true; },
    /** 只在 ?glow 时调：把光点交给光照。cam 在水面以上时另算折射后的视位置，屏幕空间阴影要用 @param {number[]} cam */
    shed(cam){ const v = at.value; F.glow.value.set(v.x, v.y, v.z, mesh.visible ? lure.power*glow.value : 0); F.glowAt.value.set(...(OPEN && cam[1]>WY ? warpPoint(v.toArray(), cam, 4) : v.toArray()), 1); },
    /** @param {number} dt @param {number} t */
    update(dt, t){
      was.value.copy(at.value); before.value = size.value;
      k += ((on ? 1 : 0)-k)*Math.min(1, dt*4); if(!on && k<0.02) k = 0; mesh.visible = placed && k>0; if(!mesh.visible) return;
      p.lerp(goal, 1-Math.exp(-dt*9)); at.value.set(p.x+Math.sin(t*1.7)*0.008, p.y+Math.sin(t*2.3)*0.012, p.z).add(lure.shift);
      // 拍片时整个画面都靠它照亮，被咬时照原样闪就成了灯在跳：改成几格里缓缓亮一点
      flash *= Math.exp(-dt*5); flare = GLOW ? flare+(flash-flare)*(1-Math.exp(-dt*14)) : flash;
      size.value = k*(1+0.06*Math.sin(t*4.6)+0.35*flare)*lure.scale; glow.value = k*(0.9+0.1*Math.sin(t*3.1)+(GLOW ? 0.45 : 0.9)*flare);
    },
  };
  return lure;
}
