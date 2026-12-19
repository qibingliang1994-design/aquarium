"""珍珠马甲三条。仅替换主片鳃盖之后、尾柄之前的体侧实拍花纹。"""
import json
import numpy as np
from PIL import Image
from common import HERE, RAW, enc, gauss, lin, lum, sample
from coats import sm, mix

# 各截线的展开图列号，以及原片上背缘、暗带、腹缘的 (x,y)。胸鳍或腹鳍丝遮挡处提前收口。
CUTS = {
    'sreejith': [(516,944,262,825,417,705,702), (675,1058,289,956,509,822,815),
                 (864,1215,329,1110,589,969,895), (1096,1430,376,1328,674,1195,1016),
                 (1304,1629,445,1542,785,1400,1094), (1518,1839,517,1746,875,1635,1169)],
    'maurer': [(516,649,368,534,546,459,735), (704,791,379,691,599,604,828),
               (913,945,404,851,657,774,879), (1132,1080,479,1016,703,931,950),
               (1322,1194,549,1155,740,1099,941), (1460,1290,607,1268,760,1231,921),
               (1590,1385,653,1372,785,1355,910)],
    'arda2': [(516,634,909,598,1003,566,1158), (695,706,916,668,1039,628,1190),
              (910,786,927,751,1050,710,1208), (1112,868,967,841,1073,799,1198),
              (1316,937,1004,918,1091,893,1183), (1458,999,1033,979,1101,958,1163),
              (1565,1041,1044,1019,1101,997,1153)],
    'grodno': [(516,3398,1484,3319,1910,3170,2364), (705,3194,1385,3074,1870,2930,2311),
               (924,2940,1306,2794,1822,2651,2180), (1090,2702,1274,2577,1710,2462,1994),
               (1290,2417,1268,2324,1620,2246,1848), (1440,2190,1258,2116,1575,2050,1734),
               (1590,1954,1307,1909,1524,1862,1655)],
    'balashov': [(516,630,401,626,505,614,594), (720,698,381,696,500,683,623),
                 (918,781,373,778,495,774,621), (1126,856,392,853,487,846,582),
                 (1320,918,405,917,476,911,545), (1450,951,411,951,473,948,524),
                 (1590,990,418,988,466,984,502)]
}
SOURCES = ['pearl-'+k for k in CUTS]


