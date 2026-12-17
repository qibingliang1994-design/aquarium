"""木皮保留原扫描肌理；涂层保留橘皮；拉丝的长轴统一为横向。"""
from zipfile import ZipFile
import cv2
import numpy as np
from PIL import Image
from fetch import SRC, SURFACES, OUT
from bake import cavity, save

def standard(a):
    return (a-a.mean())/max(.001,a.std())

def finish(name):
    code=SURFACES[name]
    if name.startswith('wood'):
        def read(tag):
            return np.array(Image.open(next(SRC.glob(code+'_'+tag+'.*'))).convert('L' if tag=='Displacement' else 'RGB'))
        a,n,r,h=map(read,['Diffuse','nor_gl','arm','Displacement'])
        r[:,:,2]=cavity(n)
        if name=='wood_walnut':
            a=(a.astype('f')-[114,110,105])*1.48+[108,82,63]
        low=60
        if name=='wood_rosewood':
            # 原件是浅橙的素板。按酸枝擦漆重定色：底色压成深红褐，深色生长线再压一档，色差沿用扫描；抛光面收窄粗糙度
            a=a.astype('f')
            g=standard(a@np.array([.2126,.7152,.0722],dtype='f'))
            a=[124,59,35]+np.where(g<0,g*1.35,g*.80)[:,:,None]*[18,13,8]+(a-a.mean((0,1))-g[:,:,None]*a.std((0,1)))*1.3
            r[:,:,1]=np.clip(78+(r[:,:,1].astype('f')-131)*.5,60,120)
            low=42
        a=np.clip(a,20 if low<60 else 32,220)
        a+=np.maximum(0,low-(a@np.array([.2126,.7152,.0722],dtype='f')))[:,:,None].astype(a.dtype)
    else:
        with ZipFile(SRC/(code+'.zip')) as z:
            def read(tag):
                return np.asarray(Image.open(z.open(code+'_2K-JPG_'+tag+'.jpg')).convert('RGB' if tag=='NormalGL' else 'L'),dtype='f')
            a,n,h,rough=map(read,['Color','NormalGL','Displacement','Roughness'])
        metal=name.startswith('metal')
        if metal:
            if np.diff(h,axis=1).std()>np.diff(h,axis=0).std():
                a,rough,h=a.T,rough.T,h.T
                n=n.transpose(1,0,2)[:,:,[1,0,2]]
                n[:,:,:2]=255-n[:,:,:2]
            # 环绕盒式滤波，压低横向短划的毛刺
            def grain(b):
                return cv2.blur(np.pad(b,((0,0),(17,17)),mode='wrap'),(35,1))[:,17:-17]
            h=.42*standard(h)+.58*standard(grain(h))
            rough=.47*standard(rough)+.53*standard(grain(rough))
            n[:,:,1]+=5*standard(np.roll(h,-1,0)-np.roll(h,1,0))
        color,mean,spread={
            'metal_brushed_dark':([62,65,70],92,12),'metal_brushed_silver':([198,202,206],76,11),
            'lacquer_white':([217,216,210],61,6),'lacquer_dark':([64,64,65],72,7)
        }[name]
        a=np.clip(np.array(color)+standard(a)[:,:,None]*(3.1 if metal else 1.35),51,224)
        n=np.clip(n,0,255).astype('uint8')
        h=np.clip(128+standard(h)*31,0,255)
        r=np.dstack([np.clip(248+standard(h)*3,220,255),np.clip(mean+standard(rough)*spread,30,168),cavity(n)])
    for tag,arr in [('alb',a),('nor',n),('orm',r),('hgt',h)]:
        save(OUT/'textures'/name,arr.astype('uint8'),tag)

if __name__=='__main__':
    import sys
    for name in sys.argv[1:] or SURFACES:
        finish(name)
        print(name,flush=True)
