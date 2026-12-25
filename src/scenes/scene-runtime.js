// @ts-check
import * as THREE from 'three';
import { clamp } from '../utils.js';
import { contactFeet, createGravel } from './bed-contact.js';
import { groundY } from '../scene/ground.js';
import { School } from '../entities/fish/school.js';
import { buildItem, disposeItem } from './catalog.js';
import { createItemBatch } from './item-batch.js';
import { createItemPool } from './item-pool.js';
import { createContactShadows } from './contact-shadow.js';
import { THEMES } from './themes.js';
import { TANK_STYLES, isNatural } from './tank-styles.js';
import { cloneDoc } from './scene-doc.js';
import { createFishRuntime } from './fish-runtime.js';
import { createSceneEnv } from './scene-env.js';
import { ITEM_META } from './item-meta.js';
import { boundsFor } from './tank-bounds.js';
import { footprintOf, reachOf, rangeIn, symRange, clampTo } from './item-reach.js';
import { shoreLod, plantKeep, plantTier } from '../systems/shore-lod.js';
import { plantDetail, fitPlant } from './items/plants.js';
import { lanternGlow, fireflyMat } from './items/shore.js';
import { waterlineOf } from '../scene/rock-ripples.js';

/* ================================================================
 * 场景运行时：把场景文档落到 three 场景里，并做增量更新
 * - 物件：每件一个根节点（userData.itemId），移动/旋转/缩放只改变换，换 seed/type 才重建
 * - obstacles / schools 数组原地修改（鱼群、识鱼卡片等持有的是同一个引用）
 * - air：第一个气石的位置（气泡发射点），没有气石时 air.on=false
 * - 鱼群与饲养的生命周期在 fish-runtime.js（饲养存档按场景隔离，切场景时落盘旧的、读取新的）
 * - 缸型 / 玻璃裁剪面 / 主题在 scene-env.js
 * ================================================================ */

/** 光合作用旺、会冒细气泡的水草 */
const PEARLERS=new Set(['red','rotala','pearl','star','stemGreen','carpet','hairgrass']);
/** 露出水面会绕流的石头 */
const ROCKS=new Set(['rock','rockTall','rockLow','mossRock','slate','taihu']);
/** 能被附着的硬物 */
const PERCH_HOSTS=new Set(['liveRock','reefArch','rock','rockTall','rockLow','mossRock','slate','taihu','rootWood','logWood','branchWood','wood','fallenWood','crownWood']);

