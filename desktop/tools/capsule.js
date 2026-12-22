/* 验收单独对高模建包围盒树，不使用求解器的避障球、距离场或降面模型。 */
import { Box3, Vector3, Triangle, Ray, BoxGeometry, Matrix4, Quaternion } from 'three';
import { HX, HZ, OPEN, WY } from '../src/dims.js';
import { spineAt } from '../src/fish/body.js';

/** 默认缸的内壁写死，不跟着源码走；自然水域按各自登记的水体 */
const [LX, LZ, LY] = OPEN ? [HX, HZ, WY] : [2.265, 0.865, 1.84];

const tri = new Triangle(), point = new Vector3(), box = new Box3(), ray = new Ray();
const inward = new Vector3(0.2317,0.9311,0.1473).normalize();
const size = new Vector3();

export function meshTest(geo, matrix, closed=true){
  const pos = geo.attributes.position.clone().applyMatrix4(matrix), index = geo.index;
  const count = (index ? index.count : pos.count)/3;
  const ids = Uint32Array.from({ length:count }, (_,i)=>i);
  function load(i){
    const j = ids[i]*3;
    if(index) tri.setFromAttributeAndIndices(pos,index.getX(j),index.getX(j+1),index.getX(j+2));
    else tri.setFromAttributeAndIndices(pos,j,j+1,j+2);
  }
  function build(first,last){
    const bounds = new Box3();
    for(let i=first;i<last;i++){
      load(i); bounds.expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c);
    }
    const leaf = { bounds, first, last };
    if(last-first<=12) return leaf;
    bounds.getSize(size);
    const axis = size.x>size.y && size.x>size.z ? 'x' : size.y>size.z ? 'y' : 'z';
    const mid = bounds.getCenter(point)[axis];
    let k = first;
    for(let i=first;i<last;i++){
      load(i);
      if(tri.getMidpoint(point)[axis]<mid){
        const j = ids[k]; ids[k++] = ids[i]; ids[i] = j;
      }
    }
    if(k===first || k===last) return leaf;
    return { bounds, left:build(first,k), right:build(k,last) };
  }
  const root = build(0,count);
  function crossings(n){
    if(!ray.intersectsBox(n.bounds)) return 0;
    if(n.left) return crossings(n.left)+crossings(n.right);
    let hits = 0;
    for(let i=n.first;i<n.last;i++){
      load(i);
      if(ray.intersectTriangle(tri.a,tri.b,tri.c,false,point)) hits++;
    }
    return hits;
  }
  function edge(p,q,r2,len2){
    return ray.distanceSqToSegment(p,q,point)<r2 && point.distanceToSquared(ray.origin)<=len2;
  }
  function visit(n,a,b,r2,len2){
    if(!box.intersectsBox(n.bounds)) return false;
    if(n.left) return visit(n.left,a,b,r2,len2) || visit(n.right,a,b,r2,len2);
    for(let i=n.first;i<n.last;i++){
      load(i);
      if(tri.closestPointToPoint(a,point).distanceToSquared(a)<r2 || tri.closestPointToPoint(b,point).distanceToSquared(b)<r2) return true;
      if(len2===0) continue;
      if(ray.intersectTriangle(tri.a,tri.b,tri.c,false,point) && point.distanceToSquared(a)<=len2) return true;
      if(edge(tri.a,tri.b,r2,len2)||edge(tri.b,tri.c,r2,len2)||edge(tri.c,tri.a,r2,len2)) return true;
    }
    return false;
  }
  return (a,b,r)=>{
    box.makeEmpty().expandByPoint(a).expandByPoint(b).expandByScalar(r);
    if(!box.intersectsBox(root.bounds)) return false;
    ray.origin.copy(a); ray.direction.subVectors(b,a).normalize();
    if(visit(root,a,b,r*r,a.distanceToSquared(b))) return true;
    // 整段已深入封闭网格内部时，到三角面的距离可能大于半径。
    if(!closed || !root.bounds.containsPoint(a)) return false;
    ray.direction.copy(inward);
    return crossings(root)%2===1;
  };
}

