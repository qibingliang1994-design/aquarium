"""原创宝莲灯图集。布局与 clown_maps.py 相同，按 4096×2048 绘制后缩半，每格 2048×1024。
花纹按实拍测得的侧面坐标落笔：s 为吻端到尾柄的体长比例，h 为离体轴的高度（体长单位）。
参照只用于量位置和观察形态，没有取用照片像素。
"""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys
import numpy as np
from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parent))
import objnoise
import eyemap

DST = Path(__file__).resolve().parents[2]/'public/assets/models/studio/fish_cardinal'
W,H = 2048,1024
# 六尾实拍的背腹轮廓中位数，两端按吻和尾柄收口。
AT = [0,.02,.05,.10,.15,.20,.25,.30,.35,.40,.45,.50,.55,.60,.65,.70,.75,.80,.85,.90,.95,1.04]
BACK = [.012,.036,.059,.081,.095,.108,.127,.140,.150,.154,.159,.156,.142,.121,.111,.101,.090,.079,.069,.057,.050,.054]
BELLY = [-.012,-.036,-.060,-.087,-.108,-.122,-.134,-.146,-.155,-.158,-.158,-.154,-.152,-.144,-.133,-.115,-.086,-.057,-.042,-.040,-.046,-.052]


def fade(x):
    t = np.clip(x,0,1)
    return t*t*(3-2*t)


def mix(a, b, t):
    return a+(np.asarray(b,'f')-a)*t[...,None]


def normals(relief):
    dy,dx = np.gradient(relief)
    n = np.stack([-dx,dy,np.ones_like(dx)],axis=-1)
    return n/np.linalg.norm(n,axis=-1,keepdims=True)


