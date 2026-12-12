// @ts-check
import * as THREE from 'three';
import { clamp } from '../utils.js';
import { contactFeet, createGravel } from './bed-contact.js';
import { groundY } from '../scene/ground.js';
import { SPECIES } from '../entities/fish/species.js';
import { School } from '../entities/fish/school.js';
import { createCare } from '../systems/care.js';
import { buildItem, disposeItem } from './catalog.js';
import { createItemBatch } from './item-batch.js';
import { createContactShadows } from './contact-shadow.js';
import { THEMES } from './themes.js';
import { TANK_STYLES, isNatural } from './tank-styles.js';
import { careKey } from './scene-store.js';
import { cloneDoc, FISH_MAX, FISH_TOTAL_MAX } from './scene-doc.js';
import { ITEM_META } from './item-meta.js';
import { boundsFor } from './tank-bounds.js';
import { footprintOf, reachOf, rangeIn, symRange, clampTo } from './item-reach.js';
import { shoreLod, plantKeep } from '../systems/shore-lod.js';
import { lanternGlow, fireflyMat } from './items/shore.js';

/* ================================================================
 * 场景运行时：把场景文档落到 three 场景里，并做增量更新
 * - 物件：每件一个根节点（userData.itemId），移动/旋转/缩放只改变换，换 seed/type 才重建
 * - obstacles / schools 数组原地修改（鱼群、识鱼卡片等持有的是同一个引用）
 * - air：第一个气石的位置（气泡发射点），没有气石时 air.on=false
 * - 饲养存档按场景隔离（careKey），切场景时落盘旧的、读取新的
 * ================================================================ */


