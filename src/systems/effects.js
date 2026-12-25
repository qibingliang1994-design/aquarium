// @ts-check
import * as THREE from 'three';
import { rand, makeRng } from '../utils.js';
import { random } from './random.js';
import { precipBudget } from './weather.js';
import { U } from '../uniforms.js';
import { causticsOn, CAU_U, CAUSTICS_GLSL } from '../scene/caustics.js';

const _tmpV=new THREE.Vector3();

class Bubbles {
  /** @param {any} opts */
  constructor({ tankGroup, air, sandHeight, waterY }){
    this.air=air; this.sandHeight=sandHeight; this.waterY=waterY;
    this.N=130;
    this.mesh=new THREE.InstancedMesh(
      new THREE.SphereGeometry(1,14,10),
      new THREE.ShaderMaterial({
        transparent:true, depthWrite:false,
        uniforms:{ uNight:U.night, uWaterY:{ value:waterY }, uTime:U.time },
        vertexShader:`
          varying vec3 vN; varying vec3 vV; varying vec3 vW;
          void main(){
            vN=normalize(normalMatrix*normal);
            vec4 wp=modelMatrix*instanceMatrix*vec4(position,1.0);
            vW=wp.xyz;
            vec4 mv=viewMatrix*wp;
            vV=normalize(-mv.xyz);
            gl_Position=projectionMatrix*mv;
          }`,
        fragmentShader:`
          uniform float uNight, uWaterY, uTime;
          varying vec3 vN; varying vec3 vV; varying vec3 vW;
          void main(){
            vec3 n=normalize(vN);
            vec3 v=normalize(vV);
            float ndv=clamp(abs(dot(n,v)),0.0,1.0);
            // 水到空气的临界角约 49°。按像素足迹软化内界，外缘保留锐利的青白反光。
            float px=clamp(fwidth(ndv),0.035,0.24);
            float tir=1.-smoothstep(0.66-px,0.66+px,ndv);
            float rim=pow(max(1.-ndv,0.),2.3);
            float sky=smoothstep(-0.25,0.85,n.y);
            float hl1=pow(max(dot(n,normalize(vec3(0.24,0.82,0.52))),0.),38.)*1.85;
            float hl2=pow(max(dot(n,normalize(vec3(-0.31,-0.81,0.50))),0.),17.)*0.75;
            vec3 tint=mix(vec3(0.13,0.43,0.56),vec3(0.86,0.98,1.),clamp(rim+sky*0.62+hl2,0.,1.));
            // 水体合成已计算下行与视线吸收，这里只调整日夜环境光和上下反光比例。
            float lit=mix(0.84,1.,smoothstep(0.2,uWaterY,vW.y))*mix(1.,0.28,uNight);
            vec3 col=(tint*(tir*(0.17+0.31*sky)+rim*0.81+hl2)+vec3(hl1))*lit;
            float alpha=clamp(0.025+tir*(0.13+0.15*sky)+0.37*rim+0.34*hl2+0.77*hl1,0.,0.94);
            gl_FragColor=vec4(col,alpha);
          }`,
      }), this.N);
    this.mesh.frustumCulled=false;
    tankGroup.add(this.mesh);
    this.items=new Array(this.N).fill(null);
    this.head=0;
    this.timer=0;
    this._m=new THREE.Matrix4();
    this.reset();
  }
  // 清空气泡（实例缩放置零：首帧前就截图也不会出现单位球）；切换场景时调用
  reset(){
    this.items.fill(null);
    this._m.makeScale(0,0,0);
    for(let i=0;i<this.N;i++) this.mesh.setMatrixAt(i,this._m);
    this.mesh.instanceMatrix.needsUpdate=true;
  }
  update(/** @type {number} */ dt, /** @type {number} */ t){
    this.timer+=dt;
    while(this.timer>0.04){
      this.timer-=0.04;
      this.items[this.head]={
        p:new THREE.Vector3(this.air.x+rand(-0.045,0.045), this.sandHeight(this.air.x,this.air.z)+0.05, this.air.z+rand(-0.045,0.045)),
        r:0.004+0.013*random()**2, ph:rand(6.283), sp:rand(0.9,1.2),
      };
      this.head=(this.head+1)%this.N;
    }
    for(let i=0;i<this.N;i++){
      const it=this.items[i];
      if(!it){ this._m.makeScale(0,0,0); this.mesh.setMatrixAt(i,this._m); continue; }
      it.p.y+=dt*(0.255+it.r*10)*it.sp;
      it.p.x+=Math.sin(t*3.1+it.ph)*dt*0.05;
      it.p.z+=Math.cos(t*2.6+it.ph)*dt*0.05;
      it.r+=dt*0.0008;
      if(it.p.y>=this.waterY-0.015){ this.items[i]=null; this._m.makeScale(0,0,0); }
      else this._m.makeScale(it.r,it.r,it.r).setPosition(it.p.x,it.p.y,it.p.z);
      this.mesh.setMatrixAt(i,this._m);
    }
    this.mesh.instanceMatrix.needsUpdate=true;
  }
}

