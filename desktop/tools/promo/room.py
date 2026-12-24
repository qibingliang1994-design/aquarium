"""《一粒光》第三场，那片海原来在屏幕里：blender -b --factory-startup -P tools/promo/room.py -- 屏幕画面目录 输出目录 [--at 0,2,5] [--span 起,止] [--spp 256] [--half]
屏幕里放池塘横幅画面（0000.png 起，30 格每秒）。第 0 格镜头正对屏幕，屏幕高恰好等于画面高，所以能和上一场的竖幅画面对上；
之后一路往后退，露出边框、桌面、键盘、鼠标、一杯水和空椅子。单位是米，屏幕中心在原点上方 1.05 米，镜头朝 +Y。"""
import argparse
import math
import random
import sys
from pathlib import Path
import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[3]
ART = ROOT/'desktop/public/assets'
FPS, FRAMES, OFF = 30, 177, 117                                       # OFF：第几格点下鼠标，光灭；与池塘分镜的 off 对应
W, H, EYE, TOP = .598, .336, 1.05, .74                                 # 二十七寸屏的宽高、屏幕中心高、桌面高
FOV = math.radians(30)
rnd = random.Random(4)

ap = argparse.ArgumentParser()
ap.add_argument('screen')
ap.add_argument('out')
ap.add_argument('--at')
ap.add_argument('--span')
ap.add_argument('--spp',type=int,default=256)
ap.add_argument('--half',action='store_true')
arg = ap.parse_args(sys.argv[sys.argv.index('--')+1:])

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


# —— 材质 ——
def mat(name, color=(.02,.02,.02), rough=.5, metal=0, spec=.5, **more):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*color,1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Specular IOR Level'].default_value = spec
    for k,v in more.items():
        b.inputs[k.replace('_',' ')].default_value = v
    return m, m.node_tree, b


