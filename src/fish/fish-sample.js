// @ts-check
/* ================================================================
 * 鱼模小样的编解码（纯数据，Node 与浏览器共用）
 * 小样只在首次访问时顶替原件画头几秒：减面网格 + 缩小的照片，由 scripts/samples/build.mjs 从原件生成。
 * 解码结果是一份普通 GLB，之后与原件走同一条加载路径（GLTFLoader → photoSource → PhotoFish）。
 *
 * 文件（整体 gzip）：u32 头长 | 头 JSON | 三角形码 | 顶点码 | 属性残差（逐通道，低字节面 + 高字节面）| WebP
 * 三角形：能接上最近某条边就只记“第几条边 + 对角顶点”；新顶点的位置和 UV 按平行四边形预测，只存残差。
 * ================================================================ */

/** 编码格式版本：改了编码、减面或贴图参数就加一，测试据此要求重新生成 */
export const SAMPLE_FORMAT=1;

/** @typedef {{ pos:Float32Array, nor:Float32Array, uv:Float32Array, fin:Float32Array, piv:Float32Array, idx:ArrayLike<number> }} SampleMesh */

const CH=13;                         // 位置 3 + UV 2 + 法线八面体 2 + 部位/权重/收拢角 3 + 枢轴 3
const LINEAR=5;                      // 前 5 个通道（位置、UV）用平行四边形预测，其余取相邻顶点的值
const UV_Q=2048, NOR_Q=63, WEIGHT_Q=63, POS_Q=4095, ANGLE_Q=127;
const NEW_TRI=255, EDGES=256;
const zig=(/** @type {number} */ v)=>v<0 ? -2*v-1 : 2*v;
const zag=(/** @type {number} */ v)=>v&1 ? -(v+1)/2 : v/2;

/** 编解码共用的走查：两边维护同一份“最近的边”，读写哪一侧由 io 决定。
 * io.tri(edges) 给出本三角形接在第几条边（NEW_TRI = 不接）；io.vert(slot, pred) 给出三角形第 slot 个顶点
 * @param {number} tris
 * @param {{ tri:(find:(a:number,b:number)=>number)=>number, vert:(slot:number, a:number, b:number, o:number)=>number }} io
 * @param {(a:number,b:number,c:number)=>void} emit */
function walk(tris, io, emit){
  const ring=new Int32Array(EDGES*3).fill(-1); let head=0;
  const push=(/** @type {number} */ a,/** @type {number} */ b,/** @type {number} */ o)=>{ ring.set([a,b,o],(head++%EDGES)*3); };
  const at=(/** @type {number} */ k)=>((head-1-k)%EDGES)*3;
  const find=(/** @type {number} */ a,/** @type {number} */ b)=>{
    for(let k=0;k<Math.min(head,NEW_TRI);k++){ const e=at(k); if(ring[e]===a && ring[e+1]===b) return k; }
    return NEW_TRI;
  };
  for(let t=0;t<tris;t++){
    const k=io.tri(find);
    let a, b, c;
    if(k===NEW_TRI){
      a=io.vert(0,-1,-1,-1); b=io.vert(1,a,-1,-1); c=io.vert(2,b,-1,-1);
      push(b,a,c);
    } else {
      const e=at(k); a=ring[e]; b=ring[e+1];
      c=io.vert(2,a,b,ring[e+2]);
    }
    push(c,b,a); push(a,c,b);
    emit(a,b,c);
  }
}

/** 残差的基准 @param {ArrayLike<number>} q @param {number} ch @param {number} a @param {number} b @param {number} o */
const predict=(q,ch,a,b,o)=>a<0 ? 0 : ch<LINEAR && b>=0 ? q[a*CH+ch]+q[b*CH+ch]-q[o*CH+ch] : q[a*CH+ch];

/** @param {number} x @param {number} y @param {number} z @returns {[number,number]} 八面体展开，-1..1 */
function octWrap(x,y,z){
  const s=Math.abs(x)+Math.abs(y)+Math.abs(z) || 1; x/=s; y/=s;
  return z>=0 ? [x,y] : [(1-Math.abs(y))*(x<0?-1:1), (1-Math.abs(x))*(y<0?-1:1)];
}

/** 网格 + 图片 → 未压缩的小样字节（gzip 由生成脚本做）
 * @param {SampleMesh} m @param {Uint8Array} image @param {{ src:string, swim:any }} meta 原件 SHA-256 与游动参数
 * @returns {Uint8Array} */
