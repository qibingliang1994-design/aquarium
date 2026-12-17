"""水螅体：在高模上按扫描的杯状突起（或泊松盘）落位，逐个生成带触手与口盘的小几何，只参与烘焙，不进运行时网格。
扫描件是干骨骼，毫米级的杯口在原件里已经糊掉，这一层补活体软组织；落位、朝向、疏密都取自扫描面"""
import bpy, math
import numpy as np
import bl_common as B

SITES = []          # 最近一次 add 的落位（位置、法线、尺寸），给 fringe 用
TILE = 0.030        # 图集右上角留给绒毛的小格（UV 边长）

def one(rng, n, opened, calyx, seg=4):
    """单个水螅体（半径 1）：杯缘隆起 + 口盘 + n 根触手，两轮长短交替。返回 顶点、面、标记 RGB =（水螅体, 口盘, 触手 0.4→1 由根到梢）"""
    V, F, K = [], [], []; m = 12
    prof = [(1.25,-0.15,0),(0.96,0.28*calyx,0),(0.78,0.27*calyx,0.2),(0.62,0.05,0.6),(0.28,0.14+0.11*opened,1),(0.06,0.05,1)]
    wob = np.cumsum(rng.normal(0,0.05,m)); wob -= np.linspace(0,wob[-1],m)
    for i,(r,z,t) in enumerate(prof):
        for j in range(m):
            a = 2*math.pi*j/m; q = r*(1+wob[j]*(1 if i<4 else 0.3)); V.append((q*math.cos(a),q*math.sin(a),z)); K.append((1, t, 0))
        if i: F += [((i-1)*m+j,(i-1)*m+(j+1)%m,i*m+(j+1)%m,i*m+j) for j in range(m)]
    ph = rng.uniform(0,6.28)
    for k in range(n):
        a = ph+2*math.pi*(k+rng.normal(0,0.10))/n; L = (0.95 if k%2 else 0.68)*(0.45+0.80*opened)*rng.uniform(0.8,1.2); w = 0.135*rng.uniform(0.85,1.2)*(12/n)**0.6
        lift = rng.uniform(0.35,1.0)*(1.25-0.55*opened); bend = rng.normal(0,0.35); p = np.array([0.48*math.cos(a),0.48*math.sin(a),0.12]); d = np.array([math.cos(a),math.sin(a),lift]); d /= np.linalg.norm(d); b0 = len(V)
        for s in range(seg+1):
            t = s/seg; rad = w*(1-0.45*t+0.42*math.exp(-((t-0.86)/0.12)**2))*(0.55 if s==seg else 1); up = np.array([0,0,1.0]); sx = np.cross(d,up); sx /= np.linalg.norm(sx)+1e-6; sy = np.cross(sx,d)
            for j in range(4): c = math.pi*(j+0.5)/2; q = p+(sx*math.cos(c)+sy*math.sin(c))*rad; V.append(tuple(q)); K.append((1,0,0.4+0.6*t))
            if s: F += [(b0+(s-1)*4+(j+1)%4,b0+(s-1)*4+j,b0+s*4+j,b0+s*4+(j+1)%4) for j in range(4)]
            p = p+d*L/seg; d = d+np.array([-math.sin(a)*bend,math.cos(a)*bend,-0.9*opened+0.15])*0.22; d /= np.linalg.norm(d)
        F.append(tuple(b0+seg*4+j for j in (3,2,1,0)))
    return np.array(V,np.float32), np.array(F,np.int32), np.array(K,np.float32)

class Grid:
    """空间哈希，贪心保证最小间距"""
    def __init__(s, gap): s.g, s.d = gap, {}
    def ok(s, p, gap=None):
        gap = gap or s.g; k = tuple(np.floor(p/s.g).astype(int)); R = range(-1,2)
        for x in R:
            for y in R:
                for z in R:
                    for q in s.d.get((k[0]+x,k[1]+y,k[2]+z),()):
                        if ((q-p)**2).sum()<gap*gap: return False
        return True
    def add(s, p): s.d.setdefault(tuple(np.floor(p/s.g).astype(int)),[]).append(p)

