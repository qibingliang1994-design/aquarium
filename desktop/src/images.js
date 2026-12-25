/* ================================================================
 * 折射像的绘制代理：缸内每个物件在每张像（入射面 × 镜像面）里各有一个代理，共享几何、材质和实例矩阵，
 * 只是 slot 不同。这样所有像能在同一个 render pass 里画完，省掉 4K G-buffer 反复装载 / 存回
 * 每帧在 CPU 上按"视位置"剔除，并按像的种类选几何档位（镜像、远处用减面版）
 * ================================================================ */
import { Box3, Frustum, Group, InstancedMesh, Matrix4, Mesh, Sphere, Vector3, WebGPUCoordinateSystem } from 'three/webgpu';
import { HX, WY } from './dims.js';
import { boxEnters, imageRects, warpPoint } from './optics.js';

export const IMAGE_LAYER = 4, MAX_IMAGES = 15;
/** 绘制次序：石头不透明、块头大，先画能挡掉身后大片细叶的着色（苔石山缸近景省约 0.8 ms，其余缸持平或略省）；片元最贵的底床、背膜最后 */
const ORDER = { rockHi:-1, rockLo:-1, plant:0, grass:1, fish:1, bubble:1, mote:1, food:1, lure:1, wood:2, moss:2, pebble:4, grain:5, bed:6, film:7 };

/** 毫米级的东西：二次镜像只占几条窄边，里面不画它们 */
const SMALL = new Set(['grain','pebble','grass','moss','mote','bubble']);

/** 直视的石头在屏幕上的半径（像素）小于它就画减面版：三角形已经比像素密，减面误差只有一两个像素 */
const ROCK_PX = 150;
/** 自己会动的东西：建图时量的盒子不作数 */
const MOVING = new Set(['fish','bubble','mote','food','lure']);

