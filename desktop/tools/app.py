"""查装好的桌面版：python -X utf8 tools/app.py check|soak [--exe 路径]
  check               开、换缸、全屏、关、再开：记得住缸、窗口和灯光，两种金鱼用上实拍动作，每口缸都出得了画面。约 2 分钟
  soak --hours 4      一直开着，每分钟记一次内存、显存、温度、功率、帧时。--switch 5 改成每 5 分钟换一口缸，--busy 边放边用：开着声音（静音播放），每分钟撒食、敲玻璃、逗鱼、认鱼各一次
用临时的存档目录，不碰平时用的存档。结果写 .tmp/app/。涨没涨看开头稳定后与结尾各一段的中位数，以及全程的斜率"""
import argparse, csv, json, os, shutil, statistics, subprocess, sys, time, urllib.request
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import Error as Lost, sync_playwright

ROOT = Path(__file__).resolve().parents[2]; OUT = ROOT/'.tmp/app'; PORT = 9377
HOME = Path(os.environ.get('AQ_INSTALL', 'D:/Program Files/Aquarium'))
TANKS = ['classic', 'planted', 'reef', 'iwagumi', 'donha', 'yururi', 'ashy', 'pond', 'garden', 'lotus', 'river', 'stream', 'outdoor']
PLAY = '''async()=>{
  const p = __dt.ui.play, nap = ms => new Promise(r=>setTimeout(r,ms)), w = innerWidth, h = innerHeight, dom = __dt.renderer.domElement; if(!p.sound.on) p.listen(true);
  [...document.querySelectorAll('button')].find(b=>b.textContent==='喂食').click(); await nap(6000);
  p.click(w/2,h/2); await nap(80); p.click(w/2,h/2); const fear = p.fear; await nap(3000);
  p.tease(true); for(let i=0;i<60;i++){ dom.dispatchEvent(new PointerEvent('pointermove',{ clientX:w*(0.5+0.15*Math.sin(i/9)), clientY:h*(0.5+0.08*Math.cos(i/7)), bubbles:true })); await nap(50); } p.tease(false);
  let card = false; for(const s of __dt.fish.schools) for(const q of s.pos){ const a = card ? null : p.project(q); if(a){ p.click(a[0],a[1]); card = !!p.card?.open; } } await nap(1500); p.hide();
  return { sound:p.sound.on, fear, card };
}'''


