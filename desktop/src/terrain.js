/* 底床高度场：场景给的基础起伏 + 石脚堆沙裙边 + 一圈浅冲刷 + 器物脚边的砂堆。纯函数，读的是 def.rocks / def.props 的实时值，编辑后重新取值即可 */
import { vnoise } from '../../src/utils.js';

/** @param {import('./scenes/schema.js').SceneDef} def */
export function createTerrain(def){
  const { path, height, mound=1 } = def.bed, base = (x,z)=>height(x,z,path(x,z));
  return {
    path, base,
    bedY(x, z){
      let h = base(x,z);
      for(const r of def.rocks){
        if(!r.r) continue;
        const d = Math.hypot(x-r.x, (z-r.z)*1.12)/r.r; if(d>2.1) continue;
        const a = Math.atan2(z-r.z, x-r.x), lump = 0.55+0.45*Math.sin(a*2+r.x*9)+0.5*(vnoise(x*9, z*9)-0.5);
        h += mound*(r.r*0.15*Math.exp(-(((d-0.92)/0.26)**2))*lump - r.r*0.045*Math.exp(-(((d-1.5)/0.2)**2)));
      }
      for(const o of def.props ?? []) if(o.skirt){                                             // skirt：[dx, dz, rx, rz, 高]，器物自己的坐标，随朝向转
        const yaw = o.rot?.[1] ?? 0, c = Math.cos(yaw), s = Math.sin(yaw), X = x-o.x, Z = z-o.z, u = X*c-Z*s, v = X*s+Z*c;
        for(const [a,b,rx,rz,k] of o.skirt){ const d = ((u-a)/rx)**2+((v-b)/rz)**2; if(d<5) h += k*Math.exp(-d)*(0.75+0.5*vnoise(x*11+3, z*11)); }
      }
      return h+0.010*(vnoise(x*28,z*28)-0.5);
    },
    /** 物件落点 @param {{x:number,z:number,y?:number,sink?:number}} o */
    itemY:o => o.y ?? base(o.x,o.z)-(o.sink ?? 0),
  };
}
