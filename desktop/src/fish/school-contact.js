/* ================================================================
 * 独立样板（studio）鱼与同缸鱼之间的硬接触：投喂时抢同一颗饵料，鱼心仍隔得远，身体却叠在一起
 * 外形：沿体轴 12 站，每站一根竖直胶囊，上下端取本站躯干 + 背臀尾鳍的最高最低点，半径取本站躯干半宽（不小于站距的 0.55，站间不留缝）。
 *   神仙鱼这种高扁菱形，背腹鳍的高度全在胶囊里，横向球串那种只包躯干中段的漏洞不再有。普通 Phase 4 鱼沿用避障球串（每颗球是退化的胶囊）。
 * 求解：逐对取最深的胶囊交叠，按体积反比分摊推开（小鱼让得多），消掉相向的法向速度；接近到余量以内时先给一点平滑的分离速度，
 *   拥挤处不必每帧硬推。迭代到本帧所有配对脱离。只处理至少一方是 studio 的配对，Phase 4 默认模式不经过这里。
 * ================================================================ */
import { Quaternion, Vector3 } from 'three';
import { poseShape, resolve } from './body.js';

const STRIDE = 32, STATIONS = 12, ITERS = 32;
/** 预分离：间隙小于 MARGIN 个体长（取两者中较短的）时，按接近程度消去 DAMP 比例的相向法向速度，再加分离速度，KICK = 贴上时每秒加多少个体长每秒。
 *  第 39 批起 KICK 由 60 降到 20：斥力过大时抢食的鱼一直被推开，礁缸小丑鱼 900 帧投喂窗口一口都吃不到 */
const T = { MARGIN:0.3, KICK:20, DAMP:1 };
const q = new Quaternion(), normal = new Vector3(), g = new Vector3(), ca = new Vector3(), cb = new Vector3();
const push = { n:new Vector3(), hit:false, k:1 };
const clamp01 = v => v<0 ? 0 : v>1 ? 1 : v;

/** 胶囊外形（模型坐标，头朝 +X）。s 每两颗球一根胶囊：(x,y,z,r) 上端、(x,y,z,r) 下端 @param {any} geo 带 _fin 部位号 @param {any} swim */
export function fitCapsules(geo, swim, n=STATIONS){
  const P = geo.attributes.position, F = geo.attributes._fin, part = i => Math.round(F.getX(i));
  // 躯干 0、背鳍 1、臀鳍 2、尾鳍 3。胸腹鳍贴石时会收拢，眼球在头侧以内，都不计。
  let a0 = Infinity, a1 = -Infinity;
  for(let i=0;i<P.count;i++) if(part(i)<=3){ const x = P.getX(i); if(x<a0) a0 = x; if(x>a1) a1 = x; }
  const step = (a1-a0)/n, y0 = new Float32Array(n).fill(Infinity), y1 = new Float32Array(n).fill(-Infinity), wb = new Float32Array(n), wf = new Float32Array(n);
  for(let i=0;i<P.count;i++){
    const k = part(i); if(k>3) continue;
    const j = Math.min(n-1, Math.floor((P.getX(i)-a0)/step)), y = P.getY(i), z = Math.abs(P.getZ(i));
    if(y<y0[j]) y0[j] = y; if(y>y1[j]) y1[j] = y;
    if(k===0) wb[j] = Math.max(wb[j], z); else wf[j] = Math.max(wf[j], z);
  }
  const s = [];
  for(let j=0;j<n;j++){
    if(!(y1[j]>=y0[j])) continue;
    const a = a0+(j+0.5)*step, r = Math.max(wb[j] || wf[j], step*0.55);
    // 端头是半球：只缩进半个半径，鳍尖一圈的四角也包得住
    const top = Math.max((y0[j]+y1[j])/2, y1[j]-r*0.5), bot = Math.min((y0[j]+y1[j])/2, y0[j]+r*0.5);
    s.push(a,top,0,r, a,bot,0,r);
  }
  const f = new Float32Array(s); let R = 0;
  for(let i=0;i<f.length;i+=4) R = Math.max(R, Math.hypot(f[i],f[i+1],f[i+2])+f[i+3]);
  const gait = { snout:swim.snout, len:swim.length, lam:swim.lambda, amp:swim.amp, env:swim.env ?? [0.02,-0.08,0.16], hinge:swim.hinge };
  return { n:f.length/4, s:f, R:R+swim.length*0.06, gait };   // 摆尾弯身让尾端最多偏出约 6% 体长
}

