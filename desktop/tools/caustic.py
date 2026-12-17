"""T5.3：先关焦散、固定主石与木背阴区；同模拟时刻、帧号和 PCSS 种子比较最终输出。
判据两条：① 规格原文的“阴影区平均亮度差”<1/255（10 个时刻平均）；② 开焦散后背阴区的直射光缓冲仍严格为 0（真正的漏光检查）。
逐时刻、逐像素绝对差的平均 pixel255 只记录：它含相机与石面之间的光柱明暗和亮砂反弹，两者都是该有的光。"""
import numpy as np
from driver import lum


def measure(a,b,shadow,lit,leak=0.0):
    delta = abs(a.astype(float)-b)
    dark = abs(float((a.astype(float)-b)[shadow].mean())) if shadow.any() else None
    light = float(delta[lit].mean()) if lit.any() else None
    return dict(samples=int(shadow.sum()),difference255=dark,pixel255=float(delta[shadow].mean()) if shadow.any() else None,
                leak=float(leak),light255=light,passed=dark is not None and dark<1 and leak==0 and light is not None and light>0)


def leading(ids, entities, name):
    """这个机位的主石 / 主木：画面里占像素最多的那一件。不比布局里的倍率（有的是数，有的是三轴数组；碎石原件小，倍率反而最大），
    也不看光照，所以不会挑着好过的选"""
    k,n = np.unique(entities[(ids==name) & (entities!='')],return_counts=True)
    return str(k[n.argmax()]) if n.size else None


def check():
    mask = np.array([True,False])
    cases = {k:measure(np.zeros(2),v,mask,~mask)['passed'] for k,v in
             [('遮挡',[0,3]),('泄漏',[1,3]),('无焦散',[0,0])]}
    ids, own = np.array(['wood']*5+['rockHi']*9), np.array(['']*1+['枝']*1+['主木']*3+['主石']*6+['碎石']*3)
    return dict(cases,直射泄漏=measure(np.zeros(2),[0,3],mask,~mask,1e-4)['passed'],
                选错主件=(leading(ids,own,'wood'),leading(ids,own,'rockHi'),leading(ids,own,'coral'))!=('主木','主石',None))


def run(r):
    data = {}
    kinds = r.ev('__dt.tank.hard.list.map(e=>e.kind)')
    if not {'wood','rock'} & set(kinds):
        raise ValueError('既无主石也无主木')
    primary = {}
    for cam in ('cam_wood_root','cam_hero'):
        r.pose(cam)
        r.ev('__dt.set({caustic:0})')
        r.still(100)
        r.ev("__dt.pipe.skip.add('gi')")
        # 给 12 帧 TAA 中的每一个阴影采样种子预取关焦散直射。任何一帧见光都不算纯背阴。
        direct = np.zeros((r.h,r.w),'f')
        for i in range(12):
            r.still(1,200+i)
            np.maximum(direct,lum(r.hdr('lit')),out=direct)
        ids, entities = r.labels(entities=True)
        lit = direct>.1
        masks = {k:(ids==k) & (direct==0) for k,n in (('wood','wood'),('rockHi','rock')) if n in kinds}
        primary[cam] = [k for k in (leading(ids,entities,'wood'),leading(ids,entities,'rockHi')) if k]
        masks.update({k:(entities==k) & (direct==0) for k in primary[cam]})
        for k,m in masks.items():
            r.image(cam+'-shadow-'+k,255*m)
        r.ev('__dt.set({caustic:1})')
        leak = np.zeros((r.h,r.w),'f')
        for i in range(12):
            r.still(1,200+i)
            np.maximum(leak,lum(r.hdr('lit')),out=leak)
        # 光柱与水面亮纹随波起伏，单个时刻的区域均值会在 ±2/255 间摆动；4 秒内取 10 个时刻求平均，量的才是漏光
        pair, single = [0.0,0.0], 0.0
        for i in range(10):
            r.ev('__dt.clock.t+=0.4')
            for power in (0,1):
                r.ev('x=>__dt.set({caustic:x})',power)
                r.still(12)
                a = r.screen()
                if i==0:
                    r.image(cam+'-caustic-'+str(power),a)
                shot = lum(a).astype(float)
                pair[power] = pair[power]+shot/10
                single = single+abs(shot-prev)/10 if power else single
                prev = shot
        r.ev("__dt.pipe.skip.delete('gi')")
        for k,m in masks.items():
            data[cam+'/'+k] = dict(measure(*pair,m,lit,leak[m].max() if m.any() else 0),pixel255=float(single[m].mean()) if m.any() else None)
    return dict(primary=primary,regions=data,passed=all(x['passed'] for x in data.values()))