/** @param {Group} interior 原件（只参与阴影） */
export function createImages(interior){
  const root = new Group(); root.name = 'images';
  /** 合批的每一段各算一个世界包围盒：取该段所有实例。不是实例的（自然水域的水底）按格子分段，矩阵只有一份 */
  const box1 = new Box3(), mt = new Matrix4(), measurePart = (o, p) => { const box = new Box3(); for(let i=0;i<p.n;i++){ if(o.isInstancedMesh) o.getMatrixAt(p.start+i, mt); else mt.copy(o.matrix); box.union(box1.copy(p.src.boundingBox).applyMatrix4(mt)); } return { p, box, s:box.getBoundingSphere(new Sphere()), cross:box.max.y>WY }; };
  const measure = o => {
    if(o.parts){ const parts = o.parts.map(p=>measurePart(o,p)); return { parts, lods:o.parts.some(p=>p.lod>0), cross:parts.some(p=>p.cross) }; }
    const inst = o.isInstancedMesh; if(inst){ o.computeBoundingSphere(); o.computeBoundingBox(); } else { if(!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); if(!o.geometry.boundingBox) o.geometry.computeBoundingBox(); }
    const s = (inst ? o.boundingSphere : o.geometry.boundingSphere).clone(), box = new Box3(); if(inst) box.copy(o.boundingBox); else { s.applyMatrix4(o.matrix); box.copy(o.geometry.boundingBox).applyMatrix4(o.matrix); }
    return { s, box:MOVING.has(o.name) ? null : box, cross:box.max.y>WY && o.name!=='film' };                       // 跨水线的在 [0,0] 里再画一次水上那段
  };
  /** 连续编号合成一段，一条鱼在这张像里看不见就不提交。编号不变，个体的长相与相位也就不变 */
  const whole = (c, w) => { c.drawn.length = 0; c.drawn.push({ first:0, count:c.userData.src.opaque ?? c.geometry.index.count, start:0, n:w.n }); };
  const src = interior.children.map(o=>({ o, inst:/** @type {any} */ (o).isInstancedMesh, m:measure(o) }));
  for(const { o, m } of src) m.pick = src.find(q=>q.o===/** @type {any} */ (o).fine)?.m;       // 细、粗两版用同一个球判断，不会都画或都不画
  const slots = Array.from({ length:MAX_IMAGES }, (_,k)=>{
    const slot = { pane:0, mirror:0, rect:/** @type {number[]|null} */ (null), items:/** @type {any[]} */ ([]) };
    for(const { o, inst, m } of src){
      // InstancedMesh 构造时会给每个实例填一份单位矩阵。代理从第一帧就和原件共用矩阵。
      const c = inst ? new InstancedMesh(o.geometry, o.material, 0) : new Mesh(o.geometry, o.material);
      if(inst){ c.instanceMatrix = o.instanceMatrix; c.count = o.count; }
      if(o.parts){ c.parts = o.parts; c.drawn = []; }
      c.matrixAutoUpdate = false; c.matrix = o.matrix; c.frustumCulled = false; c.name = o.name; c.layers.set(IMAGE_LAYER); c.renderOrder = k*10+(ORDER[o.name] ?? 6); c.userData = { slot, src:o };
      if(o.swarm){ c.drawn = []; whole(c, o.swarm); }
      root.add(c); slot.items.push({ c, m });
    }
    return slot;
  });
  let every = false, rectKey = '', rects = /** @type {any[]} */ ([]); const crop = new Matrix4(), fr = new Frustum(), v = new Vector3(), eye = new Vector3(), sp = new Sphere(), one = new Sphere(), blo = [0,0,0], bhi = [0,0,0], cuts = new Map();
  /** 颗粒按半径从大到小排：屏幕半径不到一两个像素的画了也只是噪点，贴图已有同样的颗粒 */
  const thin = (key, r, min) => { let h = cuts.get(key); if(!h) cuts.set(key, h = {}); let lo = 0, hi = r.n; while(lo<hi){ const m = lo+hi>>1; if(r.radii[m]>min) lo = m+1; else hi = m; } return Object.assign(h, r, { n:lo }); };
  return {
    root, slots,
    /** 物件挪动后重算包围球与是否跨水线（代理与原件共享矩阵，不必同步）。only 筛出动过的原件，拖动中只算那几件 */
    refresh(/** @type {((o:any)=>boolean)=} */ only){ for(const r of src) if((!only || only(r.o)) && !MOVING.has(r.o.name)) Object.assign(r.m, measure(r.o)); },
    /** 预编译用：不剔除，全部折射像的全部物件都算可见。不然第一次转到侧面才现编，要卡半秒 */
    showAll(on){ every = on; rectKey = ''; },
    /** @param {[number,number][]} imgs @param {number[]} cam @param {import("three").Matrix4} vp @param {number} pxPerUnit */
    update(imgs, cam, vp, pxPerUnit){
      if(every){ for(const { items } of slots) for(const { c } of items){ c.visible = c.userData.src.visible; if(c.userData.src.swarm) whole(c, c.userData.src.swarm); } return 0; }
      let drawn = 0; const key = vp.elements.join(); if(key!==rectKey){ rectKey = key; rects = imageRects(imgs, cam, vp.elements); }
      slots.forEach((slot,k)=>{
        const im = imgs[k]; if(!im){ for(const { c } of slot.items) c.visible = false; return; }
        const [p,m] = im, direct = m===0, minor = m>3 || m>0 && (p===2 || p===3 || p===4); slot.pane = p; slot.mirror = m;
        // 只在这张像真正占据的屏幕矩形里剔除与光栅化（裁剪框由 batch.js 设到 pass 上）
        const R = slot.rect = rects[k]; if(R && R[2]<=R[0]){ for(const { c } of slot.items) c.visible = false; return; }
        if(R) crop.set(2/(R[2]-R[0]),0,0,-(R[2]+R[0])/(R[2]-R[0]), 0,2/(R[3]-R[1]),0,-(R[3]+R[1])/(R[3]-R[1]), 0,0,1,0, 0,0,0,1).multiply(vp); fr.setFromProjectionMatrix(R ? crop : vp, WebGPUCoordinateSystem);
        const seen = s => { const P = s.center.toArray(); if(m===1 || m>3) P[1] = 2*WY-P[1]; if(m===2 || m===4) P[0] = 2*HX-P[0]; else if(m===3 || m===5) P[0] = -2*HX-P[0]; return fr.intersectsSphere(sp.set(v.fromArray(warpPoint(P, cam, p)), s.radius*1.3+0.06)); };
        /** 入水点落不到这面玻璃上的不画。水面反射会把上下翻过来，左右玻璃同理 */
        const enters = (b, r) => { const lo = b.min.toArray(blo), hi = b.max.toArray(bhi), flip = (i, w) => { const t = lo[i]; lo[i] = w-hi[i]; hi[i] = w-t; }; if(m===1 || m>3) flip(1, 2*WY); if(m===2 || m===4) flip(0, 2*HX); else if(m===3 || m===5) flip(0, -2*HX); return boxEnters(lo, hi, cam, p, 0.06+r*0.15); };
        // 视线贴着水面时折射把像拉得很开，按球心估的位置不可靠。分箱的草和单条鱼半径小，盖不住这点误差 → 这时不细剔
        const graze = Math.abs(cam[1]-WY)<0.45, fine = s => graze || seen(s);
        for(const { c, m:M } of slot.items){
          let on = c.userData.src.visible && !(p===0 && !M.cross) && !(minor && SMALL.has(c.name));
          if(on && c.name==='mote' && !direct) on = false;
          if(on && (c.name==='rockHi' || c.name==='rockLo')) { const S = M.pick?.s; on = (c.name==='rockHi')===(direct && !(S && S.radius*pxPerUnit<ROCK_PX*Math.max(eye.fromArray(cam).distanceTo(S.center)-S.radius, 0.1))); }
          if(on && c.parts){
            c.drawn.length = 0;
            for(const { p:r, s, box, cross } of M.parts){
              if(p===0 && !cross || !(c.name==='grain' ? seen : fine)(s) || !enters(box, s.radius)) continue;
              if(c.name==='grain'){ const px = pxPerUnit/Math.max(v.distanceTo(eye.fromArray(cam))-s.radius, 0.1); if(r.lod!==(direct && px*0.02>=70 ? 0 : direct && px*0.02>=24 ? 1 : 2)) continue; const q = k*512+c.drawn.length, g = thin(q, r, (direct ? 1.5 : 2.6)/px); g.far = v.distanceTo(eye); if(g.n) c.drawn.push(g); }
              else if((r.lod>0)===(!direct && M.lods)){                                 // 有减面版的：镜像里用减面版。同一变体挨着的几箱并成一次提交
                const o = c.drawn[c.drawn.length-1]; if(o && o.first===r.first && o.start+o.n===r.start) c.drawn[c.drawn.length-1] = { first:r.first, count:r.count, start:o.start, n:o.n+r.n }; else c.drawn.push(r);
              }
            }
            on = c.drawn.length>0; if(on && c.name==='grain') c.drawn.sort((a,b)=>a.far-b.far);
          } else if(on && c.drawn){
            const { a, stride, n, R:far } = c.userData.src.swarm, count = c.userData.src.opaque ?? c.geometry.index.count; let run = null; c.drawn.length = 0;
            for(let i=0;i<n;i++){ const o = i*stride; one.center.set(a[o], a[o+1], a[o+2]); one.radius = a[o+3]*far; if(!fine(one)){ run = null; continue; } if(run) run.n++; else c.drawn.push(run = { first:0, count, start:i, n:1 }); }
            on = c.drawn.length>0;
          } else if(on) on = seen(M.s) && (!M.box || enters(M.box, M.s.radius));
          c.visible = on; if(on) drawn++;
        }
      });
      return drawn;
    },
  };
}
