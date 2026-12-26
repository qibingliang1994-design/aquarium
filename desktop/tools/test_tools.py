"""验收工具自己的离线单测，不开浏览器、不占显卡：python -X utf8 -m unittest discover -s desktop/tools
随 tests/desktop-tools.test.js 进 Vitest。按组检查 numpy / Pillow / playwright / OpenCV。只有 mbcs 编码测试需要 Windows。"""
import copy
import hashlib
import importlib.util
import json
import os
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


class FishReferences(unittest.TestCase):
    def test_studio_materials(self):
        root = HERE.parent/'scripts/fish'
        record = json.loads((root/'sources.json').read_text('utf8'))['generated']['studioMaterials']
        for image in record['images'].values():
            with self.subTest(material=image['file']):
                self.assertTrue(image['prompts'])
                self.assertEqual(hashlib.md5((root/image['file']).read_bytes()).hexdigest(),image['md5'])

    def test_generated_colors_have_source_and_alignment(self):
        root = HERE.parent/'scripts/fish'
        sources = json.loads((root/'sources.json').read_text('utf8'))
        for path in (root/'species').glob('*.json'):
            views = json.loads(path.read_text('utf8')).get('photo', {}).get('views', {})
            for key, view in views.items():
                with self.subTest(fish=path.stem, view=key):
                    self.assertIn(key, ('dorsal', 'ventral'))
                    record = sources['generated'][path.stem]
                    image = record['images'][key]
                    self.assertTrue(record['model'] and record['date'] and record['license'] and record['references'] and image['prompts'])
                    self.assertEqual(view['file'], image['file'])
                    self.assertEqual(hashlib.md5((root/view['file']).read_bytes()).hexdigest(), image['md5'])
                    x = view['x']
                    self.assertGreaterEqual(len(x), 4)
                    self.assertTrue(all(a<c and b>d for (a,b),(c,d) in zip(x,x[1:])))
                    if 'rawDeltaTL' in image:
                        u0, x0 = x[0]
                        u1, x1 = x[-1]
                        self.assertEqual([round(x0+(u-u0)/(u1-u0)*(x1-x0)-v, 6) for u,v in x], image['rawDeltaTL'])


@unittest.skipUnless(has('numpy','PIL'), '鱼类量具需要 Pillow 与 numpy')
class Filament(unittest.TestCase):
    def test_diameter_on_finished_rings_not_span_between_fins(self):
        import numpy as np
        with mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]):
            from measure import filament_diameter
        # 两根相距很远、轴向分段不等长，不应把长度、左右间距、封口中心计为直径。
        uv, pos = [], []
        for side in range(2):
            uv.extend([[0, 1.5*side+0.5], [1, 1.5*side+0.5]])
            pos.extend([[0, side, 0], [1, side, 0]])
            for t in [0.01, 0.2, 0.99]:
                for phi in np.linspace(0, 1, 9):
                    uv.append([t, 1.5*side+phi])
                    pos.append([t, side+0.002*np.cos(2*np.pi*phi), 0.002*np.sin(2*np.pi*phi)])
        m = dict(X=np.array(pos), part=np.full(len(pos), 5), uv=np.array(uv)/[1,3])
        atlas = dict(size=[100,300], rects=dict(pelvicL=[0,0,100,100],pelvicR=[0,150,100,100]))
        self.assertAlmostEqual(filament_diameter(m, atlas), 0.004)
        m['X'][-7,2] += 0.0011
        self.assertGreater(filament_diameter(m, atlas), 0.005)


@unittest.skipUnless(has('numpy','PIL'), '鱼类量具需要 Pillow 与 numpy')
class CoatGrid(unittest.TestCase):
    def test_body_coats_keep_original_eyes_and_fins(self):
        import numpy as np
        from PIL import Image
        with mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]):
            from measure import coat_tile
        src = np.arange(12*8,dtype='uint8').reshape(8,12)
        im = Image.fromarray(src)
        meta = dict(coats=['甲','乙','丙','丁','戊'],coatBodyHeight=3)
        for i, (x,y) in enumerate([(0,0),(4,0),(4,4),(8,0),(8,4)]):
            tile = np.asarray(coat_tile(im, meta, i))
            np.testing.assert_array_equal(tile[:3],src[y:y+3,x:x+4])
            np.testing.assert_array_equal(tile[3:],src[3:,:4])
        del meta['coatBodyHeight']
        np.testing.assert_array_equal(coat_tile(im, meta, 4),src[4:,4:8])
        meta['coats'] = ['甲','乙']
        np.testing.assert_array_equal(coat_tile(im, meta, 1),src[:,6:])


