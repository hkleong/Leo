from PIL import Image, ImageDraw, ImageFilter
import numpy as np, sys
SRC='city_source.png'  # 原始地图 PNG（1536×1024）
OUT='./'
img=Image.open(SRC).convert('RGB'); W,H=img.size
a=np.asarray(img).astype(int); R,G,B=a[...,0],a[...,1],a[...,2]
road=((R>140)&(R-G>=14)&(R-G<=48)&(G-B>=4)&(G-B<=40)).astype(np.uint8)*255
m=Image.fromarray(road).filter(ImageFilter.BoxBlur(5)).point(lambda v:255 if v>120 else 0)
# 城墙内部区域（圆角矩形），外面全部不可走
inner=Image.new('L',(W,H),0); d=ImageDraw.Draw(inner)
d.rounded_rectangle((122,140,1404,846),radius=70,fill=255)
m=Image.fromarray(np.minimum(np.asarray(m),np.asarray(inner)))
d=ImageDraw.Draw(m)
# 手动加：城门与门外道路
for r in [(0,498,170,540),(1370,498,W,540),(748,0,792,150),(748,830,792,H)]: d.rectangle(r,fill=255)
# 手动加：主干道、喷泉环形广场
d.rectangle((136,506,1396,546),fill=255); d.rectangle((748,130,792,900),fill=255)
d.ellipse((768-128,527-128,768+128,527+128),fill=255)
# 手动扣：喷泉 + 花坛
d.ellipse((768-80,520-80,768+80,520+70),fill=0)
for r in sys.argv[1:]:
    pass
# 扣掉建筑：教堂、天文台、铁匠铺、市集摊位等（大致范围）
blocks=[(520,110,736,262),(820,100,1060,250),(1150,140,1390,505),(380,120,515,238),
        (240,180,265,245)]
for b in blocks: d.rectangle(b,fill=0)
# 右上角弯曲小路
d.line([(1128,212),(1165,232),(1180,258),(1150,282),(1100,298),(1082,322),(1115,342),(1165,352),(1190,372),(1192,395)],fill=255,width=26,joint='curve')
# 只保留与主路网连通的区域
# 下采样到 4px 一格：格子里过半可走才算可走
CS=4; gw,gh=W//CS,H//CS
arr=np.asarray(m).reshape(gh,CS,gw,CS).mean((1,3))>127
from collections import deque
# 膨胀 2 格后判断连通（跨过路缘石的细线），最后只保留原本可走的格子
dil=arr.copy()
for _ in range(2):
    d2=dil.copy(); d2[1:]|=dil[:-1]; d2[:-1]|=dil[1:]; d2[:,1:]|=dil[:,:-1]; d2[:,:-1]|=dil[:,1:]; dil=d2
dil&=np.asarray(inner.resize((gw,gh),Image.NEAREST))>0
seen=np.zeros_like(arr); q=deque([(527//CS,(768+100)//CS)]); seen[q[0]]=True
while q:
    y,x=q.popleft()
    for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
        ny,nx=y+dy,x+dx
        if 0<=ny<gh and 0<=nx<gw and (dil[ny,nx] or arr[ny,nx]) and not seen[ny,nx]: seen[ny,nx]=True; q.append((ny,nx))
keep=arr&seen
def dil1(a):
    b=a.copy(); b[1:]|=a[:-1]; b[:-1]|=a[1:]; b[:,1:]|=a[:,:-1]; b[:,:-1]|=a[:,1:]; return b
def ero1(a): return ~dil1(~a)
keep=ero1(dil1(keep))  # 闭运算：填平 1~2 格宽的路缘细线
keep&=(np.asarray(inner.resize((gw,gh),Image.NEAREST))>0)|(arr&seen)
Image.fromarray((keep*255).astype(np.uint8)).save(OUT+'walk.png')
m=Image.fromarray((keep*255).astype(np.uint8)).resize((W,H),Image.NEAREST)
# 叠加预览
ov=img.copy(); red=Image.new('RGB',(W,H),(255,0,0))
ov=Image.composite(red,ov,m.point(lambda v:100 if v else 0)); ov.save(OUT+'ov.png')
