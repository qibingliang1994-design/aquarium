"""《一粒光》分镜的可执行版：光点怎么走、镜头怎么走、焦点落在谁身上、灯怎么变。文字版见 docs/promo/一粒光/导演阐述.md"""
import numpy as np
from cine import FPS, hand, line, spline

# 缸灯的几种状态，数值来自 src/light/presets.js，可以互相渐变
DEEP = dict(white=.03, blue=.35, royal=1, violet=.80, moon=0)
A = np.array


def light(ch, master=1, room=.02, tint=(1,1,1)):
    return dict(day=0,master=master,zones=[1,1,1],ch=ch,room=room,tint=list(tint))


def dist(p, q):
    return float(np.linalg.norm(A(p)-A(q)))


MOON = dict(white=.16,moon=1)


def orbit(path, keys, step=.25):
    """绕着光点走的机位。keys = [(秒, 方位角, 仰角, 距离), …]，方位角 0 在缸前、180 在礁后；换成直角坐标的关键帧，好和前后的机位接成一条线"""
    f, t = spline([(k[0],k[1:]) for k in keys]), np.arange(keys[0][0],keys[-1][0]+.001,step)
    out = []
    for x in t:
        a, e, d = f(x)
        a, e = np.radians(a), np.radians(e)
        out.append((float(x),path(x)+d*A([np.sin(a)*np.cos(e),np.sin(e),np.cos(a)*np.cos(e)])))
    return out


class Reef:
    """礁缸一镜到底：落（海葵）、跟（礁前低空横移）、入（拱洞）、暗（礁后）、聚（开阔水域，螺旋上升）"""
    name, scene, warm, lead, frames = 'reef', 'reef', 60, 278, round(16.5*FPS)
    pre = None
    stage = {}
    # 青魔鱼先跟着光去了左边；第 7.7 秒镜头在拱洞里看不见它们，调到出口外面等着，面朝来路
    r = np.random.default_rng(5)
    moves = {230:[['chromis',i,[.95+.42*x,1.05+.2*y,-.05+.32*z],[-1,.1*y,.5*z]] for i,(x,y,z) in enumerate(r.uniform(-1,1,(12,3)).tolist())]}
    # 光点：前 1.6 秒停在原地等小丑鱼凑近，之后才走
    path = staticmethod(spline([(0,(.36,1.13,.38)),(1.5,(.36,1.13,.38)),(2.5,(.24,1.11,.46)),(3.4,(-.05,1.08,.43)),(4.3,(-.48,1.11,.40)),(5.2,(-.90,1.10,.38)),(5.9,(-1.08,.96,.42)),(6.6,(-1.0,.72,.30)),(7.3,(-.93,.56,-.05)),(8.0,(-1.02,.47,-.44)),(8.6,(-1.03,.46,-.52)),(9.1,(-.80,.50,-.70)),(9.6,(-.42,.58,-.74)),(10.3,(.10,.78,-.70)),(11.1,(.62,.92,-.40)),(12.2,(.95,1.02,.05)),(13.4,(.66,1.18,.30)),(14.6,(.58,1.36,.05)),(15.6,(.68,1.54,.05)),(16.5,(.70,1.60,.05))]))
    deep = staticmethod(line([(0,.20),(3.4,.16),(5.6,.13),(7.6,.13),(8.2,.18),(8.8,.18),(10.3,.12),(12.7,.28),(14.9,.42),(16.5,.42)]))
    lamp = staticmethod(line([(0,.045),(2.5,.05),(3.6,.10),(7.6,.10),(8.2,.12),(8.8,.10),(9.6,.12),(11.4,.12),(12.8,.21),(16.5,.24)]))
    size = staticmethod(line([(10.8,1),(12.4,1.8),(15.6,1.8),(16.5,2.4)]))
    reach = staticmethod(line([(0,.5),(2.6,.5),(3.2,1.0),(5.4,1.0),(6.2,.4),(10.7,.4),(11.4,1.7)]))
    pos = staticmethod(spline([(0,(.21,1.20,.82)),(1.5,(.24,1.15,.76)),(2.5,(.32,1.11,.82)),(3.4,(.14,1.13,.86)),(4.3,(-.28,1.15,.86)),(5.2,(-.68,1.13,.86)),(5.9,(-.88,.98,.86)),(6.6,(-.84,.72,.72)),(7.3,(-.86,.57,.38)),(8.0,(-.86,.50,-.02)),(8.6,(-.78,.46,-.36)),(9.1,(-.72,.47,-.55)),(9.7,(-.60,.54,-.63)),(10.6,(-.14,.67,-.72)),*orbit(path.__func__,[(11.6,230,-26,.72),(12.4,212,-2,.78),(13.2,182,13,.78),(13.8,160,17,.76),(14.4,102,22,.73),(15.0,56,4,.68),(15.6,24,11,.60)]),(16.2,(.775,1.63,.23)),(16.5,(.715,1.605,.085))]))
    # 上面这段绕行是按鱼位算出来的：鱼挤在光周围十几厘米里，平视仰视都会被挡，从礁后升起、略俯着绕半圈，光大多看得见
    off = staticmethod(spline([(0,(0,0,0)),(3.4,(0,-.06,-.1)),(5.2,(0,-.07,-.1)),(6.6,(.05,-.08,-.1)),(7.3,(0,-.09,-.1)),(8.0,(-.05,-.10,-.06)),(8.6,(-.05,-.10,-.04)),(9.3,(0,-.03,0)),(10.8,(.1,-.10,.05)),(12.8,(0,-.02,0)),(15.4,(0,.01,0)),(16.5,(0,.0,0))]))
    fov = staticmethod(line([(0,34),(1,38),(3.4,41),(5,48),(7,54),(8.3,46),(9.6,58),(13.2,62),(16.2,66)]))
    iris = staticmethod(line([(0,.016),(3.4,.018),(5,.018),(7,.010),(8.4,.014),(10.3,.012),(12.7,.016),(14,.026),(16.5,.030)]))
    drop = staticmethod(line([(0,(-.16,.30,.16)),(1.25,(0,0,0))]))                            # 看得见的光从上方落下来，鱼追的点不动，走位才不变
    cue = staticmethod(lambda t: ['clown'] if t<2.6 else ['clown','chromis','btang'] if t<5 else ['clown','chromis','btang','mandarin'] if t<9.4 else ['clown','chromis','btang'] if t<11.1 else None)
    bias = staticmethod(line([(0,1),(.9,.66),(1.6,.5)]))                                 # 构图中心偏向鱼脸多少，剩下的给光
    star = staticmethod(line([(0,1),(1.35,1),(2.5,0)]))                                    # 焦点先在鱼脸上，光走的时候移给光
    bank = staticmethod(line([(12.6,0),(14.4,-9),(15.8,2)]))                               # 绕行时机身往里压
    lead_by = staticmethod(line([(8.1,.12),(8.7,.0),(9.45,.0),(10.1,.12)]))                 # 镜头往光的前面看多远（秒）；光贴着镜头掠过时盯住它本身
    sway, turn = staticmethod(hand(3,.006)), staticmethod(hand(8,.010))

    def at(self, t, tr):
        u = max(t,0)
        L, P, k = self.path(u), self.pos(u)+self.sway(t), self.star(u)
        T = self.path(u+self.lead_by(u))+self.off(u) if t<15.9 else self.path(u)+[0,.03,0]
        face = L
        if tr is not None and k>0:
            face = tr.of('clown',0,.12,.08)(u)
            T = T+(face+(L-face)*(1-self.bias(u))-T)*k
        T = T+self.turn(t)
        d = (T-P)/np.linalg.norm(T-P)
        F = L+(face-L)*k
        return dict(pos=P,tgt=T,roll=2*np.sin(t*.6)+self.bank(t),fov=self.fov(t),focus=max(.12 if t<14.5 else .42,float((F-P)@d)),iris=self.iris(t),lure=L,shift=self.drop(t),power=self.lamp(t),scale=self.size(t),k=1,range=self.reach(t),only=self.cue(t),exposure=2.5,bloom=.05,light=light(DEEP,self.deep(t)))


