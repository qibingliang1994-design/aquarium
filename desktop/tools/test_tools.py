"""验收工具自己的离线单测，不开浏览器、不占显卡：python -X utf8 -m unittest discover -s desktop/tools
随 tests/desktop-tools.test.js 进 Vitest。豁免核验与流程编排要 numpy / Pillow / playwright / Windows，缺了就跳过那几组"""
import copy
import importlib.util
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock
sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
sys.path.insert(0,str(HERE))
import assetkey, quiet, waivers                                                              # noqa: E401

has = lambda *names: all(importlib.util.find_spec(n) for n in names)
SCENES = ['classic','planted','reef','iwagumi','donha','yururi','ashy','pond','garden']


class Assets(unittest.TestCase):
    """真实名单 + 临时资产目录与快照：改谁的资产，谁的键才变"""
    @classmethod
    def setUpClass(cls):
        cls.need, why = assetkey.asset_needs(SCENES,shutil.which('node') or 'node')
        assert not why, why

    def setUp(self):
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.desk, self.snap = Path(t.name)/'desk', Path(t.name)/'snap'
        self.assets = self.desk/'public/assets'
        for d in set().union(*self.need.values())|{'models/nobody'}:
            self.put(self.assets/d/'a.bin')
        self.put(self.desk/'public/guard.js')
        entry = dict(file='js/index-AAAAAAAA.js',css=['js/index-CCCCCCCC.css'],assets=['js/species-neon-BBBBBBBB.glb'],dynamicImports=[f'src/scenes/{s}.js' for s in SCENES])
        book = {'index.html':entry}
        for s in SCENES:
            self.put(self.desk/f'src/scenes/{s}.js',"shell:'ada'")
            book[f'src/scenes/{s}.js'] = dict(file=f'js/{s}-AAAAAAAA.js')
            self.put(self.snap/f'js/{s}-AAAAAAAA.js',s)
        for f in ('index.html',entry['file'],*entry['css'],*entry['assets']):
            self.put(self.snap/f)
        self.put(self.snap/'.vite/manifest.json',json.dumps(book))
        self.before = self.keys()

    def put(self, p, text='x'):
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text(text,encoding='utf8')

    def keys(self, need=None):
        return {s:assetkey.scene_key(self.snap,s,(need or self.need)[s],self.desk) for s in SCENES}

    def changed(self, need=None, before=None):
        return [s for s,k in self.keys(need).items() if k!=(before or self.before)[s]]

    def test_reef_only(self):
        mine = self.need['reef']-set().union(*(v for s,v in self.need.items() if s!='reef'))
        self.assertIn('models/coral_anemone',mine)
        self.put(self.assets/'models/coral_anemone/a.bin','改过')
        self.assertEqual(self.changed(),['reef'])
        self.put(self.assets/'models/coral_anemone/new.bin')
        self.assertEqual(self.changed(),['reef'])

    def test_shared(self):
        for f in ('hdris/a.bin','textures/wood_floor/a.bin','models/moss_base/a.bin','以后新加的目录/x.bin','readme.txt'):
            with self.subTest(f):
                before = self.keys()
                self.put(self.assets/f,'改过')
                self.assertEqual(self.changed(before=before),SCENES)

    def test_shell_surface(self):
        self.put(self.assets/'textures/wood_ash/a.bin','改过')
        self.assertEqual(self.changed(),['iwagumi','donha','yururi','ashy'])

    def test_unused(self):
        self.put(self.assets/'models/nobody/a.bin','改过')
        self.assertEqual(self.changed(),[])

    def test_fallback_counts_everything(self):
        for name,need in (('名单导不出',dict.fromkeys(SCENES)),('名单里的目录不存在',{s:{'models/missing'} for s in SCENES})):
            with self.subTest(name):
                before = self.keys(need)
                self.put(self.assets/'models/nobody/a.bin',name)
                self.assertEqual(self.changed(need,before),SCENES)

    def test_export_failure_is_wide(self):
        for node,script in (('没有这个程序','x'),(shutil.which('node') or 'node',str(self.snap/'missing.mjs'))):
            need, why = assetkey.asset_needs(['reef'],node,script)
            self.assertEqual(need,{'reef':None})
            self.assertTrue(why['reef'])

    def test_bundled_files_by_content(self):
        for f in ('js/species-neon-BBBBBBBB.glb','js/index-CCCCCCCC.css'):
            with self.subTest(f):
                before = self.keys()
                self.put(self.snap/f,'改过')
                self.assertEqual(self.changed(before=before),SCENES)
        before = self.keys()
        self.put(self.snap/'js/reef-AAAAAAAA.js','改过')
        self.assertEqual(self.changed(before=before),['reef'])

    def test_undeclared(self):
        self.assertEqual(assetkey.undeclared({'models/x/a.jpg','hdris/new.hdr'},{'models/y'}),['models/x'])
        self.assertEqual(assetkey.undeclared({'models/y/a.jpg'},{'models/y'}),[])
        self.assertEqual(assetkey.undeclared({'models/x/a.jpg'},None),[])


