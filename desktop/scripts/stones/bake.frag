#version 330
in vec3 P,N;
in float ao,id;
uniform sampler2D alb,nor,arm,heightMap;
uniform vec3 tint;
uniform vec2 offset;
uniform float repeats, contrast, center, relief, warmth;
uniform int family;
layout(location=0) out vec4 color;
layout(location=1) out vec4 normalMap;
layout(location=2) out vec4 orm;
layout(location=3) out vec4 altitude;

void main(){
    vec3 n=normalize(N), w=pow(abs(n),vec3(5));
    w/=w.x+w.y+w.z;
    vec3 p=P*repeats;
    if(family==0){
        // 扫描中的层间缝沿褶皱转向，所有通道共用同一变形
        p.y+=.22*p.x+.092*sin(5.7*p.x+3.*p.z+offset.x*8.)+.021*sin(17.*p.x-6.*p.y+5.*p.z);
        p.x+=.058*sin(5.*p.y+4.*p.z+offset.y*9.);
    }
    vec3 base=vec3(0), slope=vec3(0), packedMap=vec3(0);
    float h=0,vein=0;
    for(int i=0;i<3;i++){
        vec3 u=i==0?vec3(0,0,1):vec3(1,0,0);
        vec3 v=i==1?vec3(0,0,1):vec3(0,1,0);
        vec2 uv=vec2(dot(p,u),-dot(p,v))+offset+i*.273;
        vec3 a=textureLod(arm,uv,0).rgb;
        vec3 m=textureLod(nor,uv,0).rgb*2.-1.;
        vec2 ht=textureLod(heightMap,uv,0).rg;
        base+=w[i]*textureLod(alb,uv,0).rgb;
        packedMap+=w[i]*a;
        h+=w[i]*ht.r;
        vein+=w[i]*ht.g;
        slope+=w[i]*(m.x*u+m.y*v)/max(.48,m.z);
    }
    float lum=dot(base,vec3(.2126,.7152,.0722));
    vec3 c=tint+vec3((lum-center)*contrast)+warmth*(base-lum);
    float rough=packedMap.g;
    if(family==0){
        c=mix(c,vec3(.83,.82,.76),vein*.94);
        rough-=.17*vein;
    }
    if(family==3){
        vec3 tones[8]=vec3[](vec3(.40,.35,.30),vec3(.48,.48,.45),vec3(.31,.32,.32),vec3(.55,.46,.35),
            vec3(.35,.31,.28),vec3(.49,.44,.38),vec3(.35,.38,.36),vec3(.52,.51,.47));
        c+=tones[int(id+.5)]-tint;
        rough*=.79;
    }
    if(family==4) c-=vec3(.095,.076,.05)*(1.-smoothstep(.1,.46,P.y));
    if(family==5) c+=vec3(-.058,-.038,-.094)*(1.-smoothstep(.42,.86,ao*packedMap.r));
    color=vec4(clamp(c,.213,.862),1);
    vec3 T=normalize(dFdx(P)), B=normalize(dFdy(P));
    slope-=n*dot(slope,n);
    vec3 nm=normalize(vec3(dot(T,slope)*relief,dot(B,slope)*relief,1));
    normalMap=vec4(nm*.5+.5,1);
    orm=vec4(ao*packedMap.r,clamp(rough,.21,.96),packedMap.b,1);
    altitude=vec4(h,h,h,1);
}
