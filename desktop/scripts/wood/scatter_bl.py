"""Blender 端：在硬景表面选苔藓撒布点（对任何符合资产格式的石头、沉木都能用）。
规则 = 朝上度 ×（凹缝 + 遮蔽）× 斑块噪声，去掉细枝、入沙段和全暗处，再按泊松圆盘疏密取点。
用法：blender -b -P scatter_bl.py -- <件名> [目标点数]；输出 <件名>_moss.json（坐标系 = 模型空间，米，y 朝上）"""
import sys, pathlib, json
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import bpy, numpy as np
from mathutils.bvhtree import BVHTree
from common import OUT, sstep, unit, jload
from field import vnoise
from gltfio import read
name = sys.argv[sys.argv.index('--')+1]; WANT = int((sys.argv[sys.argv.index('--')+2:]+[420])[0]); D = OUT/name; rng = np.random.default_rng(len(name)*97)
VAR = [m['name'] for m in jload(OUT/'moss_tuft'/'moss_tuft.gltf')['meshes']]; KIND = {k:[i for i, n in enumerate(VAR) if n.endswith(k)] for k in ('cushion','creep','hang')}; SIZE = [.0095,.008,.0115,.010,.0075,.009,.011,.0062]
out, parts = [], read(D/f'{name}.gltf'); area = [np.linalg.norm(np.cross(v[t[:,1]]-v[t[:,0]], v[t[:,2]]-v[t[:,0]]), axis=1)/2 for _, v, n, u, t in parts]; AT = sum(a.sum() for a in area)
for pi, (nm, v, n, _, t) in enumerate(parts):
    A = area[pi]; N = 26000*A.sum()/AT; f = rng.choice(len(t), int(N), p=A/A.sum()); r = rng.random((len(f),2)); s = np.sqrt(r[:,:1]); b = np.concatenate([1-s, s*(1-r[:,1:]), s*r[:,1:]], 1); P = (v[t[f]]*b[...,None]).sum(1); Nn = unit((n[t[f]]*b[...,None]).sum(1)); bvh = BVHTree.FromPolygons(v.tolist(), t.tolist())
    # 每点 28 条余弦分布射线：近处 8 mm 内被挡 = 凹缝；40 mm 内被挡 = 遮蔽；反向一条量枝粗
    k = np.arange(28)+.5; ph, rr = k*2.399963, np.sqrt(k/28); H = np.stack([rr*np.cos(ph), rr*np.sin(ph), np.sqrt(1-rr*rr)], 1); a = np.where(abs(Nn[:,1:2])<.9, [[0,1,0]], [[1,0,0]]); T = unit(np.cross(a, Nn)); B = np.cross(Nn, T); near, mid, thick = np.zeros(len(P)), np.zeros(len(P)), np.zeros(len(P))
    for i in range(len(P)):
        o = (P[i]+Nn[i]*.0006).tolist()
        for h in H:
            q = bvh.ray_cast(o, (T[i]*h[0]+B[i]*h[1]+Nn[i]*h[2]).tolist(), .04)[3]
            if q is not None: mid[i] += 1; near[i] += max(0, 1-q/.009)
        q = bvh.ray_cast((P[i]-Nn[i]*.0004).tolist(), (-Nn[i]).tolist(), .2)[3]; thick[i] = .2 if q is None else q
    near /= 28; mid /= 28; up = Nn[:,1]; z = vnoise(P[:,0]*26+P[:,2]*9+3, P[:,1]*26-P[:,2]*22, 31+pi)*.65+vnoise(P[:,0]*70-P[:,2]*31, P[:,1]*66+P[:,2]*58, 32)*.35
    score = sstep(-.25,.60,up)*(.28+1.15*sstep(.02,.20,near)+.45*sstep(.08,.45,mid))*(1-.85*sstep(.70,.95,mid))*sstep(.0045,.0120,thick)*sstep(.004,.014,P[:,1]); score *= .25+1.2*sstep(.40,.62,z)
    # 泊松圆盘：得分高的先占位、间距小；同一斑块从中心往外簇越来越小
    g = np.lexsort((-score*(.85+.3*rng.random(len(score))),)); th = np.sort(score)[::-1][min(int(len(score)*.30), len(score)-1)]; sel, pos = [], np.zeros((0,3)); want = max(int(WANT*A.sum()/AT), 12)
    for i in g:
        if score[i]<th or len(sel)>=want: break
        if len(sel) and ((pos-P[i])**2).sum(1).min()<(.0046+.0042*(1-min(score[i],1)))**2: continue
        sel.append(i); pos = np.vstack([pos, P[i]])
    top = max(score[sel].max(), 1e-6)
    for i in sel:
        q = score[i]/top; kind = 'hang' if up[i]<.30 or (up[i]<.55 and rng.random()<.45) else 'creep' if q<.42 or rng.random()<.22 else 'cushion'; va = int(rng.choice(KIND[kind])); y = Nn[i]
        dn = np.array([0,-1.,0])-y*(-y[1]); x = unit(dn) if np.linalg.norm(dn)>.12 else T[i]; w = rng.normal(0,.45) if kind=='hang' else rng.uniform(0,6.283); x = unit(x*np.cos(w)+np.cross(y,x)*np.sin(w)); zz = np.cross(x,y); m = np.stack([x,y,zz],1)
        tr = np.trace(m); e = np.array([(m[2,1]-m[1,2]),(m[0,2]-m[2,0]),(m[1,0]-m[0,1]),1+tr]) if tr>-.999 else np.array([x[0],x[1],x[2],0.]); e = e/np.linalg.norm(e)
        if abs(1+tr)<.02: j = int(np.argmax(np.diag(m))); e = np.zeros(4); e[j] = np.sqrt(max(1+2*m[j,j]-tr,0))/2; o = [(j+1)%3,(j+2)%3]; e[o[0]] = (m[j,o[0]]+m[o[0],j])/(4*e[j]); e[o[1]] = (m[j,o[1]]+m[o[1],j])/(4*e[j]); e[3] = (m[o[1],o[0]]-m[o[0],o[1]])/(4*e[j]); e /= np.linalg.norm(e)
        sc = (.50+.62*q**.8)*rng.uniform(.82,1.18); sc = min(sc, thick[i]*1.25/SIZE[va]) if kind!='hang' else sc; out.append(dict(p=[round(float(c),5) for c in P[i]-y*.0004], n=[round(float(c),4) for c in y], q=[round(float(c),5) for c in e], s=round(float(max(sc,.28)),3), v=va, w=round(float(q),3), part=pi))
out.sort(key=lambda o: -o['w']); tri = [g['accessors'][m['primitives'][0]['indices']]['count']//3 for g in [jload(OUT/'moss_tuft'/'moss_tuft.gltf')] for m in g['meshes']]
(D/f'{name}_moss.json').write_text(json.dumps(dict(unit='m', space='model', asset='moss_tuft', variants=VAR, note='q = 四元数 xyzw，把簇的 +y 转到 n、+x 转到下坡；按 w（重要度）降序，性能不够就从尾部截断', points=out), ensure_ascii=False, separators=(',',':')), encoding='utf8')
print(f'MOSS {name}: {len(out)} 簇，合 {sum(tri[o["v"]] for o in out)/1e3:.0f} k 面，缩放 {min(o["s"] for o in out):.2f}..{max(o["s"] for o in out):.2f}')
