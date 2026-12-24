"""十二种原生鱼的独立模型参数。体形、眼位和鳍条直接从 Phase 4 的实拍模型量出，宽度与截面按正面、俯视实拍修正。
measure(name) 由 wild_maps.py 调用（要读图集），量好的结果存成 form.json，Blender 里的 tropical_studio.py 只读这份结果。
单位都是体长（SL），s 从吻到尾柄末，z 以吻端为 0，y 为半宽。"""
import json
from math import cos, pi
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parents[3]
OUT = ROOT/'desktop/public/assets/models'
BUILD = ROOT/'.tmp/fish/build'

# coats 花色名；gill 鳃盖后缘的纵站；eye 眼心 (s,z)、半径，None 取旧模型实测；wide 半宽倍率，按 (s, 倍率) 折线；
# keel 截面最宽处的偏移（正 = 腹侧宽）；tilt 把旧图里低头或翘尾的鱼拉平；swim 步频、摆幅、波长；root 胸、腹鳍的鳍基两端 (s,z,s,z)；
# warp 旧图纵向比例不对时的重映射 (旧 s, 新 s)；box 侧视查找表的范围，鳍特别长的鱼放大。
# tall 图集加高一倍（高身或大鱼）。纵横坐标按旧模型侧视图读数，吻端归零由 measure() 处理。
SPECIES = {
    'cardinal':dict(coats=['一','二','三','四'], gill=.236, keel=.05, swim=(4.2,.6,1),
        root={'Pectoral':(.244,-.030,.258,-.064),'Pelvic':(.45,-.121,.50,-.130)}, range={'Dorsal':(.40,.75),'Adipose':(.76,1.05)}),
    'angelfish':dict(coats=['标准四带','宽后带','宽中带','细中带','带间短纹'], gill=.315, stump=.003, box=(-.05,-1.15,1.5,1.0), warp=[(-.1,-.1),(0,0),(.277,.212),(.42,.365),(.62,.60),(1,1),(1.6,1.6)], tall=True, swim=(2.6,.45,1.1), rest=.25,
        root={'Pectoral':(.382,.038,.398,-.049)}),
    'bitterling':dict(coats=['雄鱼','雌鱼'], gill=.225, wide=[(0,1),(.3,1.15),(.7,1.15),(1,1)], keel=.10, tall=True, swim=(3.2,.6,1), meta=dict(hens=1),
        root={'Pectoral':(.235,-.085,.258,-.125),'Pelvic':(.45,-.19,.515,-.19)}),
    'panda':dict(coats=['淡杏圆尾','砂金透鳍','绯肩宽带','银身垂斑','蜜色楔尾','粉砂黑帆'], gill=.262, keel=.12, flat=.16, lip=-.026, gap=.20, **{'from':.050}, chin=[(0,.004),(.022,-.026),(.06,-.042),(.10,-.050)], line={'top':[(0,.003),(.02,.015),(.05,.026),(.10,.028),(.15,.022),(.21,.010),(.30,0)]}, swim=(3.4,.5,1),
        root={'Pectoral':(.268,-.068,.30,-.10),'Pelvic':(.50,-.135,.55,-.13)}, range={'Dorsal':(.38,.80),'Adipose':(.80,1)}),
    'pearl':dict(coats=['折带','宽锯齿','细断带'], gill=.235, wide=[(0,1),(.3,1.1),(.7,1.15),(1,1)], keel=.05, tall=True, lip=.006, round=1.18, mouthY=.88, swim=(2.6,.45,1.1),
        root={'Pectoral':(.272,-.108,.288,-.142)}),
    'tanichthys':dict(coats=['金线','银线'], **{'from':.032}, gill=.205, tilt=.115, keel=.04, swim=(4,.6,1),
        root={'Pectoral':(.205,-.108,.222,-.130),'Pelvic':(.475,-.186,.525,-.186)}),
    'harlequin':dict(coats=['橙','铜'], **{'from':.040}, gill=.225, eye=(None,None,.045), wide=[(0,1),(.3,1.12),(.7,1.12),(1,1)], keel=.06, swim=(4,.6,1),
        root={'Pectoral':(.238,-.072,.252,-.110),'Pelvic':(.485,-.172,.545,-.166)}),
    'rummy':dict(coats=['深红','绯红'], **{'from':.036}, gill=.235, tilt=.032, keel=.04, swim=(4.2,.6,1),
        root={'Pectoral':(.238,-.056,.252,-.098),'Pelvic':(.50,-.140,.555,-.134)}, range={'Dorsal':(.45,.80),'Adipose':(.85,1.05)}),
    'chromis':dict(coats=['碧蓝','青绿'], gill=.345, wide=[(0,1.05),(.3,1.12),(.7,1.12),(1,1)], keel=.08, tall=True, swim=(4,.6,1.04),
        root={'Pectoral':(.372,-.098,.400,-.150),'Pelvic':(.350,-.212,.420,-.214)}),
    'ytang':dict(coats=['柠黄','金黄'], gill=.272, to=.985, wide=[(0,1),(.3,1.05),(1,1)], tall=True, swim=(4.2,.5,1.15),
        root={'Pectoral':(.300,-.022,.330,-.078),'Pelvic':(.360,-.175,.405,-.175)}),
    'btang':dict(coats=['宝蓝','靛蓝'], gill=.285, to=.985, wide=[(0,1),(.3,1.08),(1,1)], tall=True, swim=(4.6,.5,1.13),
        root={'Pectoral':(.285,.010,.330,-.045),'Pelvic':(.365,-.222,.405,-.220)}),
    'mandarin':dict(coats=['交叉尾纹','回钩纹'], gill=.300, flat=.10, tall=True, swim=(3.15,.55,.91),
        root={'Pectoral':(.452,.060,.468,-.045),'Pelvic':(.405,-.085,.480,-.088)}, range={'Dorsal':(.1,.535),'Dorsal2':(.535,1.1)}),
}
# 旧图侧影不像本种的鱼，另给轮廓、眼位和鳍形：outline 每行 (s, 半宽, 背线, 腹线)，fins 每根鳍条 (根 s,z, 梢 s,z)。
# 旧图只当纹理来源，按同一纵站的归一高度、同一鳍条的相对位置取色。
MESH = {
    'angelfish':dict(eye=(.209,.022,.056),
        outline=[(1,.0010,.094,-.096),(.955,.0065,.097,-.098),(.899,.026,.138,-.145),(.805,.043,.25,-.335),(.672,.059,.354,-.477),(.54,.077,.371,-.43),
            (.444,.083,.332,-.382),(.394,.085,.314,-.376),(.359,.086,.296,-.364),(.322,.083,.275,-.339),(.266,.079,.240,-.292),(.209,.073,.196,-.234),
            (.15,.063,.142,-.18),(.088,.049,.084,-.120),(.064,.042,.057,-.088),(.03,.029,.030,-.042),(0,.018,.012,-.018)],
        fins={'Dorsal':[(.377,.277,.369,.363),(.426,.294,.472,.49),(.48,.312,.574,.632),(.53,.321,.686,.72),(.577,.32,.812,.793),(.61,.316,.79,.709),(.66,.30,.79,.60),
                (.717,.257,.826,.49),(.784,.20,.882,.382),(.85,.147,.96,.283),(.894,.122,.92,.146)],
            'Anal':[(.59,-.36,.587,-.438),(.64,-.34,.71,-.58),(.684,-.32,.807,-.722),(.72,-.277,.952,-.844),(.746,-.25,.909,-.694),(.78,-.217,.899,-.536),
                (.828,-.184,.93,-.411),(.882,-.14,.99,-.289),(.932,-.102,.956,-.139)],
            'Caudal':[(.950,.073,1.07,.18),(.955,.054,1.208,.22),(.958,.035,1.317,.248),(.960,.018,1.285,.101),(.960,0,1.28,0),(.960,-.023,1.281,-.118),
                (.958,-.04,1.317,-.249),(.955,-.058,1.2,-.217),(.950,-.075,1.06,-.17)],
            'Pelvic':[(.352,-.306,.629,-1.013),(.362,-.326,.634,-1.006),(.38,-.34,.624,-.959),(.398,-.353,.614,-.924)]}),
}
# 各鳍在图集里占的横向区段（起点、宽度）。胸、腹鳍左右共用。
FINS = {'Caudal':(0,.33), 'Dorsal':(.345,.25), 'Anal':(.61,.16), 'Pectoral':(.785,.115), 'Pelvic':(.915,.08)}
SPLIT = {'Caudal':(0,.30), 'Dorsal':(.315,.20), 'Dorsal2':(.53,.13), 'Anal':(.675,.12), 'Pectoral':(.81,.08), 'Pelvic':(.905,.09)}
SMALL = {'Caudal':(0,.33), 'Dorsal':(.345,.20), 'Adipose':(.56,.05), 'Anal':(.625,.14), 'Pectoral':(.78,.12), 'Pelvic':(.915,.08)}
KIND = {'Dorsal':1, 'Adipose':1, 'Anal':2, 'Caudal':3, 'Pectoral':4, 'Pelvic':5}


