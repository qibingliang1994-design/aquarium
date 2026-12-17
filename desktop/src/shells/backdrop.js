/* 缸背：哑光背膜 / 背光磨砂屏 / 水墨画屏。背光屏是真光源，其余不许自发光 */
import { CanvasTexture, SRGBColorSpace } from 'three';
import { float, vec2, vec3, positionWorld, mix, smoothstep, texture } from 'three/tsl';
import { TH, HX } from '../dims.js';
import { F } from '../frame.js';

/** @param {import('../scenes/schema.js').SceneDef} def */
export function backdrop(def){
  const B = def.backdrop, t = smoothstep(0, 1, positionWorld.y.div(TH).clamp(0,1)), albedo = mix(vec3(...B.bottom), vec3(...B.top), t);
  if(B.kind==='screen'){                                              // 磨砂亚克力后面的灯板：中上部最亮，四周自然衰减
    const x = positionWorld.x.div(HX), y = positionWorld.y.div(TH).sub(0.64).div(0.80), glow = float(1.04).div(x.mul(x).mul(0.42).add(y.mul(y).mul(0.62)).add(1));
    return { albedo, rough:float(0.8), emissive:glow.mul(B.glow ?? 0.8).mul(F.lamp) };
  }
  if(B.kind==='ink'){                                                 // 画心装在后玻璃外侧：纸绢吃光，没有高光
    const q = vec2(positionWorld.x.div(HX*2).add(0.5), positionWorld.y.div(TH));
    return { albedo:texture(inkTexture(def), q).rgb, rough:float(0.95) };
  }
  return { albedo, rough:float(0.55) };
}

/* ---- 水墨画屏 ----
 * 载入时在 CPU 上画一次，存成贴图：运行时只取一次样。墨按光学密度叠加（越叠越深、纸色始终透出来），
 * 山脚一律化进雾里，所以留白是纸，不是白颜料。backdrop.bottom / top 就是纸色（下 / 上），GI 的平均反照率也从它来
 * backdrop.ink（可选）：peaks 主山 [中心 x, 宽, 高, 浓淡, 远近 0 近..1 远]，x、高都是场景单位；moon [x, y, 半径] 烘云托月 */
const W = 2048, H = Math.round(W*TH/(HX*2)), cache = new WeakMap();
const clamp = (v,a=0,b=1) => v<a ? a : v>b ? b : v, step = (a,b,v) => { const t = clamp((v-a)/(b-a)); return t*t*(3-2*t); };
/** 与 src/utils.js 的 vnoise 逐位相同，只是记住算过的格点：一张画心上亿次取格点，绝大多数是重复的，省掉三千多毫秒里的大半 */
const SIZE = 1<<16, KX = new Int32Array(SIZE).fill(0x7fffffff), KY = new Int32Array(SIZE), KV = new Float64Array(SIZE);
const node = (x, y) => {
  const i = (Math.imul(x,73856093)^Math.imul(y,19349663))&(SIZE-1); if(KX[i]===x && KY[i]===y) return KV[i];
  const s = Math.sin(x*127.1+y*311.7)*43758.5453; KX[i] = x; KY[i] = y; return KV[i] = s-Math.floor(s);
};
export const vnoise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x-xi, yf = y-yi, u = xf*xf*(3-2*xf), v = yf*yf*(3-2*yf), a = node(xi,yi), b = node(xi+1,yi), c = node(xi,yi+1), d = node(xi+1,yi+1);
  return a+(b-a)*u+(c-a)*v+(a-b-c+d)*u*v;
};
const fbm = (x, y, n=4) => { let s = 0, a = 0.5, t = 0; for(let i=0;i<n;i++){ s += a*vnoise(x, y); t += a; a *= 0.5; x = x*2.03+17.1; y = y*2.03+9.7; } return s/t; };
const ridged = (x, y, n=4) => { let s = 0, a = 0.5, t = 0; for(let i=0;i<n;i++){ s += a*(1-Math.abs(vnoise(x, y)*2-1)); t += a; a *= 0.52; x = x*2.1+31.7; y = y*2.1+5.3; } return s/t; };
const PEAKS = [[1.30,1.2,0.86,0.42,0.9],[0.45,1.0,0.50,0.32,1],[1.75,0.8,0.60,0.80,0.45],[2.20,0.6,0.40,1.25,0.1]];

