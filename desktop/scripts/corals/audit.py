"""珊瑚资产静态审计：文件齐全、面数、坐标（底面 y=0、米）、属性、通道有效性、反照率区间、法线有效性、UV 重叠、授权字段。失败返回非零。
用法：python audit.py [名...]；--md 输出 Markdown 表"""
import sys, json, pathlib, os
import numpy as np
from PIL import Image
from maps import lin, LUM
HERE = pathlib.Path(__file__).resolve().parent; MOD = HERE.parent.parent/'public'/'assets'/'models'; MAN = json.load(open(HERE/'manifest.json', encoding='utf8'))['assets']
bad, rows = [], []; T = {5123:np.uint16, 5125:np.uint32, 5126:np.float32}
def need(ok, m):
    if not ok: bad.append(m)
def mesh(d, n):
    g = json.load(open(d/f'{n}.gltf')); b = open(d/g['buffers'][0]['uri'],'rb').read(); need(len(g['meshes'])==1 and len(g['meshes'][0]['primitives'])==1, f'{n}: 不是单一图元')
    nd = next(x for x in g['nodes'] if 'mesh' in x); need(not {'translation','rotation','scale','matrix'}&set(nd), f'{n}: 节点变换没烘进顶点'); p = g['meshes'][0]['primitives'][0]; need(set(p['attributes'])=={'POSITION','NORMAL','TEXCOORD_0'}, f"{n}: 属性 {list(p['attributes'])}")
    def acc(i): a = g['accessors'][i]; v = g['bufferViews'][a['bufferView']]; k = {'SCALAR':1,'VEC2':2,'VEC3':3}[a['type']]; return np.frombuffer(b, T[a['componentType']], a['count']*k, v.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,k)
    return acc(p['attributes']['POSITION']), acc(p['attributes']['NORMAL']), acc(p['attributes']['TEXCOORD_0']), acc(p['indices']).reshape(-1,3).astype(int)
def img(p, n=1024): im = Image.open(p); s = im.size; return np.asarray(im.resize((n,n), Image.BOX), np.float32)/255, s
def cover(uv, f, n=1024):
    """UV 覆盖率与重叠：三角形 UV 面积之和 / 栅格覆盖面积。明显大于 1 说明有重叠"""
    a, b, c = (uv[f[:,k]] for k in range(3)); ar = np.abs((b[:,0]-a[:,0])*(c[:,1]-a[:,1])-(b[:,1]-a[:,1])*(c[:,0]-a[:,0]))/2; return float(ar.sum())
want = [a for a in sys.argv[1:] if not a.startswith('--')]
for n, i in MAN.items():
    if want and n not in want: continue
    d = MOD/n; miss = [x for x in (f'{n}.gltf',f'{n}_lod.gltf','alb.jpg','nor.jpg','orm.jpg','hgt.jpg','flu.jpg') if not (d/x).exists()]; need(not miss, f'{n}: 缺 {miss}')
    if miss: continue
    need(i.get('usage',{}).get('access')=='CC0' and i.get('metadata_usage',{}).get('access')=='CC0' if 'url' in i else 'license' in i, f'{n}: 授权字段不全')
    P, N, U, F = mesh(d, n); Pl, _, _, Fl = mesh(d, f'{n}_lod'); s = P.max(0)-P.min(0)
    need(20000<=len(F)<=62000, f'{n}: 中模 {len(F)} 面'); need(len(Fl)<=9000, f'{n}: lod {len(Fl)} 面'); need(abs(P[:,1].min())<0.004, f'{n}: 底面 y={P[:,1].min():.4f}'); need(0.04<s.max()<0.7, f'{n}: 尺寸 {s}'); need(np.isfinite(P).all() and abs(np.linalg.norm(N,axis=1)-1).max()<0.02, f'{n}: 法线非单位'); need(U.min()>=-0.001 and U.max()<=1.001, f'{n}: UV 越界')
    alb, size = img(d/'alb.jpg'); nor, _ = img(d/'nor.jpg'); orm, _ = img(d/'orm.jpg'); hgt, _ = img(d/'hgt.jpg'); flu, _ = img(d/'flu.jpg')
    L = lin(alb)@LUM; p = np.percentile(L,[1,50,99]); sub = Image.open(d/'nor.jpg'); need(sub.layers==3 and {tuple(x[1:3]) for x in sub.layer}=={(1,1)}, f'{n}: nor 不是 4:4:4')
    need(p[0]>=0.015 and p[2]<=0.80, f'{n}: 反照率越界 {p}'); need(orm[...,1].std()>0.02, f'{n}: 粗糙度近似常数'); need(orm[...,0].std()>0.05, f'{n}: AO 近似常数'); need(orm[...,2].std()>0.03, f'{n}: 第三通道近似常数'); need(hgt.std()>0.02, f'{n}: 高度近似常数'); need(size[0]>=4096, f'{n}: 分辨率 {size}')
    mb = sum(os.path.getsize(x) for x in d.iterdir())/1e6
    rows.append(f"| {n} | {i['role']} | {s[0]:.3f} × {s[1]:.3f} × {s[2]:.3f} | {len(F)} / {len(Fl)} | {p[0]:.3f} / {p[1]:.3f} / {p[2]:.3f} | {orm[...,1].mean():.2f} ± {orm[...,1].std():.2f} | {orm[...,0].mean():.2f} | {orm[...,2].mean():.2f} ± {orm[...,2].std():.2f} | {cover(U,F):.2f} | {mb:.0f} |")
print('| 资产 | 类别 | 尺寸 x × y × z（米） | 面数 中模 / lod | 线性反照率 p1 / p50 / p99 | 粗糙度 | AO 均值 | B 通道 | UV 占用 | MB |\n|---|---|---|---|---|---|---|---|---|---|'); print('\n'.join(rows)); print('\n通过' if not bad else '\n未通过：\n'+'\n'.join(bad)); sys.exit(bool(bad))
