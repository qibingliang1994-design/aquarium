"""中模和 LOD 分别展开，按面积分配同一张图集，接缝复制原网格法线。"""
import json
import numpy as np
import trimesh, xatlas
from scipy.spatial import cKDTree
from fetch import TMP, OUT, MODELS
from sculpt import shape, lower, unit

def normals(m):
    n=np.zeros_like(m.vertices)
    for i in range(3):
        np.add.at(n,m.faces[:,i],m.face_normals*m.face_angles[:,i,None])
    return unit(n)

def occlusion(m,n):
    # 两个尺度上的局部凹陷；大尺度与扫描 AO 互补
    p=m.vertices
    tree=cKDTree(p)
    out=0
    for k in (12,92):
        ix=tree.query(p,k=k)[1][:,1:]
        out+=np.einsum('ij,ij->i',unit(p[ix]-p[:,None]).mean(1),n)
    return np.clip(.985-np.maximum(0,out)*.64,.31,1)

def atlas(parts):
    a=xatlas.Atlas()
    for i,m in enumerate(parts):
        a.add_mesh(np.asarray(m.vertices*(.31 if i else 1),dtype='f'),m.faces)
    p=xatlas.PackOptions()
    p.resolution=2048
    p.padding=5
    c=xatlas.ChartOptions()
    c.max_iterations=1
    a.generate(c,p)
    for i in range(len(parts)):
        yield a[i]

def bake_geometry(name):
    if name=='prop_bridge':
        from bridge import bridge
        parts=[bridge()]
    else:
        parts=shape(name)
    meshes=[]
    for limit in (85600,8700):
        if name=='prop_bridge' and meshes:
            m=bridge(lod=True)
        else:
            m=trimesh.util.concatenate([lower(m,limit//len(parts)) for m in parts])
        if meshes:
            m.vertices[:]=(m.vertices-m.bounds[0])/m.extents*meshes[0].extents+meshes[0].bounds[0]
        m.vertices[:,1]-=m.bounds[0,1]
        meshes.append(m)
    for i,(m,(mapping,f,uv)) in enumerate(zip(meshes,atlas(meshes))):
        n=normals(m)
        ao=occlusion(m,n)
        ids=np.zeros(len(m.vertices))
        if len(parts)>1:
            centers=np.array([k.centroid for k in parts])
            ids=cKDTree(centers).query(m.vertices)[1]
        v=np.column_stack((m.vertices,n,ao,ids))[mapping]
        v=np.column_stack((v[:,:6],uv,v[:,6:])).astype('f')
        np.savez(TMP/(name+('_lod' if i else '')+'.npz'),v=v,f=f)

def cleaned(v,f):
    # 减面折叠产生的正反贴合薄片没有体积，成对删除，保留奇数重合面中的一张。
    _,inv=np.unique(v[:,:3],axis=0,return_inverse=True)
    key=np.sort(inv[f],axis=1)
    _,first,count=np.unique(key,axis=0,return_index=True,return_counts=True)
    f=f[np.sort(first[count%2==1])]
    used,idx=np.unique(f,return_inverse=True)
    v=v[used]
    bad=np.linalg.norm(v[:,3:6],axis=1)<.99
    if bad.any():
        v[bad,3:6]=v[~bad,3:6][cKDTree(v[~bad,:3]).query(v[bad,:3])[1]]
    v[:,1]-=v[:,1].min()
    return v,idx.reshape(-1,3).astype('uint32')

def export(name,stem,v,f):
    root=OUT/'models'/name
    root.mkdir(parents=True,exist_ok=True)
    blob=bytearray()
    views=[]
    acc=[]
    def store(a,kind,extra=None):
        views.append(dict(buffer=0,byteOffset=len(blob),byteLength=a.nbytes))
        blob.extend(a.tobytes())
        acc.append(dict(bufferView=len(views)-1,count=len(a),componentType=5126 if kind!='SCALAR' else 5125,
                        type=kind,**(extra or {})))
        return len(views)-1
    pos=v[:,:3]*.26
    attr=dict(POSITION=store(pos,'VEC3',dict(min=pos.min(0).tolist(),max=pos.max(0).tolist())),
              NORMAL=store(v[:,3:6],'VEC3'),TEXCOORD_0=store(v[:,6:8],'VEC2'))
    prim=dict(attributes=attr,indices=store(f.ravel().astype('uint32'),'SCALAR'))
    g=dict(asset=dict(version='2.0'),scene=0,scenes=[dict(nodes=[0])],nodes=[dict(mesh=0,name=name)],
           meshes=[dict(primitives=[prim])],buffers=[dict(uri=stem+'.bin',byteLength=len(blob))],
           bufferViews=views,accessors=acc)
    (root/(stem+'.bin')).write_bytes(blob)
    (root/(stem+'.gltf')).write_text(json.dumps(g),encoding='utf8')

if __name__=='__main__':
    import sys,time
    TMP.mkdir(parents=True,exist_ok=True)
    for name in sys.argv[1:] or list(MODELS):
        if not name.startswith('stone_'): continue
        t=time.time()
        bake_geometry(name)
        print(name,round(time.time()-t,1),flush=True)
