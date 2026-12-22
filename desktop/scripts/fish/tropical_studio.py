"""共用眼眶、口腔与鳃盖拓扑的独立控制笼。Blender -b -P tropical_studio.py -- 物种 输出.blend"""
import sys
from pathlib import Path
from math import pi, cos, sin, exp, hypot

sys.path.insert(0,str(Path(__file__).resolve().parent))
import studio_mesh
import orbit
import ornamental
import wild
from eyemap import pear

species,output = sys.argv[sys.argv.index('--')+1:]
source = Path(output).resolve()
if source.exists(): raise FileExistsError(source)
ornament = species in ornamental.COATS
native = wild.form(species) if species in wild.SPECIES else None       # 十种原生鱼：体形与鳍条由 wild_maps.py 先从实拍模型量好
if not ornament and not native and species not in ('angelfish','cardinal'): raise ValueError(species)
angel = species=='angelfish'
dst = Path(__file__).resolve().parents[2]/'public/assets/models/studio'/('fish_'+species)
scene,skin,glass = studio_mesh.setup(dst,species)
parts = []
# 实拍标点单位 SL。半宽是设计估值，颊部、眼眶和口腔另行嵌入。
sl = .759 if angel else .787
eye,rad,depth,height = (.209,.059,.069,.079) if angel else (.095,.0495,.045,.024)
# 眼睛开口占用的截面列。宝莲灯眼大头短，上下各多让一列；神仙鱼的眼偏上，只向背侧多让一列。
c0,c1 = (1,6) if angel else (1,7)
if ornament:
    ratio,eye,rad,height,c0,c1,freq,amp,wave = ornamental.FORM[species]
    sl = 1/ratio
if native:
    sl = 1/native['ratio']
    (eye,height,rad),(c0,c1) = native['eye'],native['columns']
    cut = wild.SPECIES[species]
outline = [(0,1),(.25,.88),(.52,.68),(.78,.45),(.937,.24),(1,.02),(.963,-.21),(.85,-.46),(.60,-.72),(.32,-.91),(0,-1)]
if ornament or native:
    outline = [(sin(j*pi/10),cos(j*pi/10)) for j in range(11)]
    outline[-1] = (0,-1)
outline += [(-y,z) for y,z in outline[-2:0:-1]]
def X(s): return .5-s*sl

def gold_cheek(s,b):
    # 眼后到鳃盖前缘的颊垫。眼眶补片和头部控制笼沿同一条曲面过渡。
    return .022*exp(-((s-.237+.04*b)/.079)**2-((b+.22)/.39)**2)

def ranchu_pad(s,b):
    # 颊垫在眼下隆起，额冠两侧向眼眶收拢。补片沿用同一截面。
    cheek = .09*exp(-((s-.115)/.113)**2-((b+.35)/.49)**2)
    brow = .096*exp(-((s-.152)/.118)**2-((b-.64)/.34)**2)
    return cheek+brow

def patch(title,rows,kind,pivot,loop=False,flip=False,levels=2):
    n = len(rows[0])
    pts = sum(rows,[])
    faces = []
    for j in range(len(rows)-1):
        for i in range(n if loop else n-1):
            a,b = j*n+i,j*n+(i+1)%n
            faces.append([a,b,b+n,a+n])
    if kind==0:
        faces.extend([list(range(n-1,-1,-1)),list(range(len(pts)-n,len(pts)))])
    studio_mesh.grid(scene,skin,glass,parts,outline,title,pts,faces,n,kind,pivot,False,levels,flip)

# 从尾骨至吻端，每列分别标出半宽、背线、腹线。鳃盖后缘三列折入鳃缝。
if ornament:
    stations = ornamental.STATIONS[species]
elif native:
    stations = native['stations']
elif angel:
    stations = [(.995,.0010,.094,-.096),(.955,.0065,.097,-.098),(.899,.026,.138,-.145),
        (.805,.043,.25,-.335),(.672,.059,.354,-.477),(.54,.077,.371,-.43),
        (.444,.083,.332,-.382),(.394,.081,.314,-.376),(.381,.074,.308,-.371),
        (.376,.085,.304,-.369),(.359,.086,.296,-.364),(.322,.083,.275,-.339),
        (.266,.079,.247,-.292),(.209,.073,.212,-.234),(.15,.063,.152,-.18),
        (.088,.049,.091,-.125),(.064,.044,.057,-.088)]