export function controls(){
  const hit = meshTest(new BoxGeometry(1,1,1),new Matrix4().makeTranslation(1,0,0));
  const pass = (a,b,r)=>!hit(new Vector3(...a),new Vector3(...b),r);
  return { 净空:pass([0,.7,0],[2,.7,0],.1), 中段穿石:pass([0,0,0],[2,0,0],.1),
    胶囊擦边:pass([0,.55,0],[2,.55,0],.1), 深入内部:pass([.8,0,0],[1,0,0],.05) };
}

/** 窄相：实际渲染的鱼网格逐顶点摆到当前姿态（步态公式同 fish/body.js 的 poseShape），不用求解器的代理球。
 * 躯干与中线鳍（_fin 0–3、6）全部计入；左右张开的软鳍贴石会收拢，不计。返回 [x,y,z,是否躯干]… */
const meshCache = new Map();
export function posed(s, i, mesh){
  let m = meshCache.get(s.view);
  if(!m){
    const g = mesh.geometry, P = g.attributes.position, F = g.attributes._fin, out = [];
    const id = new Int32Array(P.count).fill(-1), core = k => { const part = F ? Math.round(F.getX(k)) : 0; return part<=3 || part===6; };
    for(let k=0;k<P.count;k++) if(core(k)){ id[k] = out.length/4; const part = F ? Math.round(F.getX(k)) : 0; out.push(P.getX(k),P.getY(k),P.getZ(k),part===0 ? 1 : 0); }
    // 三角边：尖棱可能从顶点之间穿过鱼皮，单查顶点会漏
    const edges = new Set(), I = g.index; for(let t=0;t<(I ? I.count : P.count);t+=3){ const q = [0,1,2].map(j=>id[I ? I.getX(t+j) : t+j]); for(const [a,b] of [[0,1],[1,2],[2,0]]) if(q[a]>=0 && q[b]>=0) edges.add(Math.min(q[a],q[b])*65536+Math.max(q[a],q[b])); }
    meshCache.set(s.view, m = { v:Float32Array.from(out), out:new Float32Array(out.length), edges:[...edges].flatMap(e=>[Math.floor(e/65536), e%65536]) }); m.out.edges = m.edges;
  }
  const st = s.view.inst.length/s.view.cap, o = i*st, a = s.view.inst, k = a[o+3], G = s.view.shape.gait, q = new Quaternion(a[o+4],a[o+5],a[o+6],a[o+7]).normalize(), p = new Vector3(), [cyc,amp,bend] = [a[o+8],a[o+9],a[o+10]];
  for(let j=0;j<m.v.length;j+=4){
    let x = m.v[j], z = m.v[j+2];
    if(G){ const l = spineAt(G, x, cyc, amp, bend); x = l.x-l.s*z; z = l.z+l.c*z; }
    p.set(x,m.v[j+1],z).multiplyScalar(k).applyQuaternion(q); m.out[j] = p.x+a[o]; m.out[j+1] = p.y+a[o+1]; m.out[j+2] = p.z+a[o+2]; m.out[j+3] = m.v[j+3];
  }
  return m.out;
}

