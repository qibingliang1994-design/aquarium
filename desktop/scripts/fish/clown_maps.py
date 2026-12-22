"""原创公子小丑图集。两侧沿腹线展开，沿背中线连续。像素坐标与 clown_studio.py 共用。"""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import sys
import numpy as np
from PIL import Image

sys.path.insert(0,str(Path(__file__).resolve().parent))
import eyemap
from objnoise import noise3
from orbit import spline

DST = Path(__file__).resolve().parents[2]/'public/assets/models/studio/fish_clown'


# 白带前后缘，按原片侧照逐高度量得，经网格侧视投影换算到图集：绕身角（0 背、π 腹）→ 距吻端（全长单位）。
# 头带从眼上方起向后斜，中段鼓到鳃盖缘前收住，黑边落在缘上，白色不跨过鳃缝。中带前缘在体侧中段向头部鼓，一直延到腹底，
# 胸鳍挡住的一段参照同种侧逆光与斜面实拍连接。
HEAD = [(0,.108,.146),(.28,.118,.153),(.49,.129,.173),(.65,.146,.194),(.82,.161,.212),(1.0,.173,.226),(1.16,.181,.235),
        (1.31,.186,.240),(1.48,.189,.2415),(1.63,.190,.2415),(1.78,.190,.2405),(1.93,.189,.2355),(2.07,.187,.2255),(2.21,.185,.211),(2.35,.184,.200)]
MIDDLE = [(0,.453,.518),(.25,.452,.518),(.57,.449,.518),(.82,.436,.523),(1.02,.417,.527),(1.17,.398,.522),(1.31,.383,.514),(1.46,.373,.503),
          (1.60,.370,.493),(1.75,.375,.487),(1.88,.384,.484),(2.07,.398,.483),(2.26,.416,.486),(2.48,.436,.494),(2.72,.453,.505),(2.97,.460,.508),(3.1416,.461,.508)]
TAIL = [(0,.718,.764),(.33,.720,.766),(.99,.721,.771),(1.61,.722,.773),(2.2,.726,.771),(2.83,.734,.767),(3.1416,.737,.765)]

# 头部体表的真实位置，由 clown_studio.py 的成品网格量得。每行是距吻端（全长归一），再是从背到腹等分十处的前后、高、半宽，单位千分之一全长。
# 脸前端的网格绕着嘴和眼收拢，不能按纵站推算。只用来给皮肤颗粒定位，形体小改不必重量。
FACE = [(0,[511,504,487,472,463,463,468,481,499,509],[21,18,8,0,-6,-7,-7,-3,4,8],[1,16,28,35,40,40,38,31,19,2]),
        (.01,[498,491,476,462,455,454,460,471,487,496],[31,27,17,6,-2,-7,-10,-10,-7,-5],[1,18,34,43,47,47,44,37,23,3]),
        (.02,[485,479,465,452,446,446,451,461,475,483],[41,37,25,13,2,-6,-13,-17,-19,-18],[1,21,39,50,54,54,51,43,26,3]),
        (.03,[473,468,458,449,444,444,448,455,466,470],[61,56,42,24,8,-6,-20,-33,-42,-46],[1,25,47,60,65,65,61,51,32,4]),
        (.04,[461,458,451,445,441,441,444,449,456,459],[75,68,52,32,13,-4,-22,-40,-54,-61],[1,27,50,63,68,68,64,54,34,4]),
        (.055,[446,445,443,439,437,436,438,441,444,444],[89,82,63,40,18,-3,-25,-47,-67,-77],[1,28,51,65,70,71,67,56,35,4]),
        (.075,[425,425,425,425,425,424,425,425,425,425],[102,95,76,52,25,-3,-30,-58,-82,-91],[1,29,51,66,72,73,70,59,36,4]),
        (.1,[400,400,400,400,400,400,400,400,400,400],[115,107,83,54,28,-6,-39,-71,-97,-107],[1,31,56,67,76,78,74,62,37,4]),
        (.14,[360,360,360,360,360,360,360,360,360,359],[133,124,91,59,29,-9,-48,-86,-117,-129],[1,34,63,75,82,84,80,66,40,5]),
        (.19,[310,310,310,310,310,310,310,310,310,310],[156,144,112,72,31,-10,-55,-99,-135,-149],[2,35,63,80,87,88,84,70,43,5]),
        (.24,[260,260,260,260,256,256,260,260,260,260],[179,166,130,86,38,-8,-58,-108,-148,-163],[2,35,64,85,92,93,89,71,44,5]),
        (.3,[200,200,200,200,199,200,199,200,199,196],[195,182,152,105,44,-16,-73,-122,-156,-165],[2,33,57,77,81,84,78,63,34,6])]


