/* ================================================================
 * 底床：高度场 + 贴玻璃的剖面 + 实体颗粒。refresh() 按当前石位重取高度（编辑后用）
 * ================================================================ */
import { BufferGeometry, BufferAttribute, Float32BufferAttribute, IcosahedronGeometry, Matrix4, Quaternion, Vector3, Euler, Color } from 'three/webgpu';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Fn, property, float, vec2, vec3, positionLocal, positionWorld, positionGeometry, normalWorldGeometry, attribute, mix, smoothstep, pow, normalize, varying, instanceIndex } from 'three/tsl';
import { vnoise } from '../../../src/utils.js';
import { makeRng } from '../../../src/systems/random.js';
import { batch } from '../batch.js';
import { HX, HZ } from '../dims.js';
import { gMaterial, normalFromMap } from '../gbuffer.js';
import { F } from '../frame.js';
import { hexTiled } from '../surface.js';
import { compose, noise3, rooted } from './kit.js';
import { buildOccupancy } from './occupancy.js';

/** 底床实体从玻璃内侧退进去的厚度：这一层全由真颗粒填满，贴着玻璃的是一粒粒泥和砂，不是一张竖直贴图 */
const SKIN = 0.020, EX = HX-SKIN, EZ = HZ-SKIN;
const NX = 460, NZ = 180, ROWS = 14;
/** 侧玻璃上的贴合面：床面铺到这里，颗粒越过它的部分在顶点里压平（法线不变，看着仍是圆的） */
const WALL = HX-0.0006;
const hash = (a, b) => { const s = Math.sin(a*127.1+b*311.7)*43758.5453; return s-Math.floor(s); };