export function inspect(d){
  const trees = [];
  for(const m of d.tank.group.children){
    if(!['rockHi','wood','pebble','bed'].includes(m.name)) continue;
    const item = d.tank.hard.list.find(e=>e.hi===m);
    const add = (matrix,geometry=m.geometry)=>trees.push({ name:item?.kind ?? m.name, id:item?.id ?? m.name, hit:meshTest(geometry,matrix,m.name!=='bed') });
    if(m.isInstancedMesh){
      const t = new Matrix4();
      for(let i=0;i<m.count;i++){ m.getMatrixAt(i,t); add(t.premultiply(m.matrix),m.parts?.find(p=>p.lod===0 && i>=p.start && i<p.start+p.n).src); }   // 合批体按段取各自的原几何
    } else add(m.matrix);
  }
  // 胶囊是初筛（总长 × 体高的整圆，比鱼胖）；命中后用真实网格顶点复判，仍是零容忍
  const result = { frames:3600, samples:0, meshes:trees.length, broad:{}, outside:0, hits:{}, examples:[] }, v0 = new Vector3(), v1 = new Vector3();
  const narrow = { outside:V=>{ for(let j=0;j<V.length;j+=4) if(Math.abs(V[j])>LX || Math.abs(V[j+2])>LZ || V[j+3]===1 && V[j+1]>LY || V[j+1]<0) return true; return false; },
    bed:V=>{ let m = 0; for(let j=0;j<V.length;j+=4) m = Math.max(m, d.tank.bedY(V[j],V[j+2])-V[j+1]); result.sandDepth = Math.max(result.sandDepth ?? 0, m); return m>0; },
    solid:(V,hit)=>{
      for(let j=0;j<V.length;j+=4){ v0.set(V[j],V[j+1],V[j+2]); if(hit(v0,v0,0)) return true; }
      for(let e=0;e<V.edges.length;e+=2){ const a = V.edges[e]*4, b = V.edges[e+1]*4; v0.set(V[a],V[a+1],V[a+2]); v1.set(V[b],V[b+1],V[b+2]); if(hit(v0,v1,0)) return true; }
      return false; } };
  const a = new Vector3(), b = new Vector3(), axis = new Vector3(), q = new Quaternion();
  const outside = (p,r)=>Math.abs(p.x)+r>LX || Math.abs(p.z)+r>LZ || p.y+r>LY || p.y-r<0;
  for(let frame=1;frame<=3600;frame++){
    // 手动页启动已推进第一帧。
    if(frame>1) d.fish.update(1/60,d.clock.t+(frame-1)/60);
    for(const s of d.fish.schools) for(let i=0;i<s.pos.length;i++){
      const p = s.pos[i], k = s.sim.growth[i], r = s.spec.H*k/2;
      if(!(r>0 && Number.isFinite(p.lengthSq()))) throw Error('无效鱼体');
      // 按实际渲染实例四元数取纵轴，含贴壁转身。胶囊总长 L、直径 H，均乘当前生长比例。
      const v = s.view;
      q.fromArray(v.inst,i*v.inst.length/v.cap+4).normalize();
      axis.set(v.gait ? 1 : 0,0,v.gait ? 0 : 1).applyQuaternion(q).multiplyScalar(Math.max(0,s.spec.L*k/2-r));
      a.copy(p).sub(axis); b.copy(p).add(axis);
      result.samples++;
      let V = null; const real = (kind, test) => { result.broad[kind] = (result.broad[kind] ?? 0)+1; V ??= posed(s,i,d.fish.meshes[d.fish.schools.indexOf(s)]); return test(V); };
      if((outside(a,r)||outside(b,r)) && real('outside', narrow.outside)){
        result.outside++;
        result.firstOutside ??= { frame, species:s.spec.id, i, a:a.toArray(), b:b.toArray(), r };
      }
      for(const [j,t] of trees.entries()) if(t.hit(a,b,r) && real(t.name, t.name==='bed' ? narrow.bed : X=>narrow.solid(X,t.hit))){
        result.hits[t.name] = (result.hits[t.name] ?? 0)+1;
        if(result.hits[t.name]<=5) result.examples.push({ frame, species:s.spec.id, i, mesh:j, type:t.name, id:t.id, a:a.toArray(), b:b.toArray(), r });
      }
    }
  }
  result.passed = result.samples>0 && trees.some(t=>t.name==='rock'||t.name==='wood'||t.name==='prop') && !result.outside && !Object.keys(result.hits).length;
  return result;
}
