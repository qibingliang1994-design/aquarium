// @ts-check
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng, rrange, vnoise, vnoise3, sstep, clamp } from '../../utils.js';
import { fuseLimbs, weldSeam } from './wood-fuse.js';

/* ================================================================
 * 沉木几何（纯几何，Node 可测）：漂木 / 杜鹃根 / 灰沉木枝的真实形态
 *  - 截面不是圆：扁圆叠三、四瓣起伏，扁的朝向沿枝长慢慢转；顺纹的锐棱和宽沟随木纹扭转；
 *    粗木有长裂缝、带凹心的树瘤；沿枝长有鼓胀和收腰，不是均匀的锥管
 *  - 枝条按"持续转向"生长（弯矩缓变 → S 形弯），分叉处母枝鼓起、子枝根部外扩，像长在一起而不是插进去
 *  - 末端：细枝收成圆钝的小尖；断枝和主枝断头是斜着撕开的劈裂面（纤维成束、长短不齐，断口浅色）
 *  - UV：u 绕枝一周取整数圈贴图，v 按弧长 → 照片木纹顺着枝条走、细枝上自然收拢；
 *    aBark = 树皮覆盖（残留的树皮片，比木质高出一层）；-1 = 断口端面（着色器画年轮与径裂，不采侧面照片）
 *  - 纵缝：绕一周的噪声一律按 (cos a, sin a) 采样，首末两列用同一个角度算 → 位置、颜色、法线都闭合
 *  - 管道模型：每分一次杈，母枝往后按截面积守恒收细一截
 * ================================================================ */

const _p=new THREE.Vector3(), _r=new THREE.Vector3(), _c=new THREE.Color();
const TAU=Math.PI*2;
/** 两角之差（0..π） @param {number} a @param {number} b */
const angDist=(a,b)=>{ const d=Math.abs(((a-b)%TAU+TAU)%TAU); return d>Math.PI ? TAU-d : d; };

/** 色调：底色 / 沟里的暗色 / 被水泡浅的亮色 @typedef {{ base:number, dark:number, light:number }} WoodTint */
/** 分叉处母枝鼓起：位置 t、鼓起比例 r、宽度 w（局部单位） @typedef {{ t:number, r:number, w:number }} Fork */
/**
 * @typedef {Object} TubeOpts
 * @property {number} segs @property {number} radial @property {number} seed
 * @property {WoodTint} tint
 * @property {number} [density] 每单位长度的贴图平铺次数（绕一周取整数圈）
 * @property {number} [oval] 截面扁度 @property {number} [ridges] 顺纹沟数 @property {number} [ridgeK] 沟深
 * @property {number} [flute] 水蚀棱沟强度（0..1）
 * @property {number} [cracks] 长裂缝条数 @property {number} [knots] 树瘤个数 @property {number} [bark] 树皮覆盖 0..1
 * @property {'tip'|'break'|'none'} [end] 末端：收尖 / 劈裂断口 / 敞口（埋进沙里）
 * @property {'break'|'none'} [start] 起点：劈裂断口 / 敞口（埋在母枝或沙里）
 * @property {Fork[]} [forks] @property {number} [flare] 起点外扩（子枝根部、扎沙的根）
 * @property {number} [flareAt] 外扩鼓起处距起点的弧长（子枝从母枝轴心长出：鼓在出母枝表面的地方）
 * @property {number} [pinch] 起点收细（子枝埋在母枝里的一段收细，敞口不会从母枝表面露出来）
 * @property {number} [furrows] 宽沟条数：沿枝长延续的中尺度凹槽，截面出现缺口和薄边
 * @property {number} [tear] 断口撕裂的长度倍率 @property {number} [field] 树皮与斑驳改按空间位置采样的种子（同一件木头的各段共用，斑块跨过分叉）
 * @property {boolean} [sink] 贴沙一段湿暗（默认开；倒木的局部 y=0 不是沙面，关掉） @property {[number,number]} [uv0] 贴图起点（各段错开，别都从同一块纹理长出来）
 */

/**
 * 一段木枝：沿曲线扫掠的不规则截面 + 两头的端面；返回带 position/normal/uv/color/aBark 的索引几何
 * @param {THREE.Curve<THREE.Vector3>} curve 按弧长取点（getPointAt） @param {(t:number)=>number} radius 基础半径
 * @param {TubeOpts} o
 */
