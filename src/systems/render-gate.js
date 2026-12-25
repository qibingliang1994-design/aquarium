// @ts-check
/* ================================================================
 * 停渲闸门（纯逻辑，不碰 three / DOM，Node 单测）：暂停或被对话框盖住后，画面输入没变就不再重画。
 * - 快照：把一帧的全部画面输入按固定次序写成一串数字和对象引用，逐项与“上次画完时”的那一串比较。
 *   存原值而不是哈希，不存在撞值漏画。谁来写、写哪些见 scene/frame-inputs.js
 * - 闸门：输入变了就画，并多画几帧收尾——倒影隔帧更新，只画一帧会留下旧倒影
 * 基准在画完之后才记：渲染自己也会改输入（抖动相位、投影矩阵、批处理的间接表），画前记就永远对不上。
 * ================================================================ */

/**
 * 画面该不该定住。covered：满屏对话框盖着，模拟和镜头一起停在原处；还有事没做完（首帧没出、正在换缸、镜头没停稳）时先照常播放，
 * 免得新缸的鱼和粒子没走过一帧就定格，也免得拖动的惯性憋到关闭那一刻才冲出来。still：暂停或 covered，停模拟、停渲。
 * 两者分开返回：声音、暂停按钮和“已暂停”文案只认 paused，不能被对话框带着变
 * @param {{ paused:boolean, dialog:boolean, busy:boolean }} s
 */
export function haltState({ paused, dialog, busy }){
  const covered=dialog && !busy;
  return { covered, still:paused || covered };
}

/** 数值容差（小于 1 的按绝对值，大的按相对值）。阻尼和对焦是指数逼近，还会有 1e-16 级的来回舍入，按逐位相等可能永远停不下来。
 * 显卡只收 float32（约 6e-8），但矩阵先按双精度算完再舍入，残差 6e-8 仍会改末位，按坐标取随机数的沙粒、苔藓就翻掉几千个像素；
 * 所以再收紧两个数量级。停手后对焦缓动最慢，实测 4～5 秒后停渲。比的是上次画完时的值，慢速漂移累计到超差就会重画，不会漏 */
const EPS=1e-9;
/** 输入变化后连续画几帧（倒影两帧一更新，留一帧余量） */
export const SETTLE_FRAMES=3;
/** 静止时隔几帧看一遍场景：没有用户操作的变化（贴图、模型晚到，定时器）最多晚这么久上屏，60 Hz 下约 0.17 秒 */
export const LOOK_EVERY=10;

/** @param {number} a @param {number} b */
const near=(a, b)=>a===b || Math.abs(a-b)<=EPS*Math.max(1, Math.min(Math.abs(a), Math.abs(b))) || (a!==a && b!==b);

/** 输入的写入口。recording 时存成基准，否则与基准比；一旦不同 differs 为真，遍历方可以提前收工 */
export class FrameSnapshot {
  /** @type {number[]} */ nums=[];
  /** @type {unknown[]} */ refs=[];
  n=0; m=0;
  valid=false; recording=false; differs=false;

  /** @param {number} v */
  num(v){
    const i=this.n++;
    if(this.recording) this.nums[i]=v;
    else if(!this.differs && (i>=this.nums.length || !near(v, this.nums[i]))) this.differs=true;
  }
  /** 按对象身份比较（贴图、材质、几何换了一份，内容编号相同也算变） @param {unknown} v */
  ref(v){
    const i=this.m++;
    if(this.recording) this.refs[i]=v;
    else if(!this.differs && (i>=this.refs.length || v!==this.refs[i])) this.differs=true;
  }
  /** 与基准逐项相同？没有基准时为否 @param {(w:FrameSnapshot)=>void} write */
  matches(write){
    if(!this.valid) return false;
    this.n=this.m=0; this.recording=this.differs=false;
    write(this);
    return !this.differs && this.n===this.nums.length && this.m===this.refs.length;
  }
  /** 存成新基准 @param {(w:FrameSnapshot)=>void} write */
  record(write){
    this.n=this.m=0; this.recording=true; this.differs=false;
    write(this);
    this.nums.length=this.n; this.refs.length=this.m;
    this.recording=false; this.valid=true;
  }
  /** 丢掉基准，也放开对场景对象的引用 */
  clear(){ this.valid=false; this.nums.length=this.refs.length=0; }
}

/**
 * 分两级比：镜头级（相机、后期、画布状态）便宜，每帧都比；场景级要走遍场景图，静止时每 LOOK_EVERY 帧比一次，
 * look() 可以要求下一帧就比（用户有操作时）。漏调 look() 只会晚几帧，不会冻住。镜头还在动时不看场景，反正都要画。
 * @param {(w:FrameSnapshot)=>void} writeView 镜头级输入 @param {(w:FrameSnapshot)=>void} writeScene 场景级输入
 */
export function createRenderGate(writeView, writeScene){
  const view=new FrameSnapshot(), scene=new FrameSnapshot();
  let left=0, waited=0, moving=false;
  return {
    /** 这一帧要不要画。要画的话，画完必须调 drawn() */
    due(){
      moving=!view.matches(writeView);
      if(moving){ left=SETTLE_FRAMES-1; return true; }
      if(left<=0 && ++waited<LOOK_EVERY) return false;
      waited=0;
      if(!scene.matches(writeScene)) left=SETTLE_FRAMES;   // 收尾途中又变了：重新数，最后一次变化也画满
      if(left<=0) return false;
      left--;
      return true;
    },
    drawn(){
      view.record(writeView);
      if(moving) scene.valid=false; else scene.record(writeScene);
    },
    look(){ waited=LOOK_EVERY; },
    /** 不经闸门画的帧（正常播放、工具逐帧调用）：基准作废，下次询问从头画 */
    reset(){ if(view.valid){ view.clear(); scene.clear(); left=0; } },
  };
}
