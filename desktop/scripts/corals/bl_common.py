"""Blender 侧公用：网格数组存取、多尺度起伏（网格拉普拉斯平滑的差）、Cycles 烘焙、glTF 导出。在 Blender 自带 Python 里运行。"""
import bpy, math, os
import numpy as np

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'
    p = bpy.context.preferences.addons['cycles'].preferences
    for t in ('OPTIX','CUDA','HIP','ONEAPI','METAL'):
        try: p.compute_device_type = t
        except TypeError: continue
        p.get_devices()
        if any(d.type==t for d in p.devices):
            for d in p.devices: d.use = d.type==t
            sc.cycles.device = 'GPU'; break
    sc.cycles.use_denoising = False; sc.view_settings.view_transform = 'Standard'
    return sc

def only(*objs, active=None):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = active or objs[0]

def verts(me): a = np.empty(len(me.vertices)*3, np.float32); me.vertices.foreach_get('co', a); return a.reshape(-1,3)
def normals(me): a = np.empty(len(me.vertices)*3, np.float32); me.vertex_normals.foreach_get('vector', a); return a.reshape(-1,3)
def edges(me): a = np.empty(len(me.edges)*2, np.int32); me.edges.foreach_get('vertices', a); return a.reshape(-1,2)
def set_verts(me, v): me.vertices.foreach_set('co', np.asarray(v, np.float32).ravel()); me.update()
def new_obj(name, v, f, uv=None):
    me = bpy.data.meshes.new(name); me.from_pydata(np.asarray(v).tolist(), [], np.asarray(f).tolist() if not isinstance(f, list) else f); me.update()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    return ob
def smooth_shade(me):
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    if 'sharp_edge' in me.attributes: me.attributes.remove(me.attributes['sharp_edge'])
    if 'custom_normal' in me.attributes: me.attributes.remove(me.attributes['custom_normal'])
    me.update()

def lap_smooth(x, e, n, w=0.6):
    """均匀权拉普拉斯平滑 n 次（x: 顶点量 N×k）"""
    N, x = len(x), x.astype(np.float64); deg = np.maximum(np.bincount(e.ravel(), minlength=N), 1)[:,None]
    for _ in range(n):
        s = np.stack([np.bincount(e[:,0], x[e[:,1],k], N)+np.bincount(e[:,1], x[e[:,0],k], N) for k in range(x.shape[1])], 1)
        x = x*(1-w)+w*s/deg
    return x
def relief(me, radii):
    """每个半径（米）一列：顶点相对其平滑面的外凸量 / 半径。正 = 棱、枝梢，负 = 沟、杯底"""
    v, n, e = verts(me), normals(me), edges(me); L = np.linalg.norm(v[e[:,0]]-v[e[:,1]], axis=1).mean(); out, x, done = [], v, 0
    for r in radii:
        it = max(1, int(round((r/L)**2*1.2))); it = min(it, 4000); x = lap_smooth(x, e, max(it-done,0)); done = max(it,done)
        out.append(((v-x)*n).sum(1)/r)
    return np.stack(out, 1).astype(np.float32)

def put_attr(me, name, a):
    """N×3 顶点量 → FLOAT_COLOR，编码 0.5 + 0.5·x（烘焙读回时还原）"""
    c = np.ones((len(a),4), np.float32); c[:,:a.shape[1]] = 0.5+0.5*a
    if name in me.attributes: me.attributes.remove(me.attributes[name])
    me.attributes.new(name, 'FLOAT_COLOR', 'POINT').data.foreach_set('color', c.ravel())

def nodes_mat(name):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    o = t.nodes.new('ShaderNodeOutputMaterial'); e = t.nodes.new('ShaderNodeEmission'); t.links.new(e.outputs[0], o.inputs[0])
    return m, t, e, o

class Baker:
    """selected-to-active：把 hi（一个或多个物体）烘到 low 的 UV。每张返回 size×size×3 float32，行 0 在上"""
    def __init__(s, low, size, extrude, ray, margin=12):
        s.low, s.size, s.extrude, s.ray, s.margin = low, size, extrude, ray, margin
        s.img = bpy.data.images.new('bake', size, size, alpha=True, float_buffer=True); s.img.colorspace_settings.name = 'Non-Color'
        m, t, e, o = nodes_mat('low_target'); n = t.nodes.new('ShaderNodeTexImage'); n.image = s.img; t.nodes.active = n; n.select = True; s.m, s.t, s.e = m, t, e; s.target()
    def target(s): s.low.data.materials.clear(); s.low.data.materials.append(s.m)
    def run(s, kind, hi=None, spp=1, margin=None):
        sc = bpy.context.scene; sc.cycles.samples = spp; b = sc.render.bake; b.margin = s.margin if margin is None else margin; b.margin_type = 'EXTEND'
        s.img.generated_color = (0,0,0,0); s.img.pixels.foreach_set(np.zeros(s.size*s.size*4, np.float32))
        b.use_clear = True; b.use_selected_to_active = hi is not None; b.cage_extrusion = s.extrude; b.max_ray_distance = s.ray; b.normal_space = 'TANGENT'
        only(*(list(hi) if hi else []), s.low, active=s.low); bpy.ops.object.bake(type=kind, use_selected_to_active=hi is not None, cage_extrusion=s.extrude, max_ray_distance=s.ray, margin=b.margin)
        a = np.empty(s.size*s.size*4, np.float32); s.img.pixels.foreach_get(a); return a.reshape(s.size,s.size,4)[::-1]

