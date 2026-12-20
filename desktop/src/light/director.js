/* 灯光控制器：按存档决定现在该是什么灯（预设 / 自己调的 / 跟随时间 / 预览），负责渐变，把结果交给 light.set。
 * 不碰渲染与界面；时间由外面给，同一时刻总是同一组参数 */
import { cleanSaved, kindOf, planFor, PRESETS, toState } from './presets.js';
import { lightAt, minuteOf, previewMinute } from './schedule.js';

const FADE = 1.5;
/** 背光板：独立与跟随之间也渐变 @param {{ k:number, own?:number }|null} a @param {{ k:number, own?:number }|null} b */
const mixScreen = (a, b, k) => { const m = (x,y) => x+(y-x)*k; return k>=1 || !a && !b ? b : { k:m((a ?? b).k, (b ?? a).k), own:m(a ? a.own ?? 1 : 0, b ? b.own ?? 1 : 0) }; };
const mixState = (a, b, k) => { const m = (x,y) => k>=1 ? y : x+(y-x)*k; return { day:m(a.day,b.day), screen:mixScreen(a.screen,b.screen,k), master:m(a.master,b.master), room:m(a.room,b.room), zones:a.zones.map((v,i)=>m(v,b.zones[i])), tint:a.tint.map((v,i)=>m(v,b.tint[i])), ch:Object.fromEntries(Object.keys(b.ch).map(c=>[c, m(a.ch[c] ?? 0, b.ch[c])])) }; };
/** 鱼的困意 0..1：只看月光以外的光，月光再亮也睡；背光板独立亮着也算光 @param {{ ch:Record<string,number>, master?:number, screen?:{ k:number, own?:number }|null }} s */
export function sleepOf({ ch, master=1, screen=null }){ let top = 0; for(const [k,v] of Object.entries(ch)) if(k!=='moon') top = Math.max(top, v); return Math.max(0, Math.min(1, (0.30-Math.max(master*top, screen ? screen.k*(screen.own ?? 1) : 0))/0.2)); }

/** @param {{ light:{ channels:string[], set:(s:any)=>void, backlight?:()=>number }, saved:import('./presets.js').Saved, now?:()=>Date }} o */
export function createDirector({ light, saved, now=()=>new Date() }){
  const channels = light.channels, kind = kindOf(channels); let from = /** @type {any} */ (null), age = FADE, run = -1, start = 0, cur = /** @type {any} */ (null), sent = '';
  let plan = planFor(kind, saved.times);
  const zones = () => saved.zones;
  /** 此刻的目标 */
  const target = () => ({ ...lampTarget(), screen:saved.screen==null ? null : { k:saved.screen } });
  function lampTarget(){
    if(run>=0 || saved.mode==='plan'){ const p = lightAt(plan, run>=0 ? previewMinute(start, run) : minuteOf(now())); if(p) return toState({ ...p, master:saved.dim, zones:zones() }, channels); }
    return saved.mode==='custom' ? toState({ day:PRESETS[kind][saved.preset].day, ch:saved.ch, master:saved.master, room:saved.room, tint:saved.tint, zones:zones() }, channels) : toState({ ...PRESETS[kind][saved.preset], zones:zones() }, channels);
  }
  function push(){ const t = target(), k = age/FADE, next = from && k<1 ? mixState(from, t, k*k*(3-2*k)) : t, key = JSON.stringify(next); if(key!==sent){ sent = key; cur = next; light.set(cur); } }
  const fade = () => { from = cur; age = 0; };
  /** @param {string} id */
  function pick(id){
    run = -1; fade(); const key = Object.hasOwn(PRESETS[kind], id) ? id : 'day', p = toState(PRESETS[kind][key], channels);
    saved = cleanSaved({ ...saved, mode:'preset', preset:key, ch:p.ch, master:p.master, room:p.room, tint:p.tint }, channels);
  }
  /** 手动那一份和预设原样一致 */
  const asIs = () => { const p = toState(PRESETS[kind][saved.preset], channels), same = (a, b) => a.every((v,i)=>v===b[i]); return saved.master===p.master && saved.room===p.room && same(saved.tint, p.tint) && channels.every(c=>saved.ch[c]===p.ch[c]); };
  push();
  return {
    channels, kind, get saved(){ return saved; }, get state(){ return cur; }, get previewing(){ return run>=0; }, get plan(){ return plan; },
    /** 现在显示的是几点：预览时是预览的钟点 */
    get minute(){ return run>=0 ? previewMinute(start, run) : minuteOf(now()); },
    sleep:() => sleepOf(cur),
    update(dt){ age = Math.min(FADE, age+dt); if(run>=0 && (run += dt)>=60){ run = -1; fade(); } push(); },
    /** 当前预设被调整过 */
    get tuned(){ return saved.mode==='custom'; },
    /** 换预设，亮度和通道都回到这个预设原本的样子，之前的调整不留 @param {string} id */
    pick,
    /** 当前预设退回出厂的样子 */
    reset(){ pick(saved.preset); },
    /** 手动调，当帧到位；还在渐变的其他量照常走完。跟随时间时只调总亮度不会中断作息，动到通道才转为手动 @param {{ ch?:Record<string,number>, master?:number, room?:number, zones?:number[] }} o */
    tune(o){
      if(saved.mode==='plan' && !o.ch && o.room==null){ saved = cleanSaved({ ...saved, dim:o.master ?? saved.dim, zones:o.zones ?? saved.zones }, channels); }
      else if(o.ch || o.master!=null || o.room!=null){ const c = target(); run = -1; saved = cleanSaved({ ...saved, mode:'custom', ch:{ ...c.ch, ...o.ch }, master:o.master ?? c.master, room:o.room ?? c.room, tint:c.tint, zones:o.zones ?? saved.zones }, channels); }
      else saved = cleanSaved({ ...saved, ...o }, channels);
      if(from) from = { ...from, ...o, ch:{ ...from.ch, ...o.ch } }; push();
    },
    /** 背光板此刻的亮度 0..1 */
    get glow(){ return light.backlight?.() ?? cur.screen?.k ?? cur.master; },
    /** 背光板：给亮度就独立，当帧到位；null 回到跟随主灯，慢慢过去 @param {number|null} v */
    backlight(v){ if(v==null) fade(); saved = cleanSaved({ ...saved, screen:v }, channels); if(v!=null){ if(from) from = { ...from, screen:{ k:saved.screen } }; push(); } },
    /** 跟随本地时间；关掉时回到打开之前的灯，包括没换过预设的调整 @param {boolean} on */
    follow(on){ if(on===(saved.mode==='plan')) return; run = -1; fade(); saved = { ...saved, mode:on ? 'plan' : asIs() ? 'preset' : 'custom' }; },
    /** 改作息 @param {Partial<typeof saved.times>} t */
    times(t){ fade(); saved = cleanSaved({ ...saved, times:{ ...saved.times, ...t } }, channels); plan = planFor(kind, saved.times); },
    /** 60 秒看完一天 @param {boolean} on */
    preview(on){ fade(); start = plan[0] ? (plan.find(p=>p.room>=1)?.t ?? 0)-120 : 0; run = on ? 0 : -1; },
  };
}