def segments(name):
    extra = SPECIES[name].get('range',())
    return SPLIT if 'Dorsal2' in extra else SMALL if 'Adipose' in extra else FINS


def form(name):
    return json.loads((BUILD/name/'form.json').read_text('utf8'))


def shape(name, s, b):
    """截面修正系数。椭圆截面乘上它就是体侧轮廓，网格、眼眶和图集共用。"""
    C = SPECIES[name]
    k = max(0,min(1,(s-.02)/.10,(.99-s)/.18))
    w = 1-k*C.get('keel',0)*b
    if 'flat' in C and b<0: w *= 1+k*C['flat']*b*b           # 腹面平、两侧下角方，底栖鱼用
    return w


def whiskers(patch, sl, F):
    """熊猫鼠口角两对须：从下颌两侧埋入，向下后方弯，渐细。"""
    from math import sin
    _,w,_,low = F['stations'][-1]
    for side in (-1,1):
        for i,(start,width,length) in enumerate([(.012,.66,.100),(.027,.88,.074)]):
            rings = []
            for t in (0,.13,.31,.54,.78,.94,1):
                r = .0036*(1-.78*t); row = []
                for j in range(8):
                    a = j*pi/4
                    x = start+length*(-.10*t+.55*t*t)+r*cos(a); y = width*w+length*(.30*t+.16*sin(pi*t))+r*sin(a)
                    row.append(((.5-sl*x,side*sl*y,sl*(low*.55-length*(1.05*t-.18*t*t))),(3496+8*(j%2),1560+400*t),(0,0,0,0,0,0,0,0)))
                rings.append(row)
            patch(f'Barbel {side} {i}',rings,0,(0,0,0),True,side<0,1)