class MarineSnow {
  flow=0;                        // 水流速度（+x）
  hx=1.8; hz=0.62;               // 回绕半宽。默认是经典缸；大池塘由 setArea 放开
  /** @param {any} opts */
  constructor({ tankGroup }){
    this.N=1350;                   // 池子按开缸浊度的 3 倍分配；平时只画前 BASE 颗（setDensity）
    this.BASE=450;
    const pos=new Float32Array(this.N*3), size=new Float32Array(this.N), seed=new Float32Array(this.N);
    this.sp=new Float32Array(this.N);
    for(let i=0;i<this.N;i++){
      pos[i*3]=rand(-1.7,1.7); pos[i*3+1]=rand(0.4,1.6); pos[i*3+2]=rand(-0.62,0.62);
      this.sp[i]=rand(0.006,0.02);
      const r=random(); size[i]=0.0025+0.007*r*r; seed[i]=rand(10);   // 绝大多数是细屑，偶有大一点的絮
    }
    this.geo=new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(pos,3));
    this.geo.setAttribute('aSize', new THREE.BufferAttribute(size,1));
    this.geo.setAttribute('aSeed', new THREE.BufferAttribute(seed,1));
    // 圆形柔边粒子：世界尺寸透视缩放。真实的悬浮物是很细的屑：
    // - 算出的像素直径不足 1 px 时不画成 1 px 的亮点，而按覆盖面积降不透明度（远处的屑只剩若有若无的微光）
    // - 离相机越远越淡（水体合成 pass 按背景深度吸收，不知道粒子在哪，这里自己补上纵深）
    // - 越深越暗（下行光被吸收）；穿过焦散亮线时闪一下（查实时焦散图）；夜里跟着暗下去
    const uScale={ value:1 }, uRef={ value:5 };
    const fit=()=>{ uScale.value=Math.min(devicePixelRatio,2)*innerHeight*0.5/Math.tan(THREE.MathUtils.degToRad(22.5)); };
    fit(); addEventListener('resize',fit);
    this.pts=new THREE.Points(this.geo, new THREE.ShaderMaterial({
      transparent:true, depthWrite:false,
      uniforms:{ ...CAU_U, uScale, uRef, uTime:U.time, uNight:U.night, uCOn:causticsOn, uColor:{value:new THREE.Color(0xd6e8ee)} },
      vertexShader:`
        attribute float aSize, aSeed; uniform float uScale, uRef, uTime, uNight, uCOn; varying float vA, vG, vSz;
        #define CAU_VERTEX
        ${CAUSTICS_GLSL}
        void main(){
          vec4 wp=modelMatrix*vec4(position,1.0);
          vec4 mv=viewMatrix*wp;
          float z=-mv.z, px=aSize*uScale/max(z,1e-3);
          vSz=clamp(px, 1.0, 7.0); gl_PointSize=vSz;
          float cov=clamp(px*px, 0.0, 1.0);                                        // 细于 1 px：按面积比降透明度
          float fog=clamp(exp(-0.45*(z-uRef)), 0.0, 1.4);                          // 以缸心为基准，前亮后淡
          float dn=max(uCauA.z-wp.y, 0.0);
          float lit=exp(-0.3*dn)*mix(1.0, 0.18, uNight);                           // 越深越暗、夜里暗
          vG=max(cauMono(wp.xyz, 0.5)-1.1, 0.0)*1.6*uCOn*lit;                       // 焦散亮线扫过时闪一下
          float tw=0.75+0.25*sin(uTime*1.3+aSeed*6.0);
          vA=(0.8*lit+vG)*tw*cov*fog*smoothstep(0.25,1.2,z)*(1.0-smoothstep(7.0,11.0,z));
          gl_Position=projectionMatrix*mv;
        }`,
      fragmentShader:`
        uniform vec3 uColor; varying float vA, vG, vSz;
        void main(){
          // 只有几个像素大的点采样不到圆心，柔边会把它整个吃掉：小点画实心，大点（近处的絮）才是柔边圆
          float d=length(gl_PointCoord-0.5);
          float a=mix(1.0, smoothstep(0.5,0.1,d), smoothstep(1.5,3.5,vSz));
          gl_FragColor=vec4(uColor*(1.0+vG*0.6), min(a*a*vA*0.48, 1.0));
        }`,
    }));
    // 纵深淡出的基准：相机到缸心（tankGroup 原点）的距离
    this.pts.onBeforeRender=(_r, _s, cam)=>{ uRef.value=cam.position.distanceTo(tankGroup.getWorldPosition(_tmpV)); };
    this.pts.frustumCulled=false;
    tankGroup.add(this.pts);
    this.setDensity(1);
  }
  /** 悬浮颗粒可见数量倍率 1..3（开缸浊度） @param {number} k */
  setDensity(k){ this.geo.setDrawRange(0, Math.round(this.BASE*Math.min(3, Math.max(1, k)))); }
  /** 换缸时把颗粒铺进当前水面矩形。半宽与经典缸相同时不重撒 @param {number} hx @param {number} hz */
  setArea(hx, hz){
    if(!(hx>0) || !(hz>0) || (hx===this.hx && hz===this.hz)) return;
    this.hx=hx; this.hz=hz;
    const p=this.geo.attributes.position.array;
    for(let i=0;i<this.N;i++){
      p[i*3]=(random()*2-1)*hx;
      p[i*3+2]=(random()*2-1)*hz;
    }
    this.geo.attributes.position.needsUpdate=true;
  }
  update(/** @type {number} */ dt, /** @type {number} */ t){
    const p=this.geo.attributes.position.array;
    const hx=this.hx, hz=this.hz;
    for(let i=0;i<this.N;i++){
      p[i*3+1]-=this.sp[i]*dt*2.5;
      p[i*3]+=(Math.sin(t*0.4+i)*0.0072+this.flow)*dt;
      p[i*3+2]+=Math.cos(t*0.32+i)*0.005*dt;
      if(p[i*3]>hx) p[i*3]-=hx*2; else if(p[i*3]<-hx) p[i*3]+=hx*2;   // 顺流漂出一侧后从另一侧回来
      if(p[i*3+2]>hz) p[i*3+2]-=hz*2; else if(p[i*3+2]<-hz) p[i*3+2]+=hz*2;
      if(p[i*3+1]<0.42) p[i*3+1]=1.62;
    }
    this.geo.attributes.position.needsUpdate=true;
  }
}

