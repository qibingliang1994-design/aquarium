// @ts-check
/* ================================================================
 * 物种展示资料（名称、学名、栖层、体长、习性、食性）：纯数据，图鉴 / 识鱼卡 / 编辑器 / 发鱼提示共用
 * 从 ui/encyclopedia.js 移出，玩法模块（systems/arrival.js）不再依赖 UI
 * ================================================================ */

/** @typedef {{ name:string, latin:string, className:string, desc:string, zone:string, size:string, behavior:string, diet:string }} SpeciesMeta */
/** @type {Record<string, SpeciesMeta>} */
export const SPECIES_META={
  tetra:{name:'霓虹脂鲤',latin:'Paracheirodon innesi',className:'tetra',
    desc:'银蓝色的小型群游鱼，成群穿梭在水族箱中层，喂食时反应敏捷。',zone:'中层',size:'3–4 cm',behavior:'群游敏捷',diet:'杂食'},
  gold:{name:'琉金',latin:'Carassius auratus',className:'gold',
    desc:'金鱼的经典品种：高背短身、红白相间，摆着三叶大尾慢慢划水，动作从容亲人。',zone:'中上层',size:'8–12 cm',behavior:'温和好动',diet:'杂食'},
  angel:{name:'蝴蝶鱼',latin:'Chaetodon auriga',className:'angel',
    desc:'高扁身姿的珊瑚礁住客，条纹优雅，泳姿从容大方，是缸中的门面担当。',zone:'中层',size:'10–15 cm',behavior:'温和群居',diet:'杂食'},
  clown:{name:'小丑鱼',latin:'Amphiprion ocellaris',className:'clown',
    desc:'橙白条纹的珊瑚礁明星，喜欢在海葵触手间穿梭安家，活泼好动。',zone:'中层',size:'8–10 cm',behavior:'活泼好动',diet:'杂食'},
  mandarin:{name:'麒麟鱼',latin:'Synchiropus splendidus',className:'mandarin',
    desc:'蓝橙交织的活宝石，底栖缓游，被誉为最美的海水鱼之一。',zone:'底层',size:'6–8 cm',behavior:'害羞慢游',diet:'肉食'},
  ytang:{name:'黄高鳍刺尾鱼',latin:'Zebrasoma flavescens',className:'ytang',
    desc:'通体柠檬黄的高扁身，尾柄上藏着一枚白色的“手术刀”。多半靠胸鳍划水，喜欢沿着礁石来回啄藻。',zone:'中层',size:'15–20 cm',behavior:'活泼巡游',diet:'植食'},
  btang:{name:'蓝倒吊',latin:'Paracanthurus hepatus',className:'btang',
    desc:'宝蓝身子配黑色“调色盘”花纹和一条黄尾，好奇又好动，受惊时会钻进礁缝侧身躲着。',zone:'中层',size:'15–25 cm',behavior:'好奇好动',diet:'杂食'},
  idol:{name:'镰鱼',latin:'Zanclus cornutus',className:'idol',
    desc:'黑黄白三色竖纹，拖着一根飘带似的长背鳍丝，常常成对在礁石间悠然穿行，又叫角蝶。',zone:'中层',size:'15–20 cm',behavior:'成对缓游',diet:'杂食'},
  koi:{name:'锦鲤',latin:'Cyprinus rubrofuscus',className:'koi',
    desc:'水中活宝石，白底红斑极为吉祥，悠然巡游全缸，是当之无愧的门面。',zone:'全层',size:'40–60 cm',behavior:'从容大方',diet:'杂食'},
  cory:{name:'熊猫鼠',latin:'Corydoras panda',className:'cory',
    desc:'白身子配黑眼罩的小鼠鱼，三五成群在沙面上一跳一跳地翻找食物，用胡须探索每一处角落。',zone:'底层',size:'4–5 cm',behavior:'底栖活跃',diet:'杂食'},
  guppy:{name:'孔雀鱼',latin:'Poecilia reticulata',className:'guppy',
    desc:'虹彩蓝绿的小身子拖着大红尾，在水面上层轻快巡游，是最耐养的入门鱼。',zone:'上层',size:'4–6 cm',behavior:'温和活泼',diet:'杂食'},
  betta:{name:'半月斗鱼',latin:'Betta splendens',className:'betta',
    desc:'展开的鱼鳍像一把绯色的扇，缓游独行、气度雍容，一缸一两尾刚刚好。',zone:'中上层',size:'6–8 cm',behavior:'从容独游',diet:'肉食'},
  harlequin:{name:'金三角灯',latin:'Trigonostigma heteromorpha',className:'harlequin',
    desc:'铜粉色的小灯鱼，后半身一块黑三角，成群游动时队形出奇地整齐。',zone:'中层',size:'4–5 cm',behavior:'群游整齐',diet:'杂食'},
  rummy:{name:'红鼻剪刀',latin:'Hemigrammus rhodostomus',className:'rummy',
    desc:'鲜红的鼻头配黑白剪刀尾，是队形最紧的群游鱼；水草缸里常见它们整群齐刷刷地转向。',zone:'中层',size:'4–5 cm',behavior:'紧密群游',diet:'杂食'},
  ember:{name:'火焰灯',latin:'Hyphessobrycon amandae',className:'ember',
    desc:'只有两厘米长的橙红小灯，像一把撒进水草里的火星，松散地成群穿梭。',zone:'中上层',size:'2 cm',behavior:'活泼群游',diet:'杂食'},
  oto:{name:'小精灵',latin:'Otocinclus vittatus',className:'oto',
    desc:'水草缸的小清洁工：吸盘嘴贴在玻璃和沙面上啃藻，一啃就是好一阵，再慢悠悠换个地方。',zone:'底层 · 玻璃',size:'3–4 cm',behavior:'安静啃藻',diet:'植食'},
  ram:{name:'荷兰凤凰',latin:'Mikrogeophagus ramirezi',className:'ram',
    desc:'金黄的身子缀满蓝色亮片，红眼睛上压着一道黑带；成对守着沙面一小片地盘，悬停、啄沙、一顿一顿地前进。',zone:'底层',size:'5–6 cm',behavior:'成对守域',diet:'杂食'},
  scalare:{name:'神仙鱼',latin:'Pterophyllum scalare',className:'scalare',
    desc:'银底黑竖带的高身三角鱼，背鳍臀鳍高高扬起、腹鳍拖成两根长丝，在水草间从容巡游。',zone:'中层',size:'12–15 cm',behavior:'优雅缓游',diet:'杂食'},
  gourami:{name:'丽丽',latin:'Trichogaster lalius',className:'gourami',
    desc:'红蓝斜纹的小型迷鳃鱼，能直接呼吸空气，所以不时浮上水面吸一口气，再慢慢踱回水草间。',zone:'上层',size:'5–6 cm',behavior:'温和踱步',diet:'杂食'},
};
