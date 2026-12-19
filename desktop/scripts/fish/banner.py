"""马夫鱼四个体侧。保留主片左侧，另三侧逐行读取同种照片里两道黑带的四条边，把主片皮肤配准到这些边。"""
import json
import numpy as np
from PIL import Image, ImageOps
from common import HERE, RAW, gauss, sample
from coats import sm

# 原照裁框、是否镜像、框内的吻与尾基、身高配准。最后是带缘搜索窗的中心，每隔 50 原片像素一组。
CUTS = {
    'bannerfish-skin': ((590,424,1590,1190), False, (41,506,800,497), (160,685),
        [(230,310,400,550),(220,320,410,580),(220,340,430,610),(220,350,470,650),(230,360,510,690),
         (250,380,540,740),(260,410,600,780),(280,450,670,815),(310,500,720,845)]),
    'bannerfish-crockford': ((560,178,1834,945), True, (60,520,1024,402), (305,723),
        [(200,290,410,530),(200,290,380,540),(200,300,390,560),(200,310,410,590),(210,320,420,630),
         (210,330,450,670),(230,360,500,720),(250,400,590,770),(300,470,680,815)]),
    'bannerfish-brasher': ((195,242,1345,1162), True, (152,270,798,475), (229,658),
        [(210,290,370,510),(210,300,390,530),(210,320,420,580),(210,330,460,610),(210,350,490,650),
         (230,370,520,700),(230,400,570,740),(260,440,610,760),(280,480,660,770)]),
    'bannerfish-lukasik': ((260,314,1490,1210), False, (171,397,948,603), (152,700),
        [(240,340,420,530),(240,350,430,560),(240,360,450,590),(250,370,470,630),(260,390,500,660),
         (270,400,540,710),(280,410,580,740),(290,430,620,770),(310,460,670,780)])
}
SOURCES = list(CUTS)[1:]


def edges(key):
    box, flip, (a,b,c,d), (top,bot), windows = CUTS[key]
    path = RAW/key/'raw'/('trunk.png' if key=='bannerfish-skin' else 'side.jpg')
    with Image.open(path) as photo:
        crop = photo.crop(box).convert('RGB')
        pixels = np.asarray(ImageOps.mirror(crop) if flip else crop, dtype='f')
    # 水下实拍的红通道容易饱和或衰减，用绿色通道中暗入、亮出的局部梯度找边。
    row = np.arange(225,626)
    z = complex(c-a,d-b)/complex(759,-9)
    p = a+1j*b+z*((np.arange(900)-41)+1j*(np.interp(row,[160,490,685],[top,490,bot])-506)[:,None])
    value = gauss(sample(pixels[...,1],p.real+.5,p.imag+.5),3)
    center = np.stack([np.interp(row,row[::50],w) for w in zip(*windows)],1)
    ix = center.round().astype(int)[...,None]+np.arange(-18,19)
    slope = np.gradient(value,axis=1)[np.arange(len(row))[:,None,None],ix]*np.array([-1,1,-1,1])[None,:,None]
    wt = np.maximum(0,slope)**2
    # 体缘外、同伴遮挡或低对比的行不参与拟合。两端的缺测段在下面接回主片。
    tracks = []
    for j in range(4):
        w = wt[:,j].sum(1)
        ok = w>20
        if key=='bannerfish-crockford': ok &= (row>=270) & (row<590)
        if j==3: ok &= row<500
        track = np.interp(row,row[ok],(wt[ok,j]*ix[ok,j]).sum(1)/w[ok])
        tracks.append(gauss(track[:,None].repeat(9,1),3)[:,4])
    return row,np.stack(tracks,1)


def side(atlas, out, part, tile, pos, base, key, u8):
    # 主片正侧像素 → 躯干原纹素。鳃唇、背腹中线和尾柄仍用主片。
    x,y = 41+938*(.5-pos[...,0]),506-938*pos[...,2]
    row,track = edges(key)
    delta = np.zeros_like(x)
    lo = np.full_like(x,175)
    shift = np.zeros_like(x)
    for j in range(4):
        hi = np.interp(y,row,track[:,j])
        d = np.interp(y,row,base[:,j]-track[:,j])
        if j==3: d *= sm(502,432,y)
        delta += (d-shift)*np.clip((x-lo)/(hi-lo),0,1)
        shift,lo = d,hi
    delta *= sm(172,272,y)*sm(655,565,y)*sm(765,661,x)
    # 沿展开图同一圈移动。限制带缘的压缩量，回到背腹中线和尾柄前已经没有位移。
    v,u = np.indices(x.shape,dtype='f')+.5
    move = delta*(1920/938)*sm(12,271,v)*sm(10,202,x.shape[0]-v)
    move = np.minimum(move,.60*np.maximum(0,x.shape[1]-u-65))
    s = u+gauss(np.maximum.accumulate(u*.60+move,axis=1)-u*.60,6)
    for ch,channels in [('alb',slice(0,3)),('orm',slice(1,3))]:
        a = atlas[ch][part][...,channels].astype('f')
        if ch=='alb':
            # 只移黑带的低频色素。原位鳞片细节与法线同相，旧色界不形成第二条边。
            coarse = np.stack([gauss(f,5) for f in np.moveaxis(a,2,0)],2)
            f = a-coarse
            fine = f*sm(.079,.023,np.abs(f).max(2))[...,None]
            blend = sm(.05,3,np.abs(s-u))[...,None]
            b = sample(coarse,s,v)+fine
            out[ch][tile][...,channels] = u8(a+(b-a)*blend)
        else: out[ch][tile][...,channels] = u8(sample(a,s,v))


def pack(atlas,rects,pos,u8):
    x,y,_,h = rects['body']; w = atlas['alb'].shape[1]
    _,base = edges('bannerfish-skin')
    out = {k:np.tile(u8(atlas[k]),(1,2,1)) for k in ('alb','orm')}
    for i,key in enumerate(SOURCES,1):
        sl = slice(y+(i%2)*h//2,y+(i%2+1)*h//2)
        part = np.s_[sl,x:x+pos.shape[1]]
        a = x+(i//2)*w
        side(atlas,out,part,np.s_[sl,a:a+pos.shape[1]],pos[sl.start-y:sl.stop-y],base,key,u8)
    atlas.update(out)
    photos = json.loads((HERE/'sources.json').read_text('utf8'))['photos']
    credit = ' '.join(f"{s['author']} · {s['title']} · {s['license']} {s['url']}" for s in (photos[k] for k in SOURCES))
    return ['宽尾带','收肩带'], credit+'。三侧黑带按实拍配准。'