/** @param {any} opts */
export function createSceneRuntime({ tankGroup, tank, glbMap, schools, obstacles, air, renderer, onTheme, onTank, onSchools }){
  const itemsGroup=new THREE.Group();
  itemsGroup.name='scene-items';
  tankGroup.add(itemsGroup);
  // 静态物件绘制批处理：同材质网格合批（Draw Calls 大减）；编辑器打开时拆批恢复逐件交互
  const batch=createItemBatch({ renderer, parent:itemsGroup });
  const rootsOf=()=>[...live.values()].map((/** @type {any} */ e)=>e.root);
  /** @type {Map<string, { item:any, root:THREE.Group, local:{c:THREE.Vector3,r:number}[], ext:{x:number,z:number}, fp:number[], lim:import('./item-reach.js').Range, shadow?:import('./contact-shadow.js').ContactHandle|null }>} */
  const live=new Map();
  /** @type {any} */ let doc=null;
  /** @type {any} */ let care=null;
  let shoreLevel=0;

  const scatter=createGravel(tankGroup);
  const boxOf=()=>boundsFor(doc?.tank ?? 'classic');
  /** 玻璃内壁（小精灵吸附用）；自然水域没有玻璃 */
  const glassOf=()=>isNatural(doc?.tank ?? 'classic') ? null : boxOf().glassInner;

  function setTheme(/** @type {string} */ id){
    const t=THEMES[id] ?? THEMES.fresh;
    tank.setSandColors(t.sand[0], t.sand[1], t.sandTex, t.skirt);
    tank.setBackdrop(t.backdrop, t.art, t.screen);
    onTheme?.(t);
  }

  /* ---------- 玻璃裁剪面 ----------
   * 水草按包络 55% 让开、还会摆，叶尖难免越过玻璃；硬物按轮廓摆放后也可能有摆动的触手、浮叶探出一点。
   * 所有物件材质挂同一组四个裁剪面（玻璃内壁，往里 2 mm）：越界的部分被切掉，从缸外看就是叶子顶在玻璃上。
   * 材质是按类型共享的，挂一次全场景生效；自然水域没有玻璃，四个面推到远处 */
  renderer.localClippingEnabled=true;
  const clip=[new THREE.Plane(), new THREE.Plane(), new THREE.Plane(), new THREE.Plane()];
  const contact=createContactShadows(tankGroup, groundY, clip);
  function setClip(){
    const g=boxOf().glassInner, far=isNatural(doc?.tank ?? 'classic');
    const gx=far ? 1e4 : g.x-0.002, gz=far ? 1e4 : g.z-0.002;
    clip[0].set(new THREE.Vector3(-1,0,0), gx); clip[1].set(new THREE.Vector3(1,0,0), gx);
    clip[2].set(new THREE.Vector3(0,0,-1), gz); clip[3].set(new THREE.Vector3(0,0,1), gz);
  }
  const clipMaterials=(/** @type {THREE.Object3D} */ object)=>object.traverse((/** @type {any} */ o)=>{
    if(!o.material) return;
    for(const m of Array.isArray(o.material) ? o.material : [o.material]) if(m.clippingPlanes!==clip){ m.clippingPlanes=clip; m.needsUpdate=true; }
  });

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
  function place(/** @type {any} */ e){
    const it=e.item;
    let y=groundY(it.x,it.z), tilt=0;
    if(it.type==='wood'){
      const [a,b]=contactFeet(it);
      const left=groundY(a.x,a.z), right=groundY(b.x,b.z);
      tilt=Math.atan2(right-left,1.5*it.s);
      y=(left+right)*0.5;
    }else if(it.type==='branchWood' || it.type==='logWood'){
      const [a]=contactFeet(it);
      y=groundY(a.x,a.z);
    }else if(it.type==='rock' || it.type==='liveRock' || it.type==='mossRock'){
      y-=it.s*(it.type==='liveRock'?0.034:0.018);
    }
    e.root.position.set(it.x, y, it.z);
    e.root.rotation.set(0, it.rot, tilt);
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
    e.shadow=contact.fit(it, e.shadow ?? null);   // 接地暗斑跟着位置/缩放重贴沙面
  }
  function build(/** @type {any} */ item){
    const { object, obstacles:local }=buildItem(item.type, item.seed);
    clipMaterials(object);
    const root=new THREE.Group();
    root.matrixAutoUpdate=false;                 // 变换只在 place() 里更新
    root.userData.itemId=item.id;
    root.add(object);
    itemsGroup.add(root);
    const e={ item:{ ...item }, root, local, ext:localExtents(object), fp:footprintOf(object) };
    return e;
  }
  function destroy(/** @type {any} */ e){ e.root.removeFromParent(); disposeItem(e.root); if(e.shadow) contact.remove(e.shadow); }

  // 物件局部障碍 → 世界障碍；同时刷新气泡发射点
  function refreshDerived(){
    obstacles.length=0;
    for(const e of live.values())
      for(const o of e.local) obstacles.push({ c:o.c.clone().applyMatrix4(e.root.matrix), r:o.r*e.item.s });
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
    settle();
  }

  // 顺序很重要：按真实包络钳位 → 压出沙窝 → 重贴物件和碎石 → 更新避障与批处理。
  function settle(){
    const feet=Array.from(live.values()).flatMap(e=>contactFeet(e.item));
    const changed=tank.sculpt(feet);
    scatter(feet,(THEMES[doc.theme] ?? THEMES.fresh).gravel,boxOf().glassInner,!!TANK_STYLES[doc.tank]?.bowl);
    for(const e of live.values()) place(e);
    refreshDerived();
    batch.resync(rootsOf(),changed);           // 贴坡后的卵石和砂路顶点也会变化
    applyShore(shoreLevel);
  }

  /** 植被按画质档减实例：岸边草叶 / 枫叶，加密草丛（seed%3===0）在低档整丛隐藏；缸内水草丛按 plantKeep 变稀（每丛至少一株）。
   * InstancedMesh 不进批处理 */
  function applyShore(/** @type {number} */ level){
    shoreLevel=level;
    const lod=shoreLod(level), keep=plantKeep(level);
    for(const e of live.values()){
      e.root.traverse((/** @type {any} */ o)=>{
        const pl=o.userData?.plant;
        if(pl && o.isInstancedMesh){ o.count=clamp(Math.round(pl.full*keep), 1, pl.full); return; }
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

  /* ---------- 鱼群 ---------- */
  const countsOf=(/** @type {any} */ fish)=>SPECIES.map((/** @type {any} */ s)=>fish[s.id] ?? 0);
  function setFish(/** @type {any} */ fish, /** @type {{ reset?:boolean }} */ { reset=false }={}){
    const counts=countsOf(fish);
    const specs=SPECIES.map((s,i)=>({ ...s, count:counts[i] }));
    care?.dispose();
    care=createCare(specs, { key:careKey(doc.id), milestonesFloor:doc.milestones });
    const b=boxOf();
    const old=new Map(schools.map((/** @type {any} */ s)=>[s.spec.id, s]));
    const next=[];
    for(const spec of specs){
      const prev=old.get(spec.id);
      if(prev && !reset && prev.spec.count===spec.count){ prev.setLimits(b.swim, b.yCeil, b.waterY, glassOf()); next.push(prev); old.delete(spec.id); continue; }
      if(spec.count<=0) continue;
      const s=new School(spec, obstacles, glbMap[spec.id],
        { growth:care.growthArray(spec.id), capacity:FISH_MAX[spec.id] ?? spec.count, gloss:care.glossK(),
          swim:b.swim, yCeil:b.yCeil, waterY:b.waterY, glass:glassOf() });
      tankGroup.add(s.group);
      next.push(s);
    }
    for(const s of old.values()) s.dispose();
    schools.length=0;
    schools.push(...next);
    onSchools?.();
  }

  /** 应用文档。fresh=true 用于切换场景（鱼群全部重生）；否则只做差量更新（编辑器预览） */
  function apply(/** @type {any} */ nextDoc, /** @type {{ fresh?:boolean }} */ { fresh=false }={}){
    const prev=doc;
    doc=cloneDoc(nextDoc);
    const tankChanged=fresh || !prev || prev.tank!==doc.tank;
    if(tankChanged){
      setClip();
      tank.setShell(doc.tank);
      onTank?.(TANK_STYLES[doc.tank] ?? TANK_STYLES.classic, doc.tank);
    }
    if(tankChanged || prev.theme!==doc.theme) setTheme(doc.theme);
    syncItems(doc.items);
    const fishChanged=!prev || countsOf(prev.fish).join()!==countsOf(doc.fish).join();
    if(fresh || prev?.id!==doc.id || fishChanged) setFish(doc.fish, { reset:fresh || prev?.id!==doc.id });
    else if(tankChanged){ const b=boxOf(); for(const s of schools) s.setLimits(b.swim, b.yCeil, b.waterY, glassOf()); }
  }

  return {
    apply,
    get doc(){ return doc; },
    get care(){ return care; },
    itemsGroup,
    /** 编辑器进出时开关物件批处理：关 = 拆批恢复原网格（逐件拾取/拖拽），开 = 立即重批 */
    setBatching(/** @type {boolean} */ on){ batch.setEnabled(on); if(on) batch.resync(rootsOf()); },
    /** 调试/验证用：当前批构成（每桶一次绘制） */
    batchStats: () => batch.stats(),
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
    fishTotal: () => schools.reduce((/** @type {number} */ a,/** @type {any} */ s)=>a+s.spec.count, 0),
    /** 亲密度发鱼：原地给该物种加一条（不重建鱼群），并同步文档计数；
     * 调用方负责 store.save 持久化。返回命中的鱼群，失败返回 null */
    addFish(/** @type {string} */ speciesId){
      const s=schools.find((/** @type {any} */ x)=>x.spec.id===speciesId);
      if(!s || doc.fish[speciesId]==null) return null;
      if(s.spec.count>=s.capacity || fishTotalOf(doc)>=FISH_TOTAL_MAX) return null;
      const i=s.addFish();
      if(i<0) return null;
      care?.arrive(speciesId, i);               // 在缸时长从这一刻算起
      doc.fish[speciesId]=s.spec.count;
      return s;
    },
    /** 光泽度变化时刷新全部鱼群（School 内部去重，同值不重设材质） */
    setGloss(/** @type {number} */ k){ for(const s of /** @type {any[]} */ (schools)) s.setGloss(k); },
    applyShore,
    /** 自然水域外壳散布密度（草/卵石/岸石）。玻璃缸无标记 @param {number} level */
    applyShell(level){ tank.applyDensity?.(level); },
    /** 后台模型到位后，把还在用程序化身体的该物种换成 GLB，并接上原来的位置和游速 @param {string} speciesId */
    useModel(speciesId){
      const idx=schools.findIndex((/** @type {any} */ s)=>s.spec.id===speciesId);
      if(idx<0 || schools[idx].glbMode || !glbMap[speciesId] || !care) return false;
      const prev=schools[idx];
      const base=SPECIES.find(s=>s.id===speciesId);
      if(!base) return false;
      const spec={ ...base, count:prev.spec.count };
      const b=boxOf();
      const s=new School(spec, obstacles, glbMap[speciesId], {
        growth:care.growthArray(spec.id), capacity:FISH_MAX[spec.id] ?? spec.count, gloss:care.glossK(),
        swim:b.swim, yCeil:b.yCeil, waterY:b.waterY, glass:glassOf() });
      const n=Math.min(s.spec.count, prev.pos.length);
      for(let i=0;i<n;i++){
        s.pos[i].copy(prev.pos[i]); s.vel[i].copy(prev.vel[i]); s.smv[i].copy(prev.smv[i]);
        s.yaw[i]=prev.yaw[i]; s.bank[i]=prev.bank[i];
        s.growth[i]=prev.growth[i]; s.growthTarget[i]=prev.growthTarget[i];
      }
      s.update(0, { obstacles, pellets:[], excite:0, time:0, schools });
      tankGroup.add(s.group);
      prev.dispose();
      schools[idx]=s;
      onSchools?.();
      return true;
    },
    glowShore,
    setShoreVisible,
  };
}
const fishTotalOf=(/** @type {any} */ d)=>Object.values(d.fish).reduce((/** @type {number} */ a,/** @type {any} */ n)=>a+n,0);
