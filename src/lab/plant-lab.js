// @ts-check
import { ITEM_META } from '../scenes/item-meta.js';
import { plantDetail } from '../scenes/items/plants.js';
import { HD_PLANTS, toStats } from '../scenes/items/plant-hd-geo.js';

/* ================================================================
 * 水草测试缸：地址加 ?lab=plants 才进来。空的超白缸里只有底床和每种水草各一丛，没有鱼、石头和木头，
 * 用来逐种近看，并在同一机位对比四档面数（平时由画质档决定，这里可以单独钉住某一档）。
 * 整个窗口只读：缸不进存档
 * ================================================================ */

export const LAB_ID = 'lab-plants';

/** 各种草的位置：后排高、中排半高、前排矮 @type {[type:string, x:number, z:number, s?:number][]} */
const LAYOUT = [
  ['kelp',-1.62,-0.36], ['stemGreen',-1.0,-0.4], ['star',-0.42,-0.4,1.1], ['crown',0.12,-0.44,0.9], ['rotala',0.92,-0.36], ['seagrass',1.58,-0.36],
  ['fern',-1.42,0.2,0.85], ['red',-0.62,0.14,1.1], ['bush',0.44,0.5,0.75], ['pearl',1.3,0.16,0.9],
  ['carpet',-0.95,0.56], ['carpet',-0.32,0.54], ['hairgrass',0.98,0.56], ['hairgrass',1.6,0.54],
];

/** @returns {import('../scenes/scene-doc.js').SceneDoc} */
export const labDoc = () => ({ id:LAB_ID, name:'水草测试缸', theme:'nature', tank:'ada', absorb:0.4, fish:{},
  items:LAYOUT.map(([type,x,z,s=1],i)=>({ id:`lab-${i}`, type, x, z, s, rot:0, seed:4100+i*37 })) });

/** 建缸前调用：把测试缸放进内存里的场景表并设为当前 @param {ReturnType<typeof import('../scenes/scene-store.js').createSceneStore>} store */
export function openLab(store){
  while(!store.canAdd() && store.remove(store.list().slice(-1)[0].id));      // 场景已满：只从内存里让出一格，窗口只读，存档不动
  store.save(labDoc());
  store.activate(LAB_ID);
}

const CSS = `.plant-lab{position:fixed;left:16px;top:50%;transform:translateY(-50%);z-index:20;display:flex;flex-direction:column;gap:4px;padding:10px;border-radius:14px;
  background:rgba(12,24,30,.62);backdrop-filter:blur(14px);color:#e8f2f0;font-size:13px}
.plant-lab button{all:unset;box-sizing:border-box;cursor:pointer;padding:5px 10px;border-radius:8px;display:flex;justify-content:space-between;gap:14px;font-variant-numeric:tabular-nums}
.plant-lab button:hover{background:rgba(255,255,255,.1)}.plant-lab button:focus-visible{outline:2px solid #9fe0c0}
.plant-lab button[aria-pressed=true]{background:rgba(159,224,192,.24)}
.plant-lab .ver{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;margin-bottom:4px}.plant-lab .ver button{justify-content:center}
.plant-lab small{opacity:.6}.photo .plant-lab{display:none}
@media (max-width:720px){.plant-lab{left:8px;right:8px;top:auto;bottom:96px;transform:none;flex-direction:row;overflow-x:auto}.plant-lab .ver{display:flex;flex:none;margin:0}.plant-lab button{flex:none}}`;

/** 左侧小面板：面数档、逐种近看 @param {{ runtime:any, quality:any, tweenCam:(p:any, dur?:number)=>void, home:()=>any }} o */
export function mountLab({ runtime, quality, tweenCam, home }){
  const style=document.createElement('style'); style.textContent=CSS; document.head.append(style);
  const el=document.createElement('aside'); el.className='plant-lab'; el.setAttribute('aria-label','水草测试');
  const button=(/** @type {string} */ html, /** @type {() => void} */ run)=>{ const b=document.createElement('button'); b.type='button'; b.innerHTML=html; b.addEventListener('click',()=>{ run(); b.blur(); }); return b; };
  const ver=document.createElement('div'); ver.className='ver';
  const tiers=/** @type {[string, number|null][]} */ ([['自动',null],['极致',0],['高清',1],['均衡',2],['流畅',3]]).map(([label,tier])=>{ const b=button(label,()=>use(tier)); ver.append(b); return { b, tier }; });
  el.append(ver);
  const all=button('全缸',()=>go(null)); el.append(all);
  /** @type {Map<string|null, HTMLElement>} */ const picks=new Map([[null, all]]), tris=new Map();
  for(const type of Object.keys(HD_PLANTS)){
    const b=button(`<span>${ITEM_META[type].label}</span><small></small>`,()=>go(type));
    picks.set(type,b); tris.set(type,b.querySelector('small')); el.append(b);
  }
  const pressed=(/** @type {HTMLElement} */ b, /** @type {boolean} */ on)=>b.setAttribute('aria-pressed',String(on));
  /** 每丛的三角形数，换档后重数 */
  function count(){
    for(const { b, tier } of tiers) pressed(b, plantDetail.pin===tier);
    for(const [type,node] of tris){
      const it=runtime.doc.items.find((/** @type {any} */ i)=>i.type===type), mesh=it && runtime.rootOf(it.id)?.children[0];
      if(node) node.textContent=mesh ? `${(toStats(mesh.geometry).tris*mesh.instanceMatrix.count/1000).toFixed(1)}k 面` : '';
    }
  }
  function use(/** @type {number|null} */ tier){
    plantDetail.pin=tier;
    runtime.applyShore(quality.level);
    count();
  }
  function go(/** @type {string|null} */ type){
    for(const [k,b] of picks) pressed(b, k===type);
    const it=type && runtime.doc.items.find((/** @type {any} */ i)=>i.type===type);
    if(!it){ tweenCam(home(), 1.2); return; }
    const root=runtime.rootOf(it.id), mesh=root.children[0], box=mesh.geometry.boundingBox ?? (mesh.geometry.computeBoundingBox(), mesh.geometry.boundingBox);
    const h=box.max.y*it.s, y=root.position.y+h*0.56, d=Math.max(h*1.15, ITEM_META[it.type].radius*it.s*2.3);
    tweenCam({ pos:[it.x+d*0.22, y+d*0.3, it.z+d], tgt:[it.x, y, it.z] }, 1.2);
  }
  count(); pressed(all,true); setInterval(count, 1000);        // “自动”下画质升降会换档，数字跟着变
  document.body.append(el);
  return { use, go };
}
