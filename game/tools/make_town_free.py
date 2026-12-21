"""城内可走区域：和森林一样随处可走，只有物件（房子、城墙、喷泉、摊位、树）的根部挡路。
根部遮罩由 make_town_props.py 输出（town_roots.png，底图像素）。
城墙外和城门洞沿用原来的可走图；城内怪物仍然进不来。

用法: python3 -I make_town_free.py <town_roots.png> <world_walk.png> <world_enemy.png> <输出目录> [预览底图]
"""
import sys
import numpy as np
from PIL import Image, ImageDraw

roots_p, walk_in, enemy_in, out = sys.argv[1:5]
out = out.rstrip('/') + '/'
W, H, CS = 2560, 1440, 4
gh, gw = H // CS, W // CS
GATES = [(1150, 15, 1410, 215), (1150, 1130, 1410, 1300), (70, 550, 240, 812), (2320, 550, 2490, 812)]

roots = np.asarray(Image.open(roots_p).convert('L')) > 127
assert roots.shape == (H, W)
blocked = roots.reshape(gh, CS, gw, CS).mean((1, 3)) > 0.2

city = Image.new('L', (W, H), 0)
ImageDraw.Draw(city).rounded_rectangle((160, 95, 2412, 1298), radius=150, fill=255)
inside = (np.asarray(city) > 127).reshape(gh, CS, gw, CS).mean((1, 3)) > 0.5
for x0, y0, x1, y1 in GATES:   # 城门洞：保留原来的（按道路规划图）
    inside[y0 // CS:y1 // CS, x0 // CS:x1 // CS] = False

walk_im = Image.open(walk_in).convert('L'); walk = np.asarray(walk_im) > 127
enemy = np.asarray(Image.open(enemy_in).convert('L')) > 127
top = walk[:gh].copy()
top[inside] = ~blocked[inside]
walk = walk.copy(); walk[:gh] = top
print('town walkable cells', int(top[inside].sum()), 'of', int(inside.sum()))
Image.fromarray(walk.astype(np.uint8) * 255).save(out + 'world_walk.png')
enemy = enemy.copy(); enemy[:gh][inside] = False
Image.fromarray(enemy.astype(np.uint8) * 255).save(out + 'world_enemy.png')

if len(sys.argv) > 5:   # 预览：不能走的格子压暗、标红
    base = np.asarray(Image.open(sys.argv[5]).convert('RGB').crop((0, 0, W, H))).astype(float)
    m = np.kron(~top, np.ones((CS, CS), bool))
    base[m] = base[m] * 0.35 + np.array([255, 0, 0]) * 0.65
    Image.fromarray(base.astype(np.uint8)).resize((W // 2, H // 2)).save(out + 'free_ov.png')
