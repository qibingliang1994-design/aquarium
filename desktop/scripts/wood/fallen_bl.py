"""Blender 端：扫描倒木焊接、去碎块、减面（保留原 UV），缩到缸内尺寸。输出 fallen.npz"""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import bpy, bmesh, numpy as np
from common import SRC, TMP
NAME, SCALE, FACES, LOD = 'dead_tree_trunk', np.array([.190,.262,.262]), 86000, 8000      # 原木细长：沿长轴压到 0.73 倍，其余方向放粗，木纹仍顺长轴
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=str(SRC/NAME/f'{NAME}.gltf')); o = next(x for x in bpy.context.scene.objects if x.type=='MESH'); bpy.context.view_layer.objects.active = o
bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); seen, best = set(), []
for f in bm.faces:
    if f in seen: continue
    st, isl = [f], []; seen.add(f)
    while st:
        x = st.pop(); isl.append(x)
        for e in x.edges:
            for y in e.link_faces:
                if y not in seen: seen.add(y); st.append(y)
    best.append(isl)
best.sort(key=len, reverse=True); print('FALLEN 连通块', [len(b) for b in best[:8]], '开放边', sum(e.is_boundary for e in bm.edges), '非流形边', sum(len(e.link_faces)>2 for e in bm.edges))
bmesh.ops.delete(bm, geom=[f for b in best[1:] for f in b], context='FACES'); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS'); hole = [e for e in bm.edges if e.is_boundary]
if hole: bmesh.ops.holes_fill(bm, edges=hole, sides=0)
bmesh.ops.triangulate(bm, faces=bm.faces); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(o.data); bm.free()
def dec(ob, n, uv=True):
    m = ob.modifiers.new('d', 'DECIMATE'); m.ratio = min(1, n/len(ob.data.polygons)); m.use_collapse_triangulate = True; bpy.context.view_layer.objects.active = ob; bpy.ops.object.modifier_apply(modifier=m.name)
def get(ob):
    me = ob.data; me.calc_loop_triangles(); v = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get('co', v); t = np.empty(len(me.loop_triangles)*3, np.int32); me.loop_triangles.foreach_get('vertices', t); l = np.empty_like(t); me.loop_triangles.foreach_get('loops', l); uv = np.empty(len(me.loops)*2, np.float32); me.uv_layers[0].data.foreach_get('uv', uv)
    v = v.reshape(-1,3); return np.stack([v[:,0], v[:,2], -v[:,1]], 1), t.reshape(-1,3), uv.reshape(-1,2)[l].reshape(-1,3,2)
dec(o, FACES); lo = o.copy(); lo.data = o.data.copy(); bpy.context.scene.collection.objects.link(lo); dec(lo, LOD); v, t, uv = get(o); lv, lt, luv = get(lo); c = np.array([(v[:,0].min()+v[:,0].max())/2, v[:,1].min(), (v[:,2].min()+v[:,2].max())/2])
np.savez(TMP/'fallen.npz', v=(v-c)*SCALE, t=t, uv=uv, lv=np.maximum((lv-c)*SCALE, [-9,0,-9]), lt=lt, luv=luv, scale=SCALE, src=NAME); print('FALLEN', len(t), len(lt), (np.ptp(v,0)*SCALE).round(3))