def sites(o, a, rng):
    """落位：先取扫描起伏的局部极大（真实的辐射杯），再在空处随机补埋入型；返回 顶点号、尺寸系数、是否长在突起上"""
    s = a['polyps']; me = o.data; v, n, e = B.verts(me), B.normals(me), B.edges(me); gap = s['gap']; G = Grid(gap); out = []
    ok = np.ones(len(v),bool); z = v[:,2]/v[:,2].max(); ok &= z>s.get('zmin',0.06)
    if 'up' in s: ok &= B.lap_smooth(n,e,4)[:,2]>s['up']
    if 'tag' in me.attributes: c = np.empty(len(v)*4,np.float32); me.attributes['tag'].data.foreach_get('color',c); ok &= c.reshape(-1,4)[:,1]>0.55      # 皮革珊瑚只有菌盖上表面长水螅体
    if s.get('bumps',True):
        r = B.lap_smooth(B.relief(me,[a['polyp']*1.3]),e,1)[:,0]; mx = np.full(len(v),-1e9); np.maximum.at(mx,e[:,0],r[e[:,1]]); np.maximum.at(mx,e[:,1],r[e[:,0]])
        c = np.where((r>=mx)&(r>np.percentile(r,s.get('bump_pct',55)))&ok)[0]
        for i in c[np.argsort(-r[c])]:
            if G.ok(v[i]): G.add(v[i]); out.append((i,1.0,1))
    nb = len(out); f = s.get('fill',1.0); c = rng.permutation(np.where(ok)[0])
    for i in c:
        if rng.random()<f and G.ok(v[i]): G.add(v[i]); out.append((i,0.74,0))
    return np.array([x[0] for x in out]), np.array([x[1] for x in out]), np.array([x[2] for x in out]), nb

def add(o, a, seed=7):
    """生成并返回水螅体物体；逐顶点属性（rel、var）与 UV 抄自落脚处的扫描顶点"""
    s = a['polyps']; rng = np.random.default_rng(seed); idx, size, bump, nb = sites(o, a, rng); me = o.data; v, n, e = B.verts(me), B.normals(me), B.edges(me); ns = B.lap_smooth(n,e,2); ns += s.get('lean',0.25)*rng.normal(0,0.6,ns.shape)*0.5; ns[:,2] += s.get('lean',0.25); ns /= np.linalg.norm(ns,axis=1,keepdims=True)+1e-9
    nl = len(me.loops); uv = np.empty(nl*2,np.float32); me.uv_layers.active.data.foreach_get('uv',uv); uv = uv.reshape(-1,2); lv = np.empty(nl,np.int32); me.loops.foreach_get('vertex_index',lv); vuv = np.zeros((len(v),2),np.float32); vuv[lv] = uv
    at = {}
    for k in [k for k in ('rel','var','tag') if k in me.attributes]: c = np.empty(len(v)*4,np.float32); me.attributes[k].data.foreach_get('color',c); at[k] = c.reshape(-1,4)
    kinds = [one(rng, s.get('n',12), rng.uniform(*s['open']), s.get('calyx',1.0)) for _ in range(24)]; pick = rng.integers(0,24,len(idx)); VV, FF, KK, HH = [], [], [], []; off = 0
    for t,(V,F,K) in enumerate(kinds):
        I = np.where(pick==t)[0]
        if not len(I): continue
        i = idx[I]; N = ns[i]; ref = np.where(np.abs(N[:,2:])<0.9, [[0,0,1.0]], [[1.0,0,0]]); X = np.cross(ref,N); X /= np.linalg.norm(X,axis=1,keepdims=True); Y = np.cross(N,X); th = rng.uniform(0,6.28,len(I))[:,None]
        X, Y = X*np.cos(th)+Y*np.sin(th), Y*np.cos(th)-X*np.sin(th); r = (s['r']*size[I]*np.exp(rng.normal(0,0.20,len(I))).clip(0.6,1.5))[:,None,None]
        P = v[i][:,None]+r*(V[None,:,0:1]*X[:,None]+V[None,:,1:2]*Y[:,None]+V[None,:,2:3]*N[:,None]); m = len(V)
        VV.append(P.reshape(-1,3)); FF.append((F[None]+off+np.arange(len(I))[:,None,None]*m).reshape(-1,4)); KK.append(np.tile(K,(len(I),1))); HH.append(np.repeat(i,m)); off += m*len(I)
    V, F, K, H = np.concatenate(VV), np.concatenate(FF), np.concatenate(KK), np.concatenate(HH); m2 = bpy.data.meshes.new('polyps')
    m2.vertices.add(len(V)); m2.vertices.foreach_set('co',V.astype(np.float32).ravel()); m2.loops.add(F.size); m2.loops.foreach_set('vertex_index',F.ravel()); m2.polygons.add(len(F)); m2.polygons.foreach_set('loop_start',np.arange(0,F.size,4,dtype=np.int32)); m2.update(calc_edges=True); m2.validate(); B.smooth_shade(m2)
    lv = np.empty(len(m2.loops),np.int32); m2.loops.foreach_get('vertex_index',lv); m2.uv_layers.new(name=me.uv_layers.active.name).data.foreach_set('uv',vuv[H[lv]].ravel())
    for k in at: m2.attributes.new(k,'FLOAT_COLOR','POINT').data.foreach_set('color',at[k][H].ravel())
    m2.attributes.new('pol','FLOAT_COLOR','POINT').data.foreach_set('color',np.concatenate([K,np.ones((len(K),1),np.float32)],1).ravel())
    p = bpy.data.objects.new('polyps',m2); bpy.context.scene.collection.objects.link(p); p['n'] = len(idx); SITES.clear(); SITES.extend([v[idx],ns[idx],size]); print(f'水螅体 {len(idx)}（其中长在扫描突起上 {nb}），{len(F)} 面'); return p

