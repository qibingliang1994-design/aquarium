"""逐纹素烘焙：从中模表面沿法线找到隐式木体的真实表面，取反照率 / 粗糙度 / AO，
法线直接用隐式函数的梯度，再换算进运行时同一套切线基。全部在三维里求值，UV 接缝两侧读到的是同一个点。
用法：python bake.py <件名> [分辨率]"""
import json, sys, time
import numpy as np
from common import OUT, TEX, TMP, gauss, pool, save, srgb, sstep, unit, lum
from field import vnoise
_c = {}

def normals(v, t):
    """焊接网格的角度加权顶点法线"""
    P = v[t]; n = np.zeros((len(v),3)); fn = unit(np.cross(P[:,1]-P[:,0], P[:,2]-P[:,0]))
    for k in range(3): a, b = unit(P[:,(k+1)%3]-P[:,k]), unit(P[:,(k+2)%3]-P[:,k]); w = np.arccos(np.clip((a*b).sum(1),-1,1)); np.add.at(n, t[:,k], fn*w[:,None])
    return unit(n)
def spans(q, res):
    """三角形 → 像素中心：返回（三角形序号, x, y）。q m×3×2，像素坐标"""
    lo, hi = np.ceil(q.min(1)-.5).astype(int).clip(0, res), np.ceil(q.max(1)-.5).astype(int).clip(0, res); w, h = (hi-lo).T; n = w*h; i = np.repeat(np.arange(len(q)), n); k = np.arange(len(i))-np.repeat(n.cumsum()-n, n)
    return i, lo[i,0]+k%np.maximum(w[i],1), lo[i,1]+k//np.maximum(w[i],1)
def job(a):
    name, i, tris, res, foot = a
    if name not in _c:
        from pieces import PIECES
        _c[name] = (PIECES[name](), dict(np.load(TMP/f'mesh_{name}.npz')), dict(np.load(TMP/f'vert_{name}.npz')))
    W, M, V = _c[name]; w = W[i]; v, t, uv = M[f'v{i}'], M[f't{i}'][tris], M[f'uv{i}'][tris]*[1,-1]+[0,1]; n, av = V[f'n{i}'], V[f'a{i}']            # 图像坐标：v 朝下
    q = uv*res; j, x, y = spans(q, res); e1, e2 = q[:,1]-q[:,0], q[:,2]-q[:,0]; det = e1[:,0]*e2[:,1]-e1[:,1]*e2[:,0]; ok = abs(det)>1e-9; d = np.stack([x+.5, y+.5], 1)-q[j,0]; D = np.where(ok, det, 1)[j]
    b1, b2 = (d[:,0]*e2[j,1]-d[:,1]*e2[j,0])/D, (d[:,1]*e1[j,0]-d[:,0]*e1[j,1])/D; m = ok[j]&(b1>=-1e-6)&(b2>=-1e-6)&(b1+b2<=1+1e-6); j, x, y, b1, b2 = j[m], x[m], y[m], b1[m], b2[m]
    if not len(j): return None
    b = np.stack([1-b1-b2, b1, b2], 1)[...,None]; P = v[t]; p = (P[j]*b).sum(1).astype(np.float32); N = unit((n[t][j]*b).sum(1)).astype(np.float32); av = (av[t][j]*b[...,0]).sum(1)
    du = (( (P[:,1]-P[:,0])*e2[:,1:]-(P[:,2]-P[:,0])*e1[:,1:])/np.where(ok,det,1)[:,None])[j]; T = unit(du-N*(du*N).sum(1,keepdims=True)); Bt = np.cross(N, T)*np.where(det<0, 1, -1)[j][:,None]     # 图像向上为 +Y（OpenGL）
    s = np.zeros(len(p), np.float32)
    for _ in range(4): s = np.clip(s-w.eval(p+N*s[:,None], foot)[0]*.85, -.0028, .0028)
    q = p+N*s[:,None]; f, alb, rough, ao, h, tear = w.eval(q, foot, True); g = np.stack([w.eval((q+A*foot).astype(np.float32), foot)[0]-f for A in (T, Bt, N)], 1); g = unit(g); g[:,2] = np.maximum(g[:,2], .18); g = unit(g)
    small = np.clip(w.eval((q+N*.0012).astype(np.float32), foot*2)[0]/.0012, 0, 1)*.5+np.clip(w.eval((q+N*.0045).astype(np.float32), foot*6)[0]/.0045, 0, 1)*.5
    z = vnoise(q[:,0]*19+q[:,2]*11, q[:,1]*19-q[:,2]*13, 5)*.6+vnoise(q[:,0]*63-q[:,2]*41, q[:,1]*61+q[:,2]*37, 6)*.4
    alb = alb*(.80+.42*z)[:,None]*(.60+.40*small)[:,None]*(1-tear*.34)[:,None]; alb = alb*(1+(1-small)[:,None]*np.array([.05,-.03,-.10]))
    return (y*res+x).astype(np.int32), np.concatenate([alb, g, np.stack([rough, np.minimum(.35+.65*ao, 1)*(.25+.75*small)*av, s/.0028], 1)], 1).astype(np.float16)

