// @ts-check
import { BufferGeometry, Color, Float32BufferAttribute, Uint32BufferAttribute } from 'three';
import { rrange } from '../../utils.js';

/* ================================================================
 * 程序化高模水草 · 几何。不用贴图，全部由生长规则长出来：
 * 茎按节生长、越靠顶端节越密；叶序交错；老叶平展下垂并脱落，新叶小而直立；宽叶有厚度和叶背主脉。
 * 一个"单元"是几株长得不同的草，交给 plants.js 实例化成一丛。原点为根、+Y 向上，尺寸与旧版各类型一致
 *
 * 顶点属性：position / normal / color；uv（u 整数部分 = 叶序号、小数 = 横跨叶宽，v 沿叶长；茎全 0）；
 * aLeaf = (叶脉型, 叶龄 0 老 → 1 新, 长宽比, 叶片自身颤动的幅度)。着色见 plant-hd-mat.js
 * ================================================================ */

/** @typedef {[number,number,number]} V3 */
/** @typedef {()=>number} Rng */
/** @typedef {{ p:number[], n:number[], uv:number[], c:number[], lf:number[], i:number[], leaves:number, tier:number }} Sheet */

/** 叶脉型：1 羽状（宽叶），2 平行（带叶、针叶），3 极小的圆叶（轮廓在片元里裁）；加 10 = 叶背 */
export const VEIN = { pinnate:1, parallel:2, tiny:3, under:10 };

const { sin, cos, tan, min, max, abs, hypot, PI, pow, sqrt } = Math;
const RAD = PI/180, GOLD = 137.5*RAD;
/** @type {V3} */ const UP = [0,1,0];
const add = (/** @type {V3} */ a, /** @type {V3} */ b, k=1) => /** @type {V3} */ ([a[0]+b[0]*k, a[1]+b[1]*k, a[2]+b[2]*k]);
const mul = (/** @type {V3} */ a, /** @type {number} */ k) => /** @type {V3} */ ([a[0]*k, a[1]*k, a[2]*k]);
const dot = (/** @type {V3} */ a, /** @type {V3} */ b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross = (/** @type {V3} */ a, /** @type {V3} */ b) => /** @type {V3} */ ([a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]]);
const unit = (/** @type {V3} */ a) => mul(a, 1/(hypot(a[0],a[1],a[2]) || 1));
const flat = (/** @type {number} */ a) => /** @type {V3} */ ([cos(a),0,sin(a)]);
const lerp = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ t) => a+(b-a)*t;
const smooth = (/** @type {number} */ x) => { const t=min(max(x,0),1); return t*t*(3-2*t); };
/** 绕单位轴 k 转 a 弧度 @param {V3} v @param {V3} k @param {number} a @returns {V3} */
function rot(v, k, a){
  const c=cos(a), s=sin(a), x=cross(k,v), d=dot(k,v)*(1-c);
  return [v[0]*c+x[0]*s+k[0]*d, v[1]*c+x[1]*s+k[1]*d, v[2]*c+x[2]*s+k[2]*d];
}
/** 近似正态（三个均匀数之和） */
const gauss = (/** @type {Rng} */ r, s=1) => (r()+r()+r()-1.5)*2*s;
/** 任取一个垂直于 d 的方向 @param {V3} d */
const side = d => unit(cross(d, abs(d[1])<0.9 ? UP : [1,0,0.13]));

/** @param {number} [tier] 面数档 @returns {Sheet} */
export const sheet = (tier=0) => ({ p:[], n:[], uv:[], c:[], lf:[], i:[], leaves:0, tier });

/* ---------- 面数档：0 最细 → 3 最省（哪档画质用哪档见 systems/shore-lod.js 的 plantTier） ----------
 * 各档共用同一套生长过程和随机序列，只从最细档的叶脊、叶宽上隔行隔列取点，
 * 所以每片叶的位置、大小、弯法都不变，换档时轮廓对得上，只是曲线变粗 */
export const TIERS = 4;
const ROWS = [1,0.65,0.5,0.28], MIN_ROWS = [2,4,3,2], SIDES = [6,5,4,3], TUBE_STEP = [1,1,2,3];
/** 横向分几格：按最细档的格数（6 宽叶 / 4 中叶 / 2 针叶）查 @type {Record<number, number[]>} */
const COLS = { 6:[6,4,4,2], 4:[4,4,2,2], 2:[2,2,1,1] };
/** 极小的圆叶：格数、行数；从 drop 档起隔片去叶，剩下的放大 grow 倍补上 */
const TINY = { cols:[2,1,1,1], rows:[9,2,1,1], drop:3, grow:1.42 };
/** 从 0..n 里近似等距取 k+1 个下标，左右对称，首尾都在 @param {number} n @param {number} k */
const picks = (n, k) => Array.from({ length:k+1 }, (_,i)=>i*2<=k ? Math.round(i*n/k-1e-6) : n-Math.round((k-i)*n/k-1e-6));

