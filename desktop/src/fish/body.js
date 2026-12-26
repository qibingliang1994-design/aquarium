/* ================================================================
 * 鱼体碰撞：身体 + 中线鳍用一串贴着侧影的球代替（头 / 中 / 尾各站，高身鱼每站竖排几颗），跟着摆尾与弯身走
 * 求解：逐球对玻璃 / 水面 / 砂面 / 硬景取最小平移，Gauss-Seidel 迭代到全部脱离
 * 普通胸腹鳍贴石时会收拢，不计入。长腹鳍触丝在躯干外另拟合一排球
 * ================================================================ */
import { Vector3 } from 'three';

/** @typedef {{ n:number, s:Float32Array, body:Uint8Array, R:number, reach?:number, gait:{ snout:number, len:number, lam:number, amp:number, env:number[] }|null }} Shape
 *  s 每 4 个数一颗球 (x,y,z,r)，模型坐标（未乘缩放）。R 用于提前转向，reach 还覆盖远离鱼身的触丝。 */

/** @param {{ a:number, y:number, w:number, body:boolean }[]} pts 沿体轴位置 a（头大尾小）、高度、半宽 @param {(a:number,y:number)=>[number,number,number]} put
 *  @param {{a:number, y:number, w:number}[]} feelers */
export function fitShape(pts, put, gait=null, feelers=[]){
  let a0 = Infinity, a1 = -Infinity; for(const p of pts){ if(p.a<a0) a0 = p.a; if(p.a>a1) a1 = p.a; }
  const L = a1-a0, slab = (c, h) => { let y0 = Infinity, y1 = -Infinity, b0 = Infinity, b1 = -Infinity, w = 0; for(const p of pts) if(Math.abs(p.a-c)<=h){ if(p.y<y0) y0 = p.y; if(p.y>y1) y1 = p.y; if(p.body){ if(p.w>w) w = p.w; if(p.y<b0) b0 = p.y; if(p.y>b1) b1 = p.y; } } return { y0, y1, b0, b1, w }; };
  const n = 7, step = L/n, out = [], body = [], probes = [];
  for(let i=0;i<n;i++){
    const a = a0+(i+0.5)*step, { y0, y1, b0, b1, w } = slab(a, step/2);
    // 左右触丝各向外张。每站按最远顶点定半径，不填满触丝与身体之间的空隙。
    if(feelers.length){
      const tip = feelers.filter(p=>Math.abs(p.a-a)<=step/2), lo = Math.min(...tip.map(p=>p.y));
      if(lo<y0){
        const y = (lo+Math.max(...tip.map(p=>p.y)))/2;
        probes.push(...put(a,y), Math.max(...tip.map(p=>Math.hypot(p.a-a, p.y-y, p.w))));
      }
    }
    if(!(y1>=y0)) continue;
    const h = (y1-y0)/2, r = Math.max(w, Math.min(h, step*0.62), step*0.5), m = Math.max(1, Math.ceil((2*h-2*r)/(1.5*r))+1);
    for(let k=0;k<m;k++){ const y = m===1 ? (y0+y1)/2 : y0+r+(2*h-2*r)*k/(m-1); out.push(...put(a, y), r); body.push(y>=b0 && y<=b1 ? 1 : 0); }
  }
  const s = new Float32Array(out.concat(probes)), flags = new Uint8Array(s.length/4), pad = gait ? gait.len*0.2 : 0;
  flags.set(body);
  let R = 0, reach = 0;
  for(let i=0;i<s.length;i+=4){
    const r = Math.hypot(s[i],s[i+1],s[i+2])+s[i+3];
    if(i<out.length) R = Math.max(R,r);
    reach = Math.max(reach,r);
  }
  return { n:s.length/4, s, body:flags, R:R+pad, reach:reach+pad, gait };
}

