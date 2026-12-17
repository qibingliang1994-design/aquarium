/* 距离场后台线程：进网格数组，出场与避障球 */
import { buildSDF } from './sdf.js';
self.onmessage = ({ data }) => { const r = buildSDF(data.mesh); self.postMessage({ id:data.id, r }, { transfer:[r.d.buffer, r.spheres.buffer] }); };
