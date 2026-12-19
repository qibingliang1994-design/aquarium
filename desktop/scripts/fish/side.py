"""从原片复原制作用的侧面图。坐标与来源清单里的原片对应。"""
import hashlib
import io
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# 苏门答腊吸盘虾虎的脊线。两端延长后再平滑，保持吻部和尾尖的朝向。
SP = [(3790,735),(3500,742),(3200,772),(2900,802),(2600,838),(2300,895),(2050,975),(1800,1095),(1550,1245),(1300,1410),(1080,1565),(850,1690),(550,1800),(150,1945),(-150,2050)]


def by_length(p):
    t = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]
    return np.stack([np.interp(np.arange(t[-1]), t, a) for a in p.T], -1)


def straighten(im):
    q = by_length(np.array(SP, float))
    k = np.exp(-0.5*(np.arange(-500, 501)/170)**2); k /= k.sum()
    pad = np.concatenate([q[0]+(q[0]-q[1])*np.arange(500, 0, -1)[:, None], q,
                          q[-1]+(q[-1]-q[-2])*np.arange(1, 501)[:, None]])
    q = by_length(np.stack([np.convolve(a, k, 'valid') for a in pad.T], -1))
    d = np.gradient(q, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)
    up = np.stack([-d[:, 1], d[:, 0]], -1)      # 手描线由吻端向左，背侧朝图像上方
    # 横向每列走一个像素，沿脊线法向双线性取样。分行计算控制内存。
    src = np.asarray(im, dtype=np.float32); h, w = src.shape[:2]
    s = np.clip(np.arange(len(q)+120)-60, 0, len(q)-1)
    out = np.empty((2000, len(s), 3), np.uint8)
    for a in range(0, len(out), 100):
        nn = (1000-np.arange(a, a+100))[:, None, None]
        x, y = np.moveaxis(q[s]+nn*up[s], -1, 0)
        x = np.clip(x, 0, w-1.001); y = np.clip(y, 0, h-1.001)
        i, j = x.astype(int), y.astype(int)
        u, v = (x-i)[..., None], (y-j)[..., None]
        rgb = (src[j,i]*(1-u)+src[j,i+1]*u)*(1-v)+(src[j+1,i]*(1-u)+src[j+1,i+1]*u)*v
        out[a:a+100] = np.clip(rgb+0.5, 0, 255)
    return Image.fromarray(out)