@unittest.skipUnless(has('numpy','PIL'), '鱼类量具需要 Pillow 与 numpy')
class Width(unittest.TestCase):
    def read(self, evidence, width=0.16):
        with mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]):
            from measure import width_row
        rows = []
        width_row(rows, width, 0.75, evidence)
        self.assertEqual(len(rows), 1)
        return rows[0]

    def test_same_species_uses_matching_length_and_unrounded_limits(self):
        for unit, reference in [('SL',0.16), ('TL',0.12)]:
            w = dict(of=unit, ratio=[reference,reference], src='标本实测')
            self.assertTrue(self.read(w)['ok'])
            self.assertFalse(self.read(w, 0.16801)['ok'])
            self.assertFalse(self.read(w, 0.15199)['ok'])

    def test_landmark_uses_cross_section_instead_of_widest_head(self):
        import numpy as np
        with mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]):
            from measure import section_width
        # 两侧三角面从宽 0.4 线性收窄到 0.2，截面不落在任何顶点上。
        side = np.array([[0,.2,0],[1,.1,.1],[1,.1,-.1]])
        body = np.vstack([side,side*[1,-1,1]])
        self.assertAlmostEqual(section_width(body,np.array([[0,1,2],[3,4,5]]),0.75),0.25)

    def test_one_sample_mean_is_not_a_range(self):
        r = self.read(dict(of='SL', ratio=[0.37,0.37], src='体长端点未注明', provisional='同种均值比'))
        self.assertIsNone(r['ok'])
        self.assertEqual(r['want'], '0.37，仅供对照')

    def test_illustration_and_related_species_do_not_sign_off(self):
        for w in [None, {'painted':'未授权用来量宽.jpg'}]:
            self.assertIsNone(self.read(w)['ok'])
        w = dict(of='SL', ratio=[0.15,0.17], src='线图换算', provisional='同种线图估算',
                 related=[dict(taxon='Stiphodon elegans',ratio=[0.14,0.17],src='标本表')])
        r = self.read(w)
        self.assertIsNone(r['ok'])
        self.assertIn('待核验',r['name'])
        self.assertIn('Stiphodon elegans',r['note'])
        self.assertIn('标本表',r['note'])


class Assets(unittest.TestCase):
    """真实名单 + 临时资产目录与快照：改谁的资产，谁的键才变"""
    @classmethod
    def setUpClass(cls):
        cls.need, why = assetkey.asset_needs(SCENES,shutil.which('node') or 'node')
        assert not why, why

    @unittest.skipUnless(has('PIL','numpy'), '鱼类原片重建需要 Pillow 与 numpy')
    def test_restore_missing_trunk(self):
        folder = self.desk/'bannerfish-skin'/'raw'
        folder.mkdir(parents=True)
        (folder/'side.png').touch()
        # build 在 main 里才导入各鱼的花纹模块，测试也要保留脚本搜索路径。
        with mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]):
            import build
            with mock.patch.object(build,'RAW',self.desk), mock.patch.object(build,'run') as run, mock.patch.object(sys,'argv',['build.py','bannerfish','--force']):
                build.main()
        steps = [(call.args[0][3].name,call.args[0][4:]) for call in run.call_args_list]
        self.assertEqual(steps,[
            ('fetch.py',['bannerfish-crockford','bannerfish-brasher','bannerfish-lukasik']),
            ('fetch.py',['bannerfish-skin']),
            ('photo.py',['bannerfish']),
            ('compose.py',['bannerfish']),
        ])

    @unittest.skipUnless(has('PIL','numpy'), '鱼类原片重建需要 Pillow 与 numpy')
    def test_restore_carp_from_archive(self):
        """只剩校验过的鲤扫描包，离线重建侧图也要找得到 glTF。"""
        import zipfile
        with mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]):
            import fetch
        folder = self.desk/'carp'; folder.mkdir()
        pack = folder/'specimen.zip'
        with zipfile.ZipFile(pack, 'w') as z: z.writestr('source/carp.gltf', '{}')
        manifest = self.desk/'sources.json'
        manifest.write_text(json.dumps({'scans':{'carp':{'uid':'specimen','md5':hashlib.md5(pack.read_bytes()).hexdigest()}}}), 'utf8')
        with mock.patch.object(fetch,'OUT',self.desk), mock.patch.object(fetch,'LIST',manifest), mock.patch.object(fetch,'get') as get:
            fetch.main(['carp'])
            get.assert_not_called()
        self.assertEqual((folder/'raw/source/carp.gltf').read_bytes(), b'{}')

    @unittest.skipUnless(has('PIL','numpy'), '鱼类原片重建需要 Pillow 与 numpy')
    def test_prepared_photos(self):
        # 下载原片和制作贴图必须用不同文件名，旧逻辑会用 JPEG 覆盖转正后的 PNG。
        scripts = HERE.parent/'scripts/fish'
        with mock.patch.object(sys,'path',[str(scripts),*sys.path]):
            import fetch
            entries = json.loads(fetch.LIST.read_text('utf8'))['photos']
            # 用已有的侧图和缺失的原片走两次下载，干净检出也能抓住覆盖和重复下载。
            photo, side = b'original', b'prepared'
            raw = self.desk/'chromis'/'raw'
            raw.mkdir(parents=True)
            (raw/'side.png').write_bytes(side)
            sample = dict(entries['chromis'], md5=hashlib.md5(photo).hexdigest(), sideMd5=hashlib.md5(side).hexdigest())
            manifest = self.desk/'sources.json'
            manifest.write_text(json.dumps(dict(scans={}, photos=dict(chromis=sample))), 'utf8')
            with mock.patch.object(fetch,'OUT',self.desk), mock.patch.object(fetch,'LIST',manifest), mock.patch.object(fetch,'get',return_value=photo) as get:
                fetch.main(['chromis'])
                fetch.main(['chromis'])
                get.assert_called_once()
                self.assertEqual((raw/'orig.jpg').read_bytes(), photo)
                self.assertEqual((raw/'side.png').read_bytes(), side)

            for name, src in entries.items():
                if 'sideMd5' not in src and 'trunkMd5' not in src: continue
                with self.subTest(name=name):
                    self.assertEqual(entries[name]['as'], 'orig.jpg')
                    raw = fetch.OUT/name/'raw'
                    if not (raw/'orig.jpg').exists(): continue
                    with mock.patch.object(fetch,'OUT',self.desk), mock.patch.object(fetch,'get',return_value=(raw/'orig.jpg').read_bytes()) as get:
                        fetch.main([name])
                        fetch.main([name])
                        get.assert_called_once()
                        for key, file in [('sideMd5', 'side.jpg' if name=='stiphodon' else 'side.png'), ('trunkMd5', 'trunk.png')]:
                            if key in src: self.assertEqual(hashlib.md5((self.desk/name/'raw'/file).read_bytes()).hexdigest(), src[key])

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
        assets = assetkey.scan(self.assets)
        return {s:assetkey.scene_key(self.snap,s,(need or self.need)[s],self.desk,assets) for s in SCENES}

    def changed(self, need=None, before=None):
        return [s for s,k in self.keys(need).items() if k!=(before or self.before)[s]]

    def test_default_studio_fish(self):
        for scene, fish in [('classic','cardinal'), ('reef','clown'), ('planted','angelfish'),
                            ('pond','koi'), ('garden','gold'), ('garden','ranchu'), ('yururi','guppy'),
                            ('ashy','bitterling'), ('classic','pearl'), ('donha','tanichthys'), ('iwagumi','harlequin'), ('planted','rummy'),
                            ('reef','chromis'), ('reef','ytang'), ('reef','btang'), ('reef','mandarin'), ('classic ashy','panda')]:
            before = self.keys()
            self.put(self.assets/f'models/studio/fish_{fish}/a.bin','改过')
            self.assertCountEqual(self.changed(before=before),scene.split())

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


