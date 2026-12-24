"""十二种原生鱼的独立图集。实拍纹理按几何位置从 Phase 4 模型转印：躯干按 (纵站, 高度, 左右侧)，鳍按鳍条上的实际位置查旧图。
旧图的眼洞、尾根淡出带和吻端拖影在这里补掉，虹膜按实拍配色重画。 python -X utf8 wild_maps.py 鱼种"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
import common                                                         # 把 .tmp/stones/lib 加进路径，cv2 在那里
import cv2
from eyemap import paint, fade
import wild

W = 2048
# 虹膜：底色、暗部、瞳孔环、亮点，黑色素总量与背侧加深。按各鱼头部特写取色。
IRIS = {
    'cardinal':dict(base=[14,74,150],dark=[4,14,44],gold=[90,190,214],spark=[140,232,240],melanin=.18,dorsal=.20),
    'angelfish':dict(base=[142,50,18],dark=[70,18,10],gold=[244,176,70],spark=[248,200,140],melanin=.24,dorsal=.62),
    'bitterling':dict(base=[182,176,158],dark=[52,48,40],gold=[214,184,104],spark=[236,232,212],melanin=.16,dorsal=.42),
    'bitterling/雄鱼':dict(base=[206,70,52],dark=[96,26,22],gold=[232,176,150],spark=[240,206,190],melanin=.08,dorsal=.30),
    'panda':dict(base=[26,23,20],dark=[7,7,8],gold=[214,176,92],spark=[196,186,160],melanin=.52,dorsal=.30),
    'pearl':dict(base=[186,164,112],dark=[30,26,22],gold=[232,204,132],spark=[240,226,180],melanin=.14,dorsal=.40,bar=([24,20,20],.34,.10)),
    'tanichthys':dict(base=[186,180,140],dark=[48,46,36],gold=[220,192,110],spark=[236,232,206],melanin=.14,dorsal=.48),
    'harlequin':dict(base=[212,112,44],dark=[84,34,16],gold=[250,190,84],spark=[246,206,140],melanin=.12,dorsal=.44,wash=([204,92,40],lambda r,up,b:fade(up*2.0-.2+.25*b)*.75)),
    'rummy':dict(base=[196,30,20],dark=[70,10,10],gold=[250,140,60],spark=[236,120,84],melanin=.10,dorsal=.36,wash=([186,30,22],lambda r,up,b:fade(up*1.7+.25+.25*b)*.90)),
    'chromis':dict(base=[70,176,190],dark=[18,58,84],gold=[206,204,150],spark=[196,236,232],melanin=.20,dorsal=.44),
    'ytang':dict(base=[206,172,14],dark=[66,52,6],gold=[232,200,60],spark=[232,222,150],melanin=.36,dorsal=.36),
    'btang':dict(base=[26,24,26],dark=[6,8,16],gold=[130,104,56],spark=[150,166,190],melanin=.46,dorsal=.36),
    'mandarin':dict(base=[150,44,14],dark=[30,8,12],gold=[226,150,60],spark=[232,190,120],melanin=.20,dorsal=.30),
}


def nearest(ok):
    """每个空格取最近的有效格，返回行列索引。"""
    _,lab = cv2.distanceTransformWithLabels((~ok).astype('u1'),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)
    j,i = np.nonzero(ok); key = np.zeros(lab.max()+1,int); key[lab[ok]] = np.arange(len(j))
    k = key[lab]
    return j[k],i[k]


def grab(img, x, y):
    return cv2.remap(img,np.asarray(x,'f'),np.asarray(y,'f'),cv2.INTER_CUBIC,borderMode=cv2.BORDER_REPLICATE)


def bake(name):
    C = wild.SPECIES[name]; F,L = wild.measure(name)
    K = 2 if C.get('tall') else 1; H = 1024*K; B = 752*K                 # B 躯干占的行数
    dst = wild.OUT/'studio'/f'fish_{name}'; dst.mkdir(parents=True,exist_ok=True)
    rng = np.random.default_rng(sum(map(ord,name)))
    def grain(r,c,h=B,w=W): return cv2.resize(rng.standard_normal((r,c),dtype='f'),(w,h),interpolation=cv2.INTER_CUBIC)
    box = C.get('box',wild.BOX); x0,y0,x1,y1 = box; R = 1000; size = (int((y1-y0)*R),int((x1-x0)*R))
    grid,top,low = L.profile; drop = F['drop']
    # 旧图集的像素坐标，花色格另加偏移
    cols,rows = L.meta.get('coatGrid') or [1,1]
    count = max(1,len(L.meta.get('coats') or [])); n = len(C['coats'])
    # alb 可能是整张多花色，nor、orm 只有一格或同样分格
    cellW,cellH = L.w,L.h
    def table(tri):
        uv,ok = L.table(tri,L.s,L.z,L.uv,size,box); j,i = nearest(ok); return uv[j,i],ok
    def look(tab, s, z): return grab(tab,(np.asarray(s,'f')-x0)*R-.5,(np.asarray(z,'f')+drop-y0)*R-.5)
    trunk = L.meta.get('coatBodyHeight')
    def texel(img, uv, c=0, body=True):
        h,w = img.shape[:2]; many = h>cellH or w>cellW
        gx,gy = (c%(w//cellW)*cellW,c//(w//cellW)*cellH) if many else (0,0)
        if trunk: gx,gy = (0 if not c or not body else (c+1)//2*cellW),(0 if not c or not body else (c+1)%2*cellH//2)   # 躯干另占顶上整行，鳍只有第一格
        return grab(img,gx+np.clip(uv[...,0]*cellW-.5,1,cellW-2),gy+np.clip(uv[...,1]*cellH-.5,1,cellH-2))

    # ---- 躯干的位置场
    y,x = np.mgrid[:B,:W].astype('f')
    s = (x+.5-24)/1950; a = (y+.5-376*K)*np.pi/(360*K); b = np.cos(a)
    es,ez,er = F['eye']
    st = np.array(F['stations'][::-1]); up,dn = np.interp(s,st[:,0],st[:,2]),np.interp(s,st[:,0],st[:,3])
    z = (up+dn+(up-dn)*b)/2                                            # 新网格上的高度
    ot,ol = np.interp(s,grid,top),np.interp(s,grid,low)                 # 旧轮廓。两边按归一高度对应，边上各收 1.5%
    zo = (ot+ol+(ot-ol)*b*.985)/2
    if name not in wild.MESH: near = np.hypot(s-es,z-ez)<er*2.2; zo = np.where(near,z,zo)
    else: es,ez = F['look']['eye']; near = np.hypot(s-es,zo-ez)<er*2.2      # 轮廓另给的鱼，眼位跟着归一高度走
    # 眼眶里是空洞：沿径向退到眼眶外一圈取色
    fr = C.get('from',.012); sm = np.where(s<fr,2*fr-s,s)              # 旧图吻端有拖影，从这里往前镜像取样，不把一列颜色拉成横纹
    ex,ey_ = sm-es,zo-ez; rho = np.hypot(ex,ey_)/er; hole = C.get('hole',1.13)
    k = np.where(rho<hole,(hole+.10*(1-rho/hole))/np.maximum(rho,1e-3),1); inner = fade((hole-rho)*6)
    so,zo = es+ex*k,ez+ey_*k
    end = C.get('to',.945); so = np.where(so>end,2*end-so,so)          # 旧尾根有淡出带，后面这一小段倒着取，鳞列照样连续
    so = np.clip(so,fr,end)
    seat = []
    for side in (1,-1):
        tab,_ = table(L.tris(0,side)); seat.append(look(tab,so,zo))
    right = fade(.5+np.sin(a)/.16)[...,None]                           # 背中线和腹缝两侧各留 5° 渐变，左右两张实拍在那里相接
    spine = fade((np.abs(b)-.90)*12)                                  # 背脊与腹缝，侧视图在这里只剩几行像素

    # ---- 鳍的位置场
    fy,fx = np.mgrid[:H-B,:1760].astype('f')
    q = (fx+.5-16)/1728; t = np.clip((fy+.5-12*K)/(248*K),0,1)
    seg = wild.segments(name); parts = {}
    for f,(start,span) in seg.items():
        p = (q-start)/span; m = (p>-.04)&(p<1.04); ray = np.array(F['look']['fins'][f]); e = np.clip(p,0,1)*(len(ray)-1)
        v = [np.interp(e,np.arange(len(ray)),ray[:,c]) for c in range(4)]
        kind = wild.KIND[f.rstrip('23')]; tri = L.tris(kind,1 if kind in (4,5) else 0); r = C.get('range',{}).get(f)
        if r: tri = tri[(L.s[tri].mean(1)>r[0])&(L.s[tri].mean(1)<r[1])]
        X,Z = v[0]+t*(v[2]-v[0]),v[1]+t*(v[3]-v[1])
        parts[f] = dict(m=m,p=p,e=e,kind=kind,s=X,z=Z,root=v[0],tab=table(tri))

    colors,materials = Image.new('RGBA',(W*(2 if n>1 else 1),H*((n+1)//2))),Image.new('RGB',(W*(2 if n>1 else 1),H*((n+1)//2)))
    clouds,fleck,pin = grain(9,20),grain(46,120),grain(376*K,1024)
    plates = scales(s,a,b,(up-dn)/2,K,grain) if name=='angelfish' else scales(s,a,b,(up-dn)/2,K,grain,12,.0265) if name=='bitterling' else None
    for c in range(n):
        own = c if count>=n else 0; twin = c if count<n else 0          # 旧图只有一种花色时，第二个体的斑纹位置和深浅略有不同
        two = seat
        if twin:
            j = look(table(L.tris(0,1))[0],np.clip(so+.012*grain(4,7)*(1-near),.012,.945),zo+.010*grain(4,7)*(1-near)*(1-np.abs(b)))
            k2 = look(table(L.tris(0,-1))[0],np.clip(so+.012*grain(4,7)*(1-near),.012,.945),zo+.010*grain(4,7)*(1-near)*(1-np.abs(b)))
            two = [j,k2]
        both = lambda img,k: texel(img,two[0],k)*right+texel(img,two[1],k)*(1-right)
        body = both(L.alb,own)[...,:3]; mat = both(L.orm,own); nor = both(L.nor,0)/127.5-1
        if name=='angelfish': body = unbar(body,rho,s,fleck)
        body = tune(name,C['coats'][c],body,dict(s=s,a=a,b=b,z=z,rho=rho,clouds=clouds,fleck=fleck,pin=pin,spine=spine,grain=grain,plates=plates))
        if name=='angelfish':                                         # 银鳞成片反光，鳞缘和黑条纹不反
            l = body.mean(-1); shine = fade((l-70)/80)*fade((s-.16)*10); hi = l-cv2.GaussianBlur(l,(0,0),9)
            mat[...,2] = np.maximum(mat[...,2],shine*np.clip(168+2.6*hi,70,235)); mat[...,1] += (np.clip(92-1.2*hi,64,130)-mat[...,1])*shine
            body,mat,nor = foil(body,mat,nor,b,plates)
            ink = bars(c,s,b,z,up,plates,clouds,fleck)[...,None]; body = body*(1-ink)+np.array([20,18,17],'f')*(1+.10*fleck)[...,None]*ink
            mat[...,2] += (26+20*plates['three']-mat[...,2])*ink[...,0]; mat[...,1] += (118-mat[...,1])*ink[...,0]
        if name=='cardinal':                                          # 着色器只按反光层认霓虹线（非蓝带要低于 0.48），边界在这里收成一条平滑的带
            blue = cv2.GaussianBlur(fade((body[...,2]-body[...,0]-26)/70),(0,0),5)*fade((s-es-er*.9)*40)*fade((.93-s)*40)
            mat[...,2] = np.where(blue>.30,118+137*fade((blue-.30)*3.2),np.minimum(mat[...,2],118))
        body = body*(1-.38*inner[...,None])
        # 吻端以前的图集行贴在口腔里：唇内肉色，往里转暗
        gum = fade((-.0012-s)*260)[...,None]; body = body+(np.array([74,44,38],'f')-body)*gum
        alb,orm = np.full((H,W,4),255,'f'),np.zeros((H,W,3),'f'); full = np.zeros((H,W,3),'f'); full[...,2] = 1
        alb[:B,:,:3] = body; orm[:B] = mat; full[:B] = nor
        fin,fmat,fnor = np.zeros((H-B,1760,4),'f'),np.zeros((H-B,1760,3),'f'),np.zeros((H-B,1760,3),'f'); fnor[...,2] = 1
        for f,P in parts.items():
            m = P['m']; tab,ok = P['tab']
            fu = look(tab,P['s'],P['z']); col = texel(L.alb,fu,own,False); mt = texel(L.orm,fu,own,False); al = col[...,3]
            if P['kind']==3:                                          # 尾根接着尾柄的鳞片画
                bz = np.interp(P['s'],grid,top),np.interp(P['s'],grid,low); mid,hf = (bz[0]+bz[1])/2,(bz[0]-bz[1])/2
                bu = look(table(L.tris(0,1))[0],np.where(P['s']>end,2*end-P['s'],P['s']),mid+np.clip(P['z']-mid,-hf*.96,hf*.96))
                w = (fade((1.012-P['s'])/.045)*fade((hf*1.04-np.abs(P['z']-mid))/.008))[...,None]
                skin = texel(L.alb,bu,own); col = col+(skin-col)*w; mt = mt+(texel(L.orm,bu,own)-mt)*w; al = al+(255-al)*w[...,0]
            if P['kind']==3:                                          # 尾柄末端上下伸出体外的角
                al = al*(1-fade((1.03-P['s'])*50)*fade((np.abs(P['z']-mid)-hf*1.02)*220))
            if P['kind'] in (1,2): al = np.maximum(al,220*fade((.10-t)*18)) if C.get('solid') else al
            col[...,3] = al
            if P['kind']>3:                                          # 旧图里鳍根被鳃盖或腹缘挡住，借外侧同一鳍条的颜色接到身上
                k = int(.40*len(al)); w = fade((.44-t)*6); more = col[k][None,:,3]*w>col[...,3]
                col[...,3] = np.maximum(col[...,3],col[k][None,:,3]*w); col[...,:3] = np.where(more[...,None],col[k][None,:,:3],col[...,:3]); mt = np.where(more[...,None],mt[k][None],mt)
            fin[m],fmat[m] = col[m],mt[m]
        fin,fmat = tune_fin(name,C['coats'][c],fin,fmat,parts,t,grain)
        # 鳍的浮雕从鳍条的明暗和厚度重新求，旧切线方向和新图集不同
        lum = fin[...,:3].mean(-1)/255+.6*fin[...,3]/255; high = lum-cv2.GaussianBlur(lum,(0,0),7*K**.5)
        dv,du = np.gradient(np.clip(high*2.2,-.6,.6)); fnor[...,0],fnor[...,1] = -du,dv
        eye,pupil,rough,silver,height = paint(grain,**{k:np.multiply(v,.66) if k in ('base','dark') and name in ('harlequin','rummy','tanichthys','pearl','bitterling') else v for k,v in IRIS.get(f'{name}/{C["coats"][c]}',IRIS[name]).items()})
        ex_ = lambda v: cv2.resize(np.asarray(v,'f'),(288,H-B),interpolation=cv2.INTER_AREA)
        alb[B:,1760:,:3] = ex_(eye)
        for j,v in enumerate((pupil,rough,silver)): orm[B:,1760:,j] = 255*ex_(v)
        hv,hu = np.gradient(ex_(height)*.05*K); full[B:,1760:,0],full[B:,1760:,1] = -hu,hv
        if name=='panda':                              # 口须：根部同吻端的肤色，往梢淡成半透的粉白
            w = np.clip((np.arange(H-B)+.5)/K/284,0,1)[:,None,None]; fin[:,1738:] = np.array([176,138,108,255],'f')*(1-w)+np.array([204,178,154,255],'f')*w; fmat[:,1738:] = [190,110,10]; fnor[:,1738:] = [0,0,1]
        alb[B:,:1760],orm[B:,:1760],full[B:,:1760] = fin,fmat,fnor
        cell,mat8 = Image.fromarray(np.clip(alb,0,255).round().astype('u1')),Image.fromarray(np.clip(orm,0,255).round().astype('u1'))
        if not c:
            full /= np.linalg.norm(full,axis=-1,keepdims=True); normal = Image.fromarray(np.rint(127.5+127.5*full).astype('u1'))
            normal.save(dst/'normal.png'); normal.save(dst/'nor.jpg',quality=96,subsampling=0); cell.save(dst/'color.png'); mat8.save(dst/'material.png')
        colors.paste(cell,(c%2*W,c//2*H)); materials.paste(mat8,(c%2*W,c//2*H))
    colors.save(dst/'alb.webp',quality=94,exact=True); materials.save(dst/'orm.jpg',quality=95,subsampling=0)
    print(name,C['coats'],colors.size)


def scales(s, a, b, half, K, grain, rows=36, pitch=.027):
    """神仙鱼的鳞片几何：错开的六角鳞，每片中心、朝向各异。整齐的鳞格像蛇皮，按行画亮条又像横纹布。
    返回每片鳞的随机数、鳞缘和切空间倾角。所有花色共用一份，因为法线图只有一张。
    half 是体高的一半。图集竖向比横向压得扁，着色器按高度场换算法线，竖直倾角要先乘上这个比例才是真实角度。"""
    row = (1-b)/2*rows+.75*grain(5,8)+.22*grain(18,34); col = s/pitch+.55*grain(6,11)
    pick = lambda c,l,p,q: np.modf(np.abs(np.sin(c*p+l*q)*4375.85))[0].astype('f')
    d1 = np.full_like(row,9); d2 = d1.copy(); dx,dy,cell,line = (np.zeros_like(row) for _ in range(4))
    for u in (-1,0,1):
        lane = np.floor(row)+u; base = np.floor(col-.5*np.mod(lane,2))
        for v in (-1,0,1):
            c = base+v; x = col-(c+.5+.5*np.mod(lane,2)+.22*(pick(c,lane,12.99,78.23)-.5)); y = row-(lane+.5+.26*(pick(c,lane,39.35,11.13)-.5)); d = np.hypot(x,y)
            near = d<d1; d2 = np.where(near,d1,np.minimum(d2,d)); dx,dy,cell,line = np.where(near,x,dx),np.where(near,y,dy),np.where(near,c,cell),np.where(near,lane,line); d1 = np.where(near,d,d1)
    one,two,three = pick(cell,line,26.65,43.71),pick(cell,line,53.98,17.17),pick(cell,line,7.13,91.37)
    wave = np.clip(.75*grain(5,8)+.45*grain(12,20),-1.6,1.6)            # 皮肤起伏让一片片鳞同时朝向灯光，转身时亮斑整片扫过
    on = fade((s-.19)*10)*fade((.995-s)*22)*fade((.985-np.abs(b))*14)
    lift = np.clip(.80+.50*wave+.75*(one-.5),.10,1.7)                   # 成片起伏叠上每片鳞自己的翘度
    up = on*(.16*lift-1.35*lift*dy)                                     # 朝背侧的倾角：鳞的上缘翘起约 40°，正好把顶灯折向镜头，下半片映着暗处
    fore = on*(.10*grain(6,10)+.30*(two-.5)+.45*dx)
    up = up*np.clip(1950*np.pi*half*np.abs(np.sin(a))/(360*K),1,4)
    edge = 1-fade((d2-d1)*3.6)
    return dict(on=on,edge=edge,aft=edge*fade((np.abs(dx)-.75*np.abs(dy))*5),wave=wave,one=one,three=three,**{k:cv2.GaussianBlur(np.asarray(v,'f'),(0,0),1.1) for k,v in (('x',fore),('y',-np.sign(a)*up))})   # 柔化鳞片交界，微距里不出锯齿


def unbar(rgb, rho, s, fleck):
    """神仙鱼旧图的黑带断成几截，先擦掉：暗处换成周围银鳞的低频颜色，鳞缘留一点。眼睛周围和吻端不动。"""
    l = cv2.GaussianBlur(rgb.mean(-1),(0,0),3); far = fade((rho-1.12)*6)*fade((s-.10)*20); ok = (l>92).astype('f')*(rho>1.3)
    low = lambda v: cv2.resize(cv2.GaussianBlur(cv2.resize(v,None,fx=.125,fy=.125,interpolation=cv2.INTER_AREA),(0,0),14),v.shape[1::-1],interpolation=cv2.INTER_CUBIC)
    base = np.stack([low(rgb[...,k]*ok) for k in range(3)],-1)/np.maximum(low(ok),.02)[...,None]
    dark = cv2.GaussianBlur(fade((.80-l/np.maximum(base.mean(-1),40))*6),(0,0),4)
    w = (np.clip(dark*1.8,0,1)*far)[...,None]
    return rgb+(base*(1+.06*fleck)[...,None]-rgb)*w


# 每条鱼的带宽、带位略有差别：过眼带、体中带、后带的宽度倍率，体中带前后错开，后带上部前方那截短带的深浅。
BARS = [(1,1,1,0,.75),(.9,.80,1.18,.012,0),(1.1,1.16,.94,-.010,1),(1,.92,1.08,.006,.45),(.92,1.05,1,-.004,.9)]


def bars(c, s, b, z, up, S, clouds, fleck):
    """野生型神仙鱼的竖带，按实拍侧照量的位置：颈背斜到眼后的一块，眼下一道浅的，体中一条，背鳍到臀鳍一条最宽，尾柄末端一块。
    边界跟着鳞片错落，不是直线。"""
    k0,k1,k2,shift,extra = BARS[c]; s = s+.007*(S['three']-.5)*S['on']+.003*fleck+.004*clouds
    band = lambda mid,half,soft=.007: fade((half-np.abs(s-mid))/soft+.5)
    at = lambda *p: np.interp(-b,[-q[0] for q in p],[q[1] for q in p])
    mid = band(at((1,.520),(.45,.500),(0,.478),(-.5,.450),(-1,.425))+shift,at((1,.046),(.3,.036),(-.4,.032),(-1,.024))*k1)*np.clip(.94+.10*clouds,0,1)
    rear = band(at((1,.800),(.4,.812),(0,.806),(-.5,.765),(-1,.700)),at((1,.036),(.3,.053),(-.4,.052),(-1,.040))*k2)
    nape = band(np.interp(z,[-.05,.02,.10,.20,.30],[.292,.300,.298,.276,.250]),np.interp(z,[-.05,.02,.10,.20,.30],[.016,.030,.036,.034,.030])*k0)*fade((z+.052)/.012)
    cheek = .62*band(np.interp(z,[-.24,-.06],[.212,.196]),.013*k0,.014)*fade((-.030-z)/.02)*fade((z+.22)/.05)
    short = .85*extra*band(np.full_like(s,.700),.013,.012)*fade((b-.62+.05*fleck)*7)
    stub = .97*band(np.full_like(s,.985)-.010*b,.030,.008)                # 尾柄末端的黑斑，接着尾鳍根上那一截
    return np.clip(np.maximum.reduce([.97*mid,.985*rear,.97*nape,cheek,short,stub]),0,1)


def foil(body, mat, nor, b, S):
    """神仙鱼的银箔鳞。底色只留灰银和极淡的鳞缘，明暗交给每片鳞的朝向：反光层厚、底色暗，才像金属。"""
    l = body.mean(-1); on = S['on']*fade((l-62)/70); back = fade((b-.10)*1.25)[...,None]
    pale = np.array([188,180,158],'f'); base = pale+(np.array([138,120,74],'f')-pale)*back
    base = base*(.45+.55*l/np.maximum(cv2.GaussianBlur(l,(0,0),40),30))[...,None]*(1-.10*S['edge']+.12*(S['three']-.5))[...,None]
    body = body+(base-body)*(.90*on)[...,None]
    mat = mat.copy(); mat[...,2] += (np.clip(188+26*S['wave']+50*(S['three']-.5)-16*S['edge'],80,240)-mat[...,2])*on
    mat[...,1] += (np.clip(92+34*(S['one']-.5),60,130)-mat[...,1])*on
    nor = nor/np.maximum(nor[...,2:],.3); keep = 1-.6*S['on']; nor[...,0] = nor[...,0]*keep+S['x']; nor[...,1] = nor[...,1]*keep+S['y']
    return body,mat,nor


def tune(name, coat, rgb, G):
    """各鱼的躯干补画，照头部特写和俯视实拍改。"""
    s,b,z,a = G['s'],G['b'],G['z'],G['a']; clouds,fleck = G['clouds'],G['fleck']
    def tint(rgb, color, w, keep=.75):
        """换色相、留明暗：把颜色乘到原图亮度上，keep 是保留原图反差的比例。"""
        l = rgb.mean(-1,keepdims=True); m = np.array(color,'f')*(1-keep+keep*l/150)
        return rgb+(m-rgb)*np.clip(w,0,1)[...,None]
    def even(rgb, w, target, sigma=90):
        """旧图里拍进去的明暗按低频亮度除掉，让光照自己打。"""
        l = cv2.GaussianBlur(rgb.mean(-1),(0,0),sigma)[...,None]; return rgb*(1+(target/np.maximum(l,20)-1)*w)
    if name=='ytang':
        rgb = even(rgb,.80*(1-fade((1.7-G['rho'])*3))[...,None],162); rgb = tint(rgb,[240,212,4] if coat=='柠黄' else [240,180,0],.80,.9); rgb[...,2] *= .30
        rgb = rgb+(np.array([236,234,222],'f')-rgb)*(.92*fade((1-((s-.950)/.024)**2-((z-.047)/.0075)**2)*3))[...,None]   # 尾柄棘
    if name=='chromis':                                               # 背部青绿、腹侧银白带淡紫，黄昏色的个体更绿
        rgb = tint(rgb,[190,206,208],.82*fade((-b-.02+.10*clouds)*1.5)); rgb = tint(rgb,[60,176,150] if coat=='青绿' else [58,168,178],.42*fade((b+.1)*1.8))
    if name=='harlequin':
        rgb = rgb+(np.array([176,122,88],'f')*(1+.08*fleck)[...,None]-rgb)*(.80*fade((.060-s)*22))[...,None]   # 吻端铜褐，旧图这里只剩眼前的暗影
    if name=='harlequin':                                             # 旧图曝光偏白。体侧铜橙，腹线留银白，黑楔不动
        lit = fade((rgb.mean(-1)-88)/50); side = fade((b+.72)*1.9)*lit
        rgb = tint(rgb,[190,98,50] if coat=='橙' else [160,88,54],(.62 if coat=='橙' else .70)*side)
        rgb = tint(rgb,[160,70,28] if coat=='橙' else [126,62,34],.72*lit*fade((b-.25)*2.2)); rgb = rgb*(1-.45*(fade((G['pin']-1.5)*3)*fade((.15-s)*16)))[...,None]
    if name=='tanichthys':                                            # 背橄榄褐、体侧淡金带粉，腹部仍是银白
        base = (np.array([128,104,68] if coat=='金线' else [112,110,86],'f')*(1+.10*fleck+.10*clouds)[...,None])
        belly = np.array([196,182,160],'f'); w = fade((b+.72)*1.7)[...,None]; skin = belly+(base-belly)*w
        rgb = rgb+(skin*(.45+.55*rgb.mean(-1,keepdims=True)/150)-rgb)*(.80*fade((s-.10)*14)+.35)[...,None]
        mid = np.interp(s,[.13,.40,.80,.97],[.017,.024,.013,.006]); line = z-mid                       # 眼后到尾柄的银线，下沿一条黑带
        run = fade((s-.13)*18)*fade((.965-s)*30)
        rgb = rgb+(np.array([232,214,158] if coat=='金线' else [214,226,230],'f')*(1+.10*G['pin'])[...,None]-rgb)*(.86*run*np.exp(-(line/.0085)**4))[...,None]
        rgb = rgb+(np.array([58,92,86],'f')-rgb)*(.55*run*np.exp(-((line+.012)/.0042)**2))[...,None]
        rgb = rgb+(np.array([30,28,30],'f')-rgb)*(.86*run*np.exp(-((line+.019)/.0062)**2))[...,None]
        dots = fade((G['pin']-1.15)*3)*fade((b+.62)*2); rgb = rgb*(1-.50*dots)[...,None]
        rgb = tint(rgb,[206,78,58],.62*fade((.066-s)*17)*(1-.35*fade((b-.55)*3)),.6)
        rgb = tint(rgb,[176,72,62],.55*fade((1-((s-.165)/.026)**2-((z+.018)/.030)**2)*1.6),.6)
        rgb = rgb+(np.array([26,22,24],'f')-rgb)*(.90*fade((1-((s-.972)/.017)**2-((z-mid)/.020)**2)*2.4))[...,None]
    if name=='cardinal':                                             # 腹缘银白，红色从鳃后渐起；背部橄榄褐压住旧图的灰
        rgb = tint(rgb,[208,206,200],.78*fade((-b-.70)*4.5)*fade((.62-s)*7)); red = fade((rgb[...,0]-rgb[...,2]-60)/60)
        rgb = tint(rgb,[214,34,20],.40*red); rgb = tint(rgb,[112,96,62],.55*fade((b-.62)*5))
    if name=='angelfish':                                            # 旧图头背偏芥末黄，野生型是银底带橄榄金，条纹不动
        l = rgb.mean(-1,keepdims=True); rgb = l+(rgb-l)*(.42-.30*fade((.20-s)*14))[...,None]; lit = fade((l[...,0]-46)/40)
        jowl = fade((.215-s)*14)*fade((-b-.12)*3.2)                    # 旧图鳃膜下缘有一道黑线，像第二张嘴，换成同色的细颗粒皮肤
        rgb = rgb+(np.array([158,152,132],'f')*(1+.07*G['pin']+.07*fleck)[...,None]-rgb)*(.94*jowl)[...,None]; lit = np.maximum(lit,jowl)
        rgb = rgb*(1+.20*lit)[...,None]; rgb = tint(rgb,[132,124,96],.60*lit*fade((b-.05)*1.6)); rgb = tint(rgb,[196,196,190],.45*lit*fade((.1-b)*1.6))
        rgb = tint(rgb,[98,90,70],.88*lit*fade((.32-s)*8)*fade((b+.20)*1.7),.45)      # 额顶和吻是橄榄褐，不是奶白
        rgb = tint(rgb,[84,78,60],.70*lit*fade((b-.62)*3.2),.5)       # 背脊一线最深，往下转银
    if name=='panda':                                                 # 吻端旧图拉花，补上皮肤颗粒。体色是带粉的米褐，黑斑不动
        lit = fade((rgb.mean(-1)-70)/60); rgb = tint(rgb,[178,134,104],.55*lit*fade((b+.95)*1.5),.85)
        w = fade((.088+.052*fade((b-.45)*3)+.006*fleck-s)*30)*np.maximum(fade((b+.80)*3),fade((.050-s)*40)); tip = fade((s-.012)*28)          # 额头隆起处旧图被拉长，换成同色皮肤：顶上深、往唇边淡
        skin = np.array([186,152,120],'f')+(np.array([142,108,78],'f')-np.array([186,152,120],'f'))*fade((b-.15)*1.4)[...,None]
        rgb = rgb+(skin*(1+(.07*G['pin']+.07*fleck+.05*clouds)*tip)[...,None]-rgb)*(.94*w)[...,None]
    if name=='bitterling': rgb = rgb+(np.array([150,142,130],'f')*(1+.06*G['pin']+.06*fleck)[...,None]-rgb)*(.55*fade((.085-s)*16)*fade((b+.9)*2))[...,None]
    if name=='bitterling' and coat=='雄鱼':
        # 婚姻色：体侧粉红，背部青蓝闪光，鳃盖紫红，鳃后一粉一青两道竖斑，尾柄中线一条青线，尾基橙红。
        side = fade((.62-b)*2.6)*fade((s-.16)*9); low = fade((.42-b)*.85)[...,None]; aft = fade((s-.42)*2.2)[...,None]
        rose = np.array([150,84,142],'f')*(1-low)+np.array([190,112,138],'f')*low; rose = rose*(1-.55*aft)+np.array([164,116,150],'f')*.55*aft      # 上半侧偏紫，往腹部转粉，尾半截发灰
        l = rgb.mean(-1,keepdims=True); rgb = rgb+(rose*(.25+.75*l/150)-rgb)*(.80*side*(1-.45*fade((-b-.62)*4)))[...,None]
        P = G['plates']; rgb = rgb*(1+(.12*(P['three']-.5)-.46*P['aft']*(.35+.65*P['one'])*fade((b+.62)*1.8))*P['on']*fade((.80-b)*4))[...,None]                     # 每片鳞后缘一道深边，深浅各异
        rgb = tint(rgb,[44,116,128],.72*fade((b-.38)*2.2)*fade((s-.14)*7)*(.72+.28*clouds.clip(-1,1)))
        rgb = tint(rgb,[136,72,140],.70*fade((1.15-((s-.182)/.050)**2-((z+.045)/.090)**2+.25*fleck+.25*clouds)*.9))
        bend = s-.05*(z-.02)
        rgb = tint(rgb,[196,104,108],.62*np.exp(-((bend-.262-.006*clouds)/.026)**2)*fade((1-((z-.03)/.12)**2)*2))
        rgb = tint(rgb,[52,140,146],.80*np.exp(-((bend-.312-.006*fleck)/.016)**2)*fade((1-((z-.04)/.11)**2)*2)*fade(.75+.35*fleck))
        line = np.exp(-((z-.012)/(.0045+.008*np.clip((s-.55)/.4,0,1)))**2)*fade((s-.50)*6)*fade((.955-s)*24)
        rgb = tint(rgb,[44,126,140],.85*line,.5)
        rgb = tint(rgb,[214,96,62],.80*fade((s-.905+.01*fleck)*22)*np.exp(-((z-.008)/.046)**2),.5)
        rgb = tint(rgb,[196,120,112],.35*fade((-b-.55)*3)*fade((.50-s)*5))
    elif name=='bitterling':
        rgb = tint(rgb,[142,150,118],.55*fade((b-.1)*1.6)); rgb = tint(rgb,[186,184,162],.35*fade((.3-b)*2))
        rgb = tint(rgb,[196,176,84],.55*fade((G['pin']*.5+fleck-.7)*2)*fade((.24-s)*9)*fade((b+.1)*3))
    return rgb


def tune_fin(name, coat, fin, mat, parts, t, grain):
    a = lambda f: parts[f]['m']
    if name=='pearl':                                                 # 触丝一色橙红，梢端转淡
        m = a('Pelvic'); fin[m,:3] = np.stack([206-20*t,96+30*t,44+34*t],-1)[m]; fin[m,3] = 235; mat[m] = [150,110,20]
    if name=='angelfish':                                             # 鳍膜烟灰带暖、透明，只留明暗；腹丝淡青白，基部深
        v = fin[...,:3].mean(-1,keepdims=True); fin[...,:3] = (v+(fin[...,:3]-v)*.22)*np.array([1.06,1,.84]); m = a('Dorsal')|a('Anal')
        fin[m,3] = (fin[...,3]*(1-.30*t))[m]
        for f,mid,half in (('Dorsal',.806,.052),('Anal',.715,.060)):    # 体侧那条宽带顺着鳍条接进背鳍、臀鳍，往梢上散开变淡
            ink = np.where(a(f),fade((half*(1+.5*t)-np.abs(parts[f]['root']-mid))/.022+.5)*np.clip(1.05-.75*t,0,1),0)[...,None]
            fin[...,:3] += (np.array([24,21,19],'f')-fin[...,:3])*.90*ink; fin[...,3] += (np.maximum(fin[...,3],236)-fin[...,3])*(ink[...,0]*(1-.45*t))
        P = parts['Caudal']; ink = np.where(P['m'],fade((.036-np.abs(P['s']-1.030+.25*P['z']**2))/.012+.5),0)[...,None]   # 尾基黑斑
        fin[...,:3] += (np.array([20,18,17],'f')-fin[...,:3])*.95*ink; fin[...,3] += (np.maximum(fin[...,3],248)-fin[...,3])*ink[...,0]; mat[...,2] *= 1-.8*ink[...,0]
        m = a('Pelvic'); fin[m,:3] = np.stack([132+76*t,138+78*t,122+84*t],-1)[m]; fin[m,3] = 235; mat[m] = [170,110,16]
    if name=='ytang':
        v = fin[...,:3].mean(-1,keepdims=True); fin[...,:3] = np.where(fin[...,2:3]>170,fin[...,:3],.4*fin[...,:3]+.6*v*np.array([1.62,1.30,.04])); fin[...,2] *= .45
    if name=='mandarin':                                              # 胸鳍是透明的扇，只有鳍条带淡蓝
        m = a('Pectoral'); fin[m,3] *= .34; v = fin[...,:3].mean(-1,keepdims=True); fin[m,:3] = (.45*fin[...,:3]+.55*v*np.array([.92,1.06,1.10]))[m]
    if name=='bitterling' and coat=='雄鱼':
        for f,c,w in (('Dorsal',[150,120,122],.35),('Anal',[206,126,128],.55),('Caudal',[224,92,54],.85)):
            m = a(f); v = fin[...,:3]; k = w*(fade((.52-t)*3.4)*np.exp(-((parts[f]['z']-.008)/.05)**2) if f=='Caudal' else 1)
            fin[m,:3] = (v+(np.array(c,'f')*(.35+.65*v.mean(-1,keepdims=True)/110)-v)*np.broadcast_to(k,v.shape[:2])[...,None])[m]
    return fin,mat


if __name__=='__main__':
    bake(sys.argv[1])
