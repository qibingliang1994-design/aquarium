"""python tools/verify.py [证据根目录] [T1.2,T6.2,...] [--self-check]"""
import sys
sys.dont_write_bytecode = True
import time
import traceback
from playwright.sync_api import sync_playwright
from driver import Browser, Run, parser, write, fingerprint
from slot import hold
import shoot, spill, bounce, emission, penumbra, tiling, vein, waves, caustic, clip, flicker, fish, wetline

CLAUSES = {'T1.2':spill,'T1.3①':bounce,'T1.3②':emission,'T1.3③':penumbra,
           'T2.2':tiling,'T3.1':vein,'T4.1':wetline,'T5.1':waves,'T5.3':caustic,'T6.1':clip,'T6.2':flicker,'3.4':fish}
# 同一页接着跑：会推进鱼群的 3.4、会重建避障的 T1.3①、会挪动硬景的 T4.1 放后面，不影响别的条款取的画面
LAST = ['T5.1','T1.3③','3.4','T1.3①','T4.1']


def self_check(r):
    controls = {}
    failed = []
    for k,m in CLAUSES.items():
        cases = m.check()
        positive,*negative = cases.values()
        print(k,cases)
        controls[k] = cases
        if not positive or not negative or any(negative):
            failed.append(k)
    write(r.out/'controls.json',dict(cases=controls,failed=failed))
    return bool(failed)


def main():
    ap = parser()
    ap.add_argument('clauses',nargs='?')
    ap.add_argument('--self-check',action='store_true')
    ap.add_argument('--shots',help='跑条款之前，先在同一张页面里取图存到这个目录')
    ap.add_argument('--shot-cams',default='cam_hero')
    ap.add_argument('--replay',help='T6.2 诊断，锁定已有证据目录中的逐帧鱼体姿态')
    ap.add_argument('--match-fish',action='store_true',help='T6.2 让网页基线加载桌面鱼模型，check.py flicker 默认开')
    a = ap.parse_args()
    if a.replay and a.clauses!='T6.2' or a.match_fish and 'T6.2' not in (a.clauses or 'T6.2').split(','): ap.error('回放与配鱼对照只适用于 T6.2')
    if a.self_check:
        return self_check(Run(a,list(CLAUSES)))
    order = a.clauses.split(',') if a.clauses else list(CLAUSES)
    order.sort(key=lambda k: LAST.index(k) if k in LAST else -1)
    if set(order)-CLAUSES.keys() or len(set(order))!=len(order):
        ap.error('可用条款（不重复） '+','.join(CLAUSES))
    hold()
    r = Run(a,order)
    data = {}
    with sync_playwright() as p:
        b = Browser(p,r.w,r.h,hold.index)
        moved = drawn = False
        if a.shots:                                      # 新开的页面先取图，与单独跑 shoot.py 逐位相同；不算进条款
            t0 = time.time()
            try:
                r.open(b)
                files = shoot.capture(r,a.shots,a.shot_cams.split(','),fmt='png')
                data['shots'] = dict(passed=not r.errors,files=list(map(str,files)),errors=r.errors[:3])
            except Exception as e:
                data['shots'] = dict(passed=False,error=str(e))
                traceback.print_exc()
                moved = True                             # 页面状态说不准，条款另开一页
            data['shots']['seconds'] = round(time.time()-t0,1)
            drawn = True
            write(r.out/'verify.json',data)
        for k in order:
            print(k,flush=True)
            start, t0 = len(r.errors), time.time()
            try:
                # 鱼群推进过：reset() 只退回画面上的鱼，不退回模拟内部状态，必须重开。
                # 取图也推进了鱼群，但 T6.1 只定格、不再推进，九缸实测退回后的数值与 full 里完全相同，可以接着用这张页面
                if moved or drawn and k!='T6.1':
                    r.open(b)
                else:
                    r.again(b)
                moved, drawn = k in ('T6.2','3.4'), drawn and k=='T6.1'
                m = CLAUSES[k]
                result = m.run(r,b) if m is flicker else m.run(r)
                if len(r.errors)>start:
                    result.update(passed=False,errors=r.errors[start:start+3])
            except Exception as e:
                result = dict(passed=False,error=str(e))
                traceback.print_exc()
            result['seconds'] = round(time.time()-t0,1)
            data[k] = result
            print(k,result['passed'],flush=True)
            write(r.out/'verify.json',data)
            r.save()
        b.close()
    r.meta['endFingerprint'] = fingerprint()
    r.save()
    return not all(x['passed'] for x in data.values())


if __name__=='__main__':
    sys.exit(main())
