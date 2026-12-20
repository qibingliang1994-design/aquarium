/* 灯光控制器：按存档决定现在该是什么灯（预设 / 自己调的 / 跟随时间 / 预览），负责渐变，把结果交给 light.set。
 * 不碰渲染与界面；时间由外面给，同一时刻总是同一组参数 */
import { cleanSaved, kindOf, planFor, PRESETS, toState } from './presets.js';
import { lightAt, minuteOf, previewMinute } from './schedule.js';

const FADE = 1.5;
const mixState = (a, b, k) => { const m = (x,y) => k>=1 ? y : x+(y-x)*k; return { master:m(a.master,b.master), room:m(a.room,b.room), zones:a.zones.map((v,i)=>m(v,b.zones[i])), tint:a.tint.map((v,i)=>m(v,b.tint[i])), ch:Object.fromEntries(Object.keys(b.ch).map(c=>[c, m(a.ch[c] ?? 0, b.ch[c])])) }; };
/** 鱼的困意 0..1：只看月光以外的光，月光再亮也睡 @param {{ ch:Record<string,number>, master?:number }} s */
export function sleepOf({ ch, master=1 }){ let top = 0; for(const [k,v] of Object.entries(ch)) if(k!=='moon') top = Math.max(top, v); return Math.max(0, Math.min(1, (0.30-master*top)/0.2)); }

/** @param {{ light:{ channels:string[], set:(s:any)=>void }, saved:import('./presets.js').Saved, now?:()=>Date }} o */
export function createDirector({ light, saved, now=()=>new Date() }){
  const channels = light.channels, kind = kindOf(channels); let from = /** @type {any} */ (null), age = FADE, run = -1, start = 0, cur = /** @type {any} */ (null), sent = '';
  let plan = planFor(kind, saved.times);
  const zones = () => saved.zones;
  /** 此刻的目标 */
  function target(){
    if(run>=0 || saved.mode==='plan'){ const p = lightAt(plan, run>=0 ? previewMinute(start, run) : minuteOf(now())); if(p) return toState({ ...p, zones:zones() }, channels); }
    return saved.mode==='custom' ? toState({ ch:saved.ch, master:saved.master, room:saved.room, tint:saved.tint, zones:zones() }, channels) : toState({ ...PRESETS[kind][saved.preset], zones:zones() }, channels);
  }
  function push(){ const t = target(), k = age/FADE, next = from && k<1 ? mixState(from, t, k*k*(3-2*k)) : t, key = JSON.stringify(next); if(key!==sent){ sent = key; cur = next; light.set(cur); } }
  const fade = () => { from = cur; age = 0; };
  push();
  return {
    channels, kind, get saved(){ return saved; }, get state(){ return cur; }, get previewing(){ return run>=0; }, get plan(){ return plan; },
    /** 现在显示的是几点：预览时是预览的钟点 */
    get minute(){ return run>=0 ? previewMinute(start, run) : minuteOf(now()); },
    sleep:() => sleepOf(cur),
    update(dt){ age = Math.min(FADE, age+dt); if(run>=0 && (run += dt)>=60){ run = -1; fade(); } push(); },
    /** 换预设，通道滑杆跟着变 @param {string} id */
    pick(id){ run = -1; fade(); const p = toState(PRESETS[kind][id] ?? PRESETS[kind].day, channels); saved = cleanSaved({ ...saved, mode:'preset', preset:id, ch:p.ch, master:p.master, room:p.room, tint:p.tint }, channels); },
    /** 手动调：从眼前的灯出发，当帧到位 @param {{ ch?:Record<string,number>, master?:number, room?:number, zones?:number[] }} o */
    tune(o){
      if(o.ch || o.master!=null || o.room!=null){ const c = cur; run = -1; saved = cleanSaved({ ...saved, mode:'custom', ch:{ ...c.ch, ...o.ch }, master:o.master ?? c.master, room:o.room ?? c.room, tint:c.tint, zones:o.zones ?? saved.zones }, channels); }
      else saved = cleanSaved({ ...saved, ...o }, channels);
      from = null; age = FADE; push();
    },
    /** 跟随本地时间；关掉时留在原来的预设 @param {boolean} on */
    follow(on){ run = -1; fade(); saved = { ...saved, mode:on ? 'plan' : 'preset' }; },
    /** 改作息 @param {Partial<typeof saved.times>} t */
    times(t){ fade(); saved = cleanSaved({ ...saved, times:{ ...saved.times, ...t } }, channels); plan = planFor(kind, saved.times); },
    /** 60 秒看完一天 @param {boolean} on */
    preview(on){ fade(); start = plan[0] ? (plan.find(p=>p.room>=1)?.t ?? 0)-120 : 0; run = on ? 0 : -1; },
  };
}
