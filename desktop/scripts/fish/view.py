"""看扫描路线的中间结果：python -X utf8 scripts/fish/view.py shape|bake <鱼种>
shape → .tmp/fish/<种>/shape.png，分割着色，左扫描右拟合躯干，上侧下顶。bake → 同目录 body.jpg、fins.jpg、eye.jpg，黑块是射线没打中"""
import sys

import numpy as np
from PIL import Image

from common import TMP

COLORS = {-1:(255,255,0),0:(150,150,150),1:(230,90,80),2:(240,170,40),3:(80,160,240),4:(90,200,110),5:(40,140,70),6:(190,100,220),7:(120,60,160),8:(240,120,180)}
LIGHT, WIDTH = np.array([.3,.8,.5]), 1500


def sample(points, faces, n):
    """每个三角面随机取 n 个点，返回点和所属面"""
    rng = np.random.default_rng(1)
    w = [rng.dirichlet((1,1,1),len(faces)) for _ in range(n)]
    return np.concatenate([(points[faces]*k[...,None]).sum(1) for k in w]), np.tile(np.arange(len(faces)),n)


def shade(points, faces, low):
    n = np.cross(points[faces[:,1]]-points[faces[:,0]],points[faces[:,2]]-points[faces[:,0]])
    n /= np.linalg.norm(n,axis=1)[:,None]+1e-12
    return (low+(1-low)*np.abs(n@LIGHT))[:,None]


def plot(points, colors, across, up, depth, height):
    img = np.full((height,WIDTH,3),30,np.uint8)
    x, y = ((points[:,across]+.52)*WIDTH/1.04).astype(int), (height/2-points[:,up]*WIDTH/1.04).astype(int)
    order = np.argsort(depth); order = order[((x>=0)&(x<WIDTH)&(y>=0)&(y<height))[order]]
    img[y[order],x[order]] = colors[order]
    return img


def shape(name):
    d = np.load(TMP/name/'shape.npz'); V, F, P = d['V'], d['F'], d['P']
    X, i = sample(V,F,6)
    skin = (np.array([COLORS[k] for k in range(-1,9)])[d['fin']+1]*shade(V,F,.45)).clip(0,255).astype(np.uint8)[i]
    n, m = P.shape[:2]; a = np.arange((n-1)*m).reshape(n-1,m); b = np.roll(a,-1,1)
    quads = np.stack([np.stack([a,b,b+m],-1),np.stack([a,b+m,a+m],-1)],2).reshape(-1,3); pv = P.reshape(-1,3)
    Y, j = sample(pv,quads,14)
    body = (np.where(np.repeat(d['bad'][:-1].reshape(-1),2)[:,None],(220,120,120),(170,170,170))*shade(pv,quads,.4)).astype(np.uint8)[j]
    rows = [np.hstack([plot(p,c,0,up,sign*p[:,deep],h) for p,c in ((X,skin),(Y,body))]) for up,deep,sign,h in ((2,1,-1,800),(1,2,1,420))]
    Image.fromarray(np.vstack(rows)).save(TMP/name/'shape.png')


def bake(name):
    d, out = np.load(TMP/name/'bake.npz'), TMP/name
    im = lambda a: (np.clip(a,0,1)*255).astype(np.uint8)
    hit = d['body_hit'][...,None]
    b = np.hstack([im(d['body_rgb']*np.where(hit,1,.3)),im(np.where(hit,d['body_nrm']*.5+.5,0))])
    Image.fromarray(b).resize((b.shape[1]*2//3,b.shape[0]*2//3)).save(out/'body.jpg',quality=90)
    rows = []
    for k in [k[:-5] for k in d.files if k.endswith('_rgb0')]:
        h = d[f'{k}_hit'][...,None]; thick = np.repeat(np.clip(d[f'{k}_th']/.01,0,1)[...,None],3,2)
        rows.append(np.hstack([im(np.where(h,d[f'{k}_rgb0'],.5)),im(np.where(h,d[f'{k}_rgb1'],.5)),im(thick),im(np.where(h,d[f'{k}_nrm0']*.5+.5,.5))]))
    w = max(r.shape[1] for r in rows)
    Image.fromarray(np.vstack([np.pad(r,((0,6),(0,w-r.shape[1]),(0,0))) for r in rows])).save(out/'fins.jpg',quality=90)
    Image.fromarray(np.hstack([im(d['eyeL_rgb']),im(d['eyeR_rgb'])])).resize((1024,512)).save(out/'eye.jpg',quality=92)


if __name__=='__main__':
    if len(sys.argv)!=3 or sys.argv[1] not in ('shape','bake'): sys.exit(__doc__)
    dict(shape=shape,bake=bake)[sys.argv[1]](sys.argv[2])
