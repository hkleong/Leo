"""合成整张世界地图的可走图（每格 2 个底图像素，1280x1440）：
  - 城内（城墙圆角矩形内、城门以外）：只有 town_roots.png 里物件根部的细线挡人；
  - 野外（y≥1440）：只有 forest_roots.png 里树干/石头/水边/高台的细线挡人；
  - 城门洞：沿用原来的可走图（base_*_4px.png，每格 4 像素），实心块只留一圈边。
细线保证 4 连通（斜着相接的地方补一格），人斜着走也钻不过去。
  - 城墙外、城门外那片密林（y<1440）：只有 outer_roots.png 里树干根部的细线挡人；城墙外沿画一条细线把城围住。
被线围住、走不进去的空心（比如石台墙面）在可走图里仍算可走（画出来只剩细线），但怪物图只保留走得到的地方。

用法: python3 -I make_world_walk.py <town_roots.png> <forest_roots.png> <base_walk_4px.png> <base_enemy_4px.png> <输出目录> [预览.png 底图] [outer_roots.png]
"""
import sys
from collections import deque
import numpy as np
from PIL import Image, ImageDraw

town_p, forest_p, bw_p, be_p, out = sys.argv[1:6]
out = out.rstrip('/') + '/'
W, H, CS = 2560, 2880, 2
gw, gh = W // CS, H // CS
TOWN_H = 1440
START = (1280, 1000)
GATES = [(1150, 15, 1410, 215), (1150, 1130, 1410, 1300), (70, 550, 240, 812), (2320, 550, 2490, 812)]


def cells(px):   # 底图像素 -> 格子：格子里有任何一个像素是线就算线
    h, w = px.shape
    return px.reshape(h // CS, CS, w // CS, CS).any((1, 3))


town = np.asarray(Image.open(town_p).convert('L')) > 127
forest = np.asarray(Image.open(forest_p).convert('L')) > 127
assert town.shape == (TOWN_H, W) and forest.shape == (H - TOWN_H, W)
up = lambda p: np.kron(np.asarray(Image.open(p).convert('L')) > 127, np.ones((2, 2), bool))
base_w, base_e = up(bw_p), up(be_p)
assert base_w.shape == (gh, gw)

city = Image.new('L', (W, TOWN_H), 0)
ImageDraw.Draw(city).rounded_rectangle((160, 95, 2412, 1298), radius=150, fill=255)
inside = (np.asarray(city) > 127).reshape(TOWN_H // CS, CS, gw, CS).mean((1, 3)) > 0.5
for x0, y0, x1, y1 in GATES:
    inside[y0 // CS:y1 // CS, x0 // CS:x1 // CS] = False

blocked = ~base_w
th = TOWN_H // CS
top = blocked[:th]
top[inside] = cells(town)[inside]
gm0 = np.zeros((gh, gw), bool)
for x0, y0, x1, y1 in GATES:
    gm0[y0 // CS:y1 // CS, x0 // CS:x1 // CS] = True
if len(sys.argv) > 8:   # 城墙外密林：树干细线 + 城墙外沿一条细线
    outer_r = np.asarray(Image.open(sys.argv[8]).convert('L')) > 127
    wall = Image.new('L', (W, TOWN_H), 0)
    ImageDraw.Draw(wall).rounded_rectangle((160, 95, 2412, 1298), radius=150, outline=255, width=3)
    wl = cells(np.asarray(wall) > 127)
    outside = ~inside & ~gm0[:th]
    top[outside] = (cells(outer_r) | wl)[outside]
    top |= wl & ~gm0[:th]          # 城墙外沿那条线不管落在哪边都要有
blocked[th:] = cells(forest)

# 城门洞一带沿用旧图的实心块，只留贴着可走格的一圈边（变成细线）
gm = gm0
free = ~blocked
nb = np.zeros_like(blocked)
nb[1:] |= free[:-1]; nb[:-1] |= free[1:]; nb[:, 1:] |= free[:, :-1]; nb[:, :-1] |= free[:, 1:]
blocked[gm & blocked & ~nb] = False

# 4 连通：两个线格只在斜角相接时，补上一格，防止斜穿
for _ in range(2):
    a, b = blocked[:-1, :-1], blocked[1:, 1:]
    c, d = blocked[:-1, 1:], blocked[1:, :-1]
    blocked[:-1, 1:] |= a & b & ~c & ~d
    blocked[1:, 1:] |= c & d & ~a & ~blocked[1:, 1:]

walk = ~blocked
sy, sx = START[1] // CS, START[0] // CS
assert walk[sy, sx], 'start blocked'
seen = np.zeros_like(walk); seen[sy, sx] = True; q = deque([(sy, sx)])
while q:
    y, x = q.popleft()
    for ny, nx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
        if 0 <= ny < gh and 0 <= nx < gw and walk[ny, nx] and not seen[ny, nx]:
            seen[ny, nx] = True; q.append((ny, nx))
print('walkable', int(walk.sum()), 'reachable', int(seen.sum()))
enemy = seen.copy()
enemy[:th][inside] = False
enemy[:th][gm0[:th]] = False
walk = walk.copy()
Image.fromarray(walk.astype(np.uint8) * 255).save(out + 'world_walk.png', optimize=True)
Image.fromarray(enemy.astype(np.uint8) * 255).save(out + 'world_enemy.png', optimize=True)

if len(sys.argv) > 7:
    base = np.asarray(Image.open(sys.argv[7]).convert('RGB')).copy()
    edge = np.zeros_like(walk)   # 只画人实际碰得到的那圈线
    edge[1:] |= walk[:-1]; edge[:-1] |= walk[1:]; edge[:, 1:] |= walk[:, :-1]; edge[:, :-1] |= walk[:, 1:]
    m = np.kron(~walk & edge, np.ones((CS, CS), bool))
    base[m] = (base[m] * 0.3 + np.array([255, 0, 0]) * 0.7).astype(np.uint8)
    Image.fromarray(base).save(sys.argv[6])
