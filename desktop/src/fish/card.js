/* 识鱼卡：点一条鱼，旁边长出一张小卡片，鱼身上跟着一个细圈，知道说的是哪一条 */
import { FACTS, lengthOf } from './facts.js';

const el = (tag, cls, text) => { const e = document.createElement(tag); if(cls) e.className = cls; if(text) e.textContent = text; return e; };
/** 卡片放在点击处的哪一边：右边放得下就在右边，否则放左边；上下夹在窗口里
 * @param {{ x:number, y:number, w:number, h:number, wide:number, high:number, gap:number, edge:number }} o wide、high 是可用区域（不含右侧主栏） */
export function place({ x, y, w, h, wide, high, gap, edge }){
  const right = x+gap+w<=wide-edge, left = right ? x+gap : Math.max(edge, Math.min(x-gap-w, wide-edge-w));
  return [left, Math.max(edge, Math.min(y-h/2, high-edge-h))];
}

/** @param {{ stage:any, project:(p:any)=>number[]|null, room:()=>number }} o project 把缸里的点换成屏幕坐标；room 是主栏左缘 */
export function createCard({ stage, project, room }){
  const root = el('aside','card'), ring = el('div','ring'), name = el('strong'), latin = el('i'), list = el('dl'), text = el('p'); root.hidden = ring.hidden = true; root.setAttribute('role','status'); root.append(name, latin, list, text); document.body.append(ring, root);
  let on = /** @type {{ school:any, i:number }|null} */ (null), left = 0; const row = (k, v) => list.append(el('dt','',k), el('dd','',v));
  stage.panel(root, ()=>ring, ()=>!!on);
  const hide = () => { on = null; root.hidden = ring.hidden = true; };
  return {
    root, get open(){ return !!on; }, get fish(){ return on; }, hide,
    /** @param {{ school:any, i:number }} hit @param {number} x @param {number} y 点击处 */
    show(hit, x, y){
      const { spec, sim } = hit.school, f = FACTS[spec.id]; on = hit; left = 20;
      name.textContent = spec.name; latin.textContent = f?.latin ?? ''; list.replaceChildren(); text.textContent = f?.text ?? '';
      row('这一条', `约 ${lengthOf(spec, sim.growth[hit.i]).toFixed(1)} 厘米`); if(f){ row('成鱼', f.size); row('水层', f.zone); row('食性', f.food); }
      root.hidden = false; root.style.left = root.style.top = '0'; const b = root.getBoundingClientRect(), u = parseFloat(getComputedStyle(root).fontSize)/14, [l,t] = place({ x, y, w:b.width, h:b.height, wide:room(), high:innerHeight, gap:56*u, edge:16*u });
      root.style.left = `${l}px`; root.style.top = `${t}px`;
    },
    /** 圈跟着鱼走；没人看就自己收起。@param {number} dt */
    update(dt){
      if(!on) return; if(!root.matches(':hover')) left -= dt; if(left<=0){ hide(); return; }
      const { spec, sim } = on.school, p = sim.pos[on.i], c = project(p), e = project({ x:p.x, y:p.y+spec.L*sim.growth[on.i]*0.62, z:p.z }); ring.hidden = !c || !e; if(!c || !e) return;
      const r = Math.max(14, Math.hypot(e[0]-c[0], e[1]-c[1])); ring.style.cssText = `transform:translate(${(c[0]-r).toFixed(1)}px,${(c[1]-r).toFixed(1)}px);width:${(2*r).toFixed(1)}px;height:${(2*r).toFixed(1)}px`;
    },
  };
}
