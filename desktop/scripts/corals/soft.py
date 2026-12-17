"""软体件建模（没有可用扫描）：奶嘴海葵 coral_anemone、皮革珊瑚 coral_leather。
形体来自随机游走 + 生长模拟，部件用体素融合成连续曲面，没有圆柱接球帽。高模加皮肤微突后烘到中模，后半程与扫描件同一条管线。
用法：blender -b --factory-startup -P soft.py -- [coral_anemone] [coral_leather]"""
import bpy, sys, json, math, pathlib, time
import numpy as np, mathutils as mu
HERE = pathlib.Path(__file__).resolve().parent; sys.path.insert(0, str(HERE))
import bl_common as B, polyps, prep
MAN = json.load(open(HERE/'manifest.json', encoding='utf8'))['assets']

def noise3(p, scale, octaves=3, seed=0):
    """三维梯度噪声的分形和（numpy 向量化），输出约 ±0.6"""
    p = np.asarray(p,np.float64)/scale+np.array([seed*17.3,seed*5.1,seed*9.7]); G = np.random.default_rng(1234+seed); perm = np.tile(G.permutation(256),3); g = G.normal(size=(256,3)); g /= np.linalg.norm(g,axis=1,keepdims=True); out, amp = np.zeros(len(p)), 1.0
    for _ in range(octaves):
        i = np.floor(p).astype(np.int64); f = p-i; i &= 255; w = f*f*f*(f*(f*6-15)+10); acc = np.zeros(len(p))
        for x in (0,1):
            for y in (0,1):
                for z in (0,1): h = perm[perm[perm[i[:,0]+x]+i[:,1]+y]+i[:,2]+z]; acc += (g[h]*(f-[x,y,z])).sum(1)*np.where(x,w[:,0],1-w[:,0])*np.where(y,w[:,1],1-w[:,1])*np.where(z,w[:,2],1-w[:,2])
        out += acc*amp; amp *= 0.5; p = p*2.1+3.7
    return out.astype(np.float32)
def walk(rng, n, sig, rho):
    """平滑随机游走：一阶自回归，给弯曲与粗细用"""
    x = np.zeros(n); v = rng.normal(0,sig)
    for i in range(1,n): v = rho*v+rng.normal(0,sig)*math.sqrt(1-rho*rho); x[i] = x[i-1]+v
    return x
def tube(path, rad, flat=None, m=14, T=None):
    """沿曲线扫掠，平行移动标架；半径收到零时自然闭合，端部没有单独的盖子。T 可给定切向（抽稀后的路径间距不匀，差分不准）"""
    T = np.gradient(path, axis=0) if T is None else T.copy(); T /= np.linalg.norm(T,axis=1,keepdims=True); r = np.cross(T[0],[0.3,0.9,0.2]); r /= np.linalg.norm(r); V = []; a = np.linspace(0,2*math.pi,m,endpoint=False)
    for i in range(len(path)):
        r = r-T[i]*r.dot(T[i]); r /= np.linalg.norm(r); s = np.cross(T[i],r); w = np.ones(m) if flat is None else 1+flat[i]*np.cos(a-flat[-1]); V.append(path[i]+rad[i]*w[:,None]*(np.cos(a)[:,None]*r+np.sin(a)[:,None]*s))
    n = len(path); F = [(i*m+j,i*m+(j+1)%m,(i+1)*m+(j+1)%m,(i+1)*m+j) for i in range(n-1) for j in range(m)]; V = np.concatenate(V+[path[:1],path[-1:]]); k = n*m
    F += [(k,(j+1)%m,j) for j in range(m)]+[(k+1,(n-1)*m+j,(n-1)*m+(j+1)%m) for j in range(m)]; return V, F

def thin(P, rad, tol, w=1):
    """路径抽稀：反复在线性插值误差最大处补一环，弯处、鼓泡和端头自然分到更多环"""
    Q = np.c_[P,rad*1.5]; n = len(Q); I = [0,n-1]
    while len(I)<n:
        e = np.linalg.norm(Q-np.stack([np.interp(np.arange(n),I,Q[I,k]) for k in range(4)],1),axis=1)*w; k = int(e.argmax())
        if e[k]<tol: break
        I = sorted(I+[k])
    return I
