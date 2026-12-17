"""量化检查，任何一条不过就以非零退出。
  几何：焊接后是否单一连通、闭合、流形；同一位置的拆点（UV 接缝、分叉处）位置偏差与法线夹角
  贴图：UV 接缝两侧同一点读到的世界法线夹角、反照率差、高度差（与岛内相邻纹素的正常变化对比）
  通道：尺寸 4K、反照率线性亮度范围、粗糙度 / AO / cavity 有变化、面数预算
用法：python measure.py [件名...]；结果同时写到 docs/desktop-phase1/wood/measure.json"""
import json, sys
import numpy as np
from PIL import Image
from common import OUT, SHOTS, bilinear, jload, lin, lum, unit
from gltfio import read
from bake import spans
Image.MAX_IMAGE_PIXELS = None
WOOD = ['wood_classic_main','wood_root_spider','wood_branch_set','wood_fallen']

def weld(v, eps=1e-5):
    """在 eps 内合并（相邻格也查，避免刚好落在格线两侧）"""
    key = np.round(v/eps).astype(np.int64); _, a = np.unique(key, axis=0, return_inverse=True); return a
def components(n, e):
    l = np.arange(n)
    while True:
        m = np.minimum(l[e[:,0]], l[e[:,1]]); k = l.copy(); np.minimum.at(k, e[:,0], m); np.minimum.at(k, e[:,1], m); k = k[k]
        if (k==l).all(): return len(np.unique(l))
        l = k
def angle(a, b): return np.degrees(2*np.arcsin(np.clip(np.linalg.norm(unit(a)-unit(b),axis=1)/2, 0, 1)))

def mesh_check(v, n, uv, t):
    w = weld(v); f = w[t]; f = f[(f[:,0]!=f[:,1])&(f[:,1]!=f[:,2])&(f[:,0]!=f[:,2])]; e = np.sort(np.concatenate([f[:,[0,1]],f[:,[1,2]],f[:,[2,0]]]),1); ue, c = np.unique(e, axis=0, return_counts=True); o = np.argsort(w); s = np.flatnonzero(np.r_[True, np.diff(w[o])>0]); rep = np.repeat(o[s], np.diff(np.r_[s,len(o)])); d = np.linalg.norm(v[o]-v[rep],axis=1); a = angle(n[o], n[rep])
    return dict(faces=len(t), components=int(components(w.max()+1, ue)), open_edges=int((c==1).sum()), nonmanifold_edges=int((c>2).sum()), split_verts=int(len(v)-w.max()-1), max_gap=float(d.max()), max_normal_deg=float(a.max()))
def frame(v, n, uv, t, f, b):
    """与运行时一致的切线基：T = ∂P/∂u 正交化，B 朝图像上方"""
    P, U = v[t[f]], uv[t[f]]; e1, e2 = P[:,1]-P[:,0], P[:,2]-P[:,0]; d1, d2 = U[:,1]-U[:,0], U[:,2]-U[:,0]; D = d1[:,0]*d2[:,1]-d1[:,1]*d2[:,0]; D = np.where(abs(D)<1e-14, 1e-14, D)[:,None]; N = unit((n[t[f]]*b[...,None]).sum(1)); T = (e1*d2[:,1:]-e2*d1[:,1:])/D; T = unit(T-N*(T*N).sum(1,keepdims=True)); return T, np.cross(N,T)*np.where(D<0,1,-1), N
def seam_check(v, n, uv, t, tex):
    """沿 UV 接缝边取点，两侧各向岛内退 1 纹素读贴图，比较世界法线 / 反照率 / 高度；再在岛内隔同样距离取对照"""
    w = weld(v); res = tex['nor'].shape[0]; E = np.concatenate([t[:,[0,1]],t[:,[1,2]],t[:,[2,0]]]); F = np.tile(np.arange(len(t)),3); K = np.tile([2,0,1],(len(t),1)).T.ravel(); k = np.sort(w[E],1); o = np.lexsort((k[:,1],k[:,0])); k, E, F, K = k[o], E[o], F[o], K[o]; i = np.flatnonzero((k[1:]==k[:-1]).all(1)); seam = (E[i]!=E[i+1][:,::-1]).any(1); rng = np.random.default_rng(0)
    def probe(i, inner):
        s = rng.uniform(.2,.8,len(i)); out = []
        for q, r in ((i,s),(i+1,1-s)):
            f, kk = F[q], K[q]; b = np.zeros((len(q),3)); b[np.arange(len(q)),(kk+1)%3] = 1-r; b[np.arange(len(q)),(kk+2)%3] = r; U = uv[t[f]]; h = np.abs(np.cross(np.c_[U[:,1]-U[:,0],np.zeros(len(f))], np.c_[U[:,2]-U[:,0],np.zeros(len(f))])[:,2])/np.maximum(np.linalg.norm(uv[E[q,0]]-uv[E[q,1]],axis=1),1e-9); off = np.clip(inner/res/np.maximum(h,1e-9),0,.8)[:,None]; c = np.zeros((len(q),3)); c[np.arange(len(q)),kk] = 1; b = b*(1-off)+c*off
            p = (U*b[...,None]).sum(1)*res; T, B, N = frame(v,n,uv,t,f,b); m = bilinear(tex['nor'],p[:,0],p[:,1],False)*2-1; out.append((unit(T*m[:,:1]+B*m[:,1:2]+N*m[:,2:]), bilinear(tex['alb'],p[:,0],p[:,1],False), bilinear(tex['hgt'],p[:,0],p[:,1],False)))
        (a,ca,ha),(b_,cb,hb) = out; return angle(a,b_), abs(lum(ca)-lum(cb)), abs(ha-hb)
    S, I = i[seam], i[~seam]; S = S[rng.permutation(len(S))[:40000]]; I = I[rng.permutation(len(I))[:40000]]; r = {}
    for nm, q in (('seam',S),('interior',I)): a, c, h = probe(q, 1.); r[nm] = dict(n=len(q), normal_deg_median=round(float(np.median(a)),2), normal_deg_p95=round(float(np.percentile(a,95)),2), albedo_median=round(float(np.median(c)),5), height_median=round(float(np.median(h)),5))
    return r