/** 避障球串 → 退化胶囊（两端同一点），给没有独立外形的 Phase 4 鱼用 @param {import('./body.js').Shape} sh */
export function sphereCapsules(sh){
  const s = new Float32Array(sh.n*8);
  for(let i=0;i<sh.n;i++) for(let k=0;k<2;k++) s.set(sh.s.subarray(i*4,i*4+4), i*8+k*4);
  return { n:sh.n*2, s, R:sh.R, gait:sh.gait };
}

/** 两线段最近点（Ericson 5.1.9），结果写进 ca、cb */
function closest(P, i, Q, j, pa, pb){
  const ax = pa.x+P[i], ay = pa.y+P[i+1], az = pa.z+P[i+2], dx = P[i+4]-P[i], dy = P[i+5]-P[i+1], dz = P[i+6]-P[i+2];
  const bx = pb.x+Q[j], by = pb.y+Q[j+1], bz = pb.z+Q[j+2], ex = Q[j+4]-Q[j], ey = Q[j+5]-Q[j+1], ez = Q[j+6]-Q[j+2];
  const rx = ax-bx, ry = ay-by, rz = az-bz, a = dx*dx+dy*dy+dz*dz, e = ex*ex+ey*ey+ez*ez, f = ex*rx+ey*ry+ez*rz;
  let s = 0, t = 0;
  if(a<=1e-12 && e<=1e-12){ s = 0; t = 0; }
  else if(a<=1e-12){ t = clamp01(f/e); }
  else{
    const c = dx*rx+dy*ry+dz*rz;
    if(e<=1e-12) s = clamp01(-c/a);
    else{
      const b = dx*ex+dy*ey+dz*ez, den = a*e-b*b;
      s = den>1e-12 ? clamp01((b*f-c*e)/den) : 0; t = (b*s+f)/e;
      if(t<0){ t = 0; s = clamp01(-c/a); } else if(t>1){ t = 1; s = clamp01((b-c)/a); }
    }
  }
  ca.set(ax+dx*s, ay+dy*s, az+dz*s); cb.set(bx+ex*t, by+ey*t, bz+ez*t);
}

/**
 * @param {any[]} schools createWorld 的鱼群
 * @param {import('./body.js').Space} space 硬景，推开后仍须合法
 * @returns {((dt:number)=>{ pairs:number, depth:number, first:number, stuck:number }) & { measure:()=>{ depth:number, a:string, b:string } }} 每步在模拟之后调用，返回本步推开的配对数、首轮（模拟刚走完）与最后一轮的最大交叠；
 *   measure() 不改任何状态，只量当前姿态下涉及 studio 鱼的最深交叠（场景单位，负 = 间隙），给单测和实机探针用
 */
