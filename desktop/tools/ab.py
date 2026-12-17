"""把多张图拼成对照：python tools/ab.py 输出.jpg 列数 宽 图1 图2 ..."""
import sys; from PIL import Image
o,c,w,*fs=sys.argv[1:]; c=int(c); w=int(w); ims=[Image.open(f).convert('RGB') for f in fs]; ims=[i.resize((w,round(i.height*w/i.width)),Image.LANCZOS) for i in ims]
h=max(i.height for i in ims); r=-(-len(ims)//c); S=Image.new('RGB',(c*w+(c-1)*8,r*h+(r-1)*8),'white')
for k,i in enumerate(ims): S.paste(i,(k%c*(w+8),k//c*(h+8)))
S.save(o,quality=90)
