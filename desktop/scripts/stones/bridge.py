"""石拱桥。逐块包圆、磨边，再映到券拱、填腹、踏步与栏板。"""
import numpy as np
import trimesh
from sculpt import unit
from fetch import OUT
from place import write

def bridge(lod=False):
    rng=np.random.default_rng(291)
    parts=[]
    def block(size,center,bevel=.005,warp=None):
        half=np.array(size)*.5
        r=min(bevel,half.min()*.68)
        coords=[]
        for h in half:
            coords.append([-h,0,h] if lod else [-h,-h+.48*r,-h+r,0,h-r,h-.48*r,h])
        pts=[]
        faces=[]
        for i in range(3):
            j,k=(i+1)%3,(i+2)%3
            for side in (-1,1):
                base=len(pts)
                for a,x in enumerate(coords[j]):
                    for b,y in enumerate(coords[k]):
                        p=[0.,0.,0.]
                        p[i],p[j],p[k]=side*half[i],x,y
                        pts.append(p)
                        if a*b:
                            stride=len(coords[k])
                            t=base+stride*a+b
                            for tri in ([t-stride-1,t-1,t],[t-stride-1,t,t-stride]):
                                faces.append(tri[::side])
        m=trimesh.Trimesh(pts,faces)
        p=m.vertices.copy()
        q=np.clip(p,-half+r,half-r)
        outward=unit(p-q)
        p=q+outward*(r+rng.uniform(-.18,.04,(len(p),1))*r)
        p+=center
        if warp: p=np.column_stack(warp(*p.T))
        m.vertices=p
        if m.volume<0: m.invert()
        parts.append(m)

    # 椭圆券石的净空，矢高 .515，起拱处有短直脚
    span=.342
    for i in range(17):
        step=np.pi/17
        def arch(a,r,z):
            t=(i+.5)*step+a/.448
            return (span+r)*np.cos(t),.055+(.46+r)*np.sin(t),z
        block((step*.448-.0016,.088,.403),(0,.044,0),.004,arch)
    def deck(x):
        return .67-.48*(np.abs(x)/.70)**1.62
    def fill(x,y,z):
        low=.052+.546*np.sqrt(np.maximum(0,1-(x/.428)**2))
        return x,low+(deck(x)-low)*y/.18,z
    for s in (-1,1):
        block((.091,.06,.40),(s*.387,.03,0))
        for i in range(5):
            x=s*(i+.5)*.0856
            block((.085,.18,.37),(x,.09,0),.003,fill)
        for row in range(4):
            cuts=[.427,.55,.699] if row%2 else [.427,.513,.62,.699]
            for a,b in zip(cuts,cuts[1:]):
                block((b-a-.001,.093,.374),(s*(a+b)/2,.0475+.095*row,0),.005,
                      lambda x,y,z:(x,y*deck(x)/.38,z))
    # 压顶条石与内凹栏板，分段柱础、柱帽和小宝珠
    def slope(x,y,z): return x,y+deck(x),z
    for i in range(20):
        block((.069,.039,.426),(-.665+.07*i,.018,0),.004,slope)
    for s in (-1,1):
        z=s*.185
        for x in np.linspace(-.665,.665,7):
            for w,cy,h in [(.067,.05,.036),(.046,.122,.141),(.059,.194,.017),(.049,.208,.012)]:
                block((w,h,w),(x,deck(x)+cy,z),.0035)
            bead=trimesh.creation.icosphere(subdivisions=0 if lod else 2,radius=.021)
            bead.apply_translation([x,deck(x)+.225,z])
            parts.append(bead)
        for x in np.linspace(-.665,.665,7)[:-1]+.665/6:
            for w,cy,h,depth in [(.213,.052,.028,.042),(.205,.097,.078,.023),
                                 (.212,.145,.024,.045),(.144,.099,.045,.029)]:
                block((w,h,depth),(x,cy,z),.003,slope)
    m=trimesh.util.concatenate(parts)
    m.vertices[:,1]-=m.bounds[0,1]
    return m

def passage():
    # 与鱼群 Passage 的 c/n/w/h/len 对应，w/h 为全宽、全高，len 为半长
    out=OUT/'models/prop_bridge'
    write(out/'prop_bridge_passage.json',dict(c=[0,.065,0],n=[0,0,1],w=.143,h=.1222,len=.058,
          centerline=[[0,.065,-.058],[0,.065,.058]],ellipseRadii=[.0715,.0611]))
