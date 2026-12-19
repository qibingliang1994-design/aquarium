"""从 CC0 鲤标本的原始 glTF 正交投影。只依赖 NumPy 和 Pillow。"""
import base64, io, json
import numpy as np
from PIL import Image

def read_scan(raw):
    g = json.loads((raw/'carp/raw/source/QS1325-W06-files3s.gltf').read_text('utf8'))
    b = base64.b64decode(g['buffers'][0]['uri'].split(',')[1])
    def view(i):
        v = g['bufferViews'][i]
        return b[v['byteOffset']:v['byteOffset']+v['byteLength']]
    # 0 号网格是比例尺，1 号才是鱼
    return (np.frombuffer(view(4), '<f4').reshape(-1,3).astype(float),
            np.frombuffer(view(5), '<f4').reshape(-1,2).astype(float),
            np.frombuffer(view(6), '<u4').reshape(-1,3),
            np.asarray(Image.open(io.BytesIO(view(7))).convert('RGB')))

def project(p, uv, f, tex, w, h):
    """三角形在图像平面上的包围盒分批展开，重心插值，取最靠近镜头的片元。"""
    z = np.full(w*h, -np.inf)
    uvmap = np.zeros((w*h,2),np.float32)
    for faces in np.array_split(f, 60):
        t = p[faces,:2]
        a = np.maximum(0,np.ceil(t.min(1)).astype(int))
        b = np.minimum([w-1,h-1], np.floor(t.max(1)).astype(int))
        nx,ny = np.maximum(0,b-a+1).T
        j = np.repeat(np.arange(len(t)),nx*ny)
        k = np.arange(len(j))-(np.cumsum(nx*ny)-nx*ny)[j]
        x,y = a[j,0]+k%nx[j], a[j,1]+k//nx[j]
        A,B,C = t.transpose(1,0,2)
        d,e = (B-A)[j].T
        g,l = (C-A)[j].T
        r,s = x-A[j,0],y-A[j,1]
        den = d*l-e*g
        with np.errstate(divide='ignore',invalid='ignore'):
            u,v = (r*l-s*g)/den,(s*d-r*e)/den
        on = (u>=0)&(v>=0)&(u+v<=1)
        weights = np.stack([1-u-v,u,v],1)[on]
        ix = y[on]*w+x[on]
        tri = faces[j[on]]
        depth = (p[tri,2]*weights).sum(1)
        np.maximum.at(z,ix,depth)
        vis = z[ix]==depth
        uvmap[ix[vis]] = (weights[vis,:,None]*uv[tri[vis]]).sum(1)
    U,V = (uvmap*[tex.shape[1],tex.shape[0]]-0.5).T
    i,j = np.floor(U).astype(int),np.floor(V).astype(int)
    c = np.zeros((w*h,3),np.float32)
    for dx in range(2):
        for dy in range(2):
            c += tex[(j+dy)%len(tex),(i+dx)%tex.shape[1]]*((1-abs(i+dx-U))*(1-abs(j+dy-V)))[:,None]
    c[z==-np.inf]=0
    return c.reshape(h,w,3),z.reshape(h,w)

def closed(v):
    # 在扫描的侧视坐标里合上下颌。吻端收窄，变换在鼻孔后归零。
    p=v*[5000,-5000,5000]+[700,325,0]
    x,y=p[:,:2].T
    k=np.clip((167-x)/90,0,1)
    k=k*k*(3-2*k)
    q=[260,275,288,296,310,325,335,351,363,377,393,404,411,422]
    x += k*np.interp(y,q,[0,0,4,9,-2,-9,-13,-19,-20,-18,-12,-6,5,8])
    y += k*(np.interp(y,q,[260,277,297,313,324,333,337,341,344,347,352,361,370,383])-y)
    return p

def koi_side(raw):
    v,uv,f,tex=read_scan(raw)
    c,z=project(closed(v)*[2,2,1],uv,f,tex,2900,1240)
    # 用掩膜归一的双尺度均值去棚光，把原扫描的黑色鳞缘衰减至淡色底材的对比度。
    # 只取原片亮度和少量原色，保留真实色素点、鳞片缺损、鳍脊与眼圈。
    m=np.isfinite(z).astype(np.float32)
    y,x=np.ogrid[:1240,:2900]
    def low(a,r):
        for axis in [0,1]:
            s=np.cumsum(a,axis=axis,dtype=float)
            i=np.arange(a.shape[axis])
            a=(s.take(np.minimum(i+r,len(i)-1),axis)-s.take(np.maximum(i-r-1,0),axis))/(2*r+1)
        return a
    L=c@np.array([.28,.58,.14],np.float32)
    def mean(a,r):
        return low(a,r)/np.maximum(low(m,r),1e-5)
    # 抑制孤立高光、JPEG 噪点，虹膜保留自身色调。瞳孔由 compose 按眼轴重建。
    L=np.minimum(L,1.55*mean(L,4)+2)
    L=.52*L+.48*mean(L,1)
    broad=mean(L,65)
    tone=192+42*np.log((L+4)/(broad+4))+13*np.log((broad+7)/43)
    color=tone[...,None]*[1.025,1,.962]+.11*(c-L[...,None])
    r=np.hypot(x*.5-199.5,y*.5-279.5)
    eye=np.clip((19-r)/4,0,1)[...,None]
    color=color*(1-eye)+(c*2.8+19)*eye
    # 侧向取样在吻尖处会扫过背景。外扩 6 个半图像素，限上唇和下唇的最前缘。
    for row in range(640,710):
        i=m[row].argmax()
        color[row,i-12:i]=color[row,i+1]
        m[row,i-12:i]=1
    return Image.fromarray(np.clip(color*m[...,None]+.5,0,237).astype('uint8'))
