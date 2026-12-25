import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Matrix4, Mesh, PlaneGeometry, Vector3 } from 'three';
import { float, vec3 } from 'three/tsl';
import { gMaterial } from '../desktop/src/gbuffer.js';
import { f16, hasEmission, hasSand, isBackStrip, isLampPlane } from '../desktop/src/debug.js';
import { HX, HZ, TH, WY } from '../desktop/src/dims.js';
import { LAMP_Y } from '../desktop/src/lamps.js';
import { SCENES, SCENE_NAMES } from '../desktop/src/scenes/index.js';
import { gymScene } from '../desktop/src/scenes/gym.js';
import { sceneAssets } from '../desktop/src/library.js';
import { controls, meshTest } from '../desktop/tools/capsule.js';
import { SHARED, dirsOf, exportNeeds, strayLoads } from '../desktop/tools/scene-assets.mjs';

it('开发缸不进菜单和正式验收，造景零模型，单鱼只依赖自己的模型',()=>{
  for(const id of ['gym_optics','gym_fish']){
    expect(SCENES).not.toHaveProperty(id);
    expect(SCENE_NAMES).not.toHaveProperty(id);
    const def = gymScene(id,'clown'), assets = sceneAssets(def);
    expect(assets.models).toEqual([]);
    expect(assets.fish).toEqual(id==='gym_optics' ? [] : ['fish_clown']);
    expect(def.fish).toEqual(id==='gym_optics' ? {} : { clown:1 });
  }
  expect(()=>sceneAssets(gymScene('gym_fish','typo'))).toThrow(/没有这种鱼/);
});

it('未出现在相机内的非灯具也要识别发光编码，粗糙度为 1 不是灯',()=>{
  const albedo = vec3(.5);
  expect(hasEmission(gMaterial({ albedo, rough:float(1) }))).toBe(false);
  expect(hasEmission(gMaterial({ albedo, emissive:float(.01) }))).toBe(true);
});

it('Float16 单像素解码覆盖零、正负数、次正规数与特殊值',()=>{
  expect(f16(0x0000)).toBe(0);
  expect(f16(0x3c00)).toBe(1);
  expect(f16(0x3800)).toBe(0.5);
  expect(f16(0xc000)).toBe(-2);
  expect(f16(0x0001)).toBeCloseTo(2**-24, 12);
  expect(f16(0x7c00)).toBe(Infinity);
  expect(Number.isNaN(f16(0x7e00))).toBe(true);
});

it('光源按尺寸与位置关系认：灯面、背光条算，墙面、地面、挪了位的板不算',()=>{
  const plane = (w,h,[x,y,z],turn=0) => { const m = new Mesh(new PlaneGeometry(w,h)); m.position.set(x,y,z); m.rotation.x = turn; return m; };
  expect(isBackStrip(plane(HX*2,TH-WY,[0,(TH+WY)/2,-HZ]))).toBe(true);
  expect(isBackStrip(plane(HX*2,TH-WY,[0,(TH+WY)/2,-HZ-0.1]))).toBe(false);
  expect(isBackStrip(plane(40,14,[0,4,-HZ]))).toBe(false);
  expect(isLampPlane(plane(1.04,0.22,[1.38,LAMP_Y+0.004,0.02],Math.PI/2))).toBe(true);
  expect(isLampPlane(plane(40,14,[0,LAMP_Y,-1.35]))).toBe(false);
});

it('化妆砂看砂路权重：悠然全是水草泥，大户外池塘铺卵石，其余都有',async()=>{
  const none = []; for(const [id,load] of Object.entries(SCENES)) if(!hasSand((await load()).default)) none.push(id);
  expect(none).toEqual(['yururi','outdoor']);
});

describe('桌面验收的胶囊与网格相交',()=>{
  it('端点在外的穿透、擦边和完全包含都不能漏掉',()=>{
    expect(controls()).toEqual({ 净空:true, 中段穿石:false, 胶囊擦边:false, 深入内部:false });
  });
  it('按物件矩阵变换加密网格，并限制到有限线段',()=>{
    const hit = meshTest(new BoxGeometry(2,2,2,4,4,4),new Matrix4().makeScale(2,1,1).setPosition(5,0,0));
    expect(hit(new Vector3(),new Vector3(2,0,0),.1)).toBe(false);
    expect(hit(new Vector3(),new Vector3(2.95,0,0),.1)).toBe(true);
    expect(hit(new Vector3(4,0,0),new Vector3(6,0,0),.1)).toBe(true);
  });
});