def cage(paths, body, m, tris):
    """触手件的中模：直接用扫掠管（每根 m 边、按曲率分环），不从体素网格减面——同样面数下轮廓没有折角、布线顺着触手走。半径补到与圆面积相当"""
    tol = 1.5e-5; n0 = sum(len(f)-2 for f in body[1]); paths = [(P,np.r_[np.convolve(np.pad(r[:-8],3,'edge'),np.ones(7)/7,'valid'),r[-8:]]) for P,r in paths]; W = lambda n: np.r_[np.linspace(0.35,1,n-8),np.full(8,4.0)]      # 半径的细碎起伏归法线贴图，不占环数；藏在丛里的根部让面给外露的端头
    while True:
        idx = [thin(P,r,tol,W(len(P))) for P,r in paths]; n = n0+sum((len(i)-1)*2*m+2*m for i in idx)
        if n<=tris: break
        tol *= 1.08
    V, F, off = [body[0]], list(body[1]), len(body[0])
    for (P,r),i in zip(paths,idx): v, f = tube(P[i], r[i]*(1+0.5*(1-math.cos(math.pi/m))), None, m, np.gradient(P,axis=0)[i]); V.append(v); F += [tuple(k+off for k in q) for q in f]; off += len(v)
    print('中模 触手平均环数', round(np.mean([len(i) for i in idx]),1), f'误差 {tol*1000:.3f} mm', flush=True); return np.concatenate(V), F