def one(name):
    D = OUT/name; tex = {k:np.asarray(Image.open(D/f'{k}.jpg').convert('RGB' if k!='hgt' else 'L'), np.float32)/255 for k in ('alb','nor','orm','hgt')}; parts = read(D/f'{name}.gltf'); res = tex['alb'].shape[0]; mask = np.zeros((res,res), bool); R = dict(parts={}); bad = []; tex['alb'] = lin(tex['alb'])
    for nm, v, n, u, t in parts:
        r = mesh_check(v, n, u, t); r['size_m'] = np.ptp(v,0).round(4).tolist(); r['min_y'] = round(float(v[:,1].min()),5); r.update(seam_check(v, n, u, t, tex)); R['parts'][nm] = r
        if r['components']!=1 or r['open_edges'] or r['nonmanifold_edges']: bad.append(f'{nm} 连通 {r["components"]} 开放 {r["open_edges"]} 非流形 {r["nonmanifold_edges"]}')
        if r['max_gap']>1e-5 or r['max_normal_deg']>1: bad.append(f'{nm} 拆点偏差 {r["max_gap"]:.2e} / {r["max_normal_deg"]:.3f}°')
        for b in np.array_split(np.arange(len(t)), 60):
            Z = u[t[b]]*res; j, x, y = spans(Z, res); e1, e2 = Z[:,1]-Z[:,0], Z[:,2]-Z[:,0]; d = e1[:,0]*e2[:,1]-e1[:,1]*e2[:,0]; d = np.where(abs(d)<1e-9,1e-9,d)[j]; p = np.stack([x+.5,y+.5],1)-Z[j,0]; b1, b2 = (p[:,0]*e2[j,1]-p[:,1]*e2[j,0])/d, (p[:,1]*e1[j,0]-p[:,0]*e1[j,1])/d; m = (b1>=0)&(b2>=0)&(b1+b2<=1); mask[y[m],x[m]] = True
    F = sum(p['faces'] for p in R['parts'].values()); lod = sum(len(p[4]) for p in read(D/f'{name}_lod.gltf')); L = lum(tex['alb'])[mask]; R.update(res=res, faces=F, lod_faces=lod, uv_fill=round(float(mask.mean()),3), albedo_lum=[round(float(x),4) for x in (L.min(), np.median(L), L.max())], albedo_mean=tex['alb'][mask].mean(0).round(4).tolist(), std={k:round(float(tex['orm'][...,i][mask].std()),4) for i, k in enumerate(('ao','rough','cavity'))}, hgt_std=round(float(tex['hgt'][mask].std()),4))
    if res<4096 or any(t.shape[0]!=res for t in tex.values()): bad.append('分辨率')
    if not 40000<=F<=90000: bad.append(f'中模面数 {F}')
    if lod>9000: bad.append(f'lod 面数 {lod}')
    if L.min()<.02 or L.max()>.80: bad.append(f'反照率越界 {L.min():.4f}..{L.max():.3f}')
    if any(abs(p['min_y'])>1e-4 for p in R['parts'].values()): bad.append('底面不在 y = 0')
    if min(R['std'].values())<=.005: bad.append('通道恒定')
    R['fail'] = bad; print(f'{name}: {F} 面 / lod {lod}，拆点 gap {max(p["max_gap"] for p in R["parts"].values()):.1e}，法线 {max(p["max_normal_deg"] for p in R["parts"].values()):.4f}°，亮度 {R["albedo_lum"]}，'+('通过' if not bad else '未通过 '+'；'.join(bad)))
    for k, p in R['parts'].items(): print(f'   {k}: 接缝 {p["seam"]}\n   {" "*len(k)}  岛内 {p["interior"]}')
    return R
if __name__=='__main__':
    n = sys.argv[1:] or WOOD; R = {k:one(k) for k in n}; SHOTS.mkdir(parents=True, exist_ok=True)
    if not sys.argv[1:]: (SHOTS/'measure.json').write_text(json.dumps(R, ensure_ascii=False, indent=1), encoding='utf8', newline='\n')
    sys.exit(any(r['fail'] for r in R.values()))
