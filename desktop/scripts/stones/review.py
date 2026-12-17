"""从磁盘重读 glTF、JPEG，在独立正交灯棚检查中模与法线，输出接触表。"""
import json, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from bake import CTX
from fetch import OUT, DOC, TMP, MODELS, SURFACES
from sculpt import unit

def read(path):
    g=json.loads(path.read_text())
    data=path.with_suffix('.bin').read_bytes()
    def get(i):
        a=g['accessors'][i]
        b=g['bufferViews'][a['bufferView']]
        return np.frombuffer(data,'f' if i<3 else 'uint32',offset=b['byteOffset'],count=b['byteLength']//4).reshape(a['count'],-1)
    return np.column_stack([get(i) for i in range(3)]),get(3).reshape(-1,3)

VERT="""#version 330
in vec3 pos,n;
in vec2 st;
out vec3 P,N;
out vec2 uv;
uniform vec3 right,up,eye,center;
uniform vec2 scale;
void main(){
    P=pos; N=n; uv=st;
    vec3 q=P-center;
    gl_Position=vec4(dot(q,right)*scale.x,dot(q,up)*scale.y,-dot(q,eye),1.);
}"""
FRAG="""#version 330
in vec3 P,N;
in vec2 uv;
uniform vec3 eye;
uniform sampler2D alb,nor,orm;
out vec4 outColor;
void main(){
    vec3 base=pow(texture(alb,uv).rgb,vec3(2.2));
    vec3 n=normalize(N), m=texture(nor,uv).rgb*2.-1.;
    vec3 a=cross(dFdy(P),n), b=cross(n,dFdx(P));
    vec3 T=a*dFdx(uv).x+b*dFdy(uv).x, B=a*dFdx(uv).y+b*dFdy(uv).y;
    float k=sign(dot(cross(dFdx(P),dFdy(P)),n))*inversesqrt(max(max(dot(T,T),dot(B,B)),1e-22));
    n=normalize(n*m.z+k*(m.x*T+m.y*B));
    vec3 pack=texture(orm,uv).rgb;
    vec3 l=normalize(vec3(-.68,.86,.47));
    float diff=max(dot(n,l),0.);
    float spec=pow(max(0.,dot(n,normalize(l+eye))),mix(188.,8.,pack.g))*(1.-pack.g);
    float rim=max(0.,dot(n,normalize(vec3(.51,.8,-.66))));
    vec3 rgb=base*(.31+diff*vec3(1.09,1.03,.94)+rim*vec3(.48,.57,.66));
    rgb=(rgb+vec3(.57*spec))*pack.r*mix(.71,1.19,pack.b);
    outColor=vec4(pow(rgb,vec3(1./2.2)),1.);
}"""

def render(name):
    model=name in MODELS
    d=OUT/('models' if model else 'textures')/name
    if model: v,f=read(d/(name+'.gltf'))
    else:
        v=np.array([[x,y,.04*x*x,.12*-x,0,1,(x+1)/2,(1-y)/2] for y in np.linspace(-1,1,31) for x in np.linspace(-1,1,31)],'f')
        f=np.array([[i,i+1,i+31,i+1,i+32,i+31] for i in range(930) if i%31!=30],'uint32')
    pr=CTX.program(vertex_shader=VERT,fragment_shader=FRAG)
    buf=CTX.buffer(v.astype('f').tobytes())
    idx=CTX.buffer(f.tobytes())
    vao=CTX.vertex_array(pr,[(buf,'3f 3f 2f','pos','n','st')],idx)
    tex=[]
    for i,tag in enumerate(('alb','nor','orm')):
        im=Image.open(d/(tag+'.jpg'))
        t=CTX.texture(im.size,3,im.tobytes())
        tex.append(t)
        t.build_mipmaps()
        t.use(i)
        pr[tag]=i
    w,h=1200,1050
    screen=CTX.simple_framebuffer((w,h))
    screen.use()
    CTX.enable(CTX.DEPTH_TEST)
    for close in (0,1):
        top=.77 if name.endswith(('river','rubble')) else .23
        eye=unit(np.array([-.34 if close else .205,top,.96]) if model else np.array([0,0,1]))
        right=unit(np.cross([0,1,0],eye))
        up=np.cross(eye,right)
        p=v[:,:3]@np.stack([right,up],axis=1)
        mid=(p.min(0)+p.max(0))*.5
        factor=1.84/max(np.ptp(p[:,0])*h/w,np.ptp(p[:,1]))
        if close:
            factor*=2.46
            mid+=np.ptp(p,0)*([-0.17,.02] if name=='prop_bridge' else [-.063,.104])
        pr['center']=tuple(mid[0]*right+mid[1]*up)
        pr['right']=tuple(right)
        pr['up']=tuple(up)
        pr['eye']=tuple(eye)
        pr['scale']=(factor*h/w,factor)
        screen.clear(.136,.16,.18)
        vao.render()
        im=Image.frombytes('RGB',(w,h),screen.read()).transpose(Image.Transpose.FLIP_TOP_BOTTOM)
        im.resize((800,700),Image.Resampling.LANCZOS).save(TMP/f'{name}-{close}.jpg',quality=95)
    CTX.disable(CTX.DEPTH_TEST)
    for obj in (screen,vao,idx,buf,pr,*tex): obj.release()

def sheet(names,tag):
    DOC.mkdir(parents=True,exist_ok=True)
    sheet=Image.new('RGB',(2048,490*((len(names)+1)//2)),(26,32,37))
    draw=ImageDraw.Draw(sheet)
    for i,name in enumerate(names):
        x=i%2*1024
        y=i//2*490
        draw.text((x+18,y+7),name+'     /     2.46x',fill='#e0e9ed',font=ImageFont.load_default(21))
        for close in (0,1):
            im=Image.open(TMP/f'{name}-{close}.jpg')
            sheet.paste(im.resize((506,443),Image.Resampling.LANCZOS),(x+close*509+4,y+37))
    sheet.save(DOC/(tag+'.jpg'),quality=91,subsampling=0)

def sheets():
    names=list(MODELS)
    sheet(names[:5]+['stone_rubble'],'seiryu')
    sheet(names[5:12]+['stone_river'],'mountains')
    sheet(names[12:14]+names[-2:],'garden')
    sheet(list(SURFACES),'surfaces')

if __name__=='__main__':
    for name in sys.argv[1:] or [*MODELS,*SURFACES]:
        render(name)
    if not sys.argv[1:]: sheets()
