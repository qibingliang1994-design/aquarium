import { wgslFn } from 'three/tsl';

// 本机研究用，禁止把动作文件放进 public 或通过 import 打进发布包。
export async function loadGoldfishMotion(species, position){
  // 网格重建后旧动作会失配。退回程序步态是对的，但要说出来，否则看图的人不知道游姿已经变差。
  const stale = () => { console.warn(`实拍动作与当前网格对不上，${species} 已退回程序步态。运行 scripts/fish/motion.py ${species} 重做`); return null; };
  const name = species==='gold' ? 'ryukin' : species==='ranchu' ? 'ranchu' : null;
  const loc = globalThis.location;
  if(!name || !loc || (!import.meta.env?.DEV && loc.protocol!=='app:') || new URLSearchParams(loc.search).get(name+'Motion')==='0') return null;
  try {
    const response = await fetch('/.assets-src/'+name+'-motion.bin');
    if(!response.ok || response.status===204) return null;
    const data = new Float32Array(await response.arrayBuffer());
    if(data.length!==46*position.count*8 || !data.every(Number.isFinite)) return stale();
    // 首帧是原始网格。重建鱼后即使点数没变，顶点次序也可能已变。
    for(let i=0;i<position.count;i++){
      if(Math.abs(position.getX(i)-data[i*8])>1e-5 || Math.abs(position.getY(i)-data[i*8+1])>1e-5 || Math.abs(position.getZ(i)-data[i*8+2])>1e-5) return stale();
    }
    return data;
  }catch{
    return null;
  }
}

// 当前帧和历史帧共用同一采样规则。片段首尾让回程序步态，避免回卷跳帧。
export const goldfishPose = wgslFn(`
fn goldfishPose(base:mat3x3<f32>, buf:ptr<storage, array<vec4<f32>>,read>, v:u32, count:u32, time:f32, id:f32, weight:f32, iq:vec4f, center:vec4f, form:vec3f)->mat3x3<f32>{
  if(weight<=0.0){ return base; }
  let frame = fract(time*(0.313+0.04*fract(id*0.38))+id*0.618034)*45.0;
  let w = weight*smoothstep(0.0,4.0,min(frame,45.0-frame));
  let a = (u32(floor(frame))*count+v)*2u;
  let b = (u32(ceil(frame))*count+v)*2u;
  let p = mix(buf[a].xyz,buf[b].xyz,fract(frame))*form;
  let n = normalize(mix(buf[a+1u].xyz,buf[b+1u].xyz,fract(frame))/form);
  let P = p+2.0*cross(iq.xyz,cross(iq.xyz,p)+iq.w*p);
  let N = n+2.0*cross(iq.xyz,cross(iq.xyz,n)+iq.w*n);
  return mat3x3<f32>(mix(base[0],center.xyz+center.w*P,w),normalize(mix(base[1],N,w)),base[2]);
}`);
