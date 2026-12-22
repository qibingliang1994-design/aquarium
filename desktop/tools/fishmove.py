"""游动清晰度（鱼类规格 F5.3）：python -X utf8 tools/fishmove.py <输出目录> --scene classic --id cardinal [--at 0.4,1.25,0.45] [--speeds 0.25,0.5,1] [--size 3840x2160]
让一条鱼沿直线匀速游过全景机位，抓行进中的一帧；再把时间冻住，原地多次采样得到参照帧，另拍一张没有鱼的底图。三张相减：
  网点  鱼身范围内（行进中 − 参照）去掉缓变部分后的均方根，8 位灰阶
  残影  鱼身轮廓之外、行进中与底图不同的地方，离轮廓最远几个像素（只算 ≥ 6 像素的连片）
速度按这种鱼最高速的比例给。抖动图案和某些速度会共振，所以要扫一串速度看最差的，不能只测一个"""
import argparse, json, pathlib, sys
from types import SimpleNamespace
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
from driver import ROOT, Run, fish_v2, unpack
from live import browser
from slot import hold
from waivers import ghosts, species
try: import cv2
except ImportError: sys.path.append(str(ROOT/'.tmp/stones/lib')); import cv2

MOVE = """async ([id,at,v,warm,blind,dir])=>{ const d=__dt; for(const o of d.tank.group.children) if(/^(bubble|mote)$/.test(o.name)) o.visible=false; const dt=1/60, s=d.fish.schools.find(s=>s.spec.id===id), u=s.spec.maxSpeed*v, go=[dir*u,0,0], end=at.map((c,k)=>c-go[k]*dt*warm);
  d.pin({ id, i:0, p:end, yaw:dir>0?0:Math.PI, go, blind, beat:Math.max(1.5,u/s.spec.L*1.5), amp:Math.min(1,0.35+0.5*v), bend:0 }); d.pipe.cut(); await d.step(warm, dt);
  const a=d.project(at.map((c,k)=>k?c:c-dir*s.spec.L*0.5),1), b=d.project(at.map((c,k)=>k?c:c+dir*s.spec.L*0.5),1); window.__freeze=()=>{ for(const q of d.fish.schools){ const B=q.view.inst; for(let o=0;o<B.length;o+=32) B.copyWithin(o+16,o,o+16); } d.fish.touch(); d.pipe.cut(); };
  return { px:u*dt*Math.abs(a[0]-b[0])/s.spec.L, a, b, L:s.spec.L, H:s.spec.H }; }"""
HOLD = """async n=>{ __freeze(); for(let i=0;i<n;i++){ __dt.pipe.render(__dt.clock.t); if(i%8===7) await __dt.renderer.backend.device.queue.onSubmittedWorkDone(); } }"""
HIDE = """()=>{ for(const q of __dt.fish.schools){ const B=q.view.inst; for(let o=0;o<B.length;o+=32) B[o+3]=B[o+19]=0; } __dt.fish.touch(); }"""


def history_reset(previous, current, velocity, size=None, reach=8):
    """定机位。九宫格内无论哪一点最近都应该重启才断言。去掉裁图边界，不能判断画外邻点。reach = 鳍膜一帧最多挪几个像素"""
    if not all(np.isfinite(x).all() for x in (previous,current,velocity)):
        raise ValueError('TAA 历史或速度有非有限值')
    still = cv2.dilate(np.any(velocity!=0, axis=2).astype('u1'), np.ones((3,3),'u1'))==0
    # 前向膜的符号位记录覆盖，帧龄和速度档取绝对值。膜只能接着上一帧的膜积累，附近没有膜就必须从第一帧开始；膜走了露出来的背景即便零速也必须清空。
    # 膜自己的速度不在 G-buffer 里，按 reach 放宽查找范围，同时去掉同样宽的裁图边界。
    film, was = current<0, previous<0
    near = cv2.dilate(was.astype('u1'), np.ones((2*reach+1,)*2,'u1'))>0
    if np.any(np.mod(-current,1)[reach:-reach,reach:-reach][(film & ~near)[reach:-reach,reach:-reach]]!=1/32):
        raise ValueError('前向膜沿用了背景历史')
    exposed = (((previous>=1) | was) & still & ~film)[1:-1,1:-1]
    missed = np.abs(current[1:-1,1:-1]) != 1/32
    result = dict(exposed=int(exposed.sum()), missed=int(missed[exposed].sum()))
    if size is not None:
        # 位移小于 1/4 像素时，最近历史点必是同一像素。用九宫格最大速度给当前档取上界。
        # 上一档下界仍超过它的两倍时，缓动的草叶或海葵也必须从第一帧积累。
        speed = np.linalg.norm(velocity * np.asarray(size,'f4'), axis=2)
        upper = cv2.dilate(speed, np.ones((3,3),'u1'))
        slow = ((~still) & (upper<.25) & (np.floor(np.abs(previous))*.25>2*upper))[1:-1,1:-1]
        result.update(slow=int(slow.sum()), slowMissed=int(missed[slow].sum()))
    return result


