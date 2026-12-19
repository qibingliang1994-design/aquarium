"""锦鲤和琉金的个体花色。实拍给色斑位置，底材保留鳞纹、虹膜和鳍条结构，法线共用。"""
import numpy as np
from PIL import Image
from common import RAW, enc, gauss, lum, sample


def sm(a, b, x):
    t = np.clip((x-a)/(b-a), 0, 1)
    return t*t*(3-2*t)


def mix(a, b, t): return a+(b-a)*t[..., None]


def strip(plan):
    """按原片截线（吻端到尾柄的百分比、两端像素坐标）把转身和斜拍拉直。"""
    key = plan['source']
    with Image.open(RAW/key/'raw/side.jpg') as im:
        a = np.asarray(im.convert('RGB'), dtype=np.float32)/255
    t, u = np.mgrid[0:1:384j, 0:100:1024j].astype('f')
    steps, *ends = np.float32(plan['cuts']).T
    left, top, right, bottom = [np.interp(u, steps, p) for p in ends]
    rgb = sample(a, left+(right-left)*t, top+(bottom-top)*t)
    # 俯拍背鳍遮住的窄带以同一截线两边的皮色补齐，避免把白鳍当成体侧纵纹。
    covered = {'koi-kohaku':(58,.43,.67), 'koi-sanke':(56,.02,.26), 'koi-showa':(67,.52,.79)}
    if key in covered:
        start, lo, hi = covered[key]
        i, j = int(lo*len(rgb)), int(hi*len(rgb))
        v = sm(lo, hi, t)
        color = mix(rgb[i], rgb[j], v)
        rgb = mix(rgb, color, sm(start-3,start+2,u)*sm(lo,lo+.04,t)*sm(hi,hi-.04,t))
    return np.stack([gauss(c, 4) for c in np.moveaxis(rgb, 2, 0)], -1)


def drift(key, shape, rows, cols, sig):
    """低频起伏，均方差 1。同一花色每次相同"""
    q = np.random.default_rng(list(key.encode())).standard_normal((rows*8, cols*8)); q = gauss(q, sig); q = (q-q.mean())/q.std()
    j, i = np.mgrid[0:1:shape[0]*1j, 0:1:shape[1]*1j]
    return sample(q[..., None].repeat(3, 2).astype('f'), i*(cols*8-2)+.5, j*(rows*8-2)+.5)[..., 0]


def color(plan, pos, relief):
    key = plan['source']; dorsal = key.startswith('koi-')
    x, y, z = np.moveaxis(pos, 2, 0)
    u = (.5-x)/(.5-x[:, -1].mean())
    r = np.linspace(-1, 1, len(pos), dtype=np.float32)[:, None]   # 腹 — 左侧 — 背 — 右侧 — 腹
    h = (z-z.min(0))/np.maximum(np.ptp(z, axis=0), 1e-5)
    if dorsal: v = .5+.77*r
    else:
        v = 1-h+sm(.72,.99,h)*(.088+.47*y)
        u = u+.21*y                                     # 单侧照片绕过背腹，另一侧按体宽斜接
    # 俯拍（或斜拍）的截线投到体侧时，斑缘会被竖直拉到肚皮，像套了条纹衫。越往体侧走得越弯，左右两面各走各的
    u = u+drift(key, u.shape, 9, 12, 5)*(.030*sm(.10,.55,abs(r)) if dorsal else .035*sm(.05,.6,1-h)) if key!='koi-karashi' else u
    if key=='gold-redwhite':
        # 原鱼体浅，斑带投到琉金的高身体上会拉成竖条：体侧放宽取样成大块，再弯、上下错开，细白缝由起伏截断
        body = sm(.16,.34,u); edge = drift(key+'-edge', u.shape, 13, 18, 4)
        u = u-.42*np.maximum(u-.2,0)+body*(.045*drift(key+'-bend', u.shape, 5, 5, 5)+.010*edge)
        v = np.clip(v+body*.20*drift(key+'-lift', u.shape, 5, 8, 5), 0, 1)
    swatch = strip(plan)
    R, G, B = np.moveaxis(sample(swatch, u*swatch.shape[1], v*len(swatch)), 2, 0)
    white, red, orange, black = np.float32([[.56,.54,.49],[.57,.039,.019],[.61,.16,.026],[.032,.038,.048]])
    if dorsal:
        if key=='koi-karashi':
            dye = mix(white, np.float32([.58,.34,.044]), sm(.95,.56,abs(r))*(.84+.16*sm(.18,.75,R-B)))
        else:
            # 红斑收在侧线上下，下沿按鳞片一片一片地退，不是一条齐边
            low = .60+.075*drift(key+'-low', u.shape, 3, 16, 5)+.03*drift(key+'-scale', u.shape, 22, 40, 3)
            weight = sm(low+.07,low-.07,abs(r))
            m = sm(.07,.24,R-G) if key=='koi-sanke' else sm(.15,.39,R-G)
            if key=='koi-tancho': m *= sm(.36,.13,abs(r))*sm(.35,.25,u)
            dye = mix(white, red, m*weight)
            relief = relief**(.62-.30*m*weight)          # 白地、红斑上的鳞缘只是同色的轻微深浅，保留整张网会像罩了渔网。黄鲤（芥子）的网是品种特征，不减
            if key in ('koi-sanke','koi-showa'): dye = mix(dye, black, sm(.37,.15,R)*weight)
    elif key=='gold-red': dye = mix(orange, red, .44+.5*sm(.26,.69,R-G))
    elif key=='gold-black':
        # 原片上方有一条蓝色灯光。只保留暗部的局部变化，不把顶光投在鱼身上。
        tone = sm(.04,.32,(R+G)*.5)
        dye = mix(np.float32([.020,.022,.030]), np.float32([.043,.053,.082]), tone)
        dye *= (1+.42*sm(.45,0,h))[..., None]
        relief = relief**1.85
    else:
        weight = sm(.95,.72,abs(r)+.05*drift(key+'-low', u.shape, 3, 14, 5))
        if key=='gold-redwhite': dye = mix(white, red, sm(.09,.27,R-B+.11*drift(key+'-gap', u.shape, 5, 12, 5))*weight)
        else: dye = mix(white, orange, sm(.12,.42,R-B)*weight)
        if key=='gold-calico': dye = mix(dye, black, sm(.57,.28,np.maximum(R,G))*weight)
    return dye*(relief*(.82+.25*(1-h)))[..., None]


