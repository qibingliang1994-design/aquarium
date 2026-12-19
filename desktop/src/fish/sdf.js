/* ================================================================
 * 网格 → 局部有符号距离场 + 避障球（纯计算，不依赖 three，Worker 与 Node 通用）
 * 每件硬景在自己的局部坐标里算一次：拖动 / 旋转只换矩阵，不必重算（见 field.js）
 *   1. 表面 ±1 格：逐三角形精确最近点；同距离的相邻面取夹角最大的那张定内外，尖棱也不会判反
 *   2. 其余节点：最近点沿 8 个方向扫描传播，符号跟着邻居走
 *   3. 定号：按「中间不可能隔着表面」的邻接关系连块，成块判内外
 *   4. 避障球：由深到浅贪心取内接球，直到内部节点全部被盖住
 * ================================================================ */

/** 点到三角形最近点，结果写进 C */
const C = new Float64Array(3);
function closest(px,py,pz, ax,ay,az, bx,by,bz, cx,cy,cz){
  const abx = bx-ax, aby = by-ay, abz = bz-az, acx = cx-ax, acy = cy-ay, acz = cz-az, apx = px-ax, apy = py-ay, apz = pz-az;
  const d1 = abx*apx+aby*apy+abz*apz, d2 = acx*apx+acy*apy+acz*apz;
  const set = (u,v) => { C[0] = ax+abx*u+acx*v; C[1] = ay+aby*u+acy*v; C[2] = az+abz*u+acz*v; };
  if(d1<=0 && d2<=0) return set(0,0);
  const bpx = px-bx, bpy = py-by, bpz = pz-bz, d3 = abx*bpx+aby*bpy+abz*bpz, d4 = acx*bpx+acy*bpy+acz*bpz;
  if(d3>=0 && d4<=d3) return set(1,0);
  const vc = d1*d4-d3*d2; if(vc<=0 && d1>=0 && d3<=0) return set(d1/(d1-d3),0);
  const cpx = px-cx, cpy = py-cy, cpz = pz-cz, d5 = abx*cpx+aby*cpy+abz*cpz, d6 = acx*cpx+acy*cpy+acz*cpz;
  if(d6>=0 && d5<=d6) return set(0,1);
  const vb = d5*d2-d1*d6; if(vb<=0 && d2>=0 && d6<=0) return set(0,d2/(d2-d6));
  const va = d3*d6-d5*d4; if(va<=0 && d4-d3>=0 && d5-d6>=0){ const w = (d4-d3)/((d4-d3)+(d5-d6)); return set(1-w,w); }
  const k = 1/(va+vb+vc); return set(vb*k, vc*k);
}

/**
 * @param {{ pos:ArrayLike<number>, nor?:ArrayLike<number>|null, idx?:ArrayLike<number>|null, cell:number, tol?:number }} m 局部坐标网格；nor 只用来纠正反绕的面，tol 为避障球允许漏盖的深度
 * @returns {{ o:number[], n:number[], cell:number, d:Float32Array, spheres:Float32Array }} 节点距离（外正内负），spheres 每 4 个数一颗 (x,y,z,r)
 */
