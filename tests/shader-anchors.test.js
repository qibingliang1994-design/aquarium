import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { stubCanvasDocument, compileMaterial, shaderIssues } from './fixtures/shader-env.js';

/* ================================================================
 * 着色器注入锚点（迁移阶段 6）：所有造景物件、全部缸型外壳、四种鱼视图（程序化 / 照片皮 / 实例化蒙皮 /
 * 旧版蒙皮 GLB 用的同一套 decorate）的每个材质，在 Node 里按 three 的方式拼出着色器后跑 onBeforeCompile：
 * - 每一次字符串替换都必须命中锚点（three 升级或注入顺序变了，锚点失配会让效果静默消失）
 * - 拼完不能有重复的 uniform / varying / attribute 声明（=编译错误），用到 vWPos 必须先声明（injectSurfaceDetail 依赖 injectCaustics）
 * - 程序缓存键相同的两个材质，拼出的着色器必须一样（否则 three 会把后者错用成前者的程序）
 * 前两组是反例：确认检测器本身能抓到问题。
 * ================================================================ */

beforeEach(() => stubCanvasDocument(vi));
afterEach(() => vi.unstubAllGlobals());

/** 程序缓存键的近似（three 的 getProgramCacheKey 里会随材质变化、又不进 customProgramCacheKey 的那几项） */
const cacheKey = m => [m.type, m.customProgramCacheKey(), JSON.stringify(m.defines ?? {}),
  !!m.map, !!m.vertexColors, m.alphaTest > 0, !!m.normalMap, !!m.alphaMap, m.side].join('|');

function audit() {
  const seen = new Set(), keys = new Map(), problems = [];
  const visit = (tag, root) => root.traverse(o => {
    for (const m of [o.material, o.customDepthMaterial, o.customDistanceMaterial].flat()) {
      if (!m || seen.has(m)) continue;
      seen.add(m);
      const { sh, misses } = compileMaterial(m);
      for (const a of misses) problems.push(`${tag}:${m.type} 锚点未命中 ${a}`);
      for (const p of shaderIssues(sh)) problems.push(`${tag}:${m.type} ${p}`);
      const k = cacheKey(m), sig = sh.vertexShader + sh.fragmentShader, prev = keys.get(k);
      if (prev && prev.sig !== sig) problems.push(`${tag} 与 ${prev.tag} 缓存键相同但着色器不同`);
      else if (!prev) keys.set(k, { sig, tag });
    }
  });
  return { seen, problems, visit };
}

describe('检测器反例', () => {
  it('锚点没命中会被记下', () => {
    const m = new THREE.MeshStandardMaterial();
    m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <no_such_chunk>', 'x'); };
    expect(compileMaterial(m).misses).toEqual(['#include <no_such_chunk>']);
  });
  it('重复声明与未声明的 vWPos 会被记下', () => {
    const m = new THREE.MeshStandardMaterial();
    m.onBeforeCompile = sh => {
      sh.vertexShader = `uniform float uA;\nuniform float uA;\n${sh.vertexShader}`;
      sh.fragmentShader = sh.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.rgb += vWPos;');
    };
    const issues = shaderIssues(compileMaterial(m).sh);
    expect(issues.some(s => s.includes('重复声明 uA'))).toBe(true);
    expect(issues.some(s => s.includes('vWPos'))).toBe(true);
  });
});

