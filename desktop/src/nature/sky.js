/* ================================================================
 * 天空：载入时在 CPU 上算一张全景图，代替室内那张 HDRI。蓝天、碎积云、四周的树冠；太阳本身不画进去（由 sun.js 那盏灯负责），只留它周围的光晕
 * 池水里映的就是它：树冠压着的地方反光暗，水看得透；露出天空的地方泛白
 * ================================================================ */
import { DataTexture, FloatType, RGBAFormat } from 'three/webgpu';
import { mulberry } from '../build/kit.js';
import { SUN_AIR } from './sun.js';

const W = 1024, H = 512, N = 256, clamp = (v, a=0, b=1) => v<a ? a : v>b ? b : v, step = (a, b, v) => { const t = clamp((v-a)/(b-a)); return t*t*(3-2*t); }, mix = (a, b, t) => a+(b-a)*t;
/** 查表的二维值噪声，周期 256；每一层换个偏移 @param {number} seed */
function noiseOf(seed){
  const r = mulberry(seed), T = Float32Array.from({ length:N*N }, ()=>r());
  const at = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = x-i, b = y-j, u = a*a*(3-2*a), v = b*b*(3-2*b), g = (p,q) => T[(q&255)*N+(p&255)]; return mix(mix(g(i,j), g(i+1,j), u), mix(g(i,j+1), g(i+1,j+1), u), v); };
  return (x, y, n=5) => { let s = 0, k = 0.5, w = 0; for(let i=0;i<n;i++){ s += at(x+i*37.7, y+i*91.3)*k; w += k; k *= 0.52; x *= 2.03; y *= 2.03; } return s/w; };
}
/** 树冠的上沿（弧度）与枝叶的疏密。a = 方位 0..2π，首尾要接上，所以沿圆周取噪声 */
const HIGH = 0.68, LOW = 0.24;
/** @param {{ seed?:number, sat?:number }} [o] @returns {any} 与 loadHDRI 相同用法的线性浮点贴图 */
export function buildSky({ seed=5 }={}){
  const data = new Float32Array(W*H*4), n1 = noiseOf(seed), n2 = noiseOf(seed+17), n3 = noiseOf(seed+31);
  for(let j=0;j<H;j++){
    const el = (0.5-(j+0.5)/H)*Math.PI, y = Math.sin(el), c = Math.cos(el);
    for(let i=0;i<W;i++){
      const az = ((i+0.5)/W-0.5)*Math.PI*2, x = Math.cos(az), z = Math.sin(az), o = (j*W+i)*4, dot = (x*SUN_AIR[0]+z*SUN_AIR[2])*c+y*SUN_AIR[1], ang = Math.acos(clamp(dot,-1,1));
      if(y<-0.02){ data.set([0.05,0.06,0.03,1], o); continue; }                       // 地平线以下不会直接看到，着色器用岸面代替
      const t = Math.pow(clamp(y), 0.42), px = x*c/(y+0.16)*1.5, pz = z*c/(y+0.16)*1.5;
      let r = mix(0.86, 0.19, t), g = mix(0.93, 0.36, t), b = mix(1.00, 0.80, t);
      const halo = 1.5*Math.exp(-ang/0.10)+0.42*Math.exp(-ang/0.42); r += halo; g += halo*0.95; b += halo*0.86;
      // 碎积云：两层噪声互相扭一下，边缘才卷；背光的底部灰一点。头顶少一些：俯看时水面映的就是那一块，云多了整口池泛白发灰
      const wx = n2(px*0.9, pz*0.9, 3)-0.5, wz = n2(px*0.9+40, pz*0.9+9, 3)-0.5, high = step(0.55, 1.0, el), d = n1(px*0.95+pz*0.35+wx*2.6+3, pz*0.95-px*0.35+wz*2.6+8)-0.09*high, k = step(0.50, 0.70, d), core = step(0.60, 0.86, d);
      const lit = mix(1.75, 1.02, core)+0.9*Math.exp(-ang/0.5); r = mix(r, lit, k*0.94); g = mix(g, lit*0.995, k*0.94); b = mix(b, lit*1.02, k*0.94);
      // 先把坐标扭一下，不然值噪声的格子在倒影里看得出方块
      // 树冠：上沿起伏，越靠边越稀，叶隙里漏出天空；向阳的一侧叶子透着黄绿
      const ca = x*2.1+30, sa = z*2.1+30, edge = LOW+(HIGH-LOW)*step(0.34, 0.70, n3(ca, sa, 4)), wa = (n3(az*6+el*11, el*13-az*4, 3)-0.5)*3.2, wb = (n1(az*5-el*9+60, el*12+az*5+20, 3)-0.5)*3.2, leaf = n2(az*9+el*7+wa, el*21-az*4+wb, 5), gap = n1(az*22+el*15+7+wa*1.6, el*48-az*9+wb*1.6, 4), m = step(-0.05, 0.05, edge+(leaf-0.5)*0.24-el)*step(0.30, 0.42, gap+0.9*step(0.02, 0.32, edge-el));
      if(m>0){ const s = 0.030+0.075*n1(az*30, el*80+5, 4)*step(-0.4, 0.5, el), back = 1+3.2*Math.exp(-ang/0.55); r = mix(r, s*0.80*back, m); g = mix(g, s*1.12*back, m); b = mix(b, s*0.42, m); }
      data[o] = r; data[o+1] = g; data[o+2] = b; data[o+3] = 1;
    }
  }
  const tex = new DataTexture(data, W, H, RGBAFormat, FloatType); tex.flipY = false; tex.needsUpdate = true; return tex;
}
