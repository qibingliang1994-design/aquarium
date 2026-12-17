"""碰撞球与苔藓附着点，位置、半径均为米。"""
import json
import numpy as np
import trimesh
from scipy.cluster.vq import kmeans2
from scipy.spatial import cKDTree
from scipy.spatial.distance import cdist
from scipy import ndimage as nd
from fetch import OUT,TMP
from mesh import cleaned

def write(path,data):
    path.write_text(json.dumps(data,ensure_ascii=False,indent=1)+'\n',encoding='utf8',newline='\n')

def cover(pts,holes):
    # 候选球以穿孔的投影轴为半径上限，优先覆盖可选球最少的内壁采样。
    centers=np.unique(np.round(pts/.010),axis=0)*.010
    radii=np.minimum(.077,(cdist(centers[:,:2],holes[:,:2])-holes[:,2]).min(1))
    result=[]
    free=pts
    while len(free)>0 and len(result)<25:
        sample=free[::max(1,len(free)//1500)]
        mat=cdist(sample,centers)<radii
        weights=1/(mat.sum(1)+3)**.88
        pick=(mat.T@weights).argmax()
        c,r=centers[pick],radii[pick]
        result.append([*c,r])
        free=free[np.linalg.norm(free-c,axis=1)>r]
    assert not len(free)
    return np.array(result)

def fit(points,k):
    c,_=kmeans2(points[::4],k,iter=12,minit='++',seed=32)
    for _ in range(3):
        labels=cKDTree(c).query(points)[1]
        for j in range(k):
            p=points[labels==j]
            # 取最远点迭代，压缩离群凸角需要的冗余半径
            for i in range(19):
                q=p[np.sum((p-c[j])**2,axis=1).argmax()]
                c[j]+=(q-c[j])/(i+5)
    d=np.linalg.norm(points[:,None]-c,axis=2)
    labels=d.argmin(1)
    r=np.zeros(len(c))
    np.maximum.at(r,labels,d[np.arange(len(d)),labels])
    return np.column_stack([c,r])

def placement(name):
    data=np.load(TMP/(name+'.npz'))
    v,f=cleaned(data['v'],data['f'])
    p=v[:,:3].astype(float)*.26
    d=OUT/'models'/name
    if 'moss' in name:
        score=v[:,4]+(1-v[:,8])*1.75
        pick=[]
        for i in np.argsort(-score):
            if v[i,4]<.44 or p[i,1]<.022: continue
            if pick and np.min(np.linalg.norm(p[pick]-p[i],axis=1))<.024: continue
            pick.append(i)
            if len(pick)==54: break
        anchors=[dict(position=p[i].round(7).tolist(),normal=v[i,3:6].astype(float).round(6).tolist(),
                      scale=round(float(.68+v[i,4]*.49+(1-v[i,8])*.42),3)) for i in pick]
        write(d/(name+'_anchors.json'),anchors)
    ids=v[:,9].astype(int)
    groups=[]
    for idx in np.unique(ids):
        faces=f[ids[f[:,0]]==idx]
        m=trimesh.Trimesh(p,faces,process=False)
        m.remove_unreferenced_vertices()
        pitch=m.extents.max()/(84 if 'taihu' in name else 40)
        vox=m.voxelized(pitch).fill()
        pts=np.vstack([np.unique(m.vertices,axis=0),vox.points,m.triangles_center])
        holes=[]
        if 'taihu' in name:
            solid=vox.matrix.any(2)
            gaps=nd.binary_fill_holes(solid)&~solid
            distance=nd.distance_transform_edt(gaps)
            labels,n=nd.label(gaps)
            for j in range(1,n+1):
                a,b=nd.maximum_position(distance,labels,j)
                if distance[a,b]<1.75: continue
                center=vox.indices_to_points(np.array([[a,b,0]]))[0]
                holes.append([*center[:2],distance[a,b]*pitch*.234])
            print(name,'洞轴',holes)
        k=25 if len(np.unique(ids))==1 else (3 if 'river' in name else 4)
        spheres=cover(pts,np.asarray(holes)) if holes else fit(pts,k)
        gap=np.min(np.linalg.norm(pts[:,None]-spheres[:,:3],axis=2)-spheres[:,3],axis=1)
        print(name,idx,'未覆盖采样',int((gap>1e-7).sum()),'最大距离 mm',round(gap.max()*1000,2))
        assert gap.max()<1e-6
        groups.extend(dict(center=row[:3].round(7).tolist(),radius=round(row[3]+.00001,7)) for row in spheres if row[3]>0)
    write(d/(name+'_spheres.json'),groups)

if __name__=='__main__':
    import sys
    for name in sys.argv[1:]: placement(name)
