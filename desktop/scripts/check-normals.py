"""判定每件扫描资产法线贴图绿通道的朝向：UV 接缝两侧是同一处表面，世界法线应当连续。
分别按 +Y 朝图像上方（glTF / OpenGL）与朝下解码，接缝夹角小的那个就是它的约定。
python -X utf8 scripts/check-normals.py [名字前缀…]"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent/'public/assets/models'
T = {5121:np.uint8, 5123:np.uint16, 5125:np.uint32, 5126:np.float32}; N = dict(SCALAR=1, VEC2=2, VEC3=3, VEC4=4)


def acc(j, b, i):
    a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; n = N[a['type']]; t = np.dtype(T[a['componentType']])
    o = v.get('byteOffset', 0)+a.get('byteOffset', 0); s = v.get('byteStride', 0) or n*t.itemsize
    return np.lib.stride_tricks.as_strided(np.frombuffer(b, t, offset=o, count=1), (a['count'], n), (s, t.itemsize)).copy()


def seam(d):
    f = d/f'{d.name}.gltf'; j = json.loads(f.read_text(encoding='utf8')); b = (d/j['buffers'][0]['uri']).read_bytes(); im = np.asarray(Image.open(d/'nor.jpg').convert('RGB'), 'f'); h, w = im.shape[:2]; out = {1:[], -1:[]}
    for m in j['meshes']:
        p = m['primitives'][0]; A = p['attributes']; P, Nn, U = (acc(j, b, A[k]).astype('f8') for k in ('POSITION', 'NORMAL', 'TEXCOORD_0')); F = acc(j, b, p['indices']).reshape(-1, 3).astype(int)
        e1, e2 = P[F[:,1]]-P[F[:,0]], P[F[:,2]]-P[F[:,0]]; d1, d2 = U[F[:,1]]-U[F[:,0]], U[F[:,2]]-U[F[:,0]]; det = d1[:,0]*d2[:,1]-d1[:,1]*d2[:,0]; ok = abs(det)>1e-14; r = np.where(ok, 1/np.where(ok, det, 1), 0)[:,None]
        # 按面片在 UV 里的面积加权，避免退化三角形主导切线
        a = abs(det)[:,None]; tu, tv = (e1*d2[:,1:]-e2*d1[:,1:])*r*a, (e2*d1[:,:1]-e1*d2[:,:1])*r*a; Tu, Tv = np.zeros_like(P), np.zeros_like(P)
        for k in range(3): np.add.at(Tu, F[:,k], tu); np.add.at(Tv, F[:,k], tv)
        key = np.round(P/max(np.ptp(P, 0).max(), 1e-9)*2e5).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); o = np.argsort(inv, kind='stable'); same = inv[o[1:]]==inv[o[:-1]]; i, k = o[:-1][same], o[1:][same]
        q = (np.linalg.norm(U[i]-U[k], axis=1)>.01) & ((Nn[i]*Nn[k]).sum(1)>.95); i, k = i[q], k[q]
        if not len(i): continue
        unit = lambda v: v/np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-20)
        def world(v, s):
            x, y = np.clip((U[v,0]%1*w).astype(int), 0, w-1), np.clip((U[v,1]%1*h).astype(int), 0, h-1); n = im[y, x]/127.5-1; g = unit(Nn[v]); t = unit(Tu[v]-g*(Tu[v]*g).sum(1, keepdims=True)); bt = unit(Tv[v]-g*(Tv[v]*g).sum(1, keepdims=True))
            return unit(t*n[:,:1]+bt*n[:,1:2]*s+g*n[:,2:])
        for s in out: out[s].append(np.degrees(np.arccos(np.clip((world(i, s)*world(k, s)).sum(1), -1, 1))))
    return None if not out[1] else {s:float(np.median(np.concatenate(v))) for s, v in out.items()}


if __name__=='__main__':
    for d in sorted(ROOT.iterdir()):
        if len(sys.argv)>1 and not d.name.startswith(tuple(sys.argv[1:])): continue
        if not (d/'nor.jpg').exists() or not (d/f'{d.name}.gltf').exists(): continue
        r = seam(d); print(f'{d.name:28}', '无接缝' if not r else f"朝上 {r[-1]:5.1f}°  朝下 {r[1]:5.1f}°  → {'朝上（glTF）' if r[-1]<r[1] else '朝下'}", flush=True)
