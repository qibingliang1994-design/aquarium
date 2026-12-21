"""原创野生型神仙鱼图集（银黑条纹、红眼）。布局、通道和输出文件与 clown_maps.py 一致。
躯干 x=48+3900*s，y=752±720*theta/pi：s 吻端 0 到尾柄 1，theta 背 0、体中 pi/2、腹 pi。
花纹和鳞片先换算到体长为 1 的体表坐标再画，高体形展开后鳞片大小仍均匀。
实拍只用于量比例和看形态，不取任何像素。
"""
import json
import os
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys
import numpy as np
from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parent))
import objnoise
import eyemap

# AQ_ANGEL_DST 只给离线候选用，默认写回资源目录。
DST = Path(os.environ.get('AQ_ANGEL_DST') or Path(__file__).resolve().parents[2]/'public/assets/models/studio/fish_angelfish')
W,H,BODY,TURN = 4096,2048,1504,1440

# 背腹缘取多作者量测的中位轮廓，再放大到体高 0.85 SL。
STATION = np.r_[0,np.arange(1,20)*.05,1.04]
BACK = 1.037*np.array([.012,.046,.089,.142,.193,.227,.256,.284,.305,.322,.337,.353,.350,.342,.334,.297,.247,.168,.105,.082,.088])
BELLY = -1.037*np.array([.018,.068,.122,.168,.215,.266,.319,.350,.365,.373,.392,.417,.446,.476,.483,.454,.337,.229,.157,.103,.098])


def fade(x):
    t = np.clip(x,0,1)
    return t*t*(3-2*t)


def mix(a, b, k):
    k = np.asarray(k)
    return a+(np.asarray(b,'f')-a)*(k[...,None] if k.ndim else k)


def join(a, b, k=.012):
    """两块色素平滑相连，接头处没有尖角。"""
    h = np.maximum(k-np.abs(a-b),0)/k
    return np.minimum(a,b)-h*h*k*.25


def scale_field(u, q):
    """覆瓦鳞。前鳞盖后鳞，隔行错半格。返回鳞号随机数、到游离后缘的距离、行内偏移。"""
    best = None
    for row in (np.floor(q),np.floor(q)+1):
        d = q-row
        rear = .5*(row%2)+.62*np.sqrt(np.maximum(1-.92*d*d,0))
        n = np.ceil(u-rear)
        gap,center = n+rear-u,n+.5*(row%2)
        if best is None:
            best = [center,gap,d,n,row]
        else:
            front = center<best[0]
            best = [np.where(front,b,a) for a,b in zip(best,(center,gap,d,n,row))]
    _,gap,d,n,row = best
    return hashed(row,n,0),gap,d,(row,n)


def hashed(row, n, k):
    """逐鳞色调。鸟嘌呤片层厚薄因个体而异，同一鳞位在不同个体上亮暗不同。"""
    tone = np.sin(row*12.9898+n*78.233+k*37.719)*43758.547
    return tone-np.floor(tone)-.5


