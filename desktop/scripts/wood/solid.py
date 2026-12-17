"""把隐式木体采样成稀疏体素块，交给 mesh_bl.py 出网格。用法：python solid.py <件名> [体素边长 mm]"""
import sys, time
import numpy as np
from common import TMP, pool
from pieces import PIECES
B = 16
_w = {}
def wood(name, i):
    if name not in _w: _w[name] = PIECES[name]()
    return _w[name][i]
def block(a):
    name, i, keys, vx = a; w = wood(name, i); g = np.arange(B, dtype=np.float32)*vx; o = np.stack(np.meshgrid(g, g, g, indexing='ij'), -1).reshape(-1,3); out = []
    for k in keys:
        p = o+np.asarray(k, np.float32)*(B*vx); f = w.eval(p, foot=vx*.9, reach=vx*10)[0].reshape(B,B,B); out.append(np.clip(f, -vx*6, vx*6).astype(np.float32))
    return keys, out
def keys_of(w, vx):
    """每段中轴扫过的块：块心到中轴的距离小于 半径 + 块对角 + 余量，纯内部的块也要，免得里面空一块"""
    s = B*vx; out = set()
    for q in w.S:
        for P, r in zip(q.P[::2], q.r[::2]):
            R = r*1.45+vx*8; a, b = np.floor((P-R)/s).astype(int), np.floor((P+R)/s).astype(int); out.update((x,y,z) for x in range(a[0],b[0]+1) for y in range(a[1],b[1]+1) for z in range(a[2],b[2]+1))
    return sorted(out)
def run(name, vx):
    t = time.time(); n = len(PIECES[name]())
    with pool() as ex:
        for i in range(n):
            K = keys_of(wood(name, i), vx); c = [K[j:j+12] for j in range(0, len(K), 12)]; R = list(ex.map(block, [(name, i, k, vx) for k in c])); ks = np.array([k for r in R for k in r[0]], np.int32); v = np.stack([f for r in R for f in r[1]])
            np.savez(TMP/f'sdf_{name}_{i}.npz', keys=ks, v=v, vx=vx); print(f'{name}#{i} {len(ks)} 块，{time.time()-t:.0f} s', flush=True)
if __name__=='__main__': run(sys.argv[1], float(sys.argv[2])/1000 if len(sys.argv)>2 else .0008)
