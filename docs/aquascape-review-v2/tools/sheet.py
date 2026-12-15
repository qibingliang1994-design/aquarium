import sys
from PIL import Image
# sheet.py out cols width files...
out,cols,w=sys.argv[1],int(sys.argv[2]),int(sys.argv[3]); ims=[Image.open(f).convert('RGB') for f in sys.argv[4:]]
ims=[i.resize((w,int(i.height*w/i.width))) for i in ims]
rows=[ims[i:i+cols] for i in range(0,len(ims),cols)]
s=Image.new('RGB',(w*cols,sum(max(i.height for i in r) for r in rows)));y=0
for r in rows:
    for k,i in enumerate(r): s.paste(i,(k*w,y))
    y+=max(i.height for i in r)
s.save(out,quality=88)
