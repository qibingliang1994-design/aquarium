"""两次桌面 T6.2 证据目录做同内容对拍。保留原来的 WebGL 验收结果，不写缓存。"""
import json
import sys
from pathlib import Path
from flicker import CAMERAS, judge


def read(folder):
    meta,result = [json.loads((Path(folder)/p).read_text(encoding='utf8')) for p in ('metadata.json','verify.json')]
    d = result['T6.2']
    if d.get('error') or d.get('errors') or meta['temporal']['flowStride']!=1:
        raise ValueError('需无运行错误、逐帧终验的 T6.2 数据')
    return meta,d['segments']


def compare(before,after):
    (a,left),(b,right) = before,after
    for x,y,keys in [(a,b,('scene','seeds','actualSize','gpu','browser')),
                     (a['temporal'],b['temporal'],('assets','trajectory','step','warmup','flowStride','opencv'))]:
        for key in keys:
            if x[key]!=y[key]: raise ValueError(f'{key} 不同，不能判定同内容回归')
    expected = {f'{cam}-{kind}-{n}' for cam in CAMERAS for kind in ('fixed','orbit') for n in (60,180)}
    if set(left)!=expected or set(right)!=expected or set(a['temporal']['trajectory'])!=set(CAMERAS):
        raise ValueError('机位或片段不全')
    results = {}
    for name,old in left.items():
        new = right[name]
        for segment in (old,new):
            if segment['diagnostics']['current']['triples']!=int(name.rsplit('-',1)[1])-2:
                raise ValueError(f'{name} 未逐帧测量')
        results[name] = dict(before=old['current'],after=new['current'],passed=judge(new['current'],old['current']),
                             diagnostics=[s['diagnostics']['current'] for s in (old,new)])
    return results


if __name__=='__main__':
    if len(sys.argv)!=3: sys.exit('用法：python tools/compare_flicker.py 改前证据目录 改后证据目录')
    try:
        pairs = compare(read(sys.argv[1]),read(sys.argv[2]))
    except (ValueError,KeyError,OSError) as e:
        sys.exit(str(e))
    for name,row in pairs.items():
        a,b = row['before'],row['after']
        print('过' if row['passed'] else '未过',name,'P99',a['p99'],'→',b['p99'],'跳变率',f"{a['jump']:.4%} → {b['jump']:.4%}")
        for label,d in zip(('改前','改后'),row['diagnostics']):
            p = d['local']['peak']
            print(' ',label,'补偿 P99',d['compensated']['p99'],'有效覆盖',f"{d['coverage']:.1%}",
                  '无效区原始跳变',d['invalidJumps'],'块峰值',f"{p['jump']:.1%}",
                  '位置',(p['x'],p['y']),'帧',p['frame'],'最长持续组数',d['local']['longest']['triples'])
    sys.exit(not all(row['passed'] for row in pairs.values()))
