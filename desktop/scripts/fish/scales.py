"""鳞片与头瘤的几何。三种观赏鱼共用：先算出每个像素落在哪一片鳞、离鳞缘多远，再由贴图脚本决定颜色和反光。"""
import numpy as np


def smooth(x):
    x = np.clip(x,0,1)
    return x*x*(3-2*x)


def soften(a):
    """五格二项式平滑两次，鳞缘的台阶收在三四个纹素里。"""
    for axis in (0,1,0,1):
        p = np.concatenate([np.take(a,[0,0],axis),a,np.take(a,[-1,-1],axis)],axis)
        n = a.shape[axis]
        a = sum(k*np.take(p,range(i,i+n),axis) for i,k in enumerate((.0625,.25,.375,.25,.0625)))
    return a.astype('f')


def shingle(s,v,start,pitch,rows,long=2.12,tall=.64):
    """前压后的叠瓦鳞。s 从吻到尾，v 从背中线 0 到腹缝 1；pitch 为同一行相邻两片的间距，rows 为单侧行数。
    返回 (鳞心 s, 鳞心 v, 离后缘 0–1, 前一片投下的影 0–1)。"""
    x,y = (s-start)/(pitch/2),v*rows
    base = np.floor(x)
    cs,cv,rim = np.zeros_like(x),np.zeros_like(x),np.zeros_like(x)
    near = np.full_like(x,9)
    done = np.zeros(x.shape,bool)
    # 从最靠前的一列往后找，第一片盖住本像素的鳞就是看得见的那片。
    for o in range(-3,1):
        k = base+o
        off = .5*np.mod(k,2)
        row = np.round(y-off)+off
        r = np.sqrt(((x-k)/long)**2+((y-row)/tall)**2)
        hit = ~done & (r<1)
        cs,cv,rim = np.where(hit,k,cs),np.where(hit,row,cv),np.where(hit,1-r,rim)
        done |= hit
        near = np.where(done,near,np.minimum(near,r-1))
    cs,cv = np.where(done,cs,base),np.where(done,cv,np.round(y))
    return (start+(cs+1.2)*pitch/2).astype('f'),(cv/rows).astype('f'),rim.astype('f'),smooth(1-near/.16).astype('f')


def lobes(pos,size,seed):
    """空间里抖动格点的泡状分瓣，曲面怎么弯瓣都不拉长。pos 为 (x, y, z) 三个同形数组，按体长。
    返回 (瓣心 xyz, 到瓣缘的距离, 每瓣一个随机数, 到瓣心的距离)。"""
    rng = np.random.default_rng(seed)
    N = 64
    jit = rng.random((4,N,N,N),dtype='f')
    p = [v/size+N/2 for v in pos]
    i = [np.floor(v).astype(int) for v in p]
    f1,f2 = np.full_like(p[0],9),np.full_like(p[0],9)
    mid = [np.zeros_like(p[0]) for _ in range(4)]
    for n in range(27):
        c = [q+o-1 for q,o in zip(i,(n%3,n//3%3,n//9))]
        k = tuple(q%N for q in c)
        at = [q+.12+.76*jit[m][k] for m,q in enumerate(c)]
        d = np.sqrt(sum((u-v)**2 for u,v in zip(p,at)))
        hit = d<f1
        f2 = np.where(hit,f1,np.minimum(f2,d))
        f1 = np.where(hit,d,f1)
        mid = [np.where(hit,u,v) for u,v in zip(at+[jit[3][k]],mid)]
    return [(v-N/2)*size for v in mid[:3]],(f2-f1).astype('f'),mid[3],f1.astype('f')
