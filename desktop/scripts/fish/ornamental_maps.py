"""桌面观赏鱼的独立花色。s 从吻到尾，a 从背中线绕到腹缝，左右体纹连续。"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
from eyemap import paint, fade
from objnoise import blend
from ornamental import COATS, FACE, FORM, STATIONS, material_keys
from scales import lobes, shingle, soften

# 同一行鳞片的间距（体长）、单侧行数。金鱼一行约 26 片，锦鲤约 36 片。
SCALES = {'koi':(.0215,14),'gold':(.037,14),'ranchu':(.041,13)}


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
    koi = name=='koi'
    gold,ranchu = name=='gold',name=='ranchu'
    if gold or ranchu:
        # 吻端的网格绕着嘴收拢，图集里的噪声贴上去会拉成朝嘴汇聚的褶子。头前这一段改按体表的真实位置取样。
        hat = lambda q,knots: np.stack([np.interp(q,knots,e) for e in np.eye(len(knots))]).astype('f')
        along,turn = hat(s[0],[row[0] for row in FACE[name]]),hat(np.abs(a[:,0]),np.linspace(0,np.pi,10))
        fore,high,out = [turn.T@(np.array([row[c] for row in FACE[name]],'f').T/1000)@along for c in (1,2,3)]
        out *= np.sign(a)
        near = np.broadcast_to(fade((.115-s)*14),(752,W))
        spot = .36*fore+.48*high-.80*out,-.80*fore+.60*high,.48*fore+.64*high+.60*out   # 格点斜过来，看不出方格
        clouds,fleck,grainy = [blend(f,*spot,cell,seed,near) for f,cell,seed in ((clouds,.048,3),(fleck,.0095,7),(grainy,.0022,11))]
    fin_map,*extra = material_keys(name)
    start = .255 if koi else .335 if ranchu else .36                  # 头盖不生鳞，颈背处再往前长一点
    # 前压后的叠瓦鳞：后缘一弯反光，紧贴其后的一线落影，每片的明暗略有出入。
    pitch,rows = SCALES[name]
    cs,cv,rim,cast = shingle(s+.0016*clouds+.0008*fleck,abs(a)/np.pi+.0035*clouds,start-.06,pitch,rows)
    scale = fade((s-start+.012+(.052*fade((flank-.15)*1.8) if gold else 0))*30)*fade((1.03-s)*14)*(.55+.45*fade((1.02-abs(flank))*6))
    own = np.sin(cs*917.3+cv*433.1+np.sign(a)*2.1)
    crest = np.exp(-((rim-.17)/.115)**2)*(1+.28*own)
    cells = scale*(1.0*crest-1.35*cast-.2+.38*own+.35*fleck)
    glint = np.clip(scale*crest*(.78+.42*clouds+.22*fleck),0,1)
    relief = scale*(2.3*(1-rim))+.03*grainy+.10*fleck
    relief = soften(relief)
    snapS,snapA = s+(cs-s)*scale,a+(np.sign(a)*cv*np.pi-a)*scale        # 花斑按整片鳞归色，边缘自然沿鳞缘走
    if gold or ranchu:
        # 用造型的背腹线还原眼周高度，让眶缘阴影、眼下浅褶和头瘤随眼位走。
        _,center,radius,z0 = FORM[name][:4]
        station,_,hi,lo = np.asarray(STATIONS[name][::-1],'f').T
        z = (.5*(1+flank)*np.interp(s,station,hi)+.5*(1-flank)*np.interp(s,station,lo)).astype('f')
        dist = np.hypot(s-center,z-z0)/radius
    if ranchu:
        # 额冠至颊垫有细小沟回，眼、唇与鳃盖处淡出。
        pad = fade((.318-s)*21)*fade((s-.004)*60)*fade((flank+1.04)*5)
        pad *= fade((dist-1.1)*1.1)
        # 头瘤是一粒粒紧挨着的泡状肉瘤，额顶细、颊垫粗。瓣面鼓起，瓣缘是半透明的浅色薄边。
        wide = np.interp(s,station,np.asarray(STATIONS[name][::-1],'f')[:,1]).astype('f')
        side = (wide+.09*np.exp(-((s-.115)/.113)**2-((flank+.35)/.49)**2)+.096*np.exp(-((s-.152)/.118)**2-((flank-.64)/.34)**2))*np.sin(a)
        face = fade((.31-s)*8)
        front,side,rise = s+(fore-s)*face,side+(out-side)*face,z+(high-z)*face
        place = [v+.004*clouds for v in (front,side,rise)]
        big = fade((.35-flank)*2)
        fine,gap,tone,r1 = lobes(place,.034,5)
        _,Gap,_,r2 = lobes(place,.062,8)
        head = fade((.335-s)*30)
        dome = np.sqrt(fade(gap/.42))*(1-.55*r1*r1)*(1-.45*big)+1.7*np.sqrt(fade(Gap/.42))*(1-.55*r2*r2)*(.30+.70*big)
        rind = np.maximum(np.exp(-(gap/.13)**2)*(1-.75*big),np.exp(-(Gap/.10)**2)*(.35+.65*big))*pad
        wen = pad*(1.1*dome-1.25)
        relief = relief*(1-.85*pad)+4.6*pad*soften(dome)
        snapS = snapS+(fine[0]+s-front-snapS)*head*(1-scale)
        level = rise+.55*(fine[2]-.004*clouds-rise)                             # 红帽的下缘一半跟着瓣心走。全按瓣归色，边缘像撕开的纸
    # 鳃盖边缘留一条弧形暗线，向下颌回收。
    edge = (.275 if koi else .326)-.064*(flank+.04)**2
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
    n = np.stack([-du,-dv,np.ones_like(du)],axis=-1)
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
            X,A = snapS+.012*noise,snapA+.05*clouds
        else:
            X = snapS+.018*noise+(.006-.004*scale)*fleck
            A = snapA+.11*clouds+(.05-.04*scale)*fleck
        def spots(*centers):
            d = np.full_like(X,10)
            for cx,cy,w,h in centers:
                d = np.minimum(d,((X-cx)/w)**2+((A-cy)/h)**2)
            return fade((1-d)*(2+9*scale if gold else 9))
        ivory,red,ink = [224,220,206],[213,50,21],[31,32,37]
        if not ranchu: red,ink = [196,20,8],[27,23,21]
        body = np.full((*X.shape,3),ivory,'f')
        if gold: body = mix(body,[186,200,204],.62*scale*cast)          # 白鳞根部透青灰，后缘银白
        if koi:
            # 头部是没有鳞的哑光奶白，颊部略黄；体侧鳞根有一层灰网纹，背上几乎看不出。
            body = mix(body,[232,218,188],fade((.27-s)*18)*fade((.75-flank)*1.6))
            body = mix(body,[158,162,156],.62*scale*cast*fade((.80-flank)*1.6)*fade((flank+.75)*2))
        stain = np.zeros_like(scale)
        fin = [176,165,148]
        if koi:
            if i==3:
                body = mix(body,red,fade((1-((s-.155)/.081)**2-(a/.79)**2+.08*noise)*8))
            elif i==4:
                body = mix(body,[204,138,34],fade((flank+1.4)*2))
                body = mix(body,[132,84,20],.60*scale*cast)
                fin = [214,150,52]
            else:
                body = mix(body,red,spots((.15,.14,.12,1.36),(.36,-.24,.139,1.96),(.56,.51,.108,1.71),(.79,-.12,.095,1.91)))
                if i:
                    body = mix(body,ink,spots((.34,.94,.065,.62),(.52,-.7,.069,.72),(.72,.65,.064,.6),(.87,-.28,.037,.48)))
                if i==2:
                    body = mix(body,ink,spots((.18,-.65,.09,1.72),(.43,.3,.082,2.32),(.67,-.96,.081,1.48),(.82,1.2,.046,1.11)))
        elif gold:
            # 银底留白穿过肩部，额斑、颊斑和腹部金鳞各自成片。
            fin = [222,66,8]
            if coat=='橙白':
                # 背斑沿鳞列向两侧错落分叉，尾柄保留银白的缺口。
                patch = spots((.20,-.15,.16,1.18),(.395,.64,.127,.88),(.56,-.18,.20,1.27),
                              (.625,-1.32,.184,.66),(.47,-1.60,.082,.52),(.70,1.25,.105,.79),
                              (.875,.36,.085,1.03),(.292,1.95,.043,.23),
                              (.300,-1.72,.050,.42),(.81,-1.85,.04,.21))
                body = mix(body,fin,patch)
                body = mix(body,[232,104,20],patch*scale*fade(.02-flank+.45*clouds)*.55); stain = patch
            elif coat=='朱红':
                fin = [198,22,6]
                body = mix(body,fin,np.ones_like(scale))
                body = mix(body,[226,104,28],scale*fade((-.18-flank+.10*noise)*1.5)); stain = np.ones_like(scale)
            elif coat=='五花':
                # 只提取红色素和墨点，明暗与鳞片法线仍由统一的鳞面决定。
                fin = [100,77,85]
                cu = (s-.268)/.79+.046*np.sin(2*a)
                cv = .5+.48*(abs(a)/np.pi*2-1)+.048*np.sin(7*s)
                light = sample(extra[0],cu,cv,False)
                vermilion = sample(extra[0],cu,cv,False,'R')-light
                body = mix(body,[112,121,132],fade((flank+.36+.29*noise)*1.6)*fade((s-.12)*9))
                scarlet = fade((vermilion-33)/31)*fade((s-.29)*14)
                body = mix(body,red,np.maximum(scarlet,spots((.154,0,.155,1.85),(.45,-.34,.127,.84))))
                body = mix(body,[19,19,27],fade((94-light)/36)*fade((s-.25)*16))
            elif coat=='墨':
                fin = [27,24,23]
                body = mix(body,[25,21,20],np.ones_like(scale))
                body = mix(body,[60,52,46],.7*fade(-.1+.24*noise-flank)*scale)
                # 墨头不是一块黑：细密的褐灰斑，往下颌渐淡。
                body = mix(body,[104,86,70],fade((s-.01)*30)*fade((.37-s)*20)*(.50*fade(.30*fleck+.85*mottling+.1-.55*flank)))
            else:
                patch = spots((.15,.18,.135,1.61),(.27,-.69,.105,.61),(.47,-.18,.137,1.05),
                              (.578,-1.07,.177,.66),(.68,-1.58,.091,.58),(.492,1.31,.137,.86),
                              (.78,.73,.125,.84),(.892,-.81,.065,.52),(.302,-1.86,.052,.60),(.302,1.86,.052,.60))
                fin = red
                if coat=='银红':
                    patch = spots((.16,-.04,.125,1.51),(.92,-.2,.13,1.68))
                    fin = ivory
                body = mix(body,red,patch); stain = patch
            if coat!='五花':
                # 后缘反光：红鳞只比底色亮一线，描成橙金就是一张鱼鳞网；白鳞泛银，墨鳞是一弯冷灰。
                lit = np.minimum(np.array(fin if coat=='橙白' else red,'f')*1.12+[14,26,10],255)
                body = mix(body,[112,112,112],.58*glint) if coat=='墨' else mix(body,lit,.50*glint*stain)
                if coat!='墨': body = mix(body,[251,251,244],.62*glint*(1-stain))
        else:
            fin = [233,98,39]
            fin = [206,34,10]
            up = np.cos(A)
            # 白鳞是银白珍珠光，鳞根透出一点青灰；头瘤白处是半透明的米白。
            body = mix(body,[196,206,206],.55*scale*cast)
            body = mix(body,[238,226,210],head)
            if coat=='橙红':
                # 背部铜橙、腹部转金黄，额冠鲜红，颊垫往下透成淡橙。
                body = mix(body,[200,54,12],np.full(up.shape,.95))
                body = mix(body,[226,132,52],scale*fade((-.12-up+.10*noise)*1.5))
                body = mix(body,[236,92,30],.50*glint)
                body = mix(body,[208,28,10],head*fade((level+.17)*11))
                body = mix(body,[236,138,64],head*fade((-.10-level)*9))
            else:
                # 红头罩住额、眼和鼻瓣，颊垫下半透白；背上一整片红鞍向两侧垂下两瓣，尾柄再收成红。
                hood = fade((level+.012+.16*(s-.17)-.05*fade((.09-s)*20))*42)
                saddle = fade((up-.60+.62*np.exp(-((X-.52-.05*np.sign(a))/.085)**2)+.34*np.exp(-((X-.74)/.05)**2)-.55*np.exp(-((X-.645)/.035)**2)+.05*noise)*9)*fade((X-.40)*30)
                tailband = fade((X-.90+.05*up)*26)
                red2 = np.maximum(np.maximum(saddle*fade((s-.33)*30),tailband),hood*head)
                body = mix(body,[196,20,8],red2)
                body = mix(body,[232,56,22],.50*glint*red2)
                body = mix(body,[252,250,240],.60*glint*(1-red2))
                body = mix(body,[250,176,150],.30*head*(1-red2)*fade((flank+.75)*2))
            # 瓣缘比瓣面浅，像包着一层薄膜。
            body = body+(np.minimum(body*1.08+34,255)-body)*(.75*rind)[...,None]
            body *= (1+.10*pad*(tone-.5))[...,None]
            body = mix(body,[238,168,146] if coat=='红白' else [240,150,120],.42*fade((.026-s)*60))
        shade = .97-.089*flank+.024*noise+.026*fleck+.018*grainy+.078*cells-.18*gill
        if gold:
            # 鳃盖前半透出血色，边缘转亮。吻端保留唇肉，别让白斑把两唇抹平。
            shade += .055*cheek+.085*lip-.18*seam+.035*cheek*fleck-.24*socket+.085*eye_fold
            if coat!='墨':
                body = mix(body,[251,149,98],.37*cheek+.34*fade((.027-s)*44))
                body = mix(body,[255,205,148],.21*pearl+.09*lip+.11*eye_fold)
                body *= (1+fade((.36-s)*20)*(.022*fleck+.022*mottling+.028*grainy))[...,None]
        # 吻端两侧浅鼻孔，随头部表面弯曲。
        nose = .061 if gold or ranchu else .079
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
        shine = .05+scale*(.16+.52*glint-.10*cast)
        if gold: shine += .16*pearl+.12*lip+.10*cheek
        # 黑色素盖住反光层，墨斑不泛天光的蓝。
        shine *= .22+.78*fade((body.max(-1)-34)/70)
        write(np.s_[:752,:],body,.55+.1*clouds,.42-.12*glint+.025*grainy,shine)
        if gold:
            reach = {'橙白':.37,'朱红':.91,'五花':.61,'红白':.53,'银红':.28,'墨':1.2}[coat]
            pigment = fade((reach-t+.14*grain(5,28,272,1760)+.18*ray)*2.2)
            if coat=='红白': pigment *= fade((t-.12)*5)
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
        elif not gold:
            dots = fade((grain(13,69,272,1760)-1.04)*2)*fade((t-.18)*6)
            tint = mix(tint,[134,106,68] if koi else [190,88,28],dots*.5)
            tint *= (.82+.24*ray+.062*grain(7,145,272,1760))[...,None]
        edge = fade((1-t+.008*fray)*35)
        opacity = (.23+.21*pigment+.50*ray+.16*(1-t)+.028*fray)*edge
        if ranchu or (gold and coat in ('橙白','红白','银红')):
            # 透白鳍梢保留象牙色鳍条和细窄反光边，条间的薄膜仍能透出背景。
            rim = fade((t-.88)*10)
            opacity += (.18*ray+.17*rim)*edge*(1-pigment)
            tint = mix(tint,[248,232,199],(.82*ray+.16*rim)*(1-pigment))
        write(np.s_[752:,:1760],tint*(.84+.25*ray+.03*fray)[...,None],.2+.48*ray,.35,.06,opacity)
        iris = down(eye)
        if gold:
            lum = iris.mean(-1,keepdims=True)
            # 黑鱼的虹膜接近体色，只有瞳孔外一圈细金发亮；其余是深橄榄褐里一圈细金。整圈发白的话，黑身上就剩一只眼睛
            iris *= np.array([.17,.145,.115])+np.array([.40,.31,.17])*fade((lum-168)/50) if coat=='墨' else {'五花':[.52,.52,.50]}.get(coat,[.56,.47,.30])
        elif ranchu:
            iris *= [.80,.66,.44] if i==0 else [.80,.60,.36]                 # 细金环外是深褐，和实拍一致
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
