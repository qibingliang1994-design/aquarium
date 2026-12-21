"""三种样板共用的眼眶构型。皮肤逐点贴着颅面收到眼睑，再薄薄折入；虹膜、角膜与眼睑用同一套局部坐标。
旧眼眶把皮肤环摆在一张固定深度的平面上：头向背侧、吻端收窄时，平面就在颅面外垫出一圈平台（宝莲灯的护目镜圆台），
为了藏住平台又把眶底捅深，碰到口腔回折面。这里改成：
  1. 眼平面由眼睑一圈的颅面最小二乘拟合，倾角不再手填；
  2. 眼睑一圈相对眼平面的起伏（颅面的弧度）用低阶谐波记下，向眼内按 r^k 延拓，虹膜和角膜都叠在这张面上；
  3. 眶底只是虹膜后面的浅封底，离口腔很远。
坐标：u 朝吻端、v 朝背，单位为眼半径；d 为离开眼面的高度（向外为正，单位同为眼半径）。"""
from math import atan2, cos, hypot, pi, sin
import numpy as np

# 皮肤辐条：离眼睑的比例（1 = 开口边界）、贴颅面的权重、唇高
SPOKE = [(.60,1,0),(.30,1,0),(.14,1,.006),(.05,.9,.026)]
# 眼睑折入与浅封底（半径、高度）
FOLD = [(.968,.030),(.938,.004),(.905,-.05),(.86,-.11),(.78,-.20)]
# 虹膜：眼睑下的近平盘，瞳孔缘前微微隆起，再浅浅凹入。瞳孔的黑由着色器画，几何只留浅窝，不越过封底。
IRIS = [(1.09,-.105),(1.0,-.088),(.90,-.056),(.72,-.032),(.57,-.030),(.46,-.032),(.38,-.060),(.28,-.090),(.06,-.098)]


def cornea(height=.26, power=2.3):
    """连续曲率的角膜穹顶，外缘埋在眼睑薄唇的内坡以下，从陡坡上穿出（贴着唇顶穿出会留下锯齿），不盖到皮肤外面；肩部比球冠略陡，朝上的那一弧接得住顶灯。"""
    return [(1.0,-.045)]+[(r,-.045+height*(1-r**power)) for r in (.93,.80,.62,.36,.08)]


def spline(xs, ys):
    """非均匀节点的三次埃尔米特插值（端点外保持常数），用来把分站的半宽、背腹线连成光滑曲面。"""
    xs,ys = np.asarray(xs,'d'),np.asarray(ys,'d')
    order = np.argsort(xs)
    xs,ys = xs[order],ys[order]
    slope = np.gradient(ys,xs)
    def at(x):
        x = min(max(x,xs[0]),xs[-1])
        k = int(min(max(np.searchsorted(xs,x)-1,0),len(xs)-2))
        h = xs[k+1]-xs[k]
        t = (x-xs[k])/h
        return ((2*t**3-3*t*t+1)*ys[k]+(t**3-2*t*t+t)*h*slope[k]
                +(-2*t**3+3*t*t)*ys[k+1]+(t**3-t*t)*h*slope[k+1])
    return at


class Socket:
    def __init__(self, skull, cx, cz, radius):
        """skull(x, z) 返回该处颅面的半宽（正数）。"""
        self.skull,self.cx,self.cz,self.R = skull,cx,cz,radius
        th = np.arange(48)*pi/24
        ys = np.array([skull(cx+radius*cos(t),cz+radius*sin(t)) for t in th])
        basis = np.c_[np.ones(48),np.cos(th),np.sin(th)]
        self.plane = np.linalg.lstsq(basis,ys,rcond=None)[0]
        rest = ys-basis@self.plane
        self.wave = [(k,2*np.mean(rest*np.cos(k*th)),2*np.mean(rest*np.sin(k*th))) for k in (2,3)]
        print('眼平面 吻向倾角 %.1f° 背向倾角 %.1f° 眼睑起伏 %.3f 眼半径'%(*np.degrees(np.arctan(-self.plane[1:]/radius)),np.abs(rest).max()/radius))

    def face(self, u, v):
        """眼面：拟合平面加眼睑起伏的光滑延拓。"""
        r,t = hypot(u,v),atan2(v,u)
        y0,a,b = self.plane
        return y0+a*u+b*v+sum(min(r,1.1)**k*(c*cos(k*t)+s*sin(k*t)) for k,c,s in self.wave)

    def at(self, u, v, d, side=1):
        return (self.cx+self.R*u,side*(self.face(u,v)+self.R*d),self.cz+self.R*v)

    def skin(self, border, side):
        """border 为开口边界顶点的 (x, |y|, z)，顺序即环序。返回各环的 (位置, 离边界的比例)。"""
        polar = []
        for x,_,z in border:
            u,v = (x-self.cx)/self.R,(z-self.cz)/self.R
            if hypot(u,v)<1.12: raise ValueError(f'开口边界离眼睑太近 {u:.2f} {v:.2f}')
            polar.append((hypot(u,v),atan2(v,u)))
        rings = []
        for t,weight,lip in SPOKE:
            ring = []
            for rho,theta in polar:
                r = 1+(rho-1)*t
                u,v = r*cos(theta),r*sin(theta)
                x,z = self.cx+self.R*u,self.cz+self.R*v
                y = weight*self.skull(x,z)+(1-weight)*self.face(u,v)+self.R*lip
                ring.append(((x,side*y,z),t))
            rings.append(ring)
        for r,d in FOLD:
            rings.append([(self.at(r*cos(theta),r*sin(theta),d,side),0) for _,theta in polar])
        return rings
