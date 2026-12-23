/* 环境声：全部由代码合成，没有录音素材
 * 水声是几百个小气泡叠起来的：气泡越小音越高、收得越快（Minnaert 共振，阻尼取 van den Doel 2005 的拟合），破裂前音高略微上扬。
 * 一段十几秒的双声道先算好再循环播放，平时几乎不占处理器。默认关，开关和音量存在本机 */
const TAU = Math.PI*2;
const rng = seed => () => { seed = seed+0x6D2B79F5|0; let t = Math.imul(seed^seed>>>15, 1|seed); t = t+Math.imul(t^t>>>7, 61|t)^t; return ((t^t>>>14)>>>0)/4294967296; };

/** 往一段声道里加一个气泡，超出末尾的部分绕回开头，循环处听不出接缝
 * @param {Float32Array[]} out 左右声道 @param {number} sr @param {number} at 秒 @param {number} mm 半径（毫米） @param {number} gain @param {number} pan -1 左 … 1 右 @param {number} rise 音高上扬的程度，0–0.1 */
export function bubble(out, sr, at, mm, gain, pan, rise){
  const r = mm/1000, f = 3/r, damp = 0.13/r+0.0072*r**-1.5, n = Math.ceil(5.5/damp*sr), N = out[0].length, l = Math.cos((pan+1)*Math.PI/4)*gain, q = Math.sin((pan+1)*Math.PI/4)*gain, sweep = rise*damp; let ph = 0;
  for(let k=0, i=Math.floor(at*sr);k<n;k++, i++){
    const t = k/sr, v = Math.sin(ph)*Math.exp(-damp*t)*Math.min(1, k/24); ph += TAU*f*(1+sweep*t)/sr;
    out[0][i%N] += v*l; out[1][i%N] += v*q;
  }
}

/** 一段可循环的水声
 * @param {{ sr:number, sec:number, seed:number, air:boolean, wild?:boolean, flow?:boolean }} o air：缸里有气石，气泡更密、声音更亮；wild：池塘边，风吹草叶加偶尔一滴水；flow：河边，石头间哗哗的流水，几处轻重不一地咕噜 @returns {Float32Array[]} */
export function waterLoop({ sr, sec, seed, air, wild=false, flow=false }){
  const N = Math.round(sr*sec), out = [new Float32Array(N), new Float32Array(N)], r = rng(seed);
  // 滤水口的水流：两声道互不相关的低频噪声，首尾交叠成环
  const lap = Math.round(sr*0.8);
  for(const ch of out){
    let a = 0, b = 0; const raw = new Float32Array(N+lap); for(let i=0;i<raw.length;i++){ const n = r()*2-1; if(wild){ a += (n-a)*0.24; b += (a-b)*0.022; const t = i/sr; raw[i] = (a-b)*(0.55+0.30*Math.sin(TAU*t/sec*2+seed)+0.15*Math.sin(TAU*t/sec*5+seed*2)); } else { a += (n-a)*0.045; b += (a-b)*0.06; raw[i] = b; } }
    let e = 0; for(const v of raw) e += v*v; const g = (wild ? 0.012 : 0.03)/Math.sqrt(e/raw.length);
    for(let i=0;i<N;i++) ch[i] = raw[i]*g; for(let i=0;i<lap;i++){ const w = i/lap; ch[i] = (raw[i]*Math.sqrt(w)+raw[N+i]*Math.sqrt(1-w))*g; }
  }
  // 出水口的细泡：一阵密一阵疏
  const side = r()<0.5 ? -0.45 : 0.45, count = Math.round(sec*(wild ? 0.5 : air ? 46 : 15));
  for(let k=0;k<count;k++){
    let at = r()*sec; if(r()<0.6) at = (Math.floor(at/1.7)+0.5+(r()+r()+r()-1.5)*0.35)*1.7; at = ((at%sec)+sec)%sec;
    const mm = air ? 1.1+2.2*r()**1.6 : 1.6+3.4*r()**1.3; bubble(out, sr, at, mm, (0.006+0.020*r()**3)*(mm/2.2)**0.8, side+(r()-0.5)*0.5, 0.02+0.08*r());
  }
  // 流水：大半是看不见的小气泡密密地连成一片，几处石头后面各有自己的轻重节奏，低处垫一层闷的水声
  if(flow){
    const NOOK = Array.from({ length:6 }, ()=>({ pan:r()*1.6-0.8, mm:2.0+3.6*r(), beat:2+Math.floor(r()*5), ph:r()*TAU })), n = Math.round(sec*150);
    for(let k=0;k<n;k++){ const o = NOOK[Math.floor(r()*NOOK.length)], at = r()*sec, swell = 0.55+0.45*Math.sin(TAU*at/sec*o.beat+o.ph), mm = Math.max(0.9, o.mm*(0.45+0.9*r()**1.4)); bubble(out, sr, at, mm, 0.0085*swell*(0.35+r()**2)*(mm/3)**0.7, Math.max(-1, Math.min(1, o.pan+(r()-0.5)*0.3)), 0.03+0.07*r()); }
    for(const ch of out){ let a = 0; const raw = new Float32Array(N+lap); for(let i=0;i<raw.length;i++){ a += (r()*2-1-a)*0.055; raw[i] = a*(0.85+0.15*Math.sin(TAU*i/N*3+seed)); } let e = 0; for(const v of raw) e += v*v; const g = 0.016/Math.sqrt(e/raw.length); for(let i=0;i<N;i++) ch[i] += (i<lap ? raw[i]*Math.sqrt(i/lap)+raw[N+i]*Math.sqrt(1-i/lap) : raw[i])*g; }
  }
  return out;
}

