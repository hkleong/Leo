"""森林里的高低差：西侧高台（南面石砌挡土墙、东北面草坡、北面石块边沿）不能直接跨越，只能走台阶。
在已有的 world_walk.png / world_enemy.png 上把这些边界画成不可走。坐标为底图像素（森林在 y≥1440）。
用法: python3 -I forest_ledges.py <assets目录> [预览输出.png]
"""
import sys
import numpy as np
from PIL import Image, ImageDraw

A = sys.argv[1].rstrip('/') + '/'
W, H, CS = 2560, 2880, 4
STAIRS = (548, 2178, 652, 2292)      # 台阶：唯一上下高台的通道

m = Image.new('L', (W, H), 0); d = ImageDraw.Draw(m)
# 南面石砌挡土墙：按画面上墙面的上沿（高台边）和下沿（墙脚）描出来，墙面本身站不住
RIM = [(55, 2186), (65, 2198), (120, 2203), (210, 2203), (230, 2200), (290, 2200), (320, 2205), (370, 2208), (380, 2218), (500, 2226), (548, 2228)]
FOOT = [(548, 2292), (450, 2288), (400, 2285), (300, 2282), (230, 2278), (130, 2272), (60, 2252), (52, 2240)]
d.polygon(RIM + FOOT, fill=255)
d.line([(0, 2160), (30, 2170), (58, 2186)], fill=255, width=10)                          # 墙西端往地图边的收口
d.line([(0, 2012), (70, 2020), (160, 2026), (250, 2030), (318, 2046)], fill=255, width=10)  # 北面石块边沿
d.line([(318, 2046), (420, 2086), (500, 2124), (546, 2160)], fill=255, width=10, joint='curve')  # 东北草坡
d.rectangle(STAIRS, fill=0)
# 台阶右侧与顶端靠小路的一边是落差：只能从台阶上端（高台）和下端（小路）进出
d.line([(546, 2162), (600, 2170), (662, 2182), (662, 2292)], fill=255, width=10)
block = np.asarray(m).reshape(H // CS, CS, W // CS, CS).mean((1, 3)) > 40

for name in ('world_walk.png', 'world_enemy.png'):
    g = np.asarray(Image.open(A + name).convert('L')) > 127
    g = g & ~block
    Image.fromarray((g * 255).astype(np.uint8)).save(A + name)
print('ledge cells', int(block.sum()))

if len(sys.argv) > 2:
    base = Image.open(A + 'world.webp').convert('RGB').crop((0, 1800, 800, 2340))
    up = Image.fromarray((block * 255).astype(np.uint8)).resize((W, H), Image.NEAREST).crop((0, 1800, 800, 2340))
    st = Image.new('L', (800, 540), 0); ImageDraw.Draw(st).rectangle((STAIRS[0], STAIRS[1] - 1800, STAIRS[2], STAIRS[3] - 1800), fill=90)
    ov = Image.composite(Image.new('RGB', (800, 540), (255, 0, 0)), base, up.point(lambda v: 140 if v else 0))
    ov = Image.composite(Image.new('RGB', (800, 540), (0, 120, 255)), ov, st)
    ov.save(sys.argv[2])