CALM = dict(gpu=dict(util=2.,memory=1.,samples=[2.],pstate=['P0'],temperature=[41.]),power=dict(source='交流电',percent=100,mhz=0),cpu=12.,heavy=[])


class Quiet(unittest.TestCase):
    def env(self, **over):
        return {**copy.deepcopy(CALM),**over}

    def test_branches(self):
        self.assertEqual(quiet.reasons(self.env()),[])
        for word,over in {'显卡忙':dict(gpu=dict(CALM['gpu'],util=60.)),'显存带宽 40%':dict(gpu=dict(CALM['gpu'],memory=40.)),'限频 89%':dict(power=dict(CALM['power'],percent=89)),
                          '限频 3000 MHz':dict(power=dict(CALM['power'],mhz=3000)),'处理器忙':dict(cpu=80.),'blender.exe':dict(heavy=['blender.exe（42）']),
                          '显卡占用读不到':dict(gpu=dict(error='没有 nvidia-smi')),'处理器占用读不到':dict(cpu=dict(error='x'))}.items():
            with self.subTest(word):
                why = quiet.reasons(self.env(**over))
                self.assertEqual(len(why),1)
                self.assertIn(word,why[0])

    def test_guard_retries_load_only(self):
        busy = self.env(gpu=dict(CALM['gpu'],util=60.))
        for name,reads,ok,n in (('余波散去',[busy,self.env()],True,2),('一直忙',[busy,busy],False,2),('限频不等',[self.env(power=dict(CALM['power'],percent=89))],False,1)):
            with self.subTest(name):
                read = mock.Mock(side_effect=reads)
                self.assertEqual(quiet.guard(read)['quiet'],ok)
                self.assertEqual(read.call_count,n)

    @unittest.skipUnless(sys.platform=='win32','mbcs 只在 Windows 上有')
    def test_process_names(self):
        rows = '\r\n'.join(f'"{n}","{i}","Console","1","9 K"' for i,n in enumerate(['chrome.exe','msedge.exe','T3 Code.exe','Blender.exe','ffmpeg.exe','electron.exe']))
        with mock.patch.object(quiet.subprocess,'check_output',return_value=rows.encode()):
            self.assertEqual(quiet.heavy(),['Blender.exe（3）','electron.exe（5）','ffmpeg.exe（4）'])

    def test_probe_survives_missing_tools(self):
        with mock.patch.object(quiet.subprocess,'check_output',side_effect=FileNotFoundError('无')), mock.patch.object(quiet,'cpu',return_value=1.):
            self.assertGreaterEqual(len(quiet.reasons(quiet.probe())),2)

    def test_eligible(self):
        ok, bad = dict(quiet=True,reasons=[]), dict(quiet=False,reasons=['忙'])
        for before,after,bypass,complete,want in ((ok,ok,False,True,True),(ok,ok,True,True,False),(bad,ok,True,True,False),(ok,bad,False,True,False),(ok,ok,False,False,False)):
            check, eligible = quiet.verdict(before,after,bypass,complete)
            self.assertEqual(eligible,want)
            self.assertEqual(check['quiet'],before['quiet'] and after['quiet'])