def fringe(low, f, seed=3):
    """真实几何的伸展水螅体（每个 37 面），长在中模上，让轮廓线毛茸茸；只取一部分烘焙水螅体的位置。UV 落在图集右上角的小格，颜色由 compose.py 画"""
    rng = np.random.default_rng(seed); pos, nor, size = SITES; G = Grid(f['gap']); pick = []
    for i in rng.permutation(len(pos)):
        if len(pick)<f['max'] and G.ok(pos[i]): G.add(pos[i]); pick.append(i)
    V, F, U = [], [], []; nt = f.get('n',8)
    for i in pick:
        N = nor[i]; X = np.cross(N,[0.31,0.2,0.93]); X /= np.linalg.norm(X); Y = np.cross(N,X); r = f['r']*size[i]/0.74*math.exp(rng.normal(0,0.18)); h = f['h']*rng.uniform(0.5,1.3); lean = X*rng.normal(0,0.28)+Y*rng.normal(0,0.28); ph = rng.uniform(0,6.28); u = rng.uniform(0.15,0.85); b = len(V)
        c0 = pos[i]-N*0.0005; sway = X*rng.normal(0,0.45)+Y*rng.normal(0,0.45); cm = c0+(N+lean*0.4)*h*0.55; c1 = cm+(N+lean+sway)*h*0.5; ax = (c1-cm)/np.linalg.norm(c1-cm); w1 = r*0.27      # 柄两段弯曲、上粗下细不等，顶端收成口盘
        for c,w,t in ((c0,r*0.40,0.0),(cm,r*0.25,0.22),(c1,w1,0.45)): V += [c+w*(X*math.cos(ph+a)+Y*math.sin(ph+a)) for a in (0,2.094,4.189)]; U += [(u-0.02,t),(u+0.02,t),(u,t+0.03)]      # UV 留一点宽度：退化成线的话切线基算不出来，会出黑面
        for g in (0,3):
            for k in range(3): q = (k+1)%3; F += [(b+g+k,b+g+q,b+g+3+q),(b+g+k,b+g+3+q,b+g+3+k)]
        F.append((b+6,b+7,b+8)); opened = rng.uniform(0.45,1.15)
        for k in range(nt):
            a = ph+2*math.pi*(k+rng.normal(0,0.12))/nt; d = X*math.cos(a)+Y*math.sin(a); s = -X*math.sin(a)+Y*math.cos(a); L = r*rng.uniform(0.75,1.15); m = len(V); q = c1+d*w1*0.35+ax*w1*0.12
            V += [q+s*w1*0.46, q-s*w1*0.46, q-ax*w1*0.40, q+d*L*opened+ax*L*(0.85-0.75*opened)]; U += [(u+0.02,0.5),(u-0.02,0.5),(u,0.47),(u,1.0)]; F += [(m,m+1,m+3),(m+1,m+2,m+3),(m+2,m,m+3)]
    V, F, U = np.array(V), np.array(F,np.int32), np.array(U,np.float32); o = B.new_obj('fringe', V, F); B.smooth_shade(o.data); lv = np.empty(len(o.data.loops),np.int32); o.data.loops.foreach_get('vertex_index',lv)
    uv = 1-TILE+TILE*(0.12+0.76*U[lv]); o.data.uv_layers.new(name=low.data.uv_layers.active.name).data.foreach_set('uv',uv.astype(np.float32).ravel()); print(f'绒毛几何 {len(pick)} 个，{len(F)} 面'); B.only(low,o,active=low); bpy.ops.object.join()