def islands(me):
    """UV 岛编号写成面内常量，返回岛数。用于泊松求高度时不跨岛取差分"""
    nl = len(me.loops); uv = np.empty(nl*2, np.float32); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1,2)
    lv = np.empty(nl, np.int32); me.loops.foreach_get('vertex_index', lv); key = np.round(uv*65536).astype(np.int64); k = lv.astype(np.int64)*(1<<36)+key[:,0]*(1<<18)+key[:,1]
    _, c = np.unique(k, return_inverse=True); f = c.reshape(-1,3); n = c.max()+1; lab = np.arange(n)
    while True:
        m = lab[f].min(1); new = lab.copy(); np.minimum.at(new, f.ravel(), np.repeat(m,3)); new = new[new]
        if (new==lab).all(): break
        lab = new
    _, isl = np.unique(lab[f[:,0]], return_inverse=True); N = isl.max()+1
    col = np.ones((nl,4), np.float32); i = np.repeat(isl,3); col[:,0] = (i%256)/255; col[:,1] = (i//256)/255; col[:,2] = 1
    if 'isl' in me.attributes: me.attributes.remove(me.attributes['isl'])
    me.attributes.new('isl','FLOAT_COLOR','CORNER').data.foreach_set('color', col.ravel())
    return N
def uv_scale(me):
    """每单位 UV 对应多少米（按总面积）"""
    me.calc_loop_triangles(); uv = np.empty(len(me.loops)*2, np.float32); me.uv_layers.active.data.foreach_get('uv', uv); uv = uv.reshape(-1,3,2)
    a, b = uv[:,1]-uv[:,0], uv[:,2]-uv[:,0]; au = np.abs(a[:,0]*b[:,1]-a[:,1]*b[:,0]).sum()/2
    ar = np.empty(len(me.polygons), np.float32); me.polygons.foreach_get('area', ar); return math.sqrt(ar.sum()/au), float(au), float(ar.sum())

def exposure(o, rays=20, seed=1):
    """顶点开阔度 0~1：沿法线半球投射射线的逃逸比例，再沿网格平滑"""
    from mathutils.bvhtree import BVHTree
    v, n, e = verts(o.data), normals(o.data), edges(o.data); t = BVHTree.FromPolygons(v.tolist(), [tuple(p.vertices) for p in o.data.polygons]); rng = np.random.default_rng(seed); D = rng.normal(size=(len(v),rays,3)); D /= np.linalg.norm(D,axis=2,keepdims=True); D += n[:,None]; D /= np.linalg.norm(D,axis=2,keepdims=True)
    P = v+n*np.linalg.norm(v.max(0)-v.min(0))*1e-3; D = D.tolist(); f = t.ray_cast; return lap_smooth(np.array([sum(f(p,d)[0] is None for d in ds)/rays for p,ds in zip(P.tolist(),D)])[:,None], e, 4)[:,0]
def decimate(src, name, tris, weight=None):
    """塌边减面；weight（0~1）大的地方少减：看不见的深处让出面数，给外露的枝梢"""
    o = src.copy(); o.data = src.data.copy(); o.name = name; o.data.name = name; bpy.context.scene.collection.objects.link(o); only(o)
    n = sum(len(p.vertices)-2 for p in o.data.polygons)
    if n>tris:
        m = o.modifiers.new('d','DECIMATE'); m.ratio = tris/n; m.use_collapse_triangulate = True
        if weight is not None:
            g = o.vertex_groups.new(name='keep'); q = np.round(np.clip(weight,0,1)*20).astype(int)
            for k in range(21): g.add(np.where(q==k)[0].tolist(), k/20, 'REPLACE')
            m.vertex_group = 'keep'; m.vertex_group_factor = 1.0; m.invert_vertex_group = True      # 实测（5.3）：反选时权重大 = 保留
        bpy.ops.object.modifier_apply(modifier='d')
        if weight is not None: o.vertex_groups.clear()
        n = len(o.data.polygons)
        if n>tris*1.005: m = o.modifiers.new('d2','DECIMATE'); m.ratio = tris/n; m.use_collapse_triangulate = True; bpy.ops.object.modifier_apply(modifier='d2')      # 加权后没减到位，再均匀补一遍
    o.data.validate(); smooth_shade(o.data); return o
def triangulate(o):
    only(o); m = o.modifiers.new('t','TRIANGULATE'); bpy.ops.object.modifier_apply(modifier='t')

def export(o, d, name):
    """只带 POSITION / NORMAL / TEXCOORD_0，节点变换已烘进顶点，Y 朝上"""
    os.makedirs(d, exist_ok=True); keep = {a.name for a in o.data.uv_layers}
    for a in [a.name for a in o.data.attributes if a.name not in keep and not a.is_required and a.name not in('material_index','sharp_face')]: o.data.attributes.remove(o.data.attributes[a])
    o.data.materials.clear(); m = bpy.data.materials.new('coral'); o.data.materials.append(m); o.name = o.data.name = name; only(o)
    bpy.ops.export_scene.gltf(filepath=os.path.join(d, name), export_format='GLTF_SEPARATE', use_selection=True, export_yup=True, export_apply=True, export_animations=False, export_skins=False, export_morph=False, export_image_format='NONE', export_tangents=False, export_attributes=False, export_vertex_color='NONE', export_extras=False)