export function woodTube(curve, radius, o){
  const { segs:budget, radial, seed, tint, density=2.4, oval=0.16, ridges=6, ridgeK=0.06, flute=0, cracks=0, knots=1, bark=0,
    end='tip', start='none', forks=[], flare=0, flareAt=0, pinch=0, furrows=0, tear=1, field, sink=true, uv0=[0,0] }=o;
  // 钝梢占用最后两段预算，避免每根细枝都额外增加两圈三角形。
  const segs=end==='tip' ? Math.max(1, budget-2) : budget;
  const len=curve.getLength();
  const fr=curve.computeFrenetFrames(segs, false);
  const rng=makeRng(seed*13+7), so=(seed%613)*0.731;
  const wraps=Math.max(1, Math.round(TAU*radius(0.35)*density));
  const kn=Array.from({ length:knots }, ()=>({ t:rrange(rng,0.15,0.85), a:rng()*TAU, s:rrange(rng,0.5,1) }));
  const cr=Array.from({ length:cracks }, ()=>({ a:rng()*TAU, t0:rrange(rng,0.02,0.3), t1:rrange(rng,0.6,0.98), w:rrange(rng,0.05,0.09), d:rrange(rng,0.1,0.17) }));
  const step=TAU/radial, r2=makeRng(seed*29+5);
  for(const c of cr) c.w=Math.max(c.w, step*0.62);                 // 裂缝至少跨住一列顶点，不会随采样位置时断时续
  const fu=Array.from({ length:furrows }, (_, i)=>({ a:(i+rrange(r2,-0.25,0.25))/furrows*TAU, w:rrange(r2,0.26,0.42), d:rrange(r2,0.14,0.24), tw:rrange(r2,-0.9,0.9) }));
  const slantA=r2()*TAU, slant=rrange(r2,0.5,1.15);                // 断口斜着撕开
  // 劈裂断口：纤维长短不齐（少数长纤维戳出来）
  const splinter=(/** @type {number} */ j, /** @type {number} */ R)=>{
    const q=j/radial*TAU;
    return R*tear*(slant*(0.5+0.5*Math.cos(q-slantA))+1.1*Math.pow(vnoise(q*2.7+so, so*1.7), 3)+0.3*vnoise(j*2.7, so));
  };
  const W=radial+1;
  /** @type {number[][]} */ const [pos, uv, col, bk, idx]=[[], [], [], [], []];
  const cb=new THREE.Color(tint.base), cd=new THREE.Color(tint.dark), cl=new THREE.Color(tint.light);
  const keepMoss='green' in tint;                                 // 老根和倒木用原 G 通道分布苔藓，融合后再还原显示色
  cb.lerp(cl, rng()*0.3);                                          // 每根枝风化程度不同：有的发灰发浅
  const ringR=new Float32Array(segs+1);
  const r0=radius(0);
  for(let i=0;i<=segs;i++){
    const t=i/segs, s=t*len;
    const C=curve.getPointAt(t), N=fr.normals[i], B=fr.binormals[i], T=fr.tangents[i];
    let R=radius(t)*(1+(vnoise(s*2.3+so, so*0.7)-0.5)*0.2);       // 沿枝长的鼓胀与收腰
    for(const f of forks) R*=1+f.r*Math.exp(-((((t-f.t)*len)/f.w)**2));
    if(flare) R*=1+flare*Math.exp(-(((s-flareAt)/(r0*2.2))**2));
    if(pinch) R*=1-pinch*(1-sstep(0, flareAt || r0, s));
    ringR[i]=R;
    const phi=so+s*0.65+vnoise(s*0.9+so, 4.2)*1.4;              // 扁圆的朝向沿枝缓慢旋转
    const tw=s*2.2+vnoise(s*1.4, so+9)*1.5;                       // 沟棱随木纹扭转
    for(let j=0;j<=radial;j++){
      const jj=j%radial, a=jj/radial*TAU, ca=Math.cos(a), sa=Math.sin(a);
      const q=a-phi;
      let k=1+oval*(Math.cos(2*q)+0.38*Math.cos(3*q+so)+0.2*Math.cos(4*q+tw));
      // 纤维束间是宽圆沟，束顶留窄脊。
      const phase=a*ridges+tw+(vnoise3(s*3+so, ca*1.3, sa*1.3)-0.5)*2.4;
      const depth=0.35+1.3*vnoise3(s*1.7+so, ca*0.9+7, sa*0.9);
      const g=Math.pow(0.5+0.5*Math.cos(phase), 3)*depth;
      const valley=Math.abs(Math.cos(phase*0.5)), peak=(1-valley)**2;
      let dark=Math.min(1, g)*0.55, erosion=flute*valley*valley*depth;
      k+=ridgeK*((0.65+flute)*peak*depth-g-erosion);
      for(const c of fu){                                          // 宽沟：深浅沿枝长起伏，沟底偏暗
        const d=angDist(a, c.a+s*c.tw+(vnoise(s*2.6+so, c.a)-0.5)*1.1)/c.w;
        const amp=0.35+0.9*vnoise(s*2.1+c.a, so);
        const v=Math.exp(-d*d)*amp, wide=amp/(1+(d/(1+flute))**4);
        k-=c.d*(v+flute*wide); dark=Math.max(dark, v*0.62);
        erosion=Math.max(erosion, flute*wide);
      }
      for(const c of cr){
        const v=Math.exp(-((angDist(a, c.a+t*0.8+(vnoise(s*4+so, c.a)-0.5)*0.35)/c.w)**2))*sstep(c.t0, c.t0+0.08, t)*(1-sstep(c.t1-0.08, c.t1, t));
        k-=c.d*v; dark=Math.max(dark, v);
      }
      for(const q of kn){
        const dt=(t-q.t)*len/(R*2.4), da=angDist(a, q.a)/0.5, d2=dt*dt+da*da;
        k+=0.22*q.s*Math.exp(-d2*2.5)-0.14*q.s*Math.exp(-d2*20);   // 树瘤鼓包，中心一个凹坑
        dark=Math.max(dark, Math.exp(-d2*20)*0.8);
      }
      k+=(vnoise3(s*14+so, ca*2, sa*2)-0.5)*0.05;
      _r.set(0,0,0).addScaledVector(N, ca).addScaledVector(B, sa);
      _p.copy(C).addScaledVector(_r, R);
      let b=0;
      if(bark>0){                                                  // 树皮成片：比木质高一层，剥落处是台阶
        const n=(field===undefined ? vnoise3(s*1.6+so, ca*1.2, sa*1.2+so) : vnoise3(_p.x*4.2+field, _p.y*3.2, _p.z*4.2+field))
          +(vnoise3(_p.x*26+so, _p.y*26, _p.z*26)-0.5)*0.14;       // 边缘啃碎
        const th=(field===undefined ? 0.65 : 0.73)-bark*0.32; b=sstep(th-0.08, th+0.14, n); k+=0.05*sstep(0.35, 0.65, b);      // 权重留出几圈顶点宽的过渡带，边界由着色器按树皮裂片啃碎
      }
      // 斑驳：整件共用一个场时，颜色跨过分叉连着走
      const blotch=field===undefined ? vnoise3(s*0.8+so, ca*0.6, sa*0.6+2) : vnoise3(_p.x*2.4+field, _p.y*2.4+9, _p.z*2.4);
      _p.copy(C).addScaledVector(_r, R*clamp(k, 0.45, 1.58));
      let out=0;
      if(i===segs && end==='break') out=splinter(jj, R);
      if(i===0 && start==='break') out=-splinter(jj, R);
      _p.addScaledVector(T, out);
      pos.push(_p.x, _p.y, _p.z);
      uv.push(uv0[0]+j/radial*wraps, uv0[1]+(s+out)*density);
      // 颜色：底色斑驳，保留原来两次插值的 G 供苔藓选点
      _c.copy(cb).lerp(cl, Math.max(0, blotch-0.45)*0.9);
      const groove=Math.min(1, dark+0.38*erosion), up=Math.max(0, _r.y);
      const mossG=_c.g+(cd.g-_c.g)*Math.min(1, dark);
      // 朝上磨亮只落在棱上，深沟、裂缝和瘤心不返白。腹面略往深褐过渡，留出水下背光余量。
      _c.lerp(cl, up*0.38*(1-groove)*(1-groove));
      _c.lerp(cd, groove+(1-groove)*(0.32*groove+0.14*Math.max(0,-_r.y)));
      if(keepMoss) _c.g=mossG+(cl.g-mossG)*(up*0.22*(1-g));
      const wetY=0.03+0.06*vnoise3(_p.x*13, 3, _p.z*13+so);
      if(sink && _p.y<wetY) _c.lerp(cd, Math.min(0.5, (wetY-_p.y)*7));   // 湿痕高低不齐、往下渐深，不是一条水平线
      col.push(_c.r, _c.g, _c.b);
      bk.push(b);
    }
  }
  // 钝梢沿用侧面末圈的索引、木纹和颜色，填角重算法线后也没有硬边。
  const rings=end==='tip' ? segs+2 : segs;
  if(end==='tip'){
    const C=curve.getPointAt(1), T=fr.tangents[segs], R=ringR[segs];
    for(const [scale,h] of [[0.84,0.48],[0.44,0.83],[0,0.93]]){
      for(let j=0;j<=(scale ? radial : 0);j++){
        const v=segs*W+j;
        _p.fromArray(pos, v*3).sub(C).multiplyScalar(scale).add(C).addScaledVector(T, R*h);
        pos.push(_p.x, _p.y, _p.z);
        uv.push(uv[v*2], uv0[1]+(len+R*h)*density);
        col.push(col[v*3], col[v*3+1], col[v*3+2]);
        bk.push(0);
      }
    }
    for(let j=0;j<radial;j++) idx.push(rings*W+j, rings*W+j+1, (rings+1)*W);
  }
  for(let i=0;i<rings;i++) for(let j=0;j<radial;j++){
    const a=i*W+j, b=(i+1)*W+j, c=(i+1)*W+j+1, d=i*W+j+1;
    idx.push(a,d,b, d,c,b);                                        // (∂角 × ∂长) 朝外
  }
  const side=new THREE.BufferGeometry();
  side.setAttribute('position', new THREE.Float32BufferAttribute(pos,3));
  side.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  side.setAttribute('color', new THREE.Float32BufferAttribute(col,3));
  side.setAttribute('aBark', new THREE.Float32BufferAttribute(bk,1));
  side.setIndex(idx);
  side.computeVertexNormals();
  weldSeam(side, rings, radial);
  const parts=[side];
  if(end==='break') parts.push(endCap(pos, segs*W, radial, curve.getPointAt(1), fr.tangents[segs], fr.normals[segs], fr.binormals[segs], ringR[segs], false, tint, so));
  if(start==='break') parts.push(endCap(pos, 0, radial, curve.getPointAt(0), fr.tangents[0].clone().negate(), fr.normals[0], fr.binormals[0], ringR[0], true, tint, so+3));
  const g=parts.length>1 ? mergeGeometries(parts, false) : side;
  if(!g) throw new Error('woodTube: merge failed');
  g.userData.tube={ segs:rings, radial, sideSegs:segs };           // 取色按侧面段数，焊缝还要算上钝梢
  return g;
}

