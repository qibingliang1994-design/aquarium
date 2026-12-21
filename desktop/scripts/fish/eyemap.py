"""三种样板共用的虹膜画法与瞳孔形状。
旧眼是"同心黑瞳 + 等距放射纹 + 均匀色环"，特写读成靶心或垫圈。这里改成解剖上的不对称：
瞳孔朝吻端略尖、背侧略平；色素成云斑而不是放射线；瞳孔缘一圈断续的金属环；零散的鸟嘌呤亮点；
背侧受眶缘遮荫更暗。建模脚本、贴图脚本和 skin-real.js 共用 pear() 这一个式子。"""
import numpy as np


def pear(c, s, r):
    """瞳孔缘的梨形系数。c、s 是方位角的余弦（吻向为正）和正弦（背向为正），r 为归一化半径。"""
    return 1+max(0,min(1,(.74-r)/.17))*(.15*max(0,c)**3-.05*max(0,s)**2)


def fade(x):
    t = np.clip(x,0,1)
    return t*t*(3-2*t)


def paint(grain, base, dark, gold, spark, melanin=.22, dorsal=.34, wash=None, bar=None, crescent=None):
    """返回 544×576 眼格的颜色、虹膜掩膜、粗糙度、反光层和浮雕。图集 +x 朝吻端、-y 朝背。
    wash=(颜色, 权重函数) 给上半虹膜罩一层色素；bar=(颜色, 半宽, 倾斜) 让体侧的眼带穿过虹膜；
    crescent=(颜色, 强度) 给背侧一道结构色弧。"""
    y,x = np.ogrid[-272:272,-288:288]
    rho = np.hypot(x,y)/228.57
    c,up = x/np.maximum(rho*228.57,1e-3),-y/np.maximum(rho*228.57,1e-3)
    r = rho/(1+np.clip((.74-rho)/.17,0,1)*(.15*np.maximum(c,0)**3-.05*np.maximum(up,0)**2))
    theta = np.arctan2(y,x)
    blot,fleck,dust = [grain(n,m,544,576) for n,m in ((7,7),(46,48),(150,160))]
    pupil = fade((r-.515)*26)
    cloud = fade(melanin+.55*blot+1.5*(r-.80)+dorsal*up+.16*fleck)
    crypt = np.sin(theta*23+2.2*blot+1.4*np.sin(theta*3))*np.sin(theta*7+blot)
    crypt = fade(crypt*1.6-.35)*fade((.80-r)*5)*fade((r-.55)*16)
    ring = np.exp(-((r-.575-.012*blot)/.034)**2)*np.clip(.72+.3*fleck,.25,1)
    glint = fade((dust+.30*fleck-1.95)*3)*(1-.55*cloud)
    rgb = np.asarray(base,'f')*(1+.07*blot+.05*fleck)[...,None]
    if wash:
        rgb = rgb+(np.asarray(wash[0],'f')-rgb)*np.clip(wash[1](rho,up,blot),0,1)[...,None]
    arc = 0
    if crescent:
        arc = fade(up*1.5-.25+.25*blot)*fade((r-.60)*9)*fade((.98-r)*7)*crescent[1]
        rgb = rgb+(np.asarray(crescent[0],'f')-rgb)*arc[...,None]
    rgb = rgb+(np.asarray(dark,'f')-rgb)*(.80*cloud*(1-.6*arc) if crescent else .80*cloud)[...,None]
    band = 0
    if bar:
        band = fade((bar[1]-np.abs(x/228.57+bar[2]*y/228.57)+.05*blot)*7)
        rgb = rgb+(np.asarray(bar[0],'f')*(1+.10*fleck[...,None])-rgb)*(.86*band)[...,None]
    rgb = rgb*(1-.26*crypt[...,None])
    rgb = rgb+(np.asarray(gold,'f')-rgb)*(.82*ring*(1-.35*band))[...,None]
    rgb = rgb+(np.asarray(spark,'f')-rgb)*(.70*glint)[...,None]
    # 眶缘薄唇投下的窄影，瞳孔内只留极暗的底色。
    rgb = rgb*(1-.42*fade((r-.93)/.14))[...,None]*pupil[...,None]+3
    rough = .46-.16*glint-.08*ring+.05*cloud-.10*arc
    silver = np.clip(.05+.42*glint+.22*ring+.45*arc,0,1)*pupil
    lift = (.9*crypt-.5*glint+.12*dust)*pupil
    return rgb,pupil,rough,silver,lift