/** 砂与泥按 aPath 咬合的地面材质 @param {{ def:any, lib:any }} o */
export function groundOf({ def, lib }){
  const B = def.bed, soilT = lib.surfaces[B.soil.a], sandT = lib.surfaces[B.sand.a];
  // TSL 的分支要在 Fn 里：一次求值把四个通道写进变量，材质各槽共用
  // steep：顶面用。坡度超过约 30° 的泥坡改从侧面投影，否则平面贴图会顺坡拉成竖丝；缓处与砂面一次都不多取
  return (st, N0, steep=false) => {
    const out = { alb:property('vec3','gdAlb'), par:property('vec3','gdPar'), nor:property('vec3','gdNor') };
    const run = Fn(()=>{
      const p = varying(attribute('aPath','float')).toVar(), isSoil = p.lessThan(0.97), side = steep ? smoothstep(0.66, 0.87, N0.y).oneMinus().toVar() : null, soil = hexTiled(soilT, st, B.soil.size, { on:side ? isSoil.and(side.lessThan(0.98)) : isSoil });
      let soilN = null;
      if(side){
        const x2 = N0.x.mul(N0.x), kx = smoothstep(0.30, 0.70, x2.div(x2.add(N0.z.mul(N0.z)).max(1e-5))), P = positionWorld, w = [side.mul(kx).toVar(), side.mul(kx.oneMinus()).toVar()];
        const face = [vec2(P.z,P.y), vec2(P.x,P.y)].map((q,i)=>hexTiled(soilT, q, B.soil.size, { on:isSoil.and(w[i].greaterThan(0.02)) })), blend = k => face.reduce((s,f,i)=>s.add(f[k].mul(w[i])), soil[k].mul(side.oneMinus()));
        // 侧投影的切线就是世界轴，不必再求屏幕导数
        const lean = (n, i) => N0.mul(n.z).add((i ? vec3(n.x,n.y,0) : vec3(0,n.y,n.x)).mul(1.1));
        soilN = face.reduce((s,f,i)=>s.add(lean(f.n,i).mul(w[i])), normalFromMap(soil.n, st.div(0.8), N0, float(1.1)).mul(side.oneMinus())).toVar();
        for(const k of ['albedo','orm','height']) soil[k] = blend(k).toVar();
      }
      const sand = hexTiled(sandT, st, B.sand.size, { on:p.greaterThan(0.03) });
      // 高度混合：砂粒先填进水草泥的缝里，边界咬合而不是一条线。噪声按平面坐标取，斜坡上不会被拉成竖刺
      const k = smoothstep(0.40, 0.60, p.add(sand.height.sub(soil.height).mul(0.45)).add(noise3(vec3(st.mul(30),0)).sub(0.5).mul(0.26))).toVar();
      const g = B.sand.gamma ?? 1, sa = g===1 ? sand.albedo : pow(sand.albedo, vec3(g));
      const orm = mix(soil.orm, sand.orm, k).toVar(), alb = mix(soil.albedo.mul(vec3(...B.soil.tint)), sa.mul(vec3(...B.sand.tint)).mul(F.sandTint), k).clamp(0.02,0.8);
      out.par.assign(vec3(orm.g.mul(0.45).add(0.36), orm.r, mix(soil.height, sand.height, k))); out.nor.assign(soilN ? normalize(mix(soilN, normalFromMap(sand.n, st.div(0.8), N0, float(1.1)), k)) : normalFromMap(mix(soil.n, sand.n, k), st.div(0.8), N0, float(1.1))); out.alb.assign(alb); return alb;
    });
    return { albedo:run(), rough:out.par.x, ao:out.par.y, cavity:out.par.z, normal:out.nor, albOut:out.alb };
  };
}
export function buildBed(c){
  const { terrain, add } = c, refreshers = [], ground = groundOf(c), N0 = normalize(normalWorldGeometry);

  // ---- 顶面 ----
  const n = (NX+1)*(NZ+1), pos = new Float32Array(n*3), pw = new Float32Array(n), idx = [], top = new BufferGeometry();
  for(let j=0;j<=NZ;j++) for(let i=0;i<=NX;i++){ const o = j*(NX+1)+i; pos[o*3] = (i/NX*2-1)*WALL; pos[o*3+2] = -HZ+j/NZ*(HZ*2-0.007); }
  for(let j=0;j<NZ;j++) for(let i=0;i<NX;i++){ const a = j*(NX+1)+i, b = a+1, d = a+NX+1, e = d+1; idx.push(a,d,b,b,d,e); }
  top.setAttribute('position', new BufferAttribute(pos,3)); top.setAttribute('aPath', new BufferAttribute(pw,1)); top.setIndex(idx);
  refreshers.push(()=>{ for(let i=0;i<n;i++){ const x = pos[i*3], z = pos[i*3+2], sink = e => Math.min(1, Math.max(0, e)/SKIN*1.9);
    pos[i*3+1] = terrain.bedY(x,z)-0.030*sink(z-EZ); pw[i] = terrain.path(x,z);          // 前沿压到颗粒下面、在玻璃前收口：俯视没有缝，正面看不见一条直边。两侧不压，一直铺到玻璃：侧玻璃像镜子，差一点都会映成一道双倍宽的沟
  } top.attributes.position.needsUpdate = top.attributes.aPath.needsUpdate = true; top.computeVertexNormals(); });

  // ---- 剖面：前、左、右三面，顶边与高度场同一组采样点，所以没有缝 ----
  const strip = (m, at, st) => {
    const g = new BufferGeometry(), p = new Float32Array((m+1)*(ROWS+1)*3), a = new Float32Array((m+1)*(ROWS+1)), id = [];
    for(let i=0;i<m;i++) for(let k=0;k<ROWS;k++){ const q = i*(ROWS+1)+k; id.push(q,q+ROWS+1,q+1,q+1,q+ROWS+1,q+ROWS+2); }
    g.setAttribute('position', new Float32BufferAttribute(p,3)); g.setAttribute('aPath', new Float32BufferAttribute(a,1)); g.setIndex(id);
    refreshers.push(()=>{
      const P = g.attributes.position, Q = g.attributes.aPath;
      for(let i=0;i<=m;i++){ const [x,z] = at(i/m), h = terrain.bedY(x,z), w = terrain.path(x,z); for(let k=0;k<=ROWS;k++){ const o = i*(ROWS+1)+k, y = h*k/ROWS; P.setXYZ(o,x,y,z); Q.setX(o, w*Math.max(0, 1-(h-y)/(0.075+0.05*vnoise(x*6+z*6,3)))); } }   // 化妆砂只是薄薄一层，底下仍是水草泥
      P.needsUpdate = Q.needsUpdate = true; g.computeVertexNormals();
    });
    const base = ground(st, N0), k = mix(float(0.62), float(1), smoothstep(0.0, 0.22, positionWorld.y));                                   // 压实的底层越深越暗
    return add(g, gMaterial({ ...base, albedo:base.albedo.mul(k), albOut:base.albOut.mul(k) }), new Matrix4(), 'bed');
  };
  const run = () => refreshers.forEach(f=>f());
  const flat = gMaterial(ground(positionWorld.xz, N0)); add(top, gMaterial(ground(positionWorld.xz, N0, true)), new Matrix4(), 'bed');
  // 贴玻璃的颗粒之间会透到缸底：沿前、左、右玻璃垫一条窄底板
  const sill = new BufferGeometry(), sp = [], si = [], lay = (m, at) => { for(let i=0;i<=m;i++) for(const w of [0,1]){ const [x,z] = at(i/m, w); sp.push(x,0.002,z); if(i<m && !w){ const q = sp.length/3-1; si.push(q,q+1,q+2,q+2,q+1,q+3); } } };
  lay(300, (t,w)=>[(t*2-1)*HX, HZ-SKIN*1.3*(1-w)]); lay(100, (t,w)=>[HX-SKIN*1.3*(1-w), HZ-t*HZ*2]); lay(100, (t,w)=>[-HX+SKIN*1.3*(1-w), -HZ+t*HZ*2]);
  const sa = new Float32BufferAttribute(new Float32Array(sp.length/3),1); sill.setAttribute('position', new Float32BufferAttribute(sp,3)); sill.setAttribute('normal', new Float32BufferAttribute(sp.map((_,i)=>i%3===1 ? 1 : 0),3)); sill.setAttribute('aPath', sa); sill.setIndex(si);
  refreshers.push(()=>{ for(let i=0;i<sa.count;i++) sa.setX(i, terrain.path(sp[i*3],sp[i*3+2])); sa.needsUpdate = true; }); add(sill, flat, new Matrix4(), 'bed');
  strip(NX, t=>[(t*2-1)*EX, EZ], positionWorld.xy); strip(NZ, t=>[EX, EZ-t*(HZ+EZ)], positionWorld.zy); strip(NZ, t=>[-EX, -HZ+t*(HZ+EZ)], positionWorld.zy);
  run(); grains(c, refreshers);
  return { refresh:run };
}

