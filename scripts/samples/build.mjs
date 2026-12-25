/* 首访小样：从原件生成 public/samples/。首帧先画它们，原件到了再换上（见 src/fish/fish-sample.js、src/systems/media-queue.js）。
 *   npm ci --prefix desktop --ignore-scripts    # 减面用 desktop/ 里锁定版本的 meshoptimizer
 *   node scripts/samples/build.mjs [鱼种或贴图名 ...]
 * 需要 python + Pillow + numpy。原件一变 tests/samples.test.js 就会失败，重跑本脚本即可。 */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { MODEL_FILES } from '../../src/entities/fish/catalog.js';
import { encodeFishSample } from '../../src/fish/fish-sample.js';
import { packTexSample } from '../../src/scenes/items/tex-sample.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), PUB = path.join(ROOT, 'public');
const { MeshoptSimplifier: S, MeshoptEncoder: E } = await import('../../desktop/node_modules/meshoptimizer/index.module.js');
await Promise.all([S.ready, E.ready]);
S.useExperimentalFeatures = true;

/** 默认机位下鱼长不到 50 像素：面数和贴图按“拉近到半屏仍像同一条鱼”定 */
const FISH = { body: 1000, eyes: 100, fin: 260, size: 256, quality: 60, alpha: 40 };
const TEX = { size: 192, quality: 50, normal: 45 };
const sha = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');

function readMesh(file) {
  const b = fs.readFileSync(file), n = b.readUInt32LE(12), g = JSON.parse(b.subarray(20, 20 + n));
  const p = g.meshes[0].primitives[0];
  const acc = i => {
    const a = g.accessors[i], v = g.bufferViews[a.bufferView], T = { 5123: Uint16Array, 5126: Float32Array }[a.componentType];
    const at = 28 + n + (v.byteOffset ?? 0) + (a.byteOffset ?? 0), len = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type];
    return new T(b.buffer.slice(b.byteOffset + at, b.byteOffset + at + len * T.BYTES_PER_ELEMENT));
  };
  if (!('_FIN' in p.attributes)) return null;                    // 骨骼模型（锦鲤）没有小样，照旧先用程序化身体
  const A = p.attributes, m = { pos: acc(A.POSITION), nor: acc(A.NORMAL), uv: acc(A.TEXCOORD_0), fin: acc(A._FIN), piv: acc(A._PIV) };
  return { m, idx: new Uint32Array(acc(p.indices)), swim: g.nodes.find(x => x.extras?.swim).extras.swim };
}

/** 部位逐个减面：一起减时薄片鳍的误差最小，会被整片删光 */
function simplify({ m, idx }, swim) {
  // 权重、收拢角和枢轴也进误差：不同鳍条之间不互相合并
  const n = m.pos.length / 3, W = 10, attr = new Float32Array(n * W), L = swim.length, turn = Math.max(...m.fin.filter((_, i) => i % 3 === 2).map(Math.abs)) || 1;
  for (let i = 0; i < n; i++) attr.set([m.nor[i * 3], m.nor[i * 3 + 1], m.nor[i * 3 + 2], m.uv[i * 2], m.uv[i * 2 + 1], m.fin[i * 3 + 1], m.fin[i * 3 + 2] / turn,
    m.piv[i * 3] / L, m.piv[i * 3 + 1] / L, m.piv[i * 3 + 2] / L], i * W);
  const parts = new Map();
  for (let t = 0; t < idx.length; t += 3) { const p = m.fin[idx[t] * 3]; if (!parts.has(p)) parts.set(p, []); parts.get(p).push(idx[t], idx[t + 1], idx[t + 2]); }
  const out = [];
  for (const [p, tris] of [...parts].sort((a, b) => a[0] - b[0])) {
    const n = tris.length / 3, want = (p === 0 ? FISH.body : p === 6 ? FISH.eyes : Math.min(FISH.fin, Math.max(40, Math.round(n * 0.45)))) * 3;
    const part = want >= tris.length ? new Uint32Array(tris)
      : S.simplifyWithAttributes(new Uint32Array(tris), m.pos, 3, attr, W, [0.1, 0.1, 0.1, 0.5, 0.5, 0.3, 0.2, 0.3, 0.3, 0.3], null, want, 1, [])[0];
    // reorderMesh 只为得到相邻三角形挨着的次序；它顺手给顶点改了号，这里换回原号
    const back = []; E.reorderMesh(part, true, true)[0].forEach((to, from) => { if (to !== 0xffffffff) back[to] = from; });
    for (const v of part) out.push(back[v]);
  }
  return new Uint32Array(out);
}

const only = process.argv.slice(2), want = id => !only.length || only.includes(id);
const work = fs.mkdtempSync(path.join(ROOT, '.tmp', 'samples-'));
const jobs = [], fish = [], tex = [];
for (const [id, f] of Object.entries(MODEL_FILES)) {
  const glb = path.join(PUB, f), src = want(id) && readMesh(glb);
  if (!src) continue;
  const image = path.join(work, id + '.webp');
  jobs.push({ glb, out: image, size: FISH.size, quality: FISH.quality, alpha: FISH.alpha });
  fish.push({ id, glb, src, image });
}
for (const f of fs.readdirSync(path.join(PUB, 'tex')).filter(f => f.endsWith('_n.webp'))) {
  const name = f.slice(0, -7);
  if (!want(name)) continue;
  const srcs = [`${name}.webp`, f].map(x => path.join(PUB, 'tex', x)), outs = srcs.map(s => path.join(work, path.basename(s)));
  srcs.forEach((src, i) => jobs.push({ src, out: outs[i], size: TEX.size, quality: i ? TEX.normal : TEX.quality, linear: !i }));
  tex.push({ name, srcs, outs });
}
const py = spawnSync('python', ['-X', 'utf8', path.join(ROOT, 'scripts/samples/shrink.py')], { input: jobs.map(j => JSON.stringify(j)).join('\n'), stdio: ['pipe', 'inherit', 'inherit'] });
if (py.status) throw Error('缩图失败');
for (const d of ['fish', 'tex']) fs.mkdirSync(path.join(PUB, 'samples', d), { recursive: true });
let total = 0;
const save = (file, data, note) => { fs.writeFileSync(path.join(PUB, 'samples', file), data); total += data.length; console.log(file.padEnd(22), String(data.length).padStart(6), note); };
for (const { id, glb, src, image } of fish) {
  const idx = simplify(src, src.swim), img = fs.readFileSync(image);
  const raw = encodeFishSample({ ...src.m, idx }, img, { src: sha(glb), swim: src.swim });
  save(`fish/${id}.bin`, gzipSync(raw, { level: 9 }), `${src.idx.length / 3} → ${idx.length / 3} 面，贴图 ${img.length}，原件 ${fs.statSync(glb).size}`);
}
for (const { name, srcs, outs } of tex) save(`tex/${name}.bin`, packTexSample(outs.map(f => fs.readFileSync(f)), srcs.map(sha)), '');
fs.rmSync(work, { recursive: true });
console.log('合计', total);