def read_history(r,rect):
    prev,now,vel = r.ev("rect=>Promise.all([__dt.pixels('previous',0,rect),__dt.pixels('resolved',0,rect),__dt.pixels('g',3,rect)])",rect)
    return history_reset(unpack(prev)[...,3],unpack(now)[...,3],unpack(vel,channels=2),(r.w,r.h))


def slow_history(r,a,speeds):
    """保留主十速不变。另在草叶和海葵前游过，专查缓动背景重露。"""
    r.ev('__dt.reset()'); r.pose('cam_hero'); r.ev('__dt.step(90)')
    rows = []
    for at in ([-1.6,.82,.74],[1.6,.82,.74],[0,.72,.74]):
        for speed in speeds:
            m = r.ev(MOVE,[a.id,at,speed,a.warm,a.bad,a.dir])
            (x,y),(u,v) = m['a'],m['b']
            L = abs(x-u)
            rect = [int(min(x,u)-L*1.1),int((y+v-L)/2),int(L*2.7),int(L)]
            if min(rect)<0 or rect[0]+rect[2]>r.w or rect[1]+rect[3]>r.h:
                raise ValueError(f'缓动背景裁图越界 {rect}')
            rows.append(dict(at=at,speed=speed,**read_history(r,rect)))
    return rows


def trail(hit, sil, far):
    """轮廓外连片离轮廓最远几个像素。只算 ≥ 6 像素、且挨着轮廓的连片。"""
    n,lab,st,_ = cv2.connectedComponentsWithStats((hit&(sil==0)).astype('u1')); keep = np.isin(lab, [i for i in range(1,n) if st[i,4]>=6 and far[lab==i].min()<2.5])
    return float(far[keep].max()) if keep.any() else 0.0


def attribute(A, C, D, sil, far):
    """残影归因，只作说明，不顶替 ghost。C 冻结无鱼，D 同步运动无鱼，抖动相位与 A 相同。
    草叶和海葵自己在动时 D 也不等于 C，这部分与鱼无关。鱼留下的颜色必须同时不同于 C 和 D。"""
    ac,ad,dc = (np.abs(x-y).max(-1)>6 for x,y in ((A,C),(A,D),(D,C)))
    return dict(nofish=trail(dc,sil,far), synced=trail(ad,sil,far), fishTrail=trail(ac&ad,sil,far))


def history_failures(rows, supplement, require_slow=True):
    # 补拍不得代替主场景静止样本，也不得掩盖任一场的漏清。
    if not any(q['exposed'] for q in rows) or any(q['missed'] or q['slowMissed'] for q in rows+supplement):
        return '未覆盖静止背景重新露出，或有历史漏清'
    if require_slow and not any(q['slow'] for q in rows+supplement):
        return 'V2.2 未覆盖缓动背景重露，不能判过'