/** 吃食：吸水的一小声“啧”，由两三个小气泡和一点短噪声组成 @param {number} sr @param {number} seed */
export function sipClip(sr, seed){
  const N = Math.round(sr*0.14), out = [new Float32Array(N), new Float32Array(N)], r = rng(seed); let b = 0;
  for(let i=0;i<sr*0.03;i++){ b += (r()*2-1-b)*0.35; const v = b*0.05*Math.sin(Math.PI*i/(sr*0.03)); out[0][i] += v; out[1][i] += v; }
  for(let k=0;k<3;k++) bubble(out, sr, 0.012+0.03*k*r(), 1.3+1.5*r(), 0.05*(1-0.25*k), 0, 0.1);
  for(const ch of out) for(let i=0;i<N;i++) ch[i] *= Math.min(1, (N-i)/(sr*0.02));
  return out;
}
/** 指节敲玻璃：厚玻璃连着水，闷而短，带一点硬的起音 @param {number} sr @param {number} seed */
export function knockClip(sr, seed){
  const N = Math.round(sr*0.32), out = [new Float32Array(N), new Float32Array(N)], r = rng(seed), MODES = [[118,24,0.55],[247,34,0.32],[431,55,0.16],[1180,130,0.06]];
  for(const [f,d,g] of MODES){ const w = f*(0.97+0.06*r()); for(let i=0;i<N;i++){ const t = i/sr, v = Math.sin(TAU*w*t)*Math.exp(-d*t)*g*Math.min(1, i/20); out[0][i] += v; out[1][i] += v; } }
  for(let i=0;i<sr*0.004;i++){ const v = (r()*2-1)*0.12*(1-i/(sr*0.004)); out[0][i] += v; out[1][i] += v; }
  return out;
}

/** 鱼食落到水面：两三滴轻轻的“嗒” @param {number} sr @param {number} seed */
export function plopClip(sr, seed){
  const N = Math.round(sr*0.3), out = [new Float32Array(N), new Float32Array(N)], r = rng(seed);
  for(let k=0;k<4;k++) bubble(out, sr, 0.004+0.055*k*r(), 1.8+1.6*r(), 0.045*(1-0.2*k), (r()-0.5)*0.4, 0.1);
  for(const ch of out) for(let i=0;i<N;i++) ch[i] *= Math.min(1, (N-i)/(sr*0.03));
  return out;
}

