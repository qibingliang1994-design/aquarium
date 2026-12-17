"""用倾斜节理、层间剥落和溶蚀体场雕出轮廓。坐标 y 向上，+z 为正面。"""
import numpy as np
import trimesh
from scipy import ndimage as nd
from skimage.measure import marching_cubes
from fast_simplification import simplify

# 模型尺寸，以缸内单位记，入库时换算成米
SIZES = {
    'seiryu': [(.91,1.19,.62),(.74,.88,.49),(.66,.73,.53),(.77,.38,.46),(.59,.29,.39)],
    'moss': [(.75,1.27,.64),(.61,1.04,.52),(.68,.84,.49),(.55,.67,.47)],
    'slate': [(.71,.25,.45),(.59,.18,.39),(.47,.22,.35)],
    'taihu': [(.71,1.14,.45),(.69,.94,.43)]
}

def unit(a):
    return a/np.maximum(1e-10,np.linalg.norm(a,axis=-1,keepdims=True))

def lower(mesh,n):
    if len(mesh.faces)<=n: return mesh.copy()
    v,f=simplify(mesh.vertices,mesh.faces,target_count=n)
    return trimesh.Trimesh(v,f,process=False)

def soften(a,b,r):
    return np.minimum(a,b)-np.maximum(r-np.abs(a-b),0)**2/(4*r)

def carve(kind,i,seed):
    rng=np.random.default_rng(seed)
    n=158 if kind!='rubble' else 72
    def noise(freq):
        return nd.zoom(rng.normal(size=(freq,)*3).astype('f'),n/freq,order=1)
    a=np.linspace(-1.55,1.55,n,dtype='f')
    x,y,z=np.meshgrid(a,a,a,indexing='ij',sparse=True)
    warp=noise(8)*.067+noise(19)*.029+noise(41)*.013
    if kind=='taihu':
        # 偏斜双峰，大小洞沿深度有不同的扭转与喇叭口
        X=x+warp-.13*np.sin(4*y+i)
        Y=y+.061*noise(9)
        d=10.
        for cx,cy,rx,ry,rz in [(-.18,-.67,.79,.36,.84),(.22,.31,.56,.66,.69),
                                (-.36,.17,.49,.55,.73),(-.15,.73,.42,.29,.6),
                                ((-1)**i*.65,-.32,.34,.34,.47)]:
            q=((X-cx)/rx)**2+((Y-cy)/ry)**2+(z/rz)**2
            d=soften(d,(np.sqrt(q)-1)*min(rx,ry),.165)
        holes=[(-.29,.17,.265,.213),(.32,.54,.15,.18),(.29,-.34,.22,.145),(-.61,-.51,.122,.135)]
        if i: holes=[(.2,.19,.31,.24),(-.28,.54,.165,.145),(-.28,-.32,.205,.16),(.48,-.57,.18,.12)]
        for cx,cy,rx,ry in holes:
            h=(np.sqrt(((X-cx+.1*z)/rx)**2+((Y-cy-.08*z)/ry)**2)-1)*min(rx,ry)-z*z*.18
            d=-soften(-d,h,.077)
        for _ in range(50):
            cx,cy,cz=rng.uniform(-.91,.91,3)
            h=np.sqrt((X-cx)**2+(Y-cy)**2+(z-cz)**2)-rng.uniform(.045,.17)
            d=-soften(-d,h,.036)
        d+=noise(39)*.017+noise(86)*.008
    else:
        lean={'seiryu':[.19,.48,-.42,-.17,.24],'moss':[.12,-.18,.21,-.08],
              'slate':[.1,-.2,.04],'rubble':[.21]}[kind][i]
        X=x-lean*y+(1 if kind!='slate' else .52)*warp
        Y=y+.18*z+.1*x+noise(10)*.04
        Z=z+noise(10)*.057
        d=10.
        # 不同走向的劈理面切出斜峰、断台与参差的石趾
        slabs=kind=='slate'
        count= rng.integers(4,7) if slabs else (1 if kind=='rubble' else 5)
        for j in range(count):
            if slabs:
                cx,cy,cz=rng.uniform(-.12,.12),-1+(j+.5)*2/count,rng.uniform(-.1,.1)
                rx,ry,rz=rng.uniform(.72,1),1.09/count,rng.uniform(.75,1)
            elif kind=='rubble':
                cx=cy=cz=0
                rx=ry=rz=.91
            else:
                cx,cz=[(0,-.13),(-.44,.16),(.46,.06),(.1,.47),(-.21,-.53)][j]
                bottom=-rng.uniform(.79,1.02)
                top=.98 if not j else rng.uniform(-.36,.77)
                cy,ry=(bottom+top)/2,(top-bottom)/2
                rx,rz=rng.uniform(.29,.535,2) if j else (.59,.55)
            u,v,w=(X-cx)/rx,(Y-cy)/ry,(Z-cz)/rz
            q=np.maximum(np.maximum(np.abs(u+.16*w),np.abs(w-.12*u)),np.abs(v+rng.uniform(-.33,.33)*u))
            for l,m,k in unit(rng.normal(size=(11,3))):
                q=np.maximum(q,(u*l+v*m+w*k)*rng.uniform(.87,1.19))
            d=soften(d,(q-1)*min(rx,ry,rz),.025)
        if kind in ('seiryu','moss'):
            for _ in range(6):
                line=X+rng.uniform(-.45,.45)*z+rng.uniform(-.12,.12)*Y+rng.uniform(-.75,.75)
                d+=np.maximum(.0,rng.uniform(.04,.13)-np.abs(line)*rng.uniform(1.3,3.7))
            for _ in range(3):
                line=Y+rng.uniform(-.44,.44)*X+rng.uniform(-.8,.8)
                d+=np.maximum(.0,.081-np.abs(line)*2.7)
        d+=noise(28)*.019+noise(71)*.008
    d=nd.gaussian_filter(d.astype('f'),.83)
    d[[0,-1],:,:]=d[:,[0,-1],:]=d[:,:,[0,-1]]=1
    v,f,_,_=marching_cubes(d,0,allow_degenerate=False)
    mesh=trimesh.Trimesh(v,f,process=False)
    labels=trimesh.graph.connected_component_labels(mesh.edges,node_count=len(v))
    mesh.update_faces(labels[f[:,0]]==np.bincount(labels).argmax())
    mesh.remove_unreferenced_vertices()
    if mesh.volume<0: mesh.invert()
    return mesh

