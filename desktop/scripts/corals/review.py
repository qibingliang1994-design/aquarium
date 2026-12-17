"""Blender 无界面：每件产物在中性光下出审片图（正面、近景、蓝光荧光示意）。
用法：blender -b --factory-startup -P review.py -- <输出目录> <名...>。材质只读运行时那几张图，看到的就是交付物"""
import bpy, sys, json, math, pathlib, os
import numpy as np, mathutils as mu
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE)); import bl_common as B
MAN = json.load(open(HERE/'manifest.json', encoding='utf8'))['assets']; MOD = HERE.parent.parent/'public'/'assets'/'models'
av = sys.argv[sys.argv.index('--')+1:]; OUT = pathlib.Path(av[0]).resolve(); want = av[1:]; OUT.mkdir(parents=True, exist_ok=True); PX = int(os.environ.get('REVIEW_PX', 760))
VIEW = json.load(open(HERE/'views.json', encoding='utf8')) if (HERE/'views.json').exists() else {}

def area(name, loc, size, power, color, target):
    l = bpy.data.lights.new(name,'AREA'); l.size = size; l.energy = power; l.color = color; o = bpy.data.objects.new(name,l); bpy.context.scene.collection.objects.link(o); o.location = loc
    o.rotation_euler = (mu.Vector(target)-o.location).to_track_quat('-Z','Y').to_euler(); return o
def mat(name, coral):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; N, L = t.nodes, t.links; bs = next(n for n in N if n.type=='BSDF_PRINCIPLED')
    def tex(f, col): n = N.new('ShaderNodeTexImage'); n.image = bpy.data.images.load(str(MOD/name/f)); n.image.colorspace_settings.name = col; return n
    a, n, o, fl = tex('alb.jpg','sRGB'), tex('nor.jpg','Non-Color'), tex('orm.jpg','Non-Color'), tex('flu.jpg','sRGB'); sp = N.new('ShaderNodeSeparateColor'); L.new(o.outputs[0], sp.inputs[0])
    nm = N.new('ShaderNodeNormalMap'); L.new(n.outputs[0], nm.inputs['Color']); L.new(nm.outputs[0], bs.inputs['Normal']); L.new(sp.outputs[1], bs.inputs['Roughness'])
    L.new(a.outputs[0], bs.inputs['Base Color']); bs.inputs['IOR'].default_value = 1.38
    if coral:
        k = N.new('ShaderNodeMath'); k.operation = 'MULTIPLY'; k.inputs[1].default_value = 0.35; L.new(sp.outputs[2], k.inputs[0]); L.new(k.outputs[0], bs.inputs['Subsurface Weight']); bs.inputs['Subsurface Radius'].default_value = (1,0.6,0.4); bs.inputs['Subsurface Scale'].default_value = 0.0015
    L.new(fl.outputs[0], bs.inputs['Emission Color']); bs.inputs['Emission Strength'].default_value = 0; return m, bs

for name in (want or [n for n in MAN if (MOD/n/'alb.jpg').exists()]):
    sc = B.reset(); sc.cycles.samples = 96; sc.cycles.use_denoising = True; sc.render.resolution_x = sc.render.resolution_y = PX; sc.view_settings.view_transform = 'AgX'; sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 93
    bpy.ops.import_scene.gltf(filepath=str(MOD/name/f'{name}.gltf')); o = next(x for x in bpy.data.objects if x.type=='MESH'); m, bs = mat(name, MAN[name]['role']=='coral'); o.data.materials.clear(); o.data.materials.append(m)
    bpy.context.view_layer.update(); P = B.verts(o.data); R = np.array(o.matrix_world); P = P@R[:3,:3].T+R[:3,3]; lo, hi = P.min(0), P.max(0); c = (lo+hi)/2; r = float(np.linalg.norm(hi-lo)/2)
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; bg = next(n for n in w.node_tree.nodes if n.type=='BACKGROUND'); bg.inputs[0].default_value = (0.5,0.5,0.5,1); bg.inputs[1].default_value = 0.42
    E = r*r*150; L = [area('key', c+np.array([-1.6,-2.0,2.6])*r, r*1.6, E, (1,1,1), c), area('fill', c+np.array([2.4,-1.6,0.8])*r, r*2.4, E*0.28, (1,1,1), c), area('rim', c+np.array([0.8,2.2,1.6])*r, r*1.2, E*0.6, (1,1,1), c)]
    bpy.ops.mesh.primitive_plane_add(size=r*40, location=(c[0],c[1],lo[2])); fl = bpy.context.object; fm = bpy.data.materials.new('f'); fm.use_nodes = True; next(n for n in fm.node_tree.nodes if n.type=='BSDF_PRINCIPLED').inputs['Base Color'].default_value = (0.30,0.30,0.30,1); fl.data.materials.append(fm)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 70; cam.data.clip_start = r*0.01; cam.data.clip_end = r*200
    def shoot(tag, d, tgt, dist, lens=70):
        d = mu.Vector(d).normalized(); cam.data.lens = lens; cam.location = mu.Vector(tgt)+d*dist; cam.rotation_euler = (-d).to_track_quat('-Z','Y').to_euler(); sc.render.filepath = str(OUT/f'{name}_{tag}.jpg'); bpy.ops.render.render(write_still=True)
    V = VIEW.get(name, {}); d = V.get('front', [0.25,-1,0.35]); shoot('0', d, c, r*3.7)
    nd = V.get('near_dir', [0.2,-1,0.55]); u = mu.Vector(nd).normalized(); s = P@np.array(u); side = np.linalg.norm(P-c-np.outer((P-c)@np.array(u),np.array(u)),axis=1)   # 近景对准朝镜头一侧、离轴线最近的前表面
    h = V.get('near_at'); q = np.array(h)*(hi-lo)+lo if h else P[np.argmax(s-side*1.2)]; q = P[np.argmin(np.linalg.norm(P-q,axis=1))]; shoot('1', nd, q, V.get('near_m', max(0.0875, r*1.0)), 100)
    if '--flu' in sys.argv or os.environ.get('FLU','1')=='1':
        bg.inputs[0].default_value = (0.02,0.05,0.5,1); bg.inputs[1].default_value = 0.10; bs.inputs['Emission Strength'].default_value = 0.8
        for l in L: l.data.color = (0.03,0.07,1.0); l.data.energy *= 0.35
        shoot('2', d, c, r*3.7)
    print('REVIEW', name, flush=True)