@unittest.skipUnless(has('numpy','PIL'),'核验沿用条款原来的 judge，要 numpy 与 Pillow')
class Waivers(unittest.TestCase):
    """数值取自 2026-12-17 的原始结果"""
    ratio = [1.,.5,.25,1.]

    def setUp(self):
        self.table = waivers.load()
        v = [.0266*k for k in self.ratio]
        self.t12 = dict(pixels=dict(table=0,wall=118067,shadow=440),causticDelta=dict(table=0,wall=.00123,shadow=0.),linear=dict(table=[0]*4,wall=v,shadow=[x/4 for x in v]),
                        ratios={},audit=dict(additive=0,emission=0,gap=-2.86e-8),passed=False)
        wave = lambda peak,ok: dict(spatialPeaks=[.5,peak],temporal=[.9,.936],closest=[1,2],correlation=.982,passed=ok)
        self.t51 = dict(normal=wave(.663,True),highlight=wave(.9276,False),passed=False)
        area = lambda d,leak=0.,ok=True: dict(samples=9000,difference255=d,pixel255=2.,leak=leak,light255=.5,passed=ok)
        self.donha = dict(regions={'cam_wood_root/rockHi':area(.63),'cam_wood_root/p1':area(1.194,ok=False)},passed=False)
        self.ashy = dict(regions={'cam_hero/rockHi':area(.02),'cam_hero/wood':area(.047,5.5301189405554396e-8,False)},passed=False)
        seg = lambda p,base,j=.0012: dict(current=dict(p99=p,jump=j),baseline=dict(p99=base,jump=.0003),passed=p<=base)
        self.t62 = dict(segments={'cam_hero-fixed-60':seg(5,5),'cam_oblique_45-fixed-60':seg(6,5),'cam_oblique_45-fixed-180':seg(7,5),'cam_oblique_45-orbit-60':seg(12,25,.0009)},passed=False)          # 2026-12-18 classic

    def kind(self, scene, clause, d):
        return waivers.classify(scene,clause,d,self.table)[0]

    def broken(self, scene, clause, base, **cases):
        """每种退化都必须升级为阻断"""
        self.assertEqual(self.kind(scene,clause,base),'waived')
        for name,change in cases.items():
            with self.subTest(name):
                d = copy.deepcopy(base)
                change(d)
                self.assertEqual(self.kind(scene,clause,d),'new')

    def test_table(self):
        self.assertEqual(sorted(self.table),sorted([(s,c) for s in ('iwagumi','donha','yururi','ashy') for c in ('T1.2','T5.1')]+[('donha','T5.3'),('ashy','T5.3'),('classic','T6.2'),('planted','T6.2')]))
        for w in self.table.values():
            for f in w['evidence']:
                self.assertTrue((waivers.ROOT/f.split('#')[0]).is_file(),f)

    def test_no_table(self):
        self.broken('iwagumi','T1.2',self.t12,
            出现台面=lambda d:d['pixels'].update(table=50),墙比例异常=lambda d:d['linear']['wall'].__setitem__(1,.02),影比例异常=lambda d:d['linear']['shadow'].__setitem__(3,.02),
            悬空=lambda d:d['audit'].update(gap=.06),测不到悬空=lambda d:d['audit'].update(gap=None),加法贴片=lambda d:d['audit'].update(additive=1),发光=lambda d:d['audit'].update(emission=1),
            墙没有焦散=lambda d:d['causticDelta'].update(wall=0),墙没取到样=lambda d:d['pixels'].update(wall=0),缺数据=lambda d:d.pop('audit'),非有限值=lambda d:d['linear']['wall'].__setitem__(0,float('nan')))

    def test_lamp_reflection(self):
        self.broken('ashy','T5.1',self.t51,法线有周期=lambda d:d['normal'].update(passed=False),峰更强=lambda d:d['highlight'].update(spatialPeaks=[.99]),
            反射循环=lambda d:d['highlight'].update(temporal=[.985]),反射重放=lambda d:d['highlight'].update(correlation=.9995),静止=lambda d:d.update(highlight=dict(passed=False)),报错=lambda d:d.update(errors=['x']))

    def test_regions(self):
        at = lambda k,**v: lambda d: d['regions'][k].update(v)
        self.broken('donha','T5.3',self.donha,漏光=at('cam_wood_root/p1',leak=1e-9),亮度超界=at('cam_wood_root/p1',difference255=2.01),别处也未过=at('cam_wood_root/rockHi',passed=False),
            没取到样=at('cam_wood_root/p1',samples=0),没有焦散=at('cam_wood_root/p1',light255=0.),缺漏光数据=lambda d:d['regions']['cam_wood_root/p1'].pop('leak'))
        self.broken('ashy','T5.3',self.ashy,漏光超过一个最小单位=at('cam_hero/wood',leak=1.2e-7),亮度超原门槛=at('cam_hero/wood',difference255=1.),别处漏光=at('cam_hero/rockHi',passed=False))

    def test_flicker_segments(self):
        at = lambda k,**v: lambda d: d['segments'][k]['current'].update(v)
        self.broken('classic','T6.2',self.t62,新版变差=at('cam_oblique_45-fixed-180',p99=8),跳变超标=at('cam_oblique_45-fixed-60',jump=.011),
            别的段未过=lambda d:d['segments']['cam_hero-fixed-60'].update(passed=False),缺数据=lambda d:d['segments']['cam_oblique_45-fixed-60'].pop('current'))
        self.assertEqual(self.kind('reef','T6.2',self.t62),'new')

    def test_planted_requires_matching_fish(self):
        data = dict(passed=False,lacks=[],standins={},segments={
            'cam_wood_root-fixed-180':dict(passed=False,current=dict(p99=27,jump=.0053))})
        self.broken('planted','T6.2',data,缺鱼=lambda d:d.update(lacks=['panda']),
                    使用替身=lambda d:d.update(standins={'cardinal':'tetra'}),
                    缺少记录=lambda d:d.pop('lacks'))

    def test_only_listed_scenes(self):
        for s,c,d in (('classic','T1.2',self.t12),('reef','T5.1',self.t51),('iwagumi','T5.3',self.donha),('donha','T6.1',dict(passed=False))):
            self.assertEqual(self.kind(s,c,d),'new')
        self.assertEqual(self.kind('classic','T6.1',dict(passed=True)),'pass')


