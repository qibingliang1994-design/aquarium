"""把 review.py 的单张审片图拼成总览（正面 / 近景 / 蓝光荧光），中文图名。用法：python sheet.py <审片目录> <输出目录> [名...]"""
import sys, json, pathlib
from PIL import Image, ImageDraw, ImageFont
HERE = pathlib.Path(__file__).resolve().parent; MAN = json.load(open(HERE/'manifest.json', encoding='utf8'))['assets']; src, out = map(pathlib.Path, sys.argv[1:3]); want = sys.argv[3:] or list(MAN); out.mkdir(parents=True, exist_ok=True)
try: F = ImageFont.truetype('msyh.ttc', 20)
except OSError: F = ImageFont.load_default()
names = [n for n in MAN if n in want and (src/f'{n}_0.jpg').exists()]; W, H, C = 440, 30, 2; per = 8
for pg in range(0, len(names), per):
    N = names[pg:pg+per]; R = (len(N)+C-1)//C; s = Image.new('RGB', (W*3*C+10*(C-1), R*(W+H)), (24,24,24)); d = ImageDraw.Draw(s)
    for i,n in enumerate(N):
        x, y = (i%C)*(W*3+10), (i//C)*(W+H); d.text((x+8,y+3), f"{n}  {MAN[n]['use']}", fill=(235,235,235), font=F)
        for k in range(3): s.paste(Image.open(src/f'{n}_{k}.jpg').resize((W,W), Image.LANCZOS), (x+k*W,y+H))
    s.save(out/f'overview-{pg//per+1}.jpg', quality=86, optimize=True); print(out/f'overview-{pg//per+1}.jpg', f"{(out/f'overview-{pg//per+1}.jpg').stat().st_size/1e6:.2f} MB")