def bake():
    DST.mkdir(parents=True,exist_ok=True)
    rng = np.random.default_rng(2112)
    alb = np.full((H,W,4),255,np.uint8)
    orm = np.zeros((H,W,3),np.uint8)
    nor = np.empty_like(orm)
    nor[:] = [128,128,255]

    def write(box, color, thick, rough, silver, alpha=1):
        a = alb[box]
        a[...,:3] = np.clip(color,0,255)
        a[...,3] = np.clip(np.asarray(alpha)*255,0,255)
        for i,v in enumerate((thick,rough,silver)):
            orm[(*box,i)] = np.clip(np.asarray(v)*255,0,255)

    def bump(box, dx, dy):
        n = np.stack([-dx,dy,np.ones_like(dx)],-1)
        nor[box] = 127.5+127.5*n/np.linalg.norm(n,axis=-1,keepdims=True)

    def grain(rows, cols, height=TURN, width=W, loop=True):
        """平滑随机场，单位方差。躯干的纵向首尾相接，腹缝两侧连续。"""
        g = np.pad(rng.normal(size=(rows,cols)).astype('f'),((3,3),(0,0)),mode='wrap' if loop else 'edge')
        f = np.asarray(Image.fromarray(g).resize((width,height),Image.Resampling.BICUBIC,box=(0,3,cols,rows+3)))
        return (f-f.mean())/f.std()

    # ---- 体表坐标：X 体长向，Y 高度，arc 沿体表的弧长 ----
    X = np.broadcast_to((np.arange(W,dtype='f')-48)/3900,(TURN,W))
    ang = (np.arange(32,32+TURN)-752)*np.pi/720
    back,belly = np.interp(X[0],STATION,BACK),np.interp(X[0],STATION,BELLY)
    half,mid = (back-belly)/2,(back+belly)/2
    thick = .084*np.interp(X[0],[0,.12,.3,.45,.65,.85,1,1.04],[.12,.55,.95,1,.82,.42,.22,.16])
    th = np.arange(721)*np.pi/720
    step = np.hypot(half*np.sin(th)[:,None],thick*np.cos(th)[:,None])*np.pi/720
    run = np.cumsum(step,0)
    run = run[360]-run
    k = np.abs(np.arange(32,32+TURN)-752)
    arc,pitch = (run[k]+mid).astype('f'),step[k].astype('f')
    Y = (mid+half*np.cos(ang)[:,None]).astype('f')
    side = np.where(ang<0,-1,1)[:,None]
    # 两侧鳞列在体侧错开，在背、腹中线处渐变为同相，左右鳞片在中线上对合而非错位。
    stagger = np.sin(ang)[:,None]
    up = (Y-mid)/half
    broad,patch,skin,fine = [grain(*n) for n in ((14,6),(60,24),(210,84),(720,300))]
    grit = rng.normal(size=(TURN,W)).astype('f')
    # 头部周长向吻端收窄，图集空间的颗粒贴上去会被拉成朝口裂汇聚的细丝。头部改在体表三维坐标取样。
    Z = (thick*np.sin(ang)[:,None]).astype('f')
    headNoise = fade((.36-X)*7)
    patch,skin,fine,grit = [objnoise.blend(f,X,Y,Z,cell,seed,headNoise)
                            for f,cell,seed in ((patch,.030,11),(skin,.0095,12),(fine,.0030,13),(grit,.0009,14))]

    # ---- 头：鳃盖、前鳃盖沟、颊部细鳞、吻部光皮 ----
    eye = float(np.interp(.209,X[0],mid)+np.interp(.209,X[0],half)*np.cos(1.28))
    orbit = np.hypot(X-.209,Y-eye)/.059
    def arch(x, y, rx, ry):
        e = np.hypot((X-x)/rx,(Y-y)/ry)-1
        return e*min(rx,ry),fade((X-x+.2*rx)/(.6*rx))
    gill,open_ = arch(.246,-.105,.130,.182)
    open_ = open_*fade((.075-Y)*25)
    pre,bend = arch(.222,-.085,.088,.142)
    bend = bend*fade((.02-Y)*22)
    # 鳃盖后缘之后、颈背斜线之后才是大鳞，交界正好落在鳃缝上。
    head = np.maximum(fade(.5-gill*160)*fade((.10-Y)*25),fade((.285+.22*(Y-.08)-X)*30)*fade((Y-.05)*25))
    head = np.maximum(head,fade((.25-X)*25))
    bare = np.maximum(fade((.155-X+.10*np.abs(Y))*22),fade((1.5-orbit)*3))
    gillLine = np.exp(-(gill/.0042)**2)*open_
    gillRim = np.exp(-((gill+.010)/.0065)**2)*open_
    preLine = np.exp(-(pre/.0035)**2)*bend
    preRim = np.exp(-((pre+.008)/.006)**2)*bend
    nostril = np.hypot((X-.095)/.0065,(Y-.055)/.0050)
    pit = fade(1.35-nostril)

    # ---- 鳞：纵列约 36、横列约 29，细鳞用在颊部和鳃盖 ----
    warp = .10*patch+.22*broad
    # 鳞片尺寸和朝向逐区漂移：位移场的梯度就是局部旋转和缩放，约 ±12° / ±15%。
    flowU,flowV = grain(6,9),grain(6,9)
    dense = 1+.13*up*up+.10*fade((.30-X)*5)
    # 尾柄收窄处鳞列部分随轮廓靠拢，鳞片变小，不被陡坡切成长条。
    girth = run[0]-run[-1]
    follow = np.where(X[0]>.70,np.sqrt(np.interp(.70,X[0],girth)/girth),1)
    rows = ((arc-mid)*follow+np.where(X[0]>.70,np.interp(.70,X[0],mid)+(mid-np.interp(.70,X[0],mid))*.6,mid)).astype('f')
    tone,gap,off,ids = scale_field(X/.0270*dense*(1+.25*fade((X-.70)*3)*(X-.70))+warp*.5+.30*flowU,rows/.0150*dense+warp+.37*stagger+.30*flowV)
    tone2,gap2,off2,ids2 = scale_field(X/.0165+warp*.4,arc/.0098+warp+.21*stagger)
    small = head>.5
    tone,gap,off = [np.where(small,b,a) for a,b in ((tone,tone2),(gap,gap2),(off,off2))]
    show = (1-bare)*np.where(small,.62,1)*(1-.55*fade((X-.95)*18))
    show = show*(1-.9*np.maximum(gillLine,preLine))
    dome = (1-np.clip(gap,0,1))**.8*fade(gap/.13)*(1-.35*off*off)
    lip = np.exp(-(gap/.055)**2)                     # 游离缘下的细影
    crest = np.exp(-((gap-.20)/.11)**2)*(1-.6*off*off)
    ridges = np.sin(gap*46+off*off*9)*(1-fade((gap-.55)*4))
    # 侧线分两段：前段随背缘上拱，后段沿尾柄中轴。每片鳞上一根短管。
    upper = np.interp(X,[.34,.45,.60,.74,.80],[.075,.150,.172,.135,.10])
    tube = np.where(X<.78,np.abs(Y-upper),np.abs(Y-.004))
    tube = np.exp(-(tube/.0032)**2)*fade((X-.345)*60)*fade((1-X)*30)*fade((gap-.12)*9)*fade((.75-gap)*9)
    size = np.where(small,.0011,.0021)
    # 鸟嘌呤晶层不是平面：每片鳞的反光板各自偏一点，整片体侧还有缓慢的起伏。
    tiltA,tiltB = hashed(*ids,7),hashed(*ids,9)
    tilt = np.where(small,0,(.9*tiltA*(gap-.5)+.9*tiltB*off)*fade(gap/.10)*fade((1-gap)/.10))
    swell = .0030*broad+.0009*patch
    relief = size*(dome+.018*ridges+tilt)*show+swell*(1-bare)+.0011*tube-.0042*gillLine+.0018*gillRim-.0026*preLine+.0012*preRim
    relief = relief-.005*pit+.00011*skin*bare+.00005*fine
    wrap = (np.arange(BODY)-32)%TURN
    tall = relief[wrap]
    bump(np.s_[:BODY,:],np.gradient(tall,axis=1)*3900,np.gradient(tall,axis=0)/pitch[wrap])

    # ---- 底色：冷灰背、中性银侧、亮白腹，逐鳞明暗不同 ----
    base = np.zeros((TURN,W,3),'f')+np.array([166,170,173],'f')
    base = mix(base,[216,218,216],fade((-up-.10)*1.5))
    dorsal = fade((up-.34+.05*broad)*1.65)
    # 野生型背部是橄榄褐，向体侧过渡成银，腹部亮白：三段明暗拉开，体侧才不像一张平涂的浅灰釉面。
    base = mix(base,[86,84,68],.90*dorsal)
    base = mix(base,[138,134,112],.34*fade((up-.10+.04*broad)*2.2)*(1-dorsal))
    base = mix(base,[150,160,170],.22*fade((patch+.1)*.6)*fade((up+.1)*1.4)*(1-head))
    cheek = head*fade((.35-up)*2)
    base = mix(base,[196,202,206],.55*cheek)
    base = mix(base,[80,82,82],.72*fade((.085-X)*15)+.55*fade((.22-X)*8)*fade((up-.35)*2.4))
    base = mix(base,[186,190,192],.28*gillRim+.22*preRim)
    lid = base
    freckle = fade((-fine-1.35)*1.8)*(bare*.45*fade((X-.05)*9)+.26*dorsal)

    def scales_of(k):
        """逐鳞色调随个体换种子，鳞形、鳞列和法线仍共用。"""
        tone = np.where(small,hashed(*ids2,k),hashed(*ids,k))
        # 少数鳞片带青蓝或金色反光，颊部偏青。
        glint = fade((np.abs(tone)-.22)*4)*show*(1-dorsal*.6)*fade(.45+.5*patch)
        base = mix(lid,[140,186,210],.30*glint*(tone>0)+.16*cheek*fade(skin*.6))
        base = mix(base,[214,198,160],.22*glint*(tone<0))
        shade = 1+show*(.22*tone+.17*crest-.21*lip+.02*ridges)+.020*broad+.022*patch+.016*skin+.012*fine
        shade = shade-.50*gillLine-.30*preLine-.75*pit-.20*tube-.20*fade((1.22-orbit)*5)+.008*grit
        # 晶层厚薄成片变化：反光强弱跟着中频斑块和逐鳞色调走，不是一张均匀的金属片。
        silver = (.66+.20*tone*show+.13*crest*show+.10*patch+.05*broad)*(1-.55*dorsal)*(1-.45*bare)+.10*cheek
        silver = silver*(1-.6*lip*show)*(1-.8*gillLine)*(1-pit)+.05*gillRim
        # 色素按鳞片进退，带缘呈锯齿。
        ragged = .0048*tone*show+.0016*patch+.0010*skin+.0012*broad
        return tone,base,shade,silver,ragged

    # ---- 色带：有符号距离，单位 SL ----
    def band(center, width, low=-9, high=9):
        """low/high 是断带两端的高度，端头圆收。"""
        dx = np.abs(X-center)
        dy = np.maximum(np.maximum(low-Y,Y-high),0)
        return np.hypot(dx,dy)-width if np.ndim(width)==0 else np.hypot(dx,dy*.8)-width

    def blob(x, y, rx, ry):
        return (np.hypot((X-x)/rx,(Y-y)/ry)-1)*min(rx,ry)

    def coat(k):
        sl,sr = side<0,side>0
        def per(left, right):
            return np.where(sl,left,right)
        tone,base,shade,silver,ragged = scales_of(k)
        # 第二、三带的位置和倾角逐尾独立，幅度在野生个体约 ±3% SL 之内。
        shift = (0,.024,-.022,.004,-.026,.020)[k]
        tilt = (.075,.095,.058,.052,.092,.068)[k]
        back3 = (0,-.018,.020,-.030,.014,-.010)[k]
        tilt3 = (.085,.068,.102,.096,.064,.080)[k]
        wide = (1,.90,1.10,1.02,.94,1.08)[k]
        two = .495+shift+tilt*Y+.006*np.sin(Y*11+k)
        three = .790+back3+tilt3*Y-.22*Y*Y*(Y<0)+.005*np.sin(Y*9+k*2)
        w2 = wide*(.0285+.010*Y)
        w3 = wide*(.041+.012*np.abs(Y))
        # 眼带从颈背穿过眼睛到颊下，两侧在背中线相接。
        drop = Y-eye
        first = np.where(drop>0,.209+.34*drop,.209+.20*drop)
        d1 = band(first,.030+.05*np.maximum(drop,0)-.05*np.maximum(-drop,0),-.215+.02*k%.05)
        d4 = band(.978+.12*(Y+.01)**2,.022*wide)
        d2,d3 = band(two,w2),band(three,w3)
        extra = np.full_like(X,9)
        if k==1:          # 第二带中段断开，两侧缺口错位
            hole,half = per(-.045,-.13),per(.045,.085)
            d2 = np.minimum(band(two,w2,high=hole-half),band(two+.006,w2,low=hole+half))
        if k==2:          # 第二带只剩背侧半截，左长右短，另有腹侧孤点
            d2 = band(two,w2,low=per(-.13,.06))
            extra = np.where(sr,blob(.478,-.20,.020,.034),9)
        if k==3:          # 第三带向背侧分叉；一侧第二带腹侧消失，中段只留一条孤立短带
            arm = band(three-.105*fade((Y-per(-.03,.06))*5.5),.021,low=-.10)
            d3 = join(d3,arm,.02)
            # 另一侧在腹部前收尾，两侧色带都不跨腹中线。
            d2 = np.where(sr,np.minimum(band(two,w2,low=.07),band(two-.004,w2*.92,low=-.25,high=-.080)),band(two,w2,low=-.33))
        if k==4:          # 一侧第二带分成双股后再合拢，围住一块银色；另一侧只略为加宽
            c = per(-.09,-.07)
            d2 = band(two,w2+per(.040,.012)*np.exp(-((Y-c)/.11)**2))
            d2 = np.where(sl,np.maximum(d2,-blob(.495+shift+tilt*c,c,.027,.10)),d2)
            extra = blob(.640,per(.17,.23),.014,.055)
        if k==5:          # 斜桥把第二、三带连成 H 形，第三带腹侧断开
            t = np.clip((X-.50)/.28,0,1)
            y0 = per(.03,-.05)
            bridge = np.hypot((X-(.50+.28*t)),(Y-(y0+per(.10,.13)*t)))-.017-.006*np.sin(t*9)
            d2 = join(d2,bridge,.03)
            cut = per(-.17,-.23)
            d3 = np.minimum(band(three,w3,low=cut+.074),band(three,w3,high=cut-.074))
            d3 = join(d3,bridge,.03)
        dist = np.minimum(np.minimum(d1,d2),np.minimum(d3,extra))+ragged
        # 尾柄暗带两缘按鳞缘羽化（约 1.5% SL 的过渡），不是一圈硬边的环；带后到肉鞘末端是与尾鳍根同色的银灰，鞘缘两侧不留明暗台阶。
        ink = np.maximum(fade(.5-dist*190),fade(.5-(d4+1.6*ragged)*55)*fade((X-.93)*30))
        dist = np.minimum(dist,d4+ragged)
        halo = np.exp(-(np.maximum(dist,0)/.012)**2)*(1-ink)
        # 野生型背侧的浅副带，只到体侧上半部。
        ghost = np.exp(-((X-.375-.1*Y-shift)/.018)**2)+np.exp(-((X-.645-.08*Y+shift)/.022)**2)
        ghost = .34*ghost*fade((up-.12)*2)*(1-ink)
        color = mix(base*shade[...,None],[72,74,76],np.clip(ghost+.12*halo+freckle,0,1))
        # 黑带里仍能看出鳞列和褐色底。
        dark = np.array([22,22,24],'f')*(1+show*(.42*crest+.30*tone-.40*lip)+.06*patch)[...,None]
        color = mix(color,dark,.965*ink)
        metal = silver*(1-.88*ink)*(1-.45*ghost)+.030*ink*crest*show
        rough = .25-.06*crest*show+.07*lip*show+.03*tone*show+.035*patch+.10*ink+.06*bare+.05*dorsal+.012*skin+.04*gillLine
        tissue = .92-.10*fade((X-.82)*6)-.10*head*(1-bare)+.05*ink
        # 图集缩小前滤掉腹缝两侧的高频色差。
        strip = np.arange(-24,24)%TURN
        for f in (color,metal,rough):
            s = f[strip]
            avg = (np.roll(s,1,0)+2*s+np.roll(s,-1,0))*.25
            m = fade(1-np.abs(np.arange(-24,24)+.5)/24).reshape(-1,*[1]*(f.ndim-1))
            f[strip] = s+(avg-s)*m
        # 肉鞘最后 2% SL 是包着尾鳍根的薄缘：鳞片反光和高光收掉，侧光下不在鞘缘亮出一圈细边。
        edge = fade((X-1.0)*45)
        metal = metal*(1-.85*edge)
        rough = rough+.25*edge
        write(np.s_[:BODY,:],color[wrap],tissue[wrap],rough[wrap],metal[wrap])
        return ink

    # ---- 鳍：各鳍共用一张展开图，s 前缘到后缘，t 鳍根到鳍尖 ----
    y,x = np.ogrid[:544,:3520]
    s,t = (x-32)/3456,(y-24)/496
    streak,cloud,blotch = [grain(n,m,544,3520,False) for n,m in ((5,520),(6,14),(34,60))]
    count = 34
    stops = np.cumsum(rng.uniform(.8,1.2,count+1))
    stops = (stops-stops[0])/(stops[-1]-stops[0])
    phase = np.interp(s[0],stops,np.arange(count+1))[None]+.05*t*cloud
    near = np.clip(np.rint(phase),0,count).astype(int)
    pick = lambda low,high: rng.uniform(low,high,count+1)[near]
    # 软条两次分叉，越向外越细。前缘两根是不分叉的硬棘。
    spine = fade((2.4-near)*1.5)
    one = .20*fade((t-pick(.30,.46))*3)*(1-spine)
    two = .085*fade((t-pick(.62,.78))*4)*(1-spine)
    d = np.abs(np.abs(phase-near)-one)-two
    width = pick(.060,.090)*(1-.45*t)*(1+.7*spine)
    ray = np.exp(-(d/width)**2)*pick(.82,1)
    core = np.exp(-(d/(width*.45))**2)
    knot = np.sin(t*2*np.pi*(34+pick(-3,3))+near*1.7)           # 鳍条节
    joint = fade((knot-.80)*5)*fade((t-.14)*6)*(1-spine)
    sheath = 1-fade((t-.055-.012*cloud-.05*ray)*8)               # 鳞鞘爬上鳍根，沿鳍条伸得更远
    # 膜上断续的烟色斑列，外段渐淡。相位沿鳍宽缓慢漂移，斑点止于鳍条两侧。
    drift = np.interp(phase,np.arange(count+1),np.cumsum(rng.normal(0,.55,count+1)))
    bars = fade(np.sin(t*2*np.pi*6.5+drift+.35*cloud)*.9+.10+.18*blotch)
    # 烟斑淡化成跨鳍条的连续薄雾，不再逐格断开成虚线。
    gapped = .65+.35*fade(1.25-np.abs(phase-np.floor(phase)-.5)*2.4)
    smoke = bars*gapped*fade((t-.18)*6)*(1-.65*t)*fade(.6+.8*blotch)*.40
    front = fade((.022-s)*50)
    # 膜是清水色的薄片：颜色偏冷、比鳍条暗，靠低不透明度透出背景。
    # 第 38 批把条间膜抬成银白、近体三分之一加实，特写和逆光下读成不透光的灰白纸片（N2 P0）。
    # 第 39 批回到玻璃膜：条间膜极低覆盖率、偏冷偏暗，结构靠纤细的半透明鳍条和沿鳍条渐淡的烟斑给出。
    tint = np.zeros((544,3520,3),'f')+np.array([118,128,132],'f')
    tint = mix(tint,[56,58,56],np.clip(.80*smoke,0,1))
    tint = mix(tint,[206,210,204],.78*ray*(1-.35*smoke))
    tint = mix(tint,[150,154,156],.85*sheath)
    tint = mix(tint,[84,86,84],.50*front+.12*joint*ray)
    tint *= (1+.025*streak+.03*cloud+.05*core)[...,None]
    # 膜先收，鳍条探出一小段，边缘不齐但保留抗锯齿过渡。
    film = 1-fade((t-.925-.012*cloud-.006*streak)*34)
    tips = 1-fade((t-pick(.955,.972))*42)
    # 鳍根一小段仍有细鳞和色素，很快薄成清膜。
    body = (1-fade(t*4-.10))**2
    cover = np.clip(.065-.02*t+.16*body+.26*smoke+.012*cloud,.04,1)*film
    # 鳍根处鳍条在网格上汇拢，不压低就叠成一圈白环。鳍条本身半透明，细而锐。
    strong = (.50-.14*t)*ray*tips*(.30+.70*fade((t-.08)*4.5))
    alpha = 1-(1-cover)*(1-strong)
    alpha = np.maximum(alpha,np.maximum(.95*sheath,.55*front*tips))
    alpha = np.where(t>.998,0,alpha)
    write(np.s_[BODY:,:3520],tint,np.clip(.12+.26*ray+.08*smoke+.60*sheath+.25*front-.06*t,0,.92),
          .30-.06*ray+.02*streak+.03*smoke,0,alpha)
    lift = 1.6*ray*(1-.35*joint)+.10*streak
    bump(np.s_[BODY:,:3520],np.gradient(lift,axis=1),np.gradient(lift,axis=0))

    # ---- 眼：野生型的眼带穿过虹膜，上半橙红、下半金银，瞳孔缘一圈细金环。画法见 eyemap.py ----
    rgb,pupil,rough,silver,lift = eyemap.paint(lambda n,m,h,w: grain(n,m,h,w,False),[196,144,72],[40,16,12],[208,158,74],[206,184,128],
        melanin=.02,dorsal=.20,wash=([190,40,20],lambda rho,up,blot: .16+.78*fade(up*1.3+.42+.25*blot)),bar=([24,18,18],.36,.16))
    write(np.s_[BODY:,3520:],rgb,pupil,rough,silver)
    lift = lift*.03
    bump(np.s_[BODY:,3520:],np.gradient(lift,axis=1),np.gradient(lift,axis=0))

    # ---- 两列三行花色。原始 4K 单格供 Blender 使用，法线各花色共用 ----
    w,h = 3840,1792
    colors,materials = Image.new('RGBA',(2*w,3*h)),Image.new('RGB',(2*w,3*h))
    pool,jobs = ThreadPoolExecutor(4),[]
    for k in range(6):
        coat(k)
        for pixels,target in ((alb,colors),(orm,materials)):
            target.paste(Image.fromarray(pixels).resize((w,h),Image.Resampling.LANCZOS),((k%2)*w,(k//2)*h))
        if not k:
            for name,pixels in (('color',alb),('material',orm),('normal',nor)):
                jobs.append(pool.submit(Image.fromarray(pixels.copy()).save,DST/(name+'.png')))
            Image.fromarray(nor).resize((w,h),Image.Resampling.LANCZOS).save(DST/'nor.jpg',quality=96,subsampling=0)
    jobs.append(pool.submit(colors.save,DST/'alb.webp',quality=96))
    jobs.append(pool.submit(materials.save,DST/'orm.jpg',quality=96,subsampling=0))
    for job in jobs:
        job.result()
    pool.shutdown()
    (DST/'atlas.json').write_text(json.dumps(dict(size=[2*w,3*h],rects=dict(body=[45,28,3656,1260]))))


if __name__=='__main__':
    bake()
