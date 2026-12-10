"""生成城镇+森林大地图的可行走遮罩。
用法: python3 make_world_mask.py <tiles目录> <输出目录> [分层森林目录]
给了分层森林目录时：底图的森林部分用「地面+树干」，树冠另存为 world_canopy.webp（画在角色之上），
树干根部做成碰撞。
输出: world.webp（拼好的底图）、world_walk.png（玩家可走）、world_enemy.png（怪物可走：只在森林）、world_ov.png（预览）
遮罩每像素 = 底图 4×4 像素。"""
import json, sys
from collections import deque
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

SRC, OUT = sys.argv[1], sys.argv[2]
L = json.load(open(f'{SRC}/Tile_Layout.json'))
W, H = L['canvas']
img = Image.new('RGB', (W, H))
for t in L['tiles']: img.paste(Image.open(f"{SRC}/{t['file']}").convert('RGB'), (t['x'], t['y']))
LAY = sys.argv[3] if len(sys.argv) > 3 else None
trunk_alpha = None
if LAY:
    LL = json.load(open(f'{LAY}/Tile_Layers.json'))
    ys = [t['y'] for t in LL['tiles']]; CANOPY_Y = min(ys)
    canopy = Image.new('RGBA', (W, H - CANOPY_Y), (0, 0, 0, 0))
    trunk_alpha = Image.new('L', (W, H), 0)
    for t in LL['tiles']:
        f = f"{LAY}/{t['folder']}"
        g = Image.open(f'{f}/01_Ground.png').convert('RGBA'); tr = Image.open(f'{f}/02_Trunks.png').convert('RGBA')
        img.paste(Image.alpha_composite(g, tr).convert('RGB'), (t['x'], t['y']))
        canopy.paste(Image.open(f'{f}/03_Foreground_Canopies.png').convert('RGBA'), (t['x'], t['y'] - CANOPY_Y))
        trunk_alpha.paste(tr.getchannel('A'), (t['x'], t['y']))
    canopy.save(f'{OUT}/world_canopy.webp', quality=88, method=6)
    print('canopy top y', CANOPY_Y)
CS = 4; gw, gh = W // CS, H // CS

def shape(draw_fn):
    m = Image.new('L', (W, H), 0); draw_fn(ImageDraw.Draw(m)); return m
def grid(m, thr=127):  # 下采样：格子过半为白才算
    return np.asarray(m).reshape(gh, CS, gw, CS).mean((1, 3)) > thr
def dil(a, n=1):
    for _ in range(n):
        b = a.copy(); b[1:] |= a[:-1]; b[:-1] |= a[1:]; b[:, 1:] |= a[:, :-1]; b[:, :-1] |= a[:, 1:]; a = b
    return a
def ero(a, n=1): return ~dil(~a, n)

# ---- 城市几何（底图像素）----
CITY_OUTER = (160, 95, 2412, 1298)    # 城墙外沿
CITY_INNER = (210, 190, 2356, 1185)   # 城墙内侧
GATES = [(1245, 0, 1315, 200), (1245, 1170, 1315, 1530),   # 北门、南门（含门外道路）
         (0, 708, 225, 758), (2340, 708, W, 758)]         # 西门、东门
city_outer = grid(shape(lambda d: d.rounded_rectangle(CITY_OUTER, radius=150, fill=255)))
city_inner_m = shape(lambda d: d.rounded_rectangle(CITY_INNER, radius=110, fill=255))

# ---- 城内：识别障碍物（树/草、蓝顶/水、红屋顶、灰石墙、深色木架阴影、黄窗），其余都算路 ----
a = np.asarray(img).astype(int); R, G, B = a[..., 0], a[..., 1], a[..., 2]
lum = (R * 3 + G * 6 + B) / 10
obst = (G >= R - 4) | (B > R - 10) | (lum < 100) | (R - G > 72) | (R - G < 16) | (G - B > 48)
road = (~obst).astype(np.uint8) * 255
m = Image.fromarray(road).filter(ImageFilter.BoxBlur(6)).point(lambda v: 255 if v > 140 else 0)
m = Image.fromarray(np.minimum(np.asarray(m), np.asarray(city_inner_m)))
d = ImageDraw.Draw(m)
# 手动补：主干道、广场、弯曲小路
d.rectangle((215, 708, 2350, 760), fill=255)
d.rectangle((1245, 190, 1315, 1180), fill=255)
d.ellipse((1280 - 215, 733 - 215, 1280 + 215, 733 + 215), fill=255)

