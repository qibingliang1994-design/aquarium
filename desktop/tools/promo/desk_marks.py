"""《水族箱》后期画的几样小东西：放大的鼠标箭头、点击水波、操作提示。desk_cut.py 用"""
from functools import lru_cache
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

W, H = 1080, 1920
MEDIUM = 'C:/Windows/Fonts/Noto Sans SC Medium (TrueType).otf'


def arrow(h):
    """放大的系统箭头：白底黑边带影子，尖在左上角；返回图和尖的位置"""
    k, pad = 4, 30
    p = [(0,0),(0,17.2),(3.9,13.6),(6.6,19.8),(9.4,18.6),(6.8,12.6),(12,12.2)]
    s = h/20*k
    q = [(x*s+pad*k,y*s+pad*k) for x,y in p]
    size = (int(12*s+2*pad*k),int(20*s+2*pad*k))
    dark = Image.new('L',size,0)
    ImageDraw.Draw(dark).polygon([(x+.6*s,y+1.6*s) for x,y in q],fill=150)
    dark = dark.filter(ImageFilter.GaussianBlur(1.3*s))
    im = Image.merge('RGBA',[Image.new('L',size,0)]*3+[dark])
    d = ImageDraw.Draw(im)
    d.polygon(q,fill=(255,255,255,255))
    d.line(q+q[:2],fill=(22,24,26,255),width=round(1.15*s),joint='curve')
    return im.resize((size[0]//k,size[1]//k),Image.LANCZOS), pad


ARROW = lru_cache(arrow)


@lru_cache(64)
def ring(age):
    """点一下荡开的水波：一圈亮线，外缘压一点暗，浅底也看得见"""
    k, u = 3, age/24
    r, a = (16+58*(1-(1-u)**3))*k, (1-u)**1.4
    n = 90*k
    def circle(rad, wide, c, v):
        im = Image.new('RGBA',(2*n,2*n),c+(0,))
        ImageDraw.Draw(im).ellipse((n-rad,n-rad,n+rad,n+rad),outline=c+(int(255*v),),width=max(1,round(wide)))
        return im
    im = circle(r+3*k,7*k*(1-.5*u),(10,14,16),.30*a).filter(ImageFilter.GaussianBlur(2*k))
    im.alpha_composite(circle(r,(5.5-3.5*u)*k,(255,255,255),.95*a))
    if age<9:
        dot = Image.new('RGBA',(2*n,2*n),(255,255,255,0))
        ImageDraw.Draw(dot).ellipse((n-20*k,n-20*k,n+20*k,n+20*k),fill=(255,255,255,int(110*(1-age/9))))
        im.alpha_composite(dot)
    return im.resize((2*n//k,2*n//k),Image.LANCZOS)


@lru_cache(64)
def hint(text, beat):
    """操作提示：小鼠标图标 + 一行字，底下垫一层很淡的影子。text 是 '左|字'，beat 是滚轮或双击动到哪一步"""
    key, words = text.split('|')
    k, font = 3, ImageFont.truetype(MEDIUM,50*3)
    gap = 4*k
    w = int(sum(font.getlength(c)+gap for c in words))+150*k
    im = Image.new('RGBA',(w,140*k),(255,255,255,0))
    d = ImageDraw.Draw(im)
    x0, y0, x1, y1 = 40*k, 38*k, 82*k, 102*k                                 # 鼠标外形
    mid, ink = (x0+x1)/2, (255,255,255,255)
    if key in '左双':
        d.rounded_rectangle((x0,y0,x1,y1),21*k,fill=ink)
        keep = Image.new('L',im.size,0)
        ImageDraw.Draw(keep).rectangle((x0,y0,mid-1.5*k,y0+27*k),fill=255 if key=='左' or beat%2==0 else 90)
        im.putalpha(Image.fromarray(np.minimum(np.asarray(im.getchannel('A')),np.asarray(keep))))
        d = ImageDraw.Draw(im)
    d.rounded_rectangle((x0,y0,x1,y1),21*k,outline=ink,width=round(3.4*k))
    if key=='滚':
        y = y0+13*k+(beat%4)*3.2*k
        d.rounded_rectangle((mid-4*k,y,mid+4*k,y+15*k),4*k,fill=ink)
    else:
        d.line((mid,y0,mid,y0+28*k),fill=ink,width=round(3*k))
        d.line((x0,y0+28*k,x1,y0+28*k),fill=ink,width=round(3*k))
    x = 108*k
    for c in words:
        d.text((x,70*k),c,font=font,fill=ink,anchor='lm')
        x += font.getlength(c)+gap
    im = im.resize((w//k,140),Image.LANCZOS)
    pad = Image.new('L',(im.width+80,im.height+80),0)
    pad.paste(im.getchannel('A'),(40,40))
    soft = pad.filter(ImageFilter.GaussianBlur(14)).point(lambda v:min(255,int(v*1.5)))
    out = Image.merge('RGBA',[Image.new('L',pad.size,0)]*3+[soft.point(lambda v:int(v*.80))])
    out.alpha_composite(im,(40,40))
    return out


def paste(x, im, left, top, alpha=1.):
    """把一小张 RGBA 贴到画面上，出界的裁掉"""
    left, top = round(left), round(top)
    a, b, c, e = max(0,left), max(0,top), min(W,left+im.width), min(H,top+im.height)
    if a>=c or b>=e or alpha<=0:
        return
    u = np.asarray(im)[b-top:e-top,a-left:c-left].astype(np.float32)
    m = u[...,3:]*(alpha/255)
    x[b:e,a:c] = (x[b:e,a:c]*(1-m)+u[...,:3]*m+.5).astype(np.uint8)
