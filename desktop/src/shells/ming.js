/* 明式红木：攒边打槽的木框、冰盘沿台面、束腰、四扇落堂装板门、素牙条与内翻马蹄足。不雕花，只靠线脚和比例
 * 红木纹理沿贴图 U 走，一张贴图就是一米见方的整板；每根构件各取一段料，门心板挑有山水纹的位置。木作挤出器与和风缸型共用（zen.js 的 joiner） */
import { CylinderGeometry, TorusGeometry } from 'three/webgpu';
import { attribute, float } from 'three/tsl';
import { HW, HD, TH, FLOOR_Y, cm } from '../dims.js';
import { LAMP_Y, LAYER } from '../lamps.js';
import { joiner, rebate, rect } from './zen.js';
import { outer, wet } from './filter.js';

/** @type {import('./filter.js').Filter} */ const FILTER = { kind:'smoke', intake:-2.08, bar:[0.98,2.04], sponge:true, clear:0.075 };
/** @param {any} c */
export const inside = c => wet(c, FILTER);
export const surfaces = ['wood_rosewood', 'metal_brushed_dark'];
const PLANK = cm(100);
/** 门心板的取料中心（贴图里的沿纹、横纹位置，0–1）：三道山水纹各取一段，第四扇用第一道的另一半，互不重叠；山尖各偏离正中一点 */
const DOOR = [[0.24,0.825],[0.30,0.335],[0.76,0.135],[0.78,0.755]];
/** 混面起线：外侧面微微鼓起，两边各压一道细线脚。w 沿断面第一轴（鼓面朝 +a），h 沿第二轴 */
const molded = (w, h, bulge=0.010, bead=0.010) => {
  const p = [[-w/2,h/2],[-w/2,-h/2],[w/2-bulge,-h/2],[w/2-bulge,-h/2+bead*0.55]], n = 8;
  for(let i=0;i<=n;i++){ const t = i/n*2-1; p.push([w/2-bulge*0.75+bulge*0.75*Math.sqrt(1-t*t*0.92), t*(h/2-bead)]); }
  p.push([w/2-bulge,h/2-bead*0.55],[w/2-bulge,h/2]); return p;
};
/** 冰盘沿：上沿一道平线，往下内收成弧，底边再压一道细线。a 朝外，y 朝上 */
const ice = (w, t, back=0.06) => {
  const p = [[-w/2,t/2],[-w/2,-t/2],[w/2-back,-t/2],[w/2-back,-t/2+0.010],[w/2-back+0.008,-t/2+0.013]], y0 = -t/2+0.013, y1 = t/2-0.026;
  for(let i=1;i<=9;i++){ const a = i/9*Math.PI/2; p.push([w/2-back+0.008+(back-0.014)*Math.sin(a), y0+(y1-y0)*(1-Math.cos(a))]); }
  p.push([w/2,t/2-0.022],[w/2,t/2-0.005],[w/2-0.005,t/2]); return p;
};
const flipA = p => p.map(([a,b])=>[-a,b]).reverse();

export function build(k){
  const W = (grain, o={}) => k.surface('wood_rosewood', { grain, size:PLANK, shift:attribute('shift','vec2'), rough:0.72, tint:[0.38,0.64,0.58], ...o });
  const J = joiner(k, { h:W('h'), v:W('v'), along:'u', pieces:PLANK }), steel = k.surface('metal_brushed_dark', { size:1.6, metal:0.3, k:0.8 }), shade = k.cavity([0.016,0.009,0.007], 0.75);
  const brass = k.plain([0.52,0.36,0.15], 0.34, { metal:float(1) });
  tank(J); J.flush(); rebate(J); canopy(k, J, steel); J.flush({ layer:LAYER }); cabinet(k, J, shade, brass);
  outer(k, FILTER); k.backStrip();
}

