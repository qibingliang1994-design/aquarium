"""产物自检：按几何实际用到的 UV 查亮度区间、厚度、透光比；查面数、独立变体、轮廓包边"""
import json, sys, pathlib
import numpy as np
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE))
from imgops import *

def read(p):
    g = json.loads(p.read_text(encoding='utf8')); b = (p.parent/g['buffers'][0]['uri']).read_bytes()
    def acc(i):
        a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; k = dict(SCALAR=1,VEC2=2,VEC3=3)[a['type']]; t = {5123:'<u2',5125:'<u4',5126:'<f4'}[a['componentType']]
        return np.frombuffer(b, t, a['count']*k, v['byteOffset']).reshape(-1,k)
    return [(m['name'], *(acc(m['primitives'][0]['attributes'][k]) for k in ('POSITION','NORMAL','TEXCOORD_0')), acc(m['primitives'][0]['indices']).reshape(-1,3)) for m in g['meshes']]

def backlit(L, o, at):
    """T3.1：同一横截面上主脉与叶肉的透光亮度比（透光率公式同 aquascape.js）"""
    tr = 0.95-0.85*smooth(0.12,0.75,o[...,2]); H, W = L.shape; out = []
    for c in at['cells']:
        x = int(c['u']*W); q = []
        for v in (0.3,0.4,0.5,0.6):
            y = int((c['v0']+(c['v1']-c['v0'])*v)*H); w = int(min(c['L'][int(v*len(c['L']))], c['R'][int(v*len(c['R']))])); t = (L*1.0)[y-2:y+3,x-w:x+w]*tr[y-2:y+3,x-w:x+w]; q.append(t[:,w-1:w+2].mean()/np.median(np.r_[t[:,int(w*.3):int(w*.7)].ravel(),t[:,int(w*1.3):int(w*1.7)].ravel()]))
        out.append(np.mean(q))
    return np.array(out)

def report(d, name, at=None):
    im = load(d/'alb.webp'); L = lum(lin(im[...,:3])); a = im[...,3]>0.5; o = load(d/'orm.jpg'); bad = []; M, B = read(d/f'{name}.gltf'), read(d/f'{name}_lod.gltf')
    if ((L[a]<0.02)|(L[a]>0.80)).any(): bad.append(f'亮度越界 {int(((L[a]<0.02)|(L[a]>0.80)).sum())} 像素')
    rgb = im[...,:3][a]; petal = ((rgb[:,2]>rgb[:,1]*1.12)&(rgb[:,0]>rgb[:,1]*1.25)).mean()
    if petal>0.002: bad.append(f'会被当成花瓣剔除的像素 {petal:.3%}')
    for n, p, nn, uv, t in M+B:
        if not (np.isfinite(p).all() and np.isfinite(nn).all()): bad.append(n+' 有非数')
        if abs(p[:,1].min())>1e-6: bad.append(n+' 底面不在 y=0')
        if uv.min()<0 or uv.max()>1: bad.append(f'{n} UV 越界 {uv.min():.4f}..{uv.max():.4f}')
    sig = {tuple(np.sort(np.abs(p[:,0])).round(5)[:400]) for _, p, *_ in M}
    if len(sig)<6: bad.append(f'独立变体 {len(sig)} < 6')
    if at is not None:
        q = backlit(L, o, at); print(f'  逆光主脉 / 叶肉 {q.min():.2f}–{q.max():.2f}')
        if q.max()>0.82: bad.append(f'主脉透光比 > 0.82 的叶 {int((q>0.82).sum())} 片')
    T = [len(m[4]) for m in M]; R = [len(b[4])/len(m[4]) for m, b in zip(M,B)]; th = o[...,2][a]
    print(f"  面数 {min(T)}–{max(T)}，LOD 比 {min(R):.2f}–{max(R):.2f}；线性亮度 {L[a].min():.3f}–{L[a].max():.3f}；厚度 p5/p50/p95 {np.percentile(th,[5,50,95]).round(2).tolist()}；粗糙度 {o[...,1][a].mean():.2f}±{o[...,1][a].std():.2f}" + ('；问题：'+'；'.join(bad) if bad else '；通过'), flush=True)
    return bad
if __name__=='__main__':
    root = HERE.parents[1]/'public'/'assets'/'models'; sys.exit(any([report(d, d.name) for d in sorted(root.glob('plant_*')) if (print(d.name) or True)]))