class Ripples {
  /** @param {any} opts */
  constructor({ tankGroup, waterY }){
    this.pool=[];
    for(let i=0;i<10;i++){
      const m=new THREE.Mesh(new THREE.RingGeometry(0.85,1,32).rotateX(-Math.PI/2),
        new THREE.MeshBasicMaterial({color:0xbfe8f2, transparent:true, opacity:0,
          blending:THREE.AdditiveBlending, depthWrite:false}));
      m.visible=false; m.position.y=waterY+0.004;
      tankGroup.add(m);
      this.pool.push({m, t:1e9});
    }
  }
  spawn(/** @type {number} */ x, /** @type {number} */ z){
    for(const it of this.pool) if(!it.m.visible){
      it.m.visible=true; it.t=0;
      it.m.position.x=x; it.m.position.z=z;
      return;
    }
  }
  update(/** @type {number} */ dt){
    for(const it of this.pool){
      if(!it.m.visible) continue;
      it.t+=dt;
      const k=it.t/1.3;
      if(k>=1){ it.m.visible=false; continue; }
      const s=0.04+k*0.5;
      it.m.scale.set(s,1,s);
      it.m.material.opacity=0.35*(1-k)*(1-k);
    }
  }
}

/** 雨丝 / 雪花。数量按现有五档画质缩（precipBudget），只模拟 drawRange 里的那一部分。
 *  不写深度、不投影。落在水面上的涟漪每秒几圈，不按每一滴去生成（涟漪池只有 10 个）。
 * @param {THREE.Scene} scene @param {{ spawn:(x:number,z:number)=>void }} ripples */
