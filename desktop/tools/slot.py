"""显卡排队。取图、验收每个进程占一个槽，性能测试独占全部槽；各工具自己会排，不用再套这层。
命令行用法（给没接入的脚本）：python tools/slot.py [--all] <命令...>。槽数 AQ_SLOTS，默认 3：1080p 三路约 15 GB 显存，再多会互相挤"""
import os, subprocess, sys, time
from pathlib import Path
N, HELD = int(os.environ.get('AQ_SLOTS', 3)), 'AQ_SLOT_HELD'


def lock_dir(root=Path(__file__).resolve().parents[2]):
    """锁放主检出的 .tmp/locks，各 worktree 共用。不用系统临时目录：沙箱里的进程写不进 %TEMP%，会退到当前目录，两边各锁各的，排队就失效"""
    git = root/'.git'
    if git.is_file(): root = (root/git.read_text(encoding='utf8').split('gitdir:',1)[1].strip()).resolve().parents[2]      # worktree 的 .git 指向 <主检出>/.git/worktrees/<名>
    d = root/'.tmp/locks'; d.mkdir(parents=True, exist_ok=True); return d


def _lock(f):
    import msvcrt
    try: f.seek(0); msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1); return True
    except OSError: return False


def hold(every=False):
    """占槽，进程退出自动放。独占时按固定次序逐个占：占住的不放，后来的单槽任务插不进来，也不会和另一个独占者互等"""
    if os.environ.get(HELD): return None
    files = [open(lock_dir()/f'aq-gpu-{i}.lock', 'a+') for i in range(N)]
    if every:
        for f in files:
            while not _lock(f): time.sleep(0.5)
        import live; live.stop()                                       # 独占：常驻页面也占着几 GB 显存
    else:
        while (k := next((i for i,f in enumerate(files) if _lock(f)),None)) is None: time.sleep(0.1)
        hold.index = k
    os.environ[HELD] = '1'; hold.files = files; return files


hold.index = None                                                      # 占到的是第几个槽；外层代占时为 None


if __name__=='__main__':
    args = sys.argv[1:]; every = args[:1]==['--all']; hold(every); sys.exit(subprocess.call(args[every:]))
