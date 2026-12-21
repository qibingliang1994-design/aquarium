"""神仙鱼、宝莲灯的独立解剖控制笼。Blender -b -P tropical_studio.py -- 物种 输出.blend"""
import sys
from pathlib import Path
from math import pi, cos, sin

sys.path.insert(0,str(Path(__file__).resolve().parent))
import studio_mesh

species,output = sys.argv[sys.argv.index('--')+1:]
source = Path(output).resolve()
if source.exists(): raise FileExistsError(source)
if species not in ('angelfish','cardinal'): raise ValueError(species)
angel = species=='angelfish'
dst = Path(__file__).resolve().parents[2]/'public/assets/models/studio'/('fish_'+species)
scene,skin,glass = studio_mesh.setup(dst,species)
parts = []
# 实拍标点单位 SL。半宽是设计估值，颊部、眼眶和口腔另行嵌入。
sl = .759 if angel else .787
eye,rad,depth,height = (.209,.059,.069,.079) if angel else (.095,.0495,.047,.024)
outline = [(0,1),(.25,.88),(.52,.68),(.78,.45),(.937,.24),(1,.02),(.963,-.21),(.85,-.46),(.60,-.72),(.32,-.91),(0,-1)]
outline += [(-y,z) for y,z in outline[-2:0:-1]]
def X(s): return .5-s*sl

def patch(title,rows,kind,pivot,loop=False,flip=False):
    n = len(rows[0])
    pts = sum(rows,[])
    faces = []
    for j in range(len(rows)-1):
        for i in range(n if loop else n-1):
            a,b = j*n+i,j*n+(i+1)%n
            faces.append([a,b,b+n,a+n])
    studio_mesh.grid(scene,skin,glass,parts,outline,title,pts,faces,n,kind,pivot,False,2,flip)

# 从尾骨至吻端，每列分别标出半宽、背线、腹线。鳃盖后缘三列折入鳃缝。
if angel:
    stations = [(1,.006,.081,-.082),(.966,.016,.093,-.093),(.899,.029,.138,-.145),
        (.805,.043,.25,-.335),(.672,.059,.354,-.477),(.54,.077,.371,-.43),
        (.444,.083,.332,-.382),(.394,.081,.314,-.376),(.381,.074,.308,-.371),
        (.376,.085,.304,-.369),(.359,.086,.296,-.364),(.322,.083,.275,-.339),
        (.266,.079,.247,-.292),(.209,.073,.212,-.234),(.15,.063,.152,-.18),
        (.088,.049,.091,-.125),(.064,.044,.057,-.088)]
