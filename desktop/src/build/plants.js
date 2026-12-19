/* 阔叶、有茎草与针状草毯。每株先试摆，叶片扎进硬景超过 4% 就换角度 / 往外挪，试不出来就不种 */
import { BufferGeometry, BufferAttribute, Euler, Float32BufferAttribute, Matrix4, Quaternion, Vector3 } from 'three/webgpu';
import { float, vec3, positionGeometry, attribute, uv, mix, smoothstep, sin, pow, clamp, varying } from 'three/tsl';
import { vnoise } from '../../../src/utils.js';
import { makeRng } from '../../../src/systems/random.js';
import { batch, bins } from '../batch.js';
import { HX, HZ, WY } from '../dims.js';
import { F } from '../frame.js';
import { gMaterial, scanned } from '../gbuffer.js';
import { DYN_LAYER } from '../lamps.js';
import { SPECIES } from '../library.js';
import { noise3, rooted } from './kit.js';
import { buildOccupancy } from './occupancy.js';

/** 摆动：根部不动，越高幅度越大；两组不可公度频率 + 每株相位 */
function swayOf(height, amp, stiff=1.6){
  const ph = attribute('aPh','vec4');                           // x 相位, y 实例高度, z 幅度, w 年龄
  return t => {
    const h = clamp(positionGeometry.y.div(height), 0, 1.2), k = pow(h, float(stiff)).mul(amp).mul(ph.z).mul(F.flow), a = ph.x.mul(6.2832);
    return vec3( sin(t.mul(0.83).add(a)).mul(0.65).add(sin(t.mul(1.37).add(a.mul(1.7)).add(h.mul(2.2))).mul(0.35)).add(0.25), 0, sin(t.mul(0.71).add(a.mul(2.3))).mul(0.5).add(sin(t.mul(1.61).add(h.mul(1.8)).add(a)).mul(0.3)) ).mul(k);
  };
}
function mirrorGeo(src){
  const g = src.clone(), p = g.attributes.position, n = g.attributes.normal, i = g.index.array.slice();
  for(let k=0;k<p.count;k++){ p.setX(k,-p.getX(k)); n.setX(k,-n.getX(k)); }
  for(let k=0;k<i.length;k+=3){ const t = i[k]; i[k] = i[k+1]; i[k+1] = t; }
  g.setIndex(new BufferAttribute(i,1)); g.computeBoundingBox(); return g;
}

/** 高度归一：变体共用一份材质，"长到几成高"就是 y */
function unit(g){ const k = 1/g.boundingBox.max.y; g.scale(k,k,k); g.computeBoundingBox(); return g; }
/** 减面版按原件的归位与缩放摆，两档才重合 */
function like(g, src){ src.computeBoundingBox(); const b = src.boundingBox, k = 1/(b.max.y-b.min.y), o = g.clone(); o.translate(-(b.min.x+b.max.x)/2, -b.min.y, -(b.min.z+b.max.z)/2); o.scale(k,k,k); return o; }

/** 只在编辑落定时更新。保留各变体原始株序，活株连同相位和色调写回段首，直视、镜像和阴影共用。 */
function replant(mesh, by, at, stats, sp, limit){
  const { aPh, aTone } = mesh.geometry.attributes, lists = by.filter(l=>l.length), w = new Vector3();
  return obstacles => {
    let total = 0;
    mesh.drawn.forEach((part,k)=>{
      const p = part.src.attributes.position, step = Math.max(1,Math.floor(p.count/140)), allowed = limit*Math.ceil(p.count/step);
      const sphere = part.src.boundingSphere, reach = sphere.center.length()+sphere.radius;
      const blocked = (o,m) => {
        // 先按整株半径排除远处的硬景，密植的草毯只需细查石脚附近。
        const r = reach*m.getMaxScaleOnAxis();
        for(const { box, occ } of obstacles){
          if(o.x+r<box.min.x || o.x-r>box.max.x || o.z+r<box.min.z || o.z-r>box.max.z) continue;
          if(occ.inside(o.x,m.elements[13]+(sp==='grass' ? 0.018 : 0.030),o.z)) return true;
          let hits = 0;
          for(let j=0;j<p.count;j+=step){
            w.fromBufferAttribute(p,j).applyMatrix4(m);
            if(occ.inside(w.x,w.y,w.z) && ++hits>allowed) return true;
          }
        }
        return false;
      };
      let n = 0;
      for(const o of lists[k]){
        const m = at(o);
        o.hidden = obstacles.length>0 && blocked(o,m);
        if(o.hidden) continue;
        const i = part.start+n++; mesh.setMatrixAt(i,m); aPh.array.set(o.a,i*4); if(aTone) aTone.array.set(o.tone,i*3);
      }
      for(const r of mesh.parts) if(r.start===part.start) r.n = n;
      total += n;
    });
    mesh.instanceMatrix.needsUpdate = aPh.needsUpdate = true; if(aTone) aTone.needsUpdate = true;
    stats.instances[sp] = total;
  };
}

