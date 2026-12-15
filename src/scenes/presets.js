// @ts-check
/* ================================================================
 * 预设水景（纯数据）。首次运行时复制进存档；"恢复预设"按 presetId 回到这里
 * 致敬 IAPLC 冠军：苔石山（2008 Mount. Donha）/ 悠然（2018 Yururi）/ 灰色山脉（2007 Ashy Range），只取构图，homage 字段记原作
 * ADA 岩组：ADA 水景缸（超白 + 玻璃 Lily Pipe + 方形吊灯）+ 背光磨砂屏主题，青龙石岩组 + 牛毛毡草原 + 化妆砂，三角灯鱼群
 * 大户外池塘：不规则石岸（tank outdoor），锦鲤 / 金鱼 / 鼠鱼，睡莲（含荷花）与香蒲，岸上松、秋枫、岸草和石灯
 * v2.1.11 新增：江南园林（明式红木缸 + 太湖石 / 石拱桥 / 青花瓷罐 + 水墨远山背景）
 * v2.0 新增：荷兰草缸（无边框缸）+ 三个自然水域（睡莲池塘 / 山间溪流 / 林间小河）
 * classic = 左岸沉木与砂路，全淡水照片皮鱼（海水卡通鱼只留在珊瑚礁缸，
 *   两种画风不再挤在同一缸）。已存档的场景只更新仍与旧预设一致的布局
 * ================================================================ */

/** @typedef {import('./scene-doc.js').SceneDoc} SceneDoc */

/** 紧凑写法 → 物件 @param {string} type @param {number} x @param {number} z @param {number} [s] @param {number} [rot] @param {number} [seed]
 * @returns {Omit<import('./scene-doc.js').SceneItem, 'id'>} */
const it = (type, x, z, s=1, rot=0, seed) => ({ type, x, z, s, rot, seed: seed ?? Math.round((x*7.3+z*13.1+s*3.7)*1000+5000) });

/** 附着在下方礁石上的物件（见 scene-runtime 的 perchOn） @type {typeof it} */
const on = (...a) => ({ ...it(...a), perch:/** @type {true} */ (true) });

