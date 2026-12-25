// @ts-check
/* ================================================================
 * 模型与贴图的下载顺序：首帧要的 → 贴图小样 → 锦鲤原件 → 本缸原件 → 其他鱼种 → 离线包（SW 安装）
 * 慢网下所有下载分同一份带宽，先后决定用户多久看到缸、多久看到原件。
 * - 前三级独占：上一级没下完，后面的不开始；某个请求停住超过 GATE_MS 就放行，不让一个文件卡住全部
 * - 后两级按登记先后开始，同时最多 LIMIT 个
 * ================================================================ */

export const RANK=Object.freeze({ FIRST:0, TEX_SAMPLE:1, KOI:2, TANK:3, OTHER:4 });
const LIMIT=3;                    // 一对贴图算一个，实际最多 6 个连接
const GATE_MS=20000;              // 独占级别最多挡后面这么久

/** @typedef {{ rank:number, key?:string, run:()=>Promise<any> }} Job */

/** @param {{ now?:()=>number, later?:(f:()=>void, ms:number)=>any }} [env] 单测注入时钟 */
export function createMediaQueue({ now=()=>performance.now(), later=(f,ms)=>setTimeout(f,ms) }={}){
  /** @type {Job[]} */ const wait=[];
  /** @type {Map<Job, number>} */ const live=new Map();      // 在下的 → 开始时刻
  /** @type {(()=>void)[]} */ const idlers=[];
  let last=now(), queued=false;

  /** 还在独占时限内的最高级别 */
  const gate=()=>{
    let g=Infinity; const t=now();
    for(const [j,at] of live) if(j.rank<RANK.TANK && t-at<GATE_MS) g=Math.min(g,j.rank);
    return g;
  };
  function pump(){
    queued=false;
    for(;;){
      let next=/** @type {Job|null} */ (null);
      for(const j of wait) if(!next || j.rank<next.rank) next=j;      // 同级先登记先走
      if(!next || next.rank>gate() || (next.rank>=RANK.TANK && live.size>=LIMIT)) break;
      wait.splice(wait.indexOf(next),1);
      start(next);
    }
    if(!wait.length && !live.size) for(const f of idlers.splice(0)) f();
  }
  function start(/** @type {Job} */ j){
    live.set(j,now());
    if(j.rank<RANK.TANK) later(pump,GATE_MS+1);
    Promise.resolve().then(j.run).catch(()=>{}).then(()=>{ live.delete(j); last=now(); pump(); });
  }
  /** 同一轮里登记的先排好再开始，后登记的高级别才不会被抢先 */
  const kick=()=>{ if(!queued){ queued=true; queueMicrotask(pump); } };

  return {
    /** 登记一次下载，返回它的结果。run 的成败由调用方处理 @template T
     * @param {number} rank @param {()=>Promise<T>} run @param {string} [key] 供 promote 找到它 @returns {Promise<T>} */
    add(rank, run, key){
      return new Promise((ok,no)=>{
        wait.push({ rank, key, run:()=>{ const p=run(); p.then(ok,no); return p; } });
        kick();
      });
    },
    /** 还没开始的提前（换到别的缸、小样失败时） @param {string} key @param {number} rank */
    promote(key, rank){
      for(const j of wait) if(j.key===key && rank<j.rank) j.rank=rank;
      kick();
    },
    /** 全部下完；有请求一直不回话时，连续 stall 毫秒没有任何一个下完也算 @param {number} [stall] @returns {Promise<void>} */
    idle(stall=120000){
      return new Promise(done=>{
        idlers.push(done); kick();
        const watch=()=>{ if(now()-last>=stall) done(); else later(watch,stall-(now()-last)); };
        later(watch,stall);
      });
    },
  };
}

export const media=createMediaQueue();

/** 原件是否已在离线缓存里：在就直接用原件，不必先画小样 @param {string} url */
export async function isCached(url){
  try{ return !!navigator.serviceWorker?.controller && !!await caches.match(new URL(url,document.baseURI).href); }
  catch{ return false; }
}
