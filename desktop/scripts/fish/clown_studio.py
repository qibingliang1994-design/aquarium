"""Blender 5.3 后台建模。先运行 clown_maps.py，再 blender -b --factory-startup -P clown_studio.py -- 输出.blend。
控制笼坐标为全长单位，+X 吻端，+Z 背。保留细分、下颌和鳃盖形态键。运行时打包到独立目录。
"""
import sys
from math import sin, cos, pi, atan2, exp
from pathlib import Path
import numpy as np

sys.path.insert(0,str(Path(__file__).resolve().parent))
import studio_mesh
import orbit
from eyemap import pear

dst = Path(__file__).resolve().parents[2]/'public/assets/models/studio/fish_clown'
source = Path(sys.argv[sys.argv.index('--')+1]).resolve()
if source.exists():
    raise FileExistsError(source)
scene,skin,glass = studio_mesh.setup(dst,'Ocellaris')
parts = []


def root_socket(pts, faces, side, n, first, last, rings):
    """借用躯干的四边面边界向外挤出胸鳍或腹鳍的肌鞘，边缘与鱼皮共点。"""
    def at(i,j):
        return i*n+(side*j)%n

    for j in range(first,last):
        cell = {at(i,k) for i in (6,7) for k in (j,j+1)}
        faces.pop(next(k for k,f in enumerate(faces) if set(f)==cell))
    rim = [at(6,j) for j in range(first,last+1)]+[at(7,j) for j in range(last,first-1,-1)]
    uv = np.array([pts[k][1] for k in rim])
    if side<0: uv[uv[:,1]>752,1] -= 1440
    for size,positions in rings:
        inner = []
        for k,(x,y,z) in enumerate(positions):
            inner.append(len(pts))
            pts.append(((x,side*y,z),uv.mean(axis=0)*(1-size)+uv[k]*size,(0,0,0,1,0,0,0,0)))
        faces.extend([[rim[k-1],rim[k],inner[k],inner[k-1]] for k in range(len(rim))])
        rim = inner
    if first==4:
        # 四对顶点沿鳍根合拢成窄脊，避免整块圆盘封住鳍条。
        for j in range(3):
            faces.append([rim[j],rim[j+1],rim[6-j],rim[7-j]])
    else:
        faces.append(rim)


def cheek(pts, faces, side, n):
    """沿颊面原边界折入鳃腔，再卷回游离缘。上、下铰点不跟随开合。"""
    def at(i,j):
        return i*n+(side*j)%n

    for j in range(2,8):
        cell = {at(i,k) for i in (7,8) for k in (j,j+1)}
        faces.pop(next(k for k,f in enumerate(faces) if set(f)==cell))
    rim = [at(7,j) for j in range(2,9)]
    for t,dx,lift,breathe,dark in [(.24,0,0,0,0),(.35,.014,-.004,0,.22),
                                   (.41,.022,-.008,0,1),(.48,.015,-.003,.42,.92),
                                   (.56,-.006,.003,.95,.30),(.64,-.009,.007,1,.05),
                                   (.77,-.004,.006,.43,0),(1,0,0,0,0)]:
        row = []
        for j in range(2,9):
            a,b = at(7,j),at(8,j)
            if t==1 or j in (2,8):
                row.append(b if t==1 else a)
                continue
            p,q = pts[a],pts[b]
            co = np.array(p[0])*(1-t)+np.array(q[0])*t
            w = sin(pi*(j-2)/6)**.72
            co[0] += w*(dx+.022*(1-w))
            co[1] += side*w*lift*(1+.38*max(0,j-5))
            uv = np.array(p[1])*(1-t)+np.array(q[1])*t
            row.append(len(pts))
            pts.append((co,uv,(0,1.28*breathe*w,0,1-2*dark*w,dark*w,0,0,0)))
        for k in range(1,len(row)):
            faces.append(list(dict.fromkeys((rim[k-1],rim[k],row[k],row[k-1]))))
        rim = row