def bake():
    DST.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(712)
    alb = np.full((2048,4096,4),255,np.uint8)
    orm = np.zeros((2048,4096,3),np.uint8)
    nor = np.empty_like(orm)
    nor[:] = [128,128,255]

    def write(box, color, thick, rough, silver, relief, alpha=1, grain=None):
        y,x = box
        a = alb[y,x]
        a[...,:3] = np.clip(color,0,255)
        a[...,3] = np.clip(alpha*255,0,255)
        for i,v in enumerate((thick,rough,silver)):
            orm[y,x,i] = np.clip(v*255,0,255)
        dy,dx = np.gradient(relief)
        if grain is not None:
            # 图集宽是高的两倍，页面按归一坐标还原切线。各向同性的颗粒要把纵向坡度减半，否则会读成横向笔触。
            gy,gx = np.gradient(grain)
            dy,dx = dy+.5*gy,dx+gx
        n = np.stack([-dx,dy,np.ones_like(dx)],axis=-1)
        nor[y,x] = 127.5+127.5*n/np.linalg.norm(n,axis=-1,keepdims=True)

    def fade(x):
        t = np.clip(x,0,1)
        return t*t*(3-2*t)

    # 手绘色带中线、腹部断带和墨边，脊线两侧纹理独立。以全长归一化。
    y,x = np.ogrid[:1504,:4096]
    u = (x.astype('f')-48)/5000
    a = (y.astype('f')-752)*np.pi/720
    z = np.cos(a)
    v = np.sin(a)
    noise = rng.normal(size=(1504,4096)).astype('f')

    def grain(rows, cols, height=1440, width=4096):
        """指定格数的平滑随机场，单位方差。纵向首尾相接，腹缝两侧取值一致。"""
        g = np.pad(rng.normal(size=(rows,cols)).astype('f'),((3,3),(0,0)),mode='wrap')
        f = np.asarray(Image.fromarray(g).resize((width,height),Image.Resampling.BICUBIC,
                       box=(0,3,cols,rows+3)))
        return (f-f.mean())/f.std()

    wrap = (np.arange(1504)-32)%1440
    broad,patch,skin,fine = [grain(*n)[wrap] for n in ((9,10),(26,28),(84,90),(230,330))]
    # 色带边界由大尺度游走和鳞片尺度的细碎进退组成，没有固定周期。
    pigment = .0021*broad+.0011*patch+.00045*skin
    def even(d):
        # 按体表实际长度归一，收尾和尖角处的墨边与侧缘同宽。
        dy,dx = np.gradient(d)
        return d/np.maximum(1,np.hypot(dx*5000,dy*720/np.pi/.12))

    # 每条带的前后缘沿绕身角连成曲线，左右两侧共用，个体差异在 paint 里加。
    turn = np.arccos(np.clip(z,-1,1))[:,0]
    def edges(table):
        t,front,rear = zip(*table)
        return [np.array([at(q) for q in turn],'f')[:,None] for at in (spline(t,front),spline(t,rear))]
    bands = [edges(table) for table in (HEAD,MIDDLE,TAIL)]
    turn = turn[:,None].astype('f')
    # 覆瓦鳞：整周 48 行，隔行错半格。前部平缓抬升，后缘圆弧落下，法线、颜色、粗糙度共用鳞界。
    row = a*24/np.pi+.28*np.sin(u*9)+.025*patch
    line = np.floor(row)
    cell = u*66+.5*(line%2)+.36*((row-line-.5)*2)**2+.04*skin
    ridge = cell-np.floor(cell)
    flank = fade((u-.20)*9)*(1-.45*fade((u-.70)*9))
    plate = ridge*(1-fade((ridge-.86)/.14))*np.sin(np.pi*(row-line))**.6
    scales = plate*flank*np.clip(.74+.2*broad,.3,1.1)
    tone = np.sin(line%48*12.9898+np.floor(cell)*78.233)*43758.547
    tone = (tone-np.floor(tone)-.5)*flank
    # 头部无大鳞：细颗粒皮肤，颊部有一道前鳃盖骨浅沟。
    face = 1-fade((u-.17)*12)
    arc = np.hypot((u-.108)/.060,(np.abs(a)-1.28)/.86)-1+.014*patch
    groove = np.exp(-(arc/.045)**2)*fade((u-.105)*28)*fade((np.abs(a)-.95)*3)
    # 嘴角到眼下保留比侧身细的鳞列。让鳃盖和胸鳍肌鞘上的纹理随各自的布线收敛。
    cheek = face*fade((u-.032)*23)*fade((.99-z)*2)
    tiny = np.mod(row*1.5+.045*skin,1)
    tile = np.mod(u*106+.5*np.floor(row*1.5)+.85*(tiny-.5)**2+.025*fine,1)
    cheekScale = cheek*np.sin(np.pi*tiny)*tile*(1-fade((tile-.76)/.24))
    scales *= 1-.68*np.exp(-((u-.34)/.023)**2-((np.abs(a)-1.78)/.24)**2)
    # 头、颊和唇是哑光的绒面皮肤：在体表三维坐标里铺两级极细的颗粒，高光被打散，不成片。往后在鳃盖缘附近隐去。
    bare = 1-fade((u-.185+.004*patch)*11)
    hat = lambda q,knots: np.stack([np.interp(q,knots,e) for e in np.eye(len(knots))]).astype('f')
    along,round_ = hat(u[0,:1560],[row[0] for row in FACE]),hat(np.abs(a[:,0]),np.linspace(0,np.pi,10))
    place = [round_.T@(np.array([row[c] for row in FACE],'f').T/1000)@along for c in (1,2,3)]
    place[2] = place[2]*np.sign(v)
    grit,sand,gold,dust = [np.pad(noise3(*place,cell,seed),((0,0),(0,4096-1560))) for cell,seed in ((.0032,3),(.0019,5),(.0030,7),(.0028,9))]
    dust = (fine*(1-bare)+dust*bare)/np.hypot(1-bare,bare)         # 毛孔和细纹在头部也用体表取样
    pores = fade((-dust-1.5)*2)
    pebble = .42*np.tanh(1.1*grit)+.58*np.tanh(1.1*sand)
    # 嘴角到眼后下方有一道波浪形的褶。
    fold = (np.abs(a)-1.60+4.2*(u-.06)-.035*np.sin(u*520)-.02*np.sin(u*1130+1))/.024
    fold = np.exp(-fold**2)*fade((u-.060)*70)*fade((.135-u)*60)
    # 体侧鳞片压低浮雕，靠鳞缘窄沟而不是整片鼓包来分界。
    rimline = fade((ridge-.80)/.16)*fade((1-ridge)/.05)*np.sin(np.pi*(row-line))**.5*flank
    relief = scales*.34-.30*rimline+face*(.030*dust-.15*pores)-.9*fold+.30*cheekScale-1.25*groove+.035*(1-face)*fine
    # 肩带肌束向后扇开，尾柄细鳞逐渐让位给尾鳍基部的纵向鳍条。
    shoulder = np.exp(-((u-.342)/.032)**2-((np.abs(a)-1.74)/.37)**2)
    caudal = fade((u-.766)*40)
    bundle = np.exp(-((np.sin(19*np.abs(a)+.24*patch-14*(u-.34)))/.42)**2)
    fibers = bundle*(.18*shoulder+.75*caudal)
    relief = relief*(1-.7*caudal)+1.05*fibers+.040*dust*face
    shade = 1-.20*fade((z-.48)*2)-.03*fade((-z-.5)*2)
    shade = shade*(1+.014*broad+.013*patch+.010*skin+.082*tone-.10*groove-.065*fibers+.014*face*skin)+scales*.106-.02*flank
    # 吻和颊偏琥珀色，体侧转橙红，背部色素更深。
    # 下颌和腹侧有浅色反光组织，颊侧色素细胞形成离散的小色点。
    belly = fade((-z-.37)*1.8)
    spots = fade((-dust-1.18)*1.6)*cheek
    # 腹中线的细鳞较浅，腹缝两侧共用同一个周期的色素噪声。
    noise = noise[wrap+32]
    shade *= 1+.096*cheekScale-.07*spots+.016*face*dust+.026*bare*pebble-.08*fold
    amber = fade((.215-u)*6)
    # 活体色素不是一层均匀的釉：红色素细胞成片疏密不同（偏朱红 / 偏金橙的大斑块），黄色素在头颊和鳞缘处透出，
    # 背侧零星的黑色素小点，吻和唇薄处透出肉色暖光。第 38 批头脸只有 ±3 级的起伏，特写读成搪胶玩具（N1 P0）。
    hue = .55*broad+.35*patch+.25*skin
    melano = fade((fine-1.9)*2.2)*fade((z-.05)*2.5)*(1-.6*face)
    lipGlow = face*fade((u-.0)*30)*fade((.06-u)*25)
    orange = np.stack(np.broadcast_arrays(238+4*z+3*hue,86+10*z+21*amber+5*hue+3*fade(rimline)+2.4*patch,5+2*z+2*amber+1.2*hue),-1)
    orange[...,1] += 3*belly+2*face*patch+2.5*cheek*fade(skin+.3)
    orange[...,2] += 2*belly
    orange[...,1] += bare*(5*fade((gold-.35)*1.1)+2*pebble)
    orange = orange*(1-.22*melano[...,None])*(1-.18*lipGlow[...,None])+np.array([248,150,96])*(.18*lipGlow)[...,None]
    # 眼睑薄唇翻起处容易接光成一圈亮边，真鱼这里是略深的细褶。圆心与半径同 clown_studio.py 的 EYE。
    lid = np.hypot((u-.119)/.0255,(np.abs(a)-.934)*3.18)
    orange = orange*(1-.42*np.exp(-((lid-1)/.13)**2))[...,None]
    thick = .88-.36*z**4-.36*fade((u-.64)*7)+scales*.035-.17*cheek

    def cutoff(distance, limit):
        # 断带末端沿弧线渐收，白色与墨边共用圆角，保留不同个体的断带位置。
        radius = .022
        x,y = distance+radius,limit+radius
        return np.hypot(np.maximum(x,0),np.maximum(y,0))+np.minimum(np.maximum(x,y),0)-radius

    def paint(k):
        # 正常三带、背带在两侧各自收尾、断带、岛斑。每张都重新生成墨边和反光通道。
        # 逐尾错开白带的位置、宽窄和前鼓的幅度，左右两侧也略有不同。
        shift = (.0,.007,-.006,.004,-.008,.005)[k]
        slim = (.0,.004,-.003,.005,-.002,.002)[k]
        bulge = (1,.82,1.10,.90,1.04,.94)[k]
        side = .0025*np.sin(a*2+k*1.7)+.003*v*np.sin(k*1.3)
        def strip(n, move, calm):
            front,rear = bands[n]
            front = calm+(front-calm)*bulge
            q = u-move-side
            return even(np.maximum(front+slim-q,q-rear+slim))
        head,m,tail = strip(0,shift*.25,.150),strip(1,shift,.452),strip(2,shift*.5,.724)
        def upper(d, start):
            # 背上断开一小口，两侧各自圆收。
            return cutoff(d,(start-turn)*.12)
        def lower(d, end):
            return cutoff(d,(turn-end)*.12)
        # 喉部收成圆尖。后缘不越过鳃盖缘，个体错位也不例外。
        head = lower(np.maximum(head,u-.2425),2.24+.05*np.sin(k*2.1))
        # 个体差异只取活体常见的样子：中带不到腹底、背上断口、尾带腹侧不合拢、头带在颈背断开、腹侧另有一块小白斑。
        if k==1: m = lower(m,2.34)
        if k==2: m = upper(m,.24)
        if k==3: tail = lower(tail,2.30)
        if k==4: head = upper(head,.17)
        if k==5: m = np.minimum(lower(m,2.16),upper(m,2.60))
        dist = np.minimum(head,np.minimum(m,tail))+pigment
        # 白带与墨边的过渡收到成品图两三个纹素，原先五六个纹素宽的斜坡在原像素下发糊。
        white = fade(.5-dist*640)
        # 墨边随个体平移取样，粗细连续变化。
        # 墨边是活体色素带：宽窄随个体斑块与逐鳞进退起伏（约 0.3–0.7 倍均宽），外缘略散成色素点，不是等宽的描线。
        width = .0046+.0014*np.roll(broad,k*531,1)+.0008*np.roll(patch,k*97,0)+.0004*skin+.0005*tone
        ink = fade(.5+(np.maximum(width,.0016)-dist)*460)
        ink = np.maximum(ink,fade(.5+(width+.0018-dist)*460)*fade((-fine-.9)*1.5)*.85)
        color = orange*(1-ink[...,None])+np.array([26,17,20])*ink[...,None]
        # 白带是鸟嘌呤反光细胞层：逐鳞明暗、偏青白，边缘处透出一点下层的橙，不是一层哑光白漆。
        pearl = np.array([233,238,244])+(5*patch+4*skin+9*tone)[...,None]*np.array([1,1,1.05])
        pearl = pearl+np.array([20,-6,-26])*(.35*fade(.5-(dist+.004)*300)*(1-ink))[...,None]
        color = color*(1-white[...,None])+pearl*white[...,None]
        # 白色反光细胞不随背部橙色素同步变暗，保留鳞界和微小起伏。
        color *= (shade+.105*white*fade((z-.48)*2)+noise*.008)[...,None]
        # 先在环绕的腹侧域滤除跨缝的高频色差，再缩小到运行时图集。
        band = np.arange(-32,32)
        strip = color[band%1440+32]
        avg = (np.roll(strip,1,0)+2*strip+np.roll(strip,-1,0))*.25
        color[band+32] = color[band+1472] = strip+(avg-strip)*fade(1-np.abs(band)/32)[:,None,None]
        write(np.s_[:1504,:],color,thick,.29+.07*white-.085*scales+.07*rimline-.026*fibers+bare*(.27-.05*pebble)-.03*cheekScale+.018*skin+.022*patch+.05*groove+noise*.008,.055*(1-.8*bare)+.17*white*(1+.25*tone)*(1-.35*bare)+.09*cheekScale+.015*belly+.035*scales+.03*fade(skin)*(1-.8*bare),relief,grain=.74*bare*pebble)

    # 鳍条、黑缘、透明镶边。下方所有鳍各自展开，不从体表投射。
    y,x = np.ogrid[:544,:3520]
    s,t = (x-32)/3456,(y-24)/496
    streak,cloud,joint = [grain(n,m,544,3520) for n,m in ((5,420),(6,16),(60,40))]
    # 19 根不等距鳍条，外段各自在不同位置分叉。强弱、宽窄逐根不同，膜上只有细纵纹。
    count = 19
    stops = np.cumsum(rng.uniform(.76,1.24,count+1))
    stops = (stops-stops[0])/(stops[-1]-stops[0])
    phase = np.interp(s[0],stops,np.arange(count+1))[None]+.10*t*cloud
    near = np.clip(np.rint(phase),0,count).astype(int)
    split = .23*fade((t-rng.uniform(.34,.62,count+1)[near])*1.7)
    width = rng.uniform(.10,.15,count+1)[near]*(1-.35*t)
    ray = np.exp(-((np.abs(phase-near)-split)/width)**2)*rng.uniform(.7,1,count+1)[near]
    # 近端鳍条埋在肌鞘内，逐条从不同深度露出。
    ray *= .20+.80*fade((t-.12-.09*cloud)*3)
    ray = ray*(1+.10*joint*fade(t*3))
    rim = t+.011*cloud+.010*ray+.005*streak
    # 首末鳍条接回身体处黑色素逐渐变薄，避免窄尖处叠成黑线。
    edge = fade((rim-.795)*20)*(.56+.44*fade(np.minimum(s,1-s)*10))
    clear = fade((t-.969)*33)
    tint = np.stack(np.broadcast_arrays(236+6*t,84+16*t+3*cloud,5+2*t),-1)
    tint = tint*(1-.10*ray+.022*streak+.025*cloud)[...,None]
    rgb = tint*(1-edge[...,None])+np.array([22,14,18])*edge[...,None]
    # 墨边外只让背景透过，不另画一圈浅灰镶边。
    write(np.s_[1504:,:3520],rgb,.80-.42*t+.10*ray,.40-.05*ray+.02*streak,0,ray*2.2+.16*streak,
          np.clip(.96-.20*fade(t*1.25)+.14*ray+.03*cloud+.80*edge,0,1)*(1-clear))
    # 虹膜：琥珀底上的黑色素云斑、瞳孔缘的金环和零散鸟嘌呤亮点，画法见 eyemap.py。
    rgb,pupil,rough,silver,lift = eyemap.paint(grain,[240,110,14],[62,26,14],[176,78,18],[240,150,66],melanin=-.50,dorsal=.16,
                                              wash=([40,18,20],lambda rho,up,blot: .92*fade((.765-rho+.05*blot+.04*up)*7)))
    write(np.s_[1504:,3520:],rgb,pupil,rough,silver,lift*.03)
    # 两列三行，额外花色只占用颜色和材质贴图。保留原始 4K 单格供 Blender 使用。
    w,h = 3840,1792
    colors,materials = Image.new('RGBA',(2*w,3*h)),Image.new('RGB',(2*w,3*h))
    # 编码互不依赖，放到线程里并行。
    pool,jobs = ThreadPoolExecutor(4),[]
    for k in range(6):
        paint(k)
        for pixels,target in [(alb,colors),(orm,materials)]:
            tile = Image.fromarray(pixels).resize((w,h),Image.Resampling.LANCZOS)
            target.paste(tile,((k%2)*w,(k//2)*h))
        if not k:
            for name,pixels in [('color',alb),('material',orm),('normal',nor)]:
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
