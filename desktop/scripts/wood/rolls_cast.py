"""Blender 端：沿扫描枝干的中轴，从外向内逐角度打射线，记录命中的三角形与重心坐标。
行 = 沿枝长，列 = 绕枝角。用法：blender -b -P rolls_cast.py -- <卷名>"""
import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import bpy, numpy as np
from mathutils.bvhtree import BVHTree
from common import SRC, TMP, gauss, unit, jload
name = sys.argv[sys.argv.index('--')+1]; R = jload(pathlib.Path(__file__).parent/'rolls.json')[name]
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=str(SRC/R['src']/f"{R['src']}.gltf"))
ob = next(o for o in bpy.context.scene.objects if o.type=='MESH' and R.get('node','') in o.name); me = ob.data; me.calc_loop_triangles()
n = len(me.vertices); co = np.empty(n*3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1,3)@np.array(ob.matrix_world.to_3x3()).T
vn = np.empty(n*3, np.float32); me.vertices.foreach_get('normal', vn); vn = vn.reshape(-1,3)
tri = np.empty(len(me.loop_triangles)*3, np.int32); me.loop_triangles.foreach_get('vertices', tri); tri = tri.reshape(-1,3)
tl = np.empty_like(tri).ravel(); me.loop_triangles.foreach_get('loops', tl)
uv = np.empty(len(me.loops)*2, np.float32); me.uv_layers[0].data.foreach_get('uv', uv); tuv = uv.reshape(-1,2)[tl].reshape(-1,3,2)
# 中轴：按主轴切片取截面包围盒中点，再平滑
ax = R['axis']; o = [i for i in range(3) if i!=ax]; a0, a1 = R['range']; N = 96; e = np.linspace(a0, a1, N+1); mid = (e[:-1]+e[1:])/2; c = np.zeros((N,3)); rad = np.zeros(N)
for i in range(N):
    p = co[(co[:,ax]>=e[i]-.01)&(co[:,ax]<=e[i+1]+.01)][:,o]; lo, hi = np.percentile(p, [R.get('pct',2), 100-R.get('pct',2)], axis=0); c[i,o] = (lo+hi)/2; rad[i] = (hi-lo).mean()/2
c = np.stack([gauss(c[:,i:i+1], 3, (False, False))[:,0] for i in range(3)], 1); c[:,ax] = mid; r0 = float(np.median(rad))
W = R['w']; H = int(round((a1-a0)/(2*np.pi*r0)*W)); s = np.linspace(a0, a1, H, endpoint=False)+(a1-a0)/H/2
C = np.stack([np.interp(s, mid, c[:,i]) for i in range(3)], 1); T = np.zeros(3); T[ax] = 1; U = np.zeros(3); U[o[0]] = 1; V = np.cross(T, U)
th = (np.arange(W)+.5)/W*2*np.pi; D = np.cos(th)[:,None]*U+np.sin(th)[:,None]*V
bvh = BVHTree.FromPolygons(co.tolist(), tri.tolist()); hit = np.full((H,W), -1, np.int32); dist = np.zeros((H,W), np.float32); far = r0*3; cast = bvh.ray_cast
Dl = [tuple(-d) for d in D]
for y in range(H):
    P = C[y]+D*far; fi, di = [], []
    for p, d in zip(P.tolist(), Dl): _, _, f, t = cast(p, d, far); fi.append(-1 if f is None else f); di.append(0 if f is None else t)
    hit[y] = fi; dist[y] = di
ok = hit>=0; f = np.where(ok, hit, 0); P = C[:,None]+D[None]*(far-dist)[...,None]
A, B, Q = (co[tri[f][...,k]] for k in range(3)); e1, e2, w = B-A, Q-A, P-A
d00, d01, d11, d20, d21 = (e1*e1).sum(-1), (e1*e2).sum(-1), (e2*e2).sum(-1), (w*e1).sum(-1), (w*e2).sum(-1); den = d00*d11-d01*d01+1e-20
b1, b2 = (d11*d20-d01*d21)/den, (d00*d21-d01*d20)/den; bc = np.stack([1-b1-b2, b1, b2], -1)
uvh = (tuv[f]*bc[...,None]).sum(-2); nr = unit((vn[tri[f]]*bc[...,None]).sum(-2))
u1, u2 = tuv[f][...,1,:]-tuv[f][...,0,:], tuv[f][...,2,:]-tuv[f][...,0,:]; det = u1[...,0]*u2[...,1]-u1[...,1]*u2[...,0]; det = np.where(abs(det)<1e-12, 1e-12, det)[...,None]
tg = (e1*u2[...,1:]-e2*u1[...,1:])/det; tg = unit(tg-nr*(tg*nr).sum(-1, keepdims=True)); bt = np.cross(nr, tg)*np.sign(det)
fr = lambda v: np.stack([(v*T).sum(-1), (v*(-np.sin(th)[:,None]*U+np.cos(th)[:,None]*V)).sum(-1), (v*D).sum(-1)], -1).astype(np.float32)   # 卷内标架：沿枝、绕枝、径向
TMP.mkdir(parents=True, exist_ok=True)
np.savez(TMP/f'cast_{name}.npz', ok=ok, r=(far-dist).astype(np.float32), uv=uvh.astype(np.float32), n=fr(nr), t=fr(tg), b=fr(bt), r0=r0, ds=(a1-a0)/H)
print('CAST', name, hit.shape, 'r0 %.4f'%r0, '命中 %.4f'%ok.mean())
