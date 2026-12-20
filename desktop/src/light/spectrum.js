/* ================================================================
 * 灯珠光谱 → 着色要用的几个数（纯函数，不碰渲染）
 *   color   折进 sRGB 色域的线性颜色，最大分量 = 1
 *   excite  激发荧光的本领，皇家蓝 = 1。按“线性颜色的最大分量”归一，和 color 同一个尺度
 *   photons 同一尺度下的光合光子数，皇家蓝 = 1（测光换算用）
 *   raw     没加白光之前的线性颜色，与 color 同一尺度，有负值（算物体在这种光下的颜色用）
 * 窄带光都超出 sRGB：逐通道加等量白光直到没有负值，色相不变、饱和度降低，各通道之间仍可相加
 * ================================================================ */
const LO = 380, HI = 780;
/** CIE 1931 配色函数的多峰高斯拟合（Wyman, Sloan, Shirley, JCGT 2013）：[幅度, 峰, 左宽倒数, 右宽倒数] */
const CMF = [
  [[0.362,442.0,0.0624,0.0374], [1.056,599.8,0.0264,0.0323], [-0.065,501.1,0.0490,0.0382]],
  [[0.821,568.8,0.0213,0.0247], [0.286,530.9,0.0613,0.0322]],
  [[1.217,437.0,0.0845,0.0278], [0.681,459.0,0.0385,0.0725]],
];
const TO_RGB = [[3.2406,-1.5372,-0.4986], [-0.9689,1.8758,0.0415], [0.0557,-0.2040,1.0570]];
const lobe = (l, [a,m,s1,s2]) => a*Math.exp(-0.5*((l-m)*(l<m ? s1 : s2))**2);

/** 一颗灯珠：[峰值 nm, 半高宽 nm, 权重] 的若干高斯峰之和 @typedef {[number,number,number][]} Peaks */
/** @type {Record<string, Peaks>} 窄带峰按常见 LED 的半高宽假设 */
export const LEDS = {
  violet:[[415,15,1]], royal:[[450,20,1]], blue:[[470,25,1]], green:[[525,33,1]], red:[[660,20,1]],
  cool:[[450,20,0.95],[555,125,0.62]], warm:[[450,20,0.38],[600,130,0.85]],
};
/** @param {Peaks} peaks @param {number} l */
export const power = (peaks, l) => peaks.reduce((s,[m,w,k])=>s+k*Math.exp(-0.5*((l-m)*2.3548/w)**2), 0);

/** 珊瑚荧光蛋白的激发宽峰：皇家蓝附近最强，紫光与天蓝次之，绿光以后归零。只定相对强弱 */
const absorb = l => Math.exp(-0.5*((l-455)/(l<455 ? 32 : 24))**2);

/** 窄带光照到底色为 a（线性 sRGB）的表面时反射多少 = SEE · a，每行合计 1。
 * 三个数推不出唯一的反射光谱，所以按 24 色标准色卡的实测光谱做最小二乘；再用 ANGERS 库里 45 片真叶子核对：中位叶子红光差 15%，绿、蓝差 5% 上下（直接拿红分量当 660 nm 反射率会差 55%） */
export const SEE = { red:[1.146,-0.355,0.209], green:[-0.062,0.925,0.137], blue:[-0.024,0.188,0.836] };

/** 积分 @param {Peaks} peaks @returns {{ xyz:number[], photons:number, excite:number }} */
export function integrate(peaks){
  const xyz = [0,0,0]; let photons = 0, excite = 0;
  for(let l=LO;l<=HI;l++){
    const p = power(peaks, l); for(let i=0;i<3;i++) for(const c of CMF[i]) xyz[i] += p*lobe(l, c);
    if(l>=400 && l<=700) photons += p*l;                                                    // 光子数正比于能量 × 波长
    excite += p*l*absorb(l);
  }
  return { xyz, photons, excite };
}
/** XYZ → 线性 sRGB，可能有负值 @param {number[]} xyz */
export const toRGB = xyz => TO_RGB.map(r=>r[0]*xyz[0]+r[1]*xyz[1]+r[2]*xyz[2]);
/** 加等量白光到没有负值 @param {number[]} rgb */
export const intoGamut = rgb => { const m = Math.min(0, ...rgb); return rgb.map(v=>v-m); };
/** 线性 sRGB → CIE u′v′ @param {number[]} c */
export function uv([r,g,b]){
  const X = 0.4124*r+0.3576*g+0.1805*b, Y = 0.2126*r+0.7152*g+0.0722*b, Z = 0.0193*r+0.1192*g+0.9505*b, s = X+15*Y+3*Z; return [4*X/s, 9*Y/s];
}

/** @param {Peaks} peaks */
function raw(peaks){
  const { xyz, photons, excite } = integrate(peaks), lin = toRGB(xyz), rgb = intoGamut(lin), m = Math.max(...rgb);
  return { color:rgb.map(v=>v/m), raw:lin.map(v=>v/m), photons:photons/m, excite:excite/m };
}
const UNIT = raw(LEDS.royal);
/** @param {Peaks} peaks @returns {{ color:number[], raw:number[], photons:number, excite:number }} */
export function describe(peaks){ const r = raw(peaks); return { color:r.color, raw:r.raw, photons:r.photons/UNIT.photons, excite:r.excite/UNIT.excite }; }

/** 每缸的白通道颜色就用场景里签收过的 lamp.col，光谱取冷白与暖白按最接近它的比例混合，只用来算光子数
 * @param {number[]} col @returns {{ warm:number, photons:number }} photons 与 describe 同一尺度（col 的最大分量 = 1 时） */
export function fitWhite(col){
  const aim = uv(col); let best = 1e9, warm = 0, photons = 1;
  for(let i=0;i<=50;i++){
    const w = i/50, r = describe([...LEDS.cool.map(([m,s,k])=>/** @type {[number,number,number]} */ ([m,s,k*(1-w)])), ...LEDS.warm.map(([m,s,k])=>/** @type {[number,number,number]} */ ([m,s,k*w]))]), q = uv(r.color), d = Math.hypot(q[0]-aim[0], q[1]-aim[1]);
    if(d<best){ best = d; warm = w; photons = r.photons; }
  }
  return { warm, photons };
}
