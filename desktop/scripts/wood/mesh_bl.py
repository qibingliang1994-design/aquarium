"""Blender 端：体素 → 连通网格 → 减面 → 展 UV。坐标一直用 glTF 的 y 朝上。
用法：blender -b -P mesh_bl.py -- <件名> <中模面数> <lod 面数>；输出 mesh_<件名>.npz（每件的中模、lod）"""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import bpy, bmesh, numpy as np, openvdb, glob, math
from common import TMP
name, FACES, LOD = sys.argv[sys.argv.index('--')+1], *map(int, sys.argv[sys.argv.index('--')+2:][:2])
bpy.ops.wm.read_factory_settings(use_empty=True); C = bpy.context

def mk(n, v, f):
    me = bpy.data.meshes.new(n); me.vertices.add(len(v)); me.vertices.foreach_set('co', v.astype(np.float32).ravel()); k = f.shape[1]; me.loops.add(f.size); me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel())
    me.polygons.add(len(f)); me.polygons.foreach_set('loop_start', np.arange(0, f.size, k, dtype=np.int32)); me.update(calc_edges=True); o = bpy.data.objects.new(n, me); C.collection.objects.link(o); return o
def largest(v, f):
    """只留最大的连通块：并查集（标签传播）"""
    lab = np.arange(len(v)); 
    while True:
        m = lab[f].min(1); new = lab.copy(); np.minimum.at(new, f.ravel(), np.repeat(m, f.shape[1])); new = new[new]
        if (new==lab).all(): break
        lab = new
    u, c = np.unique(lab[f[:,0]], return_counts=True); keep = lab[f[:,0]]==u[c.argmax()]; f = f[keep]; ids, inv = np.unique(f, return_inverse=True); return v[ids], inv.reshape(f.shape), c
def apply(o, kind, **k):
    m = o.modifiers.new('m', kind)
    for a, b in k.items(): setattr(m, a, b)
    C.view_layer.objects.active = o; bpy.ops.object.modifier_apply(modifier=m.name)
def clean(o, tiny=None):
    """去掉退化边、细小孔洞和蝴蝶结，保证流形"""
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5); bad = [v for v in bm.verts if not v.is_manifold]
    if bad: bmesh.ops.delete(bm, geom=list({f for v in bad for f in v.link_faces}), context='FACES'); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS'); bmesh.ops.holes_fill(bm, edges=[e for e in bm.edges if e.is_boundary], sides=0)
    bmesh.ops.triangulate(bm, faces=bm.faces); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); nm = sum(not e.is_manifold for e in bm.edges); bm.to_mesh(o.data); bm.free(); return nm, len(bad)
def tri(o):
    me = o.data; me.calc_loop_triangles(); v = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get('co', v); t = np.empty(len(me.loop_triangles)*3, np.int32); me.loop_triangles.foreach_get('vertices', t); l = np.empty_like(t); me.loop_triangles.foreach_get('loops', l)
    uv = None
    if me.uv_layers: uv = np.empty(len(me.loops)*2, np.float32); me.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1,2)[l].reshape(-1,3,2)
    return v.reshape(-1,3), t.reshape(-1,3), uv

files = sorted(glob.glob(str(TMP/f'sdf_{name}_*.npz'))); hi = []
for i, p in enumerate(files):
    z = np.load(p); vx = float(z['vx']); k, v = z['keys'], z['v']; B = v.shape[1]; g = openvdb.FloatGrid(vx*6)
    for a, b in zip(k, v): g.copyFromArray(b, ijk=tuple(int(x) for x in a*B))
    pts, qd = g.convertToQuads(isovalue=0.); f = np.concatenate([qd[:,[0,1,2]], qd[:,[0,2,3]]]); pts, f, cs = largest(pts*vx, f); cs = np.sort(cs)[::-1]
    o = mk(f'hi{i}', pts, f); apply(o, 'SMOOTH', factor=.35, iterations=2); hi.append(o); print(f'MESH {name}#{i} 高模 {len(f)} 面，丢弃碎块 {len(cs)-1} 个（最大 {cs[1] if len(cs)>1 else 0} 面）')
area = [sum(p.area for p in o.data.polygons) for o in hi]; A = sum(area); res = {}; mids = []
for i, o in enumerate(hi):
    m = o.copy(); m.data = o.data.copy(); m.name = f'mid{i}'; C.collection.objects.link(m); bpy.ops.object.select_all(action='DESELECT'); C.view_layer.objects.active = m; m.select_set(True)
    for _ in range(3):
        apply(m, 'DECIMATE', ratio=min(1, FACES*area[i]/A/len(m.data.polygons)), use_collapse_triangulate=True); st = clean(m)
        if st==(0,0): break
    mids.append(m); print(f'MESH {name}#{i} 中模 {len(m.data.polygons)} 面，非流形边 {st}，面积 {area[i]:.4f} m²')
