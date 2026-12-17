"""审片渲染（Blender 无界面，Cycles）：读最终 gltf 与三张贴图，按运行时同一套透光公式着色。
blender -b --factory-startup -P render_bl.py -- <资产目录> <名> <输出目录> <样张,…> <lod|hi> <采样>"""
import bpy, json, math, pathlib, random, sys
from mathutils import Matrix, Vector
A = sys.argv[sys.argv.index('--')+1:]; ROOT, NAME, OUT, SHOTS, MODE, SPP = pathlib.Path(A[0]), A[1], pathlib.Path(A[2]), A[3].split(','), A[4], int(A[5]); D = ROOT/NAME
INFO = json.loads((D/f'{NAME}.json').read_text(encoding='utf8'))
bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
try:
    pf = bpy.context.preferences.addons['cycles'].preferences; pf.compute_device_type = 'OPTIX'; pf.get_devices()
    for d in pf.devices: d.use = True
    dev = 'GPU'
except Exception: dev = 'CPU'
sc.render.engine = 'CYCLES'; c = sc.cycles; c.device = dev; c.samples = SPP; c.use_denoising = True; c.max_bounces = 10; c.transparent_max_bounces = 24; c.transmission_bounces = 6; c.diffuse_bounces = 5
sc.view_settings.view_transform = 'AgX'; sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 90

def leafmat():
    m = bpy.data.materials.new('leaf'); m.use_nodes = True; t = m.node_tree; t.nodes.clear(); N = lambda k, **p: (lambda n: ([setattr(n,a,b) for a,b in p.items()], n)[1])(t.nodes.new(k)); L = t.links.new
    def img(f, cs): i = N('ShaderNodeTexImage'); i.image = bpy.data.images.load(str(D/f)); i.image.colorspace_settings.name = cs; i.image.alpha_mode = 'CHANNEL_PACKED'; return i
    alb, nor, orm = img('alb.webp','sRGB'), img('nor.jpg','Non-Color'), img('orm.jpg','Non-Color'); sep = N('ShaderNodeSeparateColor'); L(orm.outputs[0], sep.inputs[0]); nm = N('ShaderNodeNormalMap'); L(nor.outputs[0], nm.inputs['Color'])
    b = N('ShaderNodeBsdfPrincipled'); L(alb.outputs[0], b.inputs['Base Color']); L(sep.outputs[1], b.inputs['Roughness']); L(nm.outputs[0], b.inputs['Normal']); b.inputs['IOR'].default_value = 1.12       # 水中相对折射率
    r = N('ShaderNodeMapRange', interpolation_type='SMOOTHSTEP'); L(sep.outputs[2], r.inputs[0]); r.inputs[1].default_value, r.inputs[2].default_value, r.inputs[3].default_value, r.inputs[4].default_value = 0.12, 0.75, 0.95*0.5, 0.10*0.5
    tr = N('ShaderNodeBsdfTranslucent'); g = N('ShaderNodeGamma'); L(alb.outputs[0], g.inputs[0]); g.inputs[1].default_value = 0.85; L(g.outputs[0], tr.inputs[0]); L(nm.outputs[0], tr.inputs['Normal'])
    mx = N('ShaderNodeMixShader'); L(r.outputs[0], mx.inputs[0]); L(b.outputs[0], mx.inputs[1]); L(tr.outputs[0], mx.inputs[2]); tp = N('ShaderNodeBsdfTransparent'); cut = N('ShaderNodeMath', operation='GREATER_THAN'); L(alb.outputs[1], cut.inputs[0]); cut.inputs[1].default_value = 0.5
    m2 = N('ShaderNodeMixShader'); L(cut.outputs[0], m2.inputs[0]); L(tp.outputs[0], m2.inputs[1]); L(mx.outputs[0], m2.inputs[2]); o = N('ShaderNodeOutputMaterial'); L(m2.outputs[0], o.inputs[0]); return m
def flat(col, rough=0.9, bump=0):
    m = bpy.data.materials.new('f'); m.use_nodes = True; b = next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED'); b.inputs['Base Color'].default_value = (*col,1); b.inputs['Roughness'].default_value = rough
    if bump: t = m.node_tree; v = t.nodes.new('ShaderNodeTexVoronoi'); v.inputs['Scale'].default_value = bump; k = t.nodes.new('ShaderNodeBump'); k.inputs['Distance'].default_value = 0.0012; k.invert = True; t.links.new(v.outputs[0], k.inputs['Height']); t.links.new(k.outputs[0], b.inputs['Normal'])
    return m