/* ---------- 颜色：老 / 中 / 新 三档叶龄 ---------- */
const lin = (/** @type {number} */ hex) => /** @type {V3} */ (new Color(hex).toArray());
const mix3 = (/** @type {V3} */ a, /** @type {V3} */ b, /** @type {number} */ t) => /** @type {V3} */ ([lerp(a[0],b[0],t), lerp(a[1],b[1],t), lerp(a[2],b[2],t)]);
/** @param {number[]} hex 老、中、新 @returns {(f:number)=>V3} */
function ramp(hex){
  const [a,b,c]=hex.map(lin);
  return f => f<0.5 ? mix3(a,b,max(f,0)*2) : mix3(b,c,min(f,1)*2-1);
}

/* ---------- 叶形：v 0 叶基 → 1 叶尖，返回 0..1 的相对半宽 ---------- */
/** 两头收尖：a 越小叶基越钝，b 越小叶尖越钝 @param {number} a @param {number} b @param {number} [foot] 叶基最小宽度 */
export function oval(a, b, foot=0.05){
  const top=a/(a+b), k=1/(pow(top,a)*pow(1-top,b));
  return (/** @type {number} */ v) => max(k*pow(max(v,0),a)*pow(max(1-v,0),b), v<0.5 ? foot : 0.004);
}
/** 带叶：基部略窄，中段等宽，末段收成钝尖 */
const strap = (/** @type {number} */ v) => (0.62+0.38*smooth(v/0.25))*(v>0.82 ? sqrt(max(1-((v-0.82)/0.18)**2, 0.0004)) : 1);
const full = () => 1;

/** 叶长方向的分段位置：两头密、中间匀，叶尖才圆 @param {number} n */
const rowsOf = n => Array.from({ length:n+1 }, (_,i)=>lerp(i/n, 0.5-0.5*cos(PI*i/n), 0.45));

/**
 * 一片叶。p 起点、t 走向、n 叶面朝向；L 长、W 宽；bend 总弯角（正 = 叶尖下垂）、bp 弯曲集中到叶尖的程度；
 * twist 扭转、turn 侧弯、fold V 形折角、curl 叶缘下卷、wave 叶缘起伏、wf 起伏次数；
 * keep：最省档也不许省掉这片（草毯靠它撑满占地）；thick > 0 时做成有厚度的闭合叶片，叶背带主脉的棱
 * @param {Sheet} o
 * @param {{ p:V3, t:V3, n:V3, L:number, W:number, shape:(v:number)=>number, rows:number, cols:number, col:V3, tip?:V3, age:number, kind:number,
 *   bend?:number, bp?:number, twist?:number, turn?:number, fold?:number, curl?:number, wave?:number, wf?:number, ph?:number, thick?:number, flutter?:number, keep?:boolean }} q
 */
export function leaf(o, q){
  const { shape, cols, col, tip=col, age, kind, bend=0, bp=1, twist=0, turn=0, fold=0, curl=0, wave=0, wf=3, ph=0, flutter=0 }=q, thick=o.tier>1 ? 0 : q.thick ?? 0;
  const serial=o.leaves++, tier=o.tier, tiny=kind===VEIN.tiny, id=serial%96+1, tf=tan(fold);
  let { L, W, p:root }=q;
  if(tiny && tier>=TINY.drop && !q.keep){ if((serial*0.618034)%1<0.55) return; L*=TINY.grow; W*=TINY.grow; root=add(q.p,unit(q.t),-(L-q.L)/2); }   // 以叶心为准放大，不往外撑
  const vs=rowsOf(q.rows), sub=L>0.12 ? 3 : 1, ratio=L/W;
  const keep=picks(q.rows, tiny ? min(q.rows,TINY.rows[tier]) : max(min(MIN_ROWS[tier],q.rows),Math.round(q.rows*ROWS[tier])));
  const cs=picks(cols, (tiny ? TINY.cols : COLS[cols])[tier]);
  let t=unit(q.t), n=unit(add(q.n, t, -dot(q.n,t))), p=root, prev=0;
  /** @type {{ p:V3, n:V3, s:V3, v:number }[]} */ const S=[];
  for(const v of vs){
    for(let k=0;k<sub && v>0;k++){
      const a=prev+(v-prev)*k/sub, b=prev+(v-prev)*(k+1)/sub, turnBy=-bend*(pow(b,bp)-pow(a,bp)), s=cross(t,n);
      t=rot(t,s,turnBy); n=rot(n,s,turnBy);
      if(turn) t=rot(t,n,turn*(b-a));
      if(twist) n=rot(n,t,twist*(b-a));
      t=unit(t); n=unit(add(n,t,-dot(n,t))); p=add(p,t,L*(b-a));
    }
    prev=v; S.push({ p, n, s:cross(t,n), v });
  }
  const F=keep.map(i=>S[i]);
  for(const under of thick ? [0,1] : [0]){
    const base=o.p.length/3, C=cs.length;
    for(const r of F){
      const w=shape(r.v)*W/2, env=min(1,4*r.v)*min(1,5*(1-r.v));                  // 起伏到叶基、叶尖收平，叶尖才不打结
      for(const j of cs){
        const u=-1+2*j/cols, au=abs(u), x=u*w;
        let z=au*w*tf-curl*u*u*w;
        if(wave) z+=wave*pow(au,1.5)*env*sin(ph+wf*2*PI*r.v+(u>0 ? 1.9 : 0)+0.7*sin(ph*3+r.v*5));
        if(under) z-=(thick*sqrt(max(1-au*au*au,0))+(j*2===cols ? thick*2.4*(1-r.v*0.8) : 0))*min(1,w/(W*0.12));
        const P=add(add(r.p,r.s,x),r.n,z), k=pow(r.v,0.85);
        o.p.push(...P); o.n.push(0,0,0);
        o.uv.push(id+0.002+0.996*(j/cols), max(r.v,0.0004));
        o.c.push(lerp(col[0],tip[0],k), lerp(col[1],tip[1],k), lerp(col[2],tip[2],k));
        o.lf.push(kind+(under ? VEIN.under : 0), age, ratio, flutter);
      }
    }
    const from=o.i.length;
    for(let i=0;i<F.length-1;i++) for(let j=0;j<C-1;j++){
      const a=base+i*C+j, b=a+1, d=a+C, e=d+1;
      const f=(i+j)%2 ? [a,b,e,a,e,d] : [a,b,d,b,e,d];
      if(under) f.reverse();
      o.i.push(...f);
    }
    smoothNormals(o, base, from);
  }
}

