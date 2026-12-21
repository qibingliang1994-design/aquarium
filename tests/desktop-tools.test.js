import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Matrix4, Mesh, PlaneGeometry, Vector3 } from 'three';
import { float, vec3 } from 'three/tsl';
import { gMaterial } from '../desktop/src/gbuffer.js';
import { hasEmission, hasSand, isBackStrip, isLampPlane } from '../desktop/src/debug.js';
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

it('光源按尺寸与位置关系认：灯面、背光条算，墙面、地面、挪了位的板不算',()=>{
  const plane = (w,h,[x,y,z],turn=0) => { const m = new Mesh(new PlaneGeometry(w,h)); m.position.set(x,y,z); m.rotation.x = turn; return m; };
  expect(isBackStrip(plane(HX*2,TH-WY,[0,(TH+WY)/2,-HZ]))).toBe(true);
  expect(isBackStrip(plane(HX*2,TH-WY,[0,(TH+WY)/2,-HZ-0.1]))).toBe(false);
  expect(isBackStrip(plane(40,14,[0,4,-HZ]))).toBe(false);
  expect(isLampPlane(plane(1.04,0.22,[1.38,LAMP_Y+0.004,0.02],Math.PI/2))).toBe(true);
  expect(isLampPlane(plane(40,14,[0,LAMP_Y,-1.35]))).toBe(false);
});

it('化妆砂看砂路权重：只有悠然没有',async()=>{
  const none = []; for(const [id,load] of Object.entries(SCENES)) if(!hasSand((await load()).default)) none.push(id);
  expect(none).toEqual(['yururi']);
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

function shell(){
  const require = createRequire(import.meta.url);
  const handlers = {}, exit = vi.fn(), capturePage = vi.fn();
  const electron = {
    app:{ commandLine:{ appendSwitch(){} }, whenReady:()=>({ then:f=>f() }), on(){}, exit },
    protocol:{ registerSchemesAsPrivileged(){}, handle:(name,f)=>{ handlers[name]=f; } },
    net:{ fetch:async()=>new Response('ok') },
    BrowserWindow:class {
      once(){}
      loadURL(){}
      webContents = {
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
  runInNewContext(code,{ require:name=>name==='electron' ? electron : require(name), __dirname:process.cwd(),
    process:{ argv:['--selftest'] }, console:{ log(){} }, URL, Headers, Response });
  return { handlers, exit, capturePage };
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
