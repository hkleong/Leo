"""按道路规划图生成城内的可行走遮罩。
规划图（tools/town_road_plan.png，2560×1440，和城镇底图像素一一对应）是在纯地面上着色标出的：
  蓝 = 主路，浅绿 = 可走的路面，黄 = 台阶与弯曲小路，其余（砖红色宅地、城墙、喷泉）不可走。
城墙外（森林、城门外的路）沿用原来的遮罩。

用法: python3 -I make_town_roads.py <道路规划图> <原 world_walk.png> <原 world_enemy.png> <输出目录>
"""
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

plan_path, walk_in, enemy_in, out = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4].rstrip('/') + '/'
W, H, CS = 2560, 1440, 4
gh, gw = H // CS, W // CS

plan = Image.open(plan_path).convert('RGB')
assert plan.size == (W, H), plan.size
a = np.asarray(plan).astype(np.int32)
R, G, B = a[..., 0], a[..., 1], a[..., 2]
blue = B > R + 40
green = (G > R + 15) & (B > 100)
yellow = (R > 190) & (B < 95) & (R - B > 110)
ok = (blue | green | yellow).astype(np.uint8) * 255
ok = np.asarray(Image.fromarray(ok).filter(ImageFilter.BoxBlur(2))) > 127     # 去掉描边、地砖缝的噪点

# 城墙外沿以内用规划图；城门洞也算在内（规划图里城门的蓝色路一直通到外面）
city = Image.new('L', (W, H), 0)
ImageDraw.Draw(city).rounded_rectangle((160, 95, 2412, 1298), radius=150, fill=255)
city = np.asarray(city) > 127

road = ok.reshape(gh, CS, gw, CS).mean((1, 3)) > 0.5
inside = city.reshape(gh, CS, gw, CS).mean((1, 3)) > 0.5
print('town walkable cells', int((road & inside).sum()), 'of', int(inside.sum()))

walk = np.asarray(Image.open(walk_in).convert('L')) > 127
enemy = np.asarray(Image.open(enemy_in).convert('L')) > 127
top = walk[:gh].copy(); top[inside] = road[inside]
walk = walk.copy(); walk[:gh] = top
enemy = enemy.copy(); enemy[:gh][inside] = False          # 怪物不进城
Image.fromarray((walk * 255).astype(np.uint8)).save(out + 'world_walk.png')
Image.fromarray((enemy * 255).astype(np.uint8)).save(out + 'world_enemy.png')

# 预览：规划图上，可走处原色、不可走处压暗
up = Image.fromarray((walk[:gh] * 255).astype(np.uint8)).resize((W, H), Image.NEAREST)
Image.composite(plan, Image.eval(plan, lambda v: v // 3), up).resize((W // 2, H // 2)).save(out + 'roads_ov.png')