@unittest.skipUnless(sys.platform=='win32' and has('numpy','PIL','playwright'),'流程编排依赖 msvcrt 与 playwright')
class Flow(unittest.TestCase):
    def test_summary_and_exit(self):
        import check
        with tempfile.TemporaryDirectory() as t:
            w = Waivers('test_table')
            w.setUp()
            bad = copy.deepcopy(w.t12)
            bad['audit']['gap'] = .06
            for name,d in (('ok',w.t12),('bad',bad)):
                (Path(t)/f'{name}.json').write_text(json.dumps({'T1.2':d}),encoding='utf8')
            table = waivers.load()
            cache = {'reef/T6.1':dict(passed=True),'ashy/T1.2':dict(passed=False,path=f'{t}/ok.json'),'donha/T1.2':dict(passed=False,path=f'{t}/bad.json'),'yururi/T1.2':dict(passed=False,path=f'{t}/没了.json')}
            good = [('reef','T6.1'),('ashy','T1.2')]
            sort = lambda every,broken={}: check.sort_out(every,cache,broken,table)
            self.assertEqual([v[0] for v in sort(good).values()],['过','豁免'])
            self.assertEqual((check.exit_code(sort(good),False),check.exit_code(sort(good),True)),(0,1))
            self.assertEqual(check.exit_code(sort(good[:1]),True),0)
            for s in ('donha','yururi','iwagumi'):                     # 前提退化、原始结果没了、没测过
                self.assertEqual(check.exit_code(sort([*good,(s,'T1.2')]),False),1,s)
            self.assertEqual(check.exit_code(sort(good,{('ashy','T1.2'):'页面报错'}),False),1)
            text = check.summary(sort([*good,('donha','T1.2')]))
            for line in ('通过 1 项','已知豁免（已核验边界） 1 项','新增未过 / 出错（阻断） 1 项'):
                self.assertIn(line,text)

    def test_perf_guard(self):
        """不安静时在开浏览器、建证据目录之前就退出"""
        import perf
        bad = dict(quiet=False,reasons=['显卡忙：核心 60%'])
        with mock.patch.object(perf,'hold') as hold, mock.patch.object(perf.quiet,'guard',return_value=bad), mock.patch.object(perf,'Run') as run, \
             mock.patch.object(perf,'sync_playwright') as web, mock.patch.object(sys,'argv',['perf.py']), mock.patch.object(sys,'stderr') as err:
            self.assertEqual(perf.main(),quiet.DIRTY)
            hold.assert_called_once_with(every=True)
            run.assert_not_called()
            web.assert_not_called()
            self.assertIn('核心 60%',''.join(c.args[0] for c in err.write.call_args_list))
            run.side_effect = InterruptedError                  # 带上开关就越过守卫，走到建证据目录
            with mock.patch.object(sys,'argv',['perf.py','--allow-dirty-env']), self.assertRaises(InterruptedError):
                perf.main()


@unittest.skipUnless(sys.platform=='win32','显卡排队与常驻页面只在 Windows 上用')
class Live(unittest.TestCase):
    """常驻页面：什么能复用、什么只换鱼、什么必须整页刷新"""
    def setUp(self):
        import live
        t = tempfile.TemporaryDirectory()
        self.addCleanup(t.cleanup)
        self.live, self.desk = live, Path(t.name)/'desktop'
        for f in ('src/main.js','index.html','public/assets/models/stone/a.bin','public/assets/models/fish_a/alb.webp','public/assets/models/fish_b/alb.webp'):
            self.put(f)
        self.old = dict(key='k',busy=False,**live.state(self.desk))

    def put(self, f, text='x'):
        p = self.desk/f
        p.parent.mkdir(parents=True,exist_ok=True)
        p.write_text(text,encoding='utf8')

    def plan(self, key='k', **old):
        return self.live.plan({**self.old,**old},key,self.live.state(self.desk))

    def test_reuse(self):
        self.assertEqual(self.plan(),[])

    def test_only_fish(self):
        self.put('public/assets/models/fish_a/alb.webp','改过')
        self.assertEqual(self.plan(),['fish_a'])

    def test_reload(self):
        self.assertEqual(self.plan(key='别的地址'),'reload')
        self.assertEqual(self.plan(busy=True),'reload')                       # 上次没正常收尾
        self.assertEqual(self.live.plan(None,'k',self.live.state(self.desk)),'reload')
        for f in ('src/main.js','public/assets/models/stone/a.bin','public/assets/models/fish_c/alb.webp'):
            with self.subTest(f):
                self.setUp()
                self.put(f,'改过')
                self.assertEqual(self.plan(),'reload')


if __name__=='__main__':
    unittest.main()
