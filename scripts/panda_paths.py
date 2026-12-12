"""熊猫鼠贴图脚本（fix-panda-tex.py / upgrade-panda-hd.py）共用的路径解析（迁移阶段 8）

源素材不在仓库里，原先写死在某台机器的绝对路径上。现在按 命令行 > 环境变量 > 默认目录 取：
  --work  / PANDA_WORK   工作目录（默认 <仓库>/_fish_build/panda，已被 .gitignore 忽略）
  --orig  / PANDA_ORIG   未处理的原始 GLB（默认 <work>/species-panda.orig.glb）
  --body  / PANDA_BODY   高清躯干图（仅 upgrade-panda-hd，默认 <work>/body_hd.jpg）
  --fins  / PANDA_FINS   高清鳍图（仅 upgrade-panda-hd，默认 <work>/fins_hd.jpg）
  --out                  写回的 GLB（默认仓库内 public/fish-models/species/species-panda.glb）
  --from-shipped         找不到原始 GLB 时改用仓库里已发布的 GLB 当输入（会在已处理过的贴图上再处理一次，慎用）
缺任何输入都会逐项列出并以退出码 2 结束，不会悄悄换成别的文件。
"""
import argparse
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
SHIPPED = os.path.join(ROOT, 'public', 'fish-models', 'species', 'species-panda.glb')


def parse(description, need_hd=False, argv=None):
    ap = argparse.ArgumentParser(description=description)
    ap.add_argument('--work', default=os.environ.get('PANDA_WORK', os.path.join(ROOT, '_fish_build', 'panda')))
    ap.add_argument('--orig', default=os.environ.get('PANDA_ORIG'))
    ap.add_argument('--out', default=SHIPPED)
    ap.add_argument('--from-shipped', action='store_true')
    if need_hd:
        ap.add_argument('--body', default=os.environ.get('PANDA_BODY'))
        ap.add_argument('--fins', default=os.environ.get('PANDA_FINS'))
    a = ap.parse_args(argv)
    a.orig = a.orig or os.path.join(a.work, 'species-panda.orig.glb')
    if need_hd:
        a.body = a.body or os.path.join(a.work, 'body_hd.jpg')
        a.fins = a.fins or os.path.join(a.work, 'fins_hd.jpg')

    missing = []
    if not os.path.isfile(a.orig):
        if a.from_shipped and os.path.isfile(SHIPPED):
            print(f'[panda] 找不到原始 GLB，按 --from-shipped 改用已发布的 {SHIPPED}', file=sys.stderr)
            a.orig = SHIPPED
        else:
            missing.append(('原始 GLB（--orig / PANDA_ORIG）', a.orig))
    if need_hd:
        for label, p in (('高清躯干图（--body / PANDA_BODY）', a.body), ('高清鳍图（--fins / PANDA_FINS）', a.fins)):
            if not os.path.isfile(p):
                missing.append((label, p))
    if missing:
        print('[panda] 缺少源素材（不在仓库里，见 public/fish-models/species/README.md 与 docs/源素材清单.md）：', file=sys.stderr)
        for label, p in missing:
            print(f'  - {label}: {p}', file=sys.stderr)
        sys.exit(2)
    os.makedirs(a.work, exist_ok=True)
    return a
