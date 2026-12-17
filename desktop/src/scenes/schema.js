/* 场景数据格式（只有类型）。一个场景 = scenes/<id>.js 默认导出一个 SceneDef，并在 scenes/index.js 登记一行
 * 坐标：1 单位 = 0.26 m，x ±2.265，z ±0.865（+z 朝前玻璃），水面 1.84。模型是米制，s = 米 → 单位的倍率（3.85 = 原大）
 *
 * @typedef {[number,number,number]} V3
 * @typedef {{ a:string, x:number, z:number, s:number|V3, rot?:V3, sink?:number, y?:number, r?:number, tint?:V3, id?:string, on?:boolean, piece?:number, lite?:boolean, skirt?:number[][] }} Item  lite = 直视也用减面版：远处、半埋的小石头用它省面数
 *   a 资产目录名；rot 欧拉角 YXZ；sink 埋深；r 落地半径（石头用它堆沙，0 = 不堆）；y 给定时不按底床算
 *   skirt 器物脚边的堆沙：每项 [dx, dz, rx, rz, 高]，器物自己的坐标，随朝向转
 *   on:true = 落在硬景表面（竖直向下投射），珊瑚、附生物用
 * @typedef {{ a:string, piece?:number, base?:V3, dir?:V3, roll?:number, x?:number, z?:number, rot?:V3, s:number, sink?:number, flip?:boolean, id?:string, tint?:V3, bend?:number[][] }} Wood
 *   两种摆法：base + dir + roll（单根枝：粗端落点、枝梢朝向、自转）；或 x / z / rot / sink（整件沉木，底面贴床）
 *   bend 把根梢压弯贴石：每项 [x, y, z, 半径, dx, dy, dz]，模型坐标、米
 * @typedef {{ a:string, size:number, tint:V3, gamma?:number }} Surface  size = 一张贴图覆盖多少单位
 * @typedef {object} SceneDef
 * @property {string} id
 * @property {string} name
 * @property {'classic'|'rimless'|'reef'|'zen'|'ming'|'ada'} shell 缸型，对应 shells/<shell>.js
 * @property {number} seed
 * @property {{ col:V3, k:number, blue?:number }} lamp col 线性灯色，k 亮度倍率，blue 蓝光通道强度（0..1，珊瑚荧光由它激发）
 * @property {{ k:number, yaw:number }} room 室内环境光倍率与 HDRI 朝向（0..1 圈）
 * @property {number} exposure
 * @property {{ sigma:V3, haze:number, scatter?:V3 }} water 每单位消光系数与散射浓度；scatter 散射色（可选，缺省中性）
 * @property {{ kind:'film'|'screen'|'ink', bottom:V3, top:V3, glow?:number, ink?:{ peaks?:number[][], moon?:V3, base?:number } }} backdrop film 哑光背膜；screen 背光磨砂屏（glow 亮度，是真光源）；ink 水墨画屏
 * @property {{ soil:Surface, sand:Surface, grain:{ n:number, soil:[V3,V3], sand:[V3,V3], rs?:[number,number], rd?:[number,number], shape?:'chip', stray?:number, fill?:boolean }, path:(x:number,z:number)=>number, height:(x:number,z:number,path:number)=>number, mound?:number }} bed
 *   path 0..1 = 化妆砂权重；height 不含石脚堆沙；grain 的两色是线性反照率下限 / 上限，rs / rd 为砂粒 / 底床颗粒的半径范围；shape:'chip' 扁长的碎贝屑；stray 砂泥互相混入的比例倍率，fill:false 不给陡坡补粒（满坡是草、看不见泥的缸），0 = 完全不混
 * @property {Item[]} rocks
 * @property {{ a:string, n:number, s:[number,number], tint?:V3 }|null} [pebbles] 沿石脚散落
 * @property {Item[]} [props] 桥、瓷罐等器物，不堆沙
 * @property {{ c:V3, n:V3, w:number, h:number, len:number }[]} [passages] 鱼能钻的洞（世界坐标）：中心、穿行方向、全宽、全高、半长。桥洞自动给出，不用写
 * @property {Wood[]} [wood]
 * @property {Item[]} [corals]
 * @property {{ a:string, on:string[], n?:number, s?:number, tint?:V3, spread?:boolean|'near', kinds?:number[] }[]} [moss] 贴在指定 id 的木石上；spread = 不用离线锚点，改在朝上的石面上均匀撒，'near' 只在锚点附近撒（簇可以又小又密）；kinds 只用这几种簇形；n 每个宿主最多几簇，s 簇的倍率
 * @property {[string,number,number,number,number,number,(V3|undefined)?][]} [plants] [物种, x, z, 高度, 株数, 散布半径, 这一行的色调（可选，乘在物种色调上，同种水草靠它分深浅）]，物种见 library.js
 * @property {{ x:number, z:number, rx:number, rz:number, n:number, h:number, col?:[V3,V3] }[]} [grass] 针状叶草毯
 * @property {{ x:number, z:number }|null} [air] 气石位置
 * @property {Record<string,number>} fish
 * @property {{ pos:V3, tgt:V3, fov:number }} cam
 * @property {{ w:number, col:V3 }} [edge] 从水里往外看到的缸角立柱 / 硅胶缝：宽度与反照率，缺省为无框缸的硅胶缝
 * @property {Record<string,{ tint?:V3, k?:number, film?:number, grime?:number }>} [styles] 按资产名覆盖石木的着色参数
 */
export {};