def flank(key, rgb, orm, pos, normal):
    # 按实际网格的投影高度分上下段。两端暗带的落点取自比萨主片，内部的转折和断点完全随原照。
    j = np.arange(rgb.shape[1], dtype='f')
    col, *lines = np.float32(CUTS[key]).T
    top, high, u, v, bottom, low = [np.interp(j,col,q).astype('f') for q in lines]
    y = np.arange(len(rgb),dtype='f')[:,None]
    stripe = np.interp(j,[516,625,835,1120,1370,1590],[310,323,323,302,282,286]).round().astype(int)
    z = pos[...,2]
    mid = z[stripe,j.astype(int)]
    t = (mid-z)/np.where(y<stripe,z[0]-mid,mid-z[-1])
    sx = u+np.maximum(-t,0)*(top-u)+np.maximum(t,0)*(bottom-u)
    sy = v+np.maximum(-t,0)*(high-v)+np.maximum(t,0)*(low-v)
    with Image.open(RAW/('pearl-'+key)/'raw/side.jpg') as im:
        region = (int(sx.min())-2,int(sy.min())-2,int(sx.max())+3,int(sy.max())+3)
        raw = sample(np.asarray(im.crop(region).convert('RGB'),dtype='f')/255,sx-region[0],sy-region[1])
    # 原照只转移局部明暗。去掉展缸的缓变照明和色偏，压制孤立亮点，不将纯白当成反照率。
    def detail(c):
        a = gauss(c,1)
        return a-gauss(a,39)+(.82 if key=='balashov' else .45)*(a-gauss(a,4))
    d = np.stack([detail(c) for c in np.moveaxis(raw,2,0)],2)
    band = lum(d).astype('f')
    spread = np.sqrt(gauss(band**2,39)+.026**2)
    # 主片的各通道分别标定，保留暖色胸腹和原照珠点内部的冷暖变化。
    fine = lum(rgb).astype('f')
    fine -= gauss(fine,1)
    def transfer(c, channel):
        base = gauss(c,39)
        contrast = np.sqrt(gauss((c-base)**2,39))
        tint = channel-band
        tint -= band*gauss(tint*band,39)/spread**2
        # Maurer 片带有明显蓝紫色散，降低这部分高频色差。
        signal = (band+(.72 if key=='maurer' else 1.28)*tint)/spread
        return base+2.95*np.tanh(signal/2.55)*contrast+.45*fine
    skin = np.stack([transfer(rgb[...,i],d[...,i]) for i in range(3)],2)
    wt = sm(col[0],col[0]+108,j)*sm(col[-1],col[-1]-115,j)*sm(37,119,y)*sm(614,509,y)
    # 胸鳍的透明扇面、腹鳍丝和原照下缘的鳍根不取样。
    if key in ('arda2','grodno','sreejith'):
        wt *= 1-sm(356,412,y)*sm(913,642,j)
    if key=='maurer': wt *= sm(571,496,y)*(1-sm(359,425,y)*sm(785,630,j))
    if key=='arda2':
        wt *= 1-sm(340,376,y)*sm(1100,1005,j)
        wt *= 1-sm(317,465,y)*sm(1205,1440,j)
    # Grodno、Balashov 后腹区透视收缩，暗带下按实际清晰度提前交还主片。
    if key in ('grodno','balashov'):
        wt *= 1-(.87 if key=='grodno' else .72)*sm(stripe+17,stripe+130,y)
        wt *= sm(1520,1310,j)
    # 在色阶两端留出暗纹和亮珠的层次。共用微法线，过渡带外不写回。
    skin = np.where(skin<.25,.25+.10*np.tanh((skin-.25)/.10),skin)
    skin = np.where(skin>.73,.73+.14*np.tanh((skin-.73)/.14),skin)
    skin = lin(skin)
    L = lum(skin).astype('f')
    mx = skin.max(-1)+.001
    blue = sm(.02,.25,gauss(np.clip((skin[...,2]-skin[...,0])/mx,0,1),8))
    sat = gauss(1-skin.min(-1)/mx,8)
    guan = np.clip(.72*sm(.06,.45,gauss(L,10))+.5*blue,.05,.95)*(1-.75*sm(.35,.8,sat)*(1-blue))
    back = sm(.45,.85,normal[...,2])
    hp = np.clip(gauss(L/np.maximum(gauss(L,9),.001)-1,1),-.6,.6)
    rough = np.clip(.4-.1*guan-.1*(hp-gauss(hp,3)),.2,.6)+.12*back
    guan *= (1-.85*back)*(1-.55*sm(-.25,-.75,normal[...,2]))
    orm[...,1] += (rough-orm[...,1])*wt
    orm[...,2] += (guan-orm[...,2])*wt
    return skin, wt


def pack(atlas, rects, pos, N, u8, limit):
    x,y,w,h = rects['body']
    assert (w,h)==(1860,1316) and pos.shape[:2]==(h,1740)
    out = {k:np.tile(u8(atlas[k]),(1,3,1)) for k in ('alb','orm')}
    for i,key in enumerate(CUTS,1):
        sl = np.s_[y+h//2-1:y-1:-1] if i%2==0 else np.s_[y+h//2:y+h]
        side = np.s_[h//2-1::-1] if i%2==0 else np.s_[h//2:]
        j = x+(i//2)*atlas['alb'].shape[1]
        src = np.s_[sl,x:x+pos.shape[1]]
        dst = np.s_[sl,j:j+pos.shape[1]]
        rgb = atlas['alb'][src][...,:3].astype('f')
        orm = atlas['orm'][src].astype('f')
        skin,wt = flank(key,rgb,orm,pos[side],N[side])
        col = lin(rgb)
        take = wt>0
        out['alb'][dst][take,:3] = u8(enc(mix(col[take],limit(skin[take]),wt[take])))
        out['orm'][dst][take,1:] = u8(orm[take,1:])
    atlas.update(out)
    photos = json.loads((HERE/'sources.json').read_text('utf8'))['photos']
    refs = [photos[k] for k in ['pearl',*SOURCES]]
    credit = ' '.join(f"{s['author']} · {s['title']} · {s['license']} {s['licenseUrl']} {s['url']}" for s in refs)
    return ['折带','宽锯齿','细断带'], credit+'。同种体侧实拍，逐段配准，分离照明，校色和合成珠纹与反光层。派生贴图 CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/'