class App:
    def __init__(s, exe, data, p, args=()):
        env = {k:v for k, v in os.environ.items() if k!='ELECTRON_RUN_AS_NODE'}
        s.proc = subprocess.Popen([str(exe), f'--user-data-dir={data}', f'--remote-debugging-port={PORT}', *args], env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        for _ in range(120):
            try: urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json/version', timeout=1); break
            except OSError:
                if s.proc.poll() is not None: raise SystemExit(f'程序启动即退出（{s.proc.returncode}）')
                time.sleep(.25)
        s.b = p.chromium.connect_over_cdp(f'http://127.0.0.1:{PORT}')
        for _ in range(80):
            if s.b.contexts and s.b.contexts[0].pages: break
            time.sleep(.25)
        s.pg = s.b.contexts[0].pages[0]; s.log = []
        s.pg.on('console', lambda m: m.type in ('error', 'warning') and s.log.append(m.text)); s.pg.on('pageerror', lambda e: s.log.append(str(e)))
        s.ready()

    def ready(s):
        s.pg.wait_for_function('()=>window.__dtReady||window.__dtError', timeout=120000)
        if e := s.pg.evaluate('()=>window.__dtError ?? null'): s.proc.terminate(); raise SystemExit(f'页面出错：{s.pg.url}　{e}')

    def go(s, tank): s.pg.evaluate('t=>{const u=new URL(location.href);u.searchParams.set("scene",t);setTimeout(()=>location.assign(u),50)}', tank); s.pg.wait_for_url(f'**scene={tank}*'); s.ready()

    def close(s):
        try: s.pg.evaluate('()=>window.close()')
        except Exception: pass                                                    # 窗口先关了，连接随之断开
        s.proc.wait(30)


def press(pid, key):
    """给自己开的窗口发一个真按键。网页调试口发的键不经过外壳，测不到 F11。窗口没到前面就不发"""
    ps = f"$s=New-Object -ComObject WScript.Shell; if($s.AppActivate({pid})){{ Start-Sleep -Milliseconds 400; $s.SendKeys('{key}') }} else {{ exit 3 }}"
    if subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-Command', ps]).returncode: print('窗口没能切到前面，按键没发出去')


def check(a):
    data = OUT/'profile'; shutil.rmtree(data, ignore_errors=True); data.mkdir(parents=True); bad = []
    def want(name, ok, note=''): print(f"{'过' if ok else '没过'}　{name}{'　'+str(note) if note else ''}", flush=True); ok or bad.append(name)
    with sync_playwright() as p:
        x = App(a.exe, data, p); want('第一次打开是经典混养', x.pg.evaluate('()=>__dt.def?.id ?? null') in ('classic', None), x.pg.url)
        got = []; x.pg.on('response', lambda r: 'motion.bin' in r.url and got.append((r.url.rsplit('/', 1)[1], r.status))); x.go('garden')
        want('两种金鱼的实拍动作都读到了', sorted(got)==[('ranchu-motion.bin', 200), ('ryukin-motion.bin', 200)], got)
        want('动作与网格对得上', not any('实拍动作' in m for m in x.log), [m for m in x.log if '实拍动作' in m])
        x.pg.evaluate("()=>{const k='aquarium.desktop.v1',d=JSON.parse(localStorage.getItem(k)??'{}');localStorage.setItem(k,JSON.stringify({...d,probe:7}))}")
        press(x.proc.pid, '{F11}'); time.sleep(2); full = x.pg.evaluate('()=>[innerWidth,innerHeight,screen.width,screen.height]'); want('F11 进全屏', full[:2]==full[2:], full)
        x.pg.screenshot(path=str(OUT/'garden.png')); x.close(); state = json.loads((data/'window.json').read_text('utf8')); want('关掉时记下状态', state['scene']=='garden' and state['full'], state)
        x = App(a.exe, data, p); want('再打开直接是上次的缸', 'scene=garden' in x.pg.url, x.pg.url); time.sleep(1); full = x.pg.evaluate('()=>[innerWidth,innerHeight,screen.width,screen.height]'); want('还是全屏', full[:2]==full[2:], full)
        want('页面存档还在', x.pg.evaluate("()=>JSON.parse(localStorage.getItem('aquarium.desktop.v1')).probe")==7)
        two = subprocess.run([str(a.exe), f'--user-data-dir={data}'], timeout=30, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL); want('再点图标不会开第二个窗口', two.returncode==0 and x.proc.poll() is None)
        x.close(); (data/'window.json').write_text(json.dumps({**state, 'full':False, 'max':True}), 'utf8'); x = App(a.exe, data, p); time.sleep(1)
        fill = x.pg.evaluate('()=>{const r=__dt.renderer.domElement.getBoundingClientRect();return [r.width,r.height,innerWidth,innerHeight]}'); want('上次最大化，打开就铺满窗口', fill[:2]==fill[2:], fill)
        black = []
        for tank in TANKS:                                                         # 打包后的安全策略比开发服务严，每口缸都要真打开、真出画面
            x.go(tank); x.pg.wait_for_function("()=>document.getElementById('msg').classList.contains('done')", timeout=30000); time.sleep(1); shot = OUT/f'open-{tank}.png'; x.pg.screenshot(path=str(shot))
            if (spread := np.asarray(Image.open(shot).convert('L').resize((192, 108))).std())<12: black.append((tank, round(float(spread), 1)))
        want(f'{len(TANKS)} 口缸都打得开、有画面', not black, black)
        want('没有报错', not [m for m in x.log if 'powerPreference' not in m], x.log[:3]); x.close()
    print('全部通过' if not bad else f"没过 {len(bad)} 项：{'、'.join(bad)}"); return bool(bad)


def tree(pid):
    """进程树的专用内存（MB）和专用显存（MB）"""
    ps = f"""$ids=@({pid}); do {{ $n=$ids.Count; $ids=@($ids + (Get-CimInstance Win32_Process | Where-Object {{ $ids -contains $_.ParentProcessId }}).ProcessId | Where-Object {{ $_ }} | Select-Object -Unique) }} while($ids.Count -gt $n)
$m=(Get-Process -Id $ids -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum
$g=0; (Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory) | ForEach-Object {{ if($_.Name -match '^pid_(\\d+)_' -and $ids -contains [int]$Matches[1]){{ $g+=$_.DedicatedUsage }} }}
"$m $g $($ids.Count)" """
    r = subprocess.run(['powershell', '-NoProfile', '-NonInteractive', '-Command', ps], capture_output=True, text=True, errors='replace').stdout.split()
    return int(r[0])/2**20, int(r[1])/2**20, int(r[2])


def ends(rows, k, switch, warm):
    """→ (开头, 结尾, 稳定后的全部读数)。换缸时各缸占用本来就不同，只拿同一口缸的头一次和最后一次比"""
    y = [r[k] for r in rows if r[0]>=warm]
    if not switch: q = max(3, len(y)//6); return statistics.median(y[:q]), statistics.median(y[-q:]), y
    by = {}
    for r in rows: by.setdefault(r[1], []).append(r[k])
    pairs = [(v[0], v[-1]) for v in by.values() if len(v)>1]
    if not pairs: raise SystemExit('每口缸都只轮到一次，比不出涨没涨，--hours 加长些')
    return statistics.mean(p[0] for p in pairs), statistics.mean(p[1] for p in pairs), y


def soak(a):
    data = OUT/'soak-profile'; shutil.rmtree(data, ignore_errors=True); data.mkdir(parents=True); f = OUT/(a.name+'.csv'); rows = []; t0 = time.time(); n = 0
    head = ['minutes', 'tank', 'private_mb', 'vram_mb', 'js_mb', 'gpu_c', 'gpu_w', 'gpu_mhz', 'gpu_pct', 'frame_ms', 'p95_ms']
    with sync_playwright() as p, open(f, 'w', newline='', encoding='utf8') as h:
        w = csv.writer(h); w.writerow(head); x = App(a.exe, data, p, ['--mute-audio'] if a.busy else []); x.go(a.tank); tank = a.tank; swap = time.time(); played = []; cut = ''
        label = lambda: x.pg.evaluate("()=>{document.title='正在长开测试，请不要操作或关闭'}"); label()
        while time.time()-t0<a.hours*3600:
            try:
                time.sleep(max(1, 60-(time.time()-t0)%60))
                if a.switch and time.time()-swap>=a.switch*60: n += 1; tank = TANKS[n%len(TANKS)]; x.go(tank); label(); swap = time.time(); time.sleep(20)
                if a.busy: played.append(x.pg.evaluate(PLAY))
                t = x.pg.evaluate('async()=>{const t=[];let l=performance.now();for(let i=0;i<240;i++){await new Promise(requestAnimationFrame);const n=performance.now();t.push(n-l);l=n}t.sort((a,b)=>a-b);return [t[120],t[228],performance.memory.usedJSHeapSize/2**20]}')
                g = subprocess.run(['nvidia-smi', '--query-gpu=temperature.gpu,power.draw,clocks.gr,utilization.gpu', '--format=csv,noheader,nounits'], capture_output=True, text=True).stdout.split(','); mem = tree(x.proc.pid)
                row = [round((time.time()-t0)/60, 1), tank, round(mem[0]), round(mem[1]), round(t[2]), *[float(v) for v in g], round(t[0], 2), round(t[1], 2)]; rows.append(row); w.writerow(row); h.flush()
            except Lost as e: cut = str(e).splitlines()[0]; print(f'第 {(time.time()-t0)/60:.0f} 分钟窗口被关掉或换了页，按已有数据算：{cut}'); break
        try: x.close()
        except (subprocess.TimeoutExpired, Lost): x.proc.terminate()                # 只收自己开的这个
    lines = []
    for k, name, most in ((2, '内存', 1.05), (3, '显存', 1.05), (4, 'JS 堆', 1.25)):
        a0, a1, y = ends(rows, k, bool(a.switch), min(15, a.hours*60/4))
        lines.append(f"{'过' if a1<=a0*most+20 else '没过'}　{name}：开头 {a0:.0f} MB，结尾 {a1:.0f} MB，最高 {max(y):.0f} MB")
    lines.append(f"温度最高 {max(r[5] for r in rows):.0f} ℃，功率中位 {statistics.median(r[6] for r in rows):.0f} W，帧时中位 {statistics.median(r[9] for r in rows):.1f} ms，P95 中位 {statistics.median(r[10] for r in rows):.1f} ms，报错 {len([m for m in x.log if 'powerPreference' not in m])} 条")
    if a.busy: lines.append(f"互动 {len(played)} 轮：声音开着 {sum(q['sound'] for q in played)}，敲玻璃受惊 {sum(q['fear']>0 for q in played)}，认鱼出卡 {sum(q['card'] for q in played)}")
    print('\n'.join(lines)); (OUT/(a.name+'.txt')).write_text('\n'.join(lines), 'utf8'); return bool(cut) or any(l.startswith('没过') for l in lines)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter); ap.add_argument('what', choices=('check', 'soak')); ap.add_argument('--exe', type=Path, default=HOME/'Aquarium.exe')
    ap.add_argument('--hours', type=float, default=4); ap.add_argument('--switch', type=float, default=0, help='每几分钟换一口缸'); ap.add_argument('--busy', action='store_true', help='边放边用声音和互动'); ap.add_argument('--tank', default='reef', choices=TANKS); ap.add_argument('--name', default='soak')
    a = ap.parse_args(); OUT.mkdir(parents=True, exist_ok=True)
    if not a.exe.exists(): ap.error(f'没有 {a.exe}，先运行 npm run install:local')
    return (check if a.what=='check' else soak)(a)


if __name__=='__main__': sys.exit(main())
