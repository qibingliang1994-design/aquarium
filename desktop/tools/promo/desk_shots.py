"""《水族箱》界面片的操作分镜：每一场在哪口缸、机位摆哪儿、鼠标依次做什么。文字版见 docs/promo/水族箱/导演阐述.md
每场是一个类：stage 摆台（不录），play 真的操作（录）。坐标都是 1080×1920 的屏幕像素"""
import base64
import math
import desk_wall

INK = [.045,.050,.050]                                                       # 墙上的字：炭黑漆
SANS = '"Noto Sans SC","HarmonyOS Sans SC",sans-serif'


FAR = 19.0                                                                  # 离这么远，竖屏才装得下整口缸，连两侧边框


def wall(d, text, at=(0,4.56), high=1.5, px=312):
    """把字刷在缸上方的墙上"""
    d.ev('o=>__desk.letter(o)',dict(lines=[dict(text=text,px=px,y=384,weight=700,gap=px*.16)],at=list(at),high=high,w=2048,h=768,ink=INK,font=SANS))


def rest(d, x, y, n=30):
    d.x, d.y = x, y
    d.pg.mouse.move(x,y)
    d.warm(n)


def portrait(d, name):
    """整缸的标准照，挂片尾那面墙"""
    d.look([0,1.48,FAR],[0,.62,0],30)
    d.warm(110)
    d.photo(name)


class Classic:
    """一口气不剪：换灯 → 推近 → 转角度 → 认鱼 → 喂食 → 挪沉木 → 换缸"""
    scene, phase = 'classic', 0

    def stage(self, d):
        portrait(d,'classic')
        wall(d,'水族箱')
        d.warm(40)
        for i,p in enumerate(self.PEARL):                                       # 珍珠马甲先站在中间，推近时它们在画面里
            d.ev('a=>__desk.put(...a)',['pearl',i,p,[1 if i%2 else -1,0,.1]])
        rest(d,560,1290)

    PEARL = [[.42,1.35,.35],[.15,1.05,.45],[.75,1.55,.20]]

    def play(self, d):
        d.mark('say','左|点一下，换灯光')
        d.click(d.btn('黄昏'),.42)
        d.wait(.62)
        d.click(d.btn('夜灯'),.28)
        d.wait(.85)
        d.click(d.btn('日光'),.30)
        d.wait(.25)
        d.mark('say','滚|滚轮拉近')
        d.move((560,930),.42)
        d.wheel(-15.0,1.25)
        d.mark('say','左|按住拖动，换个角度')
        d.drag((410,925),.70)
        d.wait(.08)
        # —— 认鱼 ——
        d.mark('say','左|点鱼，看它是谁')
        f = d.ev("['pearl','cardinal'].flatMap(k=>__desk.fish(k,[330,380,750,1000]).slice(0,2).map(f=>({...f,id:k})))")
        print('可点的鱼',[(q['id'],round(q['x']),round(q['y'])) for q in f])
        if f:
            d.click(lambda:d.ev('([k,i])=>__desk.fishAt(k,i)',[f[0]['id'],f[0]['i']]),.5)
            d.wait(1.25)
        # —— 喂食：第一下收卡，后两下撒食 ——
        d.mark('say','左|点水面，喂食')
        for k,(x,z) in enumerate([(560,.35),(620,.45),(500,.30)]):
            p = d.ev('([x,z])=>__desk.pour(x,z)',[x,z])
            d.click(p[:2],.40 if k==0 else .30,rest=1)
            if k:
                d.mark('food')
        d.wait(1.9)
        # —— 挪沉木 ——
        d.mark('say','左|石头沉木，拖着摆')
        d.click(d.btn('编辑'),.50)
        d.wait(.25)
        x, y = d.ev("__desk.grab('main',[180,560,340,760],40)")[:2]
        d.move((x,y),.42)
        d.drag((x+120,y+6),.75)
        print('抓住了',d.ev('__dt.ui.editor.selected'))
        d.mark('say','滚|滚轮，转一转')
        d.notch(7,.65)
        d.wait(.15)
        d.click(d.btn('保存'),.45)
        d.wait(.30)
        d.mark('say','左|换一口缸')
        d.click(d.btn('换缸'),.40)
        d.wait(.35)
        d.click(d.btn('珊瑚礁','.tanks'),.36,div=30,off=15)
        d.mark('cut')
        d.wait(.4)


class Reef:
    """珊瑚礁：打开灯光面板，点深海蓝；再打开换缸名单，从头往下点"""
    scene = 'reef'

    def stage(self, d):
        portrait(d,'reef')
        d.look([0,2.66,FAR],[0,2.12,0])                                      # 缸放低，墙上空出地方给灯光面板
        wall(d,'珊瑚礁',(0,6.35))
        d.ev("(()=>{const c=__dt.camera;c.setViewOffset=()=>{};const s=document.createElement('style');s.textContent='.light{top:330px!important}';document.head.append(s)})()")      # 面板打开时程序会把缸往左挤，竖屏里没地方让
        d.warm(60)
        rest(d,560,1240)

    def play(self, d):
        d.wait(.30)
        d.mark('say','左|灯光可以细调')
        d.click(d.btn('灯光'),.42)
        d.wait(.45)
        d.click(d.btn('深海蓝','.light'),.42)
        d.wait(1.7)
        d.mark('say','左|往下点，换着看')
        d.click(d.btn('换缸'),.40)
        d.wait(.30)
        d.click(d.btn('荷兰草缸','.tanks'),.34,div=30,off=15)
        d.mark('cut')
        d.wait(.4)


