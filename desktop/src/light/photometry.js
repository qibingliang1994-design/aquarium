/* 测光换算（纯函数）：着色器里的线性照度 → 光合光子通量密度 PPFD（µmol/m²/s）。
 * 绝对值来自一盏参考灯的总光子数：灯发出多少、按配光有多少落进缸口、再由着色器算到每一点，中间不另设系数。都是估算 */
import { HX, HZ, WY } from '../dims.js';
import { describe, fitWhite, integrate, LEDS } from './spectrum.js';

const M = 0.26, K_PHOTON = 1e-9/(6.62607e-34*2.99792e8*6.02214e23)*1e6;           // 1 单位 = 0.26 m；能量 × 波长（nm）→ µmol
/** 参考灯的额定总输出。rated 是额定流明对应的各通道亮度：真灯受总功率限制，滑杆全推到顶会超过额定，所以锚点不跟着 GAIN 走。依据与取舍见 docs/desktop-lighting-spec.md 附录
 * fresh：120 cm 水草灯，标称 11000 lm，按全开时的光谱折算；reef：两盏 90 W 级礁灯，按 2.2 µmol/J 假设 */
export const REFERENCE = { fresh:{ lumens:11000, rated:{ white:1, red:0.25, green:0.35, blue:0.8 } }, reef:{ ppf:2*90*2.2 } };

/** 各通道开到顶时的光子数（与 describe 同一相对尺度） @param {string[]} channels @param {Record<string,number>} gain @param {number[]} white 白通道颜色 */
export function photonsOf(channels, gain, white){
  return Object.fromEntries(channels.map(c=>[c, c==='white' ? fitWhite(white).photons*Math.max(...white) : c==='moon' ? fitWhite(white).photons*Math.max(...white)*0.04 : describe(LEDS[c]).photons*(gain[c] ?? 0)]));
}
/** 额定工况下各通道的光子数 @param {'fresh'|'reef'} kind @param {string[]} channels @param {Record<string,number>} gain @param {number[]} white */
export const ratedOf = (kind, channels, gain, white) => { const R = REFERENCE[kind]; return photonsOf(channels, 'rated' in R ? R.rated : gain, white); };
/** 参考灯额定输出 µmol/s @param {'fresh'|'reef'} kind @param {string[]} channels @param {Record<string,number>} gain @param {number[]} white */
export function totalPPF(kind, channels, gain, white){
  const R = REFERENCE[kind]; if('ppf' in R) return R.ppf;
  const ph = ratedOf(kind, channels, gain, white), parts = channels.filter(c=>c!=='moon').map(c=>{ const s = integrate(c==='white' ? LEDS.cool : LEDS[c]), n = s.photons*K_PHOTON; return { ph:ph[c], lm:683*s.xyz[1]/n }; });      // 每 µmol/s 的流明
  return R.lumens/(parts.reduce((a,p)=>a+p.ph*p.lm,0)/parts.reduce((a,p)=>a+p.ph,0));
}
/** 灯段配光，与 gi.js 的 lampGeom 同一条式子（不含距离项以外的遮挡） */
function geom(x, y, z, lx, ly){
  const px = lx+Math.max(-0.62, Math.min(0.62, x-lx))*0.85, dx = px-x, dy = ly-y, dz = 0.02-z, d2 = dx*dx+dy*dy+dz*dz, c = dy/Math.sqrt(d2), t = Math.max(0, Math.min(1, (c-0.20)/0.62)); return Math.max(c,0)**1.6*t*t*(3-2*t)/Math.max(d2,0.05)*c;
}
/** 水面那一层高度上，灯的总通量与落进缸口的通量（着色器单位 × 场景单位²）
 * @param {{ x:number, k:number }[]} lamps @param {number} effY 灯的等效高度 */
export function flux(lamps, effY, y=WY-0.001){
  let all = 0, into = 0; const s = 0.05; for(let x=-9;x<9;x+=s) for(let z=-9;z<9;z+=s){ const X = x+s/2, Z = z+s/2; let e = 0; for(const l of lamps) e += l.k*geom(X,y,Z,l.x,effY); e *= s*s; all += e; if(Math.abs(X)<HX && Math.abs(Z)<HZ) into += e; }
  return { all, into };
}
/** 某点的 PPFD。E 着色器照度（线性 RGB）；mix 当前灯色 × 总亮度 × 光强；ch 当前通道强度（已乘总亮度）；tint 色温滤片
 * 三个波段各有透过率，按每个通道的能量落在哪个波段加权。室内光按灯光的光谱折算；灯里没有的波段按白光折算
 * @param {number[]} E @param {{ mix:number[], intensity:number, ch:Record<string,number>, colors:Record<string,number[]>, photons:Record<string,number>, perUnit:number, tint?:number[] }} o */
export function ppfd(E, { mix, intensity, ch, colors, photons, perUnit, tint=[1,1,1] }){
  const T = E.map((e,i)=>mix[i]>1e-6*intensity ? e/mix[i]*tint[i] : 0), W = colors.white, whole = W[0]+W[1]+W[2]; let s = 0;
  E.forEach((e,i)=>{ if(T[i]===0) s += e/intensity*photons.white/whole; });
  for(const [c,v] of Object.entries(ch)){ const col = colors[c]; if(!col || v<=0) continue; const w = col[0]+col[1]+col[2]; s += v*photons[c]*(col[0]*T[0]+col[1]*T[1]+col[2]*T[2])/w; }
  return s*perUnit;
}
/** 每单位（光子数 × 透过率）合多少 µmol/m²/s */
export const perUnit = (ppf, photons, lamps, effY) => ppf/Object.entries(photons).reduce((a,[c,v])=>a+(c==='moon' ? 0 : v),0)/(flux(lamps, effY).all*M*M);
export { geom };