# 手动扣：喷泉花坛、教堂、天文台、铁匠铺
d.ellipse((1280 - 135, 725 - 135, 1280 + 135, 725 + 120), fill=0)
for b in [(860, 150, 1225, 352), (1545, 140, 1717, 330)]: d.rectangle(b, fill=0)   # 教堂、天文台的浅色石墙
city = grid(m)
# 只保留与广场连通的部分（先膨胀 2 格跨过路缘细线再判断）
inner = grid(city_inner_m)
bridge = dil(city, 2) & inner
seen = np.zeros_like(city); q = deque([(1000 // CS, 1280 // CS)]); seen[q[0]] = True
while q:
    y, x = q.popleft()
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < gh and 0 <= nx < gw and (bridge[ny, nx] or city[ny, nx]) and not seen[ny, nx]:
            seen[ny, nx] = True; q.append((ny, nx))
city = ero(dil(city & seen)) & inner   # 闭运算：填平路缘细线
# 颜色识别不到、但确实是路的地方：在连通过滤之后直接加上
add = Image.new('L', (W, H), 0); da = ImageDraw.Draw(add)
da.line([(1833, 310), (1892, 310), (1942, 333), (1950, 375), (1917, 400), (1833, 408), (1800, 433), (1825, 462), (1892, 471),
         (1925, 492), (1917, 525), (1900, 545)], fill=255, width=40, joint='curve')   # 弯曲小路
for r in [(1400, 298, 1870, 325),   # 天文台前平台
          (1400, 383, 1720, 402),   # 右侧台阶上方走道
          (1530, 395, 1640, 535),   # 右侧台阶
          (1630, 505, 1960, 545),   # 弯路下方横街
          (395, 915, 690, 1170)]:   # 市集空地
    da.rectangle(r, fill=255)
city |= grid(add, 60)

# ---- 森林：城墙外全部可走，池塘除外 ----
forest = ~dil(city_outer, 1)
pond = grid(shape(lambda d: d.ellipse((205, 1650, 470, 1825), fill=255)))
forest &= ~pond
if trunk_alpha is not None:
    # 树干碰撞：每棵树干只取最下面 ~35%（根部），角色可以从树干后面走过
    tg = np.asarray(trunk_alpha).reshape(gh, CS, gw, CS).max((1, 3)) > 100
    seen_t = np.zeros_like(tg); trunk_block = np.zeros_like(tg)
    for y0, x0 in zip(*np.nonzero(tg)):
        if seen_t[y0, x0]: continue
        comp = []; q = deque([(y0, x0)]); seen_t[y0, x0] = True
        while q:
            y, x = q.popleft(); comp.append((y, x))
            for dy in (-1, 0, 1):
                for dx in (-1, 0, 1):
                    ny, nx = y + dy, x + dx
                    if 0 <= ny < gh and 0 <= nx < gw and tg[ny, nx] and not seen_t[ny, nx]: seen_t[ny, nx] = True; q.append((ny, nx))
        ys_ = [c[0] for c in comp]; top, bot = min(ys_), max(ys_)
        if bot - top < 3: continue                      # 太小的碎片忽略
        cut = bot - max(2, round((bot - top) * 0.35))
        for y, x in comp:
            if y >= cut: trunk_block[y, x] = True
    forest &= ~trunk_block
    print('trunk blocks', int(trunk_block.sum()))

gates = grid(shape(lambda d: [d.rectangle(g, fill=255) for g in GATES]))
walk = city | forest | gates
# 怪物：只在森林，离城墙至少 ~60px
enemy = forest & ~dil(city_outer, 15) & ~gates

Image.fromarray((walk * 255).astype(np.uint8)).save(f'{OUT}/world_walk.png')
Image.fromarray((enemy * 255).astype(np.uint8)).save(f'{OUT}/world_enemy.png')
img.save(f'{OUT}/world.webp', quality=90, method=6)
# 预览：红=玩家可走（城内），蓝=怪物区
up = lambda g: Image.fromarray((g * 255).astype(np.uint8)).resize((W, H), Image.NEAREST)
ov = Image.composite(Image.new('RGB', (W, H), (255, 0, 0)), img, up(walk & ~enemy).point(lambda v: 110 if v else 0))
ov = Image.composite(Image.new('RGB', (W, H), (0, 80, 255)), ov, up(enemy).point(lambda v: 70 if v else 0))
ov.resize((W // 2, H // 2)).save(f'{OUT}/world_ov.png')
print('grid', gw, gh, 'walk', walk.mean().round(3), 'enemy', enemy.mean().round(3))