def bake():
    DST.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(1956)
    alb = np.full((2*H,2*W,4),255,np.uint8)
    orm = np.zeros((2*H,2*W,3),np.uint8)
    nor = np.zeros((2*H,2*W,3),'f')
    nor[...,2] = 1

    def write(box, color, thick, rough, silver, alpha=1, alb=alb, orm=orm):
        y,x = box
        alb[y,x,:3] = np.clip(color,0,255)
        alb[y,x,3] = np.clip(np.asarray(alpha)*255,0,255)
        for i,v in enumerate((thick,rough,silver)):
            orm[y,x,i] = np.clip(np.asarray(v)*255,0,255)

    y,x = np.ogrid[:1504,:4096]
    wrap = (np.arange(1504)-32)%1440
    s = (x.astype('f')-48)/3900
    # 留边取腹缝对侧的值，所有花纹在 ±pi 处自然相接。
    a = ((wrap-720)*np.pi/720).astype('f')[:,None]
    b = np.abs(a)
    top,low = [np.interp(s[0],AT,v).astype('f')[None] for v in (BACK,BELLY)]
    h = (top+low)/2+(top-low)/2*np.cos(a)

    def grain(rows, cols, height=1440, width=4096):
        """指定格数的平滑随机场，单位方差，纵向首尾相接。"""
        g = np.pad(rng.normal(size=(rows,cols)).astype('f'),((3,3),(0,0)),mode='wrap')
        f = np.asarray(Image.fromarray(g).resize((width,height),Image.Resampling.BICUBIC,
                       box=(0,3,cols,rows+3)))
        return (f-f.mean())/f.std()

    broad,patch,skin,fine,glint = [grain(*n)[wrap] for n in ((10,12),(30,44),(90,130),(240,400),(480,1000))]
    # 吻端周长收窄，图集空间的颗粒贴上去会被拉成朝口裂汇聚的放射纹。头部改在体表三维坐标取样。
    girth = np.interp(s[0],[0,.04,.1,.2,.35,.5,.65,.8,.9,1.04],[.018,.036,.054,.062,.064,.058,.044,.029,.021,.013]).astype('f')[None]
    S,Hh,Zz = [np.broadcast_to(v,(1504,4096)).astype('f') for v in (s,h,girth*np.sin(a))]
    headNoise = fade((.26-S)*9)
    patch,skin,fine,glint = [objnoise.blend(f,S,Hh,Zz,cell,seed,headNoise)
                             for f,cell,seed in ((patch,.024,21),(skin,.0080,22),(fine,.0028,23),(glint,.0012,24))]
    # 色素细胞原是图集格点上的圆点，吻端会被拉成短线。吻部改用体表坐标里的圆斑。
    snoutDots = [fade((objnoise.noise3(S[:,:500],Hh[:,:500],Zz[:,:500],cell,seed)-1.55)*5) for cell,seed in ((.0045,31),(.0060,32))]
    def local(disc, k):
        out = disc*fade((S-.095)*60)
        out[:,:500] = np.maximum(out[:,:500],snoutDots[k]*(1-fade((S[:,:500]-.095)*60)))
        return out.astype('f')

    def dots(size, small, large):
        """抖动网格上的色素细胞。每格一粒且不越格，返回圆点与逐格随机数。"""
        n,m = 1440//size,4096//size+1
        j,i = wrap[:,None]//size,x//size
        r = rng.uniform(small,large,(n,m))
        cx,cy = [(r+(size-2*r)*rng.random((n,m)))[j,i] for _ in range(2)]
        d = np.hypot(x%size-cx,wrap[:,None]%size-cy)
        return fade((r[j,i]-d)/1.4+.5).astype('f'),rng.random((n,m)).astype('f')[j,i]

    # 色素点至少跨两个成品纹素，微距下才是圆点而不是方块。
    cells = [(local(d,0),c) for d,c in (dots(18,2.4,4.2),dots(24,3.0,5.6))]
    flecks = [(local(d,1),c) for d,c in (dots(16,2.6,5.0),dots(24,3.2,6.2))]

    # 覆瓦鳞：整周 36 行，前一片的圆弧后缘压住后一片，露出的部分接近菱形。
    row = b*0+(a+np.pi)*18/np.pi+.05*patch+.012*skin
    col = s*52+.06*patch+.02*skin
    best,edge,ident = np.full(row.shape,1e9,'f'),np.zeros(row.shape,'f'),np.zeros(row.shape,'f')
    for k in range(-1,3):
        j = np.floor(row)+k
        d = np.abs(row-j)
        reach = np.sqrt(np.maximum(0,1-(d/1.08)**2))*1.12
        odd = .5*(j%2)
        c = np.ceil(col-reach-odd)+odd
        hit = (d<1.08)&(c<best)
        best = np.where(hit,c,best)
        edge = np.where(hit,c+reach-col,edge)
        ident = np.where(hit,(j%36)*12.9898+c*78.233,ident)
    tone = np.sin(ident)*43758.547
    tone = tone-np.floor(tone)-.5
    # 鳃盖之后才有鳞。头部为光滑皮肤，尾柄鳞到尾基渐小渐浅。
    gill = .231-.030*((h+.030)/.075)**2
    flank = fade((s-gill)*55)*(1-.6*fade((s-.93)*12))
    rim = fade(1-np.abs(edge-.09)/.17)*flank
    plate = np.clip(1-edge,0,1)*fade(edge/.10)
    rings = np.sin(edge*44)*fade(edge*3)*flank
    face = 1-fade((s-gill)*55)
    # 鳃盖后缘、前鳃盖骨浅沟、眼眶周缘。眼中心 s=.095、theta=1.32。
    low_side = fade((.065-h)*30)*fade((h-low-.012)*40)
    groove = np.exp(-((s-gill)/.0042)**2)*low_side
    pre = np.exp(-((s-.166+.5*(h+.035)**2*9)/.0035)**2)*low_side
    orbit = np.hypot(s-.095,(b-1.32)*(top-low)/2)
    socket = np.exp(-((orbit-.053)/.0045)**2)
    # 侧线只穿孔在前几片鳞上。
    lateral = np.exp(-((h-.012+.05*(s-.24))/.0025)**2)*fade((s-.235)*80)*fade((.42-s)*20)
    # 肌节折线在薄而透光的后半身可见，尖端朝前。
    chevron = np.sin(2*np.pi*(s*38-.9*np.abs(h-.012)*38+.10*patch))
    rear = fade((s-.52)*6)*fade((1.0-s)*14)
    muscle = fade(chevron*1.5-.35)*rear*fade((h-low)*60)
    relief = plate*flank*1.15+.05*rings+.05*fine*face+.09*skin*face+.05*fine
    relief -= 1.5*groove+.6*pre+.5*lateral+.10*socket-.16*muscle
    nor[:1504] = normals(relief)

    # 组织厚度按截面弦长估算，脊柱与内脏囊较厚，后半身、尾柄和鳃盖游离缘透光。
    half = np.interp(s[0],[0,.04,.1,.2,.35,.5,.65,.8,.9,1.04],
                     [.018,.036,.054,.062,.064,.058,.044,.029,.021,.013]).astype('f')[None]
    # 背腹中线处光要穿过体高，按椭圆法向弦长插值，不能算成薄边。
    chord = 1/np.sqrt((np.sin(b)/half)**2+(2*np.cos(b)/(top-low))**2)
    spine = np.exp(-((h-.012)/.016)**2)
    gut = fade((s-.12)*12)*fade((.62-s)*5)*fade((-.015-h)*18)
    thick = 1-np.exp(-chord*17-.28*spine-.75*gut-.55*face)
    thick = .16+.80*thick+.035*plate*flank-.10*np.exp(-((s-gill+.006)/.007)**2)*low_side
    # 内脏区中心遮光，离开腹腔与脊柱后逐渐过渡到薄肌。
    core = fade((s-.145)*15)*fade((.54-s)*10)*fade((.037-h)*19)*fade((h-low-.012)*22)
    thick = (thick+.045*muscle+.012*patch)*(1-core)+core

    ventral = h-low
    dorsal = top-h

    def shrink(*layers):
        """三块区域分别缩半，避免鳍的透明边、眼部黑底渗进体表。透明度与颜色分开滤波。"""
        out = []
        for pixels in layers:
            full = Image.fromarray(pixels)
            cell = Image.new(full.mode,(W,H))
            for x0,y0,x1,y1 in ((0,0,4096,1504),(0,1504,3520,2048),(3520,1504,4096,2048)):
                size = ((x1-x0)//2,(y1-y0)//2)
                bands = [c.resize(size,Image.Resampling.BOX) for c in full.crop((x0,y0,x1,y1)).split()]
                cell.paste(Image.merge(full.mode,bands),(x0//2,y0//2))
            out.append(cell)
        return out

    # 每尾独立的个体噪声。不用平移旧场，平移会在图集横向首尾处留下竖缝。
    own = [[objnoise.blend(grain(*n)[wrap],S,Hh,Zz,cell,40+3*i+j,headNoise) if j else grain(*n)[wrap]
            for j,(n,cell) in enumerate((((10,12),0),((30,44),.024),((90,130),.0080)))] for i in range(6)]

    def paint(k):
        pixels,layers = alb.copy(),orm.copy()
        wide,mid,grit = own[k]
        right = a>0

        # 蓝带：由眼后上方延伸到脂鳍下方。上下缘取六尾实测值，逐尾有窄幅起伏。
        upper = np.interp(s[0],[.135,.16,.22,.30,.50,.65,.80,.87,.892,1.04],
                          [.048,.066,.077,.086,.086,.074,.058,.049,.038,.03]).astype('f')[None]
        lower = np.interp(s[0],[.135,.16,.22,.30,.50,.65,.80,.87,.892,1.04],
                          [.046,.031,.027,.028,.028,.029,.032,.034,.038,.05]).astype('f')[None]
        size = (1,.94,1.05,1.07,.97,.91)[k]
        axis = (upper+lower)/2+(0,.002,-.0015,.001,.0025,-.002)[k]+.0013*wide
        span = (upper-lower)/2*size+.0010*mid+.0007*grit
        band = np.abs(h-axis)-span+.03*(2-fade((s-.134)*90)-fade((.893-s)*90))

        def gap(at, tilt, width, where=True):
            """斜向断口。深色皮肤从断口透出。"""
            nonlocal band
            d = np.abs(s-at-tilt*(h-axis)-.0016*grit)-width
            band = np.where(where,np.maximum(band,-d),band)

        def spot(at, dy, rx, ry, where, add):
            """封闭岛：add 为蓝带外的游离反光斑，否则为蓝带内的暗窗。"""
            nonlocal band
            d = (np.hypot((s-at)/rx,(h-axis-dy)/ry)-1)*ry+.0005*grit
            band = np.where(where,np.minimum(band,d) if add else np.maximum(band,-d),band)

        # 六种连通形态：连续、尾段分离、肩部断开、带内暗窗、后端分叉、两侧不对称的游离斑。
        if k==1: gap(.795,.35,.0065)
        if k==2: gap(.222,-.25,.0060)
        if k==3:
            spot(.415,.002,.030,.0085,right,False)
            spot(.560,-.003,.024,.0075,~right,False)
        if k==4:
            slit = np.abs(h-axis+.004)-.0052*fade((s-.60)*9)
            band = np.where(s>.60,np.maximum(band,-slit),band)
        if k==5:
            spot(.335,.0415,.024,.0045,right,True)
            gap(.700,.30,.0060,~right)
            spot(.610,-.039,.028,.0048,~right,True)

        # 边缘由单个反光细胞的进退组成，上缘比下缘散。
        loose = np.where(h>axis,1.5,1)
        # 边缘起伏只用跨数个纹素的颗粒，过渡带放宽：两像素一格的噪声缩半后就是蓝红交界上的方块。
        neon = fade(.5-(band+(.0011*fine+.0006*skin)*loose)/(.0058*loose))
        halo = fade(1-np.maximum(band,0)/.020)*fade((s-.125)*35)*fade((.93-s)*16)

        # 底色：背部橄榄褐并以黑色素勾鳞缘，腹部银白带粉。
        back = np.array([104,84,58],'f')+(5*wide+4*mid+9*tone*flank)[...,None]*np.array([1,.86,.64],'f')
        back = mix(back,[49,38,30],np.clip(.60*rim,0,1))
        back = mix(back,[62,54,47],.55*face*fade((h-.030)*25))
        belly = np.array([212,200,194],'f')+(4*mid+3*grit+10*tone*flank)[...,None]
        jowl = np.array([176,156,150],'f')+(4*mid+3*grit)[...,None]
        belly = mix(jowl,belly,fade((s-.12+.006*mid)*9))
        color = mix(back,belly,fade((.004-h)*14))
        # 红色贯穿鳃盖到尾柄。腹侧下缘在前半身露出银白腹膜，臀鳍之后包到腹中线。
        floor = np.interp(s[0],[.14,.18,.24,.32,.42,.50,.58,.64,.70,1.04],
                          [-.062,-.076,-.090,-.104,-.111,-.117,-.129,-.150,-.160,-.160]).astype('f')[None]
        floor = floor+(0,.005,-.004,.003,-.006,.006)[k]+.0030*wide+.0028*mid
        # 上缘在尾柄处斜向背侧展开，没有整齐的竖直切边。
        tail = fade((s-.850+.006*mid+.004*grit)*8)
        field = np.maximum(floor-h,h-lower-.004-.15*tail)
        grainy = .0016*fine+.0022*grit+.0010*glint
        red = fade(.5-(field+grainy)/.022)*fade((s-.140-.9*(h+.032)**2*9+.004*mid+.003*grit)*34)
        # 前鳃盖与鳃盖后缘之间缺红，鳃盖自成一块深红。
        red *= 1-.46*np.exp(-((s-gill-.004)/.0048)**2)*fade((.02-h)*40)
        warm = fade((.60-s)*4)*fade((s-.22)*12)
        ink = np.array([184,20,17],'f')+(5*wide+3.5*mid+3*grit)[...,None]*np.array([1,.62,.28],'f')
        ink = ink+(warm*(10+5*mid))[...,None]*np.array([1,1.35,.35],'f')
        ink = mix(ink,[158,12,24],.75*fade((gill-s)*90))
        ink *= (1-.15*muscle+.05*tone*flank-.085*rim+.05*plate*flank)[...,None]
        # 色素细胞之间漏出少量底层银膜，前腹比后半身稀。
        thin = fade((fine+.5*grit-1.25)*.9)*(.10+.26*warm)
        color = mix(color,ink,red*(1-thin))
        # 鳃部粉紫反光、吻端青灰，头顶暗色。
        cheek = fade((s-.085)*13)*fade((gill+.004-s)*40)*fade((.030-h)*30)*(1-red)
        color = mix(color,[190,158,172],.62*cheek*(.75+.18*mid))
        snout = fade((.085-s)*18)*fade((h+.030)*25)
        color = mix(color,[70,82,92],.62*snout)
        color = mix(color,[34,31,32],.34*fade((.020-s)*45))
        # 眶缘皮肤延续头部本色，只在贴眼球处略透出银膜并留一道窄影，不再画一圈灰框。
        color = mix(color,[150,156,160],.22*fade((.052-orbit)*140))
        color = mix(color,[30,28,30],.22*socket)

        # 带上方的黑色素衬底，后半身下缘也有一条细暗边。
        # 断口、暗窗和分叉处露出同一层衬底。
        inner = fade(.5-(np.abs(h-axis)-span)/.004)*fade((s-.15)*40)*fade((.885-s)*60)
        navy = np.maximum(halo*np.where(h>axis,.90,.40*fade((s-.36)*5)),.93*inner)*(1-.12*rim)
        color = mix(color,[13,20,46],np.clip(navy,0,1))
        # 前半身蓝带下方的银紫过渡，碎成反光斑点。
        violet = np.exp(-((h-lower+.008)/.0085)**2)*fade((s-.15)*30)*fade((.48-s)*5)
        violet *= .30+.70*fade((fine+.6*grit)*.8+.35)
        color = mix(color,[183,172,204],.62*violet*(1-neon))
        # 反光片逐粒偏青或偏蓝，上缘深蓝，中下部青色。红色分量压低，供着色器识别。
        level = np.clip((h-axis)/np.maximum(span,.004),-1.2,1.2)
        shine = 1+.02*glint+.07*fine+.03*grit+.025*mid+.16*tone-.16*rim
        blue = np.stack([12+6*fade(-level),150-70*fade(level*1.2)+28*fade(-level*1.3)+9*fine+5*mid,222-14*fade(level)-4*fade(-level)+5*grit],-1)
        color = mix(color,blue*np.clip(shine,.45,1.22)[...,None],neon)

        # 游离反光粒散在蓝带上方和鳃盖。黑色素点背部密、红区疏，白腹几乎没有。
        stray = np.zeros_like(neon)
        for disc,chance in flecks:
            chance = (chance+k*.1618)%1
            density = .34*halo*fade((h-axis)*60)+.20*np.exp(-((s-.15)/.035)**2)*(np.abs(h+.005)<.04)+.16*snout
            stray = np.maximum(stray,disc*(chance<density)*(1-neon))
        color = mix(color,[34,142,196],.80*stray)
        for disc,chance in cells:
            chance = (chance+k*.2361)%1
            density = .09+.36*fade((h-.02)*18)+.20*fade((s-.62)*6)*fade((h-low-.004)*80)
            density = density*fade((h+.105+.06*fade((s-.55)*6))*24)
            color = mix(color,[30,19,22],.70*disc*(chance<density)*(1-.86*neon))
        # 臀鳍基上方成串黑点连成的暗纹，以及背中线深色纵纹。
        # 臀鳍基上方只留一道很淡的深红晕。原先成串黑点连成的暗纹在成片里像一行字迹。
        anal = np.exp(-((ventral-.021-.002*mid)/.011)**2)*fade((s-.60)*9)*fade((.875-s)*16)
        color = mix(color,[120,12,16],np.clip(anal*(.16+.05*mid),0,.3))
        color = mix(color,[42,33,27],.50*np.exp(-(b/.13)**2)*fade((s-.10)*12)*(1-.5*tail))
        color *= (1-.16*groove-.10*pre+.035*grit*face+.022*fine)[...,None]

        pale = fade((floor-h)*55)*fade((s-.09+.006*mid)*9)*(1-red)
        # 前颊、鳃盖和腹部是成片的鸟嘌呤银膜。非蓝带区封顶 0.48，着色器按 0.55 以上认蓝带晶层。
        jaw = fade((.15-s)*14)*fade((.012-h)*28)*fade((s-.02)*60)
        silver = np.minimum(.07+.10*plate*flank+.62*pale+.56*cheek+.26*snout+.40*jaw+.42*violet+.10*red*thin,.48)
        silver = np.maximum(silver*(1-.8*navy),.50*stray)
        silver = silver*(1-neon)+np.clip(.95+.025*glint,.88,1)*neon
        rough = .33-.05*plate*flank+.025*rim+.05*groove-.10*pale-.09*cheek-.07*jaw+.016*grit+.014*fine
        rough = rough*(1-neon)+(.24+.030*glint)*neon
        # 肉鞘最后 2% SL 是包着尾鳍根的薄缘：反光和高光收掉，侧光下不在鞘缘亮出一圈细边。
        edge = fade((s-1.0)*45)
        silver = silver*(1-.85*edge)
        rough = rough+.25*edge
        write(np.s_[:1504,:],color,thick+.05*neon+.04*red,np.clip(rough,.18,.6),silver,1,pixels,layers)
        return shrink(pixels,layers)

    # 五种鳍共用一块展开。膜近无色，鳍条分节、外段分叉；前缘那根短粗不分叉。
    y,x = np.ogrid[:544,:3520]
    u,t = (x-32)/3456,(y-24)/496
    streak,cloud,joint = [grain(n,m,544,3520) for n,m in ((5,420),(6,16),(60,40))]
    count = 19
    stops = np.cumsum(rng.uniform(.82,1.18,count+1))
    stops = (stops-stops[0])/(stops[-1]-stops[0])
    phase = np.interp(u[0],stops,np.arange(count+1))[None]+.06*t*cloud
    near = np.clip(np.rint(phase),0,count).astype(int)
    branch = rng.uniform(.36,.58,count+1)
    branch[[0,count]] = 2
    split = .22*fade((t-branch[near])*1.8)
    width = rng.uniform(.075,.105,count+1)
    width[[0,count]] = .11
    width = width[near]*(1-.40*np.clip(t,0,1))
    off = np.abs(phase-near)-split
    ray = np.exp(-(off/width)**2)*rng.uniform(.78,1,count+1)[near]
    ray *= .35+.65*fade((t-.04)*7)
    nodes = fade(np.sin(2*np.pi*(t*27+.37*near))*1.6-.7)*fade((t-.22)*5)
    bone = ray*(1-.22*nodes)*(1+.05*joint)
    # 沿鳍条两侧排列的微小黑色素，外缘略密。
    n,m = 34,220
    j,i = np.clip(y//16,0,n-1),np.clip(x//16,0,m-1)
    r = rng.uniform(1.3,2.5,(n,m))
    cx,cy = [(r+(16-2*r)*rng.random((n,m)))[j,i] for _ in range(2)]
    speck = fade((r[j,i]-np.hypot(x%16-cx,y%16-cy))/1.4+.5)*(rng.random((n,m))[j,i]<.16+.14*t)
    speck = speck*np.exp(-((np.abs(off)-.14)/.13)**2)
    # 红尾基沿鳍条比条间膜伸得远一点，羽状淡出，不在一条等高线上齐齐断开。
    root = fade((.42-t+.07*bone)*2.4)**1.6
    # 膜近无色：偏冷、比鳍条暗。第 38 批膜底偏乳白、根部覆盖率偏高，尾鳍根部一圈白雾带、各鳍外缘带晕（N2 P0）。
    tint = np.stack(np.broadcast_arrays(132+10*t+3*cloud,142+8*t+3*cloud,146+6*t),-1)
    tint = mix(tint,[214,214,204],np.clip(bone,0,1))
    tint = mix(tint,[178,34,24],root*(.55+.35*bone))
    tint = mix(tint,[38,30,32],.8*speck)
    trim = fade((t+.008*cloud+.012*ray+.006*streak-.968)*33)
    # 鳍根处十几根鳍条挤在一起，按原覆盖率叠加就是一条白带：根部压低鳍条覆盖率，红色由色素给出。
    gather = .35+.65*fade((t-.10)*5)
    cover = .038+.022*(1-t)+.008*cloud+.006*streak+bone*(.36-.16*np.clip(t,0,1))*gather+root*(.10+.12*bone)+.22*speck
    box = np.s_[1504:,:3520]
    write(box,tint,.30-.16*t+.40*bone+.14*root,.34-.05*ray+.02*streak,0,np.clip(cover,0,.94)*(1-trim))
    nor[box] = normals(bone*2.0+.12*streak-.10*nodes*ray)

    # 虹膜：银灰底，背侧一道与体侧蓝带相接的青蓝结构色弧，腹侧偏银，瞳孔缘细金环。画法见 eyemap.py。
    rgb,pupil,rough,silver,lift = eyemap.paint(grain,[164,172,176],[26,30,38],[176,174,150],[172,184,188],
        melanin=.06,dorsal=.10,crescent=([24,128,180],.80))
    box = np.s_[1504:,3520:]
    write(box,rgb,pupil,rough,silver)
    nor[box] = normals(lift*.03)

    # 两列三行。六格只读共享场，分线程绘制，编码也互不依赖。
    colors,materials = Image.new('RGBA',(2*W,3*H)),Image.new('RGB',(2*W,3*H))
    shape = nor.reshape(H,2,W,2,3).mean(axis=(1,3))
    shape /= np.linalg.norm(shape,axis=-1,keepdims=True)
    normal = Image.fromarray(np.rint(127.5+127.5*shape).astype(np.uint8))
    with ThreadPoolExecutor(4) as pool:
        tiles = list(pool.map(paint,range(6)))
        for k,(cell,mat) in enumerate(tiles):
            at = (k%2*W,k//2*H)
            colors.paste(cell,at)
            materials.paste(mat,at)
        cell,mat = tiles[0]
        jobs = [pool.submit(cell.save,DST/'color.png'),pool.submit(mat.save,DST/'material.png'),
                pool.submit(normal.save,DST/'normal.png'),
                pool.submit(normal.save,DST/'nor.jpg',quality=96,subsampling=0),
                pool.submit(colors.save,DST/'alb.webp',quality=96,exact=True),
                pool.submit(materials.save,DST/'orm.jpg',quality=96,subsampling=0)]
        for job in jobs:
            job.result()
    (DST/'atlas.json').write_text(json.dumps(dict(size=[2*W,3*H],rects=dict(body=[24,16,1950,720]))))


if __name__=='__main__':
    bake()