# ---------------------------------------------------------------- 读旧模型
class Legacy:
    """Phase 4 模型：网格、图集和“侧视位置 → 图集坐标”的查找表。"""
    def __init__(self, name):
        from PIL import Image
        d = OUT/f'fish_{name}'
        g = json.loads((d/f'fish_{name}.gltf').read_text('utf8'))
        blob = (d/g['buffers'][0]['uri']).read_bytes()
        width = {'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4}
        def read(i):
            a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; n = width[a['type']]
            dt = np.dtype({5126:'<f4',5123:'<u2',5125:'<u4'}[a['componentType']])
            return np.frombuffer(blob,dt,a['count']*n,v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,n)
        p = g['meshes'][0]['primitives'][0]
        at = {k:read(i) for k,i in p['attributes'].items()}
        self.meta = next(o['extras'] for o in g['nodes']+g['meshes'] if 'sl' in o.get('extras',{}))
        self.sl = self.meta['sl']
        P = at['POSITION']
        self.s,self.z,self.y = (.5-P[:,0])/self.sl,P[:,1]/self.sl,-P[:,2]/self.sl
        self.uv,self.part = at['TEXCOORD_0'],np.rint(at['_FIN'][:,0]).astype(int)
        self.tri = read(p['indices']).reshape(-1,3).astype(int)
        self.alb,self.nor,self.orm = [np.asarray(Image.open(d/f).convert(m),'f') for f,m in (('alb.webp','RGBA'),('nor.jpg','RGB'),('orm.jpg','RGB'))]
        self.h,self.w = self.nor.shape[:2]

    def table(self, tri, x, y, values, size, box):
        """把三角面光栅化到 (x, y) 平面，返回逐格插值后的 values 和掩膜。box = (x0,y0,x1,y1)"""
        H,W = size; x0,y0,x1,y1 = box
        px,py = (x-x0)/(x1-x0)*W-.5,(y-y0)/(y1-y0)*H-.5
        out,ok = np.zeros((H,W,values.shape[1]),'f'),np.zeros((H,W),bool)
        for a,b,c in tri:
            X,Y = px[[a,b,c]],py[[a,b,c]]
            i0,i1 = max(0,int(np.ceil(X.min()-.01))),min(W-1,int(X.max()+.01)); j0,j1 = max(0,int(np.ceil(Y.min()-.01))),min(H-1,int(Y.max()+.01))
            if i1<i0 or j1<j0: continue
            d = (Y[1]-Y[2])*(X[0]-X[2])+(X[2]-X[1])*(Y[0]-Y[2])
            if abs(d)<1e-9: continue
            i,j = np.meshgrid(np.arange(i0,i1+1),np.arange(j0,j1+1))
            u = ((Y[1]-Y[2])*(i-X[2])+(X[2]-X[1])*(j-Y[2]))/d; v = ((Y[2]-Y[0])*(i-X[2])+(X[0]-X[2])*(j-Y[2]))/d; w = 1-u-v
            m = (u>=-.01)&(v>=-.01)&(w>=-.01)
            val = u[m,None]*values[a]+v[m,None]*values[b]+w[m,None]*values[c]
            out[j[m],i[m]] = val; ok[j[m],i[m]] = True
        return out,ok

    def trunk(self, t):
        """躯干主体。口须等小件和躯干同属一个部位，侧视查表时会盖在下巴上，这里只留最大的连通块。"""
        if hasattr(self,'_trunk'): return self._trunk
        _,weld = np.unique(np.round(np.c_[self.s,self.y,self.z],5),axis=0,return_inverse=True); weld = weld.ravel()
        tag = np.arange(weld.max()+1); w = weld[t]
        while True:
            low = tag[w].min(1); new = tag.copy()
            for k in range(3): np.minimum.at(new,w[:,k],low)
            new = new[new]
            if (new==tag).all(): break
            tag = new
        ids,count = np.unique(tag[w[:,0]],return_counts=True); self._trunk = t[tag[w[:,0]]==ids[count.argmax()]]
        return self._trunk

    def tris(self, part, side=0):
        t = self.tri[self.part[self.tri[:,0]]==part]
        if not part: t = self.trunk(t)
        if side: t = t[side*self.y[t].mean(1)>0]
        return t


def smooth(y, n):
    k = np.hanning(2*n+3)[1:-1]; k /= k.sum()
    return np.convolve(np.pad(y,n,mode='edge'),k,'valid')


def trace(mask):
    """最大连通块的外轮廓（像素坐标，有序闭合）。"""
    H,W = mask.shape
    todo,best = mask.copy(),None
    while todo.any():
        j,i = np.argwhere(todo)[0]; stack,blob = [(j,i)],[]
        todo[j,i] = False
        while stack:
            j,i = stack.pop(); blob.append((j,i))
            for a,b in ((j+1,i),(j-1,i),(j,i+1),(j,i-1)):
                if 0<=a<H and 0<=b<W and todo[a,b]: todo[a,b] = False; stack.append((a,b))
        if best is None or len(blob)>len(best): best = blob
    m = np.zeros((H+2,W+2),bool)
    for j,i in best: m[j+1,i+1] = True
    ring = [(0,1),(1,1),(1,0),(1,-1),(0,-1),(-1,-1),(-1,0),(-1,1)]
    start = tuple(np.argwhere(m)[0]); at,back,path = start,4,[start]
    for _ in range(8*H*W):
        for k in range(1,9):
            d = (back+k)%8; nxt = (at[0]+ring[d][0],at[1]+ring[d][1])
            if m[nxt]: break
        else: break
        at,back = nxt,(d+4)%8
        if at==start: break
        path.append(at)
    return np.array(path)-1,m[1:-1,1:-1]


def resample(p, n):
    d = np.r_[0,np.cumsum(np.hypot(*np.diff(p,axis=0).T))]
    t = np.linspace(0,d[-1],n)
    return np.c_[np.interp(t,d,p[:,0]),np.interp(t,d,p[:,1])]


def hull(p):
    """凸包顶点在折线里的序号。"""
    order,out = np.lexsort((p[:,1],p[:,0])),[]
    for run in (order,order[::-1]):
        chain = []
        for k in run:
            while len(chain)>1:
                a,b = p[chain[-2]],p[chain[-1]]
                if (b[0]-a[0])*(p[k,1]-a[1])-(b[1]-a[1])*(p[k,0]-a[0])>1e-12: break
                chain.pop()
            chain.append(k)
        out += chain[:-1]
    return np.array(out)


def fan(c, edge, n):
    """胸、腹鳍：所有鳍条从鳍基后面的同一个扇心放射，构造上不会交叉。"""
    r = np.hypot(*(edge-c).T); far = np.flatnonzero(r>.42*r.max()); part = edge[far[0]:far[-1]+1]
    way = part.mean(0)-c; way /= np.hypot(*way); perp = np.array([-way[1],way[0]])
    if (part[0]-part[-1])@perp<0: perp = -perp
    back = .28*r.max(); A = c-way*back
    q = part-A; ang,rho = np.arctan2(q@perp,q@way),np.hypot(*q.T); a = np.linspace(ang.max(),ang.min(),n)
    step = max(1e-3,(a[0]-a[-1])/n)
    L = np.array([rho[np.abs(ang-t)<=step].max() if (np.abs(ang-t)<=step).any() else rho[np.abs(ang-t).argmin()] for t in a])
    way2 = np.cos(a)[:,None]*way+np.sin(a)[:,None]*perp
    return A+way2*back,A+way2*L[:,None]


def rays(root, edge, n, hull_edge=False, sink=None, tol=.007):
    """root 是鳍基两端 (2,2)，edge 是从前到后的外缘折线。首末鳍条取能贴住直边的最远点，中间按弧长配对。"""
    def straight(p, line):
        far = 0
        for k in range(2,len(line)):
            a,b = p,line[k]; d = b-a; L = np.hypot(*d)
            if L<1e-6: continue
            off = np.abs((line[:k,0]-a[0])*d[1]-(line[:k,1]-a[1])*d[0])/L
            if off.max()<tol and L>=np.hypot(*(line[far]-a)): far = k
        return far
    a,b = straight(root[0],edge),len(edge)-1-straight(root[1],edge[::-1])
    if b<=a+2: a,b = min(a,b),max(a,b,min(a,b)+2)
    q = np.linspace(0,1,n); base = root[0]*(1-q[:,None])+root[1]*q[:,None]
    if sink: base = sink(base)
    if hull_edge:                                                      # 贴着背走的首条鳍条会把所有鳍梢挤到后叶尖上，和当地背线的夹角至少留 18°
        way = base[1]-base[0]; way = way/np.hypot(*way)
        for k in range(a,0,-1):
            d = edge[k]-base[0]
            if abs(way[0]*d[1]-way[1]*d[0])>.31*np.hypot(*d): break
        a = k if a else 0
    u = a+(b-a)*q; L = len(edge)-1.
    tip = lambda: np.c_[np.interp(u,np.arange(L+1),edge[:,0]),np.interp(u,np.arange(L+1),edge[:,1])]
    turn = lambda p,q,r: (q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0])
    way = np.sign(turn(root[0],root[1],edge[len(edge)//2])); eps = 2e-5
    # 背弧外凸时，贴着背走的长鳍条会从后面鳍条的根下穿过。逐条往两端退，直到相邻鳍条围成的格子都不翻面。
    for _ in range(600):
        T,bad = tip(),False
        for k in range(n-1):
            if way*turn(base[k],base[k+1],T[k])<eps and u[k]>0: u[k] = max(0,u[k]-1); bad = True
            if way*turn(base[k],base[k+1],T[k+1])<eps and u[k+1]<L: u[k+1] = min(L,u[k+1]+1); bad = True
        u[:] = np.maximum.accumulate(u)
        inner = u.copy(); inner[1:-1] = .25*u[:-2]+.5*u[1:-1]+.25*u[2:]; u = .8*u+.2*inner
        if not bad: break
    return base,tip()


# ---------------------------------------------------------------- 量形
RES = 900                                                             # 侧视查找表每个体长的格数
BOX = (-.05,-.80,1.45,.65)


def measure(name):
    C,L = SPECIES[name],Legacy(name)
    box = C.get('box',BOX); x0,y0,x1,y1 = box; size = (int((y1-y0)*RES),int((x1-x0)*RES))
    S,Z = np.meshgrid(x0+(np.arange(size[1])+.5)/RES,y0+(np.arange(size[0])+.5)/RES)
    if 'warp' in C: L.s = np.interp(L.s,*np.array(C['warp']).T)
    tilt = C.get('tilt',0)                                            # 旧图里鱼身的俯仰，转印前先拉平
    L.z = L.z+tilt*L.s
    body = L.tris(0)
    _,m = L.table(body,L.s,L.z,L.uv,size,box)
    grid = np.linspace(.004,.985,220)
    top,low,half = [np.empty(220) for _ in range(3)]
    width = [np.zeros(size[1]) for _ in range(1)][0]
    near = L.part==0
    for k,s in enumerate(grid):
        col = m[:,int((s-x0)*RES)]; r = np.flatnonzero(col)
        top[k],low[k] = Z[r[-1],0],Z[r[0],0]
        half[k] = np.abs(L.y[near&(np.abs(L.s-s)<.016)]).max()
    for a,p in (C.get('line') or {}).items():                         # 背、腹线的局部修正 (s, 增量)
        v = np.interp(grid,*np.array(p).T); (top if a=='top' else low)[:] += v
    top,low,half = [smooth(v,n) for v,n in ((top,4),(low,4),(half,8))]
    if 'chin' in C:                                                    # 吻端腹线，避开口须
        c = np.array(C['chin']); m2 = grid<c[-1][0]; low[m2] = np.interp(grid[m2],*c.T)
    if 'half' in C: half = np.interp(grid,*np.array(C['half']).T)
    half *= np.interp(grid,*np.array(C.get('wide',[(0,1)])).T)
    drop = (top[2]+low[2])/2                                          # 吻端移到 z=0，口裂与下颌铰点在这条轴上
    top,low = top-drop,low-drop
    e = L.part==6; e &= L.y>0
    es,ez = (L.s[e].max()+L.s[e].min())/2,(L.z[e].max()+L.z[e].min())/2-drop
    er = L.meta['eye'][0]/L.sl
    es,ez,er = [v if u is None else u for u,v in zip(C.get('eye',(None,)*3),(es,ez,er))]
    if es<.13:                                                        # 吻短的鱼，眼前按椭圆收圆，免得吻端细成一截圆鼻头
        k = np.clip(1-grid/es,0,1); half = np.maximum(half,np.interp(es,grid,half)*C.get('snout',.88)*np.sqrt(1-k*k)*(grid<es))
    was = lambda s: [float(np.interp(s,grid,v)) for v in (half,top,low)]
    at,old,new = was,[es,ez],MESH.get(name)
    if new:
        o = np.array(new['outline'][::-1]); curve = [smooth(np.interp(grid,o[:,0],o[:,k]),6) for k in (1,2,3)]
        at = lambda s: [float(np.interp(s,grid,v)) for v in curve]; es,ez,er = new['eye']
    g = C['gill']
    row = [.99,.94,.84,.72,.58,.46]
    row += [min(.36,(.46+g+.02)/2) if g<.33 else (.46+g+.02)/2,g+.02,g+.007,g-.002,g-.015]
    up = C.get('lid',1.9)
    a = max(es+1.12*er,min(es+up*er,g-.030)); f = max(.030,es-1.42*er)
    row += [a,es+(a-es)*.56,es,es-(es-f)*.62,f,max(.022,f-.45*er if f>.05 else f-.007)]
    x = row[-1]                                                       # 长吻另加几站，免得眼前直接拉到唇边
    more = max(0,round((x-.022)/.026)); row += [x+(.022-x)*(k+1)/more for k in range(more)]
    stations = [[s,*at(s)] for s in row]
    stations[0][1] = C.get('stump',.002)                                             # 尾骨封口收扁
    stations[1][1] = max(stations[1][1],.014)
    # 眼眶开口：上下各让出 1.2 个眼半径以上的列
    def clear(j):                                                     # 该列在眼睑前后三站都离眼心够远
        for r in stations[12:15]:
            z = (r[2]+r[3]+(r[2]-r[3])*cos(j*pi/10))/2
            if np.hypot(r[0]-es,z-ez)<1.2*er or (z>ez)!=(j<mid): return False
        return True
    h,l = at(es)[1:]; mid = np.arccos(np.clip((2*ez-h-l)/(h-l),-1,1))*10/pi
    c0 = max([j for j in range(1,9) if j<mid and clear(j)] or [1]); c1 = min([j for j in range(2,10) if j>mid and clear(j)] or [9])
    stations[-1][1] = at(row[-1]+.009)[0]*.985                        # 建模时口角一侧往后弯 .009，半宽取弯过去的那一处
    snout = stations[-1]
    mouth = dict(y=C.get('mouthY',.93)*snout[1]/.035, z=C.get('mouthZ',.94)*(snout[2]-snout[3])/2/.035, at=(snout[2]+snout[3])/2*C.get('mouthAt',.5), x=C.get('mouthX',1))
    # 鳍：可见轮廓 → 鳍条
    fins,seen = {},{}
    alpha = L.alb[:L.h,:L.w,3]
    for f,seg in segments(name).items():
        kind = KIND[f.rstrip('23')]
        t = L.tris(kind,1 if kind in (4,5) else 0)
        r = C.get('range',{}).get(f)
        if r: t = t[(L.s[t].mean(1)>r[0])&(L.s[t].mean(1)<r[1])]
        if name=='angelfish' and f=='Pelvic':                           # 腹鳍拉成两根长丝，根在喉下
            fins[f] = [[.352,-.300,.629,-1.013],[.362,-.316,.634,-1.006],[.38,-.328,.624,-.959],[.398,-.338,.614,-.924]]; continue
        if name=='pearl' and f=='Pelvic':                               # 触丝：旧模型是细管，改成窄带，根在喉下
            x = np.linspace(-1,1,4); fins[f] = [[.278+.0035*k,-.182-drop+.0045*k,.905+.0014*k,-.700+.0018*k] for k in x]; continue
        uv,ok = L.table(t,L.s,L.z,L.uv,size,box)
        see = np.zeros(size,bool)
        see[ok] = alpha[np.clip((uv[ok][:,1]*L.h).astype(int),0,L.h-1),np.clip((uv[ok][:,0]*L.w).astype(int),0,L.w-1)]>40
        if kind<=2: see &= ~m
        if kind==3: see &= S>C.get('tailAt',1.0)
        path,blob = trace(see); seen[f] = blob
        p = np.c_[x0+(path[:,1]+.5)/RES,y0+(path[:,0]+.5)/RES-drop]
        if f in C.get('root',{}): root = np.array(C['root'][f],float).reshape(2,2); root[:,1] += tilt*root[:,0]-drop
        elif kind==3: near3 = p[p[:,0]<p[:,0].min()+.012]; root = np.array([near3[near3[:,1].argmax()],near3[near3[:,1].argmin()]])
        elif kind<=2:
            line = np.interp(p[:,0],grid,top if kind==1 else low); touch = p[np.abs(p[:,1]-line)<.012]
            root = np.array([touch[touch[:,0].argmin()],touch[touch[:,0].argmax()]])
        else: raise ValueError(f'{name} {f} 需要在 root 里写鳍基')
        k = [int(np.hypot(*(p-q).T).argmin()) for q in root]
        lo,hi = min(k),max(k); one,two = p[lo:hi+1],np.r_[p[hi:],p[:lo+1]]
        far = lambda e: np.hypot(*(e[:,None]-root[None]).transpose(2,0,1)).min(1).max()
        edge = one if far(one)>far(two) else two
        if np.hypot(*(edge[0]-root[0]))>np.hypot(*(edge[-1]-root[0])): edge = edge[::-1]
        n = 15 if kind==3 else 13 if seg[1]>.2 else 9
        if kind!=3: edge = edge[np.sort(hull(edge))]                   # 外缘内凹处由贴图透明，网格取凸包，相邻鳍条不交叉
        edge = resample(edge,240)
        c = root.mean(0)
        if kind==5: c[1] = max(c[1],np.interp(c[0],grid,low)+.026)     # 腹鳍根埋进腹肌
        if kind>3: base,tip = fan(c,edge,n)
        else:
            # 鳍基埋进背、腹肌
            sink = (lambda b: np.c_[b[:,0],np.interp(b[:,0],grid,top if kind==1 else low)+(-.022 if kind==1 else .022)]) if kind<=2 else None
            base,tip = rays(root,np.c_[smooth(edge[:,0],2),smooth(edge[:,1],2)],n,kind!=3,sink)
        if kind==3:
            t0,b0 = was(.956)[1:]; tail = np.linspace(t0-(t0-b0)*.06,b0+(t0-b0)*.06,n); base = np.c_[np.full(n,.956),tail]
        if kind==3:                                                    # 叉尾的叶内缘会往回卷。从中间往两边，外侧鳍梢的仰角始终比内侧大，多出的部分是透明的
            c,mid = n//2,base[:,1].mean(); ang = (tip[:,1]-mid)/(tip[:,0]-.80)
            for k in range(c-1,-1,-1): ang[k] = max(ang[k],ang[k+1]+.022)
            for k in range(c+1,n): ang[k] = min(ang[k],ang[k-1]-.022)
            tip[:,1] = mid+ang*(tip[:,0]-.80)
        tip = base+(tip-base)*1.025
        fins[f] = [[round(float(v),5) for v in (*u,*w)] for u,w in zip(base,tip)]
    L.profile = grid,top,low
    out = dict(ratio=1/L.sl, eye=[es,ez,er], columns=[c0,c1], stations=stations, mouth=mouth, fins={**fins,**(new['fins'] if new else {})}, drop=drop, tilt=tilt, look=dict(eye=old,fins=fins))
    out = json.loads(json.dumps(out,default=float))
    d = BUILD/name; d.mkdir(parents=True,exist_ok=True); file = d/'form.json'; text = json.dumps(out,ensure_ascii=False,indent=1)
    if not file.exists() or file.read_text('utf8')!=text: file.write_text(text,'utf8')   # 内容没变就不动时间戳，网格不必重建
    return out,L
