"""样板鱼局部重拓扑。坐标为全长单位，X 朝吻，Z 朝上。"""
import numpy as np


def unit(v):
    return v/np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-10)


def mouth(name, p, n, u, v, bx, by, aw, ah, add, quads):
    # 将原来汇聚在吻尖的环打开，翻唇后向里收成盲腔。下颌权重沿两颊衰减。
    width, rise, depth = {'cardinal':(.014,.003,.026), 'clown':(.022,-.002,.041),
                          'angelfish':(.012,.001,.025)}[name]
    ring = 7
    yz = p[ring,:,1:]
    y,z = unit((yz-yz.mean(0))/np.ptp(yz,axis=0)).T
    y[-1],z[-1] = y[0],z[0]
    def loop(x, w, h):
        return np.stack([x-width*.45*y*y, y*w*width, rise+z*h*width], -1)
    p[0] = loop(.5, 1, .095)
    p[1] = loop(.502, 1.06, .25)
    p[2] = loop(.500, 1.13, .46)
    for i in range(3,ring):
        t = (i-2)/(ring-2)
        p[i] = (1-t)*p[2]+t*p[ring]
    p[:ring+1,-1] = p[:ring+1,0]
    a = np.stack([loop(.5-depth,0,0),loop(.5-depth*.85,.58,.25),
                  loop(.5-depth*.4,.77,.17),loop(.497,.9,.09),p[0]])
    surface = np.concatenate([a[:-1],p[:ring+1]])
    tangent = np.roll(surface[:,:-1],-1,1)-np.roll(surface[:,:-1],1,1)
    normal = unit(np.cross(np.gradient(surface[:,:-1],axis=0),tangent))
    if np.mean((normal[-1]*n[ring,:-1]).sum(-1))<0: normal *= -1
    normal[0] = [1,0,0]
    normal = np.concatenate([normal,normal[:,:1]],axis=1)
    n[:ring] = normal[4:-1]
    jaw = np.zeros_like(u)
    jaw[:ring+1] = np.clip(.5-z*2,0,1)*np.linspace(1,0,ring+1)[:,None]
    det = np.zeros((*a.shape[:2],4))
    det[...,2] = np.array([-1,-1,-1,-.8,1])[:,None]
    det[...,3] = np.linspace(0,1,len(a))[:,None]*jaw[0]
    uv = np.stack([(u[0]+bx)/aw,(v[0]+by)/ah],-1)
    add(a.reshape(-1,3),normal[:5].reshape(-1,3),np.tile(uv,(5,1)),[0]*3,[0]*3,
        det.reshape(-1,4),[0]*3,quads(5,len(y)))
    return jaw


def opercula(c, p, n, u, v, bx, by, aw, ah, add, quads):
    # 从各自鳃缘往前取一片带原 UV 的颊面，形成可动悬边。
    x, z = np.array(c['gillEdge']).T
    dist = p[...,0]-np.interp(p[...,2],z,x)
    h = np.clip((p[...,2]-z[0])/(z[-1]-z[0]),0,1)
    edge = np.sin(np.pi*h)**.6*np.clip((np.abs(n[...,1])-.25)*2,0,1)
    span = (c['gill'][0]-c['gill'][1])*.68
    w = np.clip(1-dist/span,0,1)**1.7*edge
    active = (dist>=0)&(dist<span)&(edge>.01)
    keep = active[1:,1:]&active[:-1,1:]&active[1:,:-1]&active[:-1,:-1]
    # 在最靠尾的一格以内减薄，但不把盖缘焊回基面。
    back = np.clip((.009-dist)/.009,0,1)
    lift = w*(.005-.002*back)-.0003
    shell = p+n*lift[...,None]
    det = np.stack([w,back*.35,np.ones_like(w),0*w],-1)
    uv = np.stack([(u+bx)/aw,(v+by)/ah],-1)
    add(shell.reshape(-1,3),n.reshape(-1,3),uv.reshape(-1,2),[0]*3,[0]*3,
        det.reshape(-1,4),[0]*3,quads(*w.shape,keep))


def pad(p, n, pivot):
    # 直接抬起连续的体侧网格，鳍基和周边皮肤共用贴图与法线，避免独立球壳的接缝。
    dx,dy,dz = (p-pivot).transpose(2,0,1)
    q = (dx/.032)**2 + (dy/.024)**2 + ((dz-.45*dx)/.019)**2
    weight = np.clip(1-q,0,1)**2
    p += n*(.004*weight[...,None])
    normal = unit(np.cross(np.gradient(p,axis=0),np.gradient(p,axis=1)))
    normal *= np.sign((normal*n).sum(-1,keepdims=True))
    n[weight>0] = normal[weight>0]
