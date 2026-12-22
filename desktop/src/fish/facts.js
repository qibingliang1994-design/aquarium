/* 识鱼卡的文字：学名、成鱼体长、水层、食性和一句习性。体长按 FishBase 与常见养殖个体写，缸里这条有多长由模拟给出
 * 只写在用的鱼；备用鱼没有资料时，卡片只显示名字和体长 */

import { UNIT_M } from '../dims.js';

/** @typedef {{ latin:string, size:string, zone:string, food:string, text:string }} Facts */
/** @type {Record<string, Facts>} */
export const FACTS = {
  cardinal:{ latin:'Paracheirodon axelrodi', size:'3–4 厘米', zone:'中下层', food:'小型浮游动物、碎料', text:'来自南美内格罗河的黑水支流。红色从鳃后一直铺到尾柄，近亲红绿灯只红后半截。身上的蓝光会随光线角度变，夜里会暗下去。' },
  pearl:{ latin:'Trichopodus leerii', size:'10–12 厘米', zone:'中上层', food:'杂食', text:'鳃上方有迷鳃，隔一阵就浮到水面换一口气。两根细长的腹鳍像手指一样往前探路。雄鱼会在水面吐泡筑巢。' },
  panda:{ latin:'Corydoras panda', size:'4–5 厘米', zone:'底层', food:'沉底的饵料、砂里的小虫', text:'成群贴着砂面，用口边的短须翻找食物。偶尔会突然冲上水面吞一口空气，它能用肠道呼吸。' },
  rummy:{ latin:'Petitella bleheri', size:'4–5 厘米', zone:'中层', food:'杂食', text:'小型灯鱼里队形最紧的一种，一条转身，整群跟着转。鼻头红得越深，说明水质和状态越好。' },
  angelfish:{ latin:'Pterophyllum scalare', size:'12–15 厘米', zone:'中层', food:'杂食，也吃小鱼', text:'身子扁得能从密密的水草茎间侧身穿过，竖条纹正好混进草影里。成对后会一起守着叶片上的卵。' },
  clown:{ latin:'Amphiprion ocellaris', size:'8–11 厘米', zone:'守着海葵', food:'浮游动物、藻类', text:'体表的黏液让它不会被海葵蜇伤。一丛海葵里个头最大的是雌鱼，她不在了，最大的雄鱼会变成雌鱼。' },
  mandarin:{ latin:'Synchiropus splendidus', size:'6–8 厘米', zone:'底层', food:'活的小型甲壳动物', text:'没有鳞片，靠一层厚黏液护身。身上的蓝来自真正的蓝色素，脊椎动物里极少见。它只啄活食，撒下去的饲料一般不理。' },
  ytang:{ latin:'Zebrasoma flavescens', size:'15–20 厘米', zone:'中层', food:'藻类', text:'尾柄两侧各藏着一枚白色的骨刺，遇到威胁会弹出来。平时靠胸鳍划水，沿着礁石来回啄藻。睡觉时黄色会变暗。' },
  btang:{ latin:'Paracanthurus hepatus', size:'20–30 厘米', zone:'中层', food:'浮游动物、藻类', text:'幼鱼常聚在珊瑚的枝杈边，受惊就侧身挤进缝里。尾柄上也有骨刺，和黄金吊是同一科。' },
  chromis:{ latin:'Chromis viridis', size:'7–9 厘米', zone:'中上层', food:'浮游动物', text:'成群停在珊瑚上方，等水流送来浮游动物。一有动静，整群会同时缩回枝杈里。鳞片的颜色在蓝和绿之间变。' },
  harlequin:{ latin:'Trigonostigma heteromorpha', size:'4–5 厘米', zone:'中层', food:'小型浮游动物、碎料', text:'后半身一块黑三角，成群时一眼就能认出来。产卵时翻过身，把卵粘在宽叶水草的叶背。' },
  tanichthys:{ latin:'Tanichthys albonubes', size:'3–4 厘米', zone:'中上层', food:'小型浮游动物、碎料', text:'最早在广州白云山的溪流里发现，所以又叫白云金丝。耐得住凉水。野外已经很少，野生种群是国家二级保护动物。' },
  guppy:{ latin:'Poecilia reticulata', size:'雄鱼 3–4 厘米', zone:'上层', food:'杂食', text:'直接生下小鱼，不产卵。缸里这些都是雄鱼，雌鱼个头更大，尾巴短而素。每条雄鱼的花纹都不一样。' },
  bitterling:{ latin:'Rhodeus ocellatus', size:'5–8 厘米', zone:'中下层', food:'藻类、水生小虫', text:'把卵产在活河蚌的鳃里，小鱼在蚌里长到能游才出来。雄鱼到了繁殖期，身上会泛出玫红和蓝绿。' },
  koi:{ latin:'Cyprinus rubrofuscus', size:'可到 60 厘米以上', zone:'全层', food:'杂食', text:'由鲤鱼选育而来，照看得好能活几十年。认得喂食的人，听见动静就聚过来。眼前这几条还没长足。' },
  gold:{ latin:'Carassius auratus', size:'10–15 厘米', zone:'中上层', food:'杂食', text:'金鱼的老品种，背高身短，尾分两叶。身子圆，游不快，靠胸鳍一下一下稳住自己。' },
  ranchu:{ latin:'Carassius auratus', size:'10–15 厘米', zone:'中下层', food:'杂食', text:'没有背鳍，背像一道拱桥，头上的肉瘤要养两三年才长满。过去养在浅盆里从上往下看。' },
};
/** 这条鱼的全长，厘米 @param {{ L:number }} spec @param {number} growth */
export const lengthOf = (spec, growth) => spec.L*growth*UNIT_M*100;
