// @ts-check
import { ITEM_META } from './item-meta.js';

/* ================================================================
 * 慢件池：退场的石头、木头、珊瑚留着顶点数据，切回同一个缸时直接取回，不再重算
 * - 只存内存里的数据。GPU 资源在放进来之前已照常释放，再次画到时由 three 重新上传
 * - 取回的条件是种类和种子都相同：入池的种类，几何只由这两样决定（tests/item-pool.test.js 守着）
 * - 位置、缩放、暗斑都在根节点和运行时条目上，不跟着入池；贴坡的顶点每次摆放都从原始高度重写
 * - 网格的 visible 归批处理管（item-batch.js），这里不碰：改了会让原件和批次各画一遍
 * ================================================================ */

/** 重建 1 MB 几何要花的毫秒（2026-12-25 逐件实测取整）。只有列在这里的种类入池，池满时从小的丢起。
 * 水草不列：借用模板顶点，释放时会摘掉，而且本来就建得快。
 * 新种类要入池，构建结果不能依赖画质档，onPlace / onGround 也不能在上次的结果上累加
 * @type {Record<string, number>} */
const WORTH={ reefArch:1000, taihu:500, mossRock:160, rubble:150, rockTall:100, rockLow:100, liveRock:100,
  crownWood:80, rootWood:75, fallenWood:65, branchWood:60, logWood:60, wood:50, bridge:19, slate:17, pebbles:13, coralDome:11, pine:9, coralBranch:7 };

/** 上限：13 个预设的慢件加起来约 50 MB */
export const POOL_BYTES=48e6;

/** @param {string} type */
export const poolable=type=>Object.hasOwn(WORTH, type) && !!ITEM_META[type];

/** 物件占的内存；同一份数组只算一次 @param {any} object */
function bytesOf(object){
  /** @type {Set<ArrayLike<number> & { byteLength:number }>} */ const seen=new Set();
  object.traverse((/** @type {any} */ o)=>{
    const g=o.geometry;
    if(g) for(const a of [...Object.values(g.attributes), g.index, o.instanceMatrix, o.instanceColor]) if(a) seen.add(a.array);
  });
  let n=0;
  for(const a of seen) n+=a.byteLength;
  return n;
}

/** @typedef {{ object:any, [k:string]:any }} Part 构建结果：物件本体，以及只由形状决定的避障、洞口、轮廓 */

export function createItemPool(limit=POOL_BYTES){
  /** 按退场先后排 @type {{ type:string, seed:number, part:Part, bytes:number }[]} */ const list=[];
  let bytes=0;
  const drop=(/** @type {number} */ i)=>{ const [e]=list.splice(i, 1); bytes-=e.bytes; return e.part; };
  return {
    /** 收下一件已释放 GPU 资源的物件 @param {string} type @param {number} seed @param {Part} part */
    put(type, seed, part){
      if(!poolable(type)) return;
      part.object.removeFromParent();
      const n=bytesOf(part.object);
      list.push({ type, seed, part, bytes:n });
      bytes+=n;
    },
    /** 取走一件，没有就返回 null @param {string} type @param {number} seed @returns {Part|null} */
    take(type, seed){
      const i=list.findIndex(e=>e.type===type && e.seed===seed);
      return i<0 ? null : drop(i);
    },
    /** 超出上限时腾位置。等新缸建完再调：先腾的话，刚退场的缸会把马上要取回的挤掉 */
    trim(){
      while(bytes>limit){
        let k=0;
        for(let i=1;i<list.length;i++) if(WORTH[list[i].type]<WORTH[list[k].type]) k=i;
        drop(k);
      }
    },
    stats:()=>({ count:list.length, bytes }),
  };
}
