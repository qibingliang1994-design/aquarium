"""神仙鱼五组体侧竖带。只替换鳃后色素，保留主片的鳞列和背脊。"""
import json
import numpy as np
from PIL import Image
from common import RAW, HERE, cfg, enc, lin, gauss, sample
from coats import sm, mix

# 每侧按背到腹的顺序记录实拍截线。每行从鳃后到尾柄，坐标按原照宽 1024 等比折算。
# 两侧取同种、近似带型的不同实拍，不能当成同尾双面记录。
NAMES = ['中断肩带','单宽尾带','多带折钩','肩点弯带','散斑斜带']
SIDES = [
    [('balashov',.53, [(743,415,569,407),(740,483,533,485),(741,558,518,558),
                       (738,643,551,629),(707,715,566,713)]),
     ('nick',.64, [(631,244,778,299),(605,276,747,350),(571,313,721,397),
                   (549,356,668,433),(534,387,622,458)])],
    [('polina',.51, [(294,475,637,526),(290,599,666,613),(285,726,697,733),
                     (310,875,643,863),(394,1006,567,970)]),
     ('arthur',.46, [(641,177,468,168),(634,222,434,209),(618,289,416,266),
                     (606,349,423,339),(591,415,422,392)])],
    [('slone',.72, [(182,130,232,108),(189,150,249,131),(191,176,264,159),
                    (193,200,260,192),(200,223,254,219),(211,239,253,231)]),
     ('slone2',.68, [(443,198,332,167),(447,237,326,212),(443,286,310,291),
                     (441,370,341,368),(433,427,372,427)])],
    [('inabinett',.71, [(236,467,322,488),(229,502,325,512),(223,540,334,552),
                        (219,575,321,579),(236,610,295,616)]),
     ('polina2',.65, [(834,170,748,178),(846,196,753,204),(853,237,745,239),
                      (838,273,760,268),(829,283,777,287)])],
    [('inabinett2',.46, [(454,266,584,264),(457,294,588,293),(458,337,601,337),
                         (459,386,584,384),(488,423,559,414)]),
     ('olmagon',.41, [(559,136,675,152),(555,171,667,176),(544,206,679,222),
                      (544,251,653,251),(574,288,626,285)])]
]
SOURCES = list(dict.fromkeys('angelfish-'+k for pair in SIDES for k,_,_ in pair))


def credit():
    photos = json.loads((HERE/'sources.json').read_text('utf8'))['photos']
    return ' '.join(f"{s['author']} · {s['title']} · {s['license']} {s['licenseUrl']} {s['url']}"
                    for s in (photos[k] for k in SOURCES))+'。同种实拍分侧取带、亮斑与斑点，配准、校光并与主片鳞列合成。左右配对为推断，派生贴图按 CC BY-SA 4.0 发布。'


def pigment(plan, u, v):
    key, contrast, cuts = plan
    with Image.open(RAW/('angelfish-'+key)/'raw/side.jpg') as im:
        scale = im.width/1024
        grey = np.asarray(im.convert('L'),dtype='f')
    a,b,c,d = [np.interp(v,np.linspace(0,1,len(q)),q).astype('f') for q in np.array(cuts).T]
    x,y = (a+(c-a)*u)*scale, (b+(d-b)*u)*scale
    val = gauss(sample(grey,x,y),3)
    # 避开遮挡与静止胸鳍。银色高反差鳞间只保留带的中频明暗。
    if key in ('nick','arthur','polina'):
        val = .13*val+.87*gauss(val,13)
    if key=='nick':
        val = gauss(val,14)
    # 逐行取银底，在背肩、腹部与阴影处单独校光。仅从实拍亮度提取色素。
    pale = np.nanpercentile(np.where((u>0)&(u<1),val,np.nan)[::5,::5],84,axis=1,keepdims=True).repeat(5,axis=0).astype('f')
    pale = gauss(np.broadcast_to(pale,(len(pale),2)),21)[:,:1]
    ink = np.clip((1-val/np.maximum(pale,1)-.035)/contrast,0,1)
    # 透过胸鳍和反光丝的水平边界不能带回躯干，只在遮挡区沿实拍带缘插值。
    spans = {'slone2':[(.518,.81)], 'inabinett':[(.26,.42),(.50,.72)], 'inabinett2':[(.494,.61)]}
    for lo,hi in spans.get(key,[]):
        a0,a1 = int(lo*len(v)),int(hi*len(v))
        wt = sm(lo-.02,lo+.02,v)*sm(hi+.02,hi-.02,v)
        if key=='inabinett': wt = wt*sm(.62,.51,u)
        slope = np.clip((v-lo)/(hi-lo),0,1)
        interp = ink[a0]+slope*(ink[a1]-ink[a0])
        ink += wt*(interp-ink)
    return ink*(.64+.36*sm(.06,.51,ink))


