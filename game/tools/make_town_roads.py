"""用分层城镇的 ALT_Clean_Ground（纯地面）重做城内道路的可行走遮罩。
纯地面上每块宅地都被一圈浅黄色路缘石围住：先把路缘石识别出来当墙，
再从广场开始洪水填充，能走到的铺装区域就是道路；被路缘围住的宅地不可走。
城外（森林）、城门部分沿用原 world_walk.png。

用法: python3 -I make_town_roads.py <分层城镇目录> <原 world_walk.png> <原 world_enemy.png> <输出目录>
"""
import json, sys
from collections import deque
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

src, walk_in, enemy_in, out = sys.argv[1].rstrip('/') + '/', sys.argv[2], sys.argv[3], sys.argv[4].rstrip('/') + '/'
meta = json.load(open(src + 'Tile_Layers.json'))
W, H = 2560, 1440          # 城镇部分（世界上半张）
CS = 4

ground = Image.new('RGB', (W, H))
for t in meta['tiles']:
    ground.paste(Image.open(f"{src}{t['folder']}/ALT_Clean_Ground.png").convert('RGB'), (t['x'], t['y']))
a = np.asarray(ground).astype(np.int32)
R, G, B = a[..., 0], a[..., 1], a[..., 2]

# 1) 路缘石：偏黄、偏亮的像素，并且沿某个方向连成长条（地砖的高光是零散的点，连不成线）
bright = ((G - B > 42) & ((R + G + B) / 3 > 165)).astype(np.float32)
def shift(x, dy, dx):
    o = np.zeros_like(x)
    o[max(-dy, 0):H + min(-dy, 0), max(-dx, 0):W + min(-dx, 0)] = x[max(dy, 0):H + min(dy, 0), max(dx, 0):W + min(dx, 0)]
    return o
L = 12
score = np.zeros_like(bright)
for dy, dx in ((0, 1), (1, 0), (1, 1), (1, -1)):
    score = np.maximum(score, sum(shift(bright, dy * k, dx * k) for k in range(-L, L + 1)) / (2 * L + 1))
curb_px = score > 0.45

gh, gw = H // CS, W // CS
def grid(m, thr=0.5): return m.reshape(gh, CS, gw, CS).mean((1, 3)) > thr
def dil(x, n=1):
    for _ in range(n):
        b = x.copy(); b[1:] |= x[:-1]; b[:-1] |= x[1:]; b[:, 1:] |= x[:, :-1]; b[:, :-1] |= x[:, 1:]; x = b
    return x
def ero(x, n=1): return ~dil(~x, n)
def shape(fn):
    m = Image.new('L', (W, H), 0); fn(ImageDraw.Draw(m)); return np.asarray(m) > 127

curb = dil(grid(curb_px, 0.3), 1)          # 膨胀一格，把虚线状的路缘缝隙封上
inner = grid(shape(lambda d: d.rounded_rectangle((210, 190, 2356, 1185), radius=110, fill=255)))
fountain = grid(shape(lambda d: d.ellipse((1280 - 135, 725 - 135, 1280 + 135, 725 + 120), fill=255)), 0.3)