/** 按面积加权求平滑法线（只算 from 之后新加的面） @param {Sheet} o @param {number} base @param {number} from */
function smoothNormals(o, base, from){
  const { p, n, i }=o;
  for(let k=from;k<i.length;k+=3){
    const a=i[k]*3, b=i[k+1]*3, c=i[k+2]*3;
    const g=cross([p[b]-p[a],p[b+1]-p[a+1],p[b+2]-p[a+2]], [p[c]-p[a],p[c+1]-p[a+1],p[c+2]-p[a+2]]);
    for(const v of [a,b,c]){ n[v]+=g[0]; n[v+1]+=g[1]; n[v+2]+=g[2]; }
  }
  for(let v=base*3;v<p.length;v+=3){
    const l=hypot(n[v],n[v+1],n[v+2]);
    if(l>1e-14){ n[v]/=l; n[v+1]/=l; n[v+2]/=l; }
    else{ n[v]=0; n[v+1]=1; n[v+2]=0; }
  }
}

/** 茎 / 叶柄 / 根茎：沿折线的细管。r 与 pts 等长 @param {Sheet} o @param {V3[]} pts @param {number[]} r @param {number} sides @param {V3} c0 @param {V3} [c1] */
export function tube(o, pts, r, sides, c0, c1=c0){
  const step=TUBE_STEP[o.tier], last=pts.length-1;
  if(step>1 && last>1){ const at=picks(last, Math.ceil(last/step)); pts=at.map(i=>pts[i]); r=at.map(i=>r[i]); }
  sides=min(sides,SIDES[o.tier]);
  const base=o.p.length/3, m=pts.length;
  /** @type {V3} */ let n=[0,0,0];
  for(let i=0;i<m;i++){
    const t=unit(add(pts[min(i+1,m-1)], pts[max(i-1,0)], -1));
    n=i ? unit(add(n,t,-dot(n,t))) : side(t);
    const b=cross(t,n), c=mix3(c0,c1,i/(m-1));
    for(let j=0;j<sides;j++){
      const a=2*PI*j/sides, d=add(mul(n,cos(a)), b, sin(a));
      o.p.push(...add(pts[i],d,r[i])); o.n.push(...d); o.uv.push(0,0); o.c.push(...c); o.lf.push(0,0.5,0,0);
    }
  }
  for(let i=0;i<m-1;i++) for(let j=0;j<sides;j++){
    const a=base+i*sides+j, b=base+i*sides+(j+1)%sides;
    o.i.push(a,b,b+sides, a,b+sides,a+sides);
  }
}

/** @param {Sheet} o */
export function toGeometry(o){
  const g=new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(o.p,3));
  g.setAttribute('normal', new Float32BufferAttribute(o.n,3));
  g.setAttribute('uv', new Float32BufferAttribute(o.uv,2));
  g.setAttribute('color', new Float32BufferAttribute(o.c,3));
  g.setAttribute('aLeaf', new Float32BufferAttribute(o.lf,4));
  g.setIndex(new Uint32BufferAttribute(o.i,1));
  return g;
}

/** @param {any} g */
export const toStats = g => ({ tris:(g.index ?? g.attributes.position).count/3 });

/* ================================================================
 * 有茎草
 * ================================================================ */