def shape(name):
    kind=name.split('_')[1]
    seed=list(SIZES.keys()).index(kind)*19 if kind in SIZES else 101
    rng=np.random.default_rng(seed)
    parts=[]
    for j in range({'river':8,'rubble':6}.get(kind,1)):
        if kind=='river':
            m=trimesh.creation.icosphere(subdivisions=5)
            p=m.vertices
            p[:]*=(1+.06*np.sin(p@rng.normal(size=(3,4))*2.1).sum(1))[:,None]
            p[:]=np.sign(p)*abs(p)**.91
            size=rng.uniform([.09,.047,.072],[.165,.097,.134])
        elif kind=='rubble':
            m=carve(kind,0,224+j)
            size=rng.uniform([.077,.044,.063],[.137,.119,.125])
        else:
            i=int(name[-1])-1
            m=carve(kind,i,seed+i+17)
            size=SIZES[kind][i]
        m.vertices[:]=(m.vertices-m.bounds[0])/m.extents*size
        m.vertices[:,[0,2]]-=m.extents[[0,2]]/2
        if kind in ('river','rubble'):
            # 两端疏、中段密，错开前后排，成组放在水道弯处。
            river=[(-.28,.018),(-.16,-.106),(-.114,.076),(-.014,-.038),
                   (.023,.125),(.137,-.098),(.174,.035),(.324,.097)]
            rubble=[(-.213,-.063),(-.128,.066),(-.043,-.046),(.032,.09),(.119,-.024),(.231,-.127)]
            m.apply_transform(trimesh.transformations.rotation_matrix(j*2.4,[0,1,0]))
            m.vertices[:,[0,2]]+=(river if kind=='river' else rubble)[j]
        parts.append(m)
    return parts
