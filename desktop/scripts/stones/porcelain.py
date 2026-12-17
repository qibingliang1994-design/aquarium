"""原创缠枝莲青花罐，含足圈、翻唇与内膛。"""
import numpy as np
import cv2
from PIL import Image,ImageDraw
from scipy.interpolate import PchipInterpolator
from fetch import OUT
from mesh import export
from sculpt import unit
from bake import save,cavity

NAME='prop_porcelain'

def vessel(lod):
    profile=np.array([
        [0,.012],[.091,.012],[.094,.001],[.103,0],[.109,.005],[.109,.018],
        [.128,.037],[.146,.081],[.156,.141],[.154,.183],[.145,.223],
        [.126,.253],[.089,.278],[.083,.289],[.084,.305],[.094,.309],
        [.095,.317],[.09,.322],[.079,.322],[.074,.316],[.074,.291],
        [.078,.274],[.117,.246],[.138,.21],[.145,.159],[.14,.097],
        [.125,.055],[.102,.033],[.079,.027],[0,.027]])
    segments=64 if lod else 224
    rows=59 if lod else 177
    spline=PchipInterpolator(np.arange(len(profile)),profile)
    s=np.linspace(0,len(profile)-1,rows)
    r,y=spline(s).T
    dr,dy=spline.derivative()(s).T
    u=np.linspace(0,1,segments+1)
    a=u[None,:]*np.pi*2
    c,z=np.cos(a),-np.sin(a)
    c[:,-1],z[:,-1]=1,0
    def spin(radius,up):
        return np.stack([radius[:,None]*c,up[:,None]+0*c,radius[:,None]*z],axis=2)
    # 瓶口向左前，留出足够的仰角
    axis=unit(np.array([-.79,.39,.49]))
    x=unit(np.cross(axis,[0,0,1]))
    rot=np.stack([x,axis,np.cross(x,axis)])
    p=spin(r,y)@rot
    p-=p.min((0,1))+np.ptp(p,axis=(0,1))*[.5,0,.5]
    n=unit(spin(dy,-dr)@rot)
    n[0]=-axis
    n[-1]=axis
    v=np.where(s<16,.749-y*2.03,np.interp(s,[16,18,20,29],[.10549,.078,.056,.002]))
    uv=np.stack(np.meshgrid(u,v),axis=2)
    verts=np.concatenate([p,n,uv],axis=2).reshape(-1,8).astype('f')
    idx=np.arange(len(verts)).reshape(rows,-1)[:-1,:-1]
    q=idx[1:]
    faces=np.stack([q,q+1,q+segments+1],axis=2).reshape(-1,3)
    f2=np.stack([idx+1,idx+segments+2,idx+segments+1],axis=2)[:-1].reshape(-1,3)
    export(NAME,NAME+('_lod' if lod else ''),verts,np.vstack([faces,f2]))

def lotus():
    canvas=Image.new('L',(4096,4096))
    pen=ImageDraw.Draw(canvas)
    for y,width in [(509,14),(562,7),(744,18),(784,7),(954,9),(971,4),(2438,10),(2470,20),(2740,8),(2774,13),(2901,8)]:
        pen.line([(0,y),(4096,y)],fill=221,width=width)
    def leaf(x,y,theta,w,h,ink):
        u=np.linspace(0,1,36)
        def curve(side):
            a=side*w*np.sin(u*np.pi)**.81+w*.35*np.sin(u*np.pi*2)
            b=h*u
            return list(zip(x+a*np.cos(theta)+b*np.sin(theta),y+a*np.sin(theta)-b*np.cos(theta)))
        outline=curve(-1)+curve(1)[::-1]
        pen.polygon(outline,fill=ink)
        pen.line(outline,fill=247,width=9,joint='curve')
        pen.line(curve(0),fill=223 if ink<140 else 78,width=5)
    for i in range(-1,9):
        x=256+i*512
        sign=(-1)**i
        # 缠枝曲线、回卷的梢、对生叶
        t=np.linspace(0,1,140)
        stem=1720+sign*(325*np.cos(np.pi*t))
        pen.line(list(zip(x+512*t,stem)),fill=224,width=14)
        for side in (-1,1):
            a=np.linspace(0,6.85,108)
            r=142-17*a
            pen.line(list(zip(x+side*(257+r*np.sin(a)),1710+sign*(380-r*np.cos(a)))),fill=210,width=11)
            leaf(x+side*207,1720+sign*112,side*1.87 if sign>0 else side*1.27,48,220,182)
            leaf(x+side*125,1720+sign*227,side*2.51 if sign>0 else side*.63,43,231,123)
        y=1720+sign*325
        for angle in [-1.19,1.19,-.81,.81,-.44,.44,0]:
            leaf(x,y,angle+(np.pi if sign<0 else 0),58,320-abs(angle)*87,86+int(abs(angle)*75))
        for k in range(3):
            leaf(x+171*k,2712,0,59,188,96)
            leaf(x+171*k,803,np.pi,56,126,164)
    return np.asarray(canvas)

def glaze():
    rng=np.random.default_rng(67)
    size=4096
    def grain(s):
        a=rng.normal(size=(s,s)).astype('f')
        return cv2.resize(a,(size,size),interpolation=cv2.INTER_CUBIC)
    marks=lotus()
    # 用变形的细胞边界模拟收缩开片，颜料晕散独立于釉层起伏
    seeds=rng.integers(0,size,(1760,2))
    mask=np.ones((size,size),'uint8')
    mask[tuple(seeds.T)]=0
    labels=cv2.distanceTransformWithLabels(mask,cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)[1]
    crack=(labels!=np.roll(labels,1,1))|(labels!=np.roll(labels,1,0))
    grid=np.arange(size,dtype='f')
    def warp(a,s):
        return cv2.remap(a,grid[None,:]+grain(63)*s,grid[:,None]+grain(94)*s,cv2.INTER_LINEAR,borderMode=cv2.BORDER_WRAP)
    cracks=cv2.GaussianBlur(warp(crack.astype('f'),8),(7,7),.94)
    ink=cv2.GaussianBlur(warp(marks,3),(9,9),2.3).astype('f')/255
    ink=np.clip(ink*(1.15+.18*grain(153)+.07*grain(900)),0,1)
    y=grid[:,None]/size
    inside=np.clip((y-.065)*20,0,1)
    cracks*=.09+.91*inside
    dirt=np.clip((y-.585)*6+.17*grain(37),0,.84)+np.clip((.107-y)*7,0,.7)
    dirt+=cracks*.89
    rgb=np.array([216,218,212],dtype='f')-ink[:,:,None]*np.array([175,144,86],dtype='f')
    rgb-=dirt[:,:,None]*np.array([48,60,75],dtype='f')
    rgb+=(grain(390)*inside)[:,:,None]*2.2
    root=OUT/'models'/NAME
    save(root,np.clip(rgb,51,222).astype('uint8'),'alb')
    h=149+grain(618)*4*inside-57*cracks+5*ink
    n=unit(np.dstack([np.roll(h,1,1)-np.roll(h,-1,1),np.roll(h,-1,0)-np.roll(h,1,0),np.full_like(h,183)]))
    n=np.uint8((n+1)*127.5)
    orm=np.dstack([np.clip(249-56*dirt-44*(y<.092),0,255),np.clip(46+grain(274)*6+72*dirt,24,210),cavity(n)])
    save(root,n,'nor')
    save(root,orm.astype('uint8'),'orm')
    save(root,h.astype('uint8'),'hgt')

def porcelain():
    for lod in (False,True): vessel(lod)
    glaze()

if __name__=='__main__': porcelain()