/**
 * 一根茎：逐节向上长，走向慢变弯曲并向光；节间越靠顶端越短；每节 whorl 片叶，逐节错开 step 度。
 * f 是叶龄（0 茎基老叶 → 1 顶芽）。depth > 0 是侧枝
 * @param {Sheet} o @param {Rng} rng @param {any} q @param {V3} p @param {V3} d @param {number} H @param {number} [depth] @param {number} [t0]
 */
function stem(o, rng, q, p, d, H, depth=0, t0=0){
  const { cmin=0.3, from=0 }=q, seg=[];
  for(let z=0;z<H;){ const s=q.node*rrange(rng,0.8,1.2)*(cmin+(1-cmin)*smooth((H-z)/q.crowd)); seg.push(max(s,q.node*0.16)); z+=seg[seg.length-1]; }
  /** @type {V3[]} */ const P=[p], T=[]; let dir=unit(d), k=unit([gauss(rng),gauss(rng),gauss(rng)]);
  for(const s of seg){
    k=unit(add(k,[gauss(rng),gauss(rng),gauss(rng)],0.45));
    dir=unit(add(rot(dir, unit(cross(dir,k)), q.wob*rrange(rng,0.3,1)), UP, q.trop));
    P.push(add(P[P.length-1],dir,s)); T.push(dir);
  }
  T.push(dir);
  const n=P.length, size=depth ? 0.78 : 1, nodes=P.map((_,i)=>i);
  // 节处略鼓：每节夹一圈稍粗的环
  const rad=nodes.map(i=>q.r*size*(1-0.55*i/n)*(i%2 ? 1.12 : 0.96));
  tube(o, P, rad, q.sides ?? 5, q.stem(t0), q.stem(1));
  let az=rng()*7;
  const forks=new Set();
  if(!depth) for(let b=0;b<(q.branch ?? 0);b++) forks.add(Math.floor(lerp(n*0.25, n*0.62, rng())));
  for(let i=1;i<n;i++){
    const f=t0+(1-t0)*i/(n-1), left=n-1-i, s=side(T[i]), b=cross(T[i],s);
    az+=q.step*RAD+gauss(rng,0.16);
    const w=Math.round(rrange(rng,q.whorl[0],q.whorl[1]));
    for(let j=0;j<w && f>=from;j++){
      if(f<0.24 && rng()<q.shed*(1-f/0.24)) continue;                     // 茎基老叶脱落
      const a=az+2*PI*j/w+gauss(rng,0.1), out=add(mul(s,cos(a)),b,sin(a));
      const L=q.L*rrange(rng,0.85,1.15)*(0.8+0.2*smooth(f/0.35))*min(1,q.tip+(1-q.tip)*left/q.grow)*size;
      const e=q.e0+(q.e1-q.e0)*smooth((f-0.15)/0.85)+0.32*max(0,1-left/3)+gauss(rng,0.13);
      const c=q.col(f+gauss(rng,0.05)), young=max(0,1-left/4), shade=rrange(rng,0.88,1.12);
      leaf(o, { p:add(P[i],out,q.r*0.5), t:add(mul(out,cos(e)),T[i],sin(e)), n:add(mul(T[i],cos(e)),out,-sin(e)),
        L, W:L*q.ratio*rrange(rng,0.9,1.1), shape:q.shape, rows:q.rows, cols:q.cols, col:mul(c,shade*0.94), tip:mul(q.col(min(1,f+0.12)),shade),
        age:f, kind:q.kind, bend:q.bend*rrange(rng,0.4,1.5)*(1.25-0.8*f), bp:1.3, twist:gauss(rng,q.tw), turn:gauss(rng,0.18),
        fold:q.fold*rrange(rng,0.5,1.4)+0.16*young, curl:q.curl*rrange(rng,0.2,1.5), wave:(q.wave ?? 0)*L, wf:rrange(rng,1.5,3), ph:rng()*7,
        flutter:L>0.06 ? L*0.035 : 0 });
    }
    if(forks.has(i)){
      const a=az+PI/2, out=add(mul(s,cos(a)),b,sin(a));
      stem(o, rng, q, P[i], add(mul(out,0.75),T[i]), max(H*(1-i/n)*rrange(rng,0.6,1), q.node*4), 1, max(0.15,f*0.85));
    }
  }
}

/** 几株高矮不同的茎站成一小撮 @param {Rng} rng @param {number} tier @param {any} q @param {number} n @param {number} R @param {[number,number]} H @param {number} [lean] */
function bunch(rng, tier, q, n, R, H, lean=0.12){
  const o=sheet(tier), a0=rng()*7;
  for(let i=0;i<n;i++){
    const h=flat(a0+i*GOLD+gauss(rng,0.2)), r=R*sqrt((i+0.4)/n);
    // 第一株取满高：画质和水深都按单元最高处钳制
    stem(o, rng, q, mul(h,r), add(UP,h,lean*rrange(rng,0.2,1)*(0.3+r/R)), i ? rrange(rng,H[0],H[1]) : H[1]);
  }
  return toGeometry(o);
}

