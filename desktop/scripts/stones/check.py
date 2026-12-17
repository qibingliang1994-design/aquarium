"""从成品核查所有像素（包括 UV 扩边）、几何、避障和附着点。"""
import json,sys
import cv2
from PIL import Image,JpegImagePlugin
import numpy as np
from scipy.spatial import cKDTree
from fetch import MODELS,SURFACES,OUT
from review import read

def opening(name,root,v,f):
    # 正投影到 XY，覆盖整条 Z 轴，0.125 mm / 像素。
    scale=8000
    xy=np.rint((v[:,:2]+[.2,0])*scale).astype('int32')
    mask=np.zeros((2600,3200),'uint8')
    for tri in xy[f]: cv2.fillConvexPoly(mask,tri,1)
    if name=='prop_bridge':
        p=json.loads((root/'prop_bridge_passage.json').read_text())
        y,x=np.nonzero(mask)
        a,b=p['ellipseRadii']
        dist=((x/scale-.2)/a)**2+((y/scale-p['c'][1])/b)**2
        clear=np.flatnonzero(mask[:,1600])[0]/scale/.26
        assert clear>=.45 and dist.min()>1 and np.max(abs(v[:,2]))<=p['len'],(clear,dist.min())
        print('桥洞中心净高',round(clear,4),'单位')
    else:
        spheres=json.loads((root/(name+'_spheres.json')).read_text())
        _,labels,stats,_=cv2.connectedComponentsWithStats(1-mask)
        for s in spheres:
            x,y,_=s['center']
            cv2.circle(mask,(round((x+.2)*scale),round(y*scale)),round(s['radius']*scale),1,-1)
        remain=cv2.distanceTransform(1-mask,cv2.DIST_L2,5)
        holes=[remain[labels==i].max()/scale for i in range(2,len(stats)) if stats[i,4]>1000]
        print(name,'球外贯通孔半径 mm',[round(float(r*1000),2) for r in holes])
        assert sum(r>.001 for r in holes)>=2

def check(name):
    model=name in MODELS
    root=OUT/('models' if model else 'textures')/name
    size=4096 if model or name.startswith('wood') else 2048
    for k in ['alb','nor','orm','hgt']:
        im=Image.open(root/(k+'.jpg'))
        assert im.size==(size,size)
        if k=='nor': assert JpegImagePlugin.get_sampling(im)==0
        if k=='hgt': assert im.mode=='L'
        pix=np.asarray(im)
        assert pix.std()>0
        if k=='alb':
            s=np.arange(256)/255
            lut=np.where(s<=.04045,s/12.92,((s+.055)/1.055)**2.4).astype('f')
            l=sum(lut[pix[:,:,i]]*w for i,w in enumerate((.2126,.7152,.0722)))
            lo,hi=float(l.min()),float(l.max())
            assert .02<=lo<=hi<=.8,(name,lo,hi)
        if k=='orm':
            assert all(pix[:,:,c].var()>0 for c in range(3)),name
            sigma=pix[:,:,1].std()/255
    info=[name,str(size),f'{lo:.4f}–{hi:.4f}',f'{sigma:.5f}']
    if model:
        faces=[]
        for suffix in ('_lod',''):
            v,f=read(root/(name+suffix+'.gltf'))
            faces.append(len(f))
            assert f.max()<len(v) and v[:,1].min()==0 and len(f)<=(9000 if suffix else 90000)
            assert np.allclose(np.linalg.norm(v[:,3:6],axis=1),1,atol=.001),name
            assert v[:,6:8].min()>=0 and v[:,6:8].max()<=1
            _,ix,inv=np.unique(v[:,:3],axis=0,return_index=True,return_inverse=True)
            assert (np.sum(v[ix[inv],3:6]*v[:,3:6],axis=1)>np.cos(np.deg2rad(1))).all()
            if name=='prop_bridge' or 'taihu' in name: opening(name,root,v,f)
        info+=[' × '.join(f'{x:.4f}' for x in np.ptp(v[:,:3],axis=0)),f'{faces[1]} / {faces[0]}']
        if name.startswith('stone'):
            spheres=json.loads((root/(name+'_spheres.json')).read_text())
            assert 10<=len(spheres)<=25 and all(s['radius']>0 for s in spheres)
            gap=np.min([np.linalg.norm(v[:,:3]-s['center'],axis=1)-s['radius'] for s in spheres],axis=0)
            assert gap.max()<=1e-6,(name,'gap',gap.max(),(gap>0).sum())
        if 'moss' in name:
            anchors=json.loads((root/(name+'_anchors.json')).read_text())
            assert len(anchors)>10
            assert all(a['normal'][1]>.43 and a['scale']>0 for a in anchors)
            assert cKDTree(v[:,:3]).query([a['position'] for a in anchors])[0].max()<1e-6
    print(' | '.join(info),flush=True)
    return info

if __name__=='__main__':
    for name in sys.argv[1:] or [*MODELS,*SURFACES]: check(name)