export function buildPlants(c, solids=[]){
  const { def, terrain, lib, rng, add, stats, occ } = c, e = new Euler(), q = new Quaternion(), v = new Vector3(), s3 = new Vector3(), w = new Vector3(), placers = [], voxels = [];
  const pebbles = c.pebbles ?? [], nearPebbles = (x, z, R) => pebbles.filter(s=>Math.hypot(s[0]-x,s[2]-z)<s[3]+R);
  /** 叶片顶点抽样里扎进硬景的比例；伸出玻璃的（会被切出直边）直接判不行 */
  const clash = (geo, m, side=0.012) => { const p = geo.attributes.position, S = nearPebbles(m.elements[12], m.elements[14], 0.3), step = Math.max(1, Math.floor(p.count/140)); let hit = 0, out = 0, lat = 0, n = 0; for(let i=0;i<p.count;i+=step){ w.fromBufferAttribute(p,i).applyMatrix4(m); n++; if(Math.abs(w.z)>HZ-0.008) out++; else if(Math.abs(w.x)>HX-0.008) lat++; if(S.some(s=>(w.x-s[0])**2+(w.y-s[1])**2+(w.z-s[2])**2<s[3]*s[3]) || occ.inside(w.x,w.y,w.z) || w.y>WY-0.015) hit++; } return out/n>0.012 || (out+lat)/n>side ? 1 : hit/n; };
  /** 基座：贴着地的那些顶点（归一化坐标）。横走根茎和铺地的草用全部，丛生的只取中心一团，垂到地面的叶尖不算 */
  const baseOf = (g, lay) => { const p = g.attributes.position, o = []; for(let i=0;i<p.count;i++) if(p.getY(i)<0.06 && (lay || Math.hypot(p.getX(i),p.getZ(i))<0.45)) o.push([p.getX(i),p.getY(i),p.getZ(i)]); const n = Math.min(28, o.length); return Array.from({ length:n }, (_,i)=>o[Math.floor(i*o.length/n)]); };
  const tip = new Quaternion(), nrm = new Vector3(), UP = new Vector3(0,1,0);
  /** 落座：按基座四周的地面倾斜（lay = 顺坡的程度），再往下沉到整圈基座都着地 */
  const seat = (o, base, lay=0) => {
    const y0 = terrain.bedY(o.x,o.z)-0.02; q.setFromEuler(e.set(...o.e)); s3.set(...o.s); let R = 0.015; for(const b of base) R = Math.max(R, Math.hypot(b[0],b[2])*s3.x);
    if(lay){ const d = Math.min(R, 0.16); nrm.set(terrain.bedY(o.x-d,o.z)-terrain.bedY(o.x+d,o.z), 2*d/lay, terrain.bedY(o.x,o.z-d)-terrain.bedY(o.x,o.z+d)).normalize(); q.premultiply(tip.setFromUnitVectors(UP, nrm)); }
    const slack = lay ? -0.004 : 0.010;                                                         // 丛生的根颈悬空不到一粒泥就不动，颗粒层盖得住
    let y = y0; for(const b of base){ w.set(...b).multiply(s3).applyQuaternion(q); y = Math.min(y, terrain.bedY(o.x+w.x, o.z+w.z)-w.y+slack); }
    return new Matrix4().compose(v.set(o.x, Math.max(y, y0-0.35*o.a[1]), o.z), q, s3);
  };
  const turn = makeRng(def.seed*53+7), bySp = new Map(); for(const r of def.plants ?? []){ if(!bySp.has(r[0])) bySp.set(r[0], []); bySp.get(r[0]).push(r); }
  for(const [sp, rows] of bySp){
    const cfg = SPECIES[sp], A = lib.models[cfg.a], base = A.geos.map(g=>unit(rooted(g))), geos = cfg.mirror ? [...base, ...base.map(mirrorGeo)] : base, far = A.lods.length===base.length && !cfg.mirror ? A.lods.map((g,k)=>like(g, A.geos[k])) : null, by = geos.map(()=>/** @type {any[]} */ ([])), feet = geos.map(g=>baseOf(g, cfg.lay)); let made = 0, k0 = Math.floor(rng()*geos.length);
    const toned = rows.some(r=>r[6]);
    for(const [, x0, z0, h0, n, spread, tone=[1,1,1]] of rows) for(let i=0;i<n;i++){
      for(let tries=0;tries<14;tries++){
        const a = rng()*6.2832, r = Math.sqrt(rng())*spread*(1+tries*0.12), x = x0+Math.cos(a)*r*1.25, z = z0+Math.sin(a)*r, k = (k0+tries)%geos.length, bb = geos[k].boundingBox, H = bb.max.y, span = Math.max(bb.max.x-bb.min.x, bb.max.z-bb.min.z);
        if(Math.abs(x)>HX-(cfg.side ? 0.015 : 0.05) || Math.abs(z)>HZ-(cfg.edge ?? 0.05) || terrain.path(x,z)>0.25 || !cfg.clash && occ.top(x,z)>terrain.bedY(x,z)+0.03 && occ.bottom(x,z)<terrain.bedY(x,z)+0.12) continue;
        const h = h0*(0.72+0.5*rng()), sc = Math.min(h/H, h*cfg.wide/span), o = { x, z, e:[(rng()-0.5)*0.22, rng()*6.2832, (rng()-0.5)*0.22], s:[sc*(0.9+0.2*rng()), sc, sc*(0.9+0.2*rng())], a:[rng(), h, 0.7+0.6*rng(), rng()], tone };
        const lim = cfg.clash ?? 0.04, hits = m => clash(geos[k], m, cfg.side)>lim; if(hits(new Matrix4().compose(v.set(x, terrain.bedY(x,z)-0.02, z), q.setFromEuler(e.set(...o.e)), s3.set(...o.s)))) continue;
        // 落座（倾斜、下沉）之后才扎进硬景的，用单独的随机流换朝向，转一圈都不行就不种：不动主随机流，全缸其余落位不变
        o.foot = feet[k]; let ok = !hits(seat(o, o.foot, cfg.lay)); for(let t=0;t<12 && !ok;t++){ o.e[1] = turn()*6.2832; ok = !hits(seat(o, o.foot, cfg.lay)); }
        if(ok) by[k].push(o); else made--; made++; k0 += 5; break;
      }
    }
    stats.variants[sp] = { 独立:base.length, 镜像:geos.length-base.length }; stats.instances[sp] = made;
    const s = scanned(A), ph = varying(attribute('aPh','vec4')), up = varying(clamp(positionGeometry.y,0,1));
    // 叶龄：下部老叶深、偏褐斑；顶芽嫩而薄
    const tint = mix(vec3(...cfg.tint).mul(0.80), vec3(...cfg.young), pow(up, float(2.0)).mul(0.75)).mul(mix(vec3(0.86,0.94,1.0), vec3(1.14,1.05,0.92), ph.w)).mul(toned ? varying(attribute('aTone','vec3')) : vec3(1));
    const thick = s.third, trans = clamp(mix(float(0.95), float(0.10), smoothstep(0.12,0.75,thick)).mul(mix(float(0.8), float(1.1), up)), 0, 1);
    // 蜡质不匀：嫩叶光滑发亮，老叶发涩；叶脉沟和零星藻斑更粗，主脉之间的叶肉隆起处更亮，高光才不是一整片
    const spot = varying(noise3(positionGeometry.mul(38).add(ph.x.mul(57)))), wax = mix(mix(float(1.18), float(0.94), ph.w), float(0.74), pow(up, float(1.5))).mul(mix(float(0.80), float(1.28), smoothstep(0.35,0.80,spot))).mul(mix(float(0.90), float(1.18), smoothstep(0.45,0.85,thick)));
    const mat = gMaterial({ albedo:clamp(s.albedo.mul(tint), 0.02, 0.8), alpha:s.alpha, normal:s.normal, rough:s.rough.mul(0.75).add(0.08).mul(wax).clamp(0.16,0.95), ao:s.ao, cavity:thick, trans, sway:swayOf(1, cfg.amp, cfg.stiff) });
    const at = o => o.m = seat(o, o.foot, cfg.lay), cut = bins(far ? geos.map((g,k)=>[g,far[k]]) : geos, by, HX, HZ, 6, 2), b = batch(cut.variants, cut.by, mat, { aPh:{ size:4, of:o=>o.a }, ...(toned ? { aTone:{ size:3, of:o=>o.tone } } : {}) }, at);
    if(b){ b.mesh.layers.set(DYN_LAYER); add(b.mesh, null, null, 'plant'); placers.push(replant(b.mesh, cut.by, at, stats, sp, cfg.clash ?? 0.04)); }
    // swayOf 的两个水平分量最多为 1.25 和 0.8，乘上各自的实例缩放后取最大摆幅。
    const reach = o => cfg.amp*o.a[2]*Math.hypot(1.25*o.s[0],0.8*o.s[2]);
    geos.forEach((geo,k)=>voxels.push(()=>by[k].filter(o=>!o.hidden).map(o=>({ position:geo.attributes.position.array, index:geo.index.array, matrix:o.m.toArray(), albedo:A.mean.rgb.map((x,j)=>Math.min(0.8,x*cfg.tint[j])), coverage:Math.max(A.mean.coverage,0.6), leaf:true, sway:reach(o), stiff:cfg.stiff }))));
  }
  if(def.grass?.length) grass(c, placers, voxels);
  // 预设中已通过的株不再筛。逐件建图，避免把两件之间悬空的那一段也算成实心。
  const original = new Map(solids.map(o=>[o,o.matrixWorld.clone()]));
  const refresh = (current=solids) => {
    if(!placers.length) return;
    const obstacles = current.filter(o=>!original.get(o)?.equals(o.matrixWorld)).map(o=>{
      if(!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      return { box:o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld), occ:buildOccupancy([o]) };
    });
    placers.forEach(f=>f(obstacles));
  };
  return { refresh, vox:()=>voxels.flatMap(f=>f()) };
}