@unittest.skipUnless(has('PIL','numpy'), '鱼类制作脚本需要 Pillow 与 numpy')
class StudioFish(unittest.TestCase):
    """独立鱼的分步重建，以及网格改动后实拍动作失配的提示"""
    def setUp(self):
        t = tempfile.TemporaryDirectory(); self.addCleanup(t.cleanup); self.home = Path(t.name)
        path = mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]); path.start(); self.addCleanup(path.stop)

    def touch(self, f, at):
        f.parent.mkdir(parents=True,exist_ok=True); f.write_bytes(b'x'); os.utime(f,(at,at))

    def test_rebuild_only_stale_half(self):
        import build
        out, src = self.home/'out/studio/fish_clown', self.home/'src'
        for f in ('clown_studio.py','clown_maps.py','studio_mesh.py','clown_mesh.mjs','eyemap.py','orbit.py','objnoise.py'): self.touch(src/f,100)
        mesh, paint = ('fish_clown.gltf','fish_clown.bin'), ('alb.webp','nor.jpg','orm.jpg')
        for changed, steps in ((None,[]),('studio_mesh.py',['模型']),('clown_maps.py',['图集']),('eyemap.py',['图集','模型'])):
            with self.subTest(changed):
                for f in (*mesh,*paint): self.touch(out/f,200)
                for f in src.iterdir(): os.utime(f,(100,100))
                if changed: os.utime(src/changed,(300,300))
                with mock.patch.multiple(build,HERE=src,OUT=self.home/'out',TMP=self.home/'tmp'), mock.patch.object(build,'run') as run:
                    build.build_studio('clown',False)
                self.assertEqual([c.args[1][-2:] for c in run.call_args_list],steps)

    def test_default_skips_legacy(self):
        import build
        with mock.patch.object(build,'build_studio') as studio, mock.patch.object(build,'stale') as stale, mock.patch.object(sys,'argv',['build.py','clown','gold']):
            build.main()
        self.assertEqual([c.args[0] for c in studio.call_args_list],['clown','gold'])
        stale.assert_not_called()

    def test_motion_matches_mesh(self):
        import motion
        import numpy as np
        rest = np.arange(12,dtype='<f4').reshape(4,3); d = self.home/'studio/fish_ranchu'; d.mkdir(parents=True)
        (d/'fish_ranchu.bin').write_bytes(rest.tobytes())
        (d/'fish_ranchu.gltf').write_text(json.dumps(dict(meshes=[dict(primitives=[dict(attributes=dict(POSITION=0))])],accessors=[dict(bufferView=0,count=4)],bufferViews=[{}])),'utf8')
        frames = np.zeros((motion.FRAMES,4,8),'<f4'); frames[0,:,:3] = rest; clip = self.home/'.assets-src/ranchu-motion.bin'; clip.parent.mkdir()
        with mock.patch.multiple(motion,STUDIO=self.home/'studio',DESK=self.home):
            self.assertIsNone(motion.matches('ranchu'))                       # 新工作区没有动作文件，不算失配
            self.assertIsNone(motion.matches('clown'))
            frames.tofile(clip); self.assertIs(motion.matches('ranchu'),True)
            frames[0,2,1] += .01; frames.tofile(clip); self.assertIs(motion.matches('ranchu'),False)
            frames[:,:3].tofile(clip); self.assertIs(motion.matches('ranchu'),False)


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
        self.t62 = dict(segments={'cam_hero-fixed-60':seg(5,5),'cam_oblique_45-fixed-60':seg(6,5),'cam_oblique_45-fixed-180':seg(7,5),'cam_oblique_45-orbit-60':seg(12,25,.0009)},passed=False,lacks=[],standins={})          # 2026-12-18 classic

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
        self.assertEqual(sorted(self.table),sorted([(s,c) for s in ('iwagumi','donha','yururi','ashy') for c in ('T1.2','T5.1')]+[('donha','T5.3'),('ashy','T5.3'),('pond','L2.1'),('garden','L2.1')]))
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

    def test_saturated_fish(self):
        d = dict(data=dict(sum=dict(fish=.9797,plant=1.0041),plain=dict(fish=1.,plant=1.),duv=dict(red=2e-5)),passed=False)           # 2026-12-20 garden
        at = lambda k,**v: lambda d: d['data'][k].update(v)
        self.broken('garden','L2.1',d,差得更多=at('sum',fish=.97),光算重了=at('sum',fish=1.02),别处也未过=at('sum',plant=1.02),关掉修正仍不可加=at('plain',fish=.98),
            没有对照=lambda d:d['data'].pop('plain'),对照没量到鱼=lambda d:d['data']['plain'].pop('fish'),灯色不符=at('duv',red=.01),非有限值=at('sum',fish=float('nan')),报错=lambda d:d.update(errors=['x']))
        self.assertEqual(self.kind('planted','L2.1',d),'new')

    def lend(self, scene, limits):
        """表里现在没有 T6.2 的豁免（12-23 重测全过，负责人同意删掉）；规则留着，用当时的条目验它的边界"""
        self.table[scene,'T6.2'] = dict(clause='T6.2',scenes=[scene],rule='flicker_segments',reason='旧条目',limits=dict(requireMatchedFish=True,**limits))

    def test_flicker_segments(self):
        self.lend('classic',dict(segments={'cam_oblique_45-fixed-60':8,'cam_oblique_45-fixed-180':8}))
        at = lambda k,**v: lambda d: d['segments'][k]['current'].update(v)
        self.broken('classic','T6.2',self.t62,新版变差=at('cam_oblique_45-fixed-180',p99=9),缺鱼=lambda d:d.update(lacks=['cardinal']),跳变超标=at('cam_oblique_45-fixed-60',jump=.011),
            别的段未过=lambda d:d['segments']['cam_hero-fixed-60'].update(passed=False),缺数据=lambda d:d['segments']['cam_oblique_45-fixed-60'].pop('current'))
        self.assertEqual(self.kind('reef','T6.2',self.t62),'new')

    def test_planted_requires_matching_fish(self):
        self.lend('planted',dict(segments={'cam_wood_root-fixed-60':51,'cam_wood_root-fixed-180':50},jump={'cam_wood_root-fixed-60':.016,'cam_wood_root-fixed-180':.015}))
        data = dict(passed=False,lacks=[],standins={},segments={
            'cam_wood_root-fixed-180':dict(passed=False,current=dict(p99=50,jump=.01454),baseline=dict(p99=71,jump=.0286))})
        seg = lambda side,**v: lambda d: d['segments']['cam_wood_root-fixed-180'][side].update(v)
        self.broken('planted','T6.2',data,缺鱼=lambda d:d.update(lacks=['panda']),
                    使用替身=lambda d:d.update(standins={'cardinal':'tetra'}),
                    缺少记录=lambda d:d.pop('lacks'),
                    跳变超上界=seg('current',jump=.0151),P99超上界=seg('current',p99=51),
                    跳变高于旧版=seg('baseline',jump=.0145),P99高于旧版=seg('baseline',p99=49),
                    缺旧版=lambda d:d['segments']['cam_wood_root-fixed-180'].pop('baseline'),非有限值=seg('current',jump=float('nan')))

    def test_species_exempt(self):
        """物种例外登记在鱼种 JSON。F3.3 看同一体表读数，F5.3 看鱼自身残影"""
        limit = dict(floor=.01,cover=.6)
        row = lambda paired,coverage=((2638,4318),(4552,7276)): dict(data=dict(paired=paired,coverage=coverage))
        self.assertTrue(waivers.same_surface(row([.0176,.0011]),limit)[0])
        for bad in (row([.0099,.0011]),row([.0176,.009]),row([None,.001]),row([float('nan'),.001]),row([.0176,.0011],((2000,4318),(4552,7276))),row([.0176,.0011],((0,0),(1,1))),{}):
            self.assertFalse(waivers.same_surface(bad,limit)[0],bad)
        entries = waivers.species('bannerfish')[1]['exempt']
        kind = lambda rows,e=entries: waivers.ghosts(rows,e)[0]
        self.assertEqual(kind([dict(ghost=3.9)],[]),'pass')
        self.assertEqual(kind([dict(ghost=34.2,fishTrail=6.3969)]),'waived')
        self.assertEqual(kind([dict(ghost=34.2,fishTrail=6.3969)],[]),'new')
        self.assertEqual(kind([dict(ghost=34.2,fishTrail=6.5)]),'new')
        self.assertEqual(kind([dict(ghost=34.2)]),'new')
        self.assertEqual(kind([dict(ghost=34.2,fishTrail=float('nan'))]),'new')
        listed = {i:sorted((e['code'],e['rule']) for e in waivers.species(i)[1].get('exempt',[])) for i in ('swordtail','rummy','clown','btang','koi','gold','ytang','bannerfish','harlequin','stiphodon')}
        for i in ('swordtail','rummy','clown','btang','koi','gold'):
            self.assertEqual(listed[i],[('F3.3','sameSurface')],i)
        self.assertEqual(listed['ytang'],[('F3.3','noSilver'),('F5.3','fishTrail')])
        for i in ('bannerfish','harlequin','stiphodon'):
            self.assertEqual(listed[i],[('F5.3','fishTrail')],i)

    def test_only_listed_scenes(self):
        for s,c,d in (('classic','T1.2',self.t12),('reef','T5.1',self.t51),('iwagumi','T5.3',self.donha),('donha','T6.1',dict(passed=False))):
            self.assertEqual(self.kind(s,c,d),'new')
        self.assertEqual(self.kind('classic','T6.1',dict(passed=True)),'pass')