/** @type {SceneDoc[]} */
const RAW = [
  {
    id:'classic', presetId:'classic', name:'经典混养', theme:'fresh', tank:'classic',
    fish:{ tetra:24, gold:4, cory:5, koi:2, guppy:6, betta:1, harlequin:12, rummy:10 },
    items:[
      // 左岸板岩叠成台地，托住带根的沉木；右侧留给鱼群。
      it('rootWood',-0.88,-0.14,1.68,0.1,5),
      it('slate',-0.62,0.2,1.75,0.3,7), it('slate',-1.34,0.14,1.7,2.9,3), it('slate',-0.24,-0.04,1.3,0.9,1), it('slate',-1.62,-0.2,1.5,1.2,4),
      it('slate',-1.0,0.43,1.15,0.2,8), it('slate',-0.33,0.4,0.72,2.2,2),
      it('star',-1.48,-0.44,0.92), it('kelp',-1.78,-0.5,0.57),
      it('fern',-1.71,-0.17,1.34), it('rotala',-1.02,-0.46,1.06), it('red',-0.64,-0.44,1.24),
      it('bush',-1.52,0.3,0.95), it('fern',-0.84,0.2,0.74), it('fern',-0.32,-0.19,0.68),
      it('carpet',-1.72,0.45,0.93), it('carpet',-1.28,0.56,0.84), it('carpet',-0.2,0.2,0.7),
      // 砂路从前景绕向右后方，在低矮副石后收窄。
      it('sandPath',0.1,0.53,1.22,0.12,4751), it('sandPath',0.63,0.12,0.98,0.97,1862), it('sandPath',0.92,-0.29,0.77,0.62,6501),
      it('slate',1.5,-0.1,1.45,0.4,6), it('slate',1.16,0.24,0.95,1.9,2), it('slate',0.95,-0.12,0.6,0.5,7), it('slate',0.34,0.03,0.58,2.6,8), it('slate',0.72,0.46,0.46,0.3,5),
      it('hairgrass',0.28,-0.2,0.88), it('hairgrass',0.62,-0.42,0.71),
      it('rock',-0.12,0.5,0.34,0.5), it('rock',0.5,0.34,0.3,0.7), it('rock',-0.56,0.55,0.32,1.3),
      it('pebbles',-0.36,0.57,0.74,0.6), it('pebbles',0.86,0.4,0.66,0.2), it('pebbles',-0.02,0.12,0.6,2),
      it('carpet',1.3,0.46,0.78), it('fern',1.09,-0.35,0.82),
      it('seagrass',1.64,-0.41,0.74), it('fern',1.83,-0.04,1.02), it('carpet',1.68,0.3,0.76),
      it('airstone',1.6,0.5),
    ].map((o,i)=>({ id:`classic-${i}`, ...o })),
  },
  {
    id:'reef', presetId:'reef', name:'珊瑚礁', theme:'reef', tank:'reef',
    fish:{ clown:6, angel:4, mandarin:3, ytang:3, btang:3, idol:2 },
    items:[
      // 左礁叠成高台，右礁低而暖，隔着白砂水道呼应。珊瑚都长在礁面上，越高处越密。
      it('liveRock',-1.3,-0.28,1.95,0.28,10), it('liveRock',-0.86,-0.3,1.8,1.9,24), it('liveRock',-1.68,0,1.25,3.1,42),
      it('liveRock',-0.48,-0.14,1.2,0.62,25), it('liveRock',-1.2,0.2,1.05,1.89,5), it('liveRock',-0.34,0.14,0.62,2.3,42),
      on('liveRock',-1.1,-0.26,1.15,2.4,5), on('liveRock',-0.74,-0.16,0.85,0.8,42),
      it('liveRock',1.24,-0.2,1.5,4.4,24), it('liveRock',0.86,-0.06,1.05,2.2,5), it('liveRock',1.6,0.02,1.15,5.3,42), on('liveRock',1.28,-0.14,0.75,1.2,25),
      // 左礁：粉与紫在顶上成簇，叶片珊瑚和海葵落在肩台。
      on('coralBranch',-1.16,-0.3,0.95,0.4,8), on('coralBranch',-0.82,-0.34,0.92,1.2,14), on('coralBranch',-1.42,-0.36,0.7,2.1,12),
      on('coralBranch',-0.46,-0.18,0.62,1.5,18), on('coralBranch',-1.72,-0.04,0.6,2.5,9),
      on('coralDome',-0.93,-0.14,1.15,0.3,15), on('coralDome',-1.5,-0.1,0.85,1.1,21), on('coralDome',-1.02,0.22,0.6,0,4),
      on('coralPlate',-1.34,0,1.15,-1.4,7), on('coralPlate',-0.66,0,0.95,-1.2,2),
      on('anemone',-0.55,0.02,1.05,0.13,18), on('anemone',-1.28,0.2,1.05,0.8,14), it('anemone',-0.3,0.34,0.8,0.8,4),
      on('coralBrain',-1.62,0.16,0.62,0.4,7), on('coralLeather',-1.86,0.04,0.8,0.5,1),
      it('coralFan',-1.78,-0.42,1.5,0.22,18), it('coralFan',-0.42,-0.46,1.15,0.05,14),
      // 右礁：沙黄与浅褐，只点一丛粉。
      on('coralBranch',1.1,-0.24,0.72,0.1,1), on('coralBranch',1.44,-0.24,0.8,1.6,5), on('coralBranch',1.7,0,0.5,0.7,15),
      on('coralLeather',0.86,-0.08,1,0.9,7), on('coralLeather',1.5,0.14,0.85,2,3), on('coralDome',1.24,0.06,0.72,0.6,11),
      on('coralPlate',1.3,-0.08,0.85,-1.5,20), it('coralBrain',1.2,0.36,0.72,0.82,1), it('anemone',0.66,0.14,0.7,0.7,22), it('coralFan',1.84,-0.36,0.95,0.22,3),
      it('airstone',1.85,0.6),
    ].map((o,i)=>({ id:`reef-${i}`, ...o })),
  },
  {
    id:'pond', presetId:'pond', name:'锦鲤石庭', theme:'pond', tank:'zen',
    fish:{ koi:4, gold:6, cory:4 },
    items:[
      // 成组立石从左向中心递降。右侧只留低石，给锦鲤让出整片水域。
      it('rockTall',-1.02,-0.24,2.97,0.11,176), it('rockTall',-1.39,-0.24,2.07,0.23,73), it('rockTall',-0.57,-0.1,1.88,0.08,26),
      it('rockTall',-1.62,0.04,1.08,0.17,4), it('rockTall',-0.76,0.09,1.13,0.21,21),
      it('rock',-1.44,0.26,1.11,0.25), it('rock',-0.39,0.17,0.7,0.14), it('rock',-0.14,0.29,0.41,0.93),
      it('rockTall',1.51,-0.16,0.98,0.46,53), it('rock',1.29,0.01,1.11,0.18), it('rock',1.69,0.17,0.72,1.5), it('rock',1.02,0.16,0.41,0.5),
      it('kelp',-1.73,-0.34,0.97),
      it('seagrass',-1.86,-0.24,0.76),
      it('mossBall',-0.95,0.18,1.4), it('mossBall',-1.21,0.19,0.92), it('mossBall',-0.44,0.08,0.78),
      it('hairgrass',-1.71,0.07,1.21), it('hairgrass',-0.32,-0.19,0.83),
      it('carpet',-1.76,0.33,1.11), it('carpet',-1.11,0.34,0.93), it('carpet',-0.53,0.3,1.02), it('carpet',-0.28,0.13,0.61),
      it('pebbles',-0.36,0.44,0.75,0.28), it('pebbles',1.32,0.24,0.86,0.31),
      it('airstone',-1.85,0.55),
    ].map((o,i)=>({ id:`pond-${i}`, ...o })),
  },
  {
    id:'planted', presetId:'planted', name:'荷兰草缸', theme:'fresh', tank:'rimless',
    fish:{ tetra:20, cory:5, ram:2, scalare:3, gourami:2 },   // 荷兰草缸的老搭档：神仙鱼、霓虹、鼠鱼、凤凰、丽丽
    items:[
      // 左岸红顶与深绿蕨丛，右岸细叶顺坡降低，露出底床自带的弯曲砂路。
      it('star',-1.81,-0.47,1.24), it('star',-1.06,-0.57,1.27),
      it('stemGreen',-1.43,-0.52,1.06),
      it('rotala',-1.21,-0.25,1.33), it('rotala',-0.83,-0.36,1.44), it('rotala',-0.52,-0.32,1.09),
      it('red',-0.63,-0.06,1.36),
      it('pearl',-0.38,-0.49,1.45), it('pearl',-0.21,-0.25,0.89),
      it('bush',-1.71,0.07,1.2),
      it('fern',-1.28,0.04,1.55), it('fern',-0.91,0.15,1.19), it('fern',-0.54,0.02,0.86),
      it('star',1.66,-0.43,1.1), it('star',1.23,-0.51,0.96),
      it('seagrass',0.88,-0.45,0.98), it('seagrass',1.79,-0.08,1.03), it('seagrass',1.32,-0.14,0.99),
      it('pearl',0.76,-0.11,0.98),
      it('hairgrass',0.58,0.09,1.05), it('hairgrass',1.05,0.18,1.28), it('hairgrass',1.7,0.21,1.12),
      it('rock',-0.59,0.23,0.59,1.1), it('rock',0.56,0.26,0.42,3.2),
      it('carpet',-1.75,0.38,1.23), it('carpet',-1.19,0.47,1.36), it('carpet',-0.66,0.41,1.06),
      it('carpet',-0.37,0.25,0.83), it('carpet',-0.34,-0.08,0.79), it('carpet',0.4,0.12,0.74),
      it('carpet',0.61,0.45,1.14), it('carpet',1.09,0.39,1.28), it('carpet',1.62,0.44,1.37),
      it('carpet',-1.68,0.59,1.12), it('carpet',-1.08,0.61,1.04), it('carpet',-0.52,0.63,0.88),
      it('carpet',0.69,0.63,0.91), it('carpet',1.27,0.61,1.05), it('carpet',1.8,0.6,1.08),
      it('airstone',1.85,0.6),
    ].map((o,i)=>({ id:`planted-${i}`, ...o })),
  },
  {
    id:'lotus', presetId:'lotus', name:'睡莲池塘', theme:'pond', tank:'pond',
    fish:{ koi:5, gold:6, cory:4 },
    items:[
      // 两片浮叶从左后与右侧探出，中央到前岸保持通透。
      it('lily',-1.63,-0.26,1.38,0.18,4), it('lily',-1.24,-0.42,1.21,1.3,18), it('lily',-0.86,-0.33,1.16,2.2,20),
      it('lily',-1.27,0.04,1.31,0.6,7), it('lily',-0.72,-0.03,0.82,1.4,2),
      it('lily',1.66,-0.04,1.29,0.81,11), it('lily',1.36,0.39,1.28,2.17,17), it('lily',1.76,0.4,1.13,3.1,1),
      it('reeds',-1.91,-0.48,0.91), it('reeds',-1.68,-0.62,0.72,1.7), it('reeds',1.83,-0.54,0.97,0.4),
      it('seagrass',-1.32,-0.42,0.9), it('seagrass',1.5,0.02,0.71),
      it('rock',-0.92,0.32,1.04,0.9), it('rock',-1.52,0.24,1.22,4.4), it('rock',0.91,-0.4,0.79,2.2), it('rock',1.32,-0.33,0.67),
      it('pebbles',-1.22,0.39,1.13), it('pebbles',-0.48,0.42,0.81,1.5), it('pebbles',1.4,-0.28,1.14,0.62),
      it('mossBall',-0.89,0.13,1.36), it('mossBall',1.14,-0.21,0.93), it('mossBall',-1.27,0.48,0.86),
    ].map((o,i)=>({ id:`lotus-${i}`, ...o })),
  },
  {
    id:'stream', presetId:'stream', name:'山间溪流', theme:'stream', tank:'stream',
    fish:{ tetra:22, cory:6, gold:2 },
    items:[
      // 水道中心留暗，浅滩顺河槽弯曲，卵石贴岸聚成滩。
      it('pebbles',-1.76,0.39,1.13), it('pebbles',-1.13,0.34,1.28,1.13), it('pebbles',-0.48,0.46,1.01,0.36),
      it('pebbles',0.48,-0.51,1.02,0.5), it('pebbles',1.08,-0.43,1.19,2.03), it('pebbles',1.86,-0.43,0.96,1.81),
      it('rock',-1.69,0.19,1.19,0.12), it('rock',-1.27,0.16,1.85,0.57), it('rock',-0.92,0.29,1.22,1.28),
      it('rock',-0.47,-0.41,1.37,0.8), it('rock',-0.14,-0.54,1.98,2.4), it('rock',0.28,-0.43,1.13,0.75),
      it('rock',0.88,-0.29,0.91,0.5), it('rock',1.31,-0.25,1.53,2.24), it('rock',1.59,-0.32,1.06,0.88),
      it('rock',1.23,0.51,0.78,0.37), it('rock',1.79,0.47,1.26,0.66),
      it('seagrass',-1.88,0.36,0.62), it('seagrass',1.85,-0.47,0.67),
      it('mossBall',-1.02,0.34,0.81), it('mossBall',1.47,-0.25,0.88),
    ].map((o,i)=>({ id:`stream-${i}`, ...o })),
  },
  {
    id:'river', presetId:'river', name:'林间小河', theme:'river', tank:'river',
    fish:{ koi:2, gold:4, tetra:14, cory:5 },
    items:[
      // 倒木从左后岸沿流向伸入水面下，右侧只留一小片睡莲。
      it('rootWood',-1.05,-0.2,1.7,-0.28,1), it('branchWood',-0.5,-0.06,1.6,-0.35,156),
      it('rock',-1.66,-0.34,1.7,1.3), it('rock',-1.36,-0.11,1.06,3.1), it('rock',-0.92,-0.43,1.33,1.08),
      it('rock',-0.74,-0.26,0.67,0.26), it('rock',1.79,0.18,0.84,2.9),
      it('pebbles',-1.58,0.09,1.08,0.8), it('pebbles',-0.83,-0.48,0.81,2.4), it('pebbles',1.5,0.41,0.73,0.3),
      it('reeds',-1.88,-0.46,0.82),
      it('seagrass',-1.46,-0.42,0.71), it('seagrass',-1.11,-0.39,0.67),
      it('fern',-1.78,-0.12,0.83),
      it('lily',1.82,-0.08,0.96,0.81,4),
    ].map((o,i)=>({ id:`river-${i}`, ...o })),
  },
  {
    id:'garden', presetId:'garden', name:'江南园林', theme:'garden', tank:'ming',
    fish:{ koi:4, gold:6, cory:3 },
    items:[
      // 石桥正面留出桥洞，两边用低矮太湖石、半埋瓷罐收尾。
      it('bridge',0.45,-0.16,1.4,0.04),
      it('taihu',-1.23,-0.3,1.08,1.53,72), it('taihu',-0.94,-0.2,0.86,1.31,55), it('taihu',-1.46,0.03,0.63,4.12,41),
      it('porcelain',1.61,0.23,0.93,-0.96),
      it('seagrass',-1.77,-0.4,0.82), it('seagrass',1.68,-0.28,0.89), it('seagrass',-0.53,-0.38,0.66),
      it('fern',-1.42,-0.04,1.05), it('fern',-0.86,0.06,0.69), it('fern',1.32,0.15,0.71),
      it('rock',-0.52,0.08,0.87,1.2), it('rock',-0.22,0.17,0.44,3.1), it('rock',1.16,0.02,0.67,0.15), it('rock',-1.68,0.26,0.63,0.55),
      it('mossBall',-0.63,0.15,0.83), it('mossBall',-1.16,0.12,0.98), it('mossBall',1.09,0.18,0.81),
      it('carpet',-1.69,0.37,1.13), it('carpet',-1.16,0.31,1.02), it('carpet',-0.62,0.25,0.82), it('carpet',1.54,0.32,1.14),
      it('hairgrass',-1.87,0.04,1.02), it('hairgrass',1.78,0.02,1.16),
      it('pebbles',-0.5,0.32,0.81,0.26), it('pebbles',1.27,0.35,0.63,0.6),
      it('airstone',-1.9,0.58),
    ].map((o,i)=>({ id:`garden-${i}`, ...o })),
  },
  {
    id:'iwagumi', presetId:'iwagumi', name:'ADA 岩组', theme:'nature', tank:'ada', absorb:1,   // 默认水色浓淡 100%（存档字段，见 scene-doc.absorb）
    fish:{ rummy:24, oto:3 },
    items:[
      // 主石向右挑，副石向左收。两岸矮草留出一道由前往后收细的砂谷。
      it('rockTall',-0.71,-0.16,3.2,0.05,176), it('rockTall',-1.02,-0.08,2.39,0.21,26), it('rockTall',-1.29,-0.05,1.58,0.18,4),
      it('rockTall',-0.33,0.01,1.32,0.25,21), it('rockTall',-1.61,0.13,0.97,0.14,73), it('rockTall',-0.71,0.29,1.1,0.22,153),
      it('rockTall',1.05,-0.24,1.94,0.15,116), it('rockTall',1.36,-0.21,1.65,0.32,53), it('rockTall',1.57,0.06,1.02,0.25,68), it('rockTall',0.81,0.05,0.85,0.18,82),
      it('rock',-0.14,0.21,0.63,1.1), it('rock',-1.37,0.37,0.72,2.3), it('rock',1.18,0.19,0.96,0.4),
      it('rock',-0.5,0.46,0.39,3.2), it('rock',0.86,0.38,0.52,1.5), it('rock',0.19,-0.11,0.46,0.4),
      it('sandPath',0.2,0.55,1.16,-0.08), it('sandPath',0.38,0.16,0.86,1.28), it('sandPath',0.39,-0.33,0.64,1.71),
      it('pebbles',0.92,0.48,0.68,0.2), it('pebbles',-0.32,0.36,0.86,2.1),
      it('hairgrass',-1.8,-0.3,1.49), it('hairgrass',-1.35,-0.38,1.26), it('hairgrass',-0.31,-0.43,1.15), it('hairgrass',0.02,-0.42,0.83),
      it('hairgrass',0.74,-0.41,0.97), it('hairgrass',1.42,-0.32,1.32), it('hairgrass',1.74,-0.18,1.46), it('hairgrass',-1.84,0.17,1.22),
      it('hairgrass',-1.56,0.41,0.87), it('hairgrass',-1.08,0.31,0.9), it('hairgrass',-0.33,0.02,0.73), it('hairgrass',0.85,0.15,0.81), it('hairgrass',1.4,0.35,0.88), it('hairgrass',1.83,0.36,1.07),
      it('carpet',-0.95,0.46,0.88), it('carpet',1.68,0.46,0.91),
      it('hairgrass',-1.72,0.6,0.94), it('hairgrass',-1.21,0.63,0.79), it('hairgrass',1.36,0.62,0.82), it('hairgrass',1.83,0.58,0.99),
      it('carpet',-1.5,0.63,0.82), it('carpet',-0.74,0.64,0.78), it('carpet',1.07,0.64,0.76),
    ].map((o,i)=>({ id:`iwagumi-${i}`, ...o })),
  },
  // ---------- 致敬 IAPLC 历届冠军（只取构图与意境，素材全部程序生成；都用 ADA 缸） ----------
  {
    id:'donha', presetId:'donha', name:'苔石山', theme:'azure', tank:'ada', homage:'IAPLC 2008 冠军《Mount. Donha》· Cheng Siu Wai',
    fish:{ tetra:34, oto:3 },
    items:[
      // 主峰偏左，两侧各有一道鞍部；山势往右一级级落下去，前排低块向两岸退让，谷口铺碎岩。
      it('mossRock',-0.45,-0.3,2.3,0.3,16), it('mossRock',-0.82,-0.42,1.75,2.2,6), it('mossRock',-0.1,-0.42,1.7,4.1,12),
      it('mossRock',-1.2,-0.3,1.85,5.2,10), it('mossRock',-1.6,-0.38,1.35,1.1,20), it('mossRock',-1.87,-0.26,0.85,3.3,13),
      it('mossRock',0.34,-0.36,1.95,3.4,11), it('mossRock',0.72,-0.4,1.4,0.6,23), it('mossRock',1.08,-0.32,1.25,2.6,8),
      it('mossRock',1.47,-0.4,1.2,4.6,21), it('mossRock',1.85,-0.3,0.75,1.9,22),
      it('mossRock',-1.4,0.04,1.1,0.9,4), it('mossRock',-0.98,0.06,1.12,3.8,2), it('mossRock',-0.62,0.12,0.72,5.5,9),
      it('mossRock',0.16,0.02,0.95,1.5,14), it('mossRock',0.55,0.08,1.05,4.9,1), it('mossRock',1.42,0.12,0.85,2.1,13), it('mossRock',0.95,0.1,0.6,3,5),
      it('mossRock',-0.4,0.36,0.42,1.2,8), it('mossRock',0.2,0.36,0.46,4.4,22), it('mossRock',-0.12,0.22,0.4,2.8,9),
      it('rubble',-0.12,0.22,1.1,1.18), it('rubble',0.04,0.5,1.02,0.65), it('rubble',-0.3,0.47,0.95,2.1),
      it('red',1.93,-0.11,1.05),
      it('bush',1.83,0.25,0.78),
      it('hairgrass',-1.78,0.14,1.4), it('hairgrass',-1.51,0.41,1.13), it('hairgrass',-1.11,0.29,1.01), it('hairgrass',-0.72,0.37,0.79),
      it('hairgrass',0.72,0.36,0.7), it('hairgrass',1.12,0.22,0.91), it('hairgrass',1.43,0.38,1.02), it('hairgrass',1.84,0.3,1.12),
      it('carpet',-1.7,0.48,1.14), it('carpet',-1.16,0.46,1.11), it('carpet',-0.6,0.48,0.81),
      it('carpet',0.59,0.45,0.76), it('carpet',1.04,0.52,1.03), it('carpet',1.66,0.48,1.26),
      it('carpet',-1.81,0.61,1.03), it('carpet',-1.3,0.63,0.91), it('carpet',-0.79,0.63,0.93), it('carpet',0.83,0.63,0.86),
      it('carpet',1.36,0.62,0.97), it('carpet',1.86,0.61,1.02), it('hairgrass',-1.58,0.6,0.72), it('hairgrass',1.57,0.62,0.7),
    ].map((o,i)=>({ id:`donha-${i}`, ...o })),
  },
  {
    id:'yururi', presetId:'yururi', name:'悠然', theme:'nature', tank:'ada', absorb:1, homage:'IAPLC 2018 冠军《Yururi》· Hironori Handa',   // absorb=默认水色浓淡 100%
    fish:{ ember:30, oto:2 },   // 两厘米的火焰灯把山景衬得更大
    items:[
      // 左侧留出亮水，根部收在橙草下，细枝逆向伸向左上。
      it('branchWood',-1.01,-0.11,1.48,3.12,156), it('branchWood',-0.79,-0.05,1.42,3.38,12), it('branchWood',-0.41,0.04,1.07,2.9,116),
      it('hairgrass',-1.81,-0.33,0.87), it('hairgrass',-1.25,-0.27,1.12), it('hairgrass',-0.86,-0.26,1.23), it('hairgrass',-0.92,0.08,0.82),
      it('fern',-0.51,0.05,0.94), it('fern',-0.17,0.11,1.16), it('fern',0.23,-0.06,1.4),
      it('rotala',0.08,-0.48,1.24), it('rotala',-0.19,-0.32,1.05), it('rotala',-0.47,-0.25,0.83),
      it('red',-0.33,-0.08,0.97),
      // 两处起伏的针叶草冠，中景用深绿宽叶遮住茎脚。
      it('star',0.37,-0.52,1.42), it('star',0.68,-0.5,1.68,0,8975), it('star',0.91,-0.43,1.29), it('star',1.38,-0.46,1.48), it('star',1.73,-0.45,1.3),
      it('stemGreen',0.52,-0.49,1.16), it('stemGreen',1.17,-0.58,0.89), it('stemGreen',1.78,-0.55,1.22),
      it('pearl',0.26,-0.3,1.57), it('pearl',0.68,-0.31,1.67), it('pearl',1.05,-0.33,1.28), it('pearl',1.48,-0.24,1.53), it('pearl',1.92,-0.16,1.74),
      it('fern',0.54,-0.02,1.48), it('fern',0.85,0.16,1.2), it('fern',1.23,0.05,1.52), it('fern',1.71,0.09,1.41),
      it('bush',1.54,0.28,1.09), it('bush',0.48,0.28,0.93),
      it('branchWood',1.12,-0.09,1.28,3.15,66), it('branchWood',1.41,0.1,1.02,0.04,110),
      // 前景矮珍珠全幅铺满，左侧铺得更深（留白处也是草毯）
      it('carpet',-1.8,0.52,1.4), it('carpet',-1.2,0.52,1.4), it('carpet',-0.6,0.5,1.4), it('carpet',0,0.52,1.4),
      it('carpet',0.6,0.5,1.4), it('carpet',1.2,0.52,1.4), it('carpet',1.8,0.5,1.4),
      it('carpet',-1.6,0.26,1.3), it('carpet',-1.0,0.24,1.3), it('carpet',-0.4,0.3,1.3), it('carpet',0.2,0.34,1.2),
      it('carpet',-1.83,0.59,1.15), it('carpet',-1.31,0.61,1.08), it('carpet',-0.76,0.59,1.14), it('carpet',-0.2,0.61,1.06),
      it('carpet',0.34,0.6,1.11), it('carpet',0.89,0.61,1.07), it('carpet',1.42,0.59,1.13), it('carpet',1.87,0.6,1.1),
      it('carpet',-1.9,0.0,1.2), it('carpet',-1.3,-0.05,1.2), it('carpet',-0.75,0.02,1.1), it('carpet',1.5,0.42,1.2),
    ].map((o,i)=>({ id:`yururi-${i}`, ...o })),
  },
  {
    id:'ashy', presetId:'ashy', name:'灰色山脉', theme:'nature', tank:'ada', absorb:1, homage:'IAPLC 2007 冠军《Ashy Range》· Chow Wai Sun',   // absorb=默认水色浓淡 100%
    fish:{ harlequin:22, oto:2 },
    items:[
      // 灰木根部在右岸，主干与细枝向左扇开，下方透出白砂。
      it('rootWood',0.74,-0.1,1.8,3.1,8), it('logWood',0.22,-0.2,1.7,3.2,107), it('branchWood',0.02,0.02,1.7,3.02,140),
      it('kelp',-1.82,-0.38,1.22), it('kelp',-1.53,-0.33,1.16), it('kelp',-1.26,-0.48,0.94),
      it('seagrass',-1.67,-0.13,1.18), it('seagrass',-1.16,-0.25,1), it('seagrass',-1.87,0.03,0.86),
      it('fern',-1.59,0.05,1.1), it('fern',-1.24,0.09,0.87),
      it('hairgrass',-1.84,0.35,1.04), it('hairgrass',-1.49,0.35,0.86),
      it('rock',-1.12,0.22,1.35,0.6), it('rock',-1.53,0.41,0.69,2.2), it('rock',-0.72,0.12,0.94,1.4), it('rock',-0.56,0.32,0.44,0.3),
      it('rockTall',-1.02,-0.18,1.25,0.2,4), it('rockTall',1.5,-0.3,1.9,0.06,53), it('rockTall',1.84,-0.22,1.35,0.23,116),
      it('rockTall',1.3,0.2,0.95,1.1,21), it('rock',1.62,0.1,1.05,2.8), it('rock',1.9,0.13,0.8,0.4), it('rock',0.2,0.16,0.72,1.3),
      it('rock',1.35,0.29,0.68,3.3), it('rock',0.56,0.24,0.79,1.9), it('rock',0.36,0.38,0.39,0.53),
      it('fern',1.05,-0.23,1.3), it('fern',1.8,0.16,0.94),
      it('carpet',0.76,0.2,0.99), it('carpet',1.38,0.22,0.86), it('carpet',1.74,0.32,1.15),
      it('pebbles',-1.37,0.42,0.83,0.7), it('pebbles',0.69,0.48,0.87,1.65), it('pebbles',1.52,0.48,1.13,0.3),
      it('sandPath',-0.92,0.37,1.96,0.05), it('sandPath',0.52,0.36,1.86,0.03), it('sandPath',1.62,0.48,1.18,0.09),
      it('sandPath',-0.08,0.13,0.94,1.36), it('sandPath',-0.06,0.56,1.12,0.16),
      it('sandPath',-1.52,0.58,1.04,0.05), it('sandPath',-0.79,0.59,0.98,-0.06), it('sandPath',0.63,0.58,1.03,0.04), it('sandPath',1.42,0.59,0.99,-0.03),
      it('pebbles',-0.68,0.5,0.77,1.63), it('rock',-0.75,0.35,0.56,0.35),
    ].map((o,i)=>({ id:`ashy-${i}`, ...o })),
  },
  {
    id:'outdoor', presetId:'outdoor', name:'大户外池塘', theme:'pond', tank:'outdoor',
    fish:{ koi:6, gold:4, cory:5 },
    items:[
      // 睡莲和挺水草贴着浅滩，中央与近岸不设高物。
      it('lily',-4.15,-1.83,1.48,0.4), it('lily',-3.5,-1.58,1.31,1.65), it('lily',3.92,0.91,1.53,2.1),
      it('lily',4.32,0.54,1.22,0.6), it('lily',3.39,1.26,1.16,3),
      it('reeds',-4.4,-2.4,1.24,0.3), it('reeds',-3.87,-2.6,0.93,1.4), it('reeds',4.5,-2.2,1.15,0.5), it('reeds',4.2,1.6,0.95,2.2),
      it('rock',-3.91,1.37,1.67,0.7), it('rock',3.72,-1.81,1.63,2.4), it('rock',4.12,-1.54,1.19,0.69),
      it('mossBall',-3.61,1.34,1.29), it('mossBall',3.56,-1.53,1.18),
      // 松树集中在远岸和两翼，石灯旁留出红枫剪影。
      it('pine',-9.76,-1.1,0.89,0.4), it('pine',-9.1,-4.97,1.04,1.2), it('pine',-6.61,-6.65,0.78,2.1),
      it('pine',-2.54,-6.67,0.93,0.6), it('pine',8.25,-3.06,0.91,3), it('pine',10.31,-1.35,0.78,1.7),
      it('maple',3.89,-5.17,1.32,2.4),
      it('lantern',1.91,-5.57,1.45,0.2), it('lantern',-9.71,-3.38,0.9,1.6),
      it('bankGrass',-6.83,-6.51,1.4,0.3,9014), it('bankGrass',1.78,-5.52,1.2,2.3,9015), it('bankGrass',2.7,-5.42,1.4,1.3,9016),
      it('bankGrass',-8.95,-2.25,0.9,0.4,9000), it('bankGrass',-8.02,-5.4,1.02,1.1,9001),
      it('bankGrass',-3.92,-6.75,1.14,2.2,9002), it('bankGrass',0.24,-5.43,1.26,0.7,9003),
      it('bankGrass',3.41,-4.97,0.9,1.5,9004), it('bankGrass',6.63,-3.94,1.02,2.8,9005),
      it('bankGrass',8.84,-1.79,1.14,0.3,9006), it('bankGrass',10.8,1.07,1.26,1.9,9007),
      it('bankGrass',8.88,3.93,0.9,3.4,9008), it('bankGrass',4.78,5.03,1.02,0.9,9009),
      it('bankGrass',1.56,6.38,1.14,2.6,9010), it('bankGrass',-2.26,6.28,1.26,1.3,9011),
      it('bankGrass',-5,4.46,0.9,4.0,9012), it('bankGrass',-7.89,2.91,1.02,0.5,9013),
    ].map((o,i)=>({ id:`outdoor-${i}`, ...o })),
  },
];

export const PRESETS = RAW;
export const PRESET_IDS = RAW.map(d=>d.id);
/** @param {string} id */
export const findPreset = id => RAW.find(d=>d.id===id) ?? null;