def anemone(a):
    """奶嘴海葵 Entacmaea quadricolor：148 根触手，长短粗细弯曲各异，端部鼓成泡、再收出小尖"""
    rng = np.random.default_rng(11); V, F, TAG, off, paths = [], [], [], 0, []; gold = math.pi*(3-math.sqrt(5)); N = 148; R = 0.024
    def put(v, f, tag):
        nonlocal off; V.append(v); F.extend([tuple(i+off for i in q) for q in f]); TAG.append(tag); off += len(v)
    disc = lambda q: 0.034+0.010*(1-(q/R)**2)*0.35-0.007*math.exp(-(q/0.006)**2)+0.004*ssv(q/R)                                   # 口盘：中央口锥下凹、外缘翻起
    prof = [(0.0,0.0),(0.016,0.0),(0.0185,0.0008),(0.0165,0.006),(0.0150,0.013),(0.0165,0.022),(0.0215,0.029),(R*1.06,0.0345),(R*0.95,disc(R*0.95)+0.001)]+[(R*t,disc(R*t)) for t in (0.8,0.6,0.42,0.28,0.16,0.07,0.0)]
    pk = np.array(prof); uu = np.linspace(0,len(pk)-1,90); pk = np.stack([np.interp(uu,np.arange(len(pk)),pk[:,k]) for k in (0,1)],1); pk[2:-2] = sum(np.roll(pk,k,0) for k in (-2,-1,0,1,2))[2:-2]/5; prof = pk.tolist()
    m = 120; wob = walk(rng,m,0.014,0.8); wob -= np.linspace(0,wob[-1],m); v = []; fold = noise3(np.array([(q*math.cos(t)*0.6,q*math.sin(t)*0.6,z*2.2) for q,z in prof for t in np.linspace(0,2*math.pi,m,endpoint=False)]),0.004,3,21).reshape(len(prof),m)   # 体柱收缩的横向皱褶
    for i,(r,z) in enumerate(prof):
        for j in range(m): t = 2*math.pi*j/m; q = r*(1+wob[j]*(1.2 if z<0.03 else 0.7)+0.10*fold[i,j]*(z<0.032)); v.append((q*math.cos(t),q*math.sin(t),z))
    put(np.array(v), [((i-1)*m+j,(i-1)*m+(j+1)%m,i*m+(j+1)%m,i*m+j) for i in range(1,len(prof)) for j in range(m)], np.zeros((len(v),3)))
    v = np.array(v).reshape(len(prof),m,3)[:,::3]; I = thin(np.c_[pk,np.zeros(len(pk))],pk[:,0]*0,0.00022); m3 = m//3; body = v[I].reshape(-1,3), [((i-1)*m3+j,(i-1)*m3+(j+1)%m3,i*m3+(j+1)%m3,i*m3+j) for i in range(1,len(I)) for j in range(m3)]
    for k in range(N):
        q = R*math.sqrt(0.10+0.90*(k+0.5)/N)*rng.uniform(0.96,1.04); th = k*gold+rng.normal(0,0.10); e = np.array([math.cos(th),math.sin(th),0]); s = q/R
        L = rng.uniform(0.034,0.062)*(0.78+0.40*s)*(0.62 if rng.random()<0.14 else 1); r0 = rng.uniform(0.0019,0.0030)*(0.85+0.2*s); n = 40; h = L/(n-1); p = e*q+np.array([0,0,disc(min(q,R*0.95))-0.002])
        d = e*(0.12+0.85*s**1.6)+np.array([0,0,1.15-0.55*s])+rng.normal(0,0.16,3); d /= np.linalg.norm(d); c1, c2 = walk(rng,n,0.052,0.90), walk(rng,n,0.052,0.90); P = [p]; sag = rng.uniform(-0.02,0.060)*s*0.65
        x = np.cross(d,[0.2,0.1,1]); x /= np.linalg.norm(x); y = np.cross(d,x); cur = rng.normal(0,0.030,2)                                         # 水流：整缸同一方向的轻微偏倒，各根响应不同
        for i in range(1,n):
            g = d+x*(c1[i]-c1[i-1]+cur[0])+y*(c2[i]-c2[i-1]+cur[1])+np.array([0.016,-0.006,-sag])*(i/n); g /= np.linalg.norm(g); d = g; p = p+d*h; P.append(p)
        P = np.array(P); t = np.linspace(0,1,n); bulb = rng.uniform(0.10,0.62)*(0 if rng.random()<0.18 else 1); bc, bw = rng.uniform(0.80,0.88), rng.uniform(0.08,0.13); rad = r0*(1.12-0.42*t**1.1+bulb*np.exp(-((t-bc)/bw)**2))*(1+0.05*walk(rng,n,0.35,0.6).clip(-2,2)); re = float(np.interp(0.93,t,rad)); cut = 1-1.15*re/L; k = np.searchsorted(t,cut); P, rad, t = P[:k], rad[:k], t[:k]      # 端头按本处半径收成椭圆面：与泡身同一条轮廓线，不另接球帽
        d = P[-1]-P[-2]; d /= np.linalg.norm(d); r1 = rad[-1]; nip = rng.uniform(0.0,0.16); ph = np.linspace(0,math.pi/2,9)[1:]; P = np.concatenate([P,P[-1]+np.sin(ph)[:,None]*d*r1*1.25+(ph>1.2)[:,None]*d*r1*nip]); rad = np.concatenate([rad,np.maximum(np.cos(ph)*r1,0.02*r1)]); rad[0] *= 1.25
        t2 = np.concatenate([t,np.ones(8)]); v, f = tube(P, rad, None, 28); paths.append((P,rad))
        tag = np.concatenate([np.repeat(t2,28),[0,1]]); ring = np.exp(-((tag-(bc-0.02))/0.06)**2)*(bulb>0.05); put(v, f, np.stack([tag, ring, np.full(len(tag),rng.random())],1))
    return np.concatenate(V), F, np.concatenate(TAG), cage(paths, body, 14, a['tris'])
def ssv(t): t = min(max((t-0.75)/0.25,0),1); return t*t*(3-2*t)