/** 照片鱼：头朝 +X，侧向 z @param {any} geo enhancePhotoGeometry 的产物 @param {any} swim */
export function photoShape(geo, swim){
  const P = geo.attributes.position, F = geo.attributes._fin, pts = [], feelers = [];
  for(let i=0;i<P.count;i++){
    const part = Math.round(F.getX(i));
    if(part<=3 || part===6) pts.push({ a:P.getX(i), y:P.getY(i), w:Math.abs(P.getZ(i)), body:part===0 });
    else if(part===5 && swim.filament) feelers.push({ a:P.getX(i), y:P.getY(i), w:Math.abs(P.getZ(i)) });
  }
  return fitShape(pts, (a,y)=>[a,y,0], { snout:swim.snout, len:swim.length, lam:swim.lambda, amp:swim.amp, env:swim.env ?? [0.02,-0.08,0.16], hinge:swim.hinge }, feelers);
}
/** 没有网格时的等效鱼形（单测、资产缺失）：体长 L、体高 H、体厚取高的一半，头朝 +X */
export function specShape(spec){
  const pts = []; for(let i=0;i<=24;i++){ const u = i/24, h = spec.H/2*Math.sqrt(Math.max(0.05, 1-(1.6*u-0.6)**2)); for(const k of [-1,0,1]) pts.push({ a:(0.5-u)*spec.L, y:k*h, w:h*0.5, body:true }); }
  return fitShape(pts, (a,y)=>[a,y,0], { snout:spec.L/2, len:spec.L, lam:0.95, amp:0.7, env:[0.015,-0.07,0.16] });
}

const GX = [0.0469101,0.2307653,0.5,0.7692347,0.9530899], GW = [0.1184634,0.2393143,0.2844444,0.2393143,0.1184634], line = { x:0, z:0, c:1, s:0 };
/** 转弯时尾段比前段晚弯多少，存在相位的整数部分里：波形只看相位的小数，加几个整圈画面不变，逐实例数据就不用加宽，碰撞、吃食、验收读到的也都是同一个姿态
 * lag = (尾段弯曲 − 前段弯曲) × 体长；整数部分为 0 就是前后弯得一样，定姿和没有 hinge 的鱼都是这样 */
export const FINE = 512;
/** @param {number} cyc 0–1 的摆尾相位 @param {number} lag */
export const pack = (cyc, lag) => cyc+Math.round(lag*FINE);
/** @param {number} v */ export const phaseOf = v => v-Math.floor(v);
/** @param {number} v */ export const lagOf = v => Math.floor(v)/FINE;
/** 从 a 到 b 由 0 线性升到 1、之后保持 1 的曲率，积到 u 处转过多少 */
const ramp = (u, a, b) => { const c = (u<a ? a : u>b ? b : u)-a; return c*c/(2*(b-a))+(u>b ? u-b : 0); };
/** 体轴弯成的弧线在体轴位置 a 处的点与朝向。波形与弯曲给的是斜率，沿弧长积分 → 中线不伸长，截面只转不剪。与 swim.wgsl.js 的 fSpine 同一算法
 *  hinge = [a,b,c,d]（占全长）：头部 a 之前不弯，b 之后弯足，c 到 d 逐渐换成尾段的弯曲；b 处的朝向就是游动方向，头往里探、尾往里收。没有 hinge 就整条弯成一段圆弧
 *  @param {{ snout:number, len:number, lam:number, amp:number, env:number[], hinge?:number[] }} G @returns {{ x:number, z:number, c:number, s:number }} 模块级复用；c、s = 转角的余弦、正弦 */
export function spineAt(G, a, cyc, amp, bend){
  const k = amp*G.amp, w = 6.2831853, [e0,e1,e2] = G.env, a0 = G.snout-0.35*G.len, h = a-a0, H = G.hinge, aft = H ? bend+lagOf(cyc)/G.len : bend, lead = H ? (H[1]-H[0])/2 : 0;
  const arc = u => { if(!H) return bend*(u-0.35); const t = ramp(u,H[2],H[3]); return bend*(ramp(u,H[0],H[1])-lead-t)+aft*t; };
  const slope = x => { const u = (G.snout-x)/G.len, f = w*(u/G.lam-cyc); return -k*((e1+2*e2*u)*Math.sin(f)+(e0+e1*u+e2*u*u)*w/G.lam*Math.cos(f))-arc(u)*G.len; };
  let cx = 0, cz = 0; for(let i=0;i<5;i++){ const m = slope(a0+h*GX[i]), r = GW[i]/Math.sqrt(1+m*m); cx += r; cz += r*m; }
  const m = slope(a), r = 1/Math.sqrt(1+m*m); line.x = a0+h*cx; line.z = G.len*k*(e0+e1*0.35+e2*0.1225)*Math.sin(w*(0.35/G.lam-cyc))+h*cz; line.c = r; line.s = r*m; return line;
}

