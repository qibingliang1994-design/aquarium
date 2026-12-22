"""桌面观赏鱼的独立花色。s 从吻到尾，a 从背中线绕到腹缝，左右体纹连续。"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from eyemap import paint, fade
from ornamental import COATS, FORM, STATIONS, material_keys


def mix(base, color, amount):
    return base+(np.asarray(color,'f')-base)*amount[...,None]


def sample(key,u,v,detail=True,channel='L'):
    # 从材质样本提取局部对比，去掉大范围光照变化。两侧在背腹中线共用边缘。
    with Image.open(Path(__file__).parent/'refs'/f'studio-{key}.jpg') as src:
        gray = src.convert('L') if channel=='L' else src.getchannel(channel)
    field = np.asarray(gray,'f')
    if detail:
        field -= np.asarray(gray.filter(ImageFilter.GaussianBlur(29)),'f')
        field /= max(1,field.std())
    h,w = field.shape
    x,y = np.clip(u,0,.9999)*(w-1),np.clip(v,0,.9999)*(h-1)
    i,j = x.astype(int),y.astype(int)
    top = field[j,i]+(x-i)*(field[j,i+1]-field[j,i])
    bottom = field[j+1,i]+(x-i)*(field[j+1,i+1]-field[j+1,i])
    return (top+(y-j)*(bottom-top)).astype('f')


def bake(name):
    dst = Path(__file__).resolve().parents[2]/'public/assets/models/studio'/('fish_'+name)
    dst.mkdir(parents=True,exist_ok=True)
    rng = np.random.default_rng(1713)
    W,H = 2048,1024
    def grain(rows,cols,h=752,w=W):
        src = rng.standard_normal((rows,cols),dtype='f')
        return np.asarray(Image.fromarray(src).resize((w,h),Image.Resampling.BICUBIC))

    y,x = np.ogrid[:752,:W]
    s = (x.astype('f')-24)/1950
    a = (y.astype('f')-376)*np.pi/360
    flank = np.cos(a)
    clouds,fleck,grainy = grain(11,22),grain(46,118),grain(440,980)
    # 鳞列沿尾柄逐渐收细，错半格叠瓦；头盖不生鳞。鳞缘内侧反光，外侧一线暗缝。
    koi,guppy = name=='koi',name=='guppy'
    gold,ranchu = name=='gold',name=='ranchu'
    scales,fin_map,*extra = material_keys(name)
    start = .255 if koi or guppy else .36
    scale = fade((s-start)*24)*fade((1.02-s)*14)
    # 侧线沿体轴，靠近尾柄处竖向收窄。鳞片露出的圆边指向尾部。
    u = (s-start)/(1.04-start)+.012*np.sin(3*a)
    v = .5+.43*(abs(a)/np.pi*2-1)+.024*np.sin(5*s)+.018*np.sin(2*a)
    # 高体金鱼的背腹弧长约为锦鲤的两倍。以侧线为中心向两端折回采样，
    # 只在两侧保留一条侧线，背腹随曲面转折逐渐隐去鳞纹。
    if not (koi or guppy):
        distance = (v-.5)*2.85
        fold = .45-abs(abs(distance)-.45)
        v = .5+np.sign(distance)*abs(fold)
    scale = scale*(.42+.58*fade((1-abs(flank))*3))
    cells = np.clip(sample(scales,u,v),-2.6,2.6)*scale
    glint = fade((cells-.18)*.74)
    relief = .18*cells+.035*grainy+.12*fleck
    if gold or ranchu:
        # 用造型的背腹线还原眼周高度，让眶缘阴影、眼下浅褶和头瘤随眼位走。
        _,center,radius,z0 = FORM[name][:4]
        station,_,hi,lo = np.asarray(STATIONS[name][::-1],'f').T
        z = (.5*(1+flank)*np.interp(s,station,hi)+.5*(1-flank)*np.interp(s,station,lo)).astype('f')
        dist = np.hypot(s-center,z-z0)/radius
    if ranchu:
        # 额冠至颊垫有细小沟回，眼、唇与鳃盖处淡出。
        pad = fade((.318-s)*21)*fade((s-.02)*32)*fade((flank+1.04)*5)
        pad *= fade((dist-1.1)*1.1)
        # 粗瓣的沟回沿颊垫弯曲，细褶只补在局部，避免在额顶铺满同样大小的纹理。
        wen = sample(extra[0],.5+.153*a+.009*clouds,.11+s*2.29+.035*flank+.003*fleck)
        wen = np.clip(wen,-2.4,2.1)*pad
        relief = relief*(1-.72*pad)+.18*wen
        cells += .68*wen
    # 鳃盖边缘留一条弧形暗线，向下颌回收。
    edge = (.275 if koi or guppy else .326)-.064*(flank+.04)**2
    if gold:
        # 鳃弧由控制笼塑形，暗缝只跟随折入的那一列，避免画出第二条线。
        gill = .46*np.exp(-((s-.354)/.006)**2)*fade((.73-abs(flank))*4)
        # 前鳃盖骨从眼后折向下颌。细褶沿着骨缘走，颊面不铺躯干的鳞片。
        cheek = np.exp(-((s-.234+.04*flank)/.103)**2-((flank+.22)/.45)**2)
        arc = s-.281+.19*(flank+.04)**2+.002*fleck
        span = fade((.42-flank)*4)*fade((flank+.74)*6)
        seam = np.exp(-(arc/.007)**2)*span
        lip = np.exp(-((arc+.014)/.012)**2)*span
        # 面颊的图集纵向压缩较多，单独采样短斑，避免把反光拉成长条。
        mottling = Image.fromarray(grainy).resize((W//7,376),Image.Resampling.BOX)
        mottling = np.asarray(mottling.resize((W,752),Image.Resampling.BICUBIC),'f')
        pearl = fade(.38+1.55*mottling+.10*fleck+.15*grainy)*cheek
        socket = fade((1.44-dist)*2.35)
        eye_fold = np.exp(-((dist-1.53+.05*fleck)/.17)**2)*fade((z0-z)*19)
        relief += .62*lip-.52*seam+.17*pearl+.29*eye_fold
    elif ranchu:
        gill = .52*np.exp(-((s-.325)/.006)**2)*fade((.72-abs(flank))*4)
    else:
        gill = np.exp(-((s-edge)/.005)**2)*fade((.83-abs(flank))*6)
    relief -= .85*gill
    # 鳍条有分支，靠近边缘膜变薄。
    t,q = np.ogrid[:272,:1760]
    t,q = (t.astype('f')-12)/248,(q.astype('f')-16)/1728
    # 鳍膜中半透明的分支鳍条同时影响法线、厚度、透光率。
    density = sample(fin_map,.5+(q-.5)*(.84+.14*t),t,detail=False)
    ray = fade((density-111)/63)
    fray = grain(36,182,272,1760)
    if gold or ranchu:
        # 眶顶暗，腹侧留下不连续的银弧，避免整圈亮成等宽的金属环。
        eye,pupil,rough,silver,height = paint(grain,[251,242,228],[21,24,31],[255,224,147],[249,246,235],
                                             melanin=.34,dorsal=.53,
                                             wash=([34,38,48],lambda r,up,blot: .94*fade(np.maximum(up+.14,7*(r-.74))+.4*blot)))
    else:
        eye,pupil,rough,silver,height = paint(grain,[166,138,87],[29,25,23],[240,196,113],[246,238,207])
    def down(a):
        return a.reshape(272,2,288,2,-1).mean(axis=(1,3))
    bump = np.empty((H,W),'f')
    bump[:752] = relief
    bump[752:,:1760] = .88*ray+.08*fray
    bump[752:,1760:] = down(height)[...,0]*.05
    dv,du = np.gradient(bump)
    n = np.stack([-du,dv,np.ones_like(du)],axis=-1)
    n /= np.linalg.norm(n,axis=-1,keepdims=True)
    normal = Image.fromarray(np.rint(127.5+127.5*n).astype('uint8'))
    normal.save(dst/'normal.png')
    normal.save(dst/'nor.jpg',quality=96,subsampling=0)
    coats = COATS[name]
    size = 2*W,((len(coats)+1)//2)*H
    colors,materials = Image.new('RGBA',size),Image.new('RGB',size)
    for i,coat in enumerate(coats):
        noise = grain(9,17)
        if gold or ranchu:
            # 面颊没有鳞片，色斑的边界比体侧柔和。
            X = s+.014*noise+(.002+.005*scale)*fleck
            A = a+.08*clouds+.026*fleck
        else:
            X = s+.018*noise+.006*fleck
            A = a+.13*clouds+.05*fleck
        def spots(*centers):
            d = np.full_like(X,10)
            for cx,cy,w,h in centers:
                d = np.minimum(d,((X-cx)/w)**2+((A-cy)/h)**2)
            return fade((1-d)*(1.5+3*scale if gold else 6))
        ivory,red,ink = [224,220,206],[213,50,21],[31,32,37]
        body = np.full((*X.shape,3),ivory,'f')
        fin = [176,165,148]
        if koi:
            if i==3:
                body = mix(body,red,fade((1-((s-.155)/.081)**2-(a/.79)**2+.08*noise)*8))
            elif i==4:
                body = mix(body,[200,147,55],fade((flank+1.25)*2))
                fin = [215,162,81]
            else:
                body = mix(body,red,spots((.15,.14,.12,1.36),(.36,-.24,.139,1.96),(.56,.51,.108,1.71),(.79,-.12,.095,1.91)))
                if i:
                    body = mix(body,ink,spots((.34,.94,.065,.62),(.52,-.7,.069,.72),(.72,.65,.064,.6),(.87,-.28,.037,.48)))
                if i==2:
                    body = mix(body,ink,spots((.18,-.65,.09,1.72),(.43,.3,.082,2.32),(.67,-.96,.081,1.48),(.82,1.2,.046,1.11)))
        elif guppy:
            fin = [220,39,26] if i else [44,147,220]
            body = mix(body,[26,37,53],fade((X-.42)*18))
            body = mix(body,fin,fade((flank-.03+noise*.22)*2)*fade((X-.27)*11))
            body = mix(body,[18,38,61],fade((fleck-1)*4)*scale)
        elif gold:
            # 银底留白穿过肩部，额斑、颊斑和腹部金鳞各自成片。
            fin = [241,100,16]
            if coat=='橙白':
                # 背斑沿鳞列向两侧错落分叉，尾柄保留银白的缺口。
                patch = spots((.20,-.15,.16,1.18),(.395,.64,.127,.88),(.56,-.18,.20,1.27),
                              (.625,-1.32,.184,.66),(.47,-1.60,.082,.52),(.70,1.25,.105,.79),
                              (.875,.36,.085,1.03),(.292,1.95,.043,.23),(.13,-2,.025,.18),
                              (.299,-1.68,.049,.35),(.062,-1.95,.021,.18),(.81,-1.85,.04,.21))
                body = mix(body,fin,patch)
                body = mix(body,[255,161,17],patch*scale*fade(.64-flank+.45*clouds+.16*cells))
            elif coat=='朱红':
                fin = [238,46,12]
                body = mix(body,fin,fade((flank+1.34+.065*noise)*2.8))
                body = mix(body,[255,132,14],scale*fade(.16+.39*clouds+.44*cells)*.65)
            elif coat=='五花':
                # 只提取红色素和墨点，明暗与鳞片法线仍由统一的鳞面决定。
                fin = [100,77,85]
                cu = (s-.268)/.79+.046*np.sin(2*a)
                cv = .5+.48*(abs(a)/np.pi*2-1)+.048*np.sin(7*s)
                light = sample(extra[0],cu,cv,False)
                vermilion = sample(extra[0],cu,cv,False,'R')-light
                body = mix(body,[104,121,145],fade((flank+.36+.29*noise)*1.6)*fade((s-.12)*9))
                scarlet = fade((vermilion-33)/31)*fade((s-.29)*14)
                body = mix(body,red,np.maximum(scarlet,spots((.154,0,.155,1.85),(.45,-.34,.127,.84))))
                body = mix(body,[19,19,27],fade((94-light)/36)*fade((s-.25)*16))
            elif coat=='墨':
                fin = [22,25,36]
                body = mix(body,[16,19,26],fade((flank+1.5)*2))
                body = mix(body,[50,48,56],.55*fade(.18+.24*noise-flank)*scale)
            else:
                patch = spots((.15,.18,.135,1.61),(.27,-.69,.105,.61),(.47,-.18,.137,1.05),
                              (.578,-1.07,.177,.66),(.68,-1.58,.091,.58),(.492,1.31,.137,.86),
                              (.78,.73,.125,.84),(.892,-.81,.065,.52),(.38,-1.76,.046,.27))
                fin = red
                if coat=='银红':
                    patch = spots((.16,-.04,.125,1.51),(.92,-.2,.13,1.68))
                    fin = ivory
                body = mix(body,red,patch)
        else:
            fin = [233,98,39]
            if coat=='橙红':
                fin = [232,72,17]
                # 腹缝两侧在同一高度收为暖橙，避免下唇至腹部出现一条白线。
                body = mix(body,fin,.83+.17*fade((flank+.92+.06*noise)*3))
                body = mix(body,[255,158,45],.42*pad*fade(.55-flank+.18*clouds))
            else:
                # 红帽在眉弓前压低，颊垫仍透白。两侧沿用同一个体不同的鞍斑。
                cheek = np.exp(-((s-.085)/.082)**2-((flank+.015)/.63)**2)
                hood = fade((.353-X+.024*clouds)*23)
                hood *= fade((flank+.43+.08*clouds+.04*wen-1.08*cheek)*5)
                hood *= fade((s-.006)*48+.17+.08*fleck)
                patch = spots((.368,-.32,.044,.39),(.518,-.54,.048,.31),(.573,-.67,.014,.088),(.638,-.3,.021,.151),
                              (.506,.26,.044,.29),(.56,.53,.018,.09),(.613,.29,.024,.13),(.975,.16,.061,2.15))
                body = mix(body,[198,18,21],np.maximum(hood,patch))
                body = mix(body,[255,195,171],.44*cheek)
                body = mix(body,[255,171,140],.25*pad*fade((.36-flank)*2))
            body = mix(body,[243,144,92],.62*fade((.046-s)*36))
            body = mix(body,[247,168,55],.36*fade((clouds+.4*fleck)*1.3)*scale*fade((190-body[...,2])/80))
        shade = .97-.089*flank+.024*noise+.026*fleck+.018*grainy+.078*cells-.18*gill
        if gold:
            # 鳃盖前半透出血色，边缘转亮。吻端保留唇肉，别让白斑把两唇抹平。
            shade += .055*cheek+.085*lip-.18*seam+.035*cheek*fleck-.24*socket+.085*eye_fold
            if coat!='墨':
                body = mix(body,[251,149,98],.37*cheek+.45*fade((.031-s)*40))
                body = mix(body,[255,205,148],.21*pearl+.09*lip+.11*eye_fold)
        # 吻端两侧浅鼻孔，随头部表面弯曲。
        nose = .061 if gold or ranchu else .079 if koi or guppy else .09
        nostril = ((s-nose)/.008)**2+((abs(a)-.94)/.069)**2
        shade += .17*np.exp(-((nostril-1.55)/.84)**2)-.69*np.exp(-nostril)
        body *= shade[...,None]
        body = mix(body,[82,28,23],fade((.001-s)*200))
        alb = np.full((H,W,4),255,'uint8')
        orm = np.zeros((H,W,3),'uint8')
        def write(box,color,thick,roughness,shine,alpha=1):
            alb[box][:,:,:3] = np.clip(color,0,255)
            alb[box][:,:,3] = np.clip(alpha*255,0,255)
            for j,value in enumerate((thick,roughness,shine)):
                orm[box][:,:,j] = np.clip(value*255,0,255)
        shine = .06+scale*(.17+.36*glint+.055*fleck)
        if gold: shine += .14*pearl+.07*lip
        if coat=='墨': shine *= .19
        write(np.s_[:752,:],body,.55+.1*clouds,.42-.12*glint+.025*grainy,shine)
        if gold:
            reach = {'橙白':.37,'朱红':.91,'五花':.61,'红白':.53,'银红':.28,'墨':1.2}[coat]
            pigment = fade((reach-t+.14*grain(5,28,272,1760)+.18*ray)*2.2)
            if coat=='红白': pigment *= fade((t-.12)*5)
        elif guppy:
            pigment = np.ones_like(ray)
        elif ranchu:
            reach = .68 if coat=='红白' else .92
            pigment = fade((reach-t+.09*np.sin(11*q)+.05*fray)*3.1)
        else:
            pigment = fade((.83-t+.15*np.sin(11*q)+.036*fray)*2)
        tint = mix(np.array([183,173,152] if koi else ivory,'f'),fin,pigment)
        if gold and coat in ('五花','橙白','红白'):
            blot = grain(9,31,272,1760)
            dots = fade((blot-(.65 if coat=='五花' else 1.24))*4)
            tint = mix(tint,ink if coat=='五花' else fin,dots)
            pigment = np.maximum(pigment,dots)
        elif not (guppy or gold):
            dots = fade((grain(13,69,272,1760)-1.04)*2)*fade((t-.18)*6)
            tint = mix(tint,[134,106,68] if koi else [190,88,28],dots*.5)
            tint *= (.82+.24*ray+.062*grain(7,145,272,1760))[...,None]
        if guppy and not i: tint = mix(tint,[14,29,63],fade((fray+.5*np.sin(88*q)-.4)*3))
        edge = fade((1-t+.008*fray)*35)
        opacity = (.23+.21*pigment+.50*ray+.16*(1-t)+.028*fray+(.24 if guppy else 0))*edge
        if ranchu or (gold and coat in ('橙白','红白','银红')):
            # 透白鳍梢保留象牙色鳍条和细窄反光边，条间的薄膜仍能透出背景。
            rim = fade((t-.88)*10)
            opacity += (.18*ray+.17*rim)*edge*(1-pigment)
            tint = mix(tint,[248,232,199],(.82*ray+.16*rim)*(1-pigment))
        write(np.s_[752:,:1760],tint*(.84+.25*ray+.03*fray)[...,None],.2+.48*ray,.35,.06,opacity)
        iris = down(eye)
        if gold:
            tint = {'朱红':[1,.86,.67],'五花':[.87,.96,1],'红白':[1,.91,.75],'墨':[.47,.53,.60]}
            iris *= tint.get(coat,[1,1,1])
        elif ranchu:
            iris *= [.57,.60,.65] if i==0 else [.69,.55,.43]
        write(np.s_[752:,1760:],iris,*[down(v)[...,0] for v in (pupil,rough,silver)])
        cell,mat = Image.fromarray(alb),Image.fromarray(orm)
        if not i:
            cell.save(dst/'color.png')
            mat.save(dst/'material.png')
        at = (i%2*W,i//2*H)
        colors.paste(cell,at)
        materials.paste(mat,at)
    colors.save(dst/'alb.webp',quality=94,exact=True)
    materials.save(dst/'orm.jpg',quality=95,subsampling=0)
    print(name,coats)


if __name__=='__main__':
    bake(sys.argv[1])