/**
 * 修剪成圆顶的灌丛：茎从窄底散开，弯向圆顶表面；剪口下分出 2~4 个侧芽，叶子挤在表层，里面只剩光秃的茎和零星老叶
 * @param {Rng} rng @param {number} tier @param {any} q
 */
function dome(rng, tier, q){
  const o=sheet(tier), { rx, rz, h, stems }=q;
  for(let s=0;s<stems;s++){
    const a=s*GOLD+gauss(rng,0.3), el=Math.acos(1-0.93*(s+0.5)/stems)+gauss(rng,0.05);      // 表面近似均匀地铺开
    /** @type {V3} */ const P=[sin(el)*cos(a)*rx, max(cos(el),0.03)*h, sin(el)*sin(a)*rz];
    const N=unit([P[0]/(rx*rx), P[1]/(h*h), P[2]/(rz*rz)]);
    const head=add(P,N,-q.tipLen*0.8*rrange(rng,0.8,1.2)); head[1]=max(head[1],0.03);
    /** @type {V3} */ const foot=[head[0]*0.42+gauss(rng,0.012),0,head[2]*0.42+gauss(rng,0.012)];
    /** @type {V3} */ const ctl=[lerp(foot[0],head[0],0.25), head[1]*0.62, lerp(foot[2],head[2],0.25)];
    const m=5, pts=Array.from({ length:m+1 }, (_,i)=>{ const t=i/m; return add(add(mul(foot,(1-t)**2),ctl,2*t*(1-t)),head,t*t); });
    tube(o, pts, pts.map((_,i)=>q.r*lerp(1.5,1,i/m)), 3, q.stem(0), q.stem(0.5));
    for(let j=2;j<m;j++) if(rng()<0.45){                                    // 茎中段挂着的老叶
      const out=flat(rng()*7), L=q.L*rrange(rng,0.7,1);
      leaf(o, { p:pts[j], t:add(out,UP,0.1), n:UP, L, W:L*q.ratio, shape:q.shape, rows:2, cols:2, col:mul(q.col(0.05),0.8), age:0.05, kind:q.kind, bend:0.8, fold:0.1 });
    }
    const k=2+Math.floor(rng()*2.4), a0=rng()*7, n1=side(N), n2=cross(N,n1);
    for(let j=0;j<k;j++){
      const w=a0+j*2*PI/k+gauss(rng,0.3), d=add(add(N,n1,cos(w)*0.55),n2,sin(w)*0.55);
      stem(o, rng, { ...q, sides:3 }, head, add(d,UP,0.35), q.tipLen*rrange(rng,0.75,1.25), 1, 0.2+0.25*rng());
    }
  }
  return toGeometry(o);
}

/* ================================================================
 * 莲座、根茎与带叶
 * ================================================================ */

/** 带柄的基生叶：叶柄向外画弧，叶片接着叶柄的走向继续弯 @param {Sheet} o @param {Rng} rng @param {V3} p @param {V3} h 水平朝外 @param {number} e 仰角 @param {any} q */
function stalked(o, rng, p, h, e, q){
  let d=unit(add(mul(h,cos(e)),UP,sin(e))); const ax=unit(cross(UP,h)), m=4, turn=gauss(rng,0.12), P=[p];
  for(let i=0;i<m;i++){ d=rot(rot(d,ax,q.arch/m),UP,turn/m); P.push(add(P[P.length-1],d,q.stalk/m)); }
  tube(o, [...P, add(P[m],d,q.L*0.06)], [1.35,1.2,1.05,0.95,0.85,0.2].map(k=>k*q.r), 5, q.stalkCol, q.col);
  let n=unit(cross(d,cross(UP,h))); if(dot(n,add(UP,h,-0.6))<0) n=mul(n,-1);
  leaf(o, { p:P[m], t:d, n, kind:q.kind ?? VEIN.pinnate, flutter:q.L*0.02, ...q });
}

/** 莲座丛：137.5° 叶序，外圈老叶长而外展，中心新叶短而直立 @param {Rng} rng @param {number} tier @param {any} q */
function rosette(rng, tier, q){
  const o=sheet(tier); let az=rng()*7;
  for(let j=0;j<q.n;j++){
    const f=j/(q.n-1); az+=GOLD+gauss(rng,0.16);
    const h=flat(az), e=lerp(q.low,q.high,pow(f,0.85))*RAD+gauss(rng,0.1), size=lerp(1,0.45,pow(max(0,(f-0.45)/0.55),1.3))*rrange(rng,0.84,1.12);
    const L=q.L*size, c=mul(q.colors(f+gauss(rng,0.08)),rrange(rng,0.88,1.12));
    stalked(o, rng, mul(h,(1-f*0.8)*q.r*3), h, e, { L, W:L*q.ratio*rrange(rng,0.86,1.12)*(1-0.3*max(0,f-0.8)/0.2), shape:q.shape, rows:q.rows, cols:q.cols, col:c, tip:mul(q.colors(f+0.15),1.05), kind:q.kind ?? VEIN.pinnate,
      stalkCol:q.stalkCol, stalk:L*rrange(rng,q.stalk[0],q.stalk[1]), r:q.r, age:f, thick:q.thick, arch:lerp(0.4,0.1,f),
      bend:q.bend*rrange(rng,0.55,1.35)*lerp(1.15,0.4,f), bp:1.4, twist:gauss(rng,0.35), turn:gauss(rng,0.24), fold:rrange(rng,0.1,0.28)+0.25*max(0,f-0.8)/0.2,
      curl:rrange(rng,-0.04,0.14), wave:L*q.wave*rrange(rng,0.6,1.3), wf:rrange(rng,q.wf[0],q.wf[1]), ph:rng()*7 });
  }
  return toGeometry(o);
}