/**
 * 劈裂断口（独立顶点，和侧面之间是硬边）：外圈接侧面、内圈凹进去，断口浅色、中心偏暗
 * @param {number[]} pos @param {number} o0 端面那一圈在 pos 中的起始顶点 @param {number} radial
 * @param {THREE.Vector3} C @param {THREE.Vector3} T 朝外的切向 @param {THREE.Vector3} N @param {THREE.Vector3} B
 * @param {number} R @param {boolean} flip 起点端面（圈的绕向相对朝外切向是反的）
 * @param {WoodTint} tint @param {number} so
 */
function endCap(pos, o0, radial, C, T, N, B, R, flip, tint, so){
  /** @type {number[][]} */ const [p, uv, col, idx]=[[], [], [], []];
  const cd=new THREE.Color(tint.dark), cl=new THREE.Color(tint.light), cb=new THREE.Color(tint.base);
  const push=(/** @type {THREE.Vector3} */ v, /** @type {THREE.Color} */ c)=>{
    p.push(v.x, v.y, v.z);
    _r.subVectors(v, C);
    const k=1/R;                                                    // 断口：以半径为单位的截面坐标（年轮用）
    uv.push(_r.dot(N)*k, _r.dot(B)*k);
    col.push(c.r, c.g, c.b);
    return p.length/3-1;
  };
  // 断口外圈是浅边材，向内过渡到深心材。原 G 也要保留到苔藓选点。
  const edge=_c.copy(cb).lerp(cl, 0.66);
  if('green' in tint) edge.g=cb.g+(cl.g-cb.g)*0.35;
  const ring=[];
  for(let j=0;j<radial;j++) ring.push(push(_p.fromArray(pos, (o0+j)*3), edge));
  const tri=(/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ c)=>{ if(flip) idx.push(b,a,c); else idx.push(a,b,c); };
  {
    // 内圈：半径一半、跟着外圈的斜口走并沿切向参差；中心凹进去（朽心）
    const core=cl.clone().lerp(cb, 0.77), center=cd.clone().lerp(cb, 0.17);
    if('green' in tint){
      core.g=cl.g+(cb.g-cl.g)*0.3;
      center.g=cd.g+(cb.g-cd.g)*0.3;
    }
    const inner=[], lift=ring.map(i=>(p[i*3]-C.x)*T.x+(p[i*3+1]-C.y)*T.y+(p[i*3+2]-C.z)*T.z), mean=lift.reduce((q,v)=>q+v,0)/radial;
    for(let j=0;j<radial;j++){
      const a=j/radial*TAU, jag=mean*0.7+(lift[j]-mean)*0.45+(vnoise(j*1.37+so, so*2.1)-0.5)*R*0.4;
      _p.copy(C).addScaledVector(N, Math.cos(a)*R*0.5).addScaledVector(B, Math.sin(a)*R*0.5).addScaledVector(T, jag);
      inner.push(push(_p, core));
    }
    const ctr=push(_p.copy(C).addScaledVector(T, mean*0.6-R*0.25), center);
    for(let j=0;j<radial;j++){
      const j1=(j+1)%radial;
      tri(ring[j], ring[j1], inner[j]); tri(ring[j1], inner[j1], inner[j]);
      tri(inner[j], inner[j1], ctr);
    }
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p,3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv,2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col,3));
  g.setAttribute('aBark', new THREE.Float32BufferAttribute(new Float32Array(p.length/3).fill(-1),1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** @typedef {Pick<TreeOpts, 'flow'|'flowK'|'arch'|'flute'|'fan'>} GrowthOpts */

/**
 * 一根枝条的中心线：方向按"缓变的弯矩"转向（上一步的转向衰减着带到下一步 → S 形弯而不是折线）
 * 高处自动平伸 / 下垂（不出水面），侧枝不往沙里钻
 * @param {()=>number} rng @param {THREE.Vector3} start @param {THREE.Vector3} dir @param {number} len
 * @param {GrowthOpts & { curl:number, top:number, step?:number, ground?:boolean, zMax?:number }} o ground：允许贴沙（主枝起点埋在沙里）；
 *   zMax：局部 |z| 上限——长条沉木的侧枝往两边伸到六成就开始收、到上限就折回，占地保持细长（缩放 1.8 也放得进缸深）
 */
export function branchCurve(rng, start, dir, len, { curl, top, step=0.09, ground=false, zMax, flow, flowK=0, arch=0 }){
  const n=Math.max(4, Math.round(len/step));
  const pts=[start.clone()], d=dir.clone().normalize(), w=new THREE.Vector3();
  const along=flow && flowK ? new THREE.Vector3(...flow).normalize() : null;
  const cs=curl*Math.pow(len/n/0.09, 0.8);                        // 按每步长度折算：细枝步子密，不然弯成钩
  for(let k=1;k<=n;k++){
    w.x+=rrange(rng,-1,1)*cs; w.y+=rrange(rng,-0.7,0.6)*cs; w.z+=rrange(rng,-1,1)*cs;
    w.multiplyScalar(0.72);
    d.add(w).normalize();
    if(along) d.lerp(along, flowK).normalize();
    // 前半抬肩，后半逐步放平；按步数分摊，短枝不会额外拱起。
    if(arch){ d.y+=arch*(0.36+Math.cos(Math.PI*k/n))*4.5/n; d.normalize(); }
    if(d.y>0.8){ d.y=0.8; d.normalize(); }                       // 不长成竖直的细杆
    const prev=pts[k-1];
    if(prev.y>top-0.1 && d.y>-0.05){ d.y=-0.05-rng()*0.2; d.normalize(); w.y=Math.min(w.y,0); }
    const sl=len/n;
    if(zMax){
      const sz=Math.sign(prev.z), over=Math.abs(prev.z)/zMax;
      if(d.z*sz>0 && over>0.6){ d.z*=over>=1 ? -0.3 : (1-over)/0.4; if(w.z*sz>0) w.z*=0.3; d.normalize(); }
    }
    if(!ground && prev.y+d.y*sl<0.05){ d.y=Math.max(d.y, Math.min(0.6, (0.05-prev.y)/sl)); d.normalize(); w.y=Math.max(w.y,0); }
    pts.push(prev.clone().addScaledVector(d, sl));
  }
  return new THREE.CatmullRomCurve3(pts, false, 'centripetal');
}

/**
 * @typedef {Object} TreeOpts
 * @property {WoodTint} tint
 * @property {[number,number]} spread 侧枝长 / 母枝长
 * @property {number[]} kids 每级侧枝数（下标 = 剩余级数；实际取它或少一根）
 * @property {number} curl 弯曲度 @property {number} top 局部高度上限
 * @property {number} tipK 收尖枝末端半径 / 起点半径 @property {number} brk 侧枝折断概率
 * @property {[number,number]} stub 折断的侧枝保留的长度比例
 * @property {number} [twigs] 末梢细枝簇的概率（杜鹃根那种发丝细枝）
 * @property {number} [zMax] 局部 |z| 上限（长条沉木的占地半宽，见 branchCurve）
 * @property {number} [up] 侧枝朝上偏的程度（默认 0.8；堆成一堆的粗枝取小值，侧杈多往两边伸、少朝天）
 * @property {[number,number,number]} [flow] 主延展方向（局部坐标，自动归一化）
 * @property {number} [flowK] 每步向主方向牵引的权重，默认 0
 * @property {number} [arch] 正值抬肩、负值下垂，默认 0
 * @property {number} [fan] 侧枝顺着母枝和流势展开的程度（0..1）
 * @property {number} [flute] 水蚀棱沟强度（0..1）
 * @property {number} density @property {number} oval @property {number} ridgeK
 * @property {number} [kink] 节：枝条隔两三步折一下、节上略鼓（相对每步长度的折幅），真枝不是一条匀滑的弧
 * @property {number} [field] @property {boolean} [sink] @property {number} [thick] 径向段数上限（默认 16；全缸主景的粗枝调高）
 * 以下只用于主枝（growDriftwood）：
 * @property {number} [r0] 主枝起点半径 @property {[number,number]} [len] 主枝长度 @property {[number,number]} [elev] 主枝仰角
 * @property {number} [depth] 分叉级数
 * @property {'break'|'tip'} [mainEnd] @property {'break'|'none'} [mainStart] @property {number} [rootFlare]
 * @property {number} [cracks] @property {number} [knots] @property {number} [bark]
 * @property {Limb[]} [trace] 传入数组则逐根记下中心线与半径，下标与 geos 对应（root-wood.js 据此融合交汇处）
 */
/** @typedef {{ curve:THREE.Curve<THREE.Vector3>, rad:(t:number)=>number }} Limb */

/** 控制点参数 u 对应的弧长比例 @param {THREE.Curve<THREE.Vector3>} c @param {number} u */
const arcOf=(c, u)=>{ const L=c.getLengths(200); return L[Math.round(u*200)]/L[200]; };

/** 给枝条加节：隔两三个控制点往侧面折一下，返回各节的控制点参数 @param {THREE.CatmullRomCurve3} curve @param {()=>number} rng @param {number} k */
function addKinks(curve, rng, k){
  const ps=curve.points, n=ps.length-1, d=new THREE.Vector3(), side=new THREE.Vector3(), ref=ps.map(p=>p.clone());
  /** @type {number[]} */ const at=[];
  for(let i=2, sg=1;i<n;i+=2+Math.floor(rng()*2)){
    d.subVectors(ref[i+1], ref[i-1]);
    const sl=d.length()*0.5; d.normalize();
    side.set(rrange(rng,0.3,1), rrange(rng,-0.5,0.5), rrange(rng,0.3,1)*(rng()<0.5 ? -1 : 1));
    side.addScaledVector(d, -side.dot(d)).normalize();
    const bend=rng();
    if(i>2 && bend>0.2) sg=-sg;
    ps[i].addScaledVector(side, sg*sl*k*(0.5+0.6*bend));
    at.push(i/n);
  }
  curve.updateArcLengths();
  return at;
}

/**
 * 长一根枝及其逐级侧枝，几何推进 geos；返回这根枝的中心线
 * @param {()=>number} rng @param {number} seed @param {TreeOpts} o @param {THREE.BufferGeometry[]} geos
 * @param {THREE.Vector3} start @param {THREE.Vector3} dir @param {number} len @param {number} r0 @param {number} depth
 * @param {boolean} main 主枝（起点扎沙、不会折断）
 * @param {number} exit 侧枝：从母枝轴心长出，穿出母枝表面处距起点的弧长（颈圈鼓在这里，之前收细埋着）
 * @param {THREE.Vector3} [base] 分叉从母枝上"撕"出来：起点沿母枝轴心退回到这里，子枝先顺着母枝走再弯开——腋窝是连续的弧，
 *   木纹斜着汇入，而不是垂直插进去
 * @param {THREE.Vector3} [shift] 母枝加节、退根之后，分叉点相对原骨架的位移。骨架始终按原位置生长（branchCurve 里有随高度触发的随机调用，
 *   起点一挪整条随机序列就错位），再把位移叠上去 → 同一种子的枝形与跨度不变
 */
export function growLimb(rng, seed, o, geos, start, dir, len, r0, depth, main, exit, base, shift){
  const broken=!main && rng()<o.brk;
  if(broken){ len*=rrange(rng,o.stub[0],o.stub[1]); depth=0; }
  // 细枝步子密，逐步牵引减到最低一半，保留分杈的张角。
  const step=clamp(r0*3, 0.04, 0.11);
  const bone=branchCurve(rng, start, dir, len, { curl:main ? o.curl*0.7 : o.curl, top:o.top, ground:main, step, zMax:o.zMax,
    flow:o.flow, flowK:(o.flowK ?? 0)*Math.max(0.5, step/0.11), arch:o.arch });
  const curve=new THREE.CatmullRomCurve3(bone.points.map(p=>shift ? p.clone().add(shift) : p.clone()), false, 'centripetal');
  const r2=makeRng(seed*7+geos.length*131+17);                      // 节与贴图起点另用一路随机数，不动主序列
  const nodes=o.kink ? addKinks(curve, r2, o.kink*clamp(1.25-r0*13, 0.45, 1)) : [];
  if(base){
    exit+=base.distanceTo(curve.points[0])*0.75;
    curve.points[0].copy(base); curve.updateArcLengths();
  }
  const end=main ? (o.mainEnd ?? 'tip') : broken ? 'break' : 'tip';
  const tipK=end==='tip' ? o.tipK : rrange(rng,0.5,0.7);
  // 管道模型：每分出一根侧枝，母枝往后按截面积守恒收细一截（真实枝条是分一次细一次，不是一根均匀的锥）
  // （tb = 原骨架上的弧长比例，子枝粗细按它算：粗细决定步数、步数决定随机调用次数，不能随加节漂移）
  /** @type {{ t:number, tb:number, f:number }[]} */ const steps=[];
  const radius=(/** @type {number} */ t, /** @type {'t'|'tb'} */ k)=>{
    let r=r0*(1-(1-tipK)*Math.pow(t, 0.85));
    for(const s of steps) r*=1-(1-s.f)*sstep(s[k], s[k]+0.06, t);
    return r;
  };
  const rad=(/** @type {number} */ t)=>radius(t, 't');
  /** @type {Fork[]} */ const forks=nodes.map(u=>({ t:arcOf(curve, u), r:rrange(r2,0.06,0.2), w:Math.max(0.02, r0*1.1) }));
  /** @type {[THREE.Vector3, THREE.Vector3, number, number, number, number, THREE.Vector3, THREE.Vector3][]} */ const kids=[];
  // 扇形枝只在仍能展开的末段抽梢，避免发丝状短梢继续递归成团。
  const canTwig=end==='tip' && (!o.fan || (len>=0.1 && r0>=0.003));
  const nk=depth>0 ? Math.max(1, (o.kids[depth] ?? 2)-Math.floor(rng()*2)) : (canTwig && rng()<(o.twigs ?? 0) ? 1+Math.floor(rng()*2) : 0);
  const twig=depth===0;
  const ts=Array.from({ length:nk }, ()=>twig ? rrange(rng,0.55,0.85) : rrange(rng,0.25,0.9)).sort((a,b)=>a-b);
  for(const t of ts){
    const p=bone.getPointAt(t), tan=bone.getTangentAt(t), u=bone.getUtoTmapping(t, 0), ta=arcOf(curve, u);
    const side=new THREE.Vector3(rrange(rng,-1,1), rrange(rng,-0.15,o.up ?? 0.8), rrange(rng,-1,1));
    if(o.fan) side.z*=1-o.fan;
    side.addScaledVector(tan, -side.dot(tan)).normalize();
    let ang=rrange(rng,0.35,0.9);
    const cdir=tan.clone().multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang));
    if(o.fan){
      const axis=o.flow ? new THREE.Vector3(...o.flow).normalize().lerp(tan, 0.5).normalize() : tan;
      cdir.lerp(axis, o.fan*0.25).normalize();
      ang=cdir.angleTo(tan);
    }
    if(cdir.y<-0.25){ cdir.y=-cdir.y*0.5; cdir.normalize(); }
    const rp=radius(t, 'tb'), rc=Math.min(rp*0.9, Math.max(0.003, rp*(twig ? rrange(rng,0.4,0.55) : rrange(rng,0.5,0.7))));   // 再细也不粗过母枝，否则梢头鼓成疙瘩
    const lc=twig ? len*rrange(rng,0.14,0.28) : len*(1-t*0.45)*rrange(rng,o.spread[0],o.spread[1]);
    forks.push(forkOf(ta, rc, rp));
    steps.push({ t:ta, tb:t, f:Math.sqrt(1-0.6*(rc/rp)**2) });
    kids.push([p, cdir, lc, rc, twig ? 0 : depth-1, exitOf(rp, ang), curve.getPointAt(Math.max(0, ta-rp*rrange(r2,0.7,1.9)/len)), curve.getPoint(u).sub(p)]);
  }
  const radial=r0<0.006 ? 4 : clamp(Math.round(r0*260)+4, 5, o.thick ?? 16);
  const segs=clamp(Math.round(len*(o.kink ? (r0>0.014 ? 34 : 26) : 34)+4), 5, 56);
  geos.push(woodTube(curve, rad, { segs, radial, seed:seed+geos.length*31, tint:o.tint, density:o.density,
    oval:o.oval, ridges:Math.max(2, Math.floor(radial/3)), ridgeK:o.ridgeK*Math.min(1, radial/9), flute:o.flute,
    cracks:main ? (o.cracks ?? 0) : 0, knots:main ? (o.knots ?? 1) : (r0>0.02 && rng()<0.4 ? 1 : 0), bark:r0>0.03 ? (o.bark ?? 0) : 0,
    end, start:main ? (o.mainStart ?? 'none') : 'none', forks,
    flare:main ? (o.rootFlare ?? 0) : 0.3, flareAt:exit, pinch:main ? 0 : 0.45,
    furrows:r0>0.03 ? 2 : 0, field:o.field, sink:o.sink, uv0:[Math.floor(r2()*16)/16, r2()*3] }));
  o.trace?.push({ curve, rad });
  for(const k of kids) growLimb(rng, seed, o, geos, k[0], k[1], k[2], k[3], k[4], false, k[5], k[6], k[7]);
  return curve;
}