else:
    stations = [(.99,.0010,.045,-.047),(.935,.0075,.047,-.049),(.839,.025,.068,-.071),
        (.70,.037,.093,-.096),(.59,.049,.127,-.126),(.477,.061,.151,-.158),
        (.35,.067,.155,-.162),(.25,.063,.147,-.151),(.238,.058,.146,-.15),
        (.231,.066,.144,-.149),(.221,.068,.143,-.147),(.198,.064,.139,-.141),
        (.15,.058,.125,-.124),(.095,.052,.102,-.095),(.052,.041,.080,-.068),
        (.025,.033,.061,-.048),(.018,.030,.044,-.033)]
pts,faces = [],[]
n = len(outline)
# 吻端外唇折回内唇、硬腭与咽部，牙床位于同一闭合曲面。
mouth = [(.017,.035,.037,-.033,.013),(.004,.034,.031,-.008,.018),(0,.030,.023,.008,.015),
         (.003,.027,.016,.010,.015),(.011,.026,.018,.006,.012),(.029,.024,.021,-.002,.007),
         (.049,.021,.024,-.004,.003),(.066,.014,.019,.001,0)]
# 中轴伸进两侧鳍叶，背腹肩部提前收束，封口藏在两叶之间。
M = len(stations)                                                      # 长吻的鱼在眼前多几站，前 17 站的次序不变
if native:
    k = native['mouth']
    gap = cut.get('gap',.34)                                          # 小嘴平时合着，口裂只留一线，内腔随之压扁
    rings = []
    for i,(s,w,h,l,d) in enumerate(mouth):
        m,r = (h+l)/2*(1,.7,.3,.3,.3,.5,.8,1)[i]+cut.get('lip',0)*(0,.4,1,1,1,1,.6,0)[i],(h-l)/2*(1,cut.get('round',1.36 if eye>.13 else 1.18),gap,gap,gap,.6,.6,.6)[i]
        rings.append((s*k['x'],w*k['y']*(1,.91,.76,.70,.66,.76,.76,.76)[i],(m+r)*k['z']+k['at'],(m-r)*k['z']+k['at'],d*k['x']))
    mouth = rings
fork = (1.015,.0003,.076,-.078) if angel else (1.01,.0003,.036,-.038)
if ornament:
    top,base = stations[0][2:]
    fork = (1.01,.0003,top*.8,base*.8)
if native:
    top,base = stations[0][2:]
    fork = (1.01,.0003,top-(top-base)*.14,base+(top-base)*.14)
if ornament:
    if species=='gold':
        # 尾柄高于吻线，封口围绕尾柄自身的中点收束。
        fork = (1.01,.0003,top-.017,base+.017)
