"""正式帧循环和受控测量分开；仅全机位 4K 正式循环可用于门禁。自动独占显卡槽，等别的取图、验收都停下才开测。
开测前先看环境安不安静（quiet.py），不安静就立刻退出（退出码 3）；--allow-dirty-env 硬跑，结果标记为不可用于门禁。
平时只看正式循环：--modes official（约省三分之二时间）；查原因再加 manual（CPU 提交、在途队列）与 gpu（时间戳）。
--ablate 找时间花在哪：每个机位逐个跳过渲染环节、逐类藏物件，打印显卡时间少了多少；只打印，不出门禁结果。"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from pathlib import Path
import re
import statistics
import subprocess
import sys
import math
from playwright.sync_api import sync_playwright
from driver import Browser, Run, parser, write, fingerprint
from slot import hold
import quiet

OFFICIAL = """n=>new Promise(resolve=>{
  const d=__dt, render=d.pipe.render, t=[];
  d.pipe.render=function(...args){
    render.apply(this,args);
    t.push(performance.now());
    if(t.length===n+1){
      d.pipe.render=render;
      resolve(t.slice(1).map((v,i)=>v-t[i]));
    }
  };
})"""

CONTROL = """async ([n,serial])=>{
  const d=__dt,q=d.renderer.backend.device.queue,interval=[],submit=[],pending=[];
  await q.onSubmittedWorkDone();
  // 先填满在途队列的两个前置槽，计时窗口内每个间隔均等待一帧。
  if(!serial) for(let i=0;i<2;i++){d.frame(1/60);pending.push(q.onSubmittedWorkDone())}
  let last=performance.now();
  for(let i=0;i<n;i++){
    const start=performance.now();
    d.frame(1/60);
    submit.push(performance.now()-start);
    pending.push(q.onSubmittedWorkDone());
    if(serial||pending.length===3) await pending.shift();
    const end=performance.now();interval.push(end-last);last=end;
  }
  const tail=performance.now();await Promise.all(pending);
  return {interval,submit,drain:performance.now()-tail};
}"""


def clocks():
    result = dict(utc=datetime.now(timezone.utc).isoformat())
    for key,cmd in [('gpuMHz','nvidia-smi --query-gpu=name,clocks.current.graphics,clocks.current.memory --format=csv,noheader,nounits'),
                    ('cpuLimitAC_DC_percent','powercfg.exe /qh SCHEME_CURRENT SUB_PROCESSOR PROCTHROTTLEMAX'),
                    ('cpuLimitAC_DC_MHz','powercfg.exe /qh SCHEME_CURRENT SUB_PROCESSOR PROCFREQMAX')]:
        try:
            raw = subprocess.check_output(cmd.split(), timeout=8)
            if key=='gpuMHz':
                result[key] = raw.decode().strip().splitlines()
            else:
                result[key] = [int(v,16) for v in re.findall(rb'0x[\da-fA-F]+',raw)[-2:]]
        except (OSError,subprocess.SubprocessError) as e:
            result[key] = dict(error=str(e))
    return result


def metrics(t):
    m = statistics.median(t)
    p = sorted(t)[math.ceil(.95*len(t))-1]
    return dict(n=len(t),median=m,p95=p,gate43=m<10,gate34=m<=12 and p<=16.6,ms=t)


def texture_bytes(fmt, width, height, levels):
    """按 GPU 实际格式和已分配的各级 mip 计算，不含驱动私有的堆对齐开销。"""
    if fmt in ('bc5-rg-unorm', 'bc7-rgba-unorm', 'bc7-rgba-unorm-srgb'):
        block, size = 4, 16
    elif fmt in ('rgba8unorm', 'rgba8unorm-srgb'):
        block, size = 1, 4
    else:
        raise ValueError(f'未计量的鱼贴图格式 {fmt}')
    def blocks(n):
        return (max(n, 1)+block-1)//block
    return size*sum(blocks(width>>m)*blocks(height>>m) for m in range(levels))


def fish_perf(r, n):
    """F6.1 用正式循环跑鱼类规格 4.1 的八个特写。只固定被拍个体，保留同伴与模拟。"""
    textures = r.ev("""()=>{
      const d=__dt, seen=new Set(), out=[];
      for(const a of d.fishes) for(const k of ['alb','nor','orm']){
        const t=d.renderer.backend.get(a[k]).texture;
        if(seen.has(t)) continue;
        seen.add(t);
        out.push({asset:a.name, map:k, format:t.format, width:t.width, height:t.height, levels:t.mipLevelCount});
      }
      return out;
    }""")
    for t in textures:
        t['bytes'] = texture_bytes(t['format'], t['width'], t['height'], t['levels'])
    total = sum(t['bytes'] for t in textures)
    geometry = r.ev('''()=>{
      const seen = new Set(); let bytes = 0;
      for(const {geometry:g} of __dt.fish.meshes) for(const b of [g.index,...Object.values(g.attributes)]){
        if(!b || seen.has(b)) continue;
        seen.add(b); bytes += b.array.byteLength;
      }
      return bytes;
    }''')
    views = {}
    for spec in r.ev('__dt.fishIds()'):
        for kind in ('side','front','backlit','glass','mouth','belly','top','tail'):
            name = spec['id']+'/'+kind
            pose = r.ev('([id,k])=>__dt.fishShot(k,id,{solo:false})', [spec['id'],kind])
            r.ev(OFFICIAL,60)
            if math.dist(r.ev('__dt.camera.position.toArray()'),pose['pos'])>1e-5:
                raise RuntimeError(f'{name} 预热后机位漂移')
            views[name] = dict(pose=pose, **metrics(r.ev(OFFICIAL,n)))
    r.ev('__dt.pin(null)')
    if not views or not textures:
        raise RuntimeError('没有取得鱼特写或鱼贴图')
    return dict(views=views, textures=textures, bytes=total, geometryBytes=geometry, residentBytes=total+geometry,
                passed=total+geometry<=300_000_000 and all(v['gate34'] for v in views.values()))


PASSES = ('shadow','water','gi','gbuffer','forward','light','ssgi','volume','composite','interface','taa','dof','bloom','output')

ABLATE = """async n=>{const a=[];await __dt.step(12);await __dt.gpuTime();
  for(let i=0;i<n;i++){__dt.frame(1/60);const t=await __dt.gpuTime();a.push(t.render+t.compute)}return a}"""


def ablate(r, cams, n):
    """显卡时间戳之差。各环节有重叠，相加不等于总数；0.2 ms 以内当噪声。"""
    go = lambda: statistics.median(r.ev(ABLATE,n))
    r.ev("""()=>{const o=window.__kinds={};__dt.scene.traverse(m=>{if(m.isMesh&&m.visible)(o[m.name||m.type]??=[]).push(m)})}""")
    for cam in cams:
        r.pose(cam); r.ev('__dt.step(60)'); base = go(); rows = []
        for s in PASSES:
            label = '去掉缸内折射像' if s=='gbuffer' else '跳过 '+s
            r.ev(f"__dt.pipe.skip.add('{s}')"); rows.append((base-go(),label)); r.ev(f"__dt.pipe.skip.delete('{s}')")
        for k in r.ev('Object.keys(__kinds)'):
            tris = r.ev("k=>{let t=0;for(const m of __kinds[k]){t+=(m.drawn?m.drawn.reduce((s,p)=>s+p.count*p.n,0):(m.geometry.index?.count??m.geometry.attributes.position.count)*(m.count??1))/3;m.visible=false}return t}",k)
            rows.append((base-go(),f'藏 {k}　{tris/1000:.0f}k 三角形')); r.ev('k=>{for(const m of __kinds[k])m.visible=true}',k)
        print(f'{cam}　显卡 {base:.2f} ms，复测 {go():.2f}'); [print(f'  {d:6.2f}  {w}') for d,w in sorted(rows,reverse=True) if d>0.15]


def main():
    ap = parser('3840x2160')
    ap.add_argument('--n',type=int,default=240)
    ap.add_argument('--cams')
    ap.add_argument('--fish',action='store_true',help='追加 F6.1，逐种计时八个特写并统计实际鱼贴图容量')
    ap.add_argument('--modes',default='official,manual,gpu')
    ap.add_argument('--ablate',action='store_true',help='逐个环节、逐类物件去掉，看各占多少显卡时间')
    ap.add_argument('--allow-dirty-env',action='store_true',help='环境不安静也跑，结果不能用于门禁')
    a = ap.parse_args()
    if a.n<1:
        ap.error('--n 必须为正')
    # 兼容旧入口的输出.json，主证据始终独立，拒绝覆盖。
    report = Path(a.out) if a.out.endswith('.json') else None
    if report:
        if report.exists():
            ap.error('输出已存在，请换用新文件名')
        a.out = str(report.with_suffix(''))
    modes = a.modes.split(',')
    if modes[0]!='official' or set(modes)-{'official','manual','gpu'}:
        ap.error('--modes 以 official 打头，可加 manual、gpu')
    hold(every=True)
    env = quiet.guard()
    if not env['quiet']:
        print('环境不安静，'+('照跑，结果不能用于门禁' if a.allow_dirty_env else '没有开测')+'：'+'；'.join(env['reasons']),file=sys.stderr,flush=True)
        if not a.allow_dirty_env:
            return quiet.DIRTY
    r = Run(a,modes)
    all_cams = [c for c in r.cams if c.startswith('cam_')]
    cams = a.cams.split(',') if a.cams else all_cams
    if set(cams)-set(all_cams) or len(cams)!=len(set(cams)):
        ap.error('机位须来自场景机位表且不重复')
    if a.ablate:
        with sync_playwright() as p:
            b = Browser(p,r.w,r.h,'perf',['--disable-gpu-vsync','--disable-frame-rate-limit'])
            r.open(b,'gpu'); ablate(r,cams,40); b.close()
        return
    results = dict(envCheck=dict(before=env,quiet=False,bypassed=a.allow_dirty_env),eligible=False,before=clocks(),during={},data={},size=a.size,order=cams)
    path = r.out/'perf.json'
    with sync_playwright() as p, ThreadPoolExecutor(1) as executor:
        b = Browser(p,r.w,r.h,'perf',['--disable-gpu-vsync','--disable-frame-rate-limit'])
        for mode in modes:
            r.open(b,mode)
            if mode=='official':
                # OrbitControls 的交互限位会把缸内仰视机位推回水面上方。
                r.ev('__dt.controls.maxPolarAngle=Math.PI')
            for cam in cams:
                r.pose(cam)
                data = results['data'].setdefault(cam,{})
                if mode=='official':
                    r.ev(OFFICIAL,60)
                    pos = r.ev('__dt.camera.position.toArray()')
                    if math.dist(pos,r.cams[cam]['pos'])>1e-5:
                        raise RuntimeError(f'{cam} 预热后机位漂移 {pos}')
                else:
                    r.ev('__dt.step(60)')
                if mode=='gpu':
                    # 先收走预热阶段累积的时间戳，不能把它们算进第一个样本。
                    r.ev('__dt.gpuTime()')
                reading = executor.submit(clocks)
                if mode=='official':
                    data['official'] = metrics(r.ev(OFFICIAL,a.n))
                elif mode=='manual':
                    for serial,key in ((False,'throughput3'),(True,'waitEach')):
                        t = r.ev(CONTROL,[a.n,serial])
                        data[key] = dict(**metrics(t['interval']),drain=t['drain'],cpuSubmit=t['submit'])
                else:
                    samples = r.ev("""async n=>{const samples=[];for(let i=0;i<n;i++){
                        __dt.frame(1/60);samples.push(await __dt.gpuTime());
                    }return samples}""",a.n)
                    data['timestamps'] = samples
                    totals = [v['render']+v['compute'] for v in samples]
                    data['gpu'] = metrics(totals) if min(totals)>0 else None
                results['during'][mode+'/'+cam] = reading.result()
                write(path,results)
                print(mode,cam,flush=True)
            if mode=='official' and a.fish:
                results['fish'] = fish_perf(r, a.n)
                write(path,results)
        b.close()
    results['after'] = clocks()
    complete = (r.w,r.h)==(3840,2160) and set(cams)==set(all_cams) and a.n>=240 and not r.errors
    results['allCameras'] = {k:{gate:all(v.get(k) and v[k][gate] for v in results['data'].values())
                                 for gate in ('gate43','gate34')} for k in ('official','throughput3','waitEach','gpu')}
    results['envCheck'],results['eligible'] = quiet.verdict(env,quiet.guard(),a.allow_dirty_env,complete)
    results['passed'] = results['eligible'] and all(results['allCameras']['official'].values()) and (not a.fish or results['fish']['passed'])
    results['evidence'] = str(r.out.resolve())
    write(path,results)
    r.meta['endFingerprint'] = fingerprint()
    r.save()
    if report:
        with report.open('xb') as f:
            f.write(path.read_bytes())
    print(path,results['allCameras'],'可用于门禁',results['eligible'])
    if after := results['envCheck']['after']['reasons']:
        print('测完时环境已不安静：'+'；'.join(after),file=sys.stderr)


if __name__=='__main__':
    sys.exit(main())