const off = new Float32Array(256*4), g = new Vector3();
/** 把各球摆到当前姿态（相对鱼心，已旋转缩放）。q 四元数，st = 步态 [相位, 幅度, 弯曲] @returns {Float32Array} 模块级复用 */
export function poseShape(sh, q, k, cyc, amp, bend, out=off){
  const { s, n, gait:G } = sh, x = q.x, y = q.y, z = q.z, w = q.w;
  for(let i=0;i<n;i++){
    const o = i*4, b = s[o+1]; let a = s[o], c = s[o+2];
    if(G){ const l = spineAt(G, a, cyc, amp, bend); a = l.x-l.s*c; c = l.z+l.c*c; }
    const tx = 2*(y*c-z*b), ty = 2*(z*a-x*c), tz = 2*(x*b-y*a);
    out[o] = (a+w*tx+y*tz-z*ty)*k; out[o+1] = (b+w*ty+z*tx-x*tz)*k; out[o+2] = (c+w*tz+x*ty-y*tx)*k; out[o+3] = s[o+3]*k;
  }
  return out;
}

/** @typedef {{ field:ReturnType<typeof import('./field.js').createField>, ground:(x:number,z:number)=>number, rise?:(x:number,z:number)=>number, half:{x:number,z:number}, top:number }} Space */
/** 当前姿态的最小余量（负 = 穿入）。kind 同时给出是哪一类 @param {Space} S */
export function clearance(S, sh, P, p, hard=false){
  const rise = S.rise ?? flat;
  const r = { solid:Infinity, sand:Infinity, glass:Infinity, top:Infinity };
  for(let i=0;i<sh.n;i++){
    const o = i*4, x = p.x+P[o], y = p.y+P[o+1], z = p.z+P[o+2], R = P[o+3];
    r.glass = Math.min(r.glass, S.half.x-Math.abs(x)-R, S.half.z-Math.abs(z)-R); { const k = rise(x,z); r.sand = Math.min(r.sand, (y-S.ground(x,z))/k-R); } if(sh.body[i] || hard) r.top = Math.min(r.top, S.top-y-R); r.solid = Math.min(r.solid, S.field.dist(x,y,z)-R);
  }
  return r;
}

/** 坡面修正 1/cosθ：球心到坡面的垂距 = 竖直落差 × cosθ，只按竖直算，下坡一侧会陷进砂里 */
const flat = () => 1;
const EPS = 1e-4;
/** 把 p 推到所有球都脱离的位置。finTop：背鳍也不许出水（换气的鱼只管身体） @returns {boolean} 迭代内解出 */
export function resolve(S, sh, P, p, finTop, push, iters=14){
  const { field, ground, rise=flat, half, top } = S, n = sh.n; let free = true;
  for(let it=0;it<iters;it++){
    free = true; const near = field.count>0 && field.dist(p.x,p.y,p.z)<(sh.reach ?? sh.R)*push.k+0.02;
    for(let i=0;i<n;i++){
      const o = i*4, R = P[o+3]; let x = p.x+P[o], y = p.y+P[o+1], z = p.z+P[o+2];
      if(x+R>half.x+EPS){ p.x -= x+R-half.x; free = false; } else if(x-R<-half.x-EPS){ p.x += -half.x-x+R; free = false; }
      if(z+R>half.z+EPS){ p.z -= z+R-half.z; free = false; } else if(z-R<-half.z-EPS){ p.z += -half.z-z+R; free = false; }
      if((finTop || sh.body[i]) && y+R>top+EPS){ p.y -= y+R-top; free = false; }
      const h = ground(x,z)+R*rise(x,z)-y; if(h>EPS){ p.y += h; free = false; }
      if(!near) continue;
      x = p.x+P[o]; y = p.y+P[o+1]; z = p.z+P[o+2]; const d = R-field.dist(x,y,z);
      if(d>EPS){ free = false; if(field.grad(g,x,y,z)>1e-9){ p.addScaledVector(g, d+EPS); push.n.add(g); push.hit = true; } }
    }
    if(free) return true;
  }
  return false;
}