def photo(name, folder, scale, tint=(1,1,1), rough=None, bump=.4, turn=0):
    """贴实拍材质：颜色、法线、粗糙度；坐标用物体的米"""
    m, t, b = mat(name)
    N, L = t.nodes, t.links
    at, mp = N.new('ShaderNodeTexCoord'), N.new('ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (scale,)*3
    mp.inputs['Rotation'].default_value = (0,0,turn)
    L.new(at.outputs['Object'],mp.inputs['Vector'])

    def tex(stem, raw):
        f = next(p for p in (ART/'textures'/folder).iterdir() if p.stem.startswith(stem))
        n = N.new('ShaderNodeTexImage')
        n.image = bpy.data.images.load(str(f))
        n.projection, n.projection_blend = 'BOX', .1
        if raw:
            n.image.colorspace_settings.name = 'Non-Color'
        L.new(mp.outputs['Vector'],n.inputs['Vector'])
        return n
    mix = N.new('ShaderNodeVectorMath')
    mix.operation = 'MULTIPLY'
    mix.inputs[1].default_value = tint
    L.new(tex('alb',False).outputs['Color'],mix.inputs[0])
    L.new(mix.outputs[0],b.inputs['Base Color'])
    nm = N.new('ShaderNodeNormalMap')
    nm.inputs['Strength'].default_value = bump
    L.new(tex('nor',True).outputs['Color'],nm.inputs['Color'])
    L.new(nm.outputs['Normal'],b.inputs['Normal'])
    if rough is not None:
        b.inputs['Roughness'].default_value = rough
    return m


# —— 形体 ——
def add(name, me, m, at=(0,0,0), rot=(0,0,0), bevel=0, seg=3, smooth=True):
    o = bpy.data.objects.new(name,me)
    scene.collection.objects.link(o)
    o.location, o.rotation_euler = at, rot
    if m:
        me.materials.append(m)
    if bevel:
        k = o.modifiers.new('倒角','BEVEL')
        k.width, k.segments, k.limit_method = bevel, seg, 'ANGLE'
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
        if bevel:
            o.modifiers.new('法线','WEIGHTED_NORMAL')
    return o


def box(name, size, m, at, rot=(0,0,0), bevel=.002, taper=1):
    x, y, z = (s/2 for s in size)
    v = [(sx*x*(taper if sz>0 else 1),sy*y*(taper if sz>0 else 1),sz*z) for sz in (-1,1) for sy in (-1,1) for sx in (-1,1)]
    f = [(0,2,3,1),(4,5,7,6),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(v,[],f)
    return add(name,me,m,at,rot,bevel)


def lathe(name, line, m, at, n=96, rot=(0,0,0)):
    """旋转体：line 是 (半径, 高) 的折线，半径 0 收口"""
    v, f = [], []
    for r,z in line:
        v += [(r*math.cos(2*math.pi*k/n),r*math.sin(2*math.pi*k/n),z) for k in range(n)]
    for i in range(len(line)-1):
        f += [(i*n+k,i*n+(k+1)%n,(i+1)*n+(k+1)%n,(i+1)*n+k) for k in range(n)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(v,[],f)
    me.validate()
    me.update()
    return add(name,me,m,at,rot)


def tube(name, pts, r, m):
    c = bpy.data.curves.new(name,'CURVE')
    c.dimensions, c.bevel_depth, c.bevel_resolution, c.resolution_u = '3D', r, 6, 24
    s = c.splines.new('BEZIER')
    s.bezier_points.add(len(pts)-1)
    for b,p in zip(s.bezier_points,pts):
        b.co, b.handle_left_type, b.handle_right_type = p, 'AUTO', 'AUTO'
    c.materials.append(m)
    o = bpy.data.objects.new(name,c)
    scene.collection.objects.link(o)
    return o


# —— 屏幕 ——
def screen():
    m = bpy.data.materials.new('屏幕')
    m.use_nodes = True
    t = m.node_tree
    N, L = t.nodes, t.links
    N.clear()
    out, img, e, lp = (N.new('ShaderNode'+k) for k in ('OutputMaterial','TexImage','Emission','LightPath'))
    img.image = bpy.data.images.load(str(Path(arg.screen).resolve()/'0000.png'))
    img.image.source = 'SEQUENCE'
    u = img.image_user
    u.frame_duration, u.frame_start, u.frame_offset, u.use_auto_refresh = FRAMES, 0, -1, True
    img.interpolation, img.extension = 'Cubic', 'EXTEND'
    # 镜头直接看到的画面照原样，才能和上一场无缝；照到桌上的光放大，暗房里屏幕本来就比画面里显得亮
    v = N.new('ShaderNodeMix')
    v.data_type = 'FLOAT'
    v.inputs[2].default_value = 30
    v.inputs[3].default_value = 1
    see = N.new('ShaderNodeMath')
    see.operation = 'MAXIMUM'
    L.new(lp.outputs['Is Camera Ray'],see.inputs[0])
    L.new(lp.outputs['Is Transmission Ray'],see.inputs[1])
    L.new(see.outputs[0],v.inputs[0])
    L.new(img.outputs['Color'],e.inputs['Color'])
    L.new(v.outputs[0],e.inputs['Strength'])
    # 只有正面发光
    geo, dark, mix = N.new('ShaderNodeNewGeometry'), N.new('ShaderNodeBsdfDiffuse'), N.new('ShaderNodeMixShader')
    dark.inputs[0].default_value = (0,0,0,1)
    L.new(geo.outputs['Backfacing'],mix.inputs[0])
    L.new(e.outputs[0],mix.inputs[1])
    L.new(dark.outputs[0],mix.inputs[2])
    L.new(mix.outputs[0],out.inputs[0])
    me = bpy.data.meshes.new('屏幕')
    me.from_pydata([(-W/2,0,-H/2),(W/2,0,-H/2),(W/2,0,H/2),(-W/2,0,H/2)],[],[(0,1,2,3)])
    uv = me.uv_layers.new()
    for k,c in enumerate([(0,0),(1,0),(1,1),(0,1)]):
        uv.data[k].uv = c
    add('屏幕',me,m,(0,0,EYE),smooth=False)

    shell = mat('机身',(.012,.012,.013),.42)[0]
    e, lip = .0065, .0022                                                # 边框宽、比屏幕凸出多少
    for n,s,at in (('上',(W+2*e,.012,e),(0,.006-lip,H/2+e/2)),('下',(W+2*e,.012,.013),(0,.006-lip,-H/2-.0065)),
                   ('左',(e,.012,H),(-W/2-e/2,.006-lip,0)),('右',(e,.012,H),(W/2+e/2,.006-lip,0))):
        box('边框'+n,s,shell,(at[0],at[1],EYE+at[2]),bevel=.0009)
    box('后壳',(W+.010,.026,H+.016),shell,(0,.0235,EYE-.003),bevel=.008)
    box('颈',(.062,.018,.30),mat('支架',(.05,.05,.054),.32,1)[0],(0,.055,TOP+.155),(math.radians(-3),0,0),bevel=.004)
    box('底座',(.235,.185,.009),bpy.data.materials['支架'],(0,.03,TOP+.0045),bevel=.0035)


# —— 桌面上的东西 ——
def keyboard(at, turn):
    root = bpy.data.objects.new('键盘',None)
    scene.collection.objects.link(root)
    root.location, root.rotation_euler = at, (math.radians(4),0,turn)
    case = box('键盘壳',(.323,.128,.017),mat('键盘壳',(.018,.018,.02),.38)[0],(0,0,.0085),bevel=.004)
    cap = [mat('键帽深',(.030,.031,.035),.55)[0],mat('键帽灰',(.075,.077,.084),.55)[0],mat('键帽暖',(.62,.25,.07),.55)[0]]
    p, objs = .01905, [case]
    rows = [[1]*15+[1],[1]*13+[2,1],[1.5]+[1]*12+[1.5,1],[1.75]+[1]*11+[2.25,1],[2.25]+[1]*10+[1.75,1,1],[1.25,1.25,1.25,6.25,1,1,1,1,1,1]]
    for r,row in enumerate(rows):
        x = -p*8
        for k,w in enumerate(row):
            m = cap[2] if (r,k)==(0,0) else cap[1] if w>1 and w<6 or k>=len(row)-1 or r==5 and w<6 else cap[0]
            objs.append(box('键',(p*w-.0012,p-.0012,.0085),m,(x+p*w/2,p*(2.5-r)-.001,.0205+.0012*abs(r-3)*.6),(math.radians((r-3)*-2.2),0,0),bevel=.0014,taper=.80))
            x += p*w
    for o in objs:
        o.parent = root


def mouse(at, turn):
    """压扁的半椭球，前低后高；中缝和滚轮"""
    n, k, v, f = 48, 20, [], []
    for i in range(k+1):
        a = math.pi/2*i/k
        for j in range(n):
            b = 2*math.pi*j/n
            c, s = math.cos(b), math.sin(b)
            q = (abs(c)**2.6+abs(s)**2.6)**(-1/2.6)
            r = math.cos(a)**.55
            x, y = .031*q*c*r, .058*q*s*r
            x *= 1-.10*math.cos(2*math.pi*(y+.02)/.13)
            v.append((x,y,.037*math.sin(a)**.8*(1-.16*((y+.012)/.05)**2)))
    for i in range(k):
        f += [(i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j) for j in range(n)]
    me = bpy.data.meshes.new('鼠标')
    me.from_pydata(v,[],f)
    m = mat('鼠标',(.035,.035,.038),.36)[0]
    o = add('鼠标',me,m,at,(0,0,turn))
    gap = mat('缝',(.002,.002,.002),.8)[0]
    for name,size,p in (('中缝',(.0011,.050,.02),(0,.034,.0255)),('横缝',(.05,.0010,.02),(0,.006,.0300))):
        box(name,size,gap,p,bevel=0).parent = o
    w = lathe('滚轮',[(0,-.0035),(.0105,-.0035),(.0115,-.002),(.0115,.002),(.0105,.0035),(0,.0035)],mat('滚轮',(.02,.02,.02),.7)[0],(0,.034,.0275),48,(0,math.pi/2,0))
    w.parent = o


def water(at):
    """整个房间里唯一的水"""
    glass = mat('玻璃',(1,1,1),0,Transmission_Weight=1,IOR=1.47)[0]
    wet = mat('水',(1,1,1),0,Transmission_Weight=1,IOR=1.333)[0]
    lathe('杯子',[(0,0),(.031,0),(.0325,.0015),(.0365,.118),(.0360,.1195),(.0350,.118),(.0312,.010),(.029,.0075),(0,.0070)],glass,at)
    lathe('水',[(0,.0071),(.0291,.0076),(.0313,.010),(.03405,.0860),(.03375,.0850),(.0325,.0846),(0,.0846)],wet,at)


def fern(at):
    pot = mat('陶盆',(.16,.13,.11),.6)[0]
    lathe('花盆',[(0,0),(.040,0),(.043,.003),(.055,.082),(.055,.088),(.051,.088),(.049,.074),(0,.074)],pot,at)
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(ART/'models/fern_02/fern_02.gltf'))
    new = [o for o in bpy.data.objects if o not in before]
    keep = next(o for o in new if o.type=='MESH' and o.name.startswith('fern_02_b'))
    for o in new:
        if o is not keep:
            bpy.data.objects.remove(o)
    keep.parent = None
    keep.matrix_world = Matrix.Translation(Vector(at)+Vector((0,0,.070))) @ Matrix.Rotation(.7,4,'Z') @ Matrix.Scale(.40,4) @ Matrix.Rotation(math.pi/2,4,'X')
    m, t, b = mat('蕨叶',rough=.5,Subsurface_Weight=.15,Subsurface_Scale=.004)       # 自带材质的金属度、粗糙度通道与 Blender 读法不同，换成自己的
    n = t.nodes.new('ShaderNodeTexImage')
    n.image = bpy.data.images.load(str(ART/'models/fern_02/alb.webp'))
    t.links.new(n.outputs['Color'],b.inputs['Base Color'])
    t.links.new(n.outputs['Alpha'],b.inputs['Alpha'])
    keep.data.materials.clear()
    keep.data.materials.append(m)


def lamp(at):
    m = mat('灯臂',(.022,.022,.024),.35,.6)[0]
    x, y, z = at
    lathe('灯座',[(0,0),(.075,0),(.078,.004),(.078,.014),(.074,.018),(0,.018)],m,at)
    a, b = (x+.03,y+.03,z+.36), (x-.085,y-.02,z+.60)
    tube('下臂',[(x,y,z+.015),a],.0055,m)
    tube('上臂',[a,b],.0055,m)
    lathe('灯罩',[(.0,.045),(.022,.045),(.026,.035),(.062,-.050),(.064,-.052),(.060,-.050),(.022,.030),(0,.034)],m,b,72,(math.radians(14),math.radians(20),0))


def books(at, turn):
    z = at[2]
    for w,d,h,c in ((.215,.150,.024,(.05,.08,.10)),(.200,.140,.018,(.16,.05,.03)),):
        t = turn+rnd.uniform(-.12,.12)
        box('书皮',(w,d,h),mat('书皮',c,.6)[0],(at[0],at[1],z+h/2),(0,0,t),bevel=.0012)
        box('书页',(w-.006,d+.0006,h-.005),mat('书页',(.55,.50,.42),.9)[0],(at[0]+.004*math.cos(t),at[1]+.004*math.sin(t),z+h/2),(0,0,t),bevel=0)
        z += h
    return z


def chair(at, turn):
    """前景里的空椅子：靠背一块软垫，虚掉以后只剩一道边"""
    m, t, b = mat('椅背',(.020,.021,.024),.85)
    b.inputs['Sheen Weight'].default_value = .35
    n, v, f = 24, [], []
    me = bpy.data.meshes.new('椅背')
    for s in (-1,1):
        for i in range(n+1):
            for j in range(n+1):
                x, z = (i/n-.5)*.46, (j/n-.5)*.50
                q = 1-abs(2*i/n-1)**4
                p = 1-abs(2*j/n-1)**4
                v.append((x*(.93+.07*p),.55*x*x+s*.032*math.sqrt(max(q*p,0)),z*(.94+.06*q)))
    k = n+1
    for s in range(2):
        for i in range(n):
            for j in range(n):
                a = s*k*k+i*k+j
                f.append((a,a+k,a+k+1,a+1) if s==0 else (a,a+1,a+k+1,a+k))
    me.from_pydata(v,[],f)
    add('椅背',me,m,at,(math.radians(8),0,turn))


# —— 房间 ——
def room():
    wood = photo('胡桃木','wood_walnut',1.1,(.55,.50,.48),.36,.5)
    wall = photo('墙','painted_plaster_wall',.9,(.42,.47,.56),.9,.6)
    box('桌面',(1.7,.86,.032),wood,(0,-.145,TOP-.016),bevel=.004)
    felt, t, b = mat('桌垫',(.020,.022,.026),.92)
    b.inputs['Sheen Weight'].default_value = .25
    box('桌垫',(.80,.33,.003),felt,(.02,-.345,TOP+.0015),bevel=.001)
    me = bpy.data.meshes.new('墙')
    me.from_pydata([(-3,.36,-.2),(3,.36,-.2),(3,.36,3),(-3,.36,3)],[],[(0,1,2,3)])
    add('墙',me,wall,smooth=False)
    keyboard((-.045,-.335,TOP+.003),.02)
    mouse((.232,-.330,TOP+.003),-.10)
    water((-.262,-.150,TOP))
    fern((-.350,.090,books((-.345,.100,TOP),.10)))
    lamp((.420,.170,TOP))
    tube('线',[(.03,.075,TOP+.10),(.10,.16,TOP+.012),(.24,.20,TOP+.005),(.40,.30,TOP+.004)],.0026,bpy.data.materials['机身'])
    chair((-.185,-1.12,.640),.16)
    box('背板',(1.7,.02,.74),mat('背板',(.012,.010,.009),.7)[0],(0,.30,.35),bevel=0)

    # 左边窗户：百叶把月光切成一条条，落在屏幕后面的墙上
    slat = mat('百叶',(.02,.02,.02),.9)[0]
    x0 = -1.9
    for z in [.7+.048*i for i in range(40)]:
        box('百叶',(.045,1.3,.002),slat,(x0,-1.15,z),(0,math.radians(26),0),bevel=0)
    for size,at in (((.02,6,.9),(x0,-1.15,.25)),((.02,6,2),(x0,-1.15,3.6)),((.02,4,6),(x0,-3.8,1)),((.02,4,6),(x0,1.5,1)),((.05,.035,3),(x0,-1.15,1.6))):
        box('窗框',size,slat,at,bevel=0)
    sun = bpy.data.lights.new('月光','SUN')
    sun.energy, sun.angle, sun.color = 1.25, math.radians(.9), (.36,.56,1)
    o = bpy.data.objects.new('月光',sun)
    scene.collection.objects.link(o)
    o.rotation_euler = Vector((1.9,1.51,-.30)).to_track_quat('-Z','Y').to_euler()

    # 屏幕上那粒光照进房间的部分，点鼠标时跟着灭
    a = bpy.data.lights.new('那粒光','AREA')
    a.shape, a.size, a.color = 'DISK', .05, (1,.60,.27)
    o = bpy.data.objects.new('那粒光',a)
    scene.collection.objects.link(o)
    o.location, o.rotation_euler = (0,-.004,EYE), (-math.pi/2,0,0)
    o.visible_camera = False
    for f,p in ((OFF,1.5),(OFF+5,.10),(OFF+10,0)):
        a.energy = p
        a.keyframe_insert('energy',frame=f)
    a.energy = 1.5
    a.keyframe_insert('energy',frame=0)

    w = bpy.data.worlds.new('夜')
    w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type=='BACKGROUND')
    bg.inputs[0].default_value, bg.inputs[1].default_value = (.20,.34,.70,1), .022
    scene.world = w


# —— 镜头 ——
def spline(keys):
    """与 cine.py 相同的自然样条，两端速度为零；Blender 自带的 Python 里有 numpy"""
    import numpy as np
    t, v = np.array([k[0] for k in keys],float), np.array([k[1] for k in keys],float)
    n, h = len(t), np.diff(t)
    A, b = np.eye(n), np.zeros(n)
    A[0,0], A[0,1], A[-1,-1], A[-1,-2] = 2*h[0], h[0], 2*h[-1], h[-1]
    b[0], b[-1] = 6*(v[1]-v[0])/h[0], -6*(v[-1]-v[-2])/h[-1]
    for i in range(1,n-1):
        A[i,i-1:i+2] = h[i-1], 2*(h[i-1]+h[i]), h[i]
        b[i] = 6*((v[i+1]-v[i])/h[i]-(v[i]-v[i-1])/h[i-1])
    m = np.linalg.solve(A,b)

    def at(x):
        x = min(max(x,t[0]),t[-1])
        i = min(int(np.searchsorted(t,x,'right'))-1,n-2)
        p, q = t[i+1]-x, x-t[i]
        return float((m[i]*p**3+m[i+1]*q**3)/(6*h[i])+(v[i]/h[i]-m[i]*h[i]/6)*p+(v[i+1]/h[i]-m[i+1]*h[i]/6)*q)
    return at


def camera():
    near = H/2/math.tan(FOV/2)
    c = bpy.data.cameras.new('镜头')
    c.sensor_fit, c.sensor_height, c.angle = 'VERTICAL', 36, FOV
    c.dof.use_dof = True
    c.dof.aperture_fstop, c.dof.aperture_blades = 1.6, 0
    o = bpy.data.objects.new('镜头',c)
    scene.collection.objects.link(o)
    scene.camera = o
    # 距离按对数走，退的速度看着才匀
    far = spline([(0,math.log(near)),(1.1,math.log(near*1.42)),(2.2,math.log(1.72)),(3.3,math.log(2.42)),(5.9,math.log(2.62))])
    up = spline([(0,0),(1.1,.01),(3.3,.12),(5.9,.15)])
    side = spline([(0,0),(1.1,.0),(3.3,.05),(5.9,.02)])
    drop = spline([(0,0),(1.1,-.004),(3.3,-.085),(5.9,-.100)])           # 看向屏幕中心以下多少，屏幕落在画面上半截
    for f in range(-1,FRAMES+1):
        s = max(f,0)/FPS
        k = min(1,s/1.5)
        q = min(1,max(0,(f-OFF+6)/(FRAMES-OFF+8)))                          # 点击之后慢慢推回去，看清光原来的位置是个鼠标箭头
        q = q*q*(3-2*q)
        P = Vector((side(s)+k*.004*math.sin(s*1.7),-math.exp(far(s)-.27*q),EYE+up(s)*(1-.55*q)+k*.004*math.sin(s*1.27+.6)))
        T = Vector((side(s)*.35+k*.003*math.sin(s*1.13+2),0,EYE+drop(s)*(1-.35*q)))
        o.location = P
        o.rotation_mode = 'QUATERNION'
        o.rotation_quaternion = (T-P).to_track_quat('-Z','Y')
        c.dof.focus_distance = max(.3,-P.y)
        o.keyframe_insert('location',frame=f)
        o.keyframe_insert('rotation_quaternion',frame=f)
        c.dof.keyframe_insert('focus_distance',frame=f)


def setup():
    r, y = scene.render, None
    r.engine = 'CYCLES'
    y = scene.cycles
    pref = bpy.context.preferences.addons['cycles'].preferences
    pref.compute_device_type = 'OPTIX'
    pref.get_devices()
    for d in pref.devices:
        d.use = d.type=='OPTIX'
    y.device = 'GPU'
    y.samples, y.use_adaptive_sampling, y.adaptive_threshold = arg.spp, True, .015
    y.use_denoising, y.denoiser, y.denoising_input_passes = True, 'OPENIMAGEDENOISE', 'RGB_ALBEDO_NORMAL'
    y.denoising_use_gpu = True
    y.max_bounces, y.diffuse_bounces, y.glossy_bounces, y.transmission_bounces = 12, 3, 4, 10
    y.sample_clamp_indirect, y.blur_glossy = 4, .6
    y.caustics_refractive, y.caustics_reflective = True, False
    r.resolution_x, r.resolution_y, r.resolution_percentage = 1080, 1920, 50 if arg.half else 100
    r.use_motion_blur, r.motion_blur_shutter = True, .5
    r.use_persistent_data = True
    r.fps, scene.frame_start, scene.frame_end = FPS, 0, FRAMES-1
    scene.view_settings.view_transform, scene.view_settings.look = 'Standard', 'None'
    r.image_settings.file_format, r.image_settings.color_depth, r.image_settings.compression = 'PNG', '16', 15


screen()
room()
camera()
setup()
out = Path(arg.out).resolve()
out.mkdir(parents=True,exist_ok=True)
if arg.at:
    todo = [round(float(x)*FPS) for x in arg.at.split(',')]
else:
    lo, hi = map(int,arg.span.split(',')) if arg.span else (0,FRAMES)
    todo = range(lo,hi)
for f in todo:
    scene.frame_set(f)
    scene.render.filepath = str(out/f'{f:04d}.png')
    bpy.ops.render.render(write_still=True)
    print('格',f,flush=True)
