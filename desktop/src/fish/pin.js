/* ================================================================
 * 摆拍：把某条鱼定在指定位置与姿态，其余照常渲染。只用于取图与验收（debug.js 挂到 __dt），正式界面不调用
 * 模拟照常推进，每帧算完后改写这条鱼的逐实例数据；当前帧与上一帧写成一样 → 运动向量为零，不会留拖影。给了 go 就沿直线匀速游（F5.3 量残影用），这时上一帧照实写
 * ================================================================ */
import { Euler, Quaternion } from 'three/webgpu';
import { GLASS, HZ, PANE, WY, cm } from '../dims.js';
import { warpPoint } from '../optics.js';
import { phaseOf } from './body.js';
import { STRIDE } from './world.js';

const HALF = STRIDE/2, q = new Quaternion(), e = new Euler();
/** @typedef {{ id:string, i?:number, p:number[], yaw?:number, pitch?:number, roll?:number, cyc?:number, amp?:number, bend?:number, open?:number, flap?:number, flapAmp?:number, dorsal?:number, pelvic?:number, solo?:boolean, go?:number[]|null, beat?:number, blind?:boolean }} Pin
 *  p 位置；yaw = 0 时头朝 +X，正值转向镜头（+Z）；cyc / amp / bend 摆尾相位、幅度、弯身；solo 把其余的鱼藏起来；go 每秒位移，beat 每秒摆尾次数；blind = 故意不写上一帧位置，做残影的反例 */
const REST = { i:0, yaw:0, pitch:0, roll:0, cyc:0.15, amp:0.3, bend:0, open:0.6, flap:0, flapAmp:0, dorsal:1, pelvic:0.5, solo:true };

