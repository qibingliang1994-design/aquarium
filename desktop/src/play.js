/* 陪伴：声音、敲玻璃（自然水域是拍水）、认鱼、逗鱼。都不记数、不给任务；鱼的反应由鱼群模拟自己给，这里只负责触发 */
import { Vector3 } from 'three';
import { cm, HX, HZ, OPEN, WY } from './dims.js';
import { createCard } from './fish/card.js';
import { pickFish } from './fish/ident.js';
import { lureSpot } from './lure.js';
import { entryPane, warpPoint } from './optics.js';
import { onPlane, waterRay } from './pick.js';
import { createSound } from './sound.js';

/** 两下算双击的间隔（毫秒）和允许的位移（像素）；受惊几秒后平静 */
const DOUBLE = 260, SLOP = 30, CALM = 2.4, HALO = cm(3);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/** @param {{ def:any, data:any, save:()=>void, dom:HTMLElement, camera:any, fish:any, lure:any, drop:(x:number,z:number)=>void, ripple?:(x:number,z:number)=>void }} o drop 撒一撮鱼食；ripple 水面起一圈波；save 写存档 */
export function createPlay({ def, data, save, dom, camera, fish, lure, drop, ripple }){
  const sound = createSound({ air:!!def.air, wild:OPEN, flow:!!def.land?.flow, seed:def.seed, HX }), field = fish.space.field, v = new Vector3(), side = new Vector3();
  let fear = 0, card = /** @type {ReturnType<typeof createCard>|null} */ (null), last = { t:-1e9, x:0, y:0, timer:0 };
  /** 屏幕上的点 → 水里的射线，没点到缸返回 null @param {number} x @param {number} y */
  const dirAt = (x, y) => { const r = dom.getBoundingClientRect(); return v.set((x-r.left)/r.width*2-1, 1-(y-r.top)/r.height*2, 0.5).unproject(camera).sub(camera.position).normalize().toArray(); }, rayAt = (x, y) => { const r = waterRay(camera.position.toArray(), dirAt(x, y)); return r && OPEN && def.land.edge(r.o[0], r.o[2])>0 ? null : r; };          // 点在岸上不算点到水
  /** 缸里的点看上去在屏幕哪里（按折射后的位置） @param {{ x:number, y:number, z:number }} p @returns {number[]|null} */
  const project = p => {
    const c = camera.position.toArray(), P = [p.x,p.y,p.z], n = Math.hypot(P[0]-c[0], P[1]-c[1], P[2]-c[2]), pane = entryPane(c, P.map((q,i)=>(q-c[i])/n)); v.fromArray(warpPoint(P, c, clamp(pane, 1, 4))).project(camera); if(v.z>1) return null;
    const r = dom.getBoundingClientRect(); return [r.left+(v.x+1)/2*r.width, r.top+(1-v.y)/2*r.height];
  };
  /** @param {{ o:number[] }} ray 敲在视线进水的那一点 */
  function knock(ray){ card?.hide(); fear = 1; fish.startle(new Vector3(...ray.o)); if(!OPEN){ sound.knock(ray.o[0]); return; } ripple?.(ray.o[0], ray.o[2]); sound.slap(ray.o[0]); }
  function feed(/** @type {{ o:number[], d:number[] }} */ ray){ const q = onPlane(ray, WY), [x,z] = OPEN ? [ray.o[0], ray.o[2]] : q && ray.d[1]>0 ? q : [ray.o[0]+ray.d[0]*HZ, ray.o[2]+ray.d[2]*HZ]; drop(clamp(x,-HX,HX), clamp(z,-HZ,HZ)); }
  lure.onNibble = () => sound.sip(lure.p.x);
  addEventListener('pointerdown', ()=>sound.resume()); addEventListener('keydown', ()=>sound.resume());
  dom.addEventListener('pointermove', e=>{ if(lure.on) point(e); });
  const point = (/** @type {{ clientX:number, clientY:number }} */ e) => { const r = rayAt(e.clientX, e.clientY); if(r) lure.aim(lureSpot(r), field); };
  return {
    sound, project, dirAt, rayAt,
    /** 鱼卡要登记到玻璃舞台上，舞台比按钮晚建 @param {any} stage @param {()=>number} room 主栏左缘 */
    mount(stage, room){ card = createCard({ stage, project, room }); return card.root; },
    get fear(){ return fear; }, get card(){ return card; },
    /** 点了一下缸：点到鱼认鱼，点到水撒食，快速两下敲玻璃。撒食等一小会儿，免得双击时先撒一把 @param {number} x @param {number} y @returns {boolean} 有没有点到缸 */
    click(x, y){
      const now = performance.now(), ray = rayAt(x, y); if(!ray){ card?.hide(); return false; }
      if(now-last.t<DOUBLE && Math.hypot(x-last.x, y-last.y)<SLOP){ clearTimeout(last.timer); last.t = -1e9; knock(ray); return true; }
      last = { t:now, x, y, timer:0 }; const hit = pickFish(ray, fish.schools, field);
      if(hit) card?.show(hit, x, y); else if(card?.open) card.hide(); else last.timer = window.setTimeout(()=>feed(ray), DOUBLE); return true;
    },
    /** @param {boolean} on */
    listen(on){ data.sound = on; sound.set(on); save(); },
    /** @param {boolean} on */
    tease(on){ lure.set(on); dom.style.cursor = on ? 'none' : ''; },
    hide(){ card?.hide(); },
    /** 光点在画面上的位置、光晕半径和强度，写进 out @param {any} out */
    spark(out){
      if(!lure.shine){ out.w = 0; return; }
      const a = project(lure.p); side.setFromMatrixColumn(camera.matrixWorld, 0).multiplyScalar(HALO).add(lure.p); const b = project(side); if(!a || !b){ out.w = 0; return; }
      const r = dom.getBoundingClientRect(); out.set((a[0]-r.left)/r.width, (a[1]-r.top)/r.height, Math.max(1e-3, Math.hypot(b[0]-a[0], b[1]-a[1])/r.height), lure.shine);
    },
    /** 交给鱼群的缸况 */
    env:() => ({ fear, lure:lure.k>0.02 ? lure : null, onEat:(s, i)=>sound.sip(s.pos[i].x) }),
    /** @param {number} dt */
    update(dt){ fear = Math.max(0, fear-dt/CALM); card?.update(dt); },
  };
}