export function encodeFishSample(m, image, { src, swim }){
  const count=m.pos.length/3, max=(/** @type {ArrayLike<number>} */ a, from=0, step=1)=>{ let r=0; for(let i=from;i<a.length;i+=step) r=Math.max(r,Math.abs(a[i])); return r || 1; };
  const ps=max(m.pos)/POS_Q, as=max(m.fin,2,3)/ANGLE_Q;
  const src0=new Int32Array(count*CH);
  for(let i=0;i<count;i++){
    const oct=octWrap(m.nor[i*3],m.nor[i*3+1],m.nor[i*3+2]);
    src0.set([m.pos[i*3]/ps, m.pos[i*3+1]/ps, m.pos[i*3+2]/ps, m.uv[i*2]*UV_Q, m.uv[i*2+1]*UV_Q, oct[0]*NOR_Q, oct[1]*NOR_Q,
      m.fin[i*3], m.fin[i*3+1]*WEIGHT_Q, m.fin[i*3+2]/as, m.piv[i*3]/ps, m.piv[i*3+1]/ps, m.piv[i*3+2]/ps].map(Math.round), i*CH);
  }
  const tris=m.idx.length/3, order=new Int32Array(count).fill(-1);   // 原顶点号 → 写出顺序
  const q=new Int32Array(count*CH); let n=0;
  /** @type {number[]} */ const triCode=[];
  /** @type {number[]} */ const vertCode=[];
  /** @type {number[][]} */ const res=Array.from({ length:CH }, ()=>[]);
  let t=0, tri=/** @type {number[]} */ ([]);
  walk(tris, {
    tri(find){
      const v=[m.idx[t*3],m.idx[t*3+1],m.idx[t*3+2]]; t++;
      let best=NEW_TRI, turn=0;
      for(let r=0;r<3;r++){
        const a=order[v[r]], b=order[v[(r+1)%3]];
        const k=a<0||b<0 ? NEW_TRI : find(a,b);
        if(k<best){ best=k; turn=r; }
      }
      tri=[v[turn],v[(turn+1)%3],v[(turn+2)%3]];
      triCode.push(best);
      return best;
    },
    vert(slot,a,b,o){
      const v=tri[slot];
      let s=0;
      if(order[v]>=0) s=n-order[v];
      else {
        for(let ch=0;ch<CH;ch++){ const x=src0[v*CH+ch]; res[ch].push(zig(x-predict(q,ch,a,b,o))); q[n*CH+ch]=x; }
        order[v]=n++;
      }
      let w=s; while(w>127){ vertCode.push(w&127|128); w>>=7; } vertCode.push(w);
      return order[v];
    },
  }, ()=>{});
  const head=new TextEncoder().encode(JSON.stringify({ format:SAMPLE_FORMAT, src, swim, n, tris, vb:vertCode.length, ps, as }));
  const body=[...new Uint8Array(new Uint32Array([head.length]).buffer), ...head, ...triCode, ...vertCode];
  for(const r of res){ for(const v of r) body.push(v&255); for(const v of r) body.push(v>>8); }
  const out=new Uint8Array(body.length+image.length);
  out.set(body); out.set(image,body.length);
  return out;
}

/** 头部（测试与生成脚本用来核对来源） @param {Uint8Array} b @returns {{ head:any, at:number }} */
export function readSampleHead(b){
  const len=new DataView(b.buffer,b.byteOffset).getUint32(0,true);
  const head=JSON.parse(new TextDecoder().decode(b.subarray(4,4+len)));
  if(head.format!==SAMPLE_FORMAT) throw new Error('鱼模小样格式不符');
  return { head, at:4+len };
}

