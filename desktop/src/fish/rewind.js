/* ================================================================
 * 模拟状态的存与退：同一页接着跑下一条验收时，鱼要从同一处、同一串随机数重新出发。只给 debug.js 用
 * ================================================================ */
import { setRandomSource } from '../../../src/systems/random.js';

/** 记下对象里全部会变的值（数、数组、向量、嵌套对象），返回就地退回的函数。换成新对象的字段退回原来的引用；函数与 skip 里的字段不碰
 * @param {any[]} roots @param {Set<string>} skip @returns {()=>void} */
export function keepState(roots, skip=new Set()){
  const seen = new Set(), undo = /** @type {(()=>void)[]} */ ([]);
  const walk = o => {
    if(!o || typeof o!=='object' || seen.has(o)) return; seen.add(o);
    if(ArrayBuffer.isView(o)){ const a = /** @type {any} */ (o), v = a.slice(); undo.push(()=>a.set(v)); return; }
    if(o instanceof Map || o instanceof Set) throw new Error('keepState 不认 Map / Set');
    if(Array.isArray(o)){ const v = o.slice(); undo.push(()=>{ o.length = 0; o.push(...v); }); v.forEach(walk); return; }
    for(const [k,d] of Object.entries(Object.getOwnPropertyDescriptors(o))){ if(skip.has(k) || !('value' in d) || !d.writable || typeof d.value==='function') continue; const v = d.value; undo.push(()=>{ o[k] = v; }); walk(v); }
  };
  roots.forEach(walk); return () => { for(const f of undo) f(); };
}

/** 把当前随机源录成带子，返回倒带函数：倒回后给出同一串数。不改动原来的序列 */
export function tapeRandom(){
  const src = setRandomSource(null) ?? Math.random, tape = /** @type {number[]} */ ([]); let k = 0;
  setRandomSource(()=>{ if(k===tape.length) tape.push(src()); return tape[k++]; }); return () => { k = 0; };
}
