/* 九个场景各自真正依赖的资产目录：node tools/scene-assets.mjs → JSON { shared, scenes:{ id:[目录]|null }, reason }
 * 走的是页面用的同一套 sceneAssets(def) 与缸型 surfaces，不另抄名单。看不懂的一律给 null，调用方（assetkey.py）退回全量资产 */
import { readFileSync, readdirSync } from 'node:fs';
import process from 'node:process';
import { URL, fileURLToPath } from 'node:url';
import { sceneAssets } from '../src/library.js';
import { fishModelDir } from '../src/fish/version.js';
import { ROOM_ENV, ROOM_SURFACES } from '../src/room.js';
import { SCENES } from '../src/scenes/index.js';
import { SHELLS } from '../src/shells/index.js';

const tex = names => names.map(n=>`textures/${n}`);
/** 每口缸都算进去的：室内 HDRI、室内贴图、苔藓底层（用不用由 main.js 临场判断，按用到算） */
export const SHARED = ['hdris', 'models/moss_base', ...tex(ROOM_SURFACES)];

/** @param {any} def @param {{ surfaces:string[] }} shell */
export function dirsOf(def, shell){
  const need = sceneAssets(def), dirs = [...SHARED, ...[...need.models, ...need.fish.map(fishModelDir)].map(n=>`models/${n}`), ...tex([...need.surfaces, ...shell.surfaces])];
  if(dirs.some(d=>!/^(hdris|(models|textures)\/[\w-]+|models\/studio\/fish_\w+)$/.test(d))) throw new Error(`认不出的资产名：${dirs.join(' ')}`);
  return [...new Set(dirs)].sort();
}

const PATH = /BASE_URL|['"`/]assets\//, LOADER = /\b(loadModel|loadSurface|loadMossBase|loadHDRI|\w*(?:Texture|GLTF|RGBE|File|Image|ImageBitmap|EXR|KTX2)Loader)\b/;
const bare = code => code.replace(/\/\*[\s\S]*?\*\//g,'').replace(/(^|[^:])\/\/.*$/gm,'$1');
/** 资产只该由 assets.js 加载、由 main.js 按名单调用；鱼模型走构建（import.meta.glob），内容由 assetkey.py 从快照里算。
 * 别处出现加载器，或 main.js 写死了名字，名单就不可信 @param {Record<string,string>} files 路径 → 源码 */
export function strayLoads(files){
  const bad = (f,code)=>f==='main.js' ? PATH.test(code) || /\bload(Model|Surface|HDRI)\(\s*['"`{]/.test(code) : PATH.test(code) || (f==='fish/load.js' ? !code.includes('import.meta.glob(') : LOADER.test(code));
  return Object.entries(files).filter(([f,code])=>f!=='assets.js' && bad(f,bare(code))).map(([f])=>f);
}

export async function exportNeeds(){
  const root = new URL('../src/',import.meta.url), names = readdirSync(root,{ recursive:true }).map(f=>String(f).replaceAll('\\','/')).filter(f=>f.endsWith('.js'));
  const stray = strayLoads(Object.fromEntries(names.map(f=>[f,readFileSync(new URL(f,root),'utf8')]))), scenes = /** @type {Record<string,string[]|null>} */ ({}), reason = /** @type {Record<string,string>} */ ({});
  for(const id of Object.keys(SCENES)) try {
    if(stray.length) throw new Error(`名单以外的加载：${stray.join('，')}`);
    const def = (await SCENES[id]()).default; if(!Object.hasOwn(SHELLS,def.shell)) throw new Error(`没登记的缸型 ${def.shell}`);
    if(!ROOM_ENV.name) throw new Error('室内 HDRI 没有名字');
    scenes[id] = dirsOf(def,await SHELLS[def.shell]());
  } catch(e){ scenes[id] = null; reason[id] = e.message; }
  return { shared:SHARED, scenes, reason };
}

if(process.argv[1]===fileURLToPath(import.meta.url)) process.stdout.write(JSON.stringify(await exportNeeds()));