def cell(i, atlas, rects, pos, N, u8, limit):
    x,y,w,h = rects['body']
    assert (w,h)==(1848,2700) and pos.shape[:2]==(2700,1784)
    out = {k:u8(atlas[k]) for k in ('alb','orm')}
    # 神仙鱼的展开图从腹中线起绕一周。这里两侧都从背向腹取样。
    col = np.arange(820,1680,dtype='f')[None,:]
    v = np.arange(h//2,dtype='f')[:,None]/(h//2-1)
    fore = np.interp(v,[0,.34,.65,1],[878,863,835,817]).astype('f')
    aft = np.interp(v,[0,.34,.65,1],[1500,1656,1620,1478]).astype('f')
    u = np.clip((col-fore)/(aft-fore),0,1)
    gill = np.array(cfg('angelfish')['gillEdge'])
    sides = []
    for j,plan in enumerate(SIDES[i]):
        sl = np.s_[h//2-1::-1] if not j else np.s_[h//2:]
        local = np.s_[sl,820:1680]
        part = np.s_[y:y+h,x+820:x+1680]
        rgb = lin(atlas['alb'][part][sl,:,:3].astype('f'))
        orm = atlas['orm'][part][sl].astype('f')
        z = N[local][...,2]
        arch = sm(.058,.165,pos[local][...,2])*sm(.09,.33,z)
        wt = sm(.00,.12,u)*sm(1,.88,u)*sm(0,.086,v)*sm(1,.926,v)*sm(.79,.38,np.abs(z))
        margin = np.interp(pos[local][...,2],gill[:,1],gill[:,0])-pos[local][...,0]
        wt *= sm(.009,.029,margin)
        # 末条接回原有背、臀鳍根。后带紧贴截线边界的照片，留出尾柄的银鳞。
        end = {'nick':.82,'inabinett':.86,'inabinett2':.92,'olmagon':.985,'polina2':.96}.get(plan[0],1)
        t = np.clip(u/end,0,1)
        ink = pigment(plan,t,v)*sm(1,.95,t)
        # 旧黑带会透过淡纹。先按带间银鳞还原底色，旧带内的鳞列取同一高度的邻鳞。
        L = rgb@np.array([.2126,.7152,.0722],'f')
        base = gauss(L,8)
        center = np.rint(fore+(aft-fore)*.475-820).astype(int)
        take = np.arange(len(v))[:,None],center+np.arange(-47,48)
        ref = np.mean(rgb[take],axis=1)
        ref = np.stack([gauss(np.tile(ch[:,None],(1,2)),27)[:,0] for ch in ref.T],1)[:,None,:]
        level = ref@np.array([.2126,.7152,.0722],'f')
        dark = sm(.91,.55,base/np.maximum(level,.01))
        hp = np.clip(L/np.maximum(base,.015)-1,-.42,.42)
        # 沿同侧银鳞各借一条相邻鳞列，不重复平铺。
        shift = np.where(col<fore+(aft-fore)*.48,161,-210)
        grain = hp[np.arange(len(v))[:,None],(col-820+shift).astype(int)]
        clean = mix(rgb,ref*(1+grain[...,None]),dark)
        new = mix(clean,.017+.058*clean,ink)
        # 深色素压银光，背脊仍沿用 a3 的朝向衰减，厚度和法线不动。
        l = new@np.array([.2126,.7152,.0722],'f')
        g = np.clip(sm(.06,.45,gauss(l,10))*.72,.05,.72)*(1-.94*arch)*(1-.85*sm(.45,.85,z))
        # 与主片一致，比较非强银光区。只调整掩膜内的曝光，头部不参与增益。
        silver = orm[...,2]+(g-orm[...,2])*wt
        side = (np.abs(N[local][...,1])>.3)&(silver<.5)
        c = mix(rgb,limit(new),wt)
        L = c@np.array([.2126,.7152,.0722],'f')
        sides.append((sl,c,silver,L[side].mean(),(L*wt)[side].mean(),wt))
    target = (sides[0][3]+sides[1][3])*.5
    for sl,c,silver,mean,weight,wt in sides:
        changed = wt>0
        c *= (1+np.clip((target-mean)/weight,-.22,.22)*wt)[...,None]
        out['alb'][part][sl][changed,:3] = u8(enc(np.clip(c[changed],.024,.77)))
        out['orm'][part][sl][changed,2] = u8(silver[changed])
    return out


def pack(atlas, rects, pos, N, u8, limit):
    # 首列保留整格鳍眼。其余只复制独立躯干（含上下边衬），每列叠两条，法线仍共用。
    h,w = atlas['alb'].shape[:2]
    _,y,_,bh = rects['body']
    rows = bh+2*y
    assert rows<=h//2 and all(r[1]>=rows for k,r in rects.items() if k!='body')
    out = {k:np.zeros((h,w*(1+len(NAMES)//2),c),np.uint8) for k,c in [('alb',4),('orm',3)]}
    for i in range(len(NAMES)):
        tile = cell(i,atlas,rects,pos,N,u8,limit)
        x = (i+1)//2*w
        start = h//2 if i and i%2==0 else 0
        n = rows if i else h
        for k in out:
            out[k][start:start+n,x:x+w] = tile[k][:n]
        del tile
    atlas.update(out)
    return NAMES, credit(), rows