function createPrecip(scene, ripples){
  const RAIN_N=1600, SNOW_N=1500, rng=makeRng(91);
  const rPos=new Float32Array(RAIN_N*3), rVel=new Float32Array(RAIN_N);
  for(let i=0;i<RAIN_N;i++){
    rPos[i*3]=(rng()*2-1)*16; rPos[i*3+1]=rng()*14+1; rPos[i*3+2]=(rng()*2-1)*12;
    rVel[i]=8+rng()*6;
  }
  const rGeo=new THREE.BufferGeometry();
  rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
  rGeo.setAttribute('aVel', new THREE.BufferAttribute(rVel, 1));
  const drop=(()=>{
    const c=document.createElement('canvas'); c.width=16; c.height=64;
    const g=/** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    const grd=g.createLinearGradient(8,0,8,64);
    grd.addColorStop(0,'rgba(200,220,255,0)'); grd.addColorStop(0.2,'rgba(210,230,255,0.85)');
    grd.addColorStop(1,'rgba(220,235,255,0)');
    g.fillStyle=grd; g.fillRect(4,0,8,64);
    const t=new THREE.CanvasTexture(c); t.needsUpdate=true; return t;
  })();
  const rain=new THREE.Points(rGeo, new THREE.ShaderMaterial({
    uniforms:{ uOpacity:{value:0}, uSize:{value:90}, uMap:{value:drop} },
    transparent:true, depthWrite:false, blending:THREE.AdditiveBlending,
    vertexShader:`attribute float aVel; uniform float uSize;
      void main(){ vec4 mv=modelViewMatrix*vec4(position,1.0); gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(uSize*aVel*0.08/max(-mv.z,0.25), 2.0, 48.0); }`,
    fragmentShader:`uniform float uOpacity; uniform sampler2D uMap;
      void main(){ vec4 t=texture2D(uMap, gl_PointCoord); float a=t.a*uOpacity;
        if(a<0.02) discard; gl_FragColor=vec4(mix(vec3(0.75,0.84,0.95), t.rgb, 0.45), a); }`,
  }));
  rain.frustumCulled=false; rain.visible=false; scene.add(rain);

  const nPos=new Float32Array(SNOW_N*3), nPh=new Float32Array(SNOW_N);
  for(let i=0;i<SNOW_N;i++){
    nPos[i*3]=(rng()*2-1)*18; nPos[i*3+1]=rng()*12+1; nPos[i*3+2]=(rng()*2-1)*14;
    nPh[i]=rng()*6.283;
  }
  const nGeo=new THREE.BufferGeometry();
  nGeo.setAttribute('position', new THREE.BufferAttribute(nPos, 3));
  nGeo.setAttribute('aPh', new THREE.BufferAttribute(nPh, 1));
  const flake=(()=>{
    const c=document.createElement('canvas'); c.width=32; c.height=32;
    const g=/** @type {CanvasRenderingContext2D} */ (c.getContext('2d'));
    const grd=g.createRadialGradient(16,16,0,16,16,14);
    grd.addColorStop(0,'rgba(255,255,255,1)'); grd.addColorStop(0.5,'rgba(255,255,255,0.55)');
    grd.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle=grd; g.fillRect(0,0,32,32);
    const t=new THREE.CanvasTexture(c); t.needsUpdate=true; return t;
  })();
  const snow=new THREE.Points(nGeo, new THREE.ShaderMaterial({
    uniforms:{ uOpacity:{value:0}, uSize:{value:56}, uMap:{value:flake}, uTime:{value:0} },
    transparent:true, depthWrite:false,
    vertexShader:`attribute float aPh; uniform float uSize, uTime;
      void main(){ vec3 p=position; p.x+=sin(uTime*0.6+aPh)*0.35; p.z+=cos(uTime*0.45+aPh)*0.35;
        vec4 mv=modelViewMatrix*vec4(p,1.0); gl_Position=projectionMatrix*mv;
        gl_PointSize=clamp(uSize/max(-mv.z,0.25), 3.0, 22.0); }`,
    fragmentShader:`uniform float uOpacity; uniform sampler2D uMap;
      void main(){ vec4 t=texture2D(uMap, gl_PointCoord); float a=t.a*uOpacity;
        if(a<0.03) discard; gl_FragColor=vec4(1.0,1.0,1.0,a); }`,
  }));
  snow.frustumCulled=false; snow.visible=false; scene.add(snow);

  let rainN=RAIN_N, snowN=SNOW_N, rippleAcc=0;
  rGeo.setDrawRange(0, rainN); nGeo.setDrawRange(0, snowN);
  return {
    /** @param {number} level */
    setLevel(level){
      const b=precipBudget(level);
      rainN=b.rain; snowN=b.snow;
      rGeo.setDrawRange(0, rainN); nGeo.setDrawRange(0, snowN);
    },
    parts:[rain, snow],
    /** @param {number} dt @param {{ rain:number, snow:number, wind:number }} st @param {number} time */
    update(dt, st, time){
      const rainK=st.rain>0.02 ? Math.min(1, 0.35+st.rain) : 0;
      const snowK=st.snow>0.02 ? Math.min(1, 0.4+st.snow) : 0;
      const rCount=Math.max(0, Math.round(rainN*rainK));
      const sCount=Math.max(0, Math.round(snowN*snowK));
      rain.visible=rCount>0; snow.visible=sCount>0;
      rGeo.setDrawRange(0, rCount); nGeo.setDrawRange(0, sCount);
      /** @type {any} */ (rain.material).uniforms.uOpacity.value=Math.min(1, st.rain*1.15);
      /** @type {any} */ (snow.material).uniforms.uOpacity.value=Math.min(1, st.snow*0.95);
      /** @type {any} */ (snow.material).uniforms.uTime.value=time;
      if(rCount){
        const pos=/** @type {Float32Array} */ (rGeo.attributes.position.array);
        for(let i=0;i<rCount;i++){
          let y=pos[i*3+1]-rVel[i]*dt*(0.85+st.rain*0.4);
          let x=pos[i*3]+st.wind*dt*2.2;
          let z=pos[i*3+2];
          if(!Number.isFinite(y) || y<0.15){
            x=(random()*2-1)*16; z=(random()*2-1)*12; y=10+random()*8;
          }
          pos[i*3]=x; pos[i*3+1]=y; pos[i*3+2]=z;
        }
        rGeo.attributes.position.needsUpdate=true;
        rippleAcc+=dt*st.rain*3.5;
        let n=0;
        while(rippleAcc>=1 && n<3){ rippleAcc-=1; n++; ripples.spawn((random()*2-1)*6, (random()*2-1)*4); }
      }else rippleAcc=0;
      if(sCount){
        const pos=/** @type {Float32Array} */ (nGeo.attributes.position.array);
        for(let i=0;i<sCount;i++){
          let y=pos[i*3+1]-(1.1+(i%5)*0.12)*dt;
          if(!Number.isFinite(y) || y<0.2){
            pos[i*3]=(random()*2-1)*18; pos[i*3+2]=(random()*2-1)*14; y=8+random()*8;
          }
          pos[i*3+1]=y;
        }
        nGeo.attributes.position.needsUpdate=true;
      }
    },
  };
}

/** @param {any} opts */
export function createEffects({ tankGroup, air, sandHeight, waterY, scene }){
  const bubbles=new Bubbles({ tankGroup, air, sandHeight, waterY });
  const snow=new MarineSnow({ tankGroup });
  const ripples=new Ripples({ tankGroup, waterY });
  const precip=createPrecip(scene, ripples);
  return { bubbles, snow, ripples, precip };   // 旧的光柱网格（LightRays）已删：光柱由水体合成 pass 按阴影 march
}
