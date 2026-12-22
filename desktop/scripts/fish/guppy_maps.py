"""雄孔雀鱼的两种花色。蓝草参照蓝色网纹雄鱼的体侧与草尾的细点，红礼服参照礼服品系的前银后墨与红尾，出处见 sources.json 的 measure.guppy。
s 从吻到尾柄末（体长单位），a 从背中线绕到腹缝，z 是按造型背腹线还原的高度，斑块直接用实拍上量到的 (s, z) 定位。"""
from pathlib import Path
import numpy as np
from PIL import Image
from eyemap import paint, fade
from ornamental import COATS, FORM, STATIONS
from objnoise import noise3
from ornamental_maps import mix

DST = Path(__file__).resolve().parents[2]/'public/assets/models/studio/fish_guppy'
W,H = 2048,1024
# 各鳍在图集里占的横向区段（起点、宽度），与 tropical_studio.py 的 fin() 一致。最后两段是透明的交接器与胸、腹鳍。
GUPPY_FINS = {'caudal':(0,.66),'dorsal':(.70,.16),'rod':(.90,.03),'paired':(.95,.045)}


def turing(rng, h, w, px, py, bias=0, rounds=7):
    """带通噪声反复压限，长成斑点或迷纹，像色素细胞互相排斥排出来的花纹。px、py 是两个方向的平均间距（像素），四边可以首尾相接。"""
    k = np.hypot(np.fft.rfftfreq(w)*px,np.fft.fftfreq(h)[:,None]*py)
    band = np.exp(-((k-1)/.27)**2)
    f = rng.standard_normal((h,w))
    for _ in range(rounds):
        f = np.fft.irfft2(np.fft.rfft2(f)*band,(h,w))
        f = np.tanh(1.7*f/f.std()+bias)
    return f.astype('f')


