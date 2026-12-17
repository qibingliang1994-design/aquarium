"""避障骨架：沿枝条的球列表（模型空间，米）。沿真实网格复核半径与覆盖率。再按撒布点烘一张苔藓覆盖遮罩 moss.jpg。用法：python skeleton.py <件名>"""
import json, sys
import numpy as np
from common import OUT, TMP, save, sstep, unit, jload, gauss
from gltfio import read
from field import vnoise

def thin(P, r):
    """沿一股取样：间距约 0.9 倍半径"""
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]; out = [0]
    for i in range(1, len(P)):
        if s[i]-s[out[-1]]>=max(r[out[-1]]*.9, .004): out.append(i)
    return np.array(out+([len(P)-1] if out[-1]!=len(P)-1 else []))
def slices(v, step=.012):
    """没有股信息的扫描件：沿 x 切片取截面中心与等效半径"""
    out = []; e = np.arange(v[:,0].min(), v[:,0].max()+step, step)
    for a, b in zip(e[:-1], e[1:]):
        q = v[(v[:,0]>=a)&(v[:,0]<b)]
        if len(q)<6: continue
        c = np.array([(a+b)/2, *((np.percentile(q[:,1:],3,0)+np.percentile(q[:,1:],97,0))/2)]); out.append([*c, float(np.percentile(np.linalg.norm(q[:,1:]-c[1:],axis=1), 70))])
    return np.array(out)
def main(name):
    parts = read(OUT/name/f'{name}.gltf'); res = []; from pieces import PIECES; W = PIECES[name]() if name in PIECES else None
    for i, (nm, v, n, u, t) in enumerate(parts):
        dy = np.array([0, float(np.load(TMP/f'vert_{name}.npz')[f'dy{i}']) if W else 0, 0]); br = [np.c_[q.P-dy, q.r*(1+.35*np.abs(np.hypot(q.fc, q.fs)))][thin(q.P, q.r)] for q in W[i].S if not q.carve] if W else [slices(v)]; al = np.concatenate(br); o = np.argsort(-al[:,3]); keep = []
        for k in o:                                                                             # 完全被大球吃掉的小球不要
            if keep and (np.linalg.norm(al[keep,:3]-al[k,:3],axis=1)+al[k,3]<al[keep,3]*1.02).any(): continue
            keep.append(k)
        S = al[sorted(keep)]
        def near(S):
            d, k, o = np.full(len(v), 1e9), np.zeros(len(v), int), 0
            for c in np.array_split(S, max(len(S)//200,1)): q = np.linalg.norm(v[:,None]-c[None,:,:3],axis=2)-c[None,:,3]; j = q.argmin(1); z = q[np.arange(len(v)),j]; m = z<d; d[m], k[m] = z[m], j[m]+o; o += len(c)
            return d, k
        for _ in range(3):                                                                      # 半径贴合真实网格：每球按归它的顶点把半径放大或收小
            d, k = near(S); g = np.argsort(k); u, st = np.unique(k[g], return_index=True)
            for j, q in zip(u, np.split(d[g], st[1:])): S[j,3] = max(S[j,3]+np.clip(np.percentile(q, 80), -.0015, .004), .0008)
        d, _ = near(S)
        res.append(dict(name=nm, spheres=S.round(5).tolist(), branches=[x.round(5).tolist() for x in br], bounds=[v.min(0).round(4).tolist(), v.max(0).round(4).tolist()], **(dict(base=(W[i].S[0].P[0]-dy).round(4).tolist(), tip=(W[i].S[0].P[-1]-dy).round(4).tolist()) if W and name=='wood_branch_set' else {})))
        print(f'骨架 {nm}：{len(S)} 球，网格顶点到球面距离 中位 {np.median(d)*1000:.2f} mm，p95 {np.percentile(d,95)*1000:.2f} mm，最大 {d.max()*1000:.1f} mm', flush=True)
    (OUT/name/f'{name}_skeleton.json').write_text(json.dumps(dict(unit='m', space='model', note='spheres = [x,y,z,r]；branches 按股分组，从根（或股的起点）到梢', parts=res), ensure_ascii=False, separators=(',',':')), encoding='utf8')
    f = OUT/name/f'{name}_moss.json'
    if f.is_file(): mask(name, parts, jload(f))
def mask(name, parts, J, res=1024):
    """苔藓底层（moss_base）在沉木 UV 上的覆盖：簇脚周围实、边缘碎。灰度，1 = 全是苔"""
    from bake import pushpull, spans
    P, M = np.zeros((res,res,3), np.float32), np.zeros((res,res), bool); part = np.zeros((res,res), np.int8)
    for i, (_, v, n, u, t) in enumerate(parts):
        for b in np.array_split(np.arange(len(t)), 30):
            Z = u[t[b]]*res; j, x, y = spans(Z, res); e1, e2 = Z[:,1]-Z[:,0], Z[:,2]-Z[:,0]; D = e1[:,0]*e2[:,1]-e1[:,1]*e2[:,0]; D = np.where(abs(D)<1e-12,1e-12,D)[j]; d = np.stack([x+.5,y+.5],1)-Z[j,0]; b1, b2 = (d[:,0]*e2[j,1]-d[:,1]*e2[j,0])/D, (d[:,1]*e1[j,0]-d[:,0]*e1[j,1])/D; m = (b1>=-.2)&(b2>=-.2)&(b1+b2<=1.2)
            j, x, y, b1, b2 = j[m], x[m], y[m], b1[m], b2[m]; P[y,x] = (v[t[b][j]]*np.stack([1-b1-b2,b1,b2],1)[...,None]).sum(1); M[y,x] = True; part[y,x] = i
    q, pa = P[M], part[M]; c = np.zeros(len(q), np.float32)
    for o in J['points']: h = pa==o['part']; d = np.linalg.norm(q-np.array(o['p']), axis=1)/(.0078*o['s']+.0018); c = np.where(h, np.maximum(c, 1-d*.62), c)
    z = vnoise(q[:,0]*420+q[:,2]*170, q[:,1]*420-q[:,2]*260, 8)*.6+vnoise(q[:,0]*1100, q[:,1]*1100+q[:,2]*900, 9)*.4; G = np.zeros((res,res,1), np.float32); G[M,0] = sstep(.22,.62, c+(z-.5)*.55); G = pushpull(G, M)[...,0]; save(G, OUT/name/'moss.jpg', 90); print(f'  苔藓底层覆盖 {G[M].mean():.3f}')
if __name__=='__main__': main(sys.argv[1])