# UV：按“归哪股、沿枝第几段、绕枝哪一半”切成近似矩形的条带，展平后好排，拉伸也小；贴图按三维位置求值，接缝不影响连续性
from pieces import PIECES
W = PIECES[name]()
def strips(m, w):
    me = m.data; n = len(me.polygons); c = np.empty(n*3, np.float32); me.polygons.foreach_get('center', c); j, o = w.locate(c.reshape(-1,3)); seg = np.clip(o[:,2]*9, .03, .085)
    R = np.array([np.median(o[j==k,2]) if (j==k).any() else 0 for k in range(len(w.S))])[j]; seg = np.clip(R*8, .03, .09); lab = j*100000+(o[:,0]/seg).astype(int)*10+(o[:,1]*np.where(R>.011,3,2)).astype(int); _, lab = np.unique(lab, return_inverse=True)
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); E = np.array([[f.index for f in e.link_faces] for e in bm.edges]); nb = np.full((n,3), -1); cnt = np.zeros(n, int)
    for x, y in E: nb[x,cnt[x]] = y; cnt[x] += 1; nb[y,cnt[y]] = x; cnt[y] += 1
    for _ in range(14):                                                                     # 邻居投票，去掉锯齿边和零星小块
        l = lab[nb]; lab = np.where((l[:,0]==l[:,1])|(l[:,0]==l[:,2]), l[:,0], np.where(l[:,1]==l[:,2], l[:,1], lab))
    for rnd in range(6):                                                                    # 太小的岛并进接触最长的邻岛
        comp = np.arange(n)
        while True:
            x, y = E[lab[E[:,0]]==lab[E[:,1]]].T; new = comp.copy(); q = np.minimum(comp[x], comp[y]); np.minimum.at(new, x, q); np.minimum.at(new, y, q); new = new[new]
            if (new==comp).all(): break
            comp = new
        u, comp, sz = np.unique(comp, return_inverse=True, return_counts=True); small = sz<n/1600; lab = comp.copy()
        if not small.any(): break
        x, y = np.r_[E, E[:,::-1]].T; k = small[comp[x]]&(comp[x]!=comp[y]); P, C2 = np.unique(np.stack([comp[x][k], comp[y][k]],1), axis=0, return_counts=True); od = np.lexsort((C2, P[:,0])); P = P[od]; last = np.r_[np.flatnonzero(np.diff(P[:,0])), len(P)-1]; mp = np.arange(len(u)); mp[P[last,0]] = P[last,1]; lab = mp[comp]
    for e, (x, y) in zip(bm.edges, E): e.seam = bool(lab[x]!=lab[y])
    bm.to_mesh(me); bm.free(); return len(np.unique(lab))
bpy.ops.object.select_all(action='DESELECT')
for m, w in zip(mids, W): m.select_set(True); m.data.uv_layers.new(name='UVMap'); print('MESH UV 岛', strips(m, w))
C.view_layer.objects.active = mids[0]; bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=0); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale()
bpy.ops.uv.pack_islands(rotate=True, rotate_method='ANY', scale=True, margin_method='FRACTION', margin=.0012, shape_method='CONCAVE'); bpy.ops.object.mode_set(mode='OBJECT')
for i, m in enumerate(mids):
    v, t, uv = tri(m); res[f'v{i}'], res[f't{i}'], res[f'uv{i}'] = v, t, uv; e1, e2 = uv[:,1]-uv[:,0], uv[:,2]-uv[:,0]; print(f'MESH UV 占用 {abs(e1[:,0]*e2[:,1]-e1[:,1]*e2[:,0]).sum()/2:.3f}')
    l = m.copy(); l.data = m.data.copy(); C.collection.objects.link(l); apply(l, 'DECIMATE', ratio=min(1, LOD*area[i]/A/len(m.data.polygons)), use_collapse_triangulate=True, delimit={'UV'})
    lv, lt, lu = tri(l); res[f'lv{i}'], res[f'lt{i}'], res[f'luv{i}'] = lv, lt, lu; print(f'MESH {name}#{i} lod {len(lt)} 面')
np.savez(TMP/f'mesh_{name}.npz', n=len(mids), **res)