/** @param {any} ctx 同 installDebug */
export function createPin({ fish, camera }){
  let pin = /** @type {any} */ (null), moved = false; const step = fish.update, last = new Float32Array(HALF);                 // last：这条鱼上一帧的数据。模拟先改写过同一处，不能从数组里取
  const find = id => { const s = fish.schools.find(o=>o.spec.id===id); if(!s) throw new Error(`这口缸里没有 ${id}`); return s; };
  const write = () => {
    for(const s of fish.schools){
      const a = s.view.inst, mine = s.spec.id===pin.id; for(let i=0;i<s.spec.count;i++){ const o = i*STRIDE; if(mine && i===pin.i) continue; if(pin.solo) a[o+3] = a[o+HALF+3] = 0; }
      if(!mine) continue;
      const o = pin.i*STRIDE, G = s.view.gait; e.set(pin.roll, -pin.yaw-(G ? 0 : -Math.PI/2), pin.pitch, 'YZX'); q.setFromEuler(e);
      if(s.view.motion) s.view.jaw.fill(0, pin.i*4+2, pin.i*4+4);
      // 定姿只传圈内相位。接近整圈时 Float32 会舍入到 1，不能让它被解读为尾段弯曲。
      const phase = Math.fround(phaseOf(pin.cyc));
      a.set([...pin.p, pin.scale ?? s.view.k*s.sim.growth[pin.i], q.x, q.y, q.z, q.w, ...(G ? [phase === 1 ? 0 : phase, pin.amp, pin.bend, pin.open, pin.flap, pin.flapAmp, pin.dorsal, pin.pelvic] : [pin.cyc, 0, 0, pin.i%2 ? -1 : 1, 1, 0, 0, 0])], o); if(moved && !pin.blind) a.set(last, o+HALF); else a.copyWithin(o+HALF, o, o+HALF); last.set(a.subarray(o, o+HALF));
    }
    fish.touch();
  };
  fish.update = (dt, ...a) => { step(dt, ...a); if(!pin) return; moved = !!pin.go; if(moved){ pin.p = pin.p.map((v,k)=>v+pin.go[k]*dt); pin.cyc += (pin.beat ?? 2)*dt; } write(); };
  const api = {
    /** 定住一条鱼；null 放开 @param {Pin|null} o */
    pin(o){ moved = false; pin = o && { ...REST, ...o }; if(pin) write(); else for(const s of fish.schools){ const a = s.view.inst; for(let i=0;i<s.spec.count;i++) a[i*STRIDE+3] = s.view.k*s.sim.growth[i]; } return pin; },
    /** 规格 4.1 的四个鱼机位。side / front / backlit 让体长占画面宽 fill；glass 的 gap 是离前玻璃几厘米，square = 正对玻璃看，否则 45°；mouth / belly / top / tail 拍最容易做差的几处 @param {'side'|'front'|'backlit'|'glass'|'mouth'|'belly'|'top'|'tail'} kind */
    shot(kind, id, { i=0, at=/** @type {number[]} */ ([0,1.15,0.45]), fill=0.6, gap=2, square=false, w=1920, project, look, ...rest }){
      const s = find(id), L = s.spec.L*s.sim.growth[i], out = HZ+GLASS+1.7; const [x] = at; let [,y,z] = at, cam, tgt = /** @type {number[]} */ ([]), yaw = 0, half = L/2;
      if(kind==='glass'){ const b = s.view.shape.s; let r = 0; for(let k=3;k<b.length;k+=4) r = Math.max(r, b[k]); z = HZ-cm(gap)-Math.min(r*s.view.k, L*0.12); cam = square ? [x, y, out] : [x-1.75, y+0.05, z+1.75]; tgt = [x,y,z]; }
      else if(kind==='front'){ yaw = Math.PI/3; cam = [x, y+0.04, out]; tgt = [x+Math.cos(yaw)*L*0.22, y, z+Math.sin(yaw)*L*0.22]; }
      else if(kind==='backlit'){ y = Math.min(WY-0.28-s.spec.H/2, 1.5); cam = [x+0.15, y-1.05, out-0.2]; tgt = [x-L*0.16, y, z]; half = L*0.36; }
      else if(kind==='mouth'){ yaw = rest.yaw ?? Math.PI*0.24; const r = L*0.40; cam = [x+Math.cos(yaw)*r, y-0.06, out]; tgt = [x+Math.cos(yaw)*r, y, z+Math.sin(yaw)*r]; half = L*0.17; }       // 吻、嘴、鳃盖的微距
      else if(kind==='tail'){ yaw = rest.yaw ?? 0.2; const r = -L*0.30; cam = [x+Math.cos(yaw)*r, y+0.03, out]; tgt = [x+Math.cos(yaw)*r, y, z+Math.sin(yaw)*r]; half = L*0.17; }                  // 尾柄与尾鳍根
      else if(kind==='belly' || kind==='top'){ const s1 = kind==='belly' ? -1 : 1; rest.roll = rest.roll ?? (kind==='belly' ? -0.2 : 0.62); y = kind==='belly' ? 1.45 : 0.95; cam = [x, y+s1*(kind==='belly' ? 2.6 : 1.25), out]; tgt = [x,y,z]; }                                                       // 略侧倾，从斜下 / 斜上看腹面与背面：光照仍在正常范围
      else { cam = [x, y, out]; tgt = [x,y,z]; }
      const P = api.pin({ id, i, p:[x,y,z], yaw, ...rest }); let fov = 12; const tgt0 = tgt; tgt = warpPoint(tgt, cam, PANE.FRONT);       // 对准折射后的视位置，斜看时鱼才在画面中央
      // 视角按折射后的视位置解：投影宽与 tan(fov/2) 成反比，两轮即准。front 机位沿用侧面的视角，头部大小与侧面可比
      const span = kind==='front' ? [[x-half,y,z],[x+half,y,z]] : kind==='mouth' || kind==='tail' ? [[tgt0[0]-half,y,z],[tgt0[0]+half,y,z]] : [[x-half,y,z],[x+half,y,z]].map(p=>p.map((c,k)=>k===0 ? x+(c-x)*Math.cos(yaw) : k===2 ? z+(p[0]-x)*Math.sin(yaw) : c));
      for(let n=0;n<3;n++){ look(cam,tgt,fov); camera.updateMatrixWorld(); const [a,b] = span.map(p=>project(p,PANE.FRONT)); fov = 2*Math.atan(Math.tan(fov*Math.PI/360)*Math.abs(a[0]-b[0])/(w*fill))*180/Math.PI; }
      look(cam,tgt,fov); return { pos:cam, tgt, fov, pin:P, L };
    },
    ids:() => fish.schools.map(s=>({ id:s.spec.id, n:s.spec.count, L:s.spec.L, k:s.view.k, growth:Array.from(s.sim.growth.slice(0,s.spec.count)) })),
  };
  return api;
}