def slice_failures(rows):
    if [q['speed'] for q in rows]!=[i/10 for i in range(1,11)]:
        raise ValueError('缺十速样本')
    return [q['speed'] for q in rows if not (0<=q['fishTrail']<=2.5 and 0<=q['noise']<=3)
            or q['missed'] or q['slowMissed']]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('out'); ap.add_argument('--scene', default='classic'); ap.add_argument('--id', default='cardinal'); ap.add_argument('--fish', default='')
    ap.add_argument('--history', action='store_true', help='实测游鱼移开后，静止和缓动背景是否从第 1 帧重新积累，不替代残影长度')
    ap.add_argument('--pair', action='store_true', help='再走一遍同相位的无鱼画面，把残影分成鱼留下的和背景自己的，不替代残影长度')
    ap.add_argument('--at', default='0.4,1.25,0.45'); ap.add_argument('--speeds', default='0.1,0.2,0.3,0.4,0.5,0.6,0.7,0.8,0.9,1'); ap.add_argument('--size', default='3840x2160'); ap.add_argument('--port', type=int, default=5195); ap.add_argument('--warm', type=int, default=40); ap.add_argument('--still', type=int, default=96); ap.add_argument('--dir', type=int, default=1); ap.add_argument('--bad', action='store_true', help='反例：不写速度向量'); ap.add_argument('--fresh', action='store_true', help='不用常驻页面，新开一张干净的'); a = ap.parse_args()
    out = pathlib.Path(a.out); out.mkdir(parents=True, exist_ok=True); hold(); at = [float(v) for v in a.at.split(',')]; rows = []
    r = Run(SimpleNamespace(out=str(ROOT/'.tmp/check/fishmove'), scene=a.scene, port=a.port, size=a.size, query={'fish':a.fish or f'{a.id}:2'}), ['fishmove'])
    with sync_playwright() as p:
        b = browser(p, r, hold.index, a.fresh); r.open(b); r.pose('cam_hero'); speeds = [float(v) for v in a.speeds.split(',')]; empty = {}
        if fish_v2(a.id) and a.id in ('cardinal','clown','angelfish'):
            if not r.ev('id=>__dt.fishes.some(a=>a.name==="fish_"+id && a.meta.slice>0)',a.id):
                b.close(False)
                return '未载入样板资产'
        if a.pair:
            # 有鱼那一遍每档多停两次 still 帧，无鱼这遍照走，抖动相位才对得上。
            r.ev('__dt.reset()'); r.pose('cam_hero'); r.ev('__dt.step(90)')
            for v in speeds:
                r.ev('()=>{ for(const m of __dt.fish.meshes) m.visible=false; }'); r.ev(MOVE, [a.id,at,v,a.warm,a.bad,a.dir]); empty[v] = r.screen()
                r.ev('()=>{ for(const m of __dt.fish.meshes) m.visible=true; }'); r.ev(HOLD, a.still); r.ev(HIDE); r.ev(HOLD, a.still)
            r.ev('__dt.reset()'); r.pose('cam_hero')
        r.ev('__dt.step(90)')
        for v in speeds:
            m = r.ev(MOVE, [a.id,at,v,a.warm,a.bad,a.dir]); live = r.screen()
            (xa,ya),(xb,yb) = m['a'],m['b']; L = abs(xb-xa); x0,x1 = int(max(0,min(xa,xb)-L*1.1)),int(max(xa,xb)+L*0.6); y0,y1 = int((ya+yb)/2-L*0.5),int((ya+yb)/2+L*0.5)
            extra = {}
            if a.history:
                rect = [x0,max(0,y0),min(r.w,x1)-x0,min(r.h,y1)-max(0,y0)]
                extra = read_history(r,rect)
            r.ev(HOLD, a.still); ref = r.screen(); r.ev(HIDE); r.ev(HOLD, a.still); bg = r.screen()
            A,B,C = (np.asarray(im)[y0:y1,x0:x1,:3].astype('f4') for im in (live,ref,bg)); sil = (np.abs(B-C).max(-1)>6).astype('u1'); sil = cv2.morphologyEx(sil, cv2.MORPH_CLOSE, np.ones((5,5),'u1')); n,lab,st,_ = cv2.connectedComponentsWithStats(sil); k = 1+int(st[1:,4].argmax()); sil = (lab==k).astype('u1')
            d = (A-B)@np.array([.299,.587,.114],'f4'); hi = d-cv2.GaussianBlur(d,(0,0),3); inside = cv2.erode(sil,np.ones((3,3),'u1'))>0; noise = float(np.sqrt((hi[inside]**2).mean())); top = float(np.percentile(np.abs(hi[inside]),99))
            far = cv2.distanceTransform(1-sil, cv2.DIST_L2, 5); ghost = trail(np.abs(A-C).max(-1)>6, sil, far)
            if a.pair: extra.update(attribute(A, C, np.asarray(empty[v])[y0:y1,x0:x1,:3].astype('f4'), sil, far))
            rows.append(dict(speed=v, px=round(m['px'],2), noise=noise, p99=round(top,1), ghost=ghost, **extra)); print(rows[-1], flush=True)
            strip = np.concatenate([A,B,np.clip(128+(A-B)*3,0,255)],0).astype('u1'); Image.fromarray(strip).save(out/f'{a.id}-{v:g}.png')
        supplement = []
        if fish_v2(a.id) and a.history and a.pair and not a.bad and not any(q['slow'] for q in rows):
            supplement = slow_history(r,a,speeds)
            (out/f'{a.id}-history.json').write_text(json.dumps(supplement,indent=1),'utf8')
        r.ev("()=>{ for(const o of __dt.tank.group.children) if(/^(bubble|mote)$/.test(o.name)) o.visible=true; }"); b.close(not r.errors)
    (out/f'{a.id}.json').write_text(json.dumps(rows, indent=1), 'utf8'); print('最差：网点', max(r['noise'] for r in rows), 'p99', max(r['p99'] for r in rows), '残影', max(r['ghost'] for r in rows), '像素')
    if a.pair: print('归因：无鱼也有', max(r['nofish'] for r in rows), '鱼留下', max(r['fishTrail'] for r in rows), '像素')
    if log := dict.fromkeys(r.errors): print('\n'.join(log)[:3000])
    if a.history:
        err = history_failures(rows,supplement,fish_v2(a.id) and not a.bad)
        if err: return err
    if fish_v2(a.id):
        if r.errors or not (a.history and a.pair and a.size=='3840x2160' and speeds==[i/10 for i in range(1,11)]):
            return 'V2.2 需要无错误的 4K --pair --history 完整十速'
        failed = slice_failures(rows)
        if a.bad: return None if failed else '未抓住速度向量反例'
        if failed: return f'V2.2 未过 {failed}'
        return None
    if a.bad: return
    kind, why = ghosts(rows, species(a.id)[1].get('exempt',[])); print({'pass':'过','waived':'物种例外','new':'没过'}[kind], 'F5.3', why)
    if kind=='new': return 'F5.3 '+why


if __name__=='__main__': sys.exit(main())
