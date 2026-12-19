/* 竖直落点检测：射线正下方之外的三角形不可能命中。按世界 XZ 把每件的三角形分格记下来，只把落点那一格交给 Raycaster，
 * 命中点与整件逐三角形检测完全相同。物件挪动（矩阵变了）就重新分格 */
import { BufferAttribute, BufferGeometry, Mesh, Raycaster, Vector3 } from 'three';
import { inversePlacement } from '../fish/field.js';

const N = 40, ray = new Raycaster(), from = new Vector3(), DOWN = new Vector3(0,-1,0), book = new WeakMap(), probe = new Mesh(new BufferGeometry());

function sort(mesh){
  const P = mesh.geometry.attributes.position, I = mesh.geometry.index.array, e = mesh.matrixWorld.elements, n = P.count, X = new Float64Array(n), Z = new Float64Array(n);
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for(let i=0;i<n;i++){ const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = X[i] = e[0]*x+e[4]*y+e[8]*z+e[12], b = Z[i] = e[2]*x+e[6]*y+e[10]*z+e[14]; if(a<x0) x0 = a; if(a>x1) x1 = a; if(b<z0) z0 = b; if(b>z1) z1 = b; }
  const pad = 1e-4; x0 -= pad; z0 -= pad; const kx = N/(x1-x0+pad), kz = N/(z1-z0+pad), cells = Array.from({ length:N*N }, ()=>/** @type {number[]} */ ([]));
  for(let t=0;t<I.length;t+=3){
    const a = I[t], b = I[t+1], c = I[t+2], i0 = Math.floor((Math.min(X[a],X[b],X[c])-pad-x0)*kx), i1 = Math.floor((Math.max(X[a],X[b],X[c])+pad-x0)*kx), j0 = Math.floor((Math.min(Z[a],Z[b],Z[c])-pad-z0)*kz), j1 = Math.floor((Math.max(Z[a],Z[b],Z[c])+pad-z0)*kz);
    for(let j=Math.max(0,j0);j<=Math.min(N-1,j1);j++) for(let i=Math.max(0,i0);i<=Math.min(N-1,i1);i++) cells[j*N+i].push(a,b,c);
  }
  return { geo:mesh.geometry, m:Float64Array.from(e), x0, z0, kx, kz, cells };
}
/** 依附物的位置会进入鱼群模拟。沿用当前 Raycaster 选中的面，只按 r180 的局部射线与平面求交顺序还原高度。 */
function placementY(mesh, hit){
  const { a,b,c } = hit.face, vertex = i=>mesh.getVertexPosition(i, new Vector3()), p = vertex(a), normal = vertex(b).sub(p).cross(vertex(c).sub(p));
  const local = ray.ray.clone().applyMatrix4(inversePlacement(mesh.matrixWorld)), d = local.direction.dot(normal);
  if(d===0) return hit.point.y;
  const t = -local.origin.clone().sub(p).dot(normal)/d;
  return local.at(t,p).applyMatrix4(mesh.matrixWorld).y;
}
/** 从高处竖直往下，第一个碰到的表面高度；都没碰到给 null @param {any[]} meshes @param {number} x @param {number} z */
export function topAt(meshes, x, z, placement=false){
  ray.set(from.set(x,3,z), DOWN); let top = /** @type {number|null} */ (null), near = Infinity;
  for(const mesh of meshes){
    const g = mesh.geometry; let hit;
    if(!g.index) hit = ray.intersectObject(mesh, false)[0];
    else {
      let s = book.get(mesh); if(!s || s.geo!==g || mesh.matrixWorld.elements.some((v,i)=>v!==s.m[i])) book.set(mesh, s = sort(mesh));
      const i = Math.floor((x-s.x0)*s.kx), j = Math.floor((z-s.z0)*s.kz), tris = i>=0 && j>=0 && i<N && j<N ? s.cells[j*N+i] : []; if(!tris.length) continue;
      const q = new BufferGeometry(); q.attributes = g.attributes; q.setIndex(new BufferAttribute(Uint32Array.from(tris),1)); if(!g.boundingSphere) g.computeBoundingSphere(); q.boundingSphere = g.boundingSphere;
      probe.geometry = q; probe.material = mesh.material; probe.matrixWorld.copy(mesh.matrixWorld); hit = ray.intersectObject(probe, false)[0];
    }
    if(hit && hit.distance<near){ near = hit.distance; top = placement ? placementY(mesh, hit) : hit.point.y; }
  }
  return top;
}