def leather(a):
    """皮革珊瑚 Sarcophyton：菌盖由差异生长得到——圆盘外缘的静止长度逐步放大，网格自己皱起来；再加厚、接柄、体素融合"""
    rng = np.random.default_rng(5); R = 0.038; rings = 24; m0 = 6; P, ring = [(0,0)], [0]
    for i in range(1,rings):
        c = m0*i; th = rng.uniform(0,6.28); P += [(R*i/(rings-1)*math.cos(th+2*math.pi*j/c),R*i/(rings-1)*math.sin(th+2*math.pi*j/c)) for j in range(c)]; ring += [i]*c
    P = np.array(P); import mathutils.geometry as mg
    _, _, tri, *_ = mg.delaunay_2d_cdt([mu.Vector(p) for p in P], [], [], 0, 1e-9); tri = np.array([t for t in tri]); E = np.unique(np.sort(np.concatenate([tri[:,[0,1]],tri[:,[1,2]],tri[:,[2,0]]]),1),axis=0)
    s = np.linalg.norm(P,axis=1)/R; P = P*(1+0.30*s*noise3(np.c_[P*0.9,np.zeros(len(P))],R*0.8,2,14).clip(-0.5,0.5))[:,None]      # 先按圆盘连三角形，再让轮廓不规则
    # 弯曲约束：共边三角形的两个对顶点
    ed = {}
    for t in tri:
        for k in range(3): ed.setdefault(tuple(sorted((t[k],t[(k+1)%3]))),[]).append(t[(k+2)%3])
    H = np.array([v for v in ed.values() if len(v)==2]); X = np.concatenate([P,np.zeros((len(P),1))],1); X[:,2] = 0.10*R*(1-s**2)*-1+R*0.05*noise3(np.c_[P,np.zeros(len(P))],R*0.7,2,3)
    L0, M0 = np.linalg.norm(P[E[:,0]]-P[E[:,1]],axis=1), np.linalg.norm(P[H[:,0]]-P[H[:,1]],axis=1); se, sh = s[E].mean(1), s[H].mean(1); patch = 0.75+0.5*np.clip(0.5+noise3(np.c_[P*1.0,np.full(len(P),0.3)],R*0.9,2,8),0,1); pe, ph = patch[E].mean(1), patch[H].mean(1)
    deg = np.maximum(np.bincount(np.concatenate([E.ravel(),H.ravel()]),minlength=len(P)),1)[:,None]; IT = 2400
    for it in range(IT):
        g = min(1,it/(IT*0.7)); D = np.zeros_like(X)
        for (Q,l0,sm,pp,k) in ((E,L0,se,pe,1.0),(H,M0,sh,ph,0.42)):
            l = l0*(1+g*1.15*pp*np.clip((sm-0.30)/0.70,0,1)**1.8); d = X[Q[:,1]]-X[Q[:,0]]; n = np.linalg.norm(d,axis=1)+1e-12; c = (0.5*k*(n-l)/n)[:,None]*d
            for ax in range(3): D[:,ax] += np.bincount(Q[:,0],c[:,ax],len(X))-np.bincount(Q[:,1],c[:,ax],len(X))
        X += 1.6*D/deg; X[:,2] -= 5.0e-6*s**2; X[s<0.16] *= (1,1,0.98)
        if it%25==0: X += rng.normal(0,3e-5,X.shape)
        if it%20==0 and it>IT*0.2:                                                                                  # 自碰：非邻接点太近就互推，褶边不穿插
            G = {}; cell = 0.0075
            for i,k in enumerate(map(tuple,np.floor(X/cell).astype(int))): G.setdefault(k,[]).append(i)
            for k,I in G.items():
                if len(I)<2: continue
                I = np.array(I); d = X[I][:,None]-X[I][None]; n = np.linalg.norm(d,axis=2); far = np.linalg.norm(P[I][:,None]-P[I][None],axis=2)> 0.014; w = np.where(far&(n<0.0070),(0.0070-n)/np.maximum(n,1e-6),0); X[I] += 0.25*(d*w[...,None]).sum(1)
    cap = B.new_obj('capsim', np.concatenate([X],0), [tuple(t) for t in tri]); cap.data.attributes.new('uv0','FLOAT_VECTOR','POINT').data.foreach_set('vector',np.c_[P,s].astype(np.float32).ravel()); B.only(cap); md = cap.modifiers.new('s','SUBSURF'); md.levels = 2; md.subdivision_type = 'CATMULL_CLARK'; bpy.ops.object.modifier_apply(modifier='s'); B.triangulate(cap)      # 模拟用粗网格决定褶皱尺度，细分后再加厚
    X = B.verts(cap.data).astype(np.float64); tri = np.array([tuple(q.vertices) for q in cap.data.polygons]); q = np.empty(len(X)*3,np.float32); cap.data.attributes['uv0'].data.foreach_get('vector',q); q = q.reshape(-1,3); P, s = q[:,:2].astype(np.float64), np.clip(q[:,2],0,1).astype(np.float64)
    bm = {}; [bm.__setitem__(k,bm.get(k,0)+1) for t in tri for k in (tuple(sorted((t[0],t[1]))),tuple(sorted((t[1],t[2]))),tuple(sorted((t[2],t[0]))))]; edge = np.unique([k for k,v in bm.items() if v==1]); bpy.data.objects.remove(cap)
    th = 0.0046*(1-0.45*np.clip((s-0.7)/0.3,0,1)); ob = B.new_obj('cap', X, [tuple(t) for t in tri]); ob.vertex_groups.new(name='t').add
    n = B.normals(ob.data); n *= np.sign(n[0,2]) or 1; b = edge; ang = np.arctan2(P[b,1],P[b,0]); b = b[np.argsort(ang)]; N0 = len(P); m = len(b)
    up, dn = X+n*(th*0.5)[:,None], X-n*(th*0.5)[:,None]; mid = X[b]+(X[b]-X[b].mean(0))*0.0; out = X[b]-X[np.array([np.argmin(np.linalg.norm(P-P[i]*0.95,axis=1)) for i in b])]; out /= np.linalg.norm(out,axis=1,keepdims=True)+1e-9; rim = X[b]+out*0.0012
    V = np.concatenate([up,dn,rim]); F = [tuple(t) for t in tri]+[(t[0]+N0,t[2]+N0,t[1]+N0) for t in tri]; o2 = 2*N0
    for j in range(m): k = (j+1)%m; F += [(b[j],o2+j,o2+k,b[k]),(b[j]+N0,b[k]+N0,o2+k,o2+j)]
    bpy.data.objects.remove(ob); i0 = int(np.argmin(s)); tag = np.concatenate([np.stack([s,np.ones_like(s),np.zeros_like(s)],1),np.stack([s,np.zeros_like(s),np.zeros_like(s)],1),np.stack([np.ones(m),np.full(m,0.6),np.zeros(m)],1)]); z0 = X[:,2].min()
    # 柄：不规则截面、带纵向皱褶的低频起伏（噪声），根部外扩
    mm, nn = 64, 26; top = X[i0]; H0 = 0.052; pts = []; ax1, ax2 = walk(rng,nn,0.0006,0.85), walk(rng,nn,0.0006,0.85); ax1, ax2 = [np.convolve(np.pad(x,3,'edge'),np.ones(7)/7,'valid') for x in (ax1,ax2)]; rib = noise3(np.array([(0.7*math.cos(t),0.7*math.sin(t),0.18*i/nn) for i in range(nn) for t in np.linspace(0,2*math.pi,mm,endpoint=False)]),0.35,3,6).reshape(nn,mm)
    for i in range(nn):
        t = i/(nn-1); z = top[2]-H0*(1-t)+0.001*t; r = 0.0125+0.006*(1-t)**3+0.007*max(0,(t-0.72)/0.28)**2
        for j in range(mm): th0 = 2*math.pi*j/mm; q = r*(1+0.28*rib[i,j]*(1-0.4*t)); x, y = top[0]+q*math.cos(th0)+ax1[i]-ax1[-1], top[1]+q*math.sin(th0)+ax2[i]-ax2[-1]; lid = X[np.argmin((X[:,0]-x)**2+(X[:,1]-y)**2),2]-0.0006; pts.append((x,y,min(z,lid) if t>0.6 else z))
    k0 = len(V); pts += [(top[0]+ax1[0]-ax1[-1],top[1]+ax2[0]-ax2[-1],top[2]-H0),(top[0],top[1],top[2]-0.0006)]; F += [(k0+i*mm+j,k0+i*mm+(j+1)%mm,k0+(i+1)*mm+(j+1)%mm,k0+(i+1)*mm+j) for i in range(nn-1) for j in range(mm)]+[(k0+nn*mm,k0+(j+1)%mm,k0+j) for j in range(mm)]+[(k0+nn*mm+1,k0+(nn-1)*mm+j,k0+(nn-1)*mm+(j+1)%mm) for j in range(mm)]
    return np.concatenate([V,np.array(pts)]), F, np.concatenate([tag,np.tile([0,0,1.0],(len(pts),1))]), None