/** 一圈四十五度格角的木框（水平放）。X、Z 是外沿半长，prof 的 +a 朝外 */
function ring(J, X, Z, y, w, prof, c=0.0022){
  for(const s of [-1,1]){
    const P = s>0 ? prof : flipA(prof);
    J.bar({ axis:'x', len:(X-w/2)*2, prof:P, at:[0,y,s*(Z-w/2)], c, ends:[a=>-s*a, a=>s*a] });
    J.bar({ axis:'z', len:(Z-w/2)*2, prof:P, at:[s*(X-w/2),y,0], c, ends:[a=>-s*a, a=>s*a] });
  }
}
/** 缸框：托座与顶框都是格角攒边，四根立柱夹在中间，柱面混面 */
function tank(J){
  const X = HW+0.052, Z = HD+0.052, yB = 0.104, yT = TH-0.030;
  ring(J, X+0.016, Z+0.016, (yB-0.02)/2, 0.092, molded(0.092, yB+0.02, 0.014, 0.012));
  ring(J, X+0.004, Z+0.004, yT+0.033, 0.086, molded(0.086, 0.066, 0.012, 0.009));
  for(const sx of [-1,1]) for(const sz of [-1,1]) J.bar({ axis:'y', len:yT-yB+0.004, prof:rect(0.086,0.086,0.026,5), at:[sx*(X-0.043),(yT+yB)/2,sz*(Z-0.043)], c:0 });
}
/** 灯檐：两头各一副圆材小架，托一块冰盘沿的薄檐；灯条藏在前后枋子之间 */
function canopy(k, J, steel){
  const X = HW+0.012, y0 = TH+0.034, zc = 0.02, yb = LAMP_Y-0.022, round = rect(0.040,0.040,0.02,5);
  k.lamp(steel, { mount:'none', w:4.0, d:0.29, h:0.045 });
  for(const sx of [-1,1]){
    for(const sz of [-1,1]) J.bar({ axis:'y', len:yb+0.06-y0, prof:round, at:[sx*X,(yb+0.06+y0)/2,zc+sz*0.160], c:0 });
    for(const t of [0.085,0.150]) J.bar({ axis:'z', len:0.30, prof:rect(0.022,0.022,0.011,4), at:[sx*X,y0+t,zc], c:0 });                // 双圆枨
    J.bar({ axis:'z', len:0.45, prof:rect(0.062,0.026,0.010), at:[sx*X,y0+0.011,zc], c:0.006 });
  }
  for(const s of [-1,1]) J.bar({ axis:'x', len:X*2+0.06, prof:rect(0.026,0.088,0.006), at:[0,yb+0.044,zc+s*0.168], c:0.004 });
  const L = X+0.17, D = 0.265, t = 0.052, y = yb+0.088+t/2, w = 0.11, P = ice(w, t, 0.044);                                            // 檐板四边攒框，心板落槽
  for(const s of [-1,1]){ const Q = s>0 ? P : flipA(P); J.bar({ axis:'x', len:(L-w/2)*2, prof:Q, at:[0,y,zc+s*(D-w/2)], c:0.0015, ends:[a=>-s*a, a=>s*a] }); J.bar({ axis:'z', len:(D-w/2)*2, prof:Q, at:[s*(L-w/2),y,zc], c:0.0015, ends:[a=>-s*a, a=>s*a] }); }
  J.bar({ axis:'x', len:(L-w)*2+0.01, prof:rect((D-w)*2+0.01,t-0.005,0.002,1), at:[0,y,zc], c:0 });
}
/** 柜：台面 → 束腰 → 柜身（四腿通高，边抹攒框门）→ 牙条 → 马蹄足 */
function cabinet(k, J, shade, brass){
  const X = HW+0.175, Z = HD+0.155, top = -0.02, T = 0.094, base = FLOOR_Y, mid = { y0:FLOOR_Y/2 }, F = 0.20;
  ring(J, X, Z, top-T/2, F, ice(F, T, 0.072));
  J.bar({ axis:'x', len:(X-F)*2+0.01, prof:rect((Z-F)*2+0.01,T-0.016,0.002,1), at:[0,top-T/2-0.006,0], c:0 }); J.flush({ y0:top-T/2 });              // 心板比边抹低 2 mm
  const bx = X-0.085, bz = Z-0.085, waist = 0.066, yW = top-T, y1 = yW-waist;                                                         // bx / bz：柜身外沿半长
  ring(J, bx-0.016, bz-0.016, yW-waist/2, 0.05, rect(0.05,waist+0.004,0.003), 0);                                                       // 束腰
  ring(J, bx+0.010, bz+0.010, y1-0.012, 0.09, molded(0.09, 0.024, 0.010, 0.002));                                                       // 托腮
  // 四腿：上段方材倒圆，近地处先收细、再向内翻出马蹄；腿与足是同一根料，取料位置相同
  let legs = 0; const leg = 0.122, yt = y1-0.024, foot = 0.22;
  const hoof = s => { const t = 1-s; return t<0.55 ? -0.014*Math.sin(t/0.55*Math.PI) : 0.060*Math.sin((t-0.55)/0.45*Math.PI*0.62); };
  for(const sx of [-1,1]) for(const sz of [-1,1]){
    const at = y => [sx*(bx-leg/2), y, sz*(bz-leg/2)], shift = [0.9+legs*1.1, 0.35+legs++*0.93], prof = rect(leg,leg,0.012,3), f = (v, o, g) => v*o>0 ? v : v-o*g*Math.min(1, Math.abs(v)/(leg/2));
    J.bar({ axis:'y', len:yt-base-foot, prof, at:at((yt+base+foot)/2), c:0, shift }); J.bar({ axis:'y', len:foot, prof, at:at(base+foot/2), c:0, shift, cuts:26, warp:(s,a,b)=>{ const g = hoof(s); return [f(a,sx,g), f(b,sz,g)]; } });
  }
  const apron = 0.130, yBot = base+0.34, inX = bx-leg, inZ = bz-leg, rail = 0.066, zf = bz-0.012, xf = bx-0.012;
  for(const s of [-1,1]){
    J.bar({ axis:'x', len:inX*2+0.01, prof:rect(0.07,rail,0.006), at:[0,yt-rail/2,s*(zf-0.035)], c:0 }); J.bar({ axis:'x', len:inX*2+0.01, prof:rect(0.07,rail,0.006), at:[0,yBot+rail/2,s*(zf-0.035)], c:0 });
    J.bar({ axis:'z', len:inZ*2+0.01, prof:rect(0.07,rail,0.006), at:[s*(xf-0.035),yt-rail/2,0], c:0 }); J.bar({ axis:'z', len:inZ*2+0.01, prof:rect(0.07,rail,0.006), at:[s*(xf-0.035),yBot+rail/2,0], c:0 });
    skirt(J, 'x', inX, apron, yBot, s*(zf-0.028)); skirt(J, 'z', inZ, apron, yBot, s*(xf-0.028));
  }
  // 柜肚：门后的暗腔与底板
  k.box(shade, inX*2+0.04, yt-yBot-0.02, bz*2-0.22, 0, (yt+yBot)/2, 0, 0.002); J.flush(mid);
  // 侧山：两块落堂装板，中间一根横枨
  const y0 = yBot+rail, hIn = yt-rail-y0;
  for(const s of [-1,1]){ const m = y0+hIn*0.62; J.bar({ axis:'z', len:inZ*2+0.01, prof:rect(0.05,0.056,0.006), at:[s*(xf-0.030),m,0], c:0 }); for(const [a,b] of [[y0,m-0.028],[m+0.028,yt-rail]]) panel(J, 'x', s, xf-0.040, 0, (a+b)/2, inZ*2, b-a); }
  // 正面四扇门，两两对开
  const n = 4, w = inX*2/n, h = hIn-0.010, yc = y0+hIn/2, st = 0.092, dz = zf-0.026, th = 0.046;
  for(let i=0;i<n;i++){
    const cx = -inX+w*(i+0.5), dw = w-0.010, H2 = h/2-st/2, W2 = dw/2-st/2;
    for(const s of [-1,1]){                                                                                                           // 门边门头四十五度格角；里口起斜线
      J.bar({ axis:'y', len:H2*2, prof:rect(st,th,0.006), at:[cx+s*W2,yc,dz], c:0.0016, ends:[a=>-s*a, a=>s*a] }); J.bar({ axis:'x', len:W2*2, prof:rect(th,st,0.006), at:[cx,yc+s*H2,dz], c:0.0016, ends:[(a,b)=>-s*b, (a,b)=>s*b] });
      J.bar({ axis:'y', len:h-st*2, prof:lip(s, false), at:[cx+s*(dw/2-st),yc,dz+th/2], c:0 }); J.bar({ axis:'x', len:dw-st*2, prof:lip(s, true), at:[cx,yc+s*(h/2-st),dz+th/2], c:0 });
    }
    panel(J, 'z', 1, dz+0.002, cx, yc, dw-st*2, h-st*2, [DOOR[i][0]*PLANK-yc, DOOR[i][1]*PLANK-cx]);
    const o = i%2 ? -1 : 1; fitting(k, brass, cx+o*(dw/2-st*0.52), yc+0.16, dz+th/2);
    for(const t of [-0.36,0.36]) for(const e of [-1,1]) k.add(new CylinderGeometry(0.0075,0.0075,0.052,14), brass, cx-o*(dw/2+0.002), yc+t*h+e*0.027, dz+th/2-0.001);       // 圆轴合页
  }
  for(let i=0;i<=n;i++) J.bar({ axis:'y', len:h+0.008, prof:rect(0.020,0.010,0.002,1), at:[-inX+w*i,yc,dz+th/2-0.0105], c:0 });               // 门边裁口：缝里看到的是木头，不是直通柜内的黑缝
  J.flush(mid);
}
/** 门框内沿的斜起线：从框面斜落到心板上，斜面朝外受光，框与板之间不留黑缝。s 是边框在哪一侧，lie 是横料 */
const LIP = [[-0.016,-0.024],[0.002,-0.024],[0.002,0.0005],[-0.003,0.0005],[-0.016,-0.015]];
const lip = (s, lie) => { const p = LIP.map(([a,b])=>lie ? [b,s*a] : [s*a,b]); return (s>0)===lie ? p.reverse() : p; };
/** 心板：四边削薄成缓坡再入槽，所以中间比边高一线。n 是朝外的轴，shift 指定取料位置 */
function panel(J, n, s, at, c, y, w, h, shift){
  const b = 0.055, t = 0.014, pts = [[-w/2-0.006,-t],[w/2+0.006,-t],[w/2+0.006,0],[w/2-b,t],[-w/2+b,t],[-w/2-0.006,0]], taper = (q,a,e) => { const d = Math.min(q,1-q)*(h+0.012); return e>0.5*t ? e-(t)*(1-Math.min(1,d/b)) : e; };
  const prof = n==='z' ? pts : pts.map(([a,e])=>[s*e,a]); if(n!=='z' && s>0) prof.reverse();
  J.bar({ axis:'y', len:h+0.012, prof, at:n==='z' ? [c,y,at] : [s*at,y,c], c:0, shift, cuts:Math.round(h/b)*4, warp:(q,a,e)=>n==='z' ? [a,taper(q,a,e)] : [s*taper(q,e,s*a),e] });
}
/** 素牙条：一木连做的牙头，下沿一道壶门式的缓弧；沿长边挤不出弧线，所以按小段接成 */
function skirt(J, axis, half, h, y, off){
  const drop = u => h*(0.50+0.50*Math.exp(-(((half-Math.abs(u))/0.17)**2)));
  const top = y+0.004, t = 0.026, prof = [[t/2,0],[-t/2,0],[-t/2,-1],[t/2-0.005,-1],[t/2,-0.96]];
  J.bar({ axis, len:half*2+0.01, prof, at:axis==='x' ? [0,top,off] : [off,top,0], c:0, cuts:110, warp:(s,a,b)=>[a, b*drop((s-0.5)*half*2)] });
}
/** 铜活：圆面叶、屈戌与一枚垂环 */
function fitting(k, brass, x, y, z){
  const plate = new CylinderGeometry(0.046,0.048,0.005,48); plate.rotateX(Math.PI/2); k.add(plate, brass, x, y, z+0.0025);
  const rim = new TorusGeometry(0.043,0.0022,8,48); k.add(rim, brass, x, y, z+0.005);
  const pin = new CylinderGeometry(0.0075,0.009,0.018,18); pin.rotateX(Math.PI/2); k.add(pin, brass, x, y+0.012, z+0.013);
  const hoop = new TorusGeometry(0.026,0.0036,10,40); hoop.rotateX(-0.10); k.add(hoop, brass, x, y-0.014, z+0.0135);
}