describe('全部注入的材质', () => {
  it('皮革珊瑚同一个程序同时保留摆动和背光透射', async () => {
    const { buildItem } = await import('../src/scenes/catalog.js');
    const { object } = buildItem('coralLeather', 7);
    const mat = object.getObjectByProperty('isMesh', true).material;
    const { sh } = compileMaterial(mat);
    expect(sh.vertexShader).toContain('uTimeS');
    expect(sh.uniforms.uLeafTr?.value).toBe(0.3);
    expect(sh.fragmentShader).toContain('tlBack');
    expect(mat.customProgramCacheKey()).toBe('sway_leather_tl');
  });

  it('造景物件 + 全部缸型外壳：锚点全命中、无重复声明、缓存键不串', async () => {
    const { buildItem } = await import('../src/scenes/catalog.js');
    const { ITEM_TYPES } = await import('../src/scenes/item-meta.js');
    const { createTank } = await import('../src/scene/tank.js');
    const a = audit();
    for (const type of ITEM_TYPES) a.visit(type, buildItem(type, 7).object);
    const scene = new THREE.Scene(), tank = createTank(scene);
    for (const id of ['classic', 'rimless', 'reef', 'zen', 'ming', 'ada', 'pond', 'stream', 'river', 'outdoor']) {
      tank.setShell(id);
      a.visit(`tank-${id}`, scene);
    }
    expect(a.problems).toEqual([]);
    expect(a.seen.size).toBeGreaterThan(100);
  });

  it('鱼：程序化 / 照片皮 / 实例化蒙皮', async () => {
    const { School } = await import('../src/entities/fish/school.js');
    const { SPECIES } = await import('../src/entities/fish/species.js');
    const { VatFish } = await import('../src/fish/fish-vat.js');
    const { bakeFishPose } = await import('../src/fish/fish-pose.js');
    const spec = id => ({ ...SPECIES.find(s => s.id === id), count: 3 });
    const a = audit();
    a.visit('fish-proc', new School(spec('tetra'), [], null, { capacity: 4 }).group);
    const g = new THREE.BoxGeometry(0.04, 0.01, 0.005, 4, 2, 1), n = g.attributes.position.count;
    g.setAttribute('_fin', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('_piv', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const photo = new School(spec('oto'), [], { template: new THREE.Group(), animations: [],
      photo: { geometry: g, map: new THREE.Texture(), swim: { length: 0.04, freq: 4.5 } } }, { capacity: 4 });
    a.visit('fish-photo', photo.group);
    const { wrap, clips } = skinnedTemplate();
    const vat = new VatFish(bakeFishPose(wrap, clips), { capacity: 4, causticK: { value: 1 }, castShadow: true });
    a.visit('fish-vat', vat.group);
    expect(a.problems).toEqual([]);
    expect(a.seen.size).toBeGreaterThanOrEqual(5);
    // 实例矩阵的释放由 mesh 的 dispose 事件驱动，与几何释放各自独立。
    const released = vi.fn();
    const meshes = [];
    for (const root of [photo.group, vat.group]) root.traverse(o => {
      if (o.isInstancedMesh) { meshes.push(o); o.addEventListener('dispose', released); }
    });
    photo.dispose(); vat.dispose();
    expect(meshes.length).toBeGreaterThan(1);
    expect(released).toHaveBeenCalledTimes(meshes.length);
  });
});

/** 三骨小蒙皮鱼：身体带鱼鳞（palette 皮肤）、鳍半透明（拆成背 / 正两网格） */
function skinnedTemplate() {
  const wrap = new THREE.Group(); wrap.scale.setScalar(0.03);
  const root = new THREE.Group(); wrap.add(root);
  const b = [new THREE.Bone(), new THREE.Bone(), new THREE.Bone()];
  b.forEach((x, i) => { x.name = `B${i}`; if (i) { x.position.set(0, 0, -1); b[i - 1].add(x); } });
  b[0].position.set(0, 0, 1);
  const part = (mat, name) => {
    const geo = new THREE.BoxGeometry(0.4, 0.4, 3, 1, 1, 6).toNonIndexed(), cnt = geo.attributes.position.count;
    const si = new Uint16Array(cnt * 4), sw = new Float32Array(cnt * 4);
    for (let i = 0; i < cnt; i++) { si.set([0, 1, 2, 0], i * 4); sw.set([0.5, 0.3, 0.2, 0], i * 4); }
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const mesh = new THREE.SkinnedMesh(geo, mat); mesh.name = name;
    return mesh;
  };
  const body = new THREE.MeshPhysicalMaterial(); body.userData.skin = { f: 6 };
  const fin = new THREE.MeshPhysicalMaterial({ transparent: true }); fin.userData.fin = true;
  const meshes = [part(body, 'Body'), part(fin, 'Fin')];
  root.add(b[0], ...meshes);
  root.updateMatrixWorld(true);
  for (const m of meshes) m.bind(new THREE.Skeleton(b), m.matrixWorld);
  const q = ang => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ang).toArray();
  const clip = (name, d, a) => new THREE.AnimationClip(name, d, [new THREE.QuaternionKeyframeTrack('B1.quaternion', [0, d / 2, d], [...q(0), ...q(a), ...q(0)])]);
  return { wrap, clips: { swim: clip('Swim', 1, 0.5), fast: clip('Fast', 0.5, 0.9), bite: clip('Bite', 0.4, 0.3) } };
}
