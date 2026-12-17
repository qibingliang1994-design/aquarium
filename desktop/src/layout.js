/* 旧接口的薄壳：经典混养的布局数据已搬到 scenes/classic.js，高度场在 terrain.js。新代码不要再从这里引用 */
import classic from './scenes/classic.js';
import { createTerrain } from './terrain.js';

const t = createTerrain(classic);
export const ROCKS = classic.rocks, WOOD = classic.wood, GRASS = classic.grass;
export const bedY = t.bedY, pathWeight = t.path, rockY = r => t.itemY(r);
