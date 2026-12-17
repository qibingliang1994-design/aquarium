/* 存档：每个场景存改动过的硬景（不存整份布局，预设更新后没动过的物件跟着更新），另存灯光偏好。读写失败只影响存档，不影响画面 */
const KEY = 'aquarium.desktop.v1', LISTS = { rock:'rocks', wood:'wood', prop:'props', coral:'corals' };
const FIELDS = ['x','z','y','s','rot','base','dir','roll'];
const num = v => typeof v==='number' && Number.isFinite(v), ok = v => num(v) || Array.isArray(v) && v.length===3 && v.every(num);

export function readStore(store=globalThis.localStorage){ try { const d = JSON.parse(store?.getItem(KEY) ?? 'null'); return d && typeof d==='object' ? { light:d.light ?? null, scenes:d.scenes ?? {} } : { light:null, scenes:{} }; } catch { return { light:null, scenes:{} }; } }
/** @returns {boolean} 是否写成功 */
export function writeStore(data, store=globalThis.localStorage){ try { store.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; } }
/** 一件物件里允许存的字段 */
export const pickFields = def => Object.fromEntries(FIELDS.filter(k=>ok(def[k])).map(k=>[k, def[k]]));
/** 把存档并进场景定义（不改原对象）。认不出的 id、坏数据一律忽略 @param {import('./scenes/schema.js').SceneDef} def @param {Record<string,any>} [saved] */
export function withSaved(def, saved){
  if(!saved || typeof saved!=='object') return def; const out = /** @type {any} */ ({ ...def });
  for(const [kind, key] of Object.entries(LISTS)) if(out[key]) out[key] = out[key].map((o,i)=>{ const p = saved[o.id ?? `${kind}-${i}`]; return p && typeof p==='object' ? { ...o, ...pickFields(p) } : o; });
  return out;
}