def clown_trunk(im):
    # 仅供躯干取色。胸鳍下方的带尖为推定形状。把同一条鱼中带的上段向腹部折回，
    # 逐行对齐两道色界；两侧橙色也取同鱼，接回腹侧的阴影并盖住腹缘前的珊瑚。
    out = im.copy()
    box = (1940, 1110, 3300, 2220)
    tile = im.crop(box)
    mask = Image.new('L', tile.size)
    poly = [(2050,1550),(2300,1320),(2550,1130),(2700,1160),(2830,1420),(2990,1550),
            (3020,1810),(3150,1930),(3170,2155),(2700,2170),(2320,2050),(2080,1870)]
    ImageDraw.Draw(mask).polygon([(x-box[0],y-box[1]) for x,y in poly], 255)
    src = [(870,2770,3054),(940,2758,3023),(1000,2728,3017),(1060,2682,3026),
           (1120,2635,3042),(1170,2598,3054)]
    dst = [(1170,2598,3054),(1210,2530,3058),(1300,2395,3039),(1380,2350,2995),
           (1450,2380,2940),(1570,2470,2863),(1700,2535,2800),(1850,2560,2750)]
    def edges(q,y):
        v,a,b = np.array(q).T
        return np.interp(y,v,a), np.interp(y,v,b)
    rgb = np.asarray(im)
    patch = np.asarray(tile).copy()
    for y in range(1170,box[3]):
        v = round(1170-(y-1170)*0.28)
        a,b = edges(src,v)
        l,r = edges(dst,y)
        x = np.arange(box[0],box[2])
        # 胸鳍后方的白带末端沿两侧斜率收圆；带外的橙色渐接到腹侧，避免整行换样。
        if y>1850:
            t = min((y-1850)/100,1)
            half = max(.5,95*np.sqrt((1-t)*(1+.48*t)))
            l,r = 2655-t-half,2655-t+half
        u = np.interp(x,[box[0],l,r,box[2]],[2060,a,b,3340])
        q = rgb[v,u.round().astype(int)].astype(float)
        gain = np.interp(y,[1170,1460,1690,1950,2050],[1,.90,.82,.60,.56])
        if y>1850:
            u = np.where(x<2654, np.interp(x,[box[0],2654],[2060,a-70]),np.interp(x,[2654,box[2]],[b+70,3340]))
            weight = np.clip((x[:,None]-2654)/180+.5,0,1)
            orange = rgb[v,u.round().astype(int)]*(1-4*weight*(1-weight)) + rgb[v,3170]*(4*weight*(1-weight))
            edge = np.maximum(l-x,x-r)
            mix = np.clip((edge-4)/(10+half*.4),0,1)*t*t*(3-2*t)
            mix = np.maximum(mix,np.clip((y-1946)/5,0,1))[:,None]
            q += (orange-q)*mix
        q[:,1] *= 1-np.clip((q[:,0]-q[:,2])/220,0,1)*np.interp(y,[1170,1600,2000],[0,.45,.6])
        patch[y-box[1]] = np.rint(q*gain)
    tile.paste(Image.fromarray(patch),mask=mask.filter(ImageFilter.GaussianBlur(35)))
    out.paste(tile,box)
    # 原片中带在胸鳍末端下方另有一块黑边白斑。遮挡边缘沿色界裁开，排除前方透亮的胸鳍条。
    box = (2680,1840,3080,2190)
    rim = im.crop((2680,1840,3080,2052))
    mask = Image.new('L',(400,350))
    ImageDraw.Draw(mask).polygon([(231,38),(195,76),(170,105),(154,120),(111,154),(59,210),(59,350),(355,350),(360,87),(295,38)],255)
    out.paste(Image.fromarray(np.pad(np.asarray(rim),((0,138),(0,0),(0,0)), mode='edge')),box,mask.filter(ImageFilter.GaussianBlur(5)))
    # 凹口只用邻近唇肉填充，防止背景卷入吻端。
    lip = Image.new('L',(80,130))
    ImageDraw.Draw(lip).polygon([(0,0),(24,0),(59,69),(27,122),(0,122)],255)
    out.paste(im.crop((1080,1380,1160,1510)),(1040,1380),lip.filter(ImageFilter.GaussianBlur(6)))
    # 削弱原片的顶光，压低背脊亮度，渐进提亮腹部阴影。
    c = np.asarray(out.crop((1040,650,4100,1430)),dtype=float)
    gain = np.interp(np.arange(650,1430),[650,980,1180,1430],[.78,.84,.95,1])
    out.paste(Image.fromarray(np.rint(c*gain[:,None,None]).astype('uint8')),(1040,650))
    c = np.asarray(out.crop((1040,1430,4100,2170)),dtype=float)
    ratio = np.interp(np.arange(1430,2170),[1430,1600,1820,2000,2170],[0,.15,.52,.92,1])
    c += ratio[:,None,None]*np.minimum(c*[.84,2.28,.66],(255-c)*[.83,.46,.3])
    out.paste(Image.fromarray(np.rint(c).astype('uint8')),(1040,1430))
    return out