def crown(pos):
    """按同一张照片上的肩斑跨过琉金背中线。"""
    h, w = pos.shape[:2]
    mid = h//2
    j, i = np.ogrid[-360:360, :w]
    row = np.s_[mid-360:mid+360, :w]
    p = pos[row]
    # 同一张片的肩部沿斜向连续跨过中线，不把肩斑沿背鳍折回去。
    u = i+.5+(.16*j+105)*sm(0,590,i)*sm(1540,1070,i)
    v = mid-313+.77*j+np.clip((910-i)*.18,-35,45)-.45*np.maximum(j-110,0)
    v += sm(700,911,i)*sm(1120,990,i)*(.32*j-33)
    mask = sm(-232,-89,j)*sm(346,188,j)*sm(.495,.45,p[...,0])*sm(1600,1440,i)
    return row, u, v, mask


def ryukin(atlas, rects, pos, L):
    x, y, _, h = rects['body']
    w = pos.shape[1]
    row, _, _, mask = crown(pos)
    p = pos[row]
    # 正侧轮廓上的两个转折是实物形状。只在头顶校正过陡的切线，顶点不动。
    slope = np.arctan2(np.gradient(p[..., 2], axis=1), -np.gradient(p[..., 0], axis=1))
    head = mask*sm(.17, .25, p[..., 0])
    n = atlas['nor'][y:y+h, x:x+w][row]
    n[..., 0] += head*np.clip(1.35*(slope-gauss(slope, 44)), -.44, .44)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    # 只让原鱼保留橙斑内的黑痣，其余花色的鳞缘亮度取同条邻鳞。法线共用。
    scar = sm(1, .56, np.hypot((pos[..., 0]-.018)/.016, (pos[..., 2]+.074)/.021))
    jj, ii = np.nonzero(scar)
    for a in (L, atlas['nor'][y:y+h, x:x+w]):
        t = scar[jj, ii]
        a[jj, ii] += (a[jj, ii-55]-a[jj, ii])*(t if a.ndim==2 else t[:, None])


# 六张实拍的虹膜、鳍根和鳍梢色样，按去光后的线性底色近似。黑龙睛只取色，不借眼形。
RYUKIN = {
    'gold':          ([.31,.26,.19], [.58,.24,.055], [.48,.35,.19]),
    'gold-red':      ([.20,.075,.026], [.59,.032,.016], [.59,.115,.067]),
    'gold-calico':   ([.20,.19,.15], [.32,.28,.19], [.075,.076,.09]),
    'gold-redwhite': ([.29,.19,.094], [.52,.066,.028], [.49,.46,.42]),
    'gold-orange':   ([.26,.107,.039], [.61,.114,.023], [.49,.48,.46]),
    'gold-black':    ([.023,.020,.022], [.019,.021,.045], [.027,.029,.076]),
}