/** 铁皇冠：根茎横走，叶从上侧左右交替抽出，下侧生须根 @param {Rng} rng @param {number} tier @param {any} q */
function rhizome(rng, tier, q){
  const o=sheet(tier), m=7, Lr=q.run*rrange(rng,0.85,1.2); let a=0;
  /** @type {V3[]} */ const P=[[-Lr/2,0.02,0]];
  for(let i=0;i<m;i++){ a+=gauss(rng,0.16); P.push(add(P[i],[cos(a),0,sin(a)],Lr/m)); P[i+1][1]=0.02+0.006*rng(); }
  tube(o, P, P.map((_,i)=>q.r*(i===m ? 0.7 : i%2 ? 2.4 : 2)), 6, lin(0x4c4a2c), lin(0x5e6a38));
  const at=(/** @type {number} */ f)=>{ const x=f*m, i=min(m-1,Math.floor(x)); return mix3(P[i],P[i+1],x-i); };
  for(let j=0;j<q.n;j++){
    const f=min(0.98,max(0.03,(j+0.5)/q.n+gauss(rng,0.02))), h=flat(gauss(rng,0.4)+(j%2 ? 1 : -1)*rrange(rng,48,146)*RAD), young=max(0,(f-0.78)/0.22);
    const L=q.L*rrange(rng,0.76,1.12)*lerp(1,0.4,young), age=lerp(0.05,0.7,f)+0.3*young, c=mul(q.colors(age),rrange(rng,0.86,1.12));
    stalked(o, rng, at(f), h, rrange(rng,44,74)*RAD, { L, W:L*q.ratio*rrange(rng,0.86,1.14), shape:q.shape, rows:q.rows, cols:q.cols, col:c, tip:mul(q.colors(age+0.12),1.04), stalkCol:lin(0x3a4a26),
      stalk:L*rrange(rng,0.12,0.24), r:q.r, age, thick:q.thick, arch:0.15, bend:rrange(rng,0.45,1.25), bp:1.5, twist:gauss(rng,0.45), turn:gauss(rng,0.25), fold:rrange(rng,0.05,0.2),
      curl:rrange(rng,-0.05,0.12), wave:L*rrange(rng,0.008,0.018), wf:rrange(rng,1.6,3.2), ph:rng()*7 });
  }
  for(let j=0;j<12;j++){
    let h=flat(rng()*7); /** @type {V3[]} */ const Q=[at(rng())];
    for(let i=0;i<4;i++){ h=unit(add(h,[gauss(rng,0.45),0,gauss(rng,0.45)])); const x=add(Q[i],h,rrange(rng,0.01,0.022)); x[1]=Q[i][1]*0.4; Q.push(x); }
    tube(o, Q, [0.0018,0.0016,0.0013,0.001,0.0005], 3, lin(0x4a3a28));
  }
  return toGeometry(o);
}

/** 带叶丛：基部直立，越往上越弯，叶身缓慢自转、叶缘微波 @param {Rng} rng @param {number} tier @param {any} q */
function straps(rng, tier, q){
  const o=sheet(tier); let az=rng()*7;
  for(let j=0;j<q.n;j++){
    const f=j/(q.n-1); az+=GOLD+gauss(rng,0.3);
    const h=flat(az), L=(j===1 ? q.len[1] : rrange(rng,q.len[0],q.len[1]))*lerp(1,0.5,pow(f,2.4)), e=lerp(q.low,88,f)*RAD+gauss(rng,0.04), age=min(1,f*0.95+gauss(rng,0.05));
    const c=mul(q.colors(age),rrange(rng,0.86,1.14));
    leaf(o, { p:mul(h,q.R*(1-f*0.7)), t:add(mul(h,cos(e)),UP,sin(e)), n:add(mul(UP,cos(e)),h,-sin(e)), L, W:q.W*rrange(rng,0.82,1.15)*lerp(1,0.75,f), shape:q.shape ?? strap, rows:q.rows, cols:q.cols,
      col:mul(c,0.8), tip:c, age, kind:VEIN.parallel, bend:rrange(rng,q.bend[0],q.bend[1])*lerp(1.1,0.5,f), bp:rrange(rng,1.8,3), twist:gauss(rng,q.twist), turn:gauss(rng,0.3),
      fold:rrange(rng,q.fold*0.4,q.fold), wave:q.W*q.wave*rrange(rng,0.5,1.2), wf:rrange(rng,5,8), ph:rng()*7, thick:q.thick ?? 0, flutter:q.flutter ?? L*0.012 });
  }
  return toGeometry(o);
}