/** 母枝在分叉处的鼓起 @param {number} t 分叉位置 @param {number} rc 子枝半径 @param {number} rp 母枝在该处的半径 @returns {Fork} */
export const forkOf=(t, rc, rp)=>({ t, r:0.08+0.12*Math.min(1, rc/rp), w:rc*2.6 });
/** 子枝穿出母枝表面处距起点的弧长 @param {number} rp 母枝半径 @param {number} ang 子枝与母枝的夹角 */
export const exitOf=(rp, ang)=>Math.min(rp/Math.max(0.3, Math.sin(ang)), rp*2.5)*0.85;

/** @typedef {TreeOpts & { r0:number, len:[number,number], elev:[number,number], depth:number }} DriftOpts */

/**
 * 长一棵沉木：主枝从 (-0.42,-0.04) 斜向 +x 上方伸出，逐级分叉；所有枝合成一个几何
 * @param {()=>number} rng @param {number} seed @param {DriftOpts} o
 * @returns {{ geometry:THREE.BufferGeometry, obstacles:{c:THREE.Vector3, r:number}[], tubes:number }}
 */
export function growDriftwood(rng, seed, o){
  /** @type {THREE.BufferGeometry[]} */ const geos=[];
  /** @type {Limb[]} */ const trace=[];
  const elev=rrange(rng,o.elev[0],o.elev[1]);
  const start=new THREE.Vector3(-0.42,-0.04,rrange(rng,-0.05,0.05)), dir=new THREE.Vector3(Math.cos(elev),Math.sin(elev),rrange(rng,-0.15,0.15));
  const curve=growLimb(rng, seed, { ...o, trace }, geos, start, dir, rrange(rng,o.len[0],o.len[1]), o.r0, o.depth, true, 0);
  const obstacles=[0.3,0.65].map(t=>({ c:curve.getPointAt(t), r:o.r0*2.4+0.04 }));
  fuseLimbs(geos, trace);
  const geometry=mergeGeometries(geos, false);
  if(!geometry) throw new Error('growDriftwood: merge failed');
  for(const g of geos) g.dispose();
  return { geometry, obstacles, tubes:geos.length };
}