class Outdoor:
    """大户外池塘：逗鱼，拍水，拍照"""
    scene = 'outdoor'

    def stage(self, d):
        d.look([.45,9.2,6.4],[.42,1.0,.45])
        d.warm(60)
        c = d.ev('p=>__dt.ui.play.rayAt(...p)',[420,900])['o']                  # 光点要去的那块水面：让鱼先聚在附近
        for i in range(22):
            a, r = i*2.399, .40+.85*(i/22)**.5
            d.ev('a=>__desk.put(...a)',['koi',i,[c[0]+r*math.cos(a),.72+.05*(i%5),c[2]+r*math.sin(a)*.8],[-math.sin(a),0,math.cos(a)]])
        d.warm(60)
        d.photo('outdoor')
        rest(d,*Next.LAST,30)

    def play(self, d):
        d.wait(.28)
        d.mark('say','左|光标变成光，鱼会追')
        d.click(d.btn('逗鱼'),.45)
        d.wait(.05)
        d.move((560,820),.42)
        cx, cy = 420, 900
        d.follow(lambda u:(cx+165*math.cos(5.6*u-.6),cy+150*math.sin(5.6*u-.6)),2.6)
        d.mark('say','双|快点两下，拍水')
        while (len(d.log)+d.phase+16)%15:
            d.tick()
        x, y, far = d.ev('([x,y])=>__desk.calm(x,y)',[d.x,d.y])
        d.move((x,y),14/60)
        d.double()
        print('拍在离鱼',round(far),'像素的水面，响了',[k for _,k,_ in d.ev('__desk.ears') if k=='slap'])
        if not d.ev("__desk.ears.some(e=>e[1]==='slap')"):
            raise RuntimeError('拍水没拍响')
        d.mark('slap')
        d.wait(.55)
        d.mark('say','左|拍一张')
        d.click(d.btn('拍照'),.55,div=30)
        d.photo('shot')
        d.mark('photo')
        d.shutter()
        d.wait(.5)


class Next:
    """换缸面板开着不动，鼠标停在这口缸的名字上，移到下一个，点。看着像顺着名单一路往下点"""
    LAST = (640,1118)                                                         # 名单最后一项“大户外池塘”大概在哪儿，下一场的鼠标从这里接
    AWAY = dict(lotus=([1.05,9.6,9.4],[.05,1.0,-.75]),river=([1.4,10.2,12.6],[0,1.15,-.4]),stream=([1.75,7.0,6.3],[1.05,.85,.05]))

    def __init__(self, scene, name, sign, after):
        self.scene, self.name, self.sign, self.after = scene, name, sign, after

    def stage(self, d):
        if self.scene in self.AWAY:
            d.look(*self.AWAY[self.scene])
            d.warm(150)
            d.photo(self.scene)
        else:
            portrait(d,self.scene)
            wall(d,self.sign)
            d.warm(20)
        d.ev("document.querySelector('.rail button').click()")
        rest(d,*d.btn(self.name,'.tanks')[:2],60)

    def play(self, d):
        d.go(7)                                                               # 一口缸正好一拍：7 格停，14 格移，1 格稳住，第 22 格按下
        d.move(d.btn(self.after,'.tanks'),14/60)
        d.go(1)
        d.press()
        d.lift()
        d.tick()
        d.mark('cut')
        d.wait(.4)


class End:
    """照片挂上墙：墙上是片名和十二口缸的照片，最后一格等着刚拍的那张"""
    scene, LAND = 'classic', 40

    def stage(self, d):
        d.look([0,3.24,FAR],[0,2.69,0],30)
        src, hole, box = desk_wall.make(d.k)
        d.ev('o=>__desk.art(o)',dict(src='data:image/png;base64,'+base64.b64encode(src).decode(),hole=hole,**desk_wall.PLACE))
        d.warm(120)
        x, y, w, h = desk_wall.PLACE['at'][0]-desk_wall.PLACE['w']/2, desk_wall.PLACE['at'][1]+desk_wall.PLACE['h']/2, desk_wall.PLACE['w'], desk_wall.PLACE['h']
        self.slot = [d.ev('p=>__desk.onWall(...p)',[x+w*u,y-h*v]) for u,v in ((box[0],box[1]),(box[2],box[3]))]
        rest(d,*d.btn('拍照')[:2],30)

    def play(self, d):
        d.go(self.LAND)
        d.ev('__desk.fill()')
        d.mark('land',self.slot)
        d.wait(.35)
        d.move((700,1990),.8)
        d.ev('__dt.ui.stage.show(false)')                                      # 手离开一会儿，程序自己就把界面收起来；这里提前几秒收
        d.wait(2.2)
        d.photo('end')                                                        # 竖版封面用


class Cover:
    """横版封面的底图：只摆台、拍一张"""
    scene, size = 'classic', (1440,1080)

    def stage(self, d):
        d.look([0,1.95,10.6],[0,1.62,0],30)
        wall(d,'水族箱',(0,3.52),1.5,300)
        d.warm(150)
        d.photo('cover')


NINE = [('planted','荷兰草缸'),('iwagumi','ADA 岩组','岩组'),('donha','苔石山'),('yururi','悠然'),('ashy','灰色山脉'),('pond','锦鲤石庭'),('lotus','睡莲池塘'),('river','林间小河'),('stream','山间溪流'),('outdoor','大户外池塘')]
SHOTS = {s.__name__.lower():s() for s in (Classic,Reef,Outdoor)}
SHOTS |= {n[0]:Next(n[0],n[1],n[-1],NINE[k+1][1]) for k,n in enumerate(NINE[:-1])}
SHOTS['cover'] = Cover()
SHOTS['end'] = End()                                                         # 要用前面各场拍下的照片，最后录