class Pond:
    """月夜池塘：从光里退出来，正俯，锦鲤绕着光转成一圈，镜头一边转一边往天上退。后半段放在屏幕里"""
    name, scene, warm, lead, frames = 'pond', 'outdoor', 900, 45, 296
    pre, stage, moves = None, None, {}
    spot = A([.5,1.62,1.0])
    high = staticmethod(spline([(0,1.98),(.5,2.35),(1.6,4.4),(3.2,8.0),(5,10.3),(7,11.0),(11,11.4)]))
    iris = staticmethod(line([(0,.12),(.9,.07),(2.4,.02),(5,.01)]))
    lamp = staticmethod(line([(0,.5),(1.4,1.2)]))
    size = staticmethod(line([(0,2.2),(2.5,5)]))
    bright = staticmethod(line([(2,2.25),(5,3.1)]))
    off = 7.8                                                                            # 光熄掉的那一刻，对应片尾的鼠标点击

    def at(self, t, tr):
        L, h = self.spot, self.high(max(t,0))
        return dict(pos=[L[0],h,L[2]],tgt=[L[0],0,L[2]],up=[0,0,-1],roll=-26+9*t,fov=42,focus=max(.7,h-1.62),iris=self.iris(t),lure=L,power=self.lamp(t),scale=self.size(t),k=1 if t<self.off else 0,range=9,exposure=self.bright(t),bloom=.05,light=light(MOON,1,.14,(.42,.66,1)))


SHOTS = {s.name:s() for s in (Reef,Pond)}