/** 草毯：走茎贴地，叶片在顶层铺平、层层相压，边缘的低矮 @param {Rng} rng @param {number} tier @param {any} q */
function mat(rng, tier, q){
  const o=sheet(tier), stemC=lin(0x6f7d3a);
  for(let j=0;j<7;j++){
    let a=j*2*PI/7+gauss(rng,0.3); const P=[/** @type {V3} */ ([0,0.028,0])];
    for(let i=0;i<4;i++){ a+=gauss(rng,0.3); P.push(add(P[i],flat(a),q.R/4)); P[i+1][1]=0.026+0.006*rng(); }
    tube(o, P, P.map(()=>0.0016), 3, stemC);
  }
  for(let i=0;i<q.n;i++){
    const rr=sqrt((i+0.5)/q.n), a=i*GOLD+gauss(rng,0.25), top=rng(), y=0.025+q.h*(1-0.5*rr*rr)*lerp(0.25,1,sqrt(top)), out=flat(a+gauss(rng,0.9));
    const e=gauss(rng,0.3)+0.18, L=q.L*rrange(rng,0.72,1.12), /** @type {V3} */ p=add(mul(flat(a),rr*q.R),UP,y), f=0.12+0.75*top+gauss(rng,0.06), c=mul(q.colors(f),rrange(rng,0.86,1.14)), cup=rng()<0.25;
    if(top>0.55 && tier<TINY.drop) tube(o, [add(p,add(out,UP,2.2),-0.009), p], [0.0011,0.0009], 3, stemC);
    leaf(o, { p, t:add(mul(out,cos(e)),UP,sin(e)), n:add(mul(UP,cos(e)),out,-sin(e)), L, W:L*0.9, shape:full, rows:3, cols:2, col:mul(c,0.9), tip:c, age:f, kind:VEIN.tiny, keep:true,
      bend:cup ? -0.35 : rrange(rng,0.35,1.1), fold:cup ? 0.25 : 0, curl:cup ? 0 : rrange(rng,0.2,0.42), twist:gauss(rng,0.3) });
  }
  return toGeometry(o);
}

/* ================================================================
 * 各类型的配方。n 实例数（一个实例 = 一个单元）；spread 丛半宽、半深；s 单株缩放区间；noCast 不投影（叶子贴着自身表面，影子只是一团）
 * ================================================================ */
