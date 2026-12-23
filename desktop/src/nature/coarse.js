/* 就地减面：远看只有一二十个像素的小石子，不值得画一千多个三角形。只换索引，顶点照旧共用
 * 顶点聚类：按格子归堆，每堆留离中心最近的那个原有顶点，三个角落进同一堆的三角形扔掉。格子大小二分到够少为止
 * 不用 meshopt 的减面器：它要现场编译 WebAssembly，装好的程序的安全策略不许 */

/** @param {import('three').BufferGeometry} geo @param {number} tris 最多留多少个三角形 */
export function coarse(geo, tris){
  const id = geo.index; if(!id || id.count<=tris*3) return geo;
  const P = geo.attributes.position, N = geo.attributes.normal, n = P.count, { min, max } = geo.boundingBox ?? (geo.computeBoundingBox(), geo.boundingBox), span = Math.max(max.x-min.x, max.y-min.y, max.z-min.z);
  // 贴图接缝处同一个点有两份，法线可能差一点：上下面按第一份算，不然接缝会裂开
  const spot = new Map(), up = Array.from({ length:n }, (_,i)=>{ const k = `${P.getX(i)},${P.getY(i)},${P.getZ(i)}`; if(!spot.has(k)) spot.set(k, N && N.getY(i)<0 ? 0 : 1); return spot.get(k); });
  /** @param {number} m 最长边切几格 */
  const cut = m => {
    const c = span/m, box = new Map(), of = new Array(n);
    for(let i=0;i<n;i++){
      const x = P.getX(i), y = P.getY(i), z = P.getZ(i), key = `${Math.floor((x-min.x)/c)},${Math.floor((y-min.y)/c)},${Math.floor((z-min.z)/c)},${up[i]}`;       // 上下两面分开归，薄石片才不会塌成一张纸
      let b = box.get(key); if(!b) box.set(key, b = { x:0, y:0, z:0, k:0, d:Infinity, i:0 }); b.x += x; b.y += y; b.z += z; b.k++; of[i] = b;
    }
    for(let i=0;i<n;i++){ const b = of[i], d = (P.getX(i)-b.x/b.k)**2+(P.getY(i)-b.y/b.k)**2+(P.getZ(i)-b.z/b.k)**2; if(d<b.d){ b.d = d; b.i = i; } }
    const out = [];                                                       // 塌成正反两片的也留着：删掉一片就会露出洞
    for(let t=0;t<id.count;t+=3){ const a = of[id.getX(t)].i, b = of[id.getX(t+1)].i, d = of[id.getX(t+2)].i; if(a!==b && b!==d && a!==d) out.push(a,b,d); }
    return out;
  };
  let lo = 2, hi = 64, best = cut(lo); while(hi-lo>1){ const m = (lo+hi)>>1, out = cut(m); if(out.length<=tris*3){ lo = m; best = out; } else hi = m; }
  const g = geo.clone(); g.setIndex(best); g.boundingBox = geo.boundingBox; return g;
}
