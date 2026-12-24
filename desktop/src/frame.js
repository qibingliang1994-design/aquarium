/* ================================================================
 * 每帧共享的 uniform（renderGroup：每次 render 调用前更新，所以同一帧里可以换入射面 / 镜像面重画）
 * 速度向量、抖动、上一帧相机都从这里走，所有 pass 读同一份
 * ================================================================ */
import { Matrix4, Vector2, Vector3, Vector4 } from 'three/webgpu';
import { uniform, renderGroup } from 'three/tsl';
import { GLOW } from './dims.js';

const u = (v, type) => uniform(v, type).setGroup(renderGroup);

export const F = {
  vpj:   u(new Matrix4()),          // 带抖动的视图投影
  vp:    u(new Matrix4()),
  pvp:   u(new Matrix4()),          // 上一帧（无抖动）
  ivpj:  u(new Matrix4()),
  cam:   u(new Vector3()),
  pcam:  u(new Vector3()),
  fwd:   u(new Vector3()),
  res:   u(new Vector2(1,1)),
  jitter:u(new Vector2()),          // 抖动把投影向右、向下移了多少像素
  pane:  uniform(0).onObjectUpdate(({ object })=>object.userData.slot?.pane ?? 0),      // 逐物件：所属折射像的入射面 / 镜像面
  mirror:uniform(0).onObjectUpdate(({ object })=>object.userData.slot?.mirror ?? 0),
  multi: u(0),                      // 1 = 同时有多个入射面，片元要逐个判定归属
  time:  u(0),
  ptime: u(0),
  frame: u(0),
  par:   u(0),                      // 镜头这一帧平移造成的远近视差上限（像素）：TAA 用它分清“鱼在动”和“镜头在动”
  day:   u(0),                      // 白天调光权重，随预设和作息渐变
  lamp:  u(1),                      // 缸灯亮度 0..1
  room:  u(1),                      // 室内环境光亮度 0..1
  blue:  u(0),                      // 缸灯的蓝光里有多少能激发荧光（超出白光参考的那部分，light/rig.js 算）
  see:   [u(new Vector3(1,0,0)), u(new Vector3(0,1,0)), u(new Vector3(0,0,1))],   // 缸内底色在当前灯光下的 3×3 修正（按行），白光时为单位矩阵，light/rig.js 的 shiftOf 算
  screen:u(new Vector4(1,1,1,0)),   // 背光屏灯色；w = 0 跟着 lamp 明暗，1 独立
  flow:  u(1),                      // 水流强度（草的摆幅）
  // 诊断开关（验收协议用）
  sandTint:u(new Vector3(1,1,1)),   // 化妆砂反照率倍率：验收用白砂 / 黑砂对照量反弹（改后要 __dt.world.relight()）
  plain: u(0),                      // 1 = 重做过的鱼换成 18% 灰素模：量光照与石头是否一致、查有没有公式画的花纹；2 = 素模且不要鳍
  direct:u(1), gi:u(1), ssgi:u(1), caustic:u(1), weather:u(1), wetline:u(0),
  ...(GLOW && { glow:u(new Vector4()), glowAt:u(new Vector4()) }),      // 发光的逗鱼光点：位置与光强；隔着水面看到的视位置
};

/** 记下全部 uniform，返回退回去的函数。逐物件的两个不算 */
export function keepFrame(){
  const kept = Object.entries(F).filter(([k])=>k!=='pane' && k!=='mirror').flatMap(([,n])=>n).map(n=>[n, n.value?.clone ? n.value.clone() : n.value]);
  return () => { for(const [n,v] of kept) if(n.value?.copy) n.value.copy(v); else n.value = v; };
}

/** 只给定机位、稳定照明的背景复用采样。阻尼停下后矩阵仍有双精度尾差。
 * 始终和本轮首帧比，避免连续微移每帧都过关。灯光变化控制在亮度编码的 1/4 级内。 */
export function trackBackground(){
  const base = new Matrix4();
  let was = /** @type {number[]} */ ([]);
  return (color, clear, K)=>{
    const a = F.vp.value.elements, b = base.elements, s = F.screen.value, now = [F.lamp.value, F.room.value, F.blue.value, s.x, s.y, s.z, s.w, color.r, color.g, color.b, K?.x ?? 1, K?.y ?? 1, K?.z ?? 1];
    let keep = !clear && now.every((v,i)=>Math.abs(v-was[i])<1/1024);
    for(let i=0;keep && i<16;i++) keep = Math.abs(a[i]-b[i])<=2**-23*Math.max(1,Math.abs(a[i]),Math.abs(b[i]));
    if(!keep){
      base.copy(F.vp.value); was = now;
    }
    return keep;
  };
}

const halton = (i, b) => { let f = 1, r = 0; while(i>0){ f /= b; r += f*(i%b); i = Math.floor(i/b); } return r; };
const view = new Matrix4(), proj = new Matrix4();

/** 推进一帧：算抖动与前后两帧矩阵 @param {import('three').PerspectiveCamera} camera */
export function advanceFrame(camera, w, h, time, { jitter=true }={}){
  camera.updateMatrixWorld();
  view.copy(camera.matrixWorld).invert();
  F.pvp.value.copy(F.vp.value); F.pcam.value.copy(F.cam.value); F.ptime.value = F.time.value;
  F.vp.value.multiplyMatrices(camera.projectionMatrix, view);
  const n = (F.frame.value%16)+1;
  proj.copy(camera.projectionMatrix);
  const shift = F.jitter.value.set(jitter ? 0.5-halton(n,2) : 0, jitter ? halton(n,3)-0.5 : 0);
  proj.elements[8] -= shift.x*2/w; proj.elements[9] += shift.y*2/h;
  F.vpj.value.multiplyMatrices(proj, view);
  F.ivpj.value.copy(F.vpj.value).invert();
  F.cam.value.setFromMatrixPosition(camera.matrixWorld);
  camera.getWorldDirection(F.fwd.value);
  F.res.value.set(w,h); F.time.value = time;
  if(F.frame.value===0){ F.pvp.value.copy(F.vp.value); F.pcam.value.copy(F.cam.value); F.ptime.value = time; }
  F.par.value = F.cam.value.distanceTo(F.pcam.value)*camera.projectionMatrix.elements[5]*h/2*0.35;      // 缸内最近与最远处的 1/距离 之差不超过 0.35
  F.frame.value++;
}