/** @type {Record<string, { n:number, spread:[number,number], s:[number,number], noCast?:boolean, unit:(rng:Rng, tier?:number)=>BufferGeometry }>} */
export const HD_PLANTS = {
  kelp:{ n:7, spread:[0.2,0.13], s:[0.8,1.2], unit:(rng,tier=0)=>straps(rng, tier, { n:8, len:[0.95,1.5], W:0.036, R:0.018, low:74, bend:[0.5,1.7], twist:1.7, fold:0.2, wave:0.09, rows:30, cols:4, thick:0.0011,
    colors:ramp([0x3c5e22,0x4c7a2a,0x749c3a]) }) },
  seagrass:{ n:8, spread:[0.15,0.1], s:[0.75,1.2], unit:(rng,tier=0)=>straps(rng, tier, { n:12, len:[0.5,0.9], W:0.015, R:0.022, low:76, bend:[0.4,1.3], twist:1.2, fold:0.35, wave:0.05, rows:22, cols:2,
    colors:ramp([0x446426,0x5e8a32,0x86a846]) }) },
  hairgrass:{ n:30, spread:[0.32,0.16], s:[0.8,1.3], unit:(rng,tier=0)=>straps(rng, tier, { n:30, len:[0.12,0.3], W:0.0044, R:0.04, low:62, bend:[0.1,1.0], twist:0.5, fold:0.6, wave:0, rows:7, cols:2, flutter:0, shape:(/** @type {number} */ v)=>max(0.02,1-v*v*v),
    colors:ramp([0x4a6826,0x64902e,0x8ab044]) }) },
  crown:{ n:3, spread:[0.12,0.08], s:[0.85,1.15], unit:(rng,tier=0)=>rosette(rng, tier, { n:14, L:0.6, ratio:0.27, stalk:[0.32,0.55], low:44, high:82, shape:oval(0.78,1.12), rows:26, cols:6, r:0.0062, thick:0.0016, bend:0.75, wave:0.012, wf:[1.2,2.4], kind:VEIN.parallel,
    stalkCol:lin(0x4c662c), colors:ramp([0x3a5a22,0x4a7a2a,0x6f9234]) }) },
  bush:{ n:6, spread:[0.2,0.13], s:[0.8,1.2], unit:(rng,tier=0)=>rosette(rng, tier, { n:17, L:0.31, ratio:0.2, stalk:[0.42,0.85], low:34, high:80, shape:oval(0.8,1.1), rows:40, cols:6, r:0.0034, thick:0.001, bend:0.95, wave:0.017, wf:[3.4,5.2],
    stalkCol:lin(0x6a4a32), colors:ramp([0x3c4a22,0x4c6a2a,0x6e6c34]) }) },
  fern:{ n:5, spread:[0.12,0.09], s:[0.85,1.2], unit:(rng,tier=0)=>rhizome(rng, tier, { n:14, L:0.4, ratio:0.15, run:0.18, shape:oval(0.7,1.2), rows:26, cols:6, r:0.0036, thick:0.0014, colors:ramp([0x28481e,0x386224,0x5c8430]) }) },
  red:{ n:6, spread:[0.12,0.1], s:[0.8,1.2], unit:(rng,tier=0)=>bunch(rng, tier, { node:0.036, crowd:0.13, wob:0.06, trop:0.05, r:0.0042, whorl:[2,2], step:90, shed:0.6, L:0.088, ratio:0.28, tip:0.3, grow:5, e0:-0.1, e1:0.7, bend:0.8, tw:0.4, fold:0.22, curl:0.1, wave:0.012, branch:1,
    shape:oval(0.62,0.95), rows:7, cols:4, kind:VEIN.pinnate, stem:ramp([0x6e6234,0x84502e,0x94442e]), col:ramp([0x66682c,0x8e4a2a,0xa83426]) }, 3, 0.06, [0.24,0.46]) },
  stemGreen:{ n:7, spread:[0.19,0.13], s:[0.8,1.15], unit:(rng,tier=0)=>bunch(rng, tier, { node:0.052, crowd:0.26, wob:0.035, trop:0.07, r:0.0046, whorl:[2,3], step:74, shed:0.85, L:0.1, ratio:0.26, tip:0.32, grow:6, e0:0.06, e1:0.8, bend:0.6, tw:0.35, fold:0.2, curl:0.1, branch:1,
    shape:oval(0.66,0.85), rows:6, cols:4, kind:VEIN.pinnate, stem:ramp([0x4c582a,0x607032,0x7c8e40]), col:ramp([0x3a5a24,0x52802a,0x82a636]) }, 4, 0.1, [0.6,1.0]) },
  star:{ n:6, spread:[0.17,0.12], s:[0.8,1.2], unit:(rng,tier=0)=>bunch(rng, tier, { node:0.05, crowd:0.2, cmin:0.42, wob:0.045, trop:0.06, r:0.0058, whorl:[6,8], step:26, shed:0.7, L:0.14, ratio:0.078, tip:0.3, grow:4.5, e0:0.2, e1:0.5, bend:1.0, tw:0.5, fold:0.28, curl:0.05, wave:0.008,
    shape:oval(0.45,0.95), rows:8, cols:2, kind:VEIN.parallel, stem:ramp([0x5e5a30,0x74603a,0x8a5a3c]), col:ramp([0x4c6428,0x6c8430,0xa09038]) }, 3, 0.09, [0.45,0.86]) },
  rotala:{ n:3, spread:[0.08,0.06], s:[0.85,1.15], noCast:true, unit:(rng,tier=0)=>dome(rng, tier, { rx:0.24, rz:0.17, h:0.78, stems:46, tipLen:0.13, node:0.021, crowd:0.1, wob:0.08, trop:0.05, r:0.0026, whorl:[2,2], step:90, shed:0, L:0.046, ratio:0.76, tip:0.34, grow:4, e0:-0.05, e1:0.55, bend:0.5, tw:0.25, fold:0.12, curl:0.16,
    shape:full, rows:3, cols:2, kind:VEIN.tiny, stem:ramp([0x5e4c2c,0x8a5834,0xa05a3a]), col:ramp([0x66702c,0x9c7034,0xc05a38]) }) },
  pearl:{ n:3, spread:[0.09,0.06], s:[0.85,1.15], noCast:true, unit:(rng,tier=0)=>dome(rng, tier, { rx:0.22, rz:0.16, h:0.48, stems:46, tipLen:0.1, node:0.014, crowd:0.06, wob:0.1, trop:0.05, r:0.0019, whorl:[3,4], step:52, shed:0, L:0.027, ratio:0.42, tip:0.4, grow:4, e0:0, e1:0.6, bend:0.7, tw:0.35, fold:0.08, curl:0.24,
    shape:full, rows:2, cols:2, kind:VEIN.tiny, stem:ramp([0x4e6830,0x6e8a3c,0x9ab058]), col:ramp([0x3a6224,0x568a2c,0x8ab23c]) }) },
  carpet:{ n:15, spread:[0.28,0.12], s:[0.9,1.3], noCast:true, unit:(rng,tier=0)=>mat(rng, tier, { n:120, R:0.105, h:0.036, L:0.026, colors:ramp([0x3e6426,0x588a2e,0x86ac3e]) }) },
};