def pushpull(a, m):
    """把有效纹素向外填满：先逐级取平均再逐级放大，低 mip 里也不会混进黑边"""
    L = [(a*m[...,None], m.astype(np.float32))]
    while L[-1][0].shape[0]>4:
        x, w = L[-1]; s = lambda z: z[::2,::2]+z[1::2,::2]+z[::2,1::2]+z[1::2,1::2]; X, Wt = s(x), s(w); L.append((X/np.maximum(Wt,1)[...,None], (Wt>0).astype(np.float32)))
    b = L[-1][0]
    for x, w in L[-2::-1]: b = np.repeat(np.repeat(b,2,0),2,1); b = np.where(w[...,None]>0, x, b)
    return b
def gltf(d, name, meshes):
    """写 glTF + bin。meshes = [(名字, v, n, uv, idx)]"""
    d.mkdir(parents=True, exist_ok=True); views, accs, ch, off = [], [], [], 0
    def put(a, ty, **k):
        nonlocal off; b = a.tobytes(); views.append(dict(buffer=0, byteOffset=off, byteLength=len(b), target=34963 if ty=='SCALAR' else 34962)); accs.append(dict(bufferView=len(views)-1, componentType=5125 if ty=='SCALAR' else 5126, count=len(a), type=ty, **k)); ch.append(b); off += len(b); return len(accs)-1
    ms = [dict(name=m, primitives=[dict(attributes=dict(POSITION=put(v.astype('<f4'),'VEC3',min=v.astype('<f4').min(0).tolist(),max=v.astype('<f4').max(0).tolist()), NORMAL=put(n.astype('<f4'),'VEC3'), TEXCOORD_0=put(u.astype('<f4'),'VEC2')), indices=put(f.astype('<u4').ravel(),'SCALAR'), material=0)]) for m, v, n, u, f in meshes]
    g = dict(asset=dict(version='2.0', generator='desktop/scripts/wood', copyright='CC0，派生自 Poly Haven'), scene=0, scenes=[dict(nodes=list(range(len(ms))))], nodes=[dict(name=m['name'], mesh=i) for i, m in enumerate(ms)], meshes=ms, materials=[dict(name=name, pbrMetallicRoughness=dict(metallicFactor=0))], accessors=accs, bufferViews=views, buffers=[dict(uri=f'{name}.bin', byteLength=off)])
    (d/f'{name}.bin').write_bytes(b''.join(ch)); (d/f'{name}.gltf').write_text(json.dumps(g, ensure_ascii=False), encoding='utf8')
def split(v, t, uv, n):
    """按 UV 拆点：位置与法线从焊接网格原样复制，接缝两侧逐位相等。v 朝下"""
    k = np.concatenate([t.reshape(-1,1), np.round(uv.reshape(-1,2)*2**20).astype(np.int64)], 1); u, fi, inv = np.unique(k, axis=0, return_index=True, return_inverse=True); U = uv.reshape(-1,2)[fi].copy(); U[:,1] = 1-U[:,1]; return v[u[:,0]], n[u[:,0]], U, inv.reshape(-1,3)