@unittest.skipUnless(has('numpy','PIL','playwright'),'流程编排需要 numpy、Pillow 和 playwright')
class Flow(unittest.TestCase):
    def test_smoke_chart(self):
        import numpy as np
        import smoke
        pic = np.zeros((540,960,3),'u1')
        for i,x in enumerate((313,380,447,513,580,647)):
            pic[240:264,x-10:x+10] = 55+i*30
            if not i%2:
                pic[175:195,x-10:x+10,i//2] = 200
        pic[90:98,750:780] = pic[122:130,765:795] = 180
        smoke.check_frame(pic)
        smoke.check_chart(pic)
        with self.assertRaisesRegex(ValueError,'明暗'):
            smoke.check_frame(pic*0)
        with self.assertRaisesRegex(ValueError,'色卡'):
            smoke.check_chart(pic[:,:,::-1])
        straight = pic.copy()
        straight[122:130] = pic[90:98]
        with self.assertRaisesRegex(ValueError,'折射'):
            smoke.check_chart(straight)
        pic[240:264] = 255
        with self.assertRaisesRegex(ValueError,'灰阶'):
            smoke.check_chart(pic)

    def test_smoke_turn(self):
        import numpy as np
        import smoke
        from PIL import Image
        r = mock.Mock(); r.args.species, r.args.coat = 'ranchu',1
        r.screen.side_effect = [np.full((540,960,3),40*k,'u1') for k in range(6)]
        pic = smoke.turn(r)
        self.assertEqual(pic.shape,(1080,2880,3))
        self.assertEqual([int(pic[y,x,0]) for y in (500,1040) for x in (900,1860,2820)],[0,40,80,120,160,200])
        pins = [c.args[1] for c in r.ev.call_args_list if '__dt.pin(p)' in c.args[0]]
        self.assertTrue(all(p['i']==1 for p in pins))
        self.assertAlmostEqual(pins[0]['yaw'],np.pi/2)                        # 第一格正对镜头
        with tempfile.TemporaryDirectory() as t:
            ref = Path(t)/'实拍.png'; Image.new('RGB',(4000,540)).save(ref)
            self.assertEqual(smoke.with_refs(pic,[ref]).shape[1],2880)
            self.assertGreater(smoke.with_refs(pic,[ref]).shape[0],1080)

    def test_smoke_missing_subject(self):
        import numpy as np
        import smoke
        r = mock.Mock()
        r.args.scene, r.args.species, r.args.coat = 'gym_fish','clown',0
        r.meta, r.errors = {}, []
        r.ev.return_value = [['clown',1]]
        r.screen.return_value = np.arange(1200,dtype='u1').reshape(20,20,3)
        with self.assertRaisesRegex(ValueError,'空缸'):
            smoke.capture(r)
        r.args.scene = 'gym_optics'
        r.hdr.return_value = np.ones((8,8,4))
        with mock.patch.object(smoke,'check_chart'), self.assertRaisesRegex(ValueError,'焦散'):
            smoke.capture(r)

    def test_dorsal_streamer(self):
        # 一条长丝横过背鳍上方，两层之间有水。不能把另一层的亮点计入主鳍。
        import numpy as np
        with mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]):
            import rays
        mask = np.zeros((80,120), bool)
        mask[40:70] = True
        mask[5:10] = True
        base = np.array([[10.,65.],[110.,65.]])
        a = np.radians([-90.,-90.])
        def up(x,y):
            return np.stack([np.zeros_like(x), -np.ones_like(y)], -1)
        with mock.patch.object(rays, 'flow', return_value=up):
            def edge(streamer):
                pos,_ = rays.comb(mask.astype(float), mask, base, a, streamer=streamer)
                return pos(np.array([.5]), np.array([1.]))[0,1]
            self.assertAlmostEqual(edge(False),5,delta=1)
            self.assertAlmostEqual(edge(True),40,delta=1)
            mask[5:10] = False
            self.assertAlmostEqual(edge(True),edge(False))
            # 三次方窗计算平方均值的舍入残差可能略小于零。
            blur = rays.gauss
            def noise(x,r):
                q=blur(x,r)
                if r==14: q[0,0]=-1e-18
                return q
            with mock.patch.object(rays,'gauss',side_effect=noise), np.errstate(invalid='raise'):
                info = {}
                rays.trace(mask.astype(float), mask, base, a, 8, info=info)
                self.assertTrue(np.isfinite(info['Q']).all())

    def test_scale_sample_coverage(self):
        import numpy as np
        with mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]):
            import measure
        # 前段斜率为 20%，尾段为 0。去掉任一端的一个点，必须保留明确失败，且可按 JSON 交换。
        samples = np.array([[.12,.024],[.2,.04],[.3,.06],[-.27,0],[-.22,0],[-.1,0]])
        for data in (samples,samples[1:],samples[:-1],samples[:0]):
            rows = []
            measure.scale_row(rows,data,.8)
            self.assertFalse(rows[0]['ok'])
            json.dumps(rows,allow_nan=False)
        samples[:,1] = 0
        rows = []
        measure.scale_row(rows,samples,.8)
        self.assertTrue(rows[0]['ok'])

    def test_nearest_body_vertex(self):
        import numpy as np
        with mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]):
            import measure
        rng = np.random.default_rng(5)
        # 保留并列最近点和第 1001 个查询（无树时跨块），不必广播到 300 个候选点。
        q = np.vstack([[-1,0,0],[1,0,0],2+rng.random((30,3))])
        q[-1] = q[-2]
        p = np.vstack([[0,0,0],q[-1],2+rng.random((1100,3))])
        expect = ((p[:,None]-q)**2).sum(-1).argmin(1)
        if measure.cKDTree:
            np.testing.assert_array_equal(measure.nearest(p,q), expect)
        with mock.patch.object(measure,'cKDTree',None):
            np.testing.assert_array_equal(measure.nearest(p,q), expect)

    def test_fin_coverage(self):
        import numpy as np
        with mock.patch.object(sys,'path',[str(HERE.parent/'scripts/fish'),*sys.path]):
            from measure import visible_ribs
        # 不等距剖面。透明区没有厚度读数，外缘不能算鳍条。
        x = np.arange(960)
        p = np.column_stack([x,x*0])
        a = ((x>=60)&(x<900)).astype(float)
        peaks = [94,162,223,288,374,459,514,586,647,713,783,842]
        def read(centers):
            line = a*(0.17+sum(0.44*np.exp(-0.5*((x-c)/4)**2) for c in centers))
            return visible_ribs(line,a,p)
        self.assertEqual(read([]),0)
        self.assertEqual(read(peaks),12)
        self.assertEqual(read(peaks[1:]),11)
        self.assertEqual(read([*peaks,410]),13)
        self.assertEqual(read([*peaks[:-1],785]),11)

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

    def test_fish_texture_memory(self):
        import perf
        # 两个 4×4 块再加两个小 mip 各一块，小图也要按整块计费。
        for fmt in ('bc5-rg-unorm', 'bc7-rgba-unorm-srgb'):
            self.assertEqual(perf.texture_bytes(fmt, 7, 4, 3), 64)
        self.assertEqual(perf.texture_bytes('rgba8unorm', 7, 4, 3), (28+6+1)*4)
        self.assertEqual(perf.texture_bytes('bc7-rgba-unorm', 2048, 1984, 9), 5417792)
        with self.assertRaises(ValueError):
            perf.texture_bytes('unknown', 16, 16, 1)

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