def grid(name, rows, part=0, pivot=(0,0,0), loop=False, cap=False, levels=2, flip=False):
    """每点记录位置、图集、下颌、鳃盖、鳍条权重、眼内坐标。UV 在逐面拐角上解开腹线。"""
    pts = [p for row in rows for p in row]
    n = len(rows[0])
    faces = []
    for j in range(len(rows)-1):
        for i in range(n if loop else n-1):
            if name.startswith('Body') and 9<=j<13 and (1<=i<5 or 15<=i<19):
                continue
            a,b = j*n+i,j*n+(i+1)%n
            faces.append([a,b,b+n,a+n])
    if cap:
        # 尾柄末端按相同高度将两侧逐列合拢，避免大多边形细分后出现球状极点。
        for j in range(n//2):
            faces.append(list(dict.fromkeys((j,j+1,(-j-1)%n,(-j)%n))))
        faces.append(list(range(len(pts)-n,len(pts))))
    if name.startswith('Body'):
        # 直接在颅骨的 4×4 开口中布置同心环线，眶缘与颊面共享顶点。
        for side in (-1,1):
            cheek(pts,faces,side,n)
            # 胸鳍基座上端略向前，下端向腹侧收。肌鞘与鳍条的转轴平行。
            rings = []
            for x,y,w,h,k in [(.177,.078,.034,.056,.78),(.185,.082,.023,.043,.50),
                              (.178,.085,.015,.035,.35),(.168,.086,.006,.026,.21)]:
                rings.append((k,[(x+w*cos(a)+.009*sin(a),y-.004*sin(a)**2+.002*cos(a),-.028+h*sin(a))
                                for a in (np.arange(8)+2.5)*pi/4]))
            root_socket(pts,faces,side,n,4,7,rings)
            rings = []
            for w,h,z,k in [(.040,.023,-.149,.81),(.032,.010,-.159,.57),(.022,.004,-.165,.29)]:
                rings.append((k,[(.178+w*cos(a),.032+h*sin(a),z+.009*sin(a)+.005*cos(a))
                                for a in (np.arange(6)+2)*pi/3]))
            root_socket(pts,faces,side,n,8,10,rings)
            border = [(i,1) for i in range(9,13)]+[(13,j) for j in range(1,5)]
            border += [(i,5) for i in range(13,9,-1)]+[(9,j) for j in range(5,1,-1)]
            outer = [i*n+(side*j)%n for i,j in border]
            # 皮肤沿颅面收到眼睑，只在最后一小段折成薄唇，眶底是虹膜后的浅封底（构型见 orbit.py）。
            # 图集坐标取各点在体表的真实位置，鳞纹连续铺到眼睑，不再有按固定平面展开的斜切环。
            for ring in socket.skin([(pts[k][0][0],abs(pts[k][0][1]),pts[k][0][2]) for k in outer],side):
                inner = []
                for q,_ in ring:
                    inner.append(len(pts))
                    pts.append(body(q))
                for j in range(16):
                    faces.append([outer[j-1],outer[j],inner[j],inner[j-1]])
                outer = inner
            faces.append(inner)
            # 在吻背侧的一块四边面内收出鼻孔，孔底与唇腔分别封闭。
            rim = [13*n+(side*2)%n,13*n+(side*3)%n,14*n+(side*3)%n,14*n+(side*2)%n]
            faces.pop(next(i for i,f in enumerate(faces) if set(f)==set(rim)))
            p = np.array([pts[i][0] for i in rim])
            uv = np.array([pts[i][1] for i in rim])
            for size,depth in [(.70,0),(.39,.001),(.29,.0004),(.20,-.003),(.15,-.005)]:
                inner = []
                for k in range(4):
                    co = p.mean(axis=0)*(1-size)+p[k]*size
                    co[1] += side*depth
                    inner.append(len(pts))
                    pts.append((co,uv.mean(axis=0)*(1-size)+uv[k]*size,(0,0,0,-1 if depth<0 else 1,0,0,0,0)))
                faces.extend([[rim[k-1],rim[k],inner[k],inner[k-1]] for k in range(4)])
                rim = inner
            faces.append(rim)
        used = sorted(set(k for f in faces for k in f))
        index = {k:i for i,k in enumerate(used)}
        pts = [pts[k] for k in used]
        faces = [[index[k] for k in f] for f in faces]
    studio_mesh.grid(scene,skin,glass,parts,outline,name,pts,faces,n,part,pivot,cap,levels,flip)


def body(p,jaw=0,gill=0,tissue=1,slit=0):
    x,y,z = p
    return (p,(48+5000*(.5-x),752+720*atan2(y,z-.015)/pi),(jaw,gill,0,tissue,slit,0,0,0))


# 尾柄、背腹、额头、上下颌缘、唇沟、硬腭、口底逐环布线，口内折回至咽部封口。
# 每站为 x、半宽、背点、腹点、口角后撤量。两侧颊面在眼下转折。
# 背腹线按 species/clown.json 的原片描点反算（细分会收缩，笼略大于成形面），尾柄的下垂是原片姿态，已扣除。
# 半宽按同种俯视实拍的比例，最宽处在鳃盖附近，躯干最大体宽约 0.23 SL，取 FishShapes 实测 0.212–0.230 的上沿，鳃盖缘略高出一点。出处见 sources.json 的 measure.clown。
stations = [
    (-.293,.00032,.056,-.052,0),(-.273,.004,.061,-.058,0),(-.238,.018,.071,-.070,0),
    (-.185,.030,.082,-.089,0),(-.115,.043,.123,-.118,0),(-.014,.059,.170,-.151,0),
    (.135,.082,.206,-.172,0),(.225,.0905,.198,-.174,0),(.272,.0915,.177,-.166,0),
    (.318,.0875,.156,-.150,0),(.355,.0825,.138,-.135,0),(.387,.0775,.124,-.118,0),
    (.412,.0745,.111,-.103,0),(.446,.072,.093,-.080,.012),(.472,.0685,.067,-.050,.029),
    (.484,.0605,.049,-.029,.038),(.4875,.0515,.0385,-.0095,.043),(.4945,.0515,.0400,-.0130,.045),
    (.5015,.0475,.0330,-.0040,.047),(.5015,.0425,.0200,.0110,.047),(.496,.039,.0166,.0147,.046),
    (.476,.033,.023,.007,.028),(.448,.029,.031,-.005,.008),
    (.431,.019,.026,-.009,0),(.424,.012,.019,.001,0)]
outline = [(0,1),(.36,.94),(.67,.75),(.88,.53),(.98,.28),(1,.04),(.985,-.19),(.91,-.47),(.755,-.72),(.47,-.93),(0,-1)]
outline += [(-y,z) for y,z in outline[-2:0:-1]]
# 颅面：各站半宽、背线、腹线沿体轴连成光滑曲面，含颊部在眼后下方的那道浅收。眼眶各环逐点落在这张面上。
_x = [p[0] for p in stations[:14]]
wide,back,belly = [orbit.spline(_x,[p[k] for p in stations[:14]]) for k in (1,2,3)]
half = orbit.spline([b for a,b in outline[:11]],[a for a,b in outline[:11]])
def cheek_form(x,z):
    # 鳃盖前浅收一点，颊部在眼后下方鼓起，正面看脸的下半部最宽。
    return (1-.085*exp(-((x-.255)/.030)**2-(z/.081)**2))*(1+.07*exp(-((x-.36)/.075)**2-((z+.045)/.055)**2))
def skull(x,z):
    top,low = back(x),belly(x)
    b = max(-1,min(1,(2*z-top-low)/(top-low)))
    return max(0,half(b))*wide(x)*cheek_form(x,z)
EYE = (.381,.063,.0255)
socket = orbit.Socket(skull,*EYE)
EYE_SEG = 48
# 躯干控制笼细分两级（第 38 批三级，躯干 12.5 万面、全鱼 9.4 万面，礁缸 4K 三个机位超出 +0.8 ms）。
# 控制笼已有 25 站 × 20 点，两级后侧影与颊唇在常规特写下仍圆顺，全鱼约 4.2 万面，与另两种样板同一量级。
LEVELS = 2
DROP = (.009,.014,.018,.020,.020,.020,.019,.020,.014,.006,.002)
rows = []
for i,(x,w,top,low,sweep) in enumerate(stations):
    row = []
    for j,(a,b) in enumerate(outline):
        z = (top+low+b*(top-low))*.5
        y = a*w
        if i<3:
            # 尾柄沿中轴渐伸入尾膜，两肩收短，避免垂直闸切。
            # 侧看收成外凸的圆弧（按高度取抛物线），厚度同步收薄成贴着鳍基的肉楔，不留平直的袜口。
            x0 = x-(.040,.021,.007)[i]*(1-b*b)
            y *= (.5,.7,.9)[i]
        else:
            x0 = x
        if 7<=i<=13:
            y *= cheek_form(x,z)
        # 嘴角比唇中低，从侧面看嘴缝向后下方斜。
        if i>=14: z -= DROP[i-14]*a*a
        # 口底在铰点前渐入下颌权重。咽部留在颅骨上，最大张口时不反折。
        jaw = max(0,min(1,(x-sweep*a*a-.455)/.028))*max(0,min(1,.10-1.9*b))
        # 口角的环线折回口内，UV 仍按环上弧长展开，避免在唇缘跨越腹缝。
        pt,uv,weights = body((x0-sweep*a*a,y,z),jaw,tissue=-1 if i>=20 else 1)
        # 嘴唇回折后仍沿环序单调展开。咽部只用暗腔材质。
        u = 48+5000*(.5-x) if i<3 else uv[0] if i<14 else (202,161,143,126,94,70,53,42,32,23,14)[i-14]
        row.append((pt,(u,752+(j if j<=10 else j-20)*72),weights))
    rows.append(row)
grid('Body and buccal cavity',rows,loop=True,cap=True,levels=LEVELS)

for side in (-1,1):
    # 软组织眼眶、内凹瞳孔与虹膜、独立角膜。眼中心朝吻端略偏。
    # 虹膜略收在薄唇后面，角膜是连续曲率的穹顶，与眼睑同随颅面的弧度。瞳孔朝吻端略尖，不与虹膜同心。
    pivot = socket.at(0,0,0,side)
    for title,rings in [('Iris',orbit.IRIS),('Cornea',orbit.cornea())]:
        rows = []
        for r,depth in rings:
            row = []
            for j in range(EYE_SEG):
                a = 2*pi*j/EYE_SEG
                k = r*pear(cos(a),sin(a),r) if title=='Iris' else r
                u,v = k*cos(a),k*sin(a)
                row.append((socket.at(u,v,depth,side),(3808+228.57*u,1776-228.57*v),
                           (-1 if title=='Cornea' else 0,0,0,0,0,u,v,max(.01,1-k*k)**.5)))
            rows.append(row)
        # 虹膜是眶缘下的近平盘，瞳孔缘由着色器解析绘制。第 38 批每圈 24 段细一级（48 段），4K 特写里瞳孔缘和角膜外廓露出折角与锯齿；
        # 第 39 批每圈 48 段仍细一级（96 段，与旧的两级细分同样圆），径向不加密，面数只比第 38 批多一倍、比两级细分少一半。
        grid(title+str(side),rows,6,pivot,loop=True,levels=1,flip=side>0)   # 角膜是光滑穹顶，细分一级（每圈 48 段）已无棱


def fan(title,kind,root,edge,side=0):
    rows = []
    for t in (0,.14,.4,.7,.9,1):
        row = []
        for j,((x,z),(u,v)) in enumerate(zip(root,edge)):
            s = j/(len(root)-1)
            y = side*((.081 if kind==4 else .032)+t*(.030+.016*sin(pi*s)))
            arch = sin(pi*t)
            if kind==4:
                z += .009*arch*cos(pi*s)
                x += .017*arch*(1-2*s)**2
            if kind==5:
                # 腹鳍前缘从肌鞘向后扫，不能先越过前铰点再回折。
                x -= .006*arch*s
                z -= .007*arch
            if kind==3:
                # 成对的尾鳍叶从尾柄两侧长出，向远端收薄，基部的鳍条先于尾柄终点露出。
                width = .00055+.0068*exp(-((x+t*(u-x)+.296)/.054)**2)
                y = side*width*(.42+.58*sin(pi*s))
            p = (x+t*(u-x),y+.002*arch*cos(6*pi*s),z+t*(v-z))
            # 胸鳍主要在肌鞘附近旋转，外侧鳍条只保留小幅相位差，侧看时不折回成钩。
            sweep = 1-(1-t)**3 if kind==4 else t
            row.append((p,(32+s*3456,1528+t*496),(0,0,sweep,0,0,0,0,0)))
        rows.append(row)
    pivot = rows[0][len(root)//2][0]
    if kind==4:
        # 刹车时转轴向后斜。肩带支点位于鳍条前上方，避免下叶翻入躯干。
        pivot = (.190,side*.082,-.028)
    grid(title+str(side),rows,kind,pivot,flip=kind==3 and side<0)


fan('Dorsal',1,[(.24,.16),(.19,.17),(.15,.186),(.10,.184),(.04,.163),(.01,.15),(-.045,.13),(-.10,.104),(-.14,.086),(-.18,.072)],
    [(.232,.186),(.187,.254),(.143,.269),(.09,.260),(.034,.210),(-.017,.199),(-.096,.226),(-.186,.175),(-.226,.092),(-.182,.073)])
fan('Anal',2,[(.012,-.123),(-.017,-.124),(-.065,-.119),(-.113,-.094),(-.174,-.073)],
    [(.012,-.146),(-.040,-.212),(-.135,-.206),(-.238,-.158),(-.183,-.079)])
for side in (-1,1):
    # 尾鳍张开后是接近圆的扇面，高度与长度相当。
    fan('Caudal',3,[(-.237,z) for z in (.038,.029,.021,.009,-.009,-.021,-.029,-.038)],
        [(-.285,.074),(-.368,.108),(-.462,.112),(-.510,.042),(-.510,-.042),(-.462,-.112),(-.368,-.108),(-.285,-.074)],side)
    fan('Pectoral',4,[(.183+.18*(z+.028),z) for z in (-.005,-.014,-.023,-.032,-.042,-.051)],
        [(.143,.047),(.059,.075),(0,-.025),(.022,-.109),(.096,-.148),(.152,-.103)],side)
    fan('Pelvic',5,[(.200,-.148),(.190,-.149),(.177,-.149),(.165,-.148)],
        [(.175,-.227),(.126,-.262),(.054,-.244),(.100,-.198)],side)

meta = dict(swim={'snout':.5,'length':1,'env':[.013,-.055,.155],'amp':.59,'pect_rest':.24,'lambda':1.04,'freq':3.9},
            sl=.78,eye=[EYE[2]]*2,ppl=4688,eyeRect=[480,448],eyeV2=True,
            coats=['完整三带','中带不到腹底','中带背上断口','尾带腹侧不合','头带颈背断口','腹侧另有小斑'])
studio_mesh.export(parts,source,dst,'clown',meta,EYE)