/** 实心石头压住的床面：四周 0.03 内都被压住才算，石脚一圈照画。太湖石、活石有洞，不参与 */
function buriedBy(def, terrain, lib){
  const solids = def.rocks.filter(o=>!o.on && !/taihu|coral_rock/.test(o.a)).map(o=>{ const A = lib.models[o.a]; return { geometry:rooted((A.lods.length ? A.lods : A.geos)[o.piece ?? 0]), matrixWorld:compose([o.x, terrain.itemY(o), o.z], o.rot ?? [0,0,0], o.s) }; });
  const occ = buildOccupancy(solids), hit = (x, z) => { const y = terrain.bedY(x,z); return occ.bottom(x,z)<y-0.02 && occ.top(x,z)>y+0.035; };
  return (x, z) => hit(x,z) && [[1,0],[-1,0],[0,1],[0,-1],[0.7,0.7],[0.7,-0.7],[-0.7,0.7],[-0.7,-0.7]].every(([a,b])=>hit(x+a*0.03, z+b*0.03));
}

/** 实体颗粒：二十面体加噪 6 种。除了铺在顶面，也嵌进前 / 侧剖面贴玻璃那一层，剖面因此是一粒粒压实的，而不是一张贴图 */
function grains({ def, terrain, lib, rng, add, stats }, refreshers){
  const G = def.bed.grain, [rs0,rs1] = G.rs ?? [0.0030,0.0082], [rd0,rd1] = G.rd ?? [0.0075,0.0140];
  const shape = (k, lv, e) => {
    const s = mergeVertices(new IcosahedronGeometry(1, 2-lv).deleteAttribute('uv').deleteAttribute('normal')), p = s.attributes.position, v = new Vector3();
    for(let i=0;i<p.count;i++){ v.fromBufferAttribute(p,i); const q = 0.78+0.44*vnoise(v.x*1.7+k*9+20, v.y*1.7+v.z*1.3+30); p.setXYZ(i, v.x*q*e[0], v.y*q*e[1], v.z*q*e[2]); }
    let R = 0; for(let i=0;i<p.count;i++) R = Math.max(R, Math.hypot(p.getX(i),p.getY(i),p.getZ(i))); s.scale(1/R,1/R,1/R);          // r 就是外接半径，贴玻璃时不会被切开
    s.computeVertexNormals(); return s;
  };
  const lawn = G.fill===false;                                                                  // 满坡矮草的缸：土粒躺低一点，堆高了会从叶子中间顶出来，沿侧玻璃又被镜像翻倍成一道土沟
  const chip = G.shape==='chip';                                                                // 珊瑚砂是碎贝壳和骨枝：扁、长、大小不一，平躺着
  const pair = Array.from({ length:6 }, (_,k)=>{ const e = chip ? [1, 0.30+0.28*rng(), 0.38+0.50*rng()] : [1, 0.72+0.2*rng(), 0.8+0.25*rng()]; return [0,1,2].map(lv=>shape(k,lv,e)); });   // 180 / 80 / 20 面，按屏幕尺寸选（images.js）
  // 分桶：左右 6 段 × 深度 5 区（前剖面、侧剖面、顶面前 / 中 / 后）× 2 种形状；由近到远画，后面的粒子多半被深度测试挡掉
  const SLAB = 6, ZONE = 5, buckets = Array.from({ length:SLAB*ZONE*2 }, ()=>/** @type {any[]} */ ([])), mixc = ([a,b],l) => a.map((v,i)=>v+(b[i]-v)*l);
  /** depth > 0 = 嵌在剖面里，离顶面的深度 */
  const put = (x, z, r, sand, depth=0, rand=rng) => {
    r *= 1.14; const lz = HZ-r-0.0008; z = Math.min(lz, Math.max(-lz, z));
    // 挨着侧玻璃的颗粒压进去深浅不一、高低也打散。都只切着玻璃放，球和它的镜像之间就是一道笔直的 V 形沟
    const h = hash(z, r), lx = WALL-r*(0.15+0.75*h), x0 = x; x = Math.min(lx, Math.max(-lx, x)); const rim = !depth && Math.abs(x0)>HX-r*1.6;
    const sl = Math.min(SLAB-1, Math.floor((x/HX+1)/2*SLAB)), l = rand();
    const zone = depth ? (z>EZ-0.012 ? 0 : 1) : 2+Math.min(2, Math.floor((1-(z/HZ+1)/2)*3));
    buckets[(sl*ZONE+zone)*2+Math.floor(rand()*2)].push({ x, z, r, depth, lift:lawn && !sand ? 0.35*rand()-(rim ? 0.45 : 0.15) : 0.15+0.35*rand()+(rim ? 0.9*hash(r, z)-0.35 : 0), e:chip && sand && !depth ? [(rand()-0.5)*0.9,rand()*6.28,(rand()-0.5)*0.9] : [rand()*6.28,rand()*6.28,rand()*6.28], c:new Color(...mixc(sand ? G.sand : G.soil, l)).multiplyScalar(depth ? 1-0.35*Math.min(1,depth/0.2) : 1) });
  };
  /** 剖面上砂泥互相渗进去，不是一条竖线 */
  const mixed = (x, z, d) => terrain.path(x+0.16*(vnoise(x*7+3, d*26+z)-0.5)+0.05*(rng()-0.5), z);
  for(let i=0;i<G.n;i++){
    const front = rng()<0.36, x = (rng()*2-1)*(HX-0.012), z = front ? HZ-0.012-0.34*rng()**1.8 : (rng()*2-1)*(HZ-0.012), p = terrain.path(x,z);
    const sand = p>0.5 ? rng()<1-0.006*(G.stray ?? 1) : rng()<0.04*(G.stray ?? 1)*(p>0.02 ? 5 : 1); if(sand && rng()<0.35) continue;
    put(x, z, sand ? rs0+(rs1-rs0)*rng()**3 : rd0+(rd1-rd0)*rng(), sand);
  }
  for(let i=0;i<G.n*0.42;i++){                                                                  // 剖面颗粒：前玻璃为主，两侧各一成
    const s = rng(), front = s<0.72, x = front ? (rng()*2-1)*HX : (s<0.86 ? 1 : -1)*(HX-0.011*rng()), z = front ? HZ-0.011*rng() : (rng()*2-1)*HZ, h = terrain.bedY(x,z), d = h*rng()**1.15;
    const inSand = mixed(x,z,d)>0.5 && d<0.07; put(x, z, inSand ? rs0+(rs1-rs0)*rng()**2 : (rd0+(rd1-rd0)*rng())*(1-0.25*d/h), inSand, Math.max(d,0.001));
  }
  for(let i=0;i<G.n*0.35;i++){                                                                  // 化妆砂的剖面：砂粒细得多，要更密才盖得住
    const x = (rng()*2-1)*HX, z = HZ-0.012*rng(); const d = 0.001+0.085*rng()*(0.75+0.5*vnoise(x*9,3)); if(mixed(x,z,d)<0.5) continue; put(x, z, rs0+(rs1-rs0)*(0.25+0.75*rng()**1.6), true, d);
  }
  const own = makeRng(977);                                                                     // 单独的随机流：补粒不打乱后面水草的落位
  for(const sx of [-1,1]) for(let i=0;i<900;i++){                                               // 沿侧玻璃补一排表层颗粒，把砂面和玻璃之间填实
    const x = sx*(HX-0.026*own()), z = (own()*2-1)*HZ, sand = terrain.path(x,z)>0.5; if(!sand && i>420) continue;
    put(x, z, sand ? rs0+(rs1-rs0)*own()**2 : (rd0+(rd1-rd0)*own())*0.9, sand, 0, own);
  }
  // 陡坡的表面积比水平投影大，按多出来的面积补粒，泥坡才不露底。满坡是草的缸（fill:false）看不见，不补
  const fill = makeRng(1531);
  if(G.fill!==false) for(let i=0;i<G.n;i++){
    const x = (fill()*2-1)*(HX-0.012), z = (fill()*2-1)*(HZ-0.03), q = fill(); if(terrain.path(x,z)>0.5) continue;
    const d = 0.012, g = Math.hypot(terrain.bedY(x+d,z)-terrain.bedY(x-d,z), terrain.bedY(x,z+d)-terrain.bedY(x,z-d))/(2*d); if(g<0.45 || q>(Math.sqrt(1+g*g)-1)*1.6) continue;
    put(x, z, (rd0+(rd1-rd0)*fill())*0.95, false, 0, fill);
  }
  const col = varying(attribute('instCol','vec3').mul(mix(vec3(1), F.sandTint, smoothstep(0.12, 0.20, attribute('instCol','vec3').x))));       // 亮的是砂粒
  const mat = gMaterial({ position:vec3(positionLocal.x.clamp(-WALL, WALL), positionLocal.yz), albedo:col.mul(varying(noise3(positionGeometry.mul(3).add(float(instanceIndex).mul(0.37)))).mul(0.5).add(0.75)).clamp(0.02,0.8), rough:float(0.58), ao:smoothstep(-0.9,0.5,normalWorldGeometry.y).mul(0.6).add(0.4) });
  const m4 = new Matrix4(), q = new Quaternion(), v = new Vector3(), s3 = new Vector3(), e = new Euler();
  // 压在石头底下的一粒也看不见：排到段尾不画，挪动石头之后再放出来
  const under = buriedBy(def, terrain, lib); for(const g of buckets.flat()) g.hid = !g.depth && under(g.x, g.z);
  for(const l of buckets) l.sort((a,b)=>a.hid-b.hid || b.r-a.r);                                // 大粒在前：远看时只画前 n 粒（见 images.js）
  const b = batch(buckets.map((_,k)=>pair[(k+Math.floor(k/2)*2)%6]), buckets, mat, { instCol:{ size:3, of:g=>g.c.toArray() } }, g=>m4.compose(v.set(g.x, terrain.bedY(g.x,g.z)+(g.depth ? -g.depth : g.r*g.lift), g.z), q.setFromEuler(e.set(...g.e)), s3.setScalar(g.r)));
  const all = buckets.flat(); let shown = 0;
  for(const p of b.mesh.parts){ const l = all.slice(p.start, p.start+p.n), n = l.filter(g=>!g.hid).length, last = n ? l[n-1].r : 1; p.radii = l.map(g=>g.hid ? last : g.r); p.full = p.n; p.n = n; if(!p.lod) shown += n; }
  add(b.mesh, null, null, 'grain'); refreshers.push(()=>{ for(const p of b.mesh.parts) p.n = p.full; b.place(); }); stats.instances.grain = shown; stats.instances.grainHidden = all.length-shown;
}
