"""已知豁免：waivers.json 声明哪口缸的哪一条、为什么、依据在哪；这里逐次用原始数据核验前提。前提不成立就按真回归阻断。
不改任何条款的阈值与 passed；只决定一条“未过”归到已知豁免还是新增未过。"""
import json
import math
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def no_table(d, _):
    """台面像素必须为 0；其余子项交给原条款的 judge，用墙面顶替缺席的台面，阈值不另抄一份"""
    from spill import judge
    if d['pixels']['table']!=0:
        return f"台面有 {d['pixels']['table']} 个像素，不再是没有台面"
    values, caustic = d['linear'], d['causticDelta']
    if set(values)!={'table','wall','shadow'} or any(values['table']):
        return '取样项与豁免前提不符'
    if min(d['pixels']['wall'],d['pixels']['shadow'])<=0 or d['audit']['emission']!=0:
        return '墙、影没有取到样，或出现非灯具发光'
    again = judge({**values,'table':values['wall']},d['audit'],{**caustic,'table':caustic['wall']})
    return None if again['passed'] else '墙、影、悬空或焦散未达标'


def lamp_reflection(d, limit):
    n, h = d['normal'], d['highlight']
    if n['passed'] is not True:
        return '波面法线本身出现周期或重放'
    if not max(h['spatialPeaks'])<=limit['spatialPeak']:
        return f"反射空间峰 {max(h['spatialPeaks']):.3f} 超出已知上界 {limit['spatialPeak']}"
    if not (max(h['temporal'])<limit['temporal'] and h['correlation']<limit['correlation']):
        return '反射在时间上重放，吊灯倒影解释不了'
    return None


def regions(d, limit):
    bad = {k:v for k,v in d['regions'].items() if v['passed'] is not True}
    if not bad or set(bad)-set(limit['regions']):
        return '未过的区域不在已归因范围：'+'，'.join(sorted(set(bad)-set(limit['regions'])))
    for k,v in bad.items():
        if not (v['samples']>0 and v['light255']>0):
            return f'{k} 没有取到背阴区或受光区'
        if not 0<=v['leak']<=limit['leak']:
            return f"{k} 直射漏光 {v['leak']:.3g} 超出已知上界 {limit['leak']:.3g}"
        # 上界为 1 时沿用条款的严格小于
        if not 0<=v['difference255']<limit['difference255']:
            return f"{k} 亮度差 {v['difference255']:.3f} 超出已知上界 {limit['difference255']}"
    return None


def flicker_segments(d, limit):
    """T6.2：未过的段都在已归因的段里，新版自己的 P99 不超过已知上界。跳变率仍按条款 < 1%；
    limits.jump 另列了上界的段，跳变率与 P99 还都不得高于配齐鱼单的旧版。新版一变差就阻断"""
    bad = {k:v for k,v in d['segments'].items() if v['passed'] is not True}
    if not bad or set(bad)-set(limit['segments']):
        return '未过的段不在已归因范围：'+'，'.join(sorted(set(bad)-set(limit['segments'])))
    for k,v in bad.items():
        c, top = v['current'], limit.get('jump',{}).get(k)
        if top is None and not 0<=c['jump']<0.01:
            return f"{k} 跳变率 {c['jump']:.4f} 不再低于 1%"
        if top is not None and not (0<=c['jump']<=top and c['jump']<=v['baseline']['jump'] and c['p99']<=v['baseline']['p99']):
            return f"{k} 跳变率 {c['jump']:.4f} 超出已知上界 {top}，或跳变率、P99 高于旧版"
        if not 0<=c['p99']<=limit['segments'][k]:
            return f"{k} 新版 P99 {c['p99']} 超出已知上界 {limit['segments'][k]}"
    if limit.get('requireMatchedFish') and (d.get('lacks')!=[] or d.get('standins')!={}):
        return '豁免以旧版配齐同样的鱼为前提，基线缺鱼、用了替身或缺少回放记录，不适用'
    return None


def saturated_fish(d, limit):
    """L2.1：只有鱼未过，且是单开相加偏少（偏多意味着光算重了）；关掉窄带底色修正后，同一块要回到条款以内，证明误差只来自那项修正"""
    v, tol = d['data'], limit['clause']
    bad = {k for k,r in v['sum'].items() if not abs(r-1)<=tol}
    if bad!={'fish'}:
        return '未过的部位不只是鱼：'+'，'.join(sorted(bad))
    if not limit['fish']<=v['sum']['fish']<1:
        return f"鱼 {v['sum']['fish']:.4f} 不在已知范围 {limit['fish']}–1 内"
    if not (v['plain'] and all(abs(r-1)<=tol for r in v['plain'].values()) and 'fish' in v['plain']):
        return '关掉窄带底色修正后仍不可加，误差另有来源'
    if not (v['duv'] and max(v['duv'].values())<=limit['duv']):
        return '灯色与通道表不符'
    return None