export function buildSDF({ pos, nor=null, idx=null, cell, tol=cell*2 }){
  const lo = [Infinity,Infinity,Infinity], hi = [-Infinity,-Infinity,-Infinity], nv = pos.length/3;
  for(let i=0;i<nv;i++) for(let k=0;k<3;k++){ const v = pos[i*3+k]; if(v<lo[k]) lo[k] = v; if(v>hi[k]) hi[k] = v; }
  const PAD = 3, o = lo.map(v=>v-PAD*cell), n = hi.map((v,k)=>Math.ceil((v-lo[k])/cell)+PAD*2+1), [nx,ny,nz] = n, N = nx*ny*nz, sx = 1, sy = nx, sz = nx*ny;
  const d2 = new Float64Array(N).fill(Infinity), cp = new Float32Array(N*3), dot = new Float32Array(N), sg = new Int8Array(N);
  const nt = (idx ? idx.length : nv)/3;
  for(let t=0;t<nt;t++){
    const a = (idx ? idx[t*3] : t*3)*3, b = (idx ? idx[t*3+1] : t*3+1)*3, c = (idx ? idx[t*3+2] : t*3+2)*3;
    const ax = pos[a], ay = pos[a+1], az = pos[a+2], bx = pos[b], by = pos[b+1], bz = pos[b+2], cx = pos[c], cy = pos[c+1], cz = pos[c+2];
    let fx = (by-ay)*(cz-az)-(bz-az)*(cy-ay), fy = (bz-az)*(cx-ax)-(bx-ax)*(cz-az), fz = (bx-ax)*(cy-ay)-(by-ay)*(cx-ax); let l = Math.hypot(fx,fy,fz); if(!(l>1e-20)) continue;
    if(nor && fx*(nor[a]+nor[b]+nor[c])+fy*(nor[a+1]+nor[b+1]+nor[c+1])+fz*(nor[a+2]+nor[b+2]+nor[c+2])<0) l = -l;
    fx /= l; fy /= l; fz /= l;
    const r = (p,q,s,k) => [Math.max(0, Math.floor((Math.min(p,q,s)-o[k])/cell-0.999)), Math.min(n[k]-1, Math.ceil((Math.max(p,q,s)-o[k])/cell+0.999))];
    const [x0,x1] = r(ax,bx,cx,0), [y0,y1] = r(ay,by,cy,1), [z0,z1] = r(az,bz,cz,2);
    for(let k=z0;k<=z1;k++) for(let j=y0;j<=y1;j++) for(let i=x0;i<=x1;i++){
      const px = o[0]+i*cell, py = o[1]+j*cell, pz = o[2]+k*cell, g = i+j*sy+k*sz, pl = (px-ax)*fx+(py-ay)*fy+(pz-az)*fz; if(pl*pl>d2[g]*1.0001) continue;
      closest(px,py,pz, ax,ay,az, bx,by,bz, cx,cy,cz);
      const dx = px-C[0], dy = py-C[1], dz = pz-C[2], q = dx*dx+dy*dy+dz*dz, tie = Math.abs(q-d2[g])<=1e-5*q+1e-14; if(q>=d2[g] && !tie) continue;
      const w = dx*fx+dy*fy+dz*fz; if(tie && Math.abs(w)<=Math.abs(dot[g])) continue;
      if(q<d2[g]) d2[g] = q; cp[g*3] = C[0]; cp[g*3+1] = C[1]; cp[g*3+2] = C[2]; dot[g] = w; sg[g] = w<0 ? -1 : 1;
    }
  }
  const band = sg.slice();
  for(let pass=0;pass<8;pass++){
    const dx = pass&1 ? -1 : 1, dy = pass&2 ? -1 : 1, dz = pass&4 ? -1 : 1, st = [dx*sx, dy*sy, dz*sz];
    for(let kk=0;kk<nz;kk++) for(let jj=0;jj<ny;jj++) for(let ii=0;ii<nx;ii++){
      const i = dx>0 ? ii : nx-1-ii, j = dy>0 ? jj : ny-1-jj, k = dz>0 ? kk : nz-1-kk, g = i+j*sy+k*sz; if(band[g]) continue;
      const px = o[0]+i*cell, py = o[1]+j*cell, pz = o[2]+k*cell;
      for(let e=0;e<3;e++){
        if((e===0 ? ii : e===1 ? jj : kk)===0) continue; const h = g-st[e]; if(!sg[h]) continue;
        const q = (px-cp[h*3])**2+(py-cp[h*3+1])**2+(pz-cp[h*3+2])**2;
        if(q<d2[g]){ d2[g] = q; cp[g*3] = cp[h*3]; cp[g*3+1] = cp[h*3+1]; cp[g*3+2] = cp[h*3+2]; sg[g] = sg[h]; }
      }
    }
  }
  // 定号：相邻两节点的距离之和大于格距时，中间不可能隔着表面，必然同侧 → 连成块，碰到盒壁的块是外部，其余按最近面投票
  // （扫描件常有自交和碎面，单个节点的判断会出错，成块投票不会）。开口网格的内外连通，外部块里混着大量反票，保留逐点结果
  const len = new Float32Array(N), seen = new Uint8Array(N), stack = new Int32Array(N); for(let g=0;g<N;g++) len[g] = Math.sqrt(d2[g]);
  const flood = (g0, wall) => {
    let top = 0, at = 0, vote = 0, minus = 0, votes = 0; const push = g => { if(!seen[g]){ seen[g] = 1; stack[top++] = g; } };
    if(wall){ for(let k=0;k<nz;k++) for(let j=0;j<ny;j++) for(let i=0;i<nx;i++) if(i===0||j===0||k===0||i===nx-1||j===ny-1||k===nz-1) push(i+j*sy+k*sz); } else push(g0);
    while(at<top){
      const g = stack[at++], i = g%nx, j = Math.floor(g/nx)%ny, k = Math.floor(g/sz), l = cell*1.0001-len[g], to = h => { if(len[h]>l) push(h); };
      if(band[g]){ vote += band[g]*len[g]; votes++; if(band[g]<0) minus++; }
      if(i>0) to(g-1); if(i<nx-1) to(g+1); if(j>0) to(g-sy); if(j<ny-1) to(g+sy); if(k>0) to(g-sz); if(k<nz-1) to(g+sz);
    }
    if(wall && minus>votes*0.1) return;
    const s = wall || vote>0 ? 1 : -1; for(let q=0;q<top;q++) sg[stack[q]] = s;
  };
  flood(0, true); for(let g=0;g<N;g++) if(!seen[g] && len[g]>cell*0.5) flood(g, false);
  const d = new Float32Array(N); for(let g=0;g<N;g++) d[g] = len[g]*sg[g];
  return { o, n, cell, d, spheres:fitSpheres({ o, n, cell, d }, cp, band, tol) };
}

