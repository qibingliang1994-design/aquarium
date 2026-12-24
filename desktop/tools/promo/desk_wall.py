"""片尾那面墙：片名加十二口缸的照片，拼成一张贴图刷在背墙上。照片由 desk.py 录各场时顺手存下（photo-*.png）
单独运行 python tools/promo/desk_wall.py 出一张 .tmp/promo/desk/wall.png 看排版"""
import io
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

OUT = Path(__file__).resolve().parents[3]/'.tmp/promo/desk'
PX, COLS, ROWS = 322, 4, 3                                                  # 每单位长度多少像素
PLACE = dict(at=[0,5.30],w=5.78,h=4.24)                                     # 贴图中心和大小（世界坐标）
ORDER = ['classic','planted','reef','iwagumi','donha','yururi','ashy','pond','lotus','river','stream','shot']      # 江南园林不放：金鱼动作素材只许非商业研究用
CROP = dict(lotus=(.42,1),river=(.47,1),stream=(.53,1),shot=(.50,1))        # 横幅裁在哪一段：(中心高度占比, 宽度占比)；其余按整缸的位置
FONT = 'C:/Windows/Fonts/Noto Sans SC Bold (TrueType).otf'
INK = (60,63,63)


def crop(name, size=None):
    """照片里横着裁一块 3:2。返回 (左, 上, 右, 下) 的比例"""
    c, w = CROP.get(name,(.440,.90))
    h = w*1080/1.5/1920
    return .5-w/2, c-h/2, .5+w/2, c+h/2


def photo(name, k=2):
    p = OUT/f"photo-{name}{'' if k==2 else '-draft'}.png"
    return Image.open(p if p.exists() else OUT/f'photo-{name}-draft.png').convert('RGB')


def make(k=2):
    """返回 (png 字节, 空格的范围, 照片内框的范围)，范围是占整张图的比例，左上为原点"""
    w, h = round(PLACE['w']*PX), round(PLACE['h']*PX)
    im, shade = Image.new('RGBA',(w,h),(0,0,0,0)), Image.new('L',(w,h),0)
    gap, edge, top = 32, 7, 420
    pw = (w-60-gap*(COLS-1))//COLS
    ph = round(pw/1.5)
    spots = [(30+(i%COLS)*(pw+gap),top+(i//COLS)*(ph+gap)) for i in range(COLS*ROWS)]
    d = ImageDraw.Draw(shade)
    for x,y in spots:
        d.rectangle((x-edge+3,y-edge+7,x+pw+edge+3,y+ph+edge+9),fill=120)
    im = Image.merge('RGBA',[Image.new('L',(w,h),0)]*3+[shade.filter(ImageFilter.GaussianBlur(7))])
    d = ImageDraw.Draw(im)
    for (x,y),name in zip(spots,ORDER):
        a = photo(name,k)
        c = crop(name)
        d.rectangle((x-edge,y-edge,x+pw+edge-1,y+ph+edge-1),fill=(236,234,228,255))
        a = a.crop((round(c[0]*a.width),round(c[1]*a.height),round(c[2]*a.width),round(c[3]*a.height))).resize((pw,ph),Image.LANCZOS)
        im.paste(a.point([round(255*(1-(1-v/255)**1.9)) for v in range(256)]*3),(x,y))      # 墙上的照片只有屋里的光照着，冲印时先提亮
    big, small = ImageFont.truetype(FONT,200), ImageFont.truetype(FONT.replace(' Bold',' Medium'),58)
    for text,font,y,sp in (('水族箱',big,-28,34),('养在电脑里的鱼缸',small,268,12)):
        step = [font.getlength(c)+sp for c in text]
        x = (w-sum(step)+sp)/2
        for c,s in zip(text,step):
            d.text((x,y),c,font=font,fill=INK+(240,))
            x += s
    x, y = spots[-1]
    hole = [(x-edge-20)/w,(y-edge-16)/h,1,1]
    b = io.BytesIO()
    im.save(b,'PNG')
    return b.getvalue(), hole, [x/w,y/h,(x+pw)/w,(y+ph)/h]


if __name__=='__main__':
    (OUT/'wall.png').write_bytes(make()[0])