RULES = {f.__name__:f for f in (no_table,lamp_reflection,regions,flicker_segments,saturated_fish)}


def load(path=Path(__file__).with_name('waivers.json')):
    table = {}
    for w in json.loads(path.read_text(encoding='utf8')):
        if w['rule'] not in RULES or not w['reason'] or not w['evidence']:
            raise ValueError(f"豁免缺规则、原因或依据：{w['clause']} {w['scenes']}")
        for s in w['scenes']:
            if (s,w['clause']) in table:
                raise ValueError(f"重复豁免 {s} {w['clause']}")
            table[s,w['clause']] = w
    return table


def species(id):
    """→ 模型名, 鱼种 JSON。fishgate、fishmove 的物种例外都登记在鱼种 JSON 的 exempt 里"""
    m = re.search(rf"id:'{id}'[^\n]*?model:'([^']+)'",(ROOT/'desktop/src/fish/species.js').read_text(encoding='utf8'))
    model = m.group(1) if m else id
    return model,json.loads((ROOT/f'desktop/scripts/fish/species/{model}.json').read_text(encoding='utf8'))


def same_surface(row, limit):
    """F3.3：取样窗口随转身扫到别的色块。限定在同一块体表的辅助读数要照原条款达标，共同格数也要够 → (成立, 说明)"""
    d = row.get('data') or {}
    got, cover = d.get('paired'), d.get('coverage')
    if not got or None in got or not cover or min(b for _,b in cover)<=0:
        return False,'没有同一体表的辅助读数'
    share = min(a/b for a,b in cover)
    ok = finite(got) and got[0]>=limit['floor'] and got[0]>=2*got[1] and share>=limit['cover']
    return ok,f"同一体表读数 {got[0]:.4f} / {got[1]:.4f}（≥ {limit['floor']} 且 ≥ 2 倍），共同格数 {share*100:.0f}%（≥ {limit['cover']*100:.0f}%）"


def ghosts(rows, entries, limit=4):
    """F5.3：残影 ≤ 4 px 算过；超了只有登记过的鱼能豁免，且要有同相位无鱼归因、鱼自身残影不超过登记值 → (类别, 说明)"""
    top = max(r['ghost'] for r in rows)
    if top<=limit:
        return 'pass',f'残影 {top:.1f} px'
    e = next((e for e in entries if e['code']=='F5.3' and e['rule']=='fishTrail'),None)
    if not e:
        return 'new',f'残影 {top:.1f} px，超过 {limit} px'
    if any('fishTrail' not in r for r in rows):
        return 'new',f'残影 {top:.1f} px，没有无鱼归因（加 --pair）就不能核验例外'
    own = max(r['fishTrail'] for r in rows)
    if not finite(rows) or round(own,1)>e['limits']['fishTrail']:
        return 'new',f"残影 {top:.1f} px，鱼自身 {own:.1f} px，超出登记的 {e['limits']['fishTrail']} px"
    return 'waived',f"残影 {top:.1f} px，鱼自身 {own:.1f} px ≤ {e['limits']['fishTrail']} px。{e['reason']}"


def finite(x):
    if isinstance(x,dict):
        return all(map(finite,x.values()))
    if isinstance(x,(list,tuple)):
        return all(map(finite,x))
    return not isinstance(x,float) or math.isfinite(x)


def classify(scene, clause, result, table):
    """→ ('pass' | 'waived' | 'new', 说明)。数据缺项、非有限值、页面报错一律不豁免"""
    if result.get('errors') or result.get('error'):
        return 'new','页面报错或条款没跑完'
    if result.get('passed') is True:
        return 'pass',''
    w = table.get((scene,clause))
    if not w:
        return 'new',''
    try:
        why = '有非有限值' if not finite(result) else RULES[w['rule']](result,w.get('limits',{}))
    except (KeyError,TypeError,ValueError,IndexError) as e:
        why = f'缺少核验所需的数据（{type(e).__name__}: {e}）'
    return ('new','豁免前提不成立：'+why) if why else ('waived',w['reason'])