def bake():
    DST.mkdir(parents=True,exist_ok=True)
    rng = np.random.default_rng(2207)
    def grain(rows,cols,h=752,w=W):
        src = rng.standard_normal((rows,cols),dtype='f')
        return np.asarray(Image.fromarray(src).resize((w,h),Image.Resampling.BICUBIC))

    y,x = np.ogrid[:752,:W]
    s = np.broadcast_to((x.astype('f')-24)/1950,(752,W))
    a = np.broadcast_to((y.astype('f')-376)*np.pi/360,(752,W))
    flank = np.cos(a)
    wrap = (np.arange(752)-376)%720
    station,half,hi,lo = np.asarray(STATIONS['guppy'][::-1],'f').T
    top,low = np.interp(s,station,hi),np.interp(s,station,lo)
    z = (.5*(1+flank)*top+.5*(1-flank)*low).astype('f')
    clouds,fleck,dust,pin = grain(8,18),grain(44,120),grain(150,410),grain(376,1024)
    _,center,radius,z0 = FORM['guppy'][:4]
    ring = np.hypot(s-center,z-z0)/radius
    blob = lambda cx,cz,rx,rz: ((s-cx)/rx)**2+((z-cz)/rz)**2

    # 躯干鳞列细小，从鳃盖后缘起头。头、颊和鳃盖无鳞，另做皮肤颗粒。
    scale = fade((s-.215)*22)*fade((1.02-s)*14)
    # 覆瓦细鳞，体侧一行约 27 片，隔行错半格。露出的圆边朝尾，鳞缘有一线暗缝。
    row = a*11/np.pi+.10*np.sin(9*s)+.05*fleck
    line = np.floor(row); mid = row-line-.5
    cell = (s-.22)*34+.5*(line%2)+1.35*mid*mid+.05*dust
    ridge = cell-np.floor(cell)
    seam = np.exp(-((ridge-.94)/.055)**2)*scale
    tone = np.sin(line*12.9898+np.floor(cell)*78.233)*43758.547; tone = (tone-np.floor(tone)-.5)*scale
    cells = (ridge*np.cos(np.pi*mid)**.7*1.5-.75)*scale
    glint = fade(.30+.75*cells+.9*tone)
    # 鳃盖后缘在 0.23 处弯成弧，前鳃盖骨在眼后另有一道浅沟。
    arc = s-(.232-3.2*(z+.012)**2)
    gill = np.exp(-(arc/.0045)**2)*fade((.80-abs(flank))*6)
    pre = .55*np.exp(-((s-.163+2.2*(z+.02)**2)/.0055)**2)*fade((.35-flank)*4)*fade((flank+.85)*5)
    # 无鳞的皮（头、颊、鳃盖、喉）是一层细颗粒，高光落在上面碎成砂点，往后渐渐隐到鳞片底下。
    # 在体表三维坐标里取样，吻端周长收窄也不会拉成丝。颜色、粗糙度和反光都跟着同一组颗粒走。
    face = 1-fade((s-.205)*22)
    bare = 1-fade((s-.205+.02*fleck)*6.5)
    skin = np.s_[:,:760]                                         # 0.38 以后 bare 已接近 0，不用算
    y3 = np.interp(s,station,half)*np.sin(a)
    lip = fade((s[skin]-.026*fade(.6-2*flank[skin]))*42)         # 唇的网格向内翻卷，和纵站对不上，颗粒在唇前收掉，下颌收得更早
    grit,sand,mole,blotch = [np.pad(noise3(s[skin],y3[skin],z[skin],cell,seed)*lip,((0,0),(0,W-760))) for cell,seed in ((.0040,3),(.0023,5),(.0030,7),(.0150,9))]
    pebble = np.tanh(1.1*grit)*.60+np.tanh(1.1*sand)*.40
    relief = .30*cells-.40*seam+.05*dust+.05*pin-.85*gill-.40*pre+bare*(.50*pebble+.20*blotch)
    back = fade((flank-.16+.10*clouds+.05*fleck)*1.9)
    belly = fade((-flank-.36+.06*clouds)*2.6)*fade((.50-s)*7)
    throat = fade((-flank-.10)*1.8)*face
    cover = np.exp(-((s-.178)/.047)**2-((z+.018)/.040)**2)
    spark = fade((.62*dust+.55*fleck-.15)*1.5)

    bump = np.empty((H,W),'f'); bump[:752] = relief
    # 鳍条逐根分叉，外段散成细丝。每段各算各的条数，胸、腹鳍不带花纹。
    t = np.broadcast_to((np.arange(272,dtype='f')[:,None]-12)/248,(272,1760))
    q = np.broadcast_to((np.arange(1760,dtype='f')-16)/1728,(272,1760))
    ray,local,part = np.zeros((272,1760),'f'),np.zeros((272,1760),'f'),{}
    sway = grain(5,60,272,1760)
    for (name,(start,span)),count in zip(GUPPY_FINS.items(),(19,8,3,6)):
        p = (q-start)/span; m = (p>-.03)&(p<1.03); part[name] = m
        phase = p*(count-1)+.05*sway*t
        d = np.abs(phase-np.rint(phase)); fork = .25*fade((t-.30)*1.9); fine = .125*fade((t-.66)*3.2)
        r = np.maximum(np.exp(-((np.abs(d-fork)-fine)/(.105-.05*t))**2),.75*np.exp(-(d/.09)**2)*(1-fade((t-.32)*3)))
        ray[m],local[m] = r[m],p[m]
    fray = grain(34,240,272,1760)
    bump[752:,:1760] = .8*ray+.10*fray
    # 虹膜银灰，上半被黑色素压暗，瞳孔边一圈细亮环。
    eye,pupil,rough,silver,height = paint(grain,[128,124,110],[28,26,28],[186,176,148],[214,212,200],melanin=.24,dorsal=.66)
    down = lambda v: v.reshape(272,2,288,2,-1).mean(axis=(1,3))
    bump[752:,1760:] = down(height)[...,0]*.05
    dv,du = np.gradient(bump)
    n = np.stack([-du,dv,np.ones_like(du)],axis=-1); n /= np.linalg.norm(n,axis=-1,keepdims=True)
    normal = Image.fromarray(np.rint(127.5+127.5*n).astype('uint8'))
    normal.save(DST/'normal.png'); normal.save(DST/'nor.jpg',quality=96,subsampling=0)

    colors,materials = Image.new('RGBA',(2*W,H)),Image.new('RGB',(2*W,H))
    for i,coat in enumerate(COATS['guppy']):
        blue = coat=='蓝草'
        # 共同的底子：背橄榄褐、体侧银灰、腹部银白，头背更深，喉部透出肉色。
        body = np.full((752,W,3),[122,120,100],'f')
        body = mix(body,[166,166,154],belly)
        body = mix(body,[132,110,90],.40*throat)
        body = mix(body,[52,42,25],.94*back)
        body = mix(body,[50,41,25],.88*face*fade((flank+.12)*2.2))
        body = mix(body,[44,36,25],.70*fade((.045-s)*30))
        # 头皮没有连续的银层，只有零星的反光细胞。色素细胞一颗颗散在颗粒之间，聚成深浅不一的云斑，薄处透出肉色。
        body *= (1+bare*(.08*pebble+.09*blotch))[...,None]
        body = mix(body,[150,116,98],.34*bare*fade((-blotch-.25)*1.1)*(1-back))
        body = mix(body,[26,22,16],.44*bare*fade((mole+.55*blotch-.55)*.95)*(.22+.78*fade((flank+.40)*1.5)))
        shine = .05+.14*scale*(.4+.6*glint)*(1-.85*back)+.10*belly
        shine = shine*(1-.80*bare)+.085*bare*fade((sand+.4*blotch-.4)*.9)*(1-.35*back)
        rougher = .40-.10*glint+bare*(.18-.05*pebble)
        net = turing(rng,720,W,52,33,bias=.10,rounds=4)[wrap]+.50*fleck+.28*dust
        if blue:
            # 体侧由黄绿过渡到青蓝，深色迷纹沿鳞缘走，肩后一前一后两枚墨斑。
            run = np.clip((s+.02*clouds-.26)/.70,0,1)[...,None]
            sheen = np.where(run<.45,np.array([96,146,44])+(np.array([28,142,150])-np.array([96,146,44]))*run/.45,
                             np.array([28,142,150])+(np.array([24,92,214])-np.array([28,142,150]))*(run-.45)/.55)
            on = fade((s-.245)*16)*fade((flank+.95-.1*clouds+.05*fleck)*4)*(1-.70*back*fade((.90-s)*6))
            body = body+(sheen-body)*(.92*on)[...,None]
            dark = fade((net-.05)*1.7)*on*fade((s-.27)*9)
            body = mix(body,[14,18,30],.82*dark)
            for cx,cz,rx,rz in ((.352,.045,.043,.040),(.545,.062,.036,.036)):
                spot = fade((1-blob(cx+.012*np.sign(a),cz,rx,rz)+.12*fleck)*3.2)
                halo = fade((1.9-blob(cx+.012*np.sign(a),cz,rx,rz)+.2*fleck)*2)*(1-spot)
                body = mix(mix(body,[110,186,190],.60*halo),[8,11,34],.96*spot)
                shine = shine+(.03-shine)*spot
            shine = (shine+.24*on*(.45+.55*spark)*(1-spot))*(1-.85*dark)+.02
        else:
            # 礼服：前半身银绿闪光，墨色从体侧 0.29 处斜着向背鳍起点展开，前沿泛蓝紫，腹底留银。
            edge = .285+.20*fade((z-.01)*8)+.03*fade((-z-.04)*14)+.012*clouds+.006*fleck
            coatDark = fade((s-edge)*30)*fade((flank+.93+.03*fleck)*9)
            body = mix(body,[112,150,108],.70*fade((s-.22)*18)*(1-back)*(1-belly))
            body = mix(body,[214,82,34],.86*fade((1-blob(.292,.070,.040,.026)+.30*fleck+.15*dust)*1.3))
            body = mix(body,[9,10,22],.97*coatDark)
            body = mix(body,[30,36,104],.50*coatDark*fade((edge+.095-s)*15))
            body = mix(body,[22,38,92],.34*coatDark*glint)
            body = mix(body,[118,14,12],.60*fade((s-.90+.02*fleck)*13)*fade((.5*net+.3)*2))
            shine += .30*(1-back)*(1-coatDark)*spark*fade((s-.2)*14)
            shine = shine+(.035-shine)*.94*coatDark
        # 鳃盖后方和颊部是反光最强的一片，碎成青绿与淡金的亮点。
        # 脸颊不是一片白：鳃盖整块透出蓝绿的金属底，往吻端转成橄榄银，再压碎亮斑。
        plate = np.exp(-((s-.165)/.070)**2-((z+.020)/.052)**2)
        body = mix(body,[150,150,118],.42*face*fade((s-.012)*40)*fade((.55-flank)*2))
        body = mix(body,[58,146,138],.58*plate)
        body = mix(body,[36,164,172],.95*np.maximum(cover,.8*plate)*spark)
        body = mix(body,[196,176,88],.62*cover*fade((-.62*dust+.5*fleck-.2)*1.6))
        shine += .34*np.maximum(cover,plate)*(.45+.55*spark)
        # 鳞缘与背部的黑色素细点，眶缘略深。
        body *= (1-.26*seam+.10*tone-.17*fade((pin-1.0)*1.6)*(.35+.65*back)-.42*gill-.20*pre
                 -.30*np.exp(-((ring-1.06)/.10)**2)+.05*cells+.03*fleck)[...,None]
        nostril = ((s-.050)/.0055)**2+((abs(a)-.72)/.060)**2
        body *= (1-.60*np.exp(-nostril))[...,None]
        body = mix(body,[62,36,28],fade((.001-s)*200))

        alb,orm = np.full((H,W,4),255,'uint8'),np.zeros((H,W,3),'uint8')
        def write(box,color,thick,roughness,gloss,alpha=1):
            alb[box][:,:,:3] = np.clip(color,0,255); alb[box][:,:,3] = np.clip(alpha*255,0,255)
            for j,value in enumerate((thick,roughness,gloss)): orm[box][:,:,j] = np.clip(value*255,0,255)
        write(np.s_[:752,:],body,.60+.08*clouds,rougher,shine)

        # 尾、背鳍：蓝草是浅蓝薄膜，细黑点沿鳍条拉长；礼服是正红，根部带墨色，背鳍外缘透白。
        grass = turing(rng,272,1760,25,40,bias=-.62,rounds=5)+.22*grain(60,420,272,1760)
        paired = part['paired']|part['rod']
        rim = np.minimum(local,1-local)
        if blue:
            film = np.stack([70+30*t,138+22*t,212+14*t],-1)*(1+.05*fray+.06*sway)[...,None]
            film = mix(film,[44,104,186],.55*ray)
            dots = fade((grass+.12*fray+.02)*2.2)*fade((t-.02)*9)
            film = mix(film,[8,12,26],.93*dots)
            film = mix(film,[26,40,86],.80*fade((.030-rim)*60)*part['caudal'])
            alpha = .76+.12*ray+.22*dots+.12*(1-t)
        else:
            film = np.stack([158-12*t,13-4*t,6+2*t],-1)*(1+.07*fray+.05*sway)[...,None]
            film = mix(film,[84,3,6],.55*ray)
            film = mix(film,[186,36,12],.32*fade((sway+.4)*1.2)*(1-ray)*fade((t-.10)*4))
            film = mix(film,[34,20,34],.75*fade((.12-t+.06*fray)*7)*part['caudal'])
            film = mix(film,[236,226,220],.80*fade((t-.80+.03*fray)*7)*part['dorsal'])
            alpha = .955+.03*ray+.02*(1-t)
        film[paired] = np.array([146,152,144])*(1+.05*fray[paired,None])
        clear = .045+.17*ray+.03*(1-t); clear = np.where(part['rod'],clear+.22,clear)
        alpha = np.where(paired,clear,alpha)
        # 鳍缘由鳍条末端决定，长短不齐。
        tip = fade((1-t-.020-.030*(1-ray)*np.clip(.6+.5*fray,0,1.4))*30)
        write(np.s_[752:,:1760],film,np.where(paired,.12,.20)+.40*ray,.36,.07+.10*(blue*(1-ray)),alpha*tip)
        write(np.s_[752:,1760:],down(eye),*[down(v)[...,0] for v in (pupil,rough,silver)])
        cell,mat = Image.fromarray(alb),Image.fromarray(orm)
        if not i: cell.save(DST/'color.png'); mat.save(DST/'material.png')
        colors.paste(cell,(i*W,0)); materials.paste(mat,(i*W,0))
    colors.save(DST/'alb.webp',quality=94,exact=True)
    materials.save(DST/'orm.jpg',quality=95,subsampling=0)
    print('guppy',COATS['guppy'])


if __name__=='__main__':
    bake()