/** 内接球贪心覆盖，保证每个内部节点离球面不超过 tol；半径 = 内接 + 1 格，几乎不外凸，石缝不会被堵。没有内部节点的细枝沿表面放小球 */
export function fitSpheres({ o, n, cell, d }, cp, band, tol, depth2=null){
  const [nx,ny,nz] = n, sz = nx*ny, layers = [], done = new Uint8Array(d.length), out = [];
  // 体素场按到水的距离平方分桶，等深时保留原格号顺序。普通网格仍按浮点距离稳定排序。
  for(let g=0;g<d.length;g++) if(d[g]<0){
    const k = depth2 ? depth2[g] : 0;
    (layers[k] ??= []).push(g);
  }
  if(!depth2) layers[0]?.sort((a,b)=>d[a]-d[b]);
  const cover = (x,y,z,r) => {
    const R = (r+tol)/cell, cx = (x-o[0])/cell, cy = (y-o[1])/cell, cz = (z-o[2])/cell; out.push(x,y,z,r);
    for(let k=Math.max(0,Math.ceil(cz-R));k<=Math.min(nz-1,cz+R);k++) for(let j=Math.max(0,Math.ceil(cy-R));j<=Math.min(ny-1,cy+R);j++) for(let i=Math.max(0,Math.ceil(cx-R));i<=Math.min(nx-1,cx+R);i++)
      if((i-cx)**2+(j-cy)**2+(k-cz)**2<=R*R) done[i+j*nx+k*sz] = 1;
  };
  for(let k=layers.length-1;k>=0;k--) if(layers[k]){
    for(const g of layers[k]) if(!done[g]) cover(o[0]+g%nx*cell, o[1]+Math.floor(g/nx)%ny*cell, o[2]+Math.floor(g/sz)*cell, cell-d[g]);
  }
  if(band) for(let g=0;g<d.length;g++) if(band[g] && !done[g] && Math.abs(d[g])<cell*0.5) cover(cp[g*3], cp[g*3+1], cp[g*3+2], cell*1.6);
  return new Float32Array(out);
}