bpy.ops.import_scene.gltf(filepath=str(D/(NAME+('_lod' if MODE=='lod' else '')+'.gltf'))); SRC = sorted([o for o in bpy.context.selected_objects if o.type=='MESH'], key=lambda o:o.name); mat = leafmat()
for o in SRC: o.data.materials.clear(); o.data.materials.append(mat); o.hide_render = True
KEEP = {o.name for o in SRC}; hs = [m['height'] for m in INFO['meshes']]; ws = [m['width'] for m in INFO['meshes']]; Hm, Wm = max(hs), max(ws); habit = INFO['habit']; rnd = random.Random(7)

def reset():
    for o in list(bpy.data.objects):
        if o.name not in KEEP: bpy.data.objects.remove(o)
def put(i, x, y, z=0, rot=0, s=1.0, tilt=(0,0)):
    o = bpy.data.objects.new('i', SRC[i].data); bpy.context.collection.objects.link(o)
    o.matrix_world = Matrix.Translation((x,y,z))@Matrix.Rotation(tilt[0],4,'X')@Matrix.Rotation(tilt[1],4,'Y')@Matrix.Rotation(rot,4,'Z')@Matrix.Scale(s,4)@SRC[i].matrix_world
def plane(size, loc, rot, m): bpy.ops.mesh.primitive_plane_add(size=size, location=loc, rotation=rot); bpy.context.object.data.materials.append(m)
def light(loc, at, size, power, col=(1,1,1)):
    l = bpy.data.lights.new('l','AREA'); l.size = size; l.energy = power; l.color = col; o = bpy.data.objects.new('l',l); o.location = loc; o.rotation_euler = (Vector(at)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); bpy.context.collection.objects.link(o); o.visible_camera = False
def world(col, s):
    w = sc.world or bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; b = next(n for n in w.node_tree.nodes if n.type=='BACKGROUND'); b.inputs[0].default_value = (*col,1); b.inputs[1].default_value = s
def shoot(tag, loc, at, lens, res, f=0):
    cd = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c',cd); bpy.context.collection.objects.link(co); co.location = loc; co.rotation_euler = (Vector(at)-Vector(loc)).to_track_quat('-Z','Y').to_euler(); cd.lens = lens; cd.clip_start = 0.001
    if f: cd.dof.use_dof = True; cd.dof.focus_distance = (Vector(at)-Vector(loc)).length; cd.dof.aperture_fstop = f
    sc.camera = co; sc.render.resolution_x, sc.render.resolution_y = res; sc.render.filepath = str(OUT/f'{NAME}_{tag}.jpg'); bpy.ops.render.render(write_still=True)

