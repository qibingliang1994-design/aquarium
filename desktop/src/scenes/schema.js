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
 * @property {'classic'|'rimless'|'reef'|'zen'|'ming'|'ada'|'bank'} shell 缸型，对应 shells/<shell>.js
 * @property {number} seed
 * @property {{ col:V3, k:number }} lamp col 白通道的线性灯色，k 亮度倍率。其余通道见 light/rig.js
 * @property {{ k:number, yaw:number }} room 室内环境光倍率与 HDRI 朝向（0..1 圈）
 * @property {number} exposure
 * @property {{ sigma:V3, haze:number, scatter?:V3, slope?:number }} water 每单位消光系数与散射浓度；slope 自然水域波面斜率的均方根，缺省 0.032，有风的敞水面大一些，水底的光网也跟着清楚；scatter 散射色（可选，缺省中性）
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
 * @property {Record<string,number>} [size] 鱼种 → 体长倍率：水面开阔，同一种鱼养得更大
 * @property {{ pos:V3, tgt:V3, fov:number, far?:number }} cam far 自然水域镜头最远能退到哪，缺省 17
 * @property {{ w:number, col:V3 }} [edge] 从水里往外看到的缸角立柱 / 硅胶缝：宽度与反照率，缺省为无框缸的硅胶缝
 * @property {Record<string,{ tint?:V3, k?:number, film?:number, grime?:number, moss?:number, mossUV?:number, mossTint?:V3, aoMin?:number, sunk?:V3, tris?:number, vivid?:number, glow?:number }>} [styles] 按资产名覆盖石木的着色参数；aoMin = 自带遮蔽贴图的下限；sunk = 泡在水里的部分乘上的色调（藻）；tris = 整件减到多少面，石头多、又都看得远的场景用；vivid = 珊瑚体色绕亮度拉开的倍数；glow = 珊瑚荧光倍率
 * @property {{ sat:number, con:number }} [grade] 饱和度与反差，缺省用全局那一档
 * @property {Land} [land] 自然水域（shell:'bank'）四周的岸
 * @property {{ x:number, z:number, tour?:number[][], pan?:[number,number], shoals?:Record<string,{ groups:number, long:number, wide:number, tour:number[][] }> }} [swim] 自然水域里鱼主要活动的半宽、半深；tour = 绕池一圈的站点 [x, z]，要离岸半米以上，鱼分几小群沿着它走；pan = 镜头目标能推到哪，缺省同半宽、半深；shoals = 有水流时哪几种鱼排队顶流：分几群、队伍顺水的半长和横着的半宽、各自的站点，没写的照 tour 散着守
 */
/** @typedef {{ a:string, n:number, s:[number,number], band:[number,number], tint?:V3, tris?:[number,number], small?:number, tip?:number, sunk?:V3 }} Stones s 大小，band 离岸线范围，tris 大的和小的各减到多少面，small 多大以下算小的（缺省 0.48），tip 歪多少，sunk 泡在水里的部分乘上的色调（藻） */
/**
 * 自然水域的岸。水体尺寸另在 dims.js 的 WATERS 登记
 * @typedef {object} Land
 * @property {V3} tone 岸面平均反照率，间接光射出水体后用它
 * @property {(x:number,z:number)=>number} edge 离岸线多远：正 = 岸上
 * @property {[V3,V3]} [turf] 地皮苔藓的两档色调（乘在扫描底色上），草坪比林下鲜亮，缺省林下那一档
 * @property {number} [silt] 深处平缓处积多少淤泥，缺省 0.62
 * @property {(x:number,z:number)=>number} [beach] 0..1，缓滩：草少石子多
 * @property {(x:number,z:number)=>number} [bare] 0..1，露土露石的程度：越大越不长苔，颜色也从腐殖土换成砾石
 * @property {{ x:number, z:number, rx:number, rz:number, yaw?:number, n:number, r:[number,number], root?:[number,number], pack?:number }[]} [pads] 一片睡莲：椭圆范围、叶数、叶半径、根状茎相对中心的位置
 * @property {{ x:number, z:number, s:number, g?:number, pink?:number, shut?:boolean, y?:number }[]} [blooms] 花：g 属于哪一片，pink 0 白 1 粉，shut 半开
 * @property {[number,number,number,number]} area 草木撒在哪块矩形里：[x0, x1, z0, z1]，行里可以另写 area 收窄
 * @property {{ y:number, cover:number, dark:number, clear:[number,number,number,number] }} [canopy] 头顶的树冠筛下来的光斑，见 nature/shade.wgsl.js
 * @property {any[]} [grass] 草丛：n 丛数，h 高，band 离岸线范围，fade 往外变疏的快慢，gap 越大留空越多，blades/w/lean/bend/dead 叶数、叶宽、散开、弯度、枯叶比例，lo/hi 根色与叶色，seg 每片叶几段（远处用 3），still 影子不逐帧重画
 * @property {any[]} [herbs] 扫描的阔叶草：a 资产，h 高，n + band + gap 成片撒，at 逐株点名 [x, z, 倍率]，fade 往外变疏的快慢
 * @property {[number,number,number,number,number][]} [iris] 鸢尾丛：[x, z, 散布半径, 株数, 叶长]
 * @property {[number,number,number,number,number][]} [reeds] 香蒲丛：同上，四成带蒲棒
 * @property {Stones & { deep?:number, thin?:(x:number,z:number)=>number }} [shingle] 岸线内外的石子；deep 深水处留几成，缺省 0.16；thin 再按位置疏掉一层，1 = 不动
 * @property {Stones & { where:(x:number,z:number,d:number)=>number }} [cobble] 河床上成片的卵石（一件资产是一小片），where 每处的疏密 0..1
 * @property {{ a:string, len:[number,number], high:[number,number], off?:number, top?:number, tris?:number, sunk?:V3, from?:[number,number], skip?:(x:number,z:number)=>boolean, stack?:number, chock?:number }} [curb] 一圈压岸石：沿岸线外移 off 走一圈，长边顺着岸，一两块大的带几块小的；len 石长，high 石高（近一半埋着），top 坐落处最高算到哪，from 池心，skip 哪几处空着，stack 大石后肩上叠第二层的比例，chock 接缝里塞小石的比例
 * @property {{ pines?:{ x:number, z:number, h:number, lean?:number, yaw?:number }[], maples?:{ x:number, z:number, h:number, yaw?:number }[], shrubs?:{ x:number, z:number, r:number, h?:number }[], lanterns?:{ x:number, z:number, s:number, yaw?:number }[] }} [garden] 岸上的庭院：造型松、红枫、修圆的灌木、雪见石灯，见 nature/garden.js
 * @property {{ speed:number, mid:(x:number)=>number, foam?:number }} [flow] 有水流：深处的平均流速（场景单位每秒）和河心线，水往 +x 走。流速图在载入时解，见 nature/current.js；foam 写了就有白水，值是多少，见 nature/foam.js
 * @property {{ n:number, len:[number,number], where:(x:number,z:number)=>number, blades?:number, w?:number, rise?:number }} [weed] 顺流的长水草：丛数、长度范围、长在哪；要有 flow
 * @property {{ n:number, afloat?:number, drift?:number }} [litter] 落叶，afloat 片停在水面，drift 片顺着水流漂
 */
export {};