/** 手掌轻拍水面：先是一声闷的“啪”，跟着一串带起来的气泡 @param {number} sr @param {number} seed */
export function slapClip(sr, seed){
  const N = Math.round(sr*0.55), out = [new Float32Array(N), new Float32Array(N)], r = rng(seed); let a = 0;
  for(let i=0;i<sr*0.09;i++){ a += (r()*2-1-a)*0.16; const t = i/sr, v = a*0.55*Math.min(1, i/30)*Math.exp(-t*46); out[0][i] += v; out[1][i] += v; }
  for(let k=0;k<9;k++) bubble(out, sr, 0.02+0.16*r(), 2.0+4.2*r(), 0.075*(1-0.07*k), (r()-0.5)*0.5, 0.08);
  for(const ch of out) for(let i=0;i<N;i++) ch[i] *= Math.min(1, (N-i)/(sr*0.04));
  return out;
}
/** @param {{ air:boolean, wild?:boolean, flow?:boolean, seed:number, HX:number }} o HX：缸长的一半，定左右声像用 */
export function createSound({ air, wild=false, flow=false, seed, HX }){
  let ctx = /** @type {AudioContext|null} */ (null), master = /** @type {any} */ (null), on = false, volume = 0.6, water = /** @type {any} */ (null), last = -1; const clips = { sip:/** @type {AudioBuffer[]} */ ([]), knock:/** @type {AudioBuffer[]} */ ([]), plop:/** @type {AudioBuffer[]} */ ([]), slap:/** @type {AudioBuffer[]} */ ([]) };
  const buffer = pair => { const c = /** @type {AudioContext} */ (ctx), b = c.createBuffer(2, pair[0].length, c.sampleRate); pair.forEach((d,i)=>b.copyToChannel(d, i)); return b; };
  function open(){
    if(ctx) return; ctx = new AudioContext({ latencyHint:'playback' }); const sr = ctx.sampleRate; master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    water = ctx.createBufferSource(); water.buffer = buffer(waterLoop({ sr, sec:14, seed, air, wild, flow })); water.loop = true; water.connect(master); water.start();
    clips.sip = [1,2,3,4,5].map(k=>buffer(sipClip(sr, seed+k))); clips.knock = [1,2,3].map(k=>buffer(knockClip(sr, seed+k))); clips.plop = [1,2,3].map(k=>buffer(plopClip(sr, seed+k))); if(wild) clips.slap = [1,2,3].map(k=>buffer(slapClip(sr, seed+k)));
  }
  const fade = () => { if(!ctx) return; const g = master.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(on ? volume : 0, t+0.5); };
  /** @param {AudioBuffer[]} list @param {number} x 缸里的横坐标 @param {number} gain */
  function play(list, x, gain){
    if(!on || !ctx || ctx.state!=='running') return; const s = ctx.createBufferSource(), g = ctx.createGain(), p = ctx.createStereoPanner();
    s.buffer = list[Math.floor(Math.random()*list.length)]; s.playbackRate.value = 0.9+Math.random()*0.25; g.gain.value = gain*(0.75+Math.random()*0.5); p.pan.value = Math.max(-0.8, Math.min(0.8, x/HX*0.7)); s.connect(g).connect(p).connect(master); s.start();
  }
  return {
    get on(){ return on; }, get volume(){ return volume; }, get state(){ return ctx?.state ?? 'closed'; },
    /** 开、关。浏览器要求先有一次点击才肯出声，没点过时等下一次点击再响 @param {boolean} v @param {number} [vol] */
    set(v, vol=volume){ on = v; volume = vol; if(on) open(); fade(); if(!ctx) return; if(on) ctx.resume().catch(()=>{}); else setTimeout(()=>{ if(!on) ctx?.suspend().catch(()=>{}); }, 700); },
    resume(){ if(on && ctx?.state==='suspended') ctx.resume().catch(()=>{}); },
    /** 鱼吃到一口。抢食时一帧好几口，隔 70 毫秒才出下一声 @param {number} x */
    sip(x){ const t = ctx?.currentTime ?? 0; if(t-last<0.07) return; last = t; play(clips.sip, x, 0.8); },
    knock(x){ play(clips.knock, x, 1); }, plop(x){ play(clips.plop, x, 0.9); }, slap(x){ play(clips.slap, x, 1); },
  };
}
