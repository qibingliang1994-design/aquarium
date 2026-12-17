"""性能采样前的环境安静守卫：显卡占用、处理器限频与占用、明确的重负载进程。只用标准库与系统自带命令。
单独看一眼：python tools/quiet.py"""
from concurrent.futures import ThreadPoolExecutor
import csv
import ctypes
import json
import re
import statistics
import subprocess
import sys
import time

HEAVY = {'blender.exe','ffmpeg.exe','electron.exe','handbrakecli.exe','unrealeditor.exe','unity.exe'}     # 普通浏览器不在内，靠占用率兜底
GPU_MAX, CPU_MAX = 15, 35                                 # 百分比。本机空闲实测：显卡 1–2，处理器 5–21
DIRTY = 3                                                 # 环境不安静的退出码


def gpu(samples=4, gap=.25):
    """几次读数取中位：桌面合成会有一下一下的尖峰。多显卡看最忙的一块"""
    rows = []
    for i in range(samples):
        if i:
            time.sleep(gap)
        raw = subprocess.check_output(['nvidia-smi','--query-gpu=utilization.gpu,utilization.memory,pstate,temperature.gpu',
                                       '--format=csv,noheader,nounits'],timeout=2).decode()
        rows.append([[v.strip() for v in line.split(',')] for line in raw.strip().splitlines()])
    util, mem = ([max(float(g[i]) for g in row) for row in rows] for i in (0,1))
    return dict(util=statistics.median(util),memory=statistics.median(mem),samples=util,
                pstate=[g[2] for g in rows[-1]],temperature=[float(g[3]) for g in rows[-1]])


def power():
    """当前供电方式下的处理器上限：percent 低于 100 或 MHz 非 0 都是限频"""
    class Status(ctypes.Structure):
        _fields_ = [(k,ctypes.c_ubyte) for k in ('ac','flag','percent','saver')]+[('left',ctypes.c_ulong),('full',ctypes.c_ulong)]
    s = Status()
    line = s.ac if ctypes.windll.kernel32.GetSystemPowerStatus(ctypes.byref(s)) else 255
    out = dict(source={0:'电池',1:'交流电'}.get(line,'未知'))
    for key,name,worst in (('percent','PROCTHROTTLEMAX',min),('mhz','PROCFREQMAX',max)):
        raw = subprocess.check_output(['powercfg.exe','/qh','SCHEME_CURRENT','SUB_PROCESSOR',name],timeout=2)
        ac,dc = [int(v,16) for v in re.findall(rb'0x[\da-fA-F]+',raw)[-2:]]
        out[key] = {0:dc,1:ac}.get(line,worst(ac,dc))
    return out


def cpu(seconds=1.):
    def read():
        t = [ctypes.c_ulonglong() for _ in range(3)]
        if not ctypes.windll.kernel32.GetSystemTimes(*map(ctypes.byref,t)):
            raise OSError('GetSystemTimes 失败')
        return [v.value for v in t]
    a = read()
    time.sleep(seconds)
    idle,kernel,user = (y-x for x,y in zip(a,read()))
    return round(100*(1-idle/(kernel+user)),1)           # 内核时间里已含空闲


def heavy():
    raw = subprocess.check_output(['tasklist.exe','/fo','csv','/nh'],timeout=2).decode('mbcs','replace')
    return sorted({f'{r[0]}（{r[1]}）' for r in csv.reader(raw.splitlines()) if len(r)>1 and r[0].lower() in HEAVY})


def probe():
    jobs = dict(gpu=gpu,power=power,cpu=cpu,heavy=heavy)
    env = {}
    with ThreadPoolExecutor(len(jobs)) as ex:
        for k,f in {k:ex.submit(f) for k,f in jobs.items()}.items():
            try:
                env[k] = f.result()
            except Exception as e:                       # 读不到就说不准，按不安静处理，原因里写明
                env[k] = dict(error=f'{type(e).__name__}: {e}')
    return env


def reasons(env):
    out = [f"{name}读不到：{env[k]['error']}" for k,name in (('gpu','显卡占用'),('power','处理器电源设置'),('cpu','处理器占用'),('heavy','进程表'))
           if isinstance(env[k],dict) and 'error' in env[k]]
    g, p, c, h = env['gpu'], env['power'], env['cpu'], env['heavy']
    if 'error' not in g and max(g['util'],g['memory'])>GPU_MAX:
        out.append(f"显卡忙：核心 {g['util']:.0f}%、显存带宽 {g['memory']:.0f}%（上限 {GPU_MAX}%）")
    if 'error' not in p and p['percent']<100:
        out.append(f"处理器限频 {p['percent']}%（{p['source']}，PROCTHROTTLEMAX 要 100）")
    if 'error' not in p and p['mhz']>0:
        out.append(f"处理器限频 {p['mhz']} MHz（{p['source']}，PROCFREQMAX 要 0）")
    if not isinstance(c,dict) and c>CPU_MAX:
        out.append(f'处理器忙：{c:.0f}%（上限 {CPU_MAX}%）')
    if not isinstance(h,dict) and h:
        out.append('重负载进程在跑：'+'、'.join(h))
    return out


def guard(read=probe):
    """占用类的不安静再看一眼：刚退出的上一轮测试会留一秒余波。限频和进程等不掉，直接报"""
    for last in (False,True):
        env = read()
        why = reasons(env)
        if not why or last or any(not w.startswith(('显卡忙','处理器忙')) for w in why):
            return dict(env,quiet=not why,reasons=why)


def verdict(before, after, bypass, complete):
    """→ (envCheck, eligible)。显式绕过，或前后任一次不安静，都不能用于门禁"""
    quiet = before['quiet'] and after['quiet']
    return dict(before=before,after=after,quiet=quiet,bypassed=bypass), bool(complete and quiet and not bypass)


if __name__=='__main__':
    e = guard()
    print(json.dumps(e,ensure_ascii=False,indent=1))
    sys.exit(0 if e['quiet'] else DIRTY)