for i,(s,w,h,l,sweep) in enumerate([(*p,0) for p in [fork]+stations]+mouth,-1):
    for j,(a,b) in enumerate(outline):
        x = X(s+sweep*a*a)
        if i<2: x += sl*(.032,.024,.008)[i+1]*b*b
        y = a*w
        z = (h+l+(h-l)*b)*.5
        if native and i<M:
            y *= wild.shape(species,s,b)
            if i>14: x -= sl*(.0045 if i==15 else .009)*max(0,min(1,(.055-s)/.033))*a*a   # 口角比吻尖靠后，最前几站依次跟着弯，口周不折出一圈棱
            # 鳃缝只在体侧中段凹下去，贴着实拍上的鳃盖弧往腹侧收向吻端，不绕身一圈
            flank = max(0,1-((b-cut.get('gillAt',.0))/.62)**2)**1.5
            if i==8: y *= 1-.055*flank
            if 5<=i<=11: x += sl*cut.get('arc',.05)*max(0,-(b-.25))**2*abs(a)*(.3,.75,1,1,1,1,.35)[i-5]
        if species=='ranchu' and i<17:
            y += a*ranchu_pad(s,b)
            # 鼻前两瓣略向前探，额冠在正中留浅凹，向后渐收进背弧。
            x += sl*.031*exp(-((s-.068)/.05)**2-((abs(a)-.84)/.37)**2)
            y += a*.025*exp(-((s-.056)/.046)**2-((b+.12)/.56)**2)
            z += .026*exp(-((s-.13)/.089)**2-((abs(a)-.39)/.3)**2)*max(0,b)
            z += .054*exp(-((s-.145)/.092)**2)*max(0,b)**3*(1-.26*exp(-(a/.24)**2))
        if i>=M and not native:
            if species=='gold':
                # 吻端略宽、唇缘薄，口角低于眼心。
                y *= 1.72
                z = 1.08*z-.049+.0026*a*a
            elif species=='ranchu':
                y *= 1.65
                z = z-.048+.003*a*a
            else:
                z -= .005*a*a
                if species in ('cardinal','guppy'): y *= .72
                if species=='guppy': z = .78*z+.004
        # 鳃下缘向吻端收，鳃裂深处不动。
        g = max(0,1-1.6*b*b)*abs(a)
        if 7<=i<=10: x += sl*g*b*.009
        if species=='ranchu' and 6<=i<=10:
            # 让鳃盖下缘沿颊垫往吻部回收。
            x += sl*.075*b*b*abs(a)*(.45,1,1,1,.65)[i-6]
        if species=='gold':
            # 肩部到腹部最宽，向背脊收成窄峰；在颅面与尾柄前退回原截面。
            trunk = max(0,min(1,(s-.273)/.144,(.94-s)/.274))
            y *= 1-trunk*(.30*b+.08*b*b)
            if i<17: y += a*gold_cheek(s,b)
            if 6<=i<=10:
                # 鳃后缘沿颊部折入，额顶和腹线不跟着缩一圈。
                g = max(0,1-2.2*(b+.13)**2)**2*abs(a)
                y += a*g*(0,0,-.006,.006,.003)[i-6]
                x += sl*(.075*b*b-.026*b)*abs(a)*(.45,1,1,1,.65)[i-6]
        lift = g*{9:1,10:.8,11:.24}.get(i,0)
        slit = g*{8:1,9:.35}.get(i,0)
        jaw = max(0,min(1,(x-.455)/.026))*max(0,min(1,.11-1.9*b))
        u = 48+3900*s if i<M else (93,63,48,38,30,22,16,10)[i-M]
        pts.append(((x,sl*y,sl*z),(u,752+(j if j<=10 else j-n)*72),
                    (jaw,lift,0,-1 if i>=M+3 else 1,slit,0,0,0)))
for j in range(len(stations)+len(mouth)):
    for i in range(n):
        if 12<=j<16 and (c0<=i<c1 or n-c1<=i<n-c0): continue
        a,b = j*n+i,j*n+(i+1)%n
        faces.append([a,b,b+n,a+n])