@unittest.skipUnless(has('numpy','PIL','playwright'), '鱼类量具需要 numpy、Pillow 和 playwright')
class FishMetrics(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # 使用量具自己的 OpenCV 查找路径，兼容 .tmp/stones/lib。
        try:
            import fishgate, fishmove
        except ModuleNotFoundError as err:
            if err.name!='cv2': raise
            raise unittest.SkipTest('未安装 cv2') from err

    def test_light_surfaces(self):
        import numpy as np
        from fishgate import light_surfaces
        # 三个半径相同、深度不同的半球。同一法线的光照点应与球面重合，每点都要计入一次。
        y,x = np.mgrid[-5:6,-5:6]/6
        n = np.stack([x,y,np.sqrt(np.maximum(1-x*x-y*y,0))],2)
        N = np.tile(n,(1,3,1)); use = np.tile(n[...,2]>0,(1,3))
        P = 0.3*N+np.repeat([[[-1,0,.3],[0,-.2,.5],[1,.1,-.1]]],11,axis=1)
        seen = np.zeros_like(use,int)
        for center,m in light_surfaces(P,N,use,0.3):
            seen[m] += 1
            np.testing.assert_allclose(center+0.3*N[m],P[m],atol=1e-6)
        np.testing.assert_array_equal(seen,use)
        self.assertFalse(list(light_surfaces(P,N,use&False,0.3)))

    def test_same_skin_cells(self):
        import numpy as np
        from fishgate import surface_colors
        # 同一块反光鳞转身后只占一个像素。红头进入画面，另一块鳞被遮挡。
        d = np.array([[0.10,0.3],[0.10,0.3],[0.12,0.3],[0.6,0.1]])
        a = np.array([[.6,.5,.5],[.4,.5,.5],[1,1,0],[.2,.2,.2]])
        b = np.array([[.2,.2,.2],[1,0,0],[.3,.7,.8]])
        p = np.array([[.6,.1],[.8,.1],[.1,.3]])
        first = np.array([1,1,1,0],bool)
        colors,counts = surface_colors([(d,a),(p,b)],first,~first)
        self.assertEqual(counts,[(1,2),(1,1)])
        np.testing.assert_allclose(colors[0],[[.5,.5,.5],[.2]*3])
        np.testing.assert_allclose(colors[1,1],[.2]*3)
        np.testing.assert_allclose(colors[1,0]/colors[1,0].sum(),np.array([.3,.7,.8])/1.8)
        self.assertIsNone(surface_colors([(d,a),(p[:2],b[:2])],first,~first)[0])

    def test_glass_limit_before_rounding(self):
        import numpy as np
        from fishgate import Gate
        g = mock.Mock(bad=False)
        g.screen.return_value = np.ones((36,48,3),'f4')
        g.fish.return_value = np.zeros((36,48),bool)
        g.fish.return_value[10:26,14:34] = True
        for value,ok in [(236/23553*100,False),(1.,True)]:
            with mock.patch('fishgate.line_dark',return_value=value):
                Gate.glass(g)
            self.assertEqual(g.row.call_args_list[-2].args[4],ok)

    def test_missing_reflection_group(self):
        import numpy as np
        from fishgate import color_changes
        xyz = np.ones((5,2,3))
        xyz[-1,0,0] += .5
        hi,lo = color_changes(xyz)
        self.assertGreater(hi,.01)
        self.assertEqual(lo,0)
        xyz[3,0] = 0
        self.assertEqual(color_changes(xyz), [None,0])
        json.dumps(color_changes(xyz),allow_nan=False)

    def test_fixed_chroma_weights(self):
        import numpy as np
        from fishgate import surface_colors
        # 红、蓝同一块皮肤明暗互换，但各处的色度没变。按每个角度重新加权会误判为变色。
        pos = np.array([[.2,.5],[.3,.5],[.4,.5],[.5,.5]])
        hi = np.array([1,1,0,0],bool)
        c = np.array([[1.,.02,.01],[.01,.02,1.],[.4,.4,.4],[.5,.5,.5]])
        lit = c*np.array([.12,2.,1.,1.])[:,None]
        def rgb(x): return x/x.sum(axis=-1,keepdims=True)
        self.assertGreater(np.linalg.norm(rgb(c[hi].mean(0))-rgb(lit[hi].mean(0))),.3)
        changed = lit.copy(); changed[:2] = [.08,.75,.25]
        values,counts = surface_colors([(pos,x) for x in (c,lit,changed)],hi,~hi)
        self.assertEqual(counts,[(2,2),(2,2)])
        np.testing.assert_allclose(rgb(values[0]),rgb(values[1]))
        self.assertGreater(np.linalg.norm(rgb(values[0,0])-rgb(values[2,0])),.3)
        np.testing.assert_allclose(rgb(values[0,1]),rgb(values[2,1]))

    def test_skin_correlation(self):
        import numpy as np
        from fishgate import pattern_scores
        a,b = np.random.default_rng(5).random((2,32,48)).astype('f4')
        self.assertLess(max(pattern_scores([a,b])),0.2)
        # 整体提亮、复制另一侧、混入任意一对克隆都不能冒充斑纹差异。
        self.assertAlmostEqual(pattern_scores([a,b,0.5*a+0.12])[0],1,places=5)
        self.assertAlmostEqual(pattern_scores([np.vstack([a,a[::-1]]),np.vstack([a,b])])[1],1,places=5)
        self.assertEqual(pattern_scores([a*0,b*0]),(1,1))
        self.assertIsNone(pattern_scores([a])[0])

    def test_taa_disocclusion(self):
        import numpy as np
        from fishmove import history_reset
        old = np.zeros((8,8),'f')
        old[3,3] = old[4,4] = old[0,0] = 2.25 + 1/32
        now = np.full_like(old,1/32)
        v = np.zeros((8,8,2),'f')
        self.assertEqual(history_reset(old,now,v),dict(exposed=2,missed=0))
        # 误用相邻行的积累次数。最近点仍在动的九宫格不属于新露出的静止背景。
        now[3,3] = 8/32
        v[5,5,0] = 0.001
        self.assertEqual(history_reset(old,now,v),dict(exposed=1,missed=1))
        v[4,4,0] = np.nan
        with self.assertRaises(ValueError): history_reset(old,now,v)

    def test_slow_background_reset(self):
        import numpy as np
        from fishmove import history_reset
        # 在非方形屏幕上，旧档为 0.25。当前速度 0.1 需要重启，等于 0.125 时不能硬判。
        old = np.zeros((6,12),'f')
        old[2,[2,5,8]] = 1 + 9/32
        now = np.full_like(old, 1/32)
        v = np.zeros((6,12,2),'f')
        v[2,2,0] = .1/2048
        v[2,5,1] = .125/1024
        v[2,9,0] = .25/2048
        now[2,[5,8]] = 10/32
        def check():
            return history_reset(old,now,v,(2048,1024))
        self.assertEqual(check(),dict(exposed=0,missed=0,slow=1,slowMissed=0))
        now[2,2] = 10/32
        self.assertEqual(check()['slowMissed'],1)
        old[2,5] = 2 + 9/32
        self.assertEqual(check()['slowMissed'],2)

    def test_film_code(self):
        """标识位：64 档玻璃 / 反射编码各加 +1（鳍膜）、−1.2（鱼皮）、0，只有 +1 算鳍膜，且编码都解得回来"""
        import numpy as np
        from fishgate import Gate
        c = np.arange(8,48); enc = lambda d: np.floor(c/64*255+d+0.5)/255
        for d,want in ((0,False),(1,True),(-1.2,False)):
            g = np.zeros((len(c),4)); g[:,3] = enc(d)
            assert (Gate.film(g)==want).all(), d; assert (np.rint(g[:,3]*64)==c).all(), d
            r = g[:,3]*255-np.rint(g[:,3]*64)*255/64; assert (np.abs(r)>0.507).all()==(d!=0), d

    def test_ghost_attribution(self):
        import numpy as np
        from fishmove import attribute, cv2
        sil = np.zeros((40,60),'u1'); sil[10:30,40:55] = 1
        far = cv2.distanceTransform(1-sil, cv2.DIST_L2, 5)
        still = np.full((40,60,3),80.,'f4')
        def check(fish=0, plant=0):
            # 背景自己在动，A 和 D 一起偏离 C；鱼尾留下的颜色只出现在 A。
            sway = still.copy(); sway[12:16,20:40] += plant
            live = sway.copy(); live[20:24,30:40] += fish
            return attribute(live, still, sway, sil, far)
        self.assertEqual(check(), dict(nofish=0,synced=0,fishTrail=0))
        moved = check(plant=20)
        self.assertGreater(moved['nofish'],15)
        self.assertEqual(moved['fishTrail'],0)
        for plant in (0,20):
            self.assertAlmostEqual(check(fish=20,plant=plant)['fishTrail'],10,delta=.2)
        self.assertEqual(check(fish=6)['fishTrail'],0)

@unittest.skipUnless(has('numpy','PIL','playwright'), '慢转对比需要 numpy、Pillow 与 playwright')
class Sway(unittest.TestCase):
    """慢转对比：匀速变化不算跳动，忽明忽暗要抓住，没改的地方不计入"""
    def test_jitter(self):
        import numpy as np
        from fishshot import jitter
        ramp = np.stack([np.full((8,8),60+2*k,'u1') for k in range(12)])
        self.assertEqual(jitter(ramp,ramp)[0].sum(),0)
        steady = ramp.copy(); steady[:,:4] += 20
        m, a, b = jitter(ramp,steady)
        self.assertEqual((m.sum(),a,b),(32,0,0))
        flash = steady.copy(); flash[::2,:4] += 30
        m, a, b = jitter(ramp,flash)
        self.assertEqual((m.sum(),a,b),(32,0,60))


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

    def test_lock_dir_ignores_temp(self):
        """沙箱进程的临时目录会退到当前目录：换临时目录、换当前目录都得锁同一处，否则显卡排队失效"""
        import slot
        self.addCleanup(setattr,slot.hold,'index',slot.hold.index)
        got = []
        for _ in range(2):
            with tempfile.TemporaryDirectory() as t, mock.patch.dict(os.environ), mock.patch.object(slot,'_lock',return_value=True), mock.patch.object(tempfile,'tempdir',t):
                os.environ.pop(slot.HELD,None)
                files = slot.hold()
                got.append([Path(f.name) for f in files])
                for f in files: f.close()
        self.assertEqual(*got)

    def test_lock_dir_shared_by_worktrees(self):
        import slot
        with tempfile.TemporaryDirectory() as t:
            root = Path(t).resolve(); (root/'.git/worktrees/x').mkdir(parents=True)
            tree = root/'.claude/worktrees/x'; tree.mkdir(parents=True)
            (tree/'.git').write_text(f"gitdir: {(root/'.git/worktrees/x').as_posix()}\n",encoding='utf8')
            self.assertEqual(slot.lock_dir(tree),root/'.tmp/locks')
            self.assertEqual(slot.lock_dir(root),root/'.tmp/locks')

    def test_only_fish(self):
        self.put('public/assets/models/fish_a/alb.webp','改过')
        self.assertEqual(self.plan(),['fish_a'])

    def test_reload_after_motion_bake(self):
        self.put('.assets-src/ranchu-motion.bin','新动作')
        self.assertEqual(self.plan(),'reload')

    def test_reload(self):
        self.assertEqual(self.plan(key='别的地址'),'reload')
        self.assertEqual(self.plan(busy=True),'reload')                       # 上次没正常收尾
        self.assertEqual(self.live.plan(None,'k',self.live.state(self.desk)),'reload')
        for f in ('src/main.js','public/assets/models/stone/a.bin','public/assets/models/fish_c/alb.webp'):
            with self.subTest(f):
                self.setUp()
                self.put(f,'改过')
                self.assertEqual(self.plan(),'reload')


@unittest.skipUnless(has('playwright'), '长开检查需要 playwright')
class Soak(unittest.TestCase):
    """长开比头尾：换缸时只比同一口缸，占用大小不同的缸不算涨；真的涨了要看得出"""
    def test_ends(self):
        import app
        rows = [[t, tank, mb] for t,(tank,mb) in enumerate([('reef',5000),('pond',3000),('reef',5010),('pond',3010),('reef',5000)])]
        self.assertEqual(app.ends(rows,2,True,0)[:2],(4000,4005))
        self.assertEqual(app.ends([[t,'reef',4000+t] for t in range(60)],2,False,0)[:2],(4004.5,4054.5))
        leak = [[t, 'reef' if t%2 else 'pond', 3000+100*t] for t in range(10)]
        a, b, _ = app.ends(leak,2,True,0); self.assertGreater(b,a*1.05+20)
        with self.assertRaises(SystemExit): app.ends(rows[:2],2,True,0)


@unittest.skipUnless(has('numpy','PIL','playwright'),'缺图像库')
class FishEvent(unittest.TestCase):
    """贴玻璃、穿影特写的判据：干净的轮廓不报，故意描一圈黑线要报；找时机要挑对鱼和时刻"""
    def setUp(self):
        try: import fishevent
        except ModuleNotFoundError as err:
            if err.name!='cv2': raise
            self.skipTest('未安装 cv2')

    def test_dark_line(self):
        import numpy as np
        from fishevent import cv2, thin_dark
        mask = np.zeros((200,300),'u1'); cv2.ellipse(mask,(150,100),(90,40),0,0,360,1,-1); m = mask.astype(bool)
        clean = np.where(m,160.0,80.0); self.assertLess(thin_dark(clean,m)[0],.01)
        bad = clean.astype('f4').copy(); cv2.ellipse(bad,(150,100),(90,40),0,0,360,10.0,1); self.assertGreater(thin_dark(bad,m)[0],.8)

    def test_pick(self):
        import numpy as np
        from fishevent import pick
        n = 600; A = np.zeros((n,2,4)); A[...,0] = .8; A[...,2] = 1; A[...,1] = 1
        A[300:420,1,0] = .05; self.assertEqual(pick('glass',dict(rows=A.reshape(n,-1).tolist(),n=2),120)[0],1)
        A[:,0,1] = np.arange(n)<350; i, f, note = pick('light',dict(rows=A.reshape(n,-1).tolist(),n=2),120); self.assertEqual(i,0); self.assertAlmostEqual(note['lit'],.5,delta=.1); self.assertEqual(note['flips'],1)


if __name__=='__main__':
    unittest.main()