# 2) 从广场洪水填充
free = inner & ~curb
seen = np.zeros_like(free)
q = deque([(1000 // CS, 1280 // CS)]); seen[q[0]] = True
while q:
    y, x = q.popleft()
    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < gh and 0 <= nx < gw and free[ny, nx] and not seen[ny, nx]:
            seen[ny, nx] = True; q.append((ny, nx))

# 3) 道路里的零星噪点（被误判成路缘的地砖）会留下小洞：面积小的没走到区域直接填上
holes = inner & ~seen
lab = np.zeros(holes.shape, np.int32); n = 0
for y0, x0 in zip(*np.nonzero(holes)):
    if lab[y0, x0]: continue
    n += 1; comp = [(y0, x0)]; lab[y0, x0] = n; q = deque(comp)
    while q:
        y, x = q.popleft()
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ny, nx = y + dy, x + dx
            if 0 <= ny < gh and 0 <= nx < gw and holes[ny, nx] and not lab[ny, nx]:
                lab[ny, nx] = n; comp.append((ny, nx)); q.append((ny, nx))
    if len(comp) < 120:
        for c in comp: seen[c] = True
road = dil(seen, 1) & inner      # 往外扩一格：路边的路缘石本身也能踩
# 肯定是路的地方（广场同心圆、台阶纹路会被误认成路缘）：主干道与广场直接补上
road |= grid(shape(lambda d: [d.rectangle((196, 708, 2370, 760), fill=255), d.rectangle((1245, 190, 1315, 1180), fill=255),
                              d.ellipse((1280 - 215, 733 - 215, 1280 + 215, 733 + 215), fill=255)]), 0.3) & inner

# 5) 路上的物件：结构层/装饰层里、并且和纯地面差别很大的像素（摊位、路灯、长椅、栅栏……）。
#    台阶在纯地面上也画着，差别小，所以仍然能走。树冠层不算（人可以从树冠下走过）。
full = Image.new('RGBA', (W, H))
objA = Image.new('L', (W, H), 0)
for t in meta['tiles']:
    tile = Image.new('RGBA', (1280, 720))
    for n in meta['layer_order_bottom_to_top']:
        tile = Image.alpha_composite(tile, Image.open(f"{src}{t['folder']}/{n}").convert('RGBA'))
    full.paste(tile, (t['x'], t['y']))
    st = Image.open(f"{src}{t['folder']}/02_Structures.png").getchannel('A')
    tr = Image.open(f"{src}{t['folder']}/03_Trunks_and_Decor.png").getchannel('A')
    objA.paste(Image.fromarray(np.maximum(np.asarray(st), np.asarray(tr))), (t['x'], t['y']))
diff = np.abs(np.asarray(full.convert('RGB')).astype(np.int32) - a).mean(2).astype(np.uint8)
diff = np.asarray(Image.fromarray(diff).filter(ImageFilter.BoxBlur(3))) > 45
fa = np.asarray(full.convert('RGB')).astype(np.int32); fR, fG, fB = fa[..., 0], fa[..., 1], fa[..., 2]
flum = (fR * 3 + fG * 6 + fB) / 10
# 不像铺装的颜色：绿植、蓝顶/水、深色木头和阴影、红屋顶、灰石、黄色窗光
not_paving = (fG >= fR - 4) | (fB > fR - 10) | (flum < 100) | (fR - fG > 72) | (fR - fG < 16) | (fG - fB > 48)
not_paving = np.asarray(Image.fromarray(not_paving.astype(np.uint8) * 255).filter(ImageFilter.BoxBlur(3))) > 110
obj = grid((np.asarray(objA) > 127) & diff & not_paving, 0.4)
road &= ~obj
# 台阶的明暗和纯地面差别大，会被误扣：三段台阶与两条主干道强制可走
road |= grid(shape(lambda d: [d.rectangle(r, fill=255) for r in [
    (918, 398, 1035, 525),      # 教堂前左侧台阶
    (1525, 392, 1642, 525),     # 天文台前右侧台阶
    (1245, 190, 1315, 1180),    # 南北大道（含中间台阶）
    (196, 708, 2370, 760)]]), 0.3) & inner
# 灰色石板路（颜色像石墙）：天文台平台、弯曲小路及其上下走道
extra = Image.new('L', (W, H), 0); de = ImageDraw.Draw(extra)
de.line([(1833, 310), (1892, 310), (1942, 333), (1950, 375), (1917, 400), (1833, 408), (1800, 433), (1825, 462), (1892, 471),
         (1925, 492), (1917, 525), (1900, 545)], fill=255, width=40, joint='curve')
for r in [(1400, 298, 1870, 325), (1400, 383, 1720, 402), (1630, 505, 1960, 545)]:
    de.rectangle(r, fill=255)
road |= grid(np.asarray(extra) > 127, 0.3) & inner
road &= ~fountain                # 喷泉与周围花坛
print('object cells removed', int((obj & inner).sum()))
print('road cells', int(road.sum()), 'of inner', int(inner.sum()))

# 4) 合成：城内换成新道路，城外/城门沿用原遮罩
walk = np.asarray(Image.open(walk_in).convert('L')) > 127
enemy = np.asarray(Image.open(enemy_in).convert('L')) > 127
top = walk[:gh].copy()
top[inner] = road[inner]
walk = walk.copy(); walk[:gh] = top
Image.fromarray((walk * 255).astype(np.uint8)).save(out + 'world_walk.png')
Image.fromarray((enemy * 255).astype(np.uint8)).save(out + 'world_enemy.png')

# 预览：红=可走，黄=识别出的路缘
up = lambda g: Image.fromarray((g * 255).astype(np.uint8)).resize((W, H), Image.NEAREST)
ov = Image.composite(Image.new('RGB', (W, H), (255, 0, 0)), ground, up(walk[:gh]).point(lambda v: 110 if v else 0))
ov.resize((W // 2, H // 2)).save(out + 'roads_ov_ground.png')
ov = Image.composite(Image.new('RGB', (W, H), (255, 0, 0)), full.convert('RGB'), up(walk[:gh]).point(lambda v: 110 if v else 0))
ov = Image.composite(Image.new('RGB', (W, H), (255, 230, 0)), ov, up(curb).point(lambda v: 90 if v else 0))
ov.resize((W // 2, H // 2)).save(out + 'roads_ov.png')