export function schoolContact(schools, space){
  const shapes = new Map(schools.map(s=>[s, s.view.contact ?? sphereCapsules(s.view.shape)]));
  const fish = schools.flatMap(s=>Array.from({ length:s.spec.count }, (_,i)=>({
    s, i, o:i*STRIDE, p:s.pos[i], C:shapes.get(s), P:new Float32Array(shapes.get(s).n*4), B:new Float32Array(shapes.get(s).n*2), ready:false, k:1, idx:-1,
  })));
  const active = fish.filter(a=>a.s.view.studio); active.forEach((a,i)=>{ a.idx = i; });
  function pose(a){
    if(a.ready) return;
    const f = a.s.view.inst, o = a.o;
    a.k = f[o+3]; poseShape(a.C, q.fromArray(f,o+4), f[o+3], f[o+8], f[o+9], f[o+10], a.P);
    // 每根胶囊的包围球（中点、半长 + 半径），逐对细算前先用它剔掉不可能更深的组合
    const { P, B } = a;
    for(let i=0;i<P.length;i+=8){
      const j = i/2, dx = P[i+4]-P[i], dy = P[i+5]-P[i+1], dz = P[i+6]-P[i+2];
      B[j] = P[i]+dx/2; B[j+1] = P[i+1]+dy/2; B[j+2] = P[i+2]+dz/2; B[j+3] = Math.hypot(dx,dy,dz)/2+P[i+3];
    }
    a.ready = true;
  }
  // 沿法线挪 step，硬景会把它推回一部分。返回实际沿法线走了多少（与 step 同号的部分），推不出合法位置就不动、返回 0
  function move(a, step){
    const { p, s, o } = a, { shape, inst } = s.view;
    g.copy(p).addScaledVector(normal, step);
    push.k = inst[o+3]; push.n.set(0,0,0); push.hit = false;
    const P = poseShape(shape, q.fromArray(inst,o+4), inst[o+3], inst[o+8], inst[o+9], inst[o+10]);
    if(!resolve(s.view.space ?? space,shape,P,g,true,push)) return 0;
    const done = (g.x-p.x)*normal.x+(g.y-p.y)*normal.y+(g.z-p.z)*normal.z;
    p.copy(g).toArray(inst,o);
    const v = s.vel[a.i], speed = v.dot(normal);
    if(speed*step<0) v.addScaledVector(normal,-speed);
    return step>0 ? Math.max(0,done) : Math.min(0,done);
  }
  /** 一对鱼当前最深的胶囊交叠（负 = 间隙），法线指向 a */
  function deepest(a, b){
    let depth = -Infinity;
    const { B:A } = a, { B } = b, ox = a.p.x-b.p.x, oy = a.p.y-b.p.y, oz = a.p.z-b.p.z;
    for(let i=0;i<a.P.length;i+=8) for(let j=0;j<b.P.length;j+=8){
      const u = i/2, w = j/2, reach = A[u+3]+B[w+3]-Math.hypot(A[u]-B[w]+ox, A[u+1]-B[w+1]+oy, A[u+2]-B[w+2]+oz);
      if(reach<=depth) continue;
      closest(a.P, i, b.P, j, a.p, b.p);
      const d = ca.distanceTo(cb), h = (a.P[i+3]+a.P[i+7])/2+(b.P[j+3]+b.P[j+7])/2;
      if(h-d<=depth) continue;
      depth = h-d;
      if(d>1e-9) normal.subVectors(ca,cb).divideScalar(d); else normal.subVectors(a.p,b.p).normalize();
    }
    if(normal.lengthSq()<0.5) normal.set(0,0,1);
    return depth;
  }
  /** 逐对遍历：至少一方是 studio，粗筛包围球后摆姿态 */
  function each(fn){
    for(const a of active) for(const b of fish){
      if(a===b || b.idx>=0 && b.idx<a.idx) continue;
      const r = a.C.R*a.s.view.inst[a.o+3]+b.C.R*b.s.view.inst[b.o+3];
      if(a.p.distanceToSquared(b.p)>r*r) continue;
      pose(a); pose(b); fn(a,b);
    }
  }
  const solve = dt=>{
    for(const a of fish) a.ready = false;
    let left = 0, pairs = 0, first = 0, stuck = 0;
    for(let k=0;k<ITERS;k++){
      let hit = false; left = 0;
      each((a,b)=>{
        // 进入余量先给分离速度，真交叠才硬推
        const L = Math.min((a.C.gait?.len ?? a.C.R)*a.k, (b.C.gait?.len ?? b.C.R)*b.k), margin = L*T.MARGIN, depth = deepest(a,b);
        if(depth<=-margin) return;
        // 小鱼夹在两条大鱼之间时，按体积推会反复撞向另一侧。多轮仍未分开就由双方平摊余量。
        const va = (a.C.R*a.k)**3, vb = (b.C.R*b.k)**3, wa = k>=8 ? 0.5 : vb/(va+vb), wb = 1-wa;
        if(k===0 && dt>0){
          // 余量内按接近程度消去相向的法向速度（切向不动，鱼还能贴着邻鱼绕到饵料），再加一点平滑斥力
          const near = clamp01((depth+margin)/margin)**2, va1 = a.s.vel[a.i], vb1 = b.s.vel[b.i];
          const closing = Math.min(0, va1.dot(normal)-vb1.dot(normal))*near*T.DAMP, kick = near*L*T.KICK*dt;
          va1.addScaledVector(normal, kick*wa-closing*wa); vb1.addScaledVector(normal, -kick*wb+closing*wb);
        }
        if(depth<=0) return;
        hit = true; pairs++; left = Math.max(left, depth); if(k===0) first = Math.max(first, depth);
        const need = depth+L*0.004, n = normal.clone();
        const ma = move(a, need*wa); normal.copy(n); const mb = move(b, -need*wb); normal.copy(n);
        // 硬景挡回的那一截交给另一方补齐
        const rest = need-ma+mb;
        if(rest>need*0.05){ const extra = ma<need*wa*0.95 ? -move(b, -rest) : move(a, rest); normal.copy(n); if(extra<rest*0.5) stuck++; }
      });
      if(!hit) break;
    }
    return { pairs, depth:left, first, stuck };
  };
  return Object.assign(solve, {
    measure(){
      for(const a of fish) a.ready = false;
      const worst = { depth:-Infinity, a:'', b:'' };
      each((a,b)=>{ const d = deepest(a,b); if(d>worst.depth) Object.assign(worst, { depth:d, a:`${a.s.spec.id}#${a.i}`, b:`${b.s.spec.id}#${b.i}` }); });
      return worst;
    },
  });
}
