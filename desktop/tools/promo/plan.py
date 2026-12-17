"""宣传片的时间表，配乐与剪辑共用。单位：小节（72 拍，一小节 200 帧）"""
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
FPS, BARF = 60, 200
BEAT, BAR = 60/72, BARF/FPS
OPEN, COMPARE, DETAIL, NINE, GRID, END, STOP = 0, 3, 11, 17, 19.25, 21, 23
TOTAL, TAIL = STOP*BAR, 1.5
PAIRS = [('c-reef','珊瑚礁'),('c-planted','荷兰草缸'),('c-iwagumi','ADA 岩组'),('c-ashy','灰色山脉')]
# 扫光（秒，相对每组开头）：先扫到正中停住比一比，下一小节再扫完
HALF, FULL = (.7,1.5), (BAR,1.3)
OPEN_WIPE = (BAR,2.3)


def wipes():
    """全片每次扫光的 (起点秒, 时长)"""
    return [OPEN_WIPE]+[((COMPARE+2*k)*BAR+t,d) for k in range(len(PAIRS)) for t,d in (HALF,FULL)]