/** @param {any} opts */
export function createSceneRuntime({ tankGroup, tank, glbMap, schools, obstacles, air, renderer, onTheme, onTank, onSchools, onItems, canSave, level=0 }){
  const itemsGroup=new THREE.Group();
  itemsGroup.name='scene-items';
  tankGroup.add(itemsGroup);
  // 静态物件绘制批处理：同材质网格合批（Draw Calls 大减）；编辑器打开时拆批恢复逐件交互
  const batch=createItemBatch({ renderer, parent:itemsGroup });
  const rootsOf=()=>[...live.values()].map((/** @type {any} */ e)=>e.root);
  /** @type {Map<string, { item:any, root:THREE.Group, local:{c:THREE.Vector3,r:number}[], holes:{c:THREE.Vector3,w:number,h:number,len:number}[], ext:{x:number,z:number}, fp:number[], lim:import('./item-reach.js').Range, shadow?:import('./contact-shadow.js').ContactHandle|null }>} */
  const live=new Map();
  /** 鱼能穿过的洞（礁拱、石桥），世界坐标，原地更新 @type {import('../entities/fish/habits.js').Passage[]} */
  const passages=[];
  /** @type {any} */ let doc=null;
  let shoreLevel=level;                          // 画质锁在低档时，第一次建缸就直接用低档的水草
  plantDetail.tier=plantTier(level);

  const scatter=createGravel(tankGroup);
  const boxOf=()=>boundsFor(doc?.tank ?? 'classic');
  /** 玻璃内壁（小精灵吸附用）；自然水域没有玻璃 */
  const glassOf=()=>isNatural(doc?.tank ?? 'classic') ? null : boxOf().glassInner;

  // 环境：缸型外壳 + 玻璃裁剪面 + 主题（scene-env.js）
  const env=createSceneEnv({ tank, renderer, onTheme, onTank });
  const contact=createContactShadows(tankGroup, groundY, env.clip);

  /* ---------- 物件 ---------- */
  // 物件局部满幅（含 InstancedMesh 的每个实例）：build 时根节点还没有变换，量出来的就是本体的包络
  function localExtents(/** @type {any} */ object){
    const box=new THREE.Box3();
    object.updateMatrixWorld(true);
    object.traverse((/** @type {any} */ o)=>{
      if(o.isInstancedMesh){ if(!o.boundingBox) o.computeBoundingBox(); box.union(o.boundingBox.clone().applyMatrix4(o.matrixWorld)); }
      else if(o.geometry){ if(!o.geometry.boundingBox) o.geometry.computeBoundingBox(); box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)); }
    });
    return { x:Math.max(Math.abs(box.min.x),Math.abs(box.max.x)), z:Math.max(Math.abs(box.min.z),Math.abs(box.max.z)) };
  }
  /** 中心点允许范围（区间，各方向分别算）：
   *  - 硬物（石头、沉木、珊瑚、器材……）：按真实俯视轮廓（item-reach.js）贴着玻璃内壁，一个顶点都不探出去
   *  - 水草是软的：叶尖可以贴着玻璃（真缸后景草都顶着后玻璃长），只按包围盒的 55% 让开——外圈斜伸的叶会把包络撑得很大，
   *    全量让开会把后景草整丛挤到缸中间；越过玻璃的叶尖由裁剪面切掉（setClip），看上去是顶在玻璃上
   *  - 岸边物件在 shore 大于水面摆放框时改收到岸线内。数据侧估算见 item-meta.placeLimits */
  function limitsOf(/** @type {any} */ e){
    const it=e.item, meta=ITEM_META[it.type], b=boxOf();
    const land=!!meta?.land && (b.shore.x>b.place.x+1e-4 || b.shore.z>b.place.z+1e-4);
    if(meta?.group!=='plant' && !land) return rangeIn(reachOf(e.fp, it.rot, it.s), b.glassInner, b.place);
    const c=Math.abs(Math.cos(it.rot)), sn=Math.abs(Math.sin(it.rot)), kx=land ? 1 : 0.55;
    const hx=(e.ext.x*c+e.ext.z*sn)*it.s*kx+0.03, hz=(e.ext.x*sn+e.ext.z*c)*it.s*kx+0.03;
    if(land) return symRange({ x:Math.max(0.15, b.shore.x-hx), z:Math.max(0.15, b.shore.z-hz) });
    return symRange({ x:Math.min(b.place.x, Math.max(0.15, b.glassInner.x-hx)),
                      z:Math.min(b.place.z, Math.max(0.15, b.glassInner.z-hz)) });
  }
  function constrain(/** @type {any} */ e){
    const it=e.item;
    e.lim=limitsOf(e);
    const q=clampTo(e.lim, it.x, it.z);  // 写回运行时副本：旧存档里贴边的物件在这里被拉回缸内，
    it.x=q.x; it.z=q.z;                   // 接地暗斑也跟着钳制后的位置贴沙面
  }
  const ray=new THREE.Raycaster(), down=new THREE.Vector3(0,-1,0), hitN=new THREE.Vector3(), tiltQ=new THREE.Quaternion(), UP=new THREE.Vector3(0,1,0);
  /** 附着：从正上方往下找可附着的硬物，返回落点高度与表面朝向；下面没有石头就返回 null，照常落在砂面
   * @param {any} it @returns {{ y:number, n:THREE.Vector3 }|null} */
  function perchOn(it){
    // 直接坐在砂上的硬物都算；叠放的礁石只认文档里排在自己前面的，避免互相垫高
    const all=[...live.values()], at=all.findIndex(e=>e.item.id===it.id);
    const hosts=all.filter((e, i)=>i!==at && PERCH_HOSTS.has(e.item.type) && (!e.item.perch || i<at)).map(e=>e.root);
    if(!hosts.length) return null;
    const r=0.035*it.s, n=new THREE.Vector3();
    let sum=0, k=0, top=-Infinity;
    // 取中心和四周五点：高度求平均，朝向取各点法线之和，落在尖棱上也不会歪到一边
    for(const [dx, dz] of [[0,0],[r,0],[-r,0],[0,r],[0,-r]]){
      ray.set(hitN.set(it.x+dx, 3, it.z+dz), down);
      const hit=ray.intersectObjects(hosts, true).find(h=>h.face && !h.object.userData.mossShell && !(/** @type {any} */ (h.object).isInstancedMesh));
      if(!hit?.face) continue;
      sum+=hit.point.y; k++; top=Math.max(top, hit.point.y);
      n.add(hitN.copy(hit.face.normal).transformDirection(hit.object.matrixWorld));
    }
    if(!k || top<groundY(it.x,it.z)+0.02) return null;
    return { y:sum/k, n:n.normalize() };
  }
  function place(/** @type {any} */ e){
    const it=e.item, seat=it.perch ? perchOn(it) : null;
    let y=groundY(it.x,it.z), tilt=0;
    if(it.type==='wood' || it.type==='fallenWood'){
      const [a,b]=contactFeet(it);
      const left=groundY(a.x,a.z), right=groundY(b.x,b.z);
      tilt=Math.atan2(right-left,Math.hypot(b.x-a.x,b.z-a.z));   // 两个落点各自贴地：倒木一头在岸、一头在水底
      y=(left+right)*0.5;
    }else if(it.type==='branchWood' || it.type==='logWood'){
      const [a]=contactFeet(it);
      y=groundY(a.x,a.z);
    }else if(it.type==='rock' || it.type==='liveRock' || it.type==='mossRock' || it.type==='reefArch'){
      y-=it.s*(it.type==='liveRock'?0.034:0.018);
    }
    e.root.position.set(it.x, y, it.z);
    e.root.rotation.set(0, it.rot, tilt);
    if(seat){                                     // 根部略埋进石面，半顺着石面的朝向长（珊瑚总往亮处抬头）
      y=e.root.position.y=seat.y-0.012*it.s;
      hitN.copy(seat.n).lerp(UP, 0.55).normalize();
      e.root.quaternion.premultiply(tiltQ.setFromUnitVectors(UP, hitN));
    }
    e.root.scale.setScalar(it.s);
    const obj=e.root.children[0], c=Math.cos(it.rot), sn=Math.sin(it.rot);
    const localY=(/** @type {number} */ lx, /** @type {number} */ lz)=>
      (groundY(it.x+(lx*c+lz*sn)*it.s, it.z+(-lx*sn+lz*c)*it.s)-y)/it.s;
    const water=(boxOf().waterY-y)/it.s;
    obj.userData.onPlace?.(water,localY);
    obj.userData.onGround?.(localY);
    // 每株按自身根部贴坡，包括当前画质档尚未显示的实例。
    const plant=obj.userData.plant;
    if(plant || it.type==='reeds'){
      const a=obj.instanceMatrix.array;
      for(let j=0;j<a.length;j+=16){
        a[j+13]=(localY(a[j+12],a[j+14])-0.018)/obj.scale.y;
        // 后景堆高后，沉水草按每株可用水深限高。移回深水时从原始株高恢复。
        if(plant){
          const room=water-a[j+13], h=plant.heights[j/16];
          const tip=0.94+0.04*Math.sin(obj.geometry.attributes.aPhase.getX(j/16));
          a[j+5]=room>0 ? Math.min(h,room*tip/obj.geometry.boundingBox.max.y) : h;
        }
      }
      obj.instanceMatrix.needsUpdate=true;
      obj.boundingSphere=obj.boundingBox=null;
    }
    e.root.updateMatrix();
    e.root.updateMatrixWorld(true);
    if(!seat) e.shadow=contact.fit(it, e.shadow ?? null);   // 接地暗斑跟着位置/缩放重贴沙面
    else if(e.shadow){ contact.remove(e.shadow); e.shadow=null; }
  }
  /** 只由种类和种子决定的部分。建得慢的退场后留在池里，切回来直接取 */
  const pool=createItemPool();
  function shapeOf(/** @type {any} */ item){
    const kept=pool.take(item.type, item.seed);
    if(kept) return kept;
    const { object, obstacles:local, passages:holes=[] }=buildItem(item.type, item.seed);
    env.clipMaterials(object);
    return { object, local, holes, ext:localExtents(object), fp:object.userData.plant ? [0,0] : footprintOf(object) };   // 水草的摆放范围只用 ext（limitsOf）
  }
  function build(/** @type {any} */ item){
    const { object, local, holes, ext, fp }=shapeOf(item);
    const root=new THREE.Group();
    root.matrixAutoUpdate=false;                 // 变换只在 place() 里更新
    root.userData.itemId=item.id;
    root.add(object);
    itemsGroup.add(root);
    return { item:{ ...item }, root, local, holes, ext, fp };
  }
  function destroy(/** @type {any} */ e){
    e.root.removeFromParent(); disposeItem(e.root); if(e.shadow) contact.remove(e.shadow);
    pool.put(e.item.type, e.item.seed, { object:e.root.children[0], local:e.local, holes:e.holes, ext:e.ext, fp:e.fp });
  }

  // 物件局部障碍 → 世界障碍；同时刷新气泡发射点
  function refreshDerived(){
    obstacles.length=0; passages.length=0;
    for(const e of live.values())
      for(const o of e.local) obstacles.push({ c:o.c.clone().applyMatrix4(e.root.matrix), r:o.r*e.item.s });
    for(const e of live.values()) for(const g of e.holes)       // 洞沿物件局部 z 穿行
      passages.push({ c:g.c.clone().applyMatrix4(e.root.matrix), n:new THREE.Vector3(Math.sin(e.item.rot), 0, Math.cos(e.item.rot)),
        w:g.w*e.item.s, h:g.h*e.item.s, len:g.len*e.item.s });
    if(tank.flowing) tank.setWetRocks([...live.values()].filter(e=>ROCKS.has(e.item.type)).flatMap(e=>{ const o=/** @type {any} */ (e.root.children[0]); return waterlineOf(o.isMesh ? o : o.children[0], boxOf().waterY) ?? []; }));
    const first=[...live.values()].find((/** @type {any} */ e)=>e.item.type==='airstone');
    air.on=!!first;
    if(first){ air.x=first.item.x; air.z=first.item.z; }
  }

  /** 让场景里的物件与列表一致（新增/删除/移动/重建），保持文档顺序 */
  function syncItems(/** @type {any[]} */ items){
    const keep=new Set(items.map((/** @type {any} */ it)=>it.id));
    for(const [id,e] of live) if(!keep.has(id)){ destroy(e); live.delete(id); }
    const next=new Map();
    for(const it of items){
      /** @type {any} */ let e=live.get(it.id);
      if(e && (e.item.type!==it.type || e.item.seed!==it.seed)){ destroy(e); e=null; }
      if(!e) e=build(it);
      else e.item={ ...it };
      constrain(e);
      next.set(it.id, e);
    }
    live.clear();
    for(const [id,e] of next) live.set(id,e);
    pool.trim();
    settle();
  }

  // 顺序很重要：按真实包络钳位 → 压出沙窝 → 重贴物件和碎石 → 更新避障与批处理。
  function settle(){
    const feet=Array.from(live.values()).flatMap(e=>e.item.perch ? [] : contactFeet(e.item));
    const changed=tank.sculpt(feet);
    scatter(feet,(THEMES[doc.theme] ?? THEMES.fresh).gravel,boxOf().glassInner,!!TANK_STYLES[doc.tank]?.bowl);
    for(const e of live.values()) if(!e.item.perch) place(e);
    for(const e of live.values()) if(e.item.perch) place(e);   // 石头就位后再附着
    refreshDerived();
    batch.resync(rootsOf(),changed);           // 贴坡后的卵石和砂路顶点也会变化
    applyShore(shoreLevel);
    onItems?.();
  }

  /** 植被按画质档减实例：岸边草叶 / 枫叶，加密草丛（seed%3===0）在低档整丛隐藏；缸内水草丛按 plantKeep 变稀（每丛至少一株）、按 plantTier 换面数。
   * InstancedMesh 不进批处理 */
  function applyShore(/** @type {number} */ level){
    shoreLevel=level;
    const lod=shoreLod(level), keep=plantKeep(level);
    plantDetail.tier=plantTier(level);
    for(const e of live.values()){
      e.root.traverse((/** @type {any} */ o)=>{
        const pl=o.userData?.plant;
        if(pl && o.isInstancedMesh){ fitPlant(o); o.count=clamp(Math.round(pl.full*keep), 1, pl.full); return; }
        const sh=o.userData?.shore;
        if(!sh || !o.isInstancedMesh) return;
        if(sh.extra && !lod.extra){ o.visible=false; return; }
        o.visible=true;
        const k=sh.kind==='grass' ? lod.grass : lod.leaf;
        const min=sh.extra ? 0 : 3;
        o.count=clamp(Math.round(sh.full*k), min, sh.full);
      });
    }
  }

  /** 石灯火室与萤火虫。要在反射 pass 之前调，倒影里才看得到夜光 */
  function glowShore(/** @type {number} */ k){
    const night=k*k, show=k>0.4;
    let glow=null, flies=null;
    for(const e of /** @type {Iterable<any>} */ (live.values())){
      if(e.item.type!=='lantern') continue;
      glow=glow ?? lanternGlow();
      flies=flies ?? fireflyMat();
      if(!e.lamps){                              // 首次遍历后缓存灯与萤火虫引用，之后每帧只写值
        e.lamps=[]; e.flies=[];
        e.root.traverse((/** @type {any} */ o)=>{
          if(o.userData?.shoreLight) e.lamps.push(o);
          if(o.isPoints) e.flies.push(o);
        });
      }
      for(const o of e.lamps) o.intensity=night*2.2;
      for(const o of e.flies) o.visible=show;
    }
    if(glow) glow.emissiveIntensity=0.04+night*2.4;
    if(flies) flies.opacity=show ? Math.min(0.95, (k-0.4)/0.35) : 0;
  }

  /** 调试用：藏起岸边物件（含已合批的树干）做前后对比。@param {boolean} on */
  function setShoreVisible(/** @type {boolean} */ on){
    for(const e of live.values()){
      if(!ITEM_META[e.item.type]?.land) continue;
      e.root.visible=on;
      if(e.shadow) contact.setVisible(e.shadow, on);
    }
    batch.resync(on ? rootsOf() : rootsOf().filter((/** @type {any} */ r)=>r.visible));
  }

  /* ---------- 鱼群与饲养（生命周期见 fish-runtime.js） ---------- */
  const fish=createFishRuntime({ School, tankGroup, glbMap, schools, obstacles,
    box:()=>{ const b=boxOf(); return { swim:b.swim, yCeil:b.yCeil, waterY:b.waterY }; }, glass:glassOf, onSchools, canSave });

  /** 应用文档。fresh=true 用于切换场景（鱼群全部重生）；否则只做差量更新（编辑器预览） */
  function apply(/** @type {any} */ nextDoc, /** @type {{ fresh?:boolean }} */ { fresh=false }={}){
    const prev=doc;
    doc=cloneDoc(nextDoc);
    const tankChanged=fresh || !prev || prev.tank!==doc.tank;
    if(tankChanged){
      env.setTank(doc.tank);
    }
    if(tankChanged || prev.theme!==doc.theme) env.setTheme(doc.theme);
    syncItems(doc.items);
    if(fresh || prev?.id!==doc.id || fish.countsDiffer(prev, doc)) fish.set(doc, { reset:fresh || prev?.id!==doc.id });
    else if(tankChanged) fish.relimit();
  }

  return {
    apply,
    get doc(){ return doc; },
    get care(){ return fish.care; },
    itemsGroup, passages,
    /** 编辑器进出时开关物件批处理：关 = 拆批恢复原网格（逐件拾取/拖拽），开 = 立即重批 */
    setBatching(/** @type {boolean} */ on){ batch.setEnabled(on); if(on) batch.resync(rootsOf()); },
    /** 上下文丢失时一并释放批内部的位置、索引贴图。编辑器拆批期间 resync 会跳过。 */
    rebuildBatches(){ batch.resync(rootsOf(), true); },
    /** 调试/验证用：当前批构成（每桶一次绘制） */
    batchStats: () => batch.stats(),
    /** 调试/验证用：慢件池里的件数和字节数 */
    poolStats: () => pool.stats(),
    /** @param {string} id */
    rootOf: (/** @type {string} */ id) => live.get(id)?.root ?? null,
    /** 编辑器摆放钳制用：该物件中心点允许区间（真实俯视轮廓，place() 同一套），配 item-reach.clampTo 用
     * @returns {import('./item-reach.js').Range} */
    limitsOf: (/** @type {string} */ id) => live.get(id)?.lim ?? symRange(boxOf().place),
    /** 编辑器拖拽时的轻量更新：只改变换，不重建 */
    moveItem(/** @type {any} */ item, preview=false){
      const e=live.get(item.id);
      if(!e) return;
      e.item={ ...item, x:item.x, z:item.z, rot:item.rot, s:item.s };
      constrain(e);
      if(!preview && contactFeet(e.item).length){ settle(); return; }
      place(e);
      refreshDerived();
    },
    fishTotal: fish.fishTotal,
    /** 亲密度发鱼：原地给该物种加一条（不重建鱼群），并同步文档计数；
     * 调用方负责 store.save 持久化。返回命中的鱼群，失败返回 null */
    addFish:(/** @type {string} */ speciesId)=>fish.addFish(doc, speciesId),
    /** 光泽度变化时刷新全部鱼群（School 内部去重，同值不重设材质） */
    setGloss:fish.setGloss,
    applyShore,
    /** 自然水域外壳散布密度（草/卵石/岸石）。玻璃缸无标记 @param {number} level */
    applyShell(level){ tank.applyDensity?.(level); },
    /** 后台模型到位后，把还在用程序化身体的该物种换成 GLB，并接上原来的位置和游速 */
    useModel:fish.useModel,
    glowShore,
    setShoreVisible,
    /** 出细气泡的草尖（世界坐标）：按种子挑几丛水草各取一株 @param {number} [max] */
    pearlSpots(max=7){
      const out=[], m=new THREE.Matrix4(), v=new THREE.Vector3();
      const list=[...live.values()].filter(e=>PEARLERS.has(e.item.type)).sort((a, b)=>a.item.seed%997-b.item.seed%997).slice(0, max);
      for(const e of list){
        const o=/** @type {any} */ (e.root.children[0]);
        if(!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        o.getMatrixAt(e.item.seed%o.instanceMatrix.count, m);
        v.set(0, o.geometry.boundingBox.max.y*0.92, 0).applyMatrix4(m).applyMatrix4(o.matrixWorld);
        if(v.y<boxOf().waterY-0.1) out.push(v.clone());
      }
      return out;
    },
  };
}