def fuse(name, V, F, tag, voxel, smooth):
    """体素重网格融合成单一闭合面，再轻微平滑；tag 按最近点转移"""
    o = B.new_obj(name, V, F); only = B.only; only(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
    md = o.modifiers.new('r','REMESH'); md.mode = 'VOXEL'; md.voxel_size = voxel; md.adaptivity = 0; bpy.ops.object.modifier_apply(modifier='r'); B.triangulate(o); v, e = B.verts(o.data), B.edges(o.data); B.set_verts(o.data, B.lap_smooth(v,e,smooth,0.5)); B.smooth_shade(o.data)
    kd = mu.kdtree.KDTree(len(V)); [kd.insert(p,i) for i,p in enumerate(V)]; kd.balance(); v = B.verts(o.data); near = [kd.find_n(p,3) for p in v]; t = np.array([np.average([tag[i] for _,i,_ in q],axis=0,weights=[1/(d+1e-5) for _,_,d in q]) for q in near])
    t = B.lap_smooth(t,B.edges(o.data),3); o['z0'] = float(v[:,2].min()); v[:,2] -= v[:,2].min(); B.set_verts(o.data, v); return o, t.astype(np.float32)

def skin(o, name, t, seed):
    """皮肤微起伏：只进高模。海葵是细密刺胞丘，皮革是革质颗粒"""
    v, n = B.verts(o.data), B.normals(o.data); fine = noise3(v, 0.00055 if 'anem' in name else 0.0008, 2, seed); mid = noise3(v, 0.004, 3, seed+1); amp = 0.00012 if 'anem' in name else 0.00012
    B.set_verts(o.data, v+n*((fine*amp+mid*amp*1.6)[:,None])); return fine, mid

if __name__=='__main__':
    want = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
    for name, make, vox, sm in (('coral_anemone',anemone,0.00036,4),('coral_leather',leather,0.00042,5)):
        if want and name not in want: continue
        t0 = time.time(); a = MAN[name]; B.reset(); V, F, tag, low = make(a); hi, t = fuse(name, V, F, tag, vox, sm); hi.name = 'hi'; print(name, '高模', len(hi.data.polygons), f'{time.time()-t0:.0f}s', flush=True)
        if low: v, f = low; low = B.new_obj('low', v-[0,0,hi['z0']], f); B.only(low); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=1e-6); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT'); B.triangulate(low); B.smooth_shade(low.data)
        else: low = B.decimate(hi,'low',a['tris'])
        B.only(low); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(72), island_margin=0.0015, rotate_method='AXIS_ALIGNED'); bpy.ops.object.mode_set(mode='OBJECT'); t1 = time.time(); prep.repack(low, bool(a.get('fringe'))); print(f'重排 UV {time.time()-t1:.0f}s')
        fine, mid = skin(hi, name, t, 3); hi.data.uv_layers.new(name='uv'); v = B.verts(hi.data); dims = v.max(0)-v.min(0)
        B.put_attr(hi.data,'rel',np.clip(B.relief(hi.data,prep.radii(a)),-1,1)); B.put_attr(hi.data,'var',np.clip(np.stack([mid*2,noise3(v,0.02,2,9)*2,fine*2],1),-1,1)); B.put_attr(hi.data,'tag',t*2-1)
        use = prep.hi_material(hi, a, [float(max(dims))]*3)
        if a.get('polyps'): prep.join_polyps(hi, a)
        meta = prep.bake_all(name, hi, low, a, use); n = prep.finish(name, low, a.get('fringe')); print('PREP', name, meta, 'lod', n, f'{time.time()-t0:.0f}s', flush=True)
