"""审片渲染（Cycles）：直接读交付的 glTF 与贴图，顶光柔和、略带侧光，近似缸内灯位。
用法：blender -b -P render_bl.py -- <件名> <输出前缀> <宽x高> <采样> <机位...>
机位 = 方位,仰角,画幅宽 m,目标 x,y,z（glTF 坐标）；前缀 @moss 时按 <件名>_moss.json 撒上绒簇"""
import sys, pathlib, math, json
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import bpy, numpy as np, mathutils as M
from common import OUT
a = sys.argv[sys.argv.index('--')+1:]; name, out, (rw, rh), spp, views = a[0], a[1], map(int, a[2].split('x')), int(a[3]), a[4:]; moss = name.startswith('@'); name = name.lstrip('@')
bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; S.render.engine = 'CYCLES'; S.cycles.samples = spp; S.cycles.device = 'GPU'; S.cycles.use_denoising = True; S.cycles.transparent_max_bounces = 32
p = bpy.context.preferences.addons['cycles'].preferences; p.compute_device_type = 'OPTIX'; p.get_devices()
for d in p.devices: d.use = True
S.view_settings.view_transform = 'AgX'; S.render.resolution_x, S.render.resolution_y = rw, rh; S.render.image_settings.file_format = 'JPEG'; S.render.image_settings.quality = 92

def material(n, leaf=False):
    """把四张贴图接到 Principled"""
    m = bpy.data.materials.new(n); m.use_nodes = True; t = m.node_tree; b = next(x for x in t.nodes if x.type=='BSDF_PRINCIPLED'); D = OUT/n
    def img(f, srgb):
        x = t.nodes.new('ShaderNodeTexImage'); x.image = bpy.data.images.load(str(D/f)); x.image.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'; return x
    c, nr, o = img('alb.webp' if leaf else 'alb.jpg', True), img('nor.jpg', False), img('orm.jpg', False); s = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(o.outputs['Color'], s.inputs[0]); k = t.nodes.new('ShaderNodeNormalMap'); t.links.new(nr.outputs['Color'], k.inputs['Color'])
    ao = t.nodes.new('ShaderNodeMix'); ao.data_type = 'RGBA'; ao.blend_type = 'MULTIPLY'; ao.inputs[0].default_value = .6; A = [x for x in ao.inputs if x.type=='RGBA']; t.links.new(c.outputs['Color'], A[0]); t.links.new(s.outputs[0], A[1])
    t.links.new(next(x for x in ao.outputs if x.type=='RGBA'), b.inputs['Base Color']); t.links.new(s.outputs[1], b.inputs['Roughness']); t.links.new(k.outputs[0], b.inputs['Normal'])
    if leaf:
        t.links.new(c.outputs['Alpha'], b.inputs['Alpha']); tr = t.nodes.new('ShaderNodeBsdfTranslucent'); t.links.new(c.outputs['Color'], tr.inputs[0]); mx = t.nodes.new('ShaderNodeMixShader'); mx.inputs[0].default_value = .3; tp = t.nodes.new('ShaderNodeBsdfTransparent'); cut = t.nodes.new('ShaderNodeMixShader'); t.links.new(c.outputs['Alpha'], cut.inputs[0]); t.links.new(tp.outputs[0], cut.inputs[1]); t.links.new(mx.outputs[0], cut.inputs[2]); t.links.new(b.outputs[0], mx.inputs[1]); t.links.new(tr.outputs[0], mx.inputs[2]); t.links.new(cut.outputs[0], next(x for x in t.nodes if x.type=='OUTPUT_MATERIAL').inputs[0])
    return m
def load(n, leaf=False):
    pre = set(S.objects); bpy.ops.import_scene.gltf(filepath=str(OUT/n/f'{n}.gltf')); r = [o for o in S.objects if o not in pre and o.type=='MESH']; m = material(n, leaf)
    for o in r: o.data.materials.clear(); o.data.materials.append(m)
    return sorted(r, key=lambda o: o.name)
b3 = lambda v: M.Vector((v[0], -v[2], v[1]))
obs = load(name, name.startswith('moss'))
SPREAD = .15 if name=='wood_branch_set' else 0                                            # 三根长枝各自以粗端为原点，看图时上下错开
if SPREAD:
    for i, o in enumerate(obs): o.location.z = (1-i)*SPREAD
if name=='moss_tuft':
    for i, o in enumerate(obs): o.location.x = i*.04
if moss:
    tf = load('moss_tuft', True)
    for o in tf: o.hide_render = True
    for q in json.loads((OUT/name/f'{name}_moss.json').read_text(encoding='utf8'))['points']:
        o = tf[q['v']].copy(); S.collection.objects.link(o); o.hide_render = False; x, y, z, w = q['q']; R = M.Quaternion((w, x, -z, y)).to_matrix().to_4x4(); o.matrix_world = M.Matrix.Translation(b3(q['p'])+M.Vector((0,0,(1-q['part'])*SPREAD)))@R@M.Matrix.Scale(q['s'], 4)
w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; g = w.node_tree; bg = next(x for x in g.nodes if x.type=='BACKGROUND'); bg.inputs[0].default_value = (.42,.50,.55,1); bg.inputs[1].default_value = .42
def area(loc, tgt, size, e, col): l = bpy.data.lights.new('a', 'AREA'); l.shape = 'RECTANGLE'; l.size, l.size_y = size; l.energy = e; l.color = col; o = bpy.data.objects.new('a', l); S.collection.objects.link(o); o.location = b3(loc); o.rotation_euler = (b3(tgt)-b3(loc)).to_track_quat('-Z','Y').to_euler()
area((.05,.85,.10), (0,.1,0), (.9,.10), 17, (1,.97,.92)); area((-.7,.55,.75), (0,.15,0), (.5,.5), 6, (.9,.95,1))
cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); S.collection.objects.link(co); S.camera = co; cam.lens = 70; cam.clip_start = .002
for i, v in enumerate(views):
    az, el, wd, x, y, z = map(float, v.split(',')); d = M.Vector((math.sin(az)*math.cos(el), -math.cos(az)*math.cos(el), math.sin(el))); t = b3((x,y,z)); co.location = t+d*(wd*cam.lens/cam.sensor_width); co.rotation_euler = (-d).to_track_quat('-Z','Y').to_euler(); S.render.filepath = f'{out}_{i}.jpg'; bpy.ops.render.render(write_still=True)