function shell(argv=['--selftest'],saved=null,taken=[]){
  const require = createRequire(import.meta.url);
  const handlers = {}, exit = vi.fn(), capturePage = vi.fn(), windows = [], loads = [], writes = [], made = [];
  const electron = {
    app:{ commandLine:{ appendSwitch(){} }, whenReady:()=>({ then:f=>f() }), on:(name,f)=>{ handlers['app:'+name]=f; }, exit, quit:vi.fn(), getPath:name=>name==='pictures' ? 'pics' : 'data', requestSingleInstanceLock:()=>true },
    screen:{ getAllDisplays:()=>[{ workArea:{ x:0, y:0, width:2560, height:1400 } }] },
    protocol:{ registerSchemesAsPrivileged(){}, handle:(name,f)=>{ handlers[name]=f; } },
    net:{ fetch:async()=>new Response('ok') },
    BrowserWindow:class {
      constructor(o){ windows.push(o); }
      once(){}
      on(name,f){ handlers['win:'+name]=f; }
      loadURL(url){ loads.push(url); }
      isFullScreen(){ return false; }
      isMaximized(){ return false; }
      getNormalBounds(){ return { x:10, y:20, width:1200, height:700 }; }
      webContents = {
        session:{ on:(name,f)=>{ handlers['session:'+name]=f; } },
        on:(name,f)=>{ handlers[name]=f; },
        setWindowOpenHandler:f=>{ handlers.popup=f; },
        executeJavaScript:code=>{
          let time = 0;
          return runInNewContext(code,{ window:{}, performance:{ now:()=>time }, setTimeout:f=>{ time+=200; f(); } });
        },
        capturePage,
      };
    },
  };
  const code = readFileSync(new URL('../desktop/shell/main.cjs',import.meta.url),'utf8');
  const disk = { mkdirSync:dir=>made.push(dir), existsSync:file=>taken.includes(file.replaceAll('\\','/')) };
  const state = require('../desktop/shell/state.cjs'), memory = { ...state, read:()=>saved, write:(file,data)=>writes.push(data) };
  runInNewContext(code,{ require:name=>name==='electron' ? electron : name==='./state.cjs' ? memory : name==='node:fs' ? { ...require(name), ...disk } : require(name), __dirname:process.cwd(),
    process:{ argv }, console:{ log(){} }, URL, Headers, Response });
  return { handlers, exit, capturePage, windows, loads, writes, made };
}