/** 散布圆伸出玻璃的部分折回来：草一直长到玻璃根，边上还略密 */
const fold = (v, l) => { const o = Math.abs(v)-l; return o>0 && o<0.12 ? Math.sign(v)*(l-o) : v; };

/** 针状叶草毯：单叶是带中脊的弯刃，8 种弯曲；规格里针状叶不要求扫描贴图 */
function grass({ def, terrain, rng, add, stats, occ, pebbles=[] }, placers, voxels){
  const V = 8, geos = Array.from({ length:V }, ()=>{
    const n = 9, p = [], nn = [], t = [], id = [], bend = 0.25+0.75*rng(), tw = (rng()-0.5)*1.6, w0 = 0.018+0.010*rng();
    for(let i=0;i<=n;i++){
      const u = i/n, y = Math.sin(u*1.35)/Math.sin(1.35)*(1-0.12*bend*u), x = bend*0.55*u*u, w = w0*(1-u**3)*(0.7+0.6*u*(1-u)*2), a = tw*u, c = Math.cos(a), s = Math.sin(a);
      for(const k of [-1,0,1]){ p.push(x+(k===0 ? w*0.35 : 0)+k*w*s, y, k*w*c); nn.push(c-k*0.45*s, 0.25*u, -s-k*0.45*c); t.push(k*0.5+0.5, u); }
      if(i<n) for(const k of [0,1]){ const q = i*3+k; id.push(q,q+3,q+1,q+1,q+3,q+4); }
    }
    const b = new BufferGeometry(); b.setAttribute('position', new Float32BufferAttribute(p,3)); b.setAttribute('normal', new Float32BufferAttribute(nn,3)); b.setAttribute('uv', new Float32BufferAttribute(t,2)); b.setIndex(id); return b;
  });
  const by = geos.map(()=>/** @type {any[]} */ ([])), e = new Euler(), q = new Quaternion(), v = new Vector3(), s3 = new Vector3(), m4 = new Matrix4();
  for(const r of def.grass) for(let i=0;i<r.n;i++){
    const a = rng()*6.2832, d = Math.sqrt(rng())*(0.85+0.3*vnoise(Math.cos(a)*2+r.x*5, Math.sin(a)*2+9)), x = fold(r.x+Math.cos(a)*d*r.rx, HX-0.003), z = fold(r.z+Math.sin(a)*d*r.rz, HZ-0.014);
    if(Math.abs(x)>HX-0.003 || Math.abs(z)>HZ-0.014 || terrain.path(x,z)>0.4) continue; const y = terrain.bedY(x,z); if(occ.inside(x,y+0.01,z) || occ.inside(x,y+r.h*0.5,z) || pebbles.some(s=>Math.hypot(s[0]-x,s[2]-z)<s[3]*1.25+r.h*0.12)) continue;   // 碎石上不长草，叶子弯下来也不穿过去
   
    const h = r.h*(0.55+0.75*rng())*(1.1-0.4*d), e0 = [(rng()-0.5)*0.5, rng()*6.28, (rng()-0.5)*0.5], k = Math.floor(rng()*V);
    // 紧挨前玻璃的草往缸里弯，不戳出去。挨着侧玻璃的顺着玻璃倒，越过去的在顶点里压平：都往里弯，镜像里就分成一道中缝
    const nx = Math.abs(x)>HX-0.02-h*0.6, nz = Math.abs(z)>HZ-0.02-h*0.6; if(nx) e0[1] = (Math.sin(e0[1])<0 ? -1 : 1)*Math.PI/2+0.75*Math.cos(e0[1]); if(nz && -Math.sin(e0[1])*z>0) e0[1] = -e0[1]; if(nx || nz){ e0[0] *= 0.3; e0[2] *= 0.3; }
    by[k].push({ x, z, h, e:e0, a:[rng(), h, 0.6+0.7*rng(), rng()] });
  }
  const C = def.grass[0].col ?? [[0.045,0.085,0.016],[0.135,0.215,0.036]];
  const ph = varying(attribute('aPh','vec4')), u = uv(), rib = smoothstep(0.0,0.22,u.x.sub(0.5).abs());
  const fleck = noise3(vec3(u.x.mul(3),u.y.mul(26),ph.x.mul(90))), col = mix(vec3(...C[0]), vec3(...C[1]), pow(u.y,float(1.3))).mul(mix(vec3(0.8,0.85,0.9), vec3(1.2,1.08,0.8), ph.w)).mul(fleck.mul(0.3).add(0.85));
  const limitSway = p => vec3(p.x.clamp(0.0008-HX, HX-0.0008), p.yz);
  const mat = gMaterial({ albedo:col.clamp(0.02,0.8), rough:mix(float(0.56), float(0.30), pow(u.y,float(1.4))).mul(fleck.mul(0.5).add(0.75)), ao:smoothstep(-0.1,0.6,u.y).mul(0.55).add(0.45), trans:mix(float(0.35),float(0.8),rib).mul(0.9), sway:swayOf(1, 0.028, 2), limitSway });
  const at = o => m4.compose(v.set(o.x, terrain.bedY(o.x,o.z)-0.008, o.z), q.setFromEuler(e.set(...o.e)), s3.setScalar(o.h)), cut = bins(geos, by, HX, HZ, 6, 2), b = batch(cut.variants, cut.by, mat, { aPh:{ size:4, of:o=>o.a } }, at); if(!b) return;
  b.mesh.layers.set(DYN_LAYER); add(b.mesh, null, null, 'grass'); placers.push(replant(b.mesh, cut.by, at, stats, 'grass', 0));
  geos.forEach((geo,k)=>voxels.push(()=>by[k].filter((o,i)=>i%3===0 && !o.hidden).map(o=>({ position:geo.attributes.position.array, index:geo.index.array, matrix:at(o).toArray(), albedo:C[1].map((x,i)=>(x+C[0][i])*0.5), coverage:3, leaf:true }))));
  stats.variants.grass = { 独立:V, 镜像:0 }; stats.instances.grass = by.reduce((s,b)=>s+b.length,0);
}
