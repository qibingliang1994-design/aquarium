/* 缸壳共用件：盒体登记、玻璃实体边、硅胶缝、吊线 / 支脚灯架。缸外物件一律 interior:false */
import { CylinderGeometry, Group, Mesh, PlaneGeometry } from 'three/webgpu';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Fn, float, vec3, normalWorldGeometry, positionWorld, select, smoothstep } from 'three/tsl';
import { HW, HD, TH, GLASS, FLOOR_Y, HX, HZ, WY } from '../dims.js';
import { gMaterial } from '../gbuffer.js';
import { planar } from '../surface.js';
import { LAMP_Y, LAYER } from '../lamps.js';
import { F } from '../frame.js';
import { backdrop } from './backdrop.js';

/** 盒体按法线选投影平面；grain='v' 时木纹竖走。倒角面取最近的主平面，不会拉伸 */
export const boxST = (grain='h') => Fn(()=>{
  const n = normalWorldGeometry.abs(), p = positionWorld, st = select(n.y.greaterThan(n.x.max(n.z)), p.xz, select(n.x.greaterThan(n.z), p.zy, p.xy));
  return grain==='v' ? st.yx : st;
})();

export function shellKit({ def, lampCol, surfaces }){
  const g = new Group(); g.name = 'exterior';
  const add = (geo, mat, x=0, y=0, z=0) => { const m = new Mesh(geo, mat); m.position.set(x,y,z); m.frustumCulled = false; g.add(m); return m; };
  const box = (mat,w,h,d,x,y,z,r=0.006) => add(new RoundedBoxGeometry(w,h,d,3,Math.min(r,w/2.1,h/2.1,d/2.1)), mat, x,y,z);
  /** 平铺材质 → 缸外材质 @param {string} name @param {{ grain?:'h'|'v', size?:number, tint?:number[], k?:number, rough?:number, metal?:number, shift?:any }} [o] shift = 纹理平移（场景单位，vec2 节点；x 沿贴图 U），给逐件错开木纹用 */
  const surface = (name, { grain='h', size=3.6, tint=[1,1,1], k=1, rough=1, metal=0, shift=null }={}) => { const s = planar(surfaces[name], shift ? boxST(grain).add(shift) : boxST(grain), size, k); return gMaterial({ interior:false, ...s, albedo:s.albedo.mul(vec3(...tint)).clamp(0.004,0.95), rough:s.rough.mul(rough).clamp(0.04,1), metal:float(metal) }); };
  const plain = (col, rough=0.6, o={}) => gMaterial({ interior:false, albedo:vec3(...col), rough:float(rough), ...o });
  /** 门后、柜内的遮光暗腔：本来就该是黑的，验收死黑时不算主体 */
  const cavity = (...a) => { const m = plain(...a); m.userData.cavity = true; return m; };
  return {
    g, add, box, surface, plain, cavity, def, lampCol,
    /** 柜体：顶板 + 深色内身（直接落地，含内凹踢脚）+ 门板 */
    cabinet({ body, top:board=body, dark=cavity([0.012,0.012,0.013],0.8), doors=4, over=0.08, kick=0.2 }){
      const CW = HW*2+over*2, CD = HD*2+over*2-0.02, top = -0.02, h = top-FLOOR_Y;
      box(board, CW, 0.09, CD, 0, top-0.045, 0.01, 0.012); box(dark, CW-0.06, h-0.09, CD-0.08, 0, FLOOR_Y+(h-0.09)/2, 0, 0.004);
      for(const s of [-1,1]) box(body, 0.05, h-0.1-kick, CD-0.04, s*(CW/2-0.03), FLOOR_Y+kick+(h-0.1-kick)/2, 0);
      const w = (CW-0.04)/doors; for(let i=0;i<doors;i++) box(body, w-0.014, h-0.13-kick, 0.05, -CW/2+0.02+w*(i+0.5), FLOOR_Y+kick+(h-0.13-kick)/2, CD/2-0.02, 0.008);
    },
    /** LED 灯条：铝壳 + 下沿发光面。legs 架在缸沿，wires 从天花吊下 */
    lamp(shell, { mount='legs', w=4.02, d=0.34, h=0.075 }={}){
      const led = gMaterial({ interior:false, albedo:lampCol.sqrt(), rough:float(0.4), emissive:F.lamp.mul(14) }), L = [box(shell, w, h, d, 0, LAMP_Y+h/2+0.008, 0.02, 0.02)], p = add(new PlaneGeometry(3.9,0.22), led, 0, LAMP_Y+0.006, 0.02); p.rotation.x = Math.PI/2; L.push(p);
      if(mount==='legs'){
        // 支脚：灯壳两端的弯臂落到缸沿夹座，夹座咬住玻璃 / 边框
        for(const sx of [-1,1]) for(const sz of [-1,1]){ const x = sx*(HW+0.004), z = sz*0.12+0.02; L.push(box(shell, HW-w/2+0.30, 0.026, 0.05, sx*(w/2-0.12+(HW-w/2+0.12)/2), LAMP_Y+0.045, z, 0.008)); L.push(box(shell, 0.026, LAMP_Y-TH+0.06, 0.05, x, (LAMP_Y+TH)/2+0.01, z, 0.008)); }
        for(const sx of [-1,1]) L.push(box(shell, 0.075, 0.12, 0.36, sx*(HW+0.004), TH+0.0, 0.02, 0.01));
      } else if(mount==='wires') for(const sx of [-1,1]) for(const sz of [-1,1]) L.push(add(new CylinderGeometry(0.0045,0.0045,4,6), shell, sx*(w/2-0.25), LAMP_Y+2.07, sz*0.1+0.02));
      for(const m of L) m.layers.set(LAYER); return L;
    },
    /** 超白玻璃实体边：四条顶边 + 四条竖边，切口透出低铁玻璃的青绿；内角一道硅胶 */
    glassEdges({ silicone=[0.55,0.60,0.60], seam=0.011 }={}){
      const depth = positionWorld.y.div(TH).clamp(0,1), edge = gMaterial({ interior:false, albedo:vec3(0.16,0.42,0.36).mul(smoothstep(0,1,depth).mul(0.35).add(0.75)), rough:float(0.12), trans:float(0.5) }), sil = plain(silicone, 0.35);
      for(const s of [-1,1]){ box(edge, HW*2, 0.006, GLASS, 0, TH, s*(HD-GLASS/2), 0.002); box(edge, GLASS, 0.006, HD*2-GLASS*2, s*(HW-GLASS/2), TH, 0, 0.002); }
      for(const sx of [-1,1]) for(const sz of [-1,1]){ box(edge, GLASS, TH, 0.005, sx*(HW-GLASS/2), TH/2, sz*(HD+0.001), 0.002); box(sil, seam, TH-WY, seam, sx*(HX-seam/2), (TH+WY)/2, sz*(HZ-seam/2), 0.004); }
    },
    /** 背膜 / 背光屏在水线以上、空气里直接可见的那一条 */
    backStrip(){ add(new PlaneGeometry(HX*2, TH-WY), gMaterial({ interior:false, ...backdrop(def) }), 0, (TH+WY)/2, -HZ); },
  };
}
