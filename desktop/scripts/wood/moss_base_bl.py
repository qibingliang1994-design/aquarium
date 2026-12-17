"""Blender 端：把微枝卡片密铺在一块环绕方格上，正交俯拍出可平铺的苔藓底层通道（反照率 / 法线 / 高度 / AO）。输出 .npz 给 moss_base.py"""
import sys, pathlib, math
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import bpy, numpy as np, mathutils as M
from common import OUT, TMP
from gltfio import read
from moss import card
import json
L, RES = .040, 2048; P = json.load(open(TMP/'moss_prof.json')); rng = np.random.default_rng(9); V, U, F, o = [], [], [], 0
for k in range(2300):
    a, el = rng.uniform(0, 2*np.pi), np.deg2rad(rng.uniform(4, 46)); c = np.array([np.cos(a),0,np.sin(a)]); h = (k/2300)**.8*.0030; root = np.array([rng.uniform(0,L), h, rng.uniform(0,L)]); d = c*np.cos(el)+np.array([0,np.sin(el),0])
    v, n, u, f = card(rng, P[int(rng.integers(8))], root, d, np.array([0,1.,0])+rng.normal(0,.35,3), rng.uniform(.0048,.0078), rng.uniform(.3,1.0), rng.uniform(.1,.4), 3)
    for dx in (-L,0,L):
        for dz in (-L,0,L):
            w = v+[dx,0,dz]
            if w[:,0].max()<0 or w[:,0].min()>L or w[:,2].max()<0 or w[:,2].min()>L: continue
            V.append(w); U.append(u); F.append(f+o); o += len(v)                                  # 越界的卡片在对侧再放一份 → 严格可平铺
V, U, F = np.concatenate(V), np.concatenate(U), np.concatenate(F)
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; S.render.engine = 'CYCLES'; S.cycles.device = 'GPU'; S.cycles.samples = 24; S.cycles.use_denoising = False; S.cycles.transparent_max_bounces = 64; S.cycles.max_bounces = 0; S.cycles.filter_width = 1.2
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = True
S.view_settings.view_transform = 'Raw'; S.render.resolution_x = S.render.resolution_y = RES; S.render.image_settings.file_format = 'OPEN_EXR'; S.render.image_settings.color_depth = '32'; S.render.film_transparent = False
me = bpy.data.meshes.new('m'); me.from_pydata(np.stack([V[:,0],-V[:,2],V[:,1]],1).tolist(), [], F.tolist()); uv = me.uv_layers.new(); uv.data.foreach_set('uv', np.stack([U[F.ravel(),0], 1-U[F.ravel(),1]],1).astype(np.float32).ravel()); me.shade_smooth(); ob = bpy.data.objects.new('m', me); S.collection.objects.link(ob)
g = bpy.data.meshes.new('g'); g.from_pydata([(-L,L,0),(2*L,L,0),(2*L,-2*L,0),(-L,-2*L,0)], [], [(0,3,2,1)]); go = bpy.data.objects.new('g', g); S.collection.objects.link(go)
m = bpy.data.materials.new('m'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); N = t.nodes.new; ln = t.links.new
def img(f, s): x = N('ShaderNodeTexImage'); x.image = bpy.data.images.load(str(OUT/'moss_tuft'/f)); x.image.colorspace_settings.name = s; return x
al, nr, om = img('alb.webp','sRGB'), img('nor.jpg','Non-Color'), img('orm.jpg','Non-Color'); nm = N('ShaderNodeNormalMap'); ln(nr.outputs[0], nm.inputs['Color']); ge = N('ShaderNodeNewGeometry'); fl = N('ShaderNodeVectorMath'); fl.operation = 'SCALE'; ln(nm.outputs[0], fl.inputs[0]); s1 = N('ShaderNodeMath'); s1.operation = 'MULTIPLY_ADD'; ln(ge.outputs['Backfacing'], s1.inputs[0]); s1.inputs[1].default_value = -2; s1.inputs[2].default_value = 1; ln(s1.outputs[0], fl.inputs['Scale'])
ao = N('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value = .004; ao.samples = 16; em = N('ShaderNodeEmission'); tp = N('ShaderNodeBsdfTransparent'); mx = N('ShaderNodeMixShader'); ln(al.outputs['Alpha'], mx.inputs[0]); ln(tp.outputs[0], mx.inputs[1]); ln(em.outputs[0], mx.inputs[2]); out = N('ShaderNodeOutputMaterial'); ln(mx.outputs[0], out.inputs[0]); sep = N('ShaderNodeSeparateXYZ'); ln(ge.outputs['Position'], sep.inputs[0]); me.materials.append(m)
gm = bpy.data.materials.new('g'); gm.use_nodes = True; q = gm.node_tree; q.nodes.clear(); ge2 = q.nodes.new('ShaderNodeEmission'); go2 = q.nodes.new('ShaderNodeOutputMaterial'); q.links.new(ge2.outputs[0], go2.inputs[0]); g.materials.append(gm)
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = L; cam.clip_start = .001; co = bpy.data.objects.new('c', cam); co.location = (L/2,-L/2,.1); S.collection.objects.link(co); S.camera = co; R = {}
for k, sock, gnd in (('alb', al.outputs['Color'], (.030,.024,.012,1)), ('nor', fl.outputs[0], (0,0,1,1)), ('hgt', sep.outputs['Z'], (0,0,0,1)), ('ao', ao.outputs['AO'], (.15,.15,.15,1)), ('orm', om.outputs[0], (.5,.85,.3,1))):
    ln(sock, em.inputs[0]); ge2.inputs[0].default_value = gnd; S.render.filepath = str(TMP/f'mb_{k}.exr'); bpy.ops.render.render(write_still=True); im = bpy.data.images.load(S.render.filepath); a = np.empty(RES*RES*4, np.float32); im.pixels.foreach_get(a); R[k] = a.reshape(RES,RES,4)[::-1,:,:3]
np.savez(TMP/'moss_base.npz', **R); print('MOSSBASE', {k:(float(v.min()), float(v.max())) for k, v in R.items()})
