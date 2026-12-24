/* ================================================================
 * 尺寸与光学常量。场景沿用现有 TANK（src/scene/tank-dims.js）：
 * 1 单位 = 0.26 m → 缸外尺寸约 120 × 57 × 47 cm（常见 120 缸），规格里的 cm / mm 阈值都按它换算
 * ================================================================ */
import { TANK } from '../../src/scene/tank-dims.js';

/** 自然水域的水体。没列出的场景都是默认玻璃缸。尺寸编进着色器常量，所以和 scenes/index.js 一样认地址里的 ?scene= */
export const WATERS = { lotus:{ W:20, H:2.2, D:14, glass:0.01, waterY:TANK.waterY }, river:{ W:30, H:2.2, D:16, glass:0.01, waterY:TANK.waterY }, stream:{ W:26, H:2.2, D:14, glass:0.01, waterY:TANK.waterY }, outdoor:{ W:28, H:2.2, D:19, glass:0.01, waterY:TANK.waterY, tall:8 } };
const scene = new URLSearchParams(globalThis.location?.search).get('scene') ?? '';
/** 自然水域：没有玻璃和灯架，只从水面看进去，四周是岸，光来自太阳和天空 */
export const OPEN = Object.hasOwn(WATERS, scene);
/** 拍片用：地址带 ?glow 时，逗鱼光点真的发光，照亮身边的鱼、珊瑚和水。不带时着色器只多几个空行，画面不变 */
export const GLOW = new URLSearchParams(globalThis.location?.search).has('glow');
/** 当前水体，格式同主应用的 TankVolume */
export const VOLUME = OPEN ? WATERS[/** @type {keyof typeof WATERS} */ (scene)] : TANK;

export const UNIT_M = 0.26;
export const cm = v => v/100/UNIT_M;                      // 厘米 → 场景单位
export const HW = VOLUME.W/2, HD = VOLUME.D/2, WY = VOLUME.waterY, TH = VOLUME.H, GLASS = VOLUME.glass;
export const HX = HW-GLASS, HZ = HD-GLASS;                // 玻璃内壁
/** 整个水体的包围半径，会动的小东西剔除时用 */
export const REACH = OPEN ? Math.hypot(HW,HD)+0.3 : 2.6;
/** 相机的远近裁剪面。水面反射要拿深度反算距离，着色器里读的是同一份 */
export const EYE = { near:0.05, far:OPEN ? 70 : 40 };
export const IOR = 1.333;
export const FLOOR_Y = -2.55, WALL_Z = -1.35, SKIRT = 0.34;             // 柜高约 66 cm；缸背离墙约 12 cm；踢脚线高约 9 cm
/** 入射面 / 镜像面编号（G-buffer 里存的就是它） */
export const PANE = { AIR:0, FRONT:1, RIGHT:2, LEFT:3, TOP:4, INSIDE:5 };
export const MIRROR = { NONE:0, TOP:1, RIGHT:2, LEFT:3, TOP_RIGHT:4, TOP_LEFT:5 };