def mandarin(im, trunk=False):
    # 宽松扩展画布以保留第一背鳍尖和腹鳍。降低原照闪光灯下的饱和度与亮度。
    side = im.transpose(Image.Transpose.FLIP_LEFT_RIGHT).rotate(6, Image.Resampling.BICUBIC, expand=True)
    side = side.convert('RGB', (.79,.04,.03,0, .035,.77,.035,0, .03,.05,.75,0))
    if not trunk:
        return side
    # 胸鳍下叶遮挡体侧。以鳍上青环的两支为界，取同一条鱼的环与内部橙斑，沿弧折回腹缘。
    out = side.copy()
    mask = Image.new('L', side.size)
    ImageDraw.Draw(mask).polygon([(767,670),(813,663),(887,665),(967,668),(986,706),(1006,755),
                                  (1048,808),(1021,858),(915,860),(862,882),(757,854),(745,783)],255)
    src = side.transform(side.size, Image.Transform.AFFINE, (.70,-.03,288, .012,-.42,938), Image.Resampling.BICUBIC)
    out.paste(src, mask=mask.filter(ImageFilter.GaussianBlur(9)))
    # 吻背背光，沿眼前缘和上唇圈定曝光区。压低暗部彩噪，按实照强度等比提亮，保留蓝带和深边。
    box = (210,550,380,770)
    tile = side.crop(box)
    mask = Image.new('L', tile.size)
    ImageDraw.Draw(mask).polygon([(0,0),(170,0),(140,61),(105,87),(109,145),(42,200),(0,209)],255)
    c = np.asarray(tile.filter(ImageFilter.GaussianBlur(1.25)),float)
    peak = c.max(2,keepdims=True)
    lifted = Image.fromarray(np.rint(c*(205/np.maximum(peak,12))**.78).astype('uint8'))
    # 掠射处只有十几个亮度级，先抑制被周向拉长的暗部色噪，亮带保持原宽。
    shadow = Image.fromarray(np.clip((58-peak[...,0])*6,0,225).astype('uint8'))
    lifted.paste(lifted.filter(ImageFilter.GaussianBlur(4)),mask=shadow)
    out.paste(lifted,box,mask.filter(ImageFilter.GaussianBlur(7)))
    # 胸鳍上叶的透影窄于下方的橙斑，沿行取中值去细条，保留色界。
    box = (625,515,815,690)
    tile = side.crop(box)
    mask = Image.new('L', tile.size)
    ImageDraw.Draw(mask).ellipse((10,0,180,164),255)
    rows = np.pad(np.asarray(tile),((0,0),(14,14),(0,0)),mode='edge')
    med = np.median(np.lib.stride_tricks.sliding_window_view(rows,29,axis=1),axis=-1)
    out.paste(Image.fromarray(med.astype('uint8')).filter(ImageFilter.GaussianBlur(1.5)),box,mask.filter(ImageFilter.GaussianBlur(7)))
    # 压低肩部闪光反射的中性分量，保留胸鳍根的青斑和暗边。
    box = (607,540,811,833)
    tile = out.crop(box)
    mask = Image.new('L', tile.size)
    ImageDraw.Draw(mask).ellipse((12,10,192,280),255)
    c = np.asarray(tile,float)
    low = np.asarray(tile.filter(ImageFilter.GaussianBlur(9)),float)
    c = (c-.55*low.min(2,keepdims=True))*(210/np.maximum(low.max(2,keepdims=True),60))**.54 + .28*(c-low)
    out.paste(Image.fromarray(np.clip(c+.5,0,255).astype('uint8')),box,mask.filter(ImageFilter.GaussianBlur(10)))
    # 水平鳍条拖影越过了青带。借用同段较早一截未遮挡的带面，保留橙斑及深边。
    box=(926,630,1056,767)
    mask=Image.new('L',(130,137))
    ImageDraw.Draw(mask).polygon([(41,32),(54,26),(64,28),(73,39),(82,56),(99,68),(123,95),(101,122),(77,103),(56,83),(23,75),(38,54)],255)
    src=out.transform(mask.size,Image.Transform.AFFINE,(.23,.12,844, -.08,.09,630),Image.Resampling.BICUBIC)
    out.paste(src,box,mask.filter(ImageFilter.GaussianBlur(4.6)))
    # 橙斑中部也有一道横向拖影，只平滑带状区。
    box=(837,648,974,708)
    mask=Image.new('L',(137,60))
    ImageDraw.Draw(mask).polygon([(24,22),(34,18),(88,16),(104,20),(108,29),(99,37),(47,34),(28,31)],242)
    src=out.crop(box).filter(ImageFilter.GaussianBlur(4))
    out.paste(src,box,mask.filter(ImageFilter.GaussianBlur(3)))
    return out


def bannerfish_trunk(side):
    # 胸鳍横跨第一条黑带。逐行依实照两端可见的斜率对齐同一条带上半部，保留鳃盖和腹部边界。
    x, y = np.meshgrid(np.arange(260,470), np.arange(410,580))
    edge = np.interp(y, [410,470,514,565,580], [359,381,405,444,456])
    v = 0.7*y+15
    u = np.interp(v, [302,340,375,410,421], [329,340,350,358,361]) + (x-edge)*0.66
    patch = np.asarray(side)[424+v.round().astype(int), 590+u.round().astype(int)]
    mask = Image.new('L', (210,170))
    ImageDraw.Draw(mask).polygon([(18,146),(54,131),(80,114),(142,14),(171,5),(190,95),(115,141),(47,154)],255)
    side.paste(Image.fromarray(patch), (850,834), mask.filter(ImageFilter.GaussianBlur(4)))
    return side


def prepare(name, original, expected, *, trunk=False):
    dest = original.with_name('trunk.png' if trunk else 'side.jpg' if name=='stiphodon' else 'side.png')
    if dest.exists() and hashlib.md5(dest.read_bytes()).hexdigest()==expected: return
    with Image.open(original) as photo:
        im = photo.convert('RGB')
    buf = io.BytesIO()
    if name=='mandarin':
        mandarin(im, trunk).save(buf, 'PNG')
    elif name=='clown':
        clown_trunk(im).save(buf, 'PNG')
    elif name=='stiphodon':
        straighten(im).save(buf, 'JPEG', quality=97, subsampling=0)
    elif name=='chromis':
        # 原照头部下倾，依同种蓝绿色参照纠正闪灯造成的红黄偏色。
        im = im.rotate(14, Image.Resampling.BICUBIC)
        im.convert('RGB', (0.75, 0, 0, 0,  0, 0.96, 0, 0,  0, 0.47, 0.65, 0)).save(buf, 'PNG')
    else:
        angle, center = {'harlequin':(-18,(1800,1300)), 'btang':(11,(1500,930)), 'bannerfish-skin':(-5.75,(631,930))}[name]
        side = im.rotate(angle, Image.Resampling.BICUBIC, center=center)
        if trunk: side = bannerfish_trunk(side)
        side.save(buf, 'PNG')
    data = buf.getvalue()
    if hashlib.md5(data).hexdigest()!=expected: raise SystemExit(f'{name}：侧面加工图与登记值不一致，保留原文件')
    dest.write_bytes(data)