def run(name, res):
    t0 = time.time(); M = dict(np.load(TMP/f'mesh_{name}.npz')); K = int(M['n']); V = {}; jobs = []; D = OUT/name; from pieces import PIECES; Wd = PIECES[name]()
    tot = sum(np.linalg.norm(np.cross(P[:,1]-P[:,0], P[:,2]-P[:,0]), axis=1).sum()/2 for P in (M[f'v{i}'][M[f't{i}']] for i in range(K))); cov = sum(abs(np.cross(np.c_[u[:,1]-u[:,0],np.zeros(len(u))], np.c_[u[:,2]-u[:,0],np.zeros(len(u))])[:,2]).sum()/2 for u in (M[f'uv{i}'] for i in range(K))); foot = float((tot/(cov*res*res))**.5)*.8
    for i in range(K):
        v, t = M[f'v{i}'], M[f't{i}']; n = normals(v, t); V[f'n{i}'] = n; V[f'dy{i}'] = v[:,1].min(); c = v[t].mean(1); key = np.floor((c-c.min(0))/.014).astype(int); o = np.lexsort((key[:,2], key[:,1], key[:,0])); cut = np.r_[0, np.flatnonzero(np.any(np.diff(key[o],axis=0), axis=1))+1, len(o)]; jobs += [(name, i, o[a:b], res, foot) for a, b in zip(cut[:-1], cut[1:])]
        o = np.argsort(np.floor(v[:,0]/.03)*1e4+np.floor(v[:,1]/.03)*100+np.floor(v[:,2]/.03)); a = np.ones(len(v))                                   # 大尺度 AO：顶点级，沿法线看 12 / 28 mm 外有没有别的枝
        for q in np.array_split(o, max(len(v)//600,1)): a[q] = np.prod([.45+.55*np.clip(Wd[i].eval((v[q]+n[q]*r).astype(np.float32), .002, reach=.05)[0]/(r*.9), 0, 1)**.8 for r in (.012,.028)], axis=0)
        V[f'a{i}'] = a
    np.savez(TMP/f'vert_{name}.npz', **V); buf = np.zeros((res*res, 9), np.float32); mask = np.zeros(res*res, bool)
    with pool() as ex:
        for r in ex.map(job, jobs, chunksize=4):
            if r is not None: buf[r[0]] = r[1]; mask[r[0]] = True
    mask = mask.reshape(res,res); buf = buf.reshape(res,res,9); print(f'{name} 纹素 {mask.sum()/1e6:.1f} M，{foot*1250:.3f} mm/纹素，{time.time()-t0:.0f} s', flush=True); buf = pushpull(buf, mask)
    finish(name, buf, mask); md, ld = [], []
    for i in range(K):
        Y = np.array([0, V[f'dy{i}'], 0], np.float32); nm = name if K==1 else f"{name}_{'abc'[i]}"; md.append((nm, *split(M[f'v{i}']-Y, M[f't{i}'], M[f'uv{i}'], V[f'n{i}']))); ld.append((nm, *split(M[f'lv{i}']-Y, M[f'lt{i}'], M[f'luv{i}'], normals(M[f'lv{i}'], M[f'lt{i}']))))
    gltf(D, name, md); gltf(D, f'{name}_lod', ld); print(f'{name} 写出，{time.time()-t0:.0f} s', flush=True)
def finish(name, buf, mask, rng=.0028):
    """通道合成：cavity 取位移图两个尺度的高通；反照率压进物理区间"""
    D = OUT/name; h = buf[...,8]; w = mask.astype(np.float32); hp = sum((h-gauss(h*w, s)/np.maximum(gauss(w, s), 1e-3))*k for s, k in ((2.5,1.),(11,.5))); cav = .5+.5*np.tanh(hp/(np.percentile(abs(hp[mask]), 90)+1e-6))
    alb = buf[...,:3]*(.80+.40*cav)[...,None]; L = np.maximum(lum(alb), 1e-5); alb = np.clip(alb*np.maximum(.031/L, 1)[...,None], .008, .8)
    save(srgb(alb), D/'alb.jpg', 95); save(unit(buf[...,3:6])*.5+.5, D/'nor.jpg', 94); save(np.dstack([buf[...,7], np.clip(.30+.62*buf[...,6]+.10*(.5-cav), .25, .95), cav]), D/'orm.jpg', 91); save(h*.5+.5, D/'hgt.jpg', 92)
    print(f'{name} 反照率均值 {alb[mask].mean(0).round(3)}，亮度 {lum(alb)[mask].min():.4f}..{lum(alb)[mask].max():.3f}，高度满幅 ±{rng*1000:.1f} mm', flush=True)
if __name__=='__main__': run(sys.argv[1], int(sys.argv[2]) if len(sys.argv)>2 else TEX)
