"""原创公子小丑图集。两侧沿腹线展开，沿背中线连续。像素坐标与 clown_studio.py 共用。"""
import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image

DST = Path(__file__).resolve().parents[2]/'public/assets/models/studio/fish_clown'


def bake():
    DST.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(712)
    alb = np.full((2048,4096,4),255,np.uint8)
    orm = np.zeros((2048,4096,3),np.uint8)
    nor = np.empty_like(orm)
    nor[:] = [128,128,255]

    def write(box, color, thick, rough, silver, relief, alpha=1):
        y,x = box
        a = alb[y,x]
        a[...,:3] = np.clip(color,0,255)
        a[...,3] = np.clip(alpha*255,0,255)
        for i,v in enumerate((thick,rough,silver)):
            orm[y,x,i] = np.clip(v*255,0,255)
        dy,dx = np.gradient(relief)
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

    # 颊带在下颌附近圆收，墨边与白带共享圆弧的有符号距离。
    mid = -.050+.011*z+.068*fade((-z-.52)*4)
    mid = mid+.04*fade((-z-.78)*8)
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
    relief = scales*.67+face*(.042*fine+.065*skin)+.68*cheekScale-1.3*groove+.07*(1-face)*fine
    # 肩带肌束向后扇开，尾柄细鳞逐渐让位给尾鳍基部的纵向鳍条。
    shoulder = np.exp(-((u-.342)/.032)**2-((np.abs(a)-1.74)/.37)**2)
    caudal = fade((u-.766)*40)
    bundle = np.exp(-((np.sin(19*np.abs(a)+.24*patch-14*(u-.34)))/.42)**2)
    fibers = bundle*(.18*shoulder+.75*caudal)
    relief = relief*(1-.7*caudal)+1.05*fibers+.025*fine*face
    shade = 1-.20*fade((z-.48)*2)-.085*fade((-z-.5)*2)
    shade = shade*(1+.014*broad+.013*patch+.010*skin+.082*tone-.10*groove-.065*fibers+.014*face*skin)+scales*.106-.02*flank
    # 吻和颊偏琥珀色，体侧转橙红，背部色素更深。
    # 下颌和腹侧有浅色反光组织，颊侧色素细胞形成离散的小色点。
    belly = fade((-z-.37)*1.8)
    spots = fade((-fine-1.18)*1.6)*cheek
    # 腹中线的细鳞较浅，腹缝两侧共用同一个周期的色素噪声。
    noise = noise[wrap+32]
    shade *= 1+.096*cheekScale-.07*spots+.016*face*fine
    amber = fade((.215-u)*6)
    orange = np.stack(np.broadcast_arrays(228+6*z,71+13*z+27*amber+2.4*patch+1.8*broad,8+3*z+3*amber),-1)
    orange[...,1] += 30*belly+2*face*patch
    orange[...,2] += 18*belly
    thick = .88-.36*z**4-.36*fade((u-.64)*7)+scales*.035-.17*cheek

    def cutoff(distance, limit):
        # 断带末端沿弧线渐收，白色与墨边共用圆角，保留不同个体的断带位置。
        radius = .022
        x,y = distance+radius,limit+radius
        return np.hypot(np.maximum(x,0),np.maximum(y,0))+np.minimum(np.maximum(x,y),0)-radius

    def paint(k):
        # 正常三带、背带在两侧各自收尾、断带、岛斑。每张都重新生成墨边和反光通道。
        # 逐尾重画白带的位置与倾角，保留鳞片自身的比例。两侧花纹在背腹中线相接。
        tilt = (.0,.016,-.014,.010,-.012,.005)[k]
        shift = (.0,.012,-.015,-.017,.017,.006)[k]
        axis = .486-.034*z-.045*np.exp(-((z-.18)/.23)**2)-tilt*z-shift
        m = even(np.abs(u-axis)+mid+.008*np.sin(a*4+k)*np.sin(k*1.3))
        cheekBand = even(np.hypot(u-.219+.036*z-.006*v+tilt*v-shift*.65,
                                  np.maximum(-z-.48,0)*.155)-.030-.006*z)
        tailBand = np.abs(u-.739-.003*z+.62*shift+.008*np.sin(a+k))-.028
        if k in (1,2,4,5):
            m = cutoff(m,(.23-.15*np.cos(k)-abs(a))*.12)
        if k in (2,3):
            m = cutoff(m,(.17-abs(a-1.19))*.12+.20*(u-.44)+.002*patch)
        if k in (3,5):
            m = np.minimum(m,np.hypot(u-(.378 if k==3 else .36),(a+1.48)*.122)-.029)
        if k==4:
            # 侧腹岛斑远离中带突角，避免缩小和个体偏移后两者合并。
            m = np.minimum(m,np.hypot(u-.615,(a+1.36)*.115)-.034)
        if k==5:
            m = np.minimum(m,np.hypot(u-.62,(a-1.28)*.12)-.03)
        # 个体的中白带可围住小块底色，封闭色斑与外缘断带分开画。
        for sign in ([1,-1] if k==5 else [-1] if k==3 else [1] if k==4 else []):
            m = np.maximum(m,.023-np.hypot(u-axis,(a-.86*sign)*.086))
        dist = np.minimum(cheekBand,np.minimum(m,tailBand))+pigment
        white = fade(.5-dist*430)
        # 墨边随个体平移取样，粗细连续变化。
        ink = fade(.5+(.0048+.0013*np.roll(broad,k*531,1)+.0005*patch-dist)*300)
        color = orange*(1-ink[...,None])+np.array([26,17,20])*ink[...,None]
        color = color*(1-white[...,None])+(np.array([219,223,230])+3*patch[...,None]*np.array([1,.8,.5]))*white[...,None]
        # 白色反光细胞不随背部橙色素同步变暗，保留鳞界和微小起伏。
        color *= (shade+.105*white*fade((z-.48)*2)+noise*.008)[...,None]
        # 先在环绕的腹侧域滤除跨缝的高频色差，再缩小到运行时图集。
        band = np.arange(-32,32)
        strip = color[band%1440+32]
        avg = (np.roll(strip,1,0)+2*strip+np.roll(strip,-1,0))*.25
        color[band+32] = color[band+1472] = strip+(avg-strip)*fade(1-np.abs(band)/32)[:,None,None]
        write(np.s_[:1504,:],color,thick,.31+.07*white-.07*scales-.026*fibers-.046*cheek-.05*cheekScale+.010*skin+.014*patch+.05*groove+noise*.008,.075+.19*white+.09*cheekScale+.07*belly+.035*scales,relief)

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
    tint = np.stack(np.broadcast_arrays(226+8*t,71+17*t+3*cloud,8+3*t),-1)
    tint = tint*(1-.10*ray+.022*streak+.025*cloud)[...,None]
    rgb = tint*(1-edge[...,None])+np.array([22,14,18])*edge[...,None]
    # 墨边外只让背景透过，不另画一圈浅灰镶边。
    write(np.s_[1504:,:3520],rgb,.80-.42*t+.10*ray,.40-.05*ray+.02*streak,0,ray*2.2+.16*streak,
          np.clip(.94-.28*t+.21*ray+.035*cloud+.34*edge,0,1)*(1-clear))
    # 虹膜褐橙放射纹；中央无色素透光层，瞳孔几何向内收。
    y,x = np.ogrid[-272:272,-288:288]
    r = np.hypot(x,y)/228.57
    theta = np.arctan2(y,x)
    rings = fade((r-.54)*32)*(1-fade((r-.83)*8))
    fiber = np.sin(136*theta+r*7)*.07+np.sin(59*theta-r*12)*.06
    write(np.s_[1504:,3520:],np.array([130,60,18])*(rings*(1+fiber))[...,None]+3,
          fade((r-.54)*32),.38,.02,fiber*rings*.024)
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
