"""鱼的习性量数，只跑模拟不画：python -X utf8 tools/habit.py [cruise|feed] [--scenes classic,ashy] [--sec 60] [--seeds 3] [--n 24]
cruise  平常巡游，逐种报：
  离底   鱼心到底床的高度 ÷ 体高：中位、九成位；贴底 = 低于 1.5 倍体高的时间占比（只有底栖鱼有意义）
  间距   同种最近一条的距离 ÷ 全长：中位、一成位；叠影 = 正面看去身体挡住同伴一半以上的时间占比
  速度   全长每秒：中位、九五位；停 = 慢于 0.15 的时间占比
  转向   水平转角速度（度/秒）九五位；每条每分钟转过 90° 以上的次数；仰俯 = 身轴仰俯角九五位（度）
  摇头   一秒内左摆右摆各 8° 以上就反向，每条每分钟几次：开阔处 / 贴边处（离活动边界半个缸深以内）；贴边 = 在边上的时间占比
  急     转向加速度（度/秒²）九五位，同样分开阔处 / 贴边处。生硬的转向这里最高
  鳍     胸鳍划幅中位；巡游与减速时鳍面张开程度的中位
feed    往缸面撒一撮食，报吃掉几粒、沉底片几片、5 秒和 10 秒剩多少，各种鱼吃了几口、抢食时仰俯角九五位
每个种子换一次撒食位置。数是排查线索，好不好看以录像为准（fishclip.py）"""
import argparse
import sys
from types import SimpleNamespace
from playwright.sync_api import sync_playwright
from driver import Run
from live import browser
from slot import hold

SCENES = 'classic,planted,reef,iwagumi,donha,yururi,ashy,pond,garden'
HEAD = """const d=__dt, S=d.fish.schools, dt=1/60, env=()=>({ pellets:d.feed.pellets, feeder:d.feed }); let t=d.clock.t;
  const step=()=>{ t+=dt; d.feed.update(dt,t); d.fish.update(dt,t,env()); d.feed.sync(); };
  const tilt=(B,o)=>Math.abs(Math.asin(Math.max(-1,Math.min(1,2*(B[o+4]*B[o+5]+B[o+6]*B[o+7])))))*57.3;
  const at=(v,q)=>{ if(!v.length) return 0; v.sort((a,b)=>a-b); return v[Math.min(v.length-1,Math.floor(v.length*q))]; };"""
CRUISE = "([sec,warm])=>{" + HEAD + """
  for(let f=0;f<warm*60;f++) step();
  const R=S.map(()=>({ gap:[], low:0, near:[], hide:0, v:[], still:0, yaw:[], turns:0, tilt:[], flap:[], open:[], brake:[], n:0, shake:[0,0], time:[0,0], jerk:[[],[]] })), was=S.map(s=>({ yaw:s.sim.yaw.slice(), v:new Float32Array(s.spec.count), rate:new Float32Array(s.spec.count), far:new Float32Array(s.spec.count), sign:new Int8Array(s.spec.count), at:new Float32Array(s.spec.count).fill(-9), ang:new Float32Array(s.spec.count) })), sum=S.map(s=>new Float32Array(s.spec.count));
  for(let f=0;f<sec*60;f++){ step(); S.forEach((s,k)=>{ const r=R[k], w=was[k], sim=s.sim, B=s.view.inst, L0=s.spec.L;
    for(let i=0;i<s.spec.count;i++){ const g=sim.growth[i], L=L0*g, p=sim.pos[i], dy=((sim.yaw[i]-w.yaw[i]+9.42478)%6.28319-3.14159); w.yaw[i]=sim.yaw[i];
      // 转过 90°：把同向的转角累加，反向或停下就清零
      const a=sum[k]; a[i]=a[i]*dy<0 || Math.abs(dy)<0.0015 ? 0 : a[i]+dy; if(Math.abs(a[i])>1.571){ r.turns++; a[i]=0; }
      // 摇头：记走向的极值，回摆超过 8° 算一次反向；两次反向隔不到一秒才计数。jerk 用 0.1 秒窗口的角速度差
      const lim=s.view.lim ?? sim.lim, side=Math.min(lim.x-Math.abs(p.x),(lim.z-Math.abs(p.z))*2)<0.45 ? 1 : 0; r.time[side]++; w.ang[i]+=dy; const back=w.ang[i]-w.far[i];
      if(w.sign[i]*back>0 || !w.sign[i]){ w.far[i]=w.ang[i]; w.sign[i]||=Math.sign(back); } else if(Math.abs(back)>0.14){ if(f-w.at[i]<60) r.shake[side]++; w.at[i]=f; w.sign[i]=Math.sign(back); w.far[i]=w.ang[i]; }
      if(f%6===0){ const q=sim.yawRate[i]; r.jerk[side].push(Math.abs(q-w.rate[i])*573); w.rate[i]=q; }
      if(f%6) continue; const o=i*32, v=sim.vel[i].length()/L, h=(p.y-s.view.space.ground(p.x,p.z))/(s.spec.H*g); r.n++;
      r.gap.push(h); if(h<1.5) r.low++; r.v.push(v); if(v<0.15) r.still++; r.yaw.push(Math.abs(dy/dt)*57.3); r.tilt.push(tilt(B,o)); r.flap.push(B[o+13]); (v<w.v[i]-0.05 ? r.brake : r.open).push(B[o+11]); w.v[i]=v;
      let m=9, hid=false; const fx=1-2*(B[o+5]**2+B[o+6]**2); for(let j=0;j<s.spec.count;j++) if(j!==i){ const q=sim.pos[j], e=p.distanceTo(q); if(e<m) m=e; hid ||= Math.abs(p.x-q.x)<L*0.5*Math.max(0.3,Math.abs(fx)) && Math.abs(p.y-q.y)<s.spec.H*0.5; } r.near.push(m/L); if(hid) r.hide++; } }); }
  return S.map((s,k)=>{ const r=R[k], n=r.n||1, x=(v,q,c=2)=>+at(v,q).toFixed(c); return { id:s.spec.id, gap:[x(r.gap,.5),x(r.gap,.9)], low:r.low/n, near:[x(r.near,.5),x(r.near,.1)], hide:r.hide/n, v:[x(r.v,.5),x(r.v,.95)], still:r.still/n, yaw:x(r.yaw,.95,0), shake:r.shake.map((c,j)=>+(c/Math.max(1,r.time[j])*3600).toFixed(1)), side:r.time[1]/(r.time[0]+r.time[1]), jerk:r.jerk.map(v=>x(v,.95,0)), turns:r.turns/s.spec.count/sec*60, tilt:x(r.tilt,.95,0), flap:x(r.flap,.5), open:[x(r.open,.5),x(r.brake,.5)] }; }); }"""
