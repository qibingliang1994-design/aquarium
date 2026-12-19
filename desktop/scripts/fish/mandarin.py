"""青麒麟的两种花色。配准到 1800 纹素 / TL 的展开躯干，横向从头到尾，每侧纵向从脊到腹。"""
import json
import numpy as np
from PIL import Image, ImageDraw
from common import RAW, HERE, enc, lin, lum, gauss, sample
from coats import sm, mix

# 成品横坐标、原照截线的上端与下端。只取各条截线之间没有鳍、眼、底景的皮肤。
# Moore 左转 33° 后读数。Sawitri 和 Schofield 的胸鳍均挡住了腹侧，在下沿接回主片。
STRIPS = {
    'moore': [(696,916,718,928,806),(805,974,715,968,844),(946,1050,726,1016,866),
              (1050,1116,731,1085,900),(1150,1195,761,1150,923),(1260,1270,774,1227,931),
              (1390,1338,798,1323,936)],
    'sawitri': [(486,776,375,741,525),(603,705,364,672,526),(707,606,371,606,473),
                (795,550,349,561,452),(859,510,353,500,449),(934,462,351,453,461),
                (992,422,352,419,459),(1050,383,355,368,426),
                (1147,333,365,317,463),(1225,270,360,260,449),(1294,220,350,231,476)],
    'schofield': [(464,602,627,574,831),(612,727,595,705,808),(734,806,621,837,839),
                  (818,920,619,904,823),(908,991,585,963,803),(999,1063,579,1038,781),
                  (1090,1163,578,1130,862),(1155,1190,636,1194,877),(1230,1241,712,1255,898),
                  (1324,1347,756,1317,902),(1390,1404,784,1350,926)]
}
# 颊斑独立配准。矩形为左上、右下对应点，多边形隔开眶周、口角和胸鳍。
CHEEKS = {
    'moore': ((650,791,765,902),[(665,806),(686,805),(709,808),(741,818),(758,872),(751,898),(701,897),(670,882),(671,843)]),
    'sawitri': ((834,528,710,630),[(817,546),(788,537),(745,545),(710,608),(746,622),(792,619),(820,582)]),
    'jacobson': ((600,375,503,451),[(564,381),(586,387),(582,424),(569,439),(528,448),(514,434),(532,402)])
}
SOURCES = ['mandarin-'+k for k in (*STRIPS,'jacobson')]


def original(key):
    with Image.open(RAW/('mandarin-'+key)/'raw/side.jpg') as im:
        if key=='moore': im = im.rotate(33, Image.Resampling.BICUBIC, center=(900,800))
        return np.asarray(im.convert('RGB'), dtype='f')


def flank(key, im, col, orm, normal):
    h, w = col.shape[:2]
    x, y = np.meshgrid(np.arange(w,dtype='f'), np.arange(h,dtype='f'))
    k, *cuts = np.float32(STRIPS[key]).T
    u, v, b, d = [np.interp(x, k, q).astype('f') for q in cuts]
    # 用圆截面的投影高度取色。侧面等距展开，背腹收弧，截线内取样。
    reach = h
    if key=='sawitri':
        reach = np.interp(x,[480,645,785,875,980,1050,1150,1285],[500,510,387,355,334,300,281,306])
    t = .5-.5*np.cos(np.pi*np.minimum(y/reach,1))
    raw = sample(im, u+(b-u)*t, v+(d-v)*t)
    # 按原片中青带、橙区和深边的通道差分色，套用主片色阶，保留带内纹理，舍弃潜水灯的大块明暗。
    r,g,blue = np.moveaxis(raw,2,0)
    teal, amber = {'moore':(52,65),'sawitri':(112,143),'schofield':(69,144)}[key]
    a = np.clip(((g+blue)*.5-r)/teal,0,1.19)
    c = np.clip((r-blue)/amber,0,1.2)
    skin = np.float32([42,40,50])+a[...,None]*[35,144,135]+c[...,None]*[156,89,8]
    skin += .35*(raw-np.stack([gauss(f,4) for f in (r,g,blue)],2))
    skin = np.stack([gauss(f,1.5) for f in np.moveaxis(skin,2,0)],2)
    skin = lin(np.clip(skin/255,.176,.885))
    wt = sm(k[0],k[0]+90,x)*sm(k[-1],k[-1]-58,x)*sm(16,129,y)*sm(588,541,y)
    # Sawitri 胸鳍遮住的范围按原片逐段收回，保住主片腹侧和尾柄最细处。
    if key=='sawitri':
        stop = np.interp(x,[620,710,790,861,923,970,1020,1045,1074,1095,1160,1190,1235,1290],
                         [246,289,366,369,374,340,300,246,165,161,185,179,131,104])
        wt *= sm(stop+23,stop-25,y)
        # 取色区下缘两片青带相遇时，把同色的接头对齐到主片的亮度。
        join = sm(815,868,x)*sm(1057,993,x)*sm(235,355,y)*sm(.18,.63,a)
        skin = mix(skin,col[359:376,890:960].mean((0,1))*1.26,join)
    wt *= 1-sm(200,324,y)*sm(722,598,x)
    back = sm(.45,.85,normal[...,2])
    skin *= (1-.42*back)[...,None]
    # 按变更区域总反照率归一，避开眶周、吻背与鳍。
    L = lum(col)
    skin *= (L*wt).sum()/(lum(skin)*wt).sum()
    # 保留主片的表皮细节，与共享微法线同位。去掉低频斑纹，强边限幅。
    fine = L/np.maximum(gauss(L,2.5),.018)-1
    skin *= (1+np.clip(fine,-.045,.045))[...,None]
    # 反光与粗糙度跟随青带，按主片的光泽计算。
    mx = skin.max(-1)+.001
    ss = sm(.02,.25,gauss(np.clip((skin[...,2]-skin[...,0])/mx,0,1),8))
    sat = gauss(1-skin.min(-1)/mx,8)
    guan = np.clip(.72*sm(.06,.45,gauss(lum(skin),10))+.16*ss,.05,.95)*(1-.75*sm(.35,.8,sat)*(1-ss))
    guan *= (1-.85*back)*(1-.55*sm(-.25,-.75,normal[...,2]))
    col[:] = mix(col,skin,wt)
    orm[...,2] += (guan-orm[...,2])*wt
    orm[...,1] += (.36-.10*guan+.12*back-orm[...,1])*wt
    return wt


