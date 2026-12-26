"""样板门禁量具要能拒绝缺样、坏样和恰好超过临界值的输入。"""
import unittest
try:
    import numpy as np
    from fishslice import (check_gain, thin_gain, check_spacing, fidelity, check_front_film,
                           check_steady, bad, check_contact, check_tissue, profiles, topology)
    from fishmove import history_reset, history_failures, slice_failures
except ModuleNotFoundError as err:
    if err.name not in ('numpy','PIL','cv2','playwright'): raise
    raise unittest.SkipTest(f'未安装 {err.name}') from err


class SliceTests(unittest.TestCase):
    def test_gain_limits(self):
        zones = ('dorsal','ventral','tail')
        valid = {k:dict(on=1.15,gain=.15) for k in zones}
        check_gain([valid,valid])
        for bad in ([valid],[valid,{**valid,'tail':dict(on=1.149,gain=.149)}],
                    [valid,{**valid,'dorsal':dict(on=0,gain=float('nan'))}]):
            with self.assertRaises(ValueError):
                check_gain(bad)

    def test_thin_gain(self):
        mask = np.ones((60,100),bool)
        base = np.ones((60,100,3),'f4')
        for zone in thin_gain(base*1.14,base,mask).values():
            self.assertLess(zone['gain'],.15)
        # 全黑基线：看得见的透光算数，暗得显示不出来的不算；近零残值与正好为零结论一样
        for dark in (0,1e-8):
            check_gain([thin_gain(base*.008,base*dark,mask)]*2)
            with self.assertRaises(ValueError):
                check_gain([thin_gain(base*3e-4,base*dark,mask)]*2)
        with self.assertRaises(ValueError):
            thin_gain(base,base,~mask)

    def test_spacing(self):
        def run(values):
            q = dict(frames=3600, nearest=values)
            check_spacing(q)
            return q['spacingP05']
        self.assertEqual(run([.85]*3600), .85)
        for xs in ([],[.9]*3599,[.84]*181+[1]*3419,[np.nan]+[1]*3599):
            with self.assertRaises(ValueError):
                run(xs)

    def test_fidelity(self):
        linear = np.zeros((8,8,3),'f4')
        linear[...,0] = 1
        rough = np.linspace(.35,.45,64).reshape(8,8)
        def result(rgb):
            return fidelity(linear,np.broadcast_to(rgb,linear.shape),rough)
        self.assertTrue(result([1,.25,.25])['colorOK'])
        self.assertFalse(result([1,.26,.26])['colorOK'])
        self.assertTrue(result([1,0,.25])['colorOK'])
        self.assertFalse(result([1,.26,0])['colorOK'])
        self.assertFalse(fidelity(linear,linear,rough*0+.5)['roughOK'])
        with self.assertRaises(ValueError):
            fidelity(linear*0,linear,rough)

    def test_front_film(self):
        a = np.array([1,2,-1,4,5/256,6/256],dtype='f4')
        b = np.array([0,0,-1,0,5,6],dtype='f4')
        self.assertEqual(check_front_film(a,b),2)
        for wrong in (np.roll(b,1),np.zeros_like(b),b+0.01):
            with self.assertRaises(ValueError):
                check_front_film(a,wrong)
        with self.assertRaises(ValueError):
            check_front_film(b,b)

    def test_steady(self):
        ok = dict(startH=6,near=[2520]*5)
        check_steady([ok])
        for f in [dict(ok,startH=1.5),dict(ok,near=[3600]*4+[2519]),dict(ok,near=[3600]*4),
                  dict(ok,startH=np.nan),dict(ok,near=[np.nan]*5)]:
            with self.assertRaises(ValueError):
                check_steady([ok,f])

    def test_counterexamples(self):
        bad()

    def test_missing(self):
        with self.assertRaises(ValueError):
            profiles(np.ones((10,5)),np.ones((10,5)))
        with self.assertRaises(ValueError):
            topology(np.zeros((128,128)))
        with self.assertRaises(ValueError):
            slice_failures([])

    def test_film_history(self):
        old = np.zeros((5,5))
        old[2,2] = -1/32
        now = old.copy()
        vel = np.zeros((5,5,2))
        now[2,2] = -12/32                                      # 膜接着膜积累，不算露出背景
        self.assertEqual(history_reset(old,now,vel,reach=1),dict(exposed=0,missed=0))
        now[2,2] = 1/32
        self.assertEqual(history_reset(old,now,vel,reach=1),dict(exposed=1,missed=0))
        now[2,2] = 2/32                                        # 膜走了，背景却沿用膜的历史
        self.assertEqual(history_reset(old,now,vel,reach=1)['missed'],1)
        with self.assertRaises(ValueError):                    # 膜刚到，却沿用背景的历史
            history_reset(np.abs(old),-now,vel,reach=1)

    def test_extra_history(self):
        main = dict(exposed=5,slow=0,missed=0,slowMissed=0)
        extra = dict(main,slow=3)
        self.assertIsNone(history_failures([main],[extra]))
        self.assertTrue(history_failures([main],[]))
        self.assertTrue(history_failures([dict(main,exposed=0)],[extra]))
        self.assertTrue(history_failures([main],[dict(extra,slowMissed=1)]))
        self.assertTrue(history_failures([dict(main,missed=1)],[extra]))

    def test_thick_skin(self):
        gm = np.array([[[1,0,1,126],[0,0,1,128]]],dtype='u1')
        self.assertEqual(check_tissue(gm),1)
        gm[0,0,0]=0
        with self.assertRaises(ValueError):
            check_tissue(gm)
        with self.assertRaises(ValueError):
            check_tissue(gm[:,1:])

    def test_contact(self):
        hit = dict(gapTL=.02,atContact=1)
        check_contact([hit])
        for bad_hit in ([],[hit,dict(hit,gapTL=.020001)],[dict(hit,atContact=0)],[dict(hit,gapTL=float('nan'))]):
            with self.assertRaises(ValueError):
                check_contact(bad_hit)

    def test_nonfinite(self):
        rows = [dict(speed=i/10,fishTrail=1,noise=1,missed=0,slowMissed=0) for i in range(1,11)]
        rows[1]['noise'] = float('nan')
        self.assertEqual(slice_failures(rows),[.2])
        with self.assertRaises(ValueError):
            topology(np.full((20,20),np.nan))