/** 未压缩的小样字节 → 网格与图片 @param {Uint8Array} b @returns {{ mesh:SampleMesh & { idx:Uint16Array }, image:Uint8Array, head:any }} */
export function decodeFishSample(b){
  const { head, at }=readSampleHead(b);
  const { n:count, tris, ps, as }=head;
  let pt=at, pv=at+tris;
  const planes=pv+head.vb, q=new Int32Array(count*CH);
  const idx=new Uint16Array(tris*3); let n=0, w=0;
  walk(tris, {
    tri:()=>b[pt++],
    vert(_slot,a,b2,o){
      let s=0, shift=0, x; do{ x=b[pv++]; s|=(x&127)<<shift; shift+=7; }while(x>127);
      if(s) return n-s;
      for(let ch=0;ch<CH;ch++){ const p=planes+ch*2*count+n; q[n*CH+ch]=predict(q,ch,a,b2,o)+zag(b[p]|b[p+count]<<8); }
      return n++;
    },
  }, (a,b2,c)=>{ idx[w++]=a; idx[w++]=b2; idx[w++]=c; });
  const pos=new Float32Array(count*3), nor=new Float32Array(count*3), uv=new Float32Array(count*2), fin=new Float32Array(count*3), piv=new Float32Array(count*3);
  for(let i=0;i<count;i++){
    const o=i*CH;
    for(let k=0;k<3;k++){ pos[i*3+k]=q[o+k]*ps; piv[i*3+k]=q[o+10+k]*ps; }
    uv[i*2]=q[o+3]/UV_Q; uv[i*2+1]=q[o+4]/UV_Q;
    let x=q[o+5]/NOR_Q, y=q[o+6]/NOR_Q; const z=1-Math.abs(x)-Math.abs(y);
    if(z<0){ const x0=x; x=(1-Math.abs(y))*(x<0?-1:1); y=(1-Math.abs(x0))*(y<0?-1:1); }
    const l=Math.hypot(x,y,z) || 1; nor[i*3]=x/l; nor[i*3+1]=y/l; nor[i*3+2]=z/l;
    fin[i*3]=q[o+7]; fin[i*3+1]=q[o+8]/WEIGHT_Q; fin[i*3+2]=q[o+9]*as;
  }
  return { mesh:{ pos, nor, uv, fin, piv, idx }, image:b.subarray(planes+CH*2*count), head };
}

/** 小样 → GLB，交给 GLTFLoader.parse；材质与采样器写法同原件 @param {Uint8Array} b @returns {ArrayBuffer} */
export function sampleToGlb(b){
  const { mesh, image, head }=decodeFishSample(b);
  /** @type {any[]} */ const views=[];
  /** @type {any[]} */ const accessors=[];
  /** @type {[number,Uint8Array][]} */ const parts=[];
  let size=0;
  const put=(/** @type {ArrayBufferView} */ a)=>{
    const u=new Uint8Array(a.buffer,a.byteOffset,a.byteLength);
    views.push({ buffer:0, byteOffset:size, byteLength:u.length }); parts.push([size,u]); size+=u.length+3&~3;
    return views.length-1;
  };
  const acc=(/** @type {Float32Array|Uint16Array} */ a,/** @type {number} */ w,/** @type {string} */ type)=>
    accessors.push({ bufferView:put(a), componentType:a instanceof Float32Array ? 5126 : 5123, count:a.length/w, type })-1;
  const attributes={ POSITION:acc(mesh.pos,3,'VEC3'), NORMAL:acc(mesh.nor,3,'VEC3'), TEXCOORD_0:acc(mesh.uv,2,'VEC2'),
    _FIN:acc(mesh.fin,3,'VEC3'), _PIV:acc(mesh.piv,3,'VEC3') };
  const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity];
  mesh.pos.forEach((v,i)=>{ lo[i%3]=Math.min(lo[i%3],v); hi[i%3]=Math.max(hi[i%3],v); });
  Object.assign(accessors[attributes.POSITION],{ min:lo, max:hi });
  const indices=acc(mesh.idx,1,'SCALAR'), bufferView=put(image);
  const json=JSON.stringify({ asset:{ version:'2.0' }, scene:0, scenes:[{ nodes:[0] }], nodes:[{ mesh:0, extras:{ swim:head.swim } }],
    meshes:[{ primitives:[{ attributes, indices, material:0 }] }],
    materials:[{ alphaMode:'BLEND', doubleSided:true, pbrMetallicRoughness:{ baseColorTexture:{ index:0 }, metallicFactor:0, roughnessFactor:0.4 } }],
    textures:[{ sampler:0, source:0 }], samplers:[{ magFilter:9729, minFilter:9987, wrapS:33071, wrapT:33071 }],
    images:[{ bufferView, mimeType:'image/webp' }], accessors, bufferViews:views, buffers:[{ byteLength:size }] });
  const text=new TextEncoder().encode(json), pad=text.length+3&~3;
  const out=new Uint8Array(28+pad+size), dv=new DataView(out.buffer);
  [0x46546c67,2,out.length,pad,0x4e4f534a].forEach((v,i)=>dv.setUint32(i*4,v,true));
  out.fill(32,20,20+pad); out.set(text,20);
  dv.setUint32(20+pad,size,true); dv.setUint32(24+pad,0x004e4942,true);
  for(const [o,u] of parts) out.set(u,28+pad+o);
  return out.buffer;
}
