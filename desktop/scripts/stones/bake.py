"""扫描纹理按法线权重从三轴投影，在真实 UV 图集烘焙为 OpenGL 切线空间。"""
import numpy as np
import cv2, moderngl
from PIL import Image
from fetch import HERE, TMP, SRC, OUT, MODELS
from mesh import export, cleaned

cv2.setNumThreads(4)
CTX=moderngl.create_standalone_context()
VERT="""#version 330
in vec3 pos, norm;
in vec2 uv;
in float ambient,part;
out vec3 P,N;
out float ao,id;
void main(){
    gl_Position=vec4(uv*2.-1.,0,1);
    P=pos; N=norm; ao=ambient; id=part;
}"""
PARAM={
    # 色调、投影密度、法线强度、保留原材质色差
    'seiryu': ((.354,.389,.421),.91,1.05,.21),
    'moss': ((.515,.46,.391),1.05,.96,.47),
    'slate': ((.33,.352,.367),1.38,.85,.22),
    'river': ((.41,.4,.4),3.89,.31,.21),
    'taihu': ((.639,.592,.514),1.13,.84,.37),
    'bridge': ((.488,.477,.441),2.61,.71,.22),
    'rubble': ((.438,.406,.357),3.71,.89,.5),
}

def gray(a):
    return cv2.cvtColor(a,cv2.COLOR_RGB2GRAY)

def cavity(n):
    a=n[:,:,:2].astype('f')/127.5-1
    div=np.roll(a[:,:,0],-1,1)-np.roll(a[:,:,0],1,1)-np.roll(a[:,:,1],-1,0)+np.roll(a[:,:,1],1,0)
    val=cv2.GaussianBlur(div,(5,5),1)+2*cv2.GaussianBlur(div,(19,19),4)
    return np.clip(128+val*(37/max(.005,val.std())),0,255).astype('uint8')

def calcite(ao,h):
    # 从扫描的局部深沟中筛选连贯裂纹，排除横贯整个平铺面的直缝
    low=cv2.GaussianBlur(ao,(7,7),1.4).astype('f')
    dh=cv2.GaussianBlur(h,(61,61),11).astype('f')-h
    score=(cv2.GaussianBlur(low,(79,79),17)-low)+np.clip(dh,-35,35)*2
    score-=cv2.blur(score,(127,3))*.86
    mask=(score>np.percentile(score,97.5)).astype('uint8')
    _,labels,stats,_=cv2.connectedComponentsWithStats(mask)
    veins=(stats[labels,4]>550)&(labels>0)
    return cv2.GaussianBlur((veins*255).astype('uint8'),(9,9),1.64)

def save(root,a,tag):
    root.mkdir(parents=True,exist_ok=True)
    path=root/(tag+'.jpg')
    im=Image.fromarray(a)
    im.save(path,quality=96 if tag in ('nor','alb') else 92,subsampling=0)
    if tag=='alb':
        s=np.arange(256)/255
        lut=np.where(s<=.04045,s/12.92,((s+.055)/1.055)**2.4).astype('f')
        rgb=np.asarray(Image.open(path))
        l=sum(lut[rgb[:,:,k]]*w for k,w in enumerate((.2126,.7152,.0722)))
        if l.min()<.02 or l.max()>.8: im.save(path,quality=100,subsampling=0)

def source(name):
    def read(k):
        return np.array(Image.open(next(SRC.glob(MODELS[name]+'_'+k+'.*'))).convert('L' if k=='Displacement' else 'RGB'))
    a,n,r,h=map(read,['Diffuse','nor_gl','arm','Displacement'])
    veins=calcite(r[:,:,0],h) if 'seiryu' in name else np.zeros_like(h)
    r[:,:,2]=cavity(n)
    return a,n,r,np.dstack([h,veins])

def paint(name):
    kind=name.split('_')[1]
    size=4096
    pr=CTX.program(vertex_shader=VERT,fragment_shader=(HERE/'bake.frag').read_text(encoding='utf8'))
    tex=[]
    for i,(tag,pix) in enumerate(zip(['alb','nor','arm','heightMap'],source(name))):
        t=CTX.texture((size,size),pix.shape[2],pix.tobytes())
        tex.append(t)
        t.use(i)
        pr[tag]=i
        if i==0:
            lum=gray(pix)[::4,::4]
            pr['center']=float(np.median(lum)/255)
            pr['contrast']=float(np.clip(18/max(1.,lum.std()),.36,3.7))
    tint,density,k,w=PARAM[kind]
    if kind=='moss':
        tint=[(.509,.427,.329),(.598,.568,.521),(.541,.481,.402),(.492,.457,.427)][int(name[-1])-1]
    pr['tint']=tint
    pr['repeats']=density
    pr['relief']=k
    pr['warmth']=w
    pr['family']=list(PARAM).index(kind)
    pr['offset']=tuple(np.random.default_rng(list(MODELS).index(name)).random(2))
    target=[CTX.texture((size,size),4) for _ in range(4)]
    fbo=CTX.framebuffer(target)
    fbo.use()
    fbo.clear()
    for stem in (name,name+'_lod'):
        data=np.load(TMP/(stem+'.npz'))
        v,f=cleaned(data['v'],data['f'])
        export(name,stem,v,f)
        buf=CTX.buffer(v.tobytes())
        idx=CTX.buffer(f.astype('uint32').tobytes())
        vao=CTX.vertex_array(pr,[(buf,'3f 3f 2f 1f 1f','pos','norm','uv','ambient','part')],idx)
        vao.render()
        vao.release()
        buf.release()
        idx.release()
    root=OUT/'models'/name
    for i,tag in enumerate(('alb','nor','orm','hgt')):
        a=np.frombuffer(target[i].read(),np.uint8).reshape(size,size,4)
        if i==0:
            # 岛外依最近的有效纹素扩边，避免压缩、缩小后漏黑
            _,labels=cv2.distanceTransformWithLabels((a[:,:,3]==0).astype('uint8'),cv2.DIST_L2,5,labelType=cv2.DIST_LABEL_PIXEL)
            valid=a[:,:,3]!=0
            indices=np.flatnonzero(valid).astype('int32')[labels-1]
        out=a.reshape(-1,4)[indices]
        save(root,out[:,:,0] if tag=='hgt' else out[:,:,:3],tag)
    for obj in [fbo,*target,*tex,pr]: obj.release()

if __name__=='__main__':
    import sys
    for name in sys.argv[1:]:
        paint(name)
        print(name,flush=True)