def cheek(key, im, col, orm):
    (x0,y0,x1,y1), poly = CHEEKS[key]
    mask = Image.new('L',im.shape[1::-1])
    ImageDraw.Draw(mask).polygon(poly,1)
    # 用相邻蓝底补掉原颊黄点。嘴唇、颏线和蓝色眼圈留在原图上。
    roi = np.s_[176:488,348:633]
    q = col[roi]
    y,x = np.mgrid[176:488,348:633].astype('f')
    first = 391 if key=='sawitri' else 377
    u, v = x0+(x-first)*(x1-x0)/211, y0+(y-209)*(y1-y0)/247
    r,g,b = np.moveaxis(sample(im,u,v),2,0)
    allowed = sample(np.asarray(mask,dtype='f'),u,v)
    dots = gauss(sm(36,145,r-b)*sm(32,102,g)*allowed,2.6)
    keep = Image.new('L',col.shape[1::-1])
    ImageDraw.Draw(keep).polygon([(358,275),(394,192),(456,192),(508,225),(570,312),(606,369),
                                  (553,443),(483,468),(438,464),(402,404),(407,322),(364,306)],1)
    zone = gauss(np.asarray(keep,dtype='f')[roi],7)
    if key=='sawitri':
        # 眼下靠口侧保留主片三角簇。沿蓝底换掉后半圈和竖斑。
        zone *= sm(447,466,x)
        dots *= sm(458,468,x)
    # 蓝底由原片黄斑之外的同一颊面向内延展。
    ok = (q[...,0]<.061) & (q[...,1]<.063) & (q[...,2]>.047)
    low = np.stack([gauss(f*ok,25) for f in np.moveaxis(q,2,0)],2)/np.maximum(gauss(ok.astype('f'),25),1.e-4)[...,None]
    gold = lin(np.stack([np.clip(.30*r+143,148,222),np.clip(.34*g+130,147,211),np.clip(b*.32+54,55,110)],2)/255)
    under = np.clip((b-.59*r)/162,0,1.15)
    low[...,2] += gauss(allowed,10)*(.44*gauss(under*allowed,4)**1.75-.67*low[...,2])
    q[:] = mix(q,mix(low,gold,dots),zone)
    orm[roi][...,2] += (.15-.09*dots-orm[roi][...,2])*zone
    orm[roi][...,1] += (.34+.02*dots-orm[roi][...,1])*zone


def pack(atlas, rects, N, u8, limit):
    x,y,w,h = rects['body']
    assert (w,h)==(1460,1204)
    out = {k:np.tile(u8(atlas[k]),(1,2,1)) for k in ('alb','orm')}
    for i, left, key, marks in [(0,False,'moore','moore'),(1,True,'sawitri','sawitri'),(1,False,'schofield','jacobson')]:
        j = x+i*atlas['alb'].shape[1]
        sl = np.s_[y+h//2-1:y-1:-1] if left else np.s_[y+h//2:y+h]
        rgb = atlas['alb'][sl,x:x+N.shape[1],:3]
        col = lin(rgb.astype('f'))
        orm = atlas['orm'][sl,x:x+N.shape[1]].astype('f')
        im = original(key)
        normal = N[h//2-1::-1] if left else N[h//2:]
        side = np.abs(normal[...,1])>.3
        L = lum(col)
        target = L[side & (orm[...,2]<.5)].mean()
        wt = flank(key,im,col,orm,normal)
        cheek(marks,im if key==marks else original(marks),col,orm)
        # 在新片范围校正曝光，主片眼、吻和首条左侧不受调整。
        take = side & (orm[...,2]<.5)
        L = lum(col)[take]
        gain = (target-L.mean())/(L*wt[take]).mean()
        col *= (1+gain*wt)[...,None]
        part = np.s_[sl,j:j+N.shape[1]]
        changed = np.max(np.abs(col-lin(rgb)),axis=2)>1.e-6
        out['alb'][part][changed,:3] = u8(enc(limit(col[changed])))
        out['orm'][part] = u8(orm)
    atlas.update(out)
    photos = json.loads((HERE/'sources.json').read_text('utf8'))['photos']
    refs = [photos[s] for s in ['mandarin',*SOURCES]]
    credit = ' '.join(f"{s['author']} · {s['title']} · {s['license']} {s['licenseUrl']} {s['url']}" for s in refs)
    return ['交叉尾纹','回钩纹'], credit+'。同种实拍，分区配准、分色、校正光照并合成颊斑和体侧纹。'