else:
    stations = [(1,.005,.039,-.041),(.94,.016,.052,-.054),(.839,.025,.068,-.071),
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
# 尾骨末端向上下两束尾鳍条张开。保留原有头部和鳃盖站号。
fork = (1.021,.001,.066,-.068) if angel else (1.022,.001,.032,-.034)
for i,(s,w,h,l,sweep) in enumerate([(*p,0) for p in [fork]+stations]+mouth,-1):
    for j,(a,b) in enumerate(outline):
        x = X(s+sweep*a*a)
        if i<2: x -= sl*(.011,.006,.002)[i+1]*sin(pi*b)**2
        y = a*w
        z = (h+l+(h-l)*b)*.5
        if i>=17:
            z -= .005*a*a
            if not angel: y *= .72
        # 鳃下缘向吻端收，鳃裂深处不动。
        g = max(0,1-1.6*b*b)*abs(a)
        if 7<=i<=10: x += sl*g*b*.009
        lift = g*{9:1,10:.8,11:.24}.get(i,0)
        slit = g*{8:1,9:.35}.get(i,0)
        jaw = max(0,min(1,(x-.455)/.026))*max(0,min(1,.11-1.9*b))
        u = 48+3900*s if i<17 else (93,63,48,38,30,22,16,10)[i-17]
        pts.append(((x,sl*y,sl*z),(u,752+(j if j<=10 else j-n)*72),
                    (jaw,lift,0,-1 if i>=20 else 1,slit,0,0,0)))
for j in range(len(stations)+len(mouth)):
    for i in range(n):
        if 12<=j<16 and (2<=i<6 or 14<=i<18): continue
        a,b = j*n+i,j*n+(i+1)%n
        faces.append([a,b,b+n,a+n])
for j in range(n//2): faces.append(list(dict.fromkeys((j,j+1,(-j-1)%n,(-j)%n))))
faces.append(list(range(len(pts)-n,len(pts))))
for side in (-1,1):
    border = [(i,2) for i in range(11,15)]+[(15,j) for j in range(2,6)]
    border += [(i,6) for i in range(15,11,-1)]+[(11,j) for j in range(6,2,-1)]
    outer = [(i+1)*n+(side*j)%n for i,j in border]
    def orbit(u,v,d):
        return (X(eye-rad*u),side*sl*(depth+rad*(d-.22*u-.13*v)),sl*(height+rad*v))
    for r,d in [(1.32,-.035),(1.16,.08),(1.06,.14),(.99,.13),(.93,-.24),(.78,-.61)]:
        inner = []
        for j in range(16):
            t = .75*pi-j*pi/8
            u,v = r*cos(t),r*sin(t)
            inner.append(len(pts))
            pts.append((orbit(u,v,d),(48+3900*(eye-rad*u),752+side*((1.28 if angel else 1.32)*720/pi-70*v)),(0,0,0,1,0,0,0,0)))
        faces.extend([[outer[j-1],outer[j],inner[j],inner[j-1]] for j in range(16)])
        outer = inner
    faces.append(inner)
    for name,rings in [('Iris',[(1.08,-.11),(1,.16),(.9,.3),(.63,.37),(.5,.33),(.43,-.04),(.1,-.18)]),
                       ('Cornea',[(1.11,.17),(1.06,.32),(.92,.49),(.68,.62),(.4,.71),(.07,.74)])]:
        rows = []
        for r,d in rings:
            row = []
            for j in range(24):
                u,v = r*cos(j*pi/12),r*sin(j*pi/12)
                row.append((orbit(u,v,d),(3808+228.57*u,1776-228.57*v),
                            (-1 if name=='Cornea' else 0,0,0,0,0,u,v,max(.01,1-r*r)**.5)))
            rows.append(row)
        patch(name+str(side),rows,6,orbit(0,0,0),True,side>0)
used = sorted(set(k for f in faces for k in f))
index = {k:i for i,k in enumerate(used)}
studio_mesh.grid(scene,skin,glass,parts,outline,'Body and buccal cavity',[pts[k] for k in used],
                 [[index[k] for k in f] for f in faces],n,0,(0,0,0),True,2,False)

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
                y = .0015*h*cos(4*pi*a)
            if kind==4:
                y += side*((.069 if angel else .05)+.058*t+.02*h*sin(pi*a))
            if kind==5:
                y += side*(.016+.037*t)
            # 神仙腹鳍沿前缘延伸成丝，根部略宽，末梢向尾侧回弯。
            stream = angel and kind==5
            bend = -.056*h if stream else 0
            p = (X(s+t*(u-s)+bend),sl*y,sl*(z+t*(v-z)))
            row.append((p,(32+(148 if stream else 3456)*a,1528+496*t),(0,0,1-(1-t)**3 if kind==4 else t,0,0,0,0,0)))
        rows.append(row)
    patch(title+str(side),rows,kind,rows[0][len(rays)//2][0])

if angel:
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
    tail = [(.94,.041,1.059,.103),(.95,.032,1.185,.151),(.96,.022,1.271,.167),
            (.97,.013,1.234,.086),(.976,0,1.118,0),(.97,-.013,1.23,-.078),
            (.96,-.022,1.271,-.16),(.95,-.032,1.16,-.14),(.94,-.041,1.058,-.102)]
    pec = [(.244,-.016,.41,.005),(.248,-.029,.462,-.032),(.252,-.038,.439,-.082),(.258,-.05,.371,-.098)]
    pel = [(.45,-.121,.535,-.207),(.47,-.129,.586,-.203),(.5,-.137,.601,-.168)]
fin('Caudal',3,tail)
for side in (-1,1):
    fin('Pectoral',4,pec,side)
    fin('Pelvic',5,pel,side)
swim = dict(snout=.5,length=1,env=[.01,-.05,.12] if angel else [.015,-.07,.16],
            amp=.45 if angel else .6,pect_rest=.25 if angel else .2,freq=2.6 if angel else 4.2)
swim['lambda'] = 1.1 if angel else 1
meta = dict(swim=swim,sl=sl,eye=[rad*sl]*2,ppl=3900/sl*(.9375 if angel else .5),
            eyeRect=[480,448] if angel else [256,256],coats=[species+str(i) for i in range(6)])
studio_mesh.export(parts,source,dst,species,meta)