def ryukin_fin(key, k, tile):
    # 用原琉金的鳍条分布重新分色。原膜覆盖率含橙白原鱼的色斑，不能复用到每条鱼。
    _, alpha, _, thick, rough, _ = tile
    ray = np.clip((.46-rough)/.12, 0, 1)
    y, x = np.linspace(0,1,len(ray))[:,None], np.linspace(0,1,ray.shape[1])[None,:]
    dist = 1-x if k=='caudal' else 1-y if k=='dorsal' else y if k=='anal' else x
    _, root, tip = RYUKIN[key]
    fade = sm(.12, .67, dist-.11*ray)
    if key=='gold-redwhite' and k=='caudal': fade = 1-(1-fade)*sm(.62,.28,y)
    c = mix(np.float32(root), np.float32(tip), fade)
    ink = key=='gold-black'
    c *= (.67+ray*(1.29 if ink else .75))[..., None]
    skin = sm(.66,.96,thick)
    a = (.969+.008*ray if ink else .38+.39*ray+(.32 if key=='gold-red' else .20)*(1-fade))
    a = sm(.02,.38,alpha)*np.maximum(a, skin)
    t = np.maximum((.78+.22*ray if ink else .14+.48*ray), skin)
    return c, a, t


def pack(plans, atlas, rects, tiles, pos, border, u8, limit, balance, polish, back, root=None):
    """3×2 格，每格沿用原留边。整图只拼 8 位通道，避免同时持有六份浮点图集。"""
    H, W = atlas['alb'].shape[:2]
    assert 1<=len(plans)<=6 and max(3*W, 2*H)<=8192
    w = pos.shape[1]
    body = tiles['body']
    L = lum(body[0][:,:w]).astype('f')
    gold = any(p.get('source', '').startswith('gold-') for p in plans)
    if gold: ryukin(atlas, rects, pos, L)
    out = {k:np.tile(u8(atlas[k]), (2,3,1)) for k in ('alb','orm')}
    relief = np.clip(L/np.maximum(gauss(L,14),.014), .53, 1.35)
    for i, plan in enumerate(plans):
        key = plan.get('source', 'gold')
        if not gold and 'source' not in plan: continue
        dye = body[0][:,:w] if key=='gold' else color(plan, pos, relief)
        # 锦鲤保留标本每枚鳞的反光分布，红、黄素和深黑斑压住银光。
        # 琉金底图已有橙白斑，先从体表明暗提取鳞缘，避免旧花色透印到新花色。
        lum0 = lum(dye).astype('f')
        sat = 1-dye.min(-1)/np.maximum(dye.max(-1), .001)
        if not gold:
            layer = body[5][:,:w].astype('f')
        else:
            layer = .72*relief**1.5*(1-.85*back)*(1-.8*sm(.2,.4,pos[...,0]))
        silver = layer*sm(.025,.42,gauss(lum0,10))*(1-.75*sm(.35,.8,gauss(sat,8)))
        if key=='gold-black':
            silver = .033*sm(.84,1.35,relief)**2*sm(.31,.21,pos[...,0])
        if key!='gold': dye = balance(dye, silver).astype('f')
        tint = dye.mean((0,1))
        caudal = dye[:, -32:].mean((0,1))
        for k, (x,y,bw,bh) in rects.items():
            if k=='barbel' or (k.startswith('eye') and not gold): continue
            if key=='gold' and not k.startswith(('eye','pectoral')): continue
            if k.startswith('eye'):
                # 保留原眼虹膜颗粒、瞳孔遮罩及角膜。压掉实拍虹膜里的成对黑斑。
                base, _, _, iris, _, guan = tiles[k]
                l = lum(base)
                grain = 1+.10*np.tanh(5*(gauss(l, 2)/np.maximum(gauss(l, 8), .02)-1))
                shade = .85+.28*np.tanh((gauss(l, 17)-.27)/.23)
                # 双眼共用原琉金的法线格，压低孤立黑斑烘上的假凹坑。
                if not i: atlas['nor'][y:y+bh, x:x+bw, :2] *= .23
                n_ = len(iris); A, B = np.meshgrid((np.arange(n_)+.5)/n_*2.24-1.12, 1.12-(np.arange(n_)+.5)/n_*2.24)
                d = np.hypot(A-.045, B+.044)/.474                      # 瞳孔半径 = 1
                tone = np.float32(RYUKIN[key][0])
                if key!='gold-black':
                    # 原照：银白的金属虹膜，瞳孔外一圈细金环，外半圈散着几粒黑点，最外缘暗下去
                    rng = np.random.default_rng(31+7*i+(k=='eyeR'))
                    fleck = gauss(rng.standard_normal((n_, n_)), 5); fleck = sm(1.5, 2.5, fleck/fleck.std())*sm(1.2, 1.45, d)
                    tone = mix(np.broadcast_to(.62*tone/tone.max()+.16, (n_, n_, 3)), np.broadcast_to(np.float32([.66,.43,.11]), (n_, n_, 3)), np.exp(-((d-1.12)/.085)**2))
                    # 金属光泽来自放射状的反光纤维：漫反射压低，亮度交给反光层；边缘早些暗下去，才不像一圈倒了角的瓷环
                    ang = np.arctan2(B+.044, A-.045); t_ = (ang/np.pi*.5+.5)*1400; fib = gauss(rng.standard_normal((5, 1400)).repeat(3, 0), 1.2)[7]; fib = np.interp(t_, np.arange(1400), fib/fib.std())
                    tone = tone*(1-.82*fleck)[..., None]*(.62*(1+.13*np.tanh(fib)*sm(1.1, 1.4, d))*(1-.72*sm(1.5, 2.1, d)))[..., None]; guan = np.clip(iris*(.95-.5*sm(1.6, 2.1, d))*(1-.8*fleck), 0, 1)
                c = mix(.01, tone*(grain*shade)[...,None], iris)
            elif k=='body':
                end = dye[:, -1:]
                t = sm(.05,.95,np.linspace(0,1,bw-w,dtype='f')[None,:])
                if root: end = np.stack([gauss(q.repeat(9, 1), 8)[:, 4:5] for q in np.moveaxis(dye[:, -24:].mean(1, keepdims=True), 2, 0)], -1)
                cap = np.broadcast_to(end, (len(dye), bw-w, 3)) if root and not gold else mix(end, caudal, t)          # 锦鲤尾根是实皮，留住尾柄末端的颜色，到鳍里再换成膜色
                c = np.concatenate([dye, cap], 1)
                guan = np.concatenate([silver, silver[:,-1:]*((1-t) if not root or gold else body[5][:, w:]/np.maximum(body[5][:, w-1:w], .02))],1)
            elif gold:
                c, alpha, thick = ryukin_fin(key, k, tiles[k])
                guan = tiles[k][5]
            else:
                # 鳍膜保留鳍条的明暗，鳍色与个体花色相连。
                base = tiles[k][0].astype('f')
                tone = caudal if k=='caudal' else tint
                c = base*(tone/np.maximum(base.mean((0,1)),.02))**.8
                guan = tiles[k][5]
            if root and k=='caudal':
                # 尾根的皮沿用这条鱼尾柄末端的颜色和银光，顺着鳍条散进膜色
                skin, at = root
                grey = lambda q: at(np.repeat(q[:, w-60:w].mean(1, keepdims=True), 3, 1))[..., 0]
                l = lum(tiles[k][0])
                guan = guan*grey(silver)/np.maximum(grey(body[5]), .02)
                c = mix(c, at(dye[:, -24:].mean(1))*np.clip(l/np.maximum(gauss(l, 14), .02), .6, 1.4)[..., None], skin)
                if gold: alpha = np.maximum(alpha, skin*sm(.02,.38,tiles[k][1]))
            if not k.startswith('eye'): c = limit(c)
            x += i%3*W; y += i//3*H; g = border
            sl = np.s_[y-g:y+bh+g, x-g:x+bw+g]
            def pad(q):
                a = np.pad(q, ((g,g),(0,0),(0,0)), 'wrap' if k=='body' else 'edge')
                return np.pad(a, ((0,0),(g,g),(0,0)), 'edge')
            out['alb'][sl][..., :3] = pad(u8(enc(c)))
            if gold and k!='body' and not k.startswith('eye'):
                out['alb'][sl][..., 3:] = pad(u8(alpha[...,None]))
                out['orm'][sl][..., :1] = pad(u8(thick[...,None]))
            if k=='body':
                # 浅底银鳞上覆盖色斑会削弱反光，粗糙度也要跟着新银层变化。
                rough = body[4]+polish*(body[5]-guan)
                if gold: rough[:, :w] = .34-polish*silver-.10*(relief-1)+.12*back
                if key=='gold-black': rough = .41-.125*sm(.79,1.32,np.pad(relief, ((0,0),(0,bw-w)), 'edge'))
                out['orm'][sl][..., 1:2] = pad(u8(np.clip(rough, .2, .72)[..., None]))
            out['orm'][sl][..., 2:] = pad(u8(guan[..., None]))
    atlas.update(out)