describe('桌面壳边界',()=>{
  it('只向 app://tank 提供资源并设置 CSP，拒绝外链',async()=>{
    const { handlers } = shell();
    for(const url of ['app://other/','app://tank:123/','app://me@tank/','app://tank/..%2Foutside']){
      expect((await handlers.app({ url })).status).toBe(403);
    }
    const page = await handlers.app({ url:'app://tank/' });
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'");
    expect(handlers.popup({ url:'https://example.com' }).action).toBe('deny');
    const preventDefault = vi.fn();
    handlers['will-navigate']({ url:'app://other/', preventDefault });
    handlers['will-redirect']({ url:'https://example.com', preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(2);
  });
  it('等待 60 秒仍未就绪，退出失败且不截图',async()=>{
    const { handlers, exit, capturePage } = shell();
    await handlers['did-finish-load']();
    expect(exit).toHaveBeenCalledWith(1);
    expect(capturePage).not.toHaveBeenCalled();
  });
});

describe('桌面壳存照片',()=>{
  const item = (name,url='blob:app://tank/1',type='image/png')=>({ getURL:()=>url, getMimeType:()=>type, getFilename:()=>name, setSavePath:vi.fn() });
  const saved = i=>i.setSavePath.mock.calls[0]?.[0].replaceAll('\\','/');
  it('存到“图片/水族箱”，同名加序号，不覆盖旧照片',()=>{
    const { handlers, made } = shell([],null,['pics/水族箱/珊瑚礁.png','pics/水族箱/珊瑚礁 (2).png']), save = handlers['session:will-download'];
    const first = item('珊瑚礁 2026.png'), again = item('珊瑚礁.png'); save({},first); save({},again);
    expect(saved(first)).toBe('pics/水族箱/珊瑚礁 2026.png'); expect(saved(again)).toBe('pics/水族箱/珊瑚礁 (3).png'); expect(made.length).toBeGreaterThan(0);
  });
  it('只收自己页面给的图片，文件名写不出那个目录',()=>{
    const save = shell().handlers['session:will-download'];
    for(const bad of [item('a.png','https://example.com/a.png'),item('a.exe','blob:app://tank/1','application/x-msdownload')]){
      const e = { preventDefault:vi.fn() }; save(e,bad); expect(e.preventDefault).toHaveBeenCalled(); expect(bad.setSavePath).not.toHaveBeenCalled();
    }
    const odd = item('../../a:b.png'); save({},odd); expect(saved(odd)).toBe('pics/水族箱/a_b.png');
  });
});

describe('桌面壳记住上次的缸和窗口',()=>{
  const { clean, sceneOf } = createRequire(import.meta.url)('../desktop/shell/state.cjs'), one = [{ x:0, y:0, width:2560, height:1400 }];
  it('按上次的缸和窗口打开，换缸时记下来；只记缸名，不带调试参数',()=>{
    const { windows, loads, writes, handlers } = shell([],{ scene:'reef', full:true, bounds:{ x:100, y:80, width:1400, height:800 } });
    expect(loads).toEqual(['app://tank/?scene=reef']);
    expect(windows[0]).toMatchObject({ x:100, y:80, width:1400, height:800, fullscreen:true });
    handlers['did-navigate']({},'app://tank/?scene=garden&ranchuMotion=0');
    expect(writes.at(-1)).toMatchObject({ scene:'garden', bounds:{ width:1200, height:700 } });
    handlers['did-navigate']({},'app://tank/');                    // 没写缸名的地址不冲掉记录
    expect(writes.at(-1).scene).toBe('garden');
  });
  it('自检和带参数启动不读也不改记录',()=>{
    for(const argv of [['--selftest'],['--query=?scene=pond']]){
      const { windows, writes, handlers } = shell(argv,{ scene:'reef', full:true });
      expect(windows[0].fullscreen).toBe(false);
      expect(handlers['did-navigate']).toBeUndefined(); expect(handlers['win:close']).toBeUndefined();
      expect(writes).toEqual([]);
    }
  });
  it('坏记录当第一次打开；显示器拔掉后只留大小，窗口不会开到屏幕外',()=>{
    for(const bad of [null,'x',{ scene:'../a', bounds:{ width:NaN, height:3 } },{ scene:7, bounds:[] }]) expect(clean(bad,one)).toEqual({ scene:null, full:false, max:false, bounds:null });
    expect(clean({ bounds:{ x:2700, y:50, width:1600, height:900 } },one).bounds).toEqual({ width:1600, height:900 });
    expect(clean({ bounds:{ x:-20, y:0, width:9000, height:900 } },one).bounds).toEqual({ width:2560, height:900, x:-20, y:0 });
    expect(sceneOf('app://tank/?scene=../x')).toBe(null);
    expect(sceneOf('不是地址')).toBe(null);
  });
});

describe('验收缓存的资产名单',()=>{
  it('九缸都能导出，含共享资产与缸型贴图；珊瑚只有珊瑚礁用',async()=>{
    const { scenes, reason } = await exportNeeds();
    expect(reason).toEqual({});
    expect(Object.keys(scenes)).toEqual(Object.keys(SCENES));
    for(const dirs of Object.values(scenes)) expect(dirs).toEqual(expect.arrayContaining(SHARED));
    expect(scenes.iwagumi).toContain('textures/wood_ash');
    expect(Object.entries(scenes).filter(([,v])=>v.some(d=>d.startsWith('models/coral_'))).map(([k])=>k)).toEqual(['reef']);
  });
  it('名单以外的加载要认出来，注释不算；认不出的资产名直接报错',()=>{
    const fine = { 'assets.js':"new GLTFLoader()", 'main.js':'need.models.map(n=>loadModel(n)); surfNames.map(loadSurface); loadHDRI(ROOM_ENV)',
      'fish/load.js':"import.meta.glob('x'); new GLTFLoader()", 'surface.js':'/** loadSurface 的结果 */ // assets/x\nconst a = 1;' };
    expect(strayLoads(fine)).toEqual([]);
    for(const [file,code] of [['main.js',"loadModel('stone_new')"],['world.js','new TextureLoader()'],['ui.js',"fetch('./assets/x.jpg')"],['fish/load.js','new GLTFLoader().load(url)'],['a.js','`${import.meta.env.BASE_URL}x`']])
      expect(strayLoads({ ...fine, [file]:code }),code).toEqual([file]);
    const def = { bed:{ soil:{ a:'gravel_stones' }, sand:{ a:'../x' } } };
    expect(()=>dirsOf(def,{ surfaces:[] })).toThrow('认不出的资产名');
  });
});

const python = ['python','python3'].find(p=>spawnSync(p,['--version']).status===0);
it.skipIf(!python)('验收工具的 Python 单测：缓存粒度、环境守卫、豁免核验、流程退出码',()=>{
  const r = spawnSync(python,['-X','utf8','-m','unittest','discover','-s','desktop/tools'],{ encoding:'utf8' });
  expect(r.status,r.stderr).toBe(0);
  expect(r.stderr).toMatch(/Ran [1-9]\d* tests/);
},60000);