/** 画心：返回 sRGB 八位 RGBA，首行在上 @param {import('../scenes/schema.js').SceneDef} def */
export function paintInk(def, w=W, h=H){
  const B = def.backdrop, o = B.ink ?? {}, seed = def.seed*7.31, layers = o.peaks ?? PEAKS, base = o.base ?? 0.46, out = new Uint8ClampedArray(w*h*4), pen = 2*HX/w;
  // 每层先求山脊线：主峰包络 × 折皱噪声，近山碎、远山圆
  const ridges = layers.map(([cx,wd,ht,,far],k)=>Float32Array.from({ length:w }, (_,i)=>{
    const x = (i+0.5)*pen-HX, u = (x-cx)/wd, env = Math.exp(-(Math.abs(u)**1.45)*2.1), n = ridged(x*(2.5-0.5*far)+seed+k*13, k*7.7+seed, 5), s = fbm(x*9+k*31, seed+k, 3)-0.5;
    return base+ht*env*(0.22+1.05*n)+s*0.035*(1-far*0.75)*env;
  }));
  const crest = ridges.reduce((m,r)=>r.reduce((a,b)=>Math.max(a,b), m), 0)+0.06;
  for(let j=0;j<h;j++){
    const y = (1-(j+0.5)/h)*TH;
    for(let i=0;i<w;i++){
      const x = (i+0.5)*pen-HX, near = y<crest || o.moon, pool = near ? fbm(x*2.3+seed, y*3.1+4, 4) : 0.5, grain = fbm(x*26+3, y*26+seed, 3), bleed = near ? (fbm(x*34+seed, y*34, 2)-0.5)*0.016 : 0; let d = 0;
      if(y<crest) for(let k=0;k<layers.length;k++){
        const [cx,wd,,a,far] = layers[k], t = ridges[k][i]-y+bleed*(0.4+far); if(t<-0.05) continue;
        const soft = 0.006+0.020*far, edge = step(-soft, soft, t), side = Math.exp(-(((x-cx)/wd)**2)*1.1), fade = (0.16+0.10*far)*(0.6+0.9*pool), wash = 0.75*Math.exp(-Math.max(t,0)/fade)+0.25*Math.exp(-Math.max(t,0)/0.022);
        let s = a*edge*side*wash*(0.62+0.76*pool);
        if(far<0.7 && t>0){                                           // 披麻皴：顺着山势往下的干笔长线，只落在山的上半截
          const slope = (ridges[k][Math.min(w-1,i+6)]-ridges[k][Math.max(0,i-6)])/(12*pen), u = x+slope*t*0.75+(pool-0.5)*0.22+0.02*Math.sin(t*30+x*9), line = vnoise(u*64+k*9, t*9+seed), dry = vnoise(u*150, t*40+k);
          s += a*side*Math.exp(-t/0.15)*step(0.52, 0.86, line)*step(0.30, 0.80, dry)*(0.60-0.5*far)*step(0.30, 0.60, pool);
          const dot = vnoise(x*38+k*5, y*38+seed); s += a*side*Math.exp(-(((t-0.012)/0.022)**2))*step(0.62, 0.80, dot)*0.55*(1-far);   // 脊线上的点苔，当作远树
        }
        d = d*(1-0.35*edge*side*wash)+s;
      }
      // 平远的水口：几笔极淡的横抹
      d += 0.05*step(0.60, 0.85, vnoise(x*1.3+seed, y*26+2))*step(0.30, 0.46, y)*(1-step(0.52, 0.66, y));
      if(o.moon){ const [mx,my,r] = o.moon, q = Math.hypot(x-mx, y-my); d += 0.13*Math.exp(-((Math.max(q-r,0)/(r*1.1))**1.4))*step(r-0.008, r+0.010, q+bleed)*(0.5+pool); }   // 月亮是留出来的，墨只染它周围的云
      // 绢的经纬比像素细，只留下疏密不匀的横纹与竖纹；旧纸的黄斑很淡
      const weave = 1+0.050*(vnoise(x*9, y*330)-0.5)+0.040*(vnoise(x*330, y*9)-0.5)+0.05*(grain-0.5), age = fbm(x*0.9+seed*2, y*0.9, 3)-0.5, ink = d*(0.86+0.28*grain), m = step(0, TH, y), q = (j*w+i)*4;
      for(let c=0;c<3;c++){ const paper = (B.bottom[c]+(B.top[c]-B.bottom[c])*m)*weave*(1+age*[-0.10,-0.11,-0.13][c]), v = clamp(paper*Math.exp(-ink*[1.62,1.56,1.46][c]), 0.02, 0.8); out[q+c] = 255*(v<=0.0031308 ? v*12.92 : 1.055*v**(1/2.4)-0.055); }
      out[q+3] = 255;
    }
  }
  return { data:out, width:w, height:h };
}
function inkTexture(def){
  if(cache.has(def)) return cache.get(def);
  const p = paintInk(def), c = new OffscreenCanvas(p.width, p.height); c.getContext('2d').putImageData(new ImageData(p.data, p.width, p.height), 0, 0);
  const t = new CanvasTexture(/** @type {any} */ (c)); t.colorSpace = SRGBColorSpace; t.anisotropy = 8; cache.set(def, t); return t;
}
