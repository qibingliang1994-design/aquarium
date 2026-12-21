// 只压缩躯干平缓区。锁住眶缘、颌鳃的铰接处、胸腹鳍根和 UV 接缝，透明部分原样导出。
import { readFileSync } from 'node:fs';
import { MeshoptEncoder, MeshoptSimplifier as mesh } from 'meshoptimizer';

await Promise.all([mesh.ready, MeshoptEncoder.ready]);
mesh.useExperimentalFeatures = true;
const bytes = readFileSync(0);
const count = Number(process.argv[2]);
const stride = 21;
const data = new Float32Array(bytes.buffer, bytes.byteOffset, count * stride);
const indices = new Uint32Array(bytes.buffer, bytes.byteOffset + data.byteLength, (bytes.length - data.byteLength) / 4);
const locked = new Uint8Array(count);
const attributes = new Float32Array(count * 5);
for (let i = 0; i < count; i++) {
  const j = i * stride;
  const x = data[j], y = data[j + 1];
  const orbit = Math.hypot(x - 0.381, y - 0.063);
  const jaw = data[j + 17];
  // 口腔回折处相邻薄面不能参与边坍缩。
  locked[i] = data[j + 8] !== 0 || (x > 0.425 && x < 0.46 && y > 0.019 && y < 0.05) || (orbit >= 0.025 && orbit < 0.040) ||
    (x > 0.12 && x < 0.19 && y < 0.03) || data[j + 14] !== 0 || (jaw > 0 && jaw < 1);
  // 新控制笼的尾骨分叉和折回口腔都薄于简化误差可保证的间距。
  if (process.argv[3] !== 'clown' && (x < -0.25 || x > 0.447)) locked[i] = 1;
  attributes.set(data.subarray(j + 3, j + 8), i * 5);
}
const [result, error] = mesh.simplifyWithAttributes(indices, data, stride, attributes, 5,
  [0.002, 0.002, 0.002, 0.06, 0.06], locked, 0, 0.00012, ['LockBorder', 'ErrorAbsolute']);
console.error('Body mesh', indices.length / 3, '->', result.length / 3, 'error', error);
// 按顶点缓存重排不透明三角形，返回导出器之前映回原始索引，保持绑定和逐角 UV。
const [remap, used] = MeshoptEncoder.reorderMesh(result, true, false);
const original = new Uint32Array(used);
for (let i = 0; i < remap.length; i++) {
  if (remap[i] !== 0xffffffff) original[remap[i]] = i;
}
for (let i = 0; i < result.length; i++) result[i] = original[result[i]];
process.stdout.write(Buffer.from(result.buffer, result.byteOffset, result.byteLength));