FEED = "([n,seed,x,z,sec])=>{" + HEAD + """ const out={ bites:{}, tilt:{}, left:[] };
  for(let f=0;f<240;f++) step();
  const hug=S.filter(s=>s.spec.hug!=null && s.spec.id!=='mandarin').length; d.feed.drop(x,z,{ n, seed, wafers:hug ? 6 : 0 });
  const all=d.feed.pellets.slice(), last=S.map(s=>Array.from(s.sim.biteT)), pit=S.map(()=>[]);
  for(let f=0;f<sec*60;f++){ step(); S.forEach((s,k)=>{ for(let i=0;i<s.spec.count;i++){ const b=s.sim.biteT[i]; if(b>last[k][i]+1e-6) out.bites[s.spec.id]=(out.bites[s.spec.id]??0)+1; last[k][i]=b; if(f<600) pit[k].push(tilt(s.view.inst,i*32)); } });
    if(f%60===59) out.left.push(all.filter(q=>!q.bottom && !q.eaten).length); }
  S.forEach((s,k)=>{ out.tilt[s.spec.id]=+at(pit[k],.95).toFixed(0); }); out.eaten=all.filter(q=>!q.bottom && q.eaten).length; out.wafer=all.filter(q=>q.bottom && q.eaten).length; return out; }"""


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('mode', nargs='?', default='cruise', choices=['cruise','feed']); ap.add_argument('--scenes', default=SCENES); ap.add_argument('--port', type=int, default=5195)
    ap.add_argument('--sec', type=int, help='量多少秒，巡游缺省 60，吃食 20'); ap.add_argument('--seeds', type=int, default=3); ap.add_argument('--n', type=int, default=24)
    a = ap.parse_args(); hold()
    for scene in a.scenes.split(','):
        r = Run(SimpleNamespace(out='.tmp/check/habit', scene=scene, port=a.port, size='640x360', query={}), ['habit'])
        with sync_playwright() as p:
            b = browser(p, r, hold.index, False); r.open(b)
            if a.mode=='cruise':
                for q in r.ev(CRUISE, [a.sec or 60, 8]):
                    print(f"{scene:8}{q['id']:11}离底 {q['gap'][0]:5} {q['gap'][1]:5} 贴底 {q['low']:4.0%}｜间距 {q['near'][0]:4} {q['near'][1]:4} 叠影 {q['hide']:4.0%}｜速度 {q['v'][0]:4} {q['v'][1]:4} 停 {q['still']:4.0%}｜转向 {q['yaw']:4.0f} 掉头 {q['turns']:4.1f}/分 仰俯 {q['tilt']:3.0f}｜摇头 {q['shake'][0]:5} /{q['shake'][1]:5} 贴边 {q['side']:4.0%} 急 {q['jerk'][0]:4.0f} /{q['jerk'][1]:4.0f}｜划幅 {q['flap']} 张鳍 {q['open'][0]}→{q['open'][1]}", flush=True)
            else:
                R = []
                for k in range(a.seeds): r.ev('()=>__dt.reset()'); R.append(r.ev(FEED, [a.n, 40+k, [0,-.7,.7][k%3], [0,.2,-.2][k%3], a.sec or 20]))
                mean = lambda f: round(sum(map(f,R))/len(R), 1)
                print(f"{scene:8}吃掉 {[x['eaten'] for x in R]}/{a.n} 沉底片 {[x['wafer'] for x in R]} 5秒剩 {[x['left'][4] for x in R]} 10秒剩 {[x['left'][min(9,len(x['left'])-1)] for x in R]}  "+'  '.join(f"{i} {mean(lambda x:x['bites'].get(i,0))} 口 仰俯 {mean(lambda x:x['tilt'][i])}" for i in R[0]['tilt']), flush=True)
            b.close(not r.errors)
        if r.errors: print('\n'.join(dict.fromkeys(r.errors))[:2000])


if __name__=='__main__':
    sys.exit(main())