for j in range(n//2): faces.append(list(dict.fromkeys((j,j+1,(-j-1)%n,(-j)%n))))
faces.append(list(range(len(pts)-n,len(pts))))
# 颅面：各站的半宽、背线、腹线沿体轴连成光滑曲面，截面按高度取轮廓半宽。眼眶各环逐点落在这张面上。
_s = [p[0] for p in stations]
wide,back,belly = [orbit.spline(_s,[p[k] for p in stations]) for k in (1,2,3)]
half = orbit.spline([b for a,b in outline[:11]],[a for a,b in outline[:11]])
column = orbit.spline([b for a,b in outline[:11]],range(11))
def section(x,z):
    s = (.5-x)/sl
    h,l = back(s),belly(s)
    return s,max(-1,min(1,(2*z/sl-h-l)/(h-l)))
def skull(x,z):
    s,b = section(x,z)
    w = max(0,half(b))*wide(s)
    if species=='gold':
        # 眼眶外侧的软组织随眶缘隆起，虹膜与角膜共用抬高后的颅面。
        r2 = ((s-eye)**2+(z/sl-height-.032)**2)/rad**2
        w += .037*exp(-.56*r2)+half(b)*gold_cheek(s,b)
    elif species=='ranchu':
        w += half(b)*ranchu_pad(s,b)+.021*exp(-.5*((s-eye)**2+(z/sl-height-.016)**2)/rad**2)
    if native: w *= wild.shape(species,s,b)
    return sl*w
socket = orbit.Socket(skull,X(eye),sl*height,sl*rad)
for side in (-1,1):
    border = [(i,c0) for i in range(11,15)]+[(15,j) for j in range(c0,c1)]
    border += [(i,c1) for i in range(15,11,-1)]+[(11,j) for j in range(c1,c0,-1)]
    outer = [(i+1)*n+(side*j)%n for i,j in border]
    # 皮肤从开口边界沿颅面收到眼睑，只在最后一小段折成薄唇；眶底是虹膜后面的浅封底，不再伸向口腔。
    # 口角前下方的边界点带下颌权重，沿辐条向眼睑递减，张口时皮肤连续拉开。
    jaw = [pts[k][2][0] for k in outer]
    for ring in socket.skin([(pts[k][0][0],abs(pts[k][0][1]),pts[k][0][2]) for k in outer],side):
        inner = []
        for (p,t),w in zip(ring,jaw):
            s,b = section(p[0],p[2])
            inner.append(len(pts))
            pts.append((p,(48+3900*s,752+side*72*column(b)),(w*t,0,0,1,0,0,0,0)))
        faces.extend([[outer[j-1],outer[j],inner[j],inner[j-1]] for j in range(len(outer))])
        outer = inner
    faces.append(inner)
    # 虹膜略收在薄唇后面，角膜是连续曲率的穹顶，两者与眼睑同随颅面的弧度。瞳孔朝吻端略尖。
    # 小眼的角膜在眶缘处收陡，避免贴着眼睑内坡。
    cornea = orbit.cornea(.33,3.1) if species in ('koi','guppy') else orbit.cornea()
    iris = orbit.IRIS
    if species in ('gold','ranchu'):
        # 中心圆润，靠瞳孔边缘收陡，高光随视角滑过角膜而非贴在眼眶上。
        cornea = [(1,-.045),(.93,.014),(.80,.094),(.62,.21),(.46,.392),(.27,.553),(.08,.612)]
        # 斜视时角膜后方仍有眼球体积。外圈折入眼睑，避免从眉弓穿出一条黑弧。
        iris = [(1.05,-.34),(1,-.18),(.90,-.056),(.72,.053),(.57,.12),(.46,.13),(.38,.113),(.28,.105),(.06,.1)]
    for name,rings in [('Iris',iris),('Cornea',cornea)]:
        rows = []
        for r,d in rings:
            row = []
            for j in range(48):
                c,sn = cos(j*pi/24),sin(j*pi/24)
                k = r*pear(c,sn,r) if name=='Iris' else r
                u,v = k*c,k*sn
                row.append((socket.at(u,v,d,side),(3808+228.57*u,1776-228.57*v),
                            (-1 if name=='Cornea' else 0,0,0,0,0,u,v,max(.01,1-k*k)**.5)))
            rows.append(row)
        # 虹膜是近平盘、角膜是光滑穹顶。两眼原先每圈 24 段细分两级共 2 万面，占全鱼四成；第 38 批降为一级（每圈 48 段），4K 特写瞳孔缘与角膜外廓露出折角。
        # 第 39 批每圈 48 段细分一级（96 段，与两级细分同样圆），径向不加密，两眼约 1 万面。
        patch(name+str(side),rows,6,socket.at(0,0,0,side),True,side>0,1)
used = sorted(set(k for f in faces for k in f))
index = {k:i for i,k in enumerate(used)}
studio_mesh.grid(scene,skin,glass,parts,outline,'Body and buccal cavity',[pts[k] for k in used],
                 [[index[k] for k in f] for f in faces],n,0,(0,0,0),True,2,False)

if species=='ranchu':
    # 仅在额冠和颊垫上细分出软组织的分瓣，眼睑、口腔和鳃缝不受位移影响。
    ornamental.wen(parts[-1][0],sl)
if species=='koi':
    ornamental.barbels(patch,sl)
if species=='panda':
    wild.whiskers(patch,sl,native)

# 每根鳍条由基部和外缘两个标点定义，鳍膜沿展向弯曲。
def fin(title,kind,rays,side=0):
    rows = []
    for t in (0,.12,.29,.52,.73,.9,1):
        row = []
        for j,(s,z,u,v) in enumerate(rays):
            a = j/(len(rays)-1)
            h = sin(pi*t)
            y = .002*h*cos(6*pi*a)
            if kind==3:
                # 鳍条埋入尾柄两侧，在鳞片消退处展开，再向鳍尖合拢。
                if not native: s -= .035
                width = .00055+.009*exp(-((s+t*(u-s)-.995)/.058)**2)
                y = side*width*(.48+.52*sin(pi*a))+.0015*h*cos(4*pi*a)
                if species=='gold':
                    # 上叶立起，下叶外展；两侧鳍尖轻微错开，静息时也能看到层次。
                    y += side*t**1.55*(.072+.176*sin(.83*pi*a)+.036*sin(4*pi*a+2*t))
                    v += .029*h+.041*side*t+.02*sin(5*pi*a)*t*t
                    u -= .033*side*t*sin(pi*a)
                elif species=='ranchu':
                    # 双叶上缘靠拢、下缘向外翻，尾尖前后错开。
                    y += side*t**1.4*(.067+.158*sin(.78*pi*a)+.019*sin(4*pi*a+2*t))
                    v += .018*side*t
                    u -= .024*side*t*sin(pi*a)
            if kind==4 and native:
                # 鳍根贴着胸肌，鳍面向外张开，外缘略回扣。
                y += side*(cut.get('sink',.80)*skull(X(s),sl*z)/sl+cut.get('spread',.42)*hypot(u-s,v-z)*(t-.16*t*t)+.014*h*sin(pi*a))
            elif kind==4:
                if ornament:
                    y += side*(.88*wide(s)+(.07 if species=='guppy' else .112)*t+.024*h*sin(pi*a))
                else:
                    y += side*((.069 if angel else .05)+.058*t+.02*h*sin(pi*a))
            if kind==5 and native:
                y += side*(min(cut.get('hip',.30)*wide(s),.6*skull(X(s),sl*z)/sl)+cut.get('splay',.28)*hypot(u-s,v-z)*t)
            elif kind==5:
                y += side*(.016+.037*t)
            # 神仙腹鳍沿前缘延伸成丝，根部略宽，末梢向尾侧回弯。
            stream = angel and kind==5
            bend = -.056*h if stream else 0
            p = (X(s+t*(u-s)+bend),sl*y,sl*(z+t*(v-z)))
            q = a
            if species=='gold' and kind!=3:
                # 小鳍取较窄的一束鳍条，避免每片鳍都重复整幅尾斑。
                start,span = {1:(.01,.70),2:(.51,.46),4:(.23,.47),5:(.62,.37)}[kind]
                q = start+span*a
            if native:
                start,span = wild.segments(species)[title]
                q = start+span*a
            if species=='guppy':
                # 尾、背鳍带花纹，胸、腹鳍和交接器透明，各占图集一段，范围与 ornamental_maps.py 的 GUPPY_FINS 一致。
                start,span = {3:(0,.66),1:(.70,.16),2:(.90,.03),4:(.95,.045),5:(.95,.045)}[kind]
                q = start+span*a
            row.append((p,(32+(148 if stream else 3456)*q,1528+496*t),(0,0,1-(1-t)**3 if kind==4 else t,0,0,0,0,0)))
        rows.append(row)
    patch(title+str(side),rows,kind,rows[0][len(rays)//2][0],flip=kind==3 and side<0)

if ornament:
    tail,pec,pel = ornamental.fins(species,fin)
elif native:
    tail,pec,pel = [native['fins'][k] for k in ('Caudal','Pectoral','Pelvic')]
    for k in native['fins']:
        if k not in ('Caudal','Pectoral','Pelvic'): fin(k,wild.KIND[k.rstrip('2')],native['fins'][k])
elif angel:
    fin('Dorsal',1,[(.377,.277,.369,.363),(.426,.294,.472,.49),(.48,.312,.574,.632),
        (.53,.321,.686,.72),(.577,.32,.812,.793),(.61,.316,.79,.709),(.66,.30,.79,.60),
        (.717,.257,.826,.49),(.784,.20,.882,.382),(.85,.147,.96,.283),(.894,.122,.92,.146)])
    fin('Anal',2,[(.59,-.36,.587,-.438),(.64,-.34,.71,-.58),(.684,-.32,.807,-.722),
        (.72,-.277,.952,-.844),(.746,-.25,.909,-.694),(.78,-.217,.899,-.536),
        (.828,-.184,.93,-.411),(.882,-.14,.99,-.289),(.932,-.102,.956,-.139)])
    tail = [(.95,.073,1.07,.18),(.962,.054,1.208,.22),(.97,.035,1.317,.248),
        (.974,.018,1.285,.101),(.975,0,1.28,0),(.974,-.023,1.281,-.118),
        (.97,-.04,1.317,-.249),(.962,-.058,1.2,-.217),(.95,-.075,1.06,-.17)]
    pec = [(.382,.038,.58,.122),(.386,.015,.697,.074),(.39,-.006,.699,-.017),
           (.394,-.027,.624,-.093),(.398,-.049,.518,-.12)]
    pel = [(.352,-.306,.629,-1.013),(.362,-.326,.634,-1.006),(.38,-.34,.624,-.959),(.398,-.353,.614,-.924)]
else:
    fin('Dorsal',1,[(.476,.14,.543,.259),(.509,.134,.605,.261),(.545,.126,.641,.222),
                    (.578,.12,.667,.164),(.609,.109,.636,.124)])
    fin('Adipose',1,[(.802,.066,.836,.111),(.83,.06,.893,.108),(.858,.055,.881,.063)])
    fin('Anal',2,[(.605,-.112,.63,-.192),(.649,-.103,.704,-.186),(.718,-.084,.786,-.149),
                  (.775,-.073,.853,-.128),(.841,-.062,.869,-.073)])
    # 鳍根前移后张开上下缘首条鳍条，避免鳍尖的角三角形在弯身时压扁翻面。
    tail = [(.94,.041,1.059,.114),(.95,.032,1.185,.151),(.96,.022,1.271,.167),
            (.97,.013,1.234,.086),(.976,0,1.118,0),(.97,-.013,1.23,-.078),
            (.96,-.022,1.271,-.16),(.95,-.032,1.16,-.14),(.94,-.041,1.058,-.111)]
    pec = [(.244,-.016,.41,.005),(.248,-.029,.462,-.032),(.252,-.038,.439,-.082),(.258,-.05,.371,-.098)]
    pel = [(.45,-.121,.535,-.207),(.47,-.129,.586,-.203),(.5,-.137,.601,-.168)]
for side in (-1,1):
    fin('Caudal',3,tail,side)
    fin('Pectoral',4,pec,side)
    fin('Pelvic',5,pel,side)
swim = dict(snout=.5,length=1,env=[.01,-.05,.12] if angel else [.015,-.07,.16],
            amp=.45 if angel else .6,pect_rest=.25 if angel else .2,freq=2.6 if angel else 4.2)
swim['lambda'] = 1.1 if angel else 1
meta = dict(swim=swim,sl=sl,eye=[rad*sl]*2,ppl=3900/sl*(.9375 if angel else .5),
            eyeRect=[480,448] if angel else [256,256],eyeV2=True,coats=[species+str(i) for i in range(6)])
if ornament:
    swim.update(freq=freq,amp=amp)
    swim['lambda'] = wave
    meta.update(coats=ornamental.COATS[species],softFins=species in ('gold','guppy'))
if native:
    freq,amp,wave = cut['swim']
    swim.update(env=[.015,-.07,.16],freq=freq,amp=amp,pect_rest=cut.get('rest',.2)); swim['lambda'] = wave
    top,base = stations[1][2:]                                       # 尾柄中线高度，尾鳍根部按它贴合
    meta.update(coats=cut['coats'],eyeRect=[256,512 if cut.get('tall') else 256],ppl=1950/sl,tailAxis=sl*(top+base)/2,**cut.get('meta',{}))
studio_mesh.export(parts,source,dst,species,meta,(X(eye),sl*height,sl*rad))