def row(ids):
    """一排变体，按宽度排开；返回总宽与最高"""
    if habit=='carpet' or NAME in ('plant_java','plant_crown'):
        g = 1.12 if habit=='carpet' else 0.72
        for k, i in enumerate(ids): put(i, (k%2-.5)*Wm*g, (k//2-.5)*Wm*g*0.95, 0, k*1.3)
        return Wm*g*2.05, Wm*g*1.3
    gap = (0.12 if habit in ('stem','clump') else -0.28)*Wm; x = -sum(ws[i]+gap for i in ids)/2+gap/2; W = -2*x
    for k, i in enumerate(ids): put(i, x+ws[i]/2, 0, 0, [0.4,2.1,4.0,5.3][k%4]); x += ws[i]+gap
    return W, max(hs[i] for i in ids)
SOIL = flat((0.045,0.033,0.026), 0.95, 900); BACK = flat((0.05,0.10,0.12))
GLOW = flat((0,0,0)); _b = next(n for n in GLOW.node_tree.nodes if n.type=='BSDF_PRINCIPLED'); _b.inputs['Emission Color'].default_value = (0.16,0.30,0.33,1); _b.inputs['Emission Strength'].default_value = 1.0
def stage(S, back=None): plane(S*30, (0,0,0), (0,0,0), SOIL); plane(S*30, (0,S*3.2,0), (math.pi/2,0,0), back or BACK)
for tag in SHOTS:
    reset(); R = (960,720)
    if tag in ('front','back'):
        W, H = row([0,1,2,3] if tag=='front' else [4,5,6,7]); S = max(W/1.33, H)*1.10; stage(S, GLOW if tag=='back' else None); tilt = 0.75 if habit=='carpet' else 0.42 if NAME in ('plant_java','plant_crown') else 0.12 if H>W*0.3 else 0.35; at = (0,0,0 if habit=='carpet' else max(hs)*0.35 if NAME in ('plant_java','plant_crown') else H*0.48); dist = S*2.6; cam = (0,-dist*math.cos(tilt),at[2]+dist*math.sin(tilt))
        if tag=='front': world((0.30,0.38,0.42),0.6); light((-S*1.0,-S*1.5,S*2.6),at,S*1.0,130*S*S)
        else: world((0.20,0.30,0.34),0.45); light((S*0.25,S*1.0,S*2.4),at,S*0.9,150*S*S)
        shoot(tag, cam, at, 36*2.6/1.35*0.98, R)
    elif tag=='mass':
        sp = sum(INFO['spacing_m'])/2; n = 11 if habit in ('stem','carpet') else 8 if habit=='clump' else 7 if NAME!='plant_crown' else 4; S = sp*n; stage(S*1.4)
        for a in range(n+2):
            for b in range(n):
                x, y = (a-(n+1)/2+(b%2)*0.5+rnd.uniform(-.34,.34))*sp, (b-(n-1)/2+rnd.uniform(-.34,.34))*sp; q = 1-0.28*((x/(S*0.6))**2+(y/(S*0.6))**2); dome = habit in ('stem','clump')
                if x*x/(S*.62)**2+y*y/(S*.52)**2>1: continue
                i = rnd.randrange(len(SRC))
                if dome: tgt = Hm*0.80*q; i = min(rnd.sample(range(len(SRC)),3), key=lambda k:abs(hs[k]-tgt)); s = min(max(tgt/hs[i],0.82),1.15)*rnd.uniform(0.94,1.06)
                else: s = rnd.uniform(0.85,1.12)
                put(i, x, y, -INFO['sink_m']*0.8, rnd.uniform(0,6.3), s, (rnd.gauss(0,.05),rnd.gauss(0,.05)))
        Hh = Hm*(0.8 if habit!='carpet' else 1); V = max(S*0.80, Hh*1.15); at = (0,0,Hh*0.42); d = V*2.5; el = 0.55 if habit=='carpet' else 0.16; world((0.22,0.32,0.36),0.4); light((-V*.3,-V*.6,V*2.6),at,V*0.9,90*V*V,(1,.98,.94)); light((V*1.2,V*1.2,V*1.8),at,V*0.5,30*V*V)
        shoot(tag, (d*0.12,-d*math.cos(el),at[2]+d*math.sin(el)), at, 36*2.5/1.2*0.92, R, 0)
    elif tag in ('macro','glow'):
        i = INFO['macro'] if 'macro' in INFO else 1; H = hs[i]; stage(max(H,ws[i])*1.5); put(i, 0, 0, 0, 0.8); put((i+3)%8, -ws[i]*.7, ws[i]*.5, 0, 2.2); z = H*(0.45 if NAME in ('plant_java','plant_crown') else 0.86 if habit in ('stem','clump') else 0.62); w = max(0.035, min(ws[i],H)*0.55); q = [SRC[i].matrix_world@v.co for v in SRC[i].data.vertices]; q = [v for v in q if z-w*.3<v.z<z+w*.3] or q; m = sum(q,Vector())/len(q); m = Matrix.Rotation(0.8,4,'Z')@m; at = (m.x,m.y,z); d = w*3.2
        if tag=='glow':                                                        # 透光近景：强光在叶后上方，镜头压低仰看叶背
            low = -0.12 if habit in ('stem','clump') or NAME=='plant_vallis' else 0.30; world((0.20,0.30,0.34),0.12); light((at[0]+w*.4,at[1]+w*3.2,z+w*4.6),at,w*1.5,520*w*w); shoot(tag, (at[0]-d*0.15,at[1]-d*0.97,max(0.012,z+d*low)), at, 36*3.2/1.15, R, 22); continue
        world((0.25,0.34,0.38),0.5); light((-w*1.5,-w*2.5,w*5),at,w*1.8,260*w*w); light((w*2,w*3,w*4),at,w*1.4,200*w*w); shoot(tag, (at[0]+d*0.35,at[1]-d*0.86,z+d*0.36), at, 36*3.2/1.15, R, 22)
