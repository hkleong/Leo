"""把分层城镇（Lantern_Town_Layered）的前景拆成：
  1) 城墙外的大片森林树冠 -> 并入 world_canopy.webp（整张 2560x2880，画在角色之上）
  2) 城内的树木/灌木 -> 按底边 y 排序的前景小图（world_props.webp 图集 + world_props.json）
前景层里还混有广场地砖、花园小路等平铺物，所以城内只取“植物”像素，避免把地面盖到人身上。

用法: python3 -I make_town_props.py <分层城镇目录> <现有 world_canopy.webp(森林, y=1440 起)> <输出目录>
"""
import json, sys
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

src, forest_canopy, out = sys.argv[1].rstrip('/') + '/', sys.argv[2], sys.argv[3].rstrip('/') + '/'
meta = json.load(open(src + 'Tile_Layers.json'))
W, H = 2560, 1440


def layer(name):
    im = Image.new('RGBA', (W, H))
    for t in meta['tiles']:
        im.paste(Image.open(f"{src}{t['folder']}/{name}.png").convert('RGBA'), (t['x'], t['y']))
    return im


L3, L4 = layer('03_Trunks_and_Decor'), layer('04_Foreground_Canopies')
fg = Image.alpha_composite(L3, L4)
A3, A4 = np.asarray(L3)[..., 3] > 0, np.asarray(L4)[..., 3] > 0
FG = np.asarray(fg).copy()


def label(mask, cell=4):
    """在 cell 降采样网格上做 4 连通标记，返回 (标签图, [(id, x0, y0, x1, y1, count)])"""
    g = mask.reshape(H // cell, cell, W // cell, cell).any((1, 3))
    gh, gw = g.shape
    lab = np.zeros(g.shape, np.int32)
    comps = []
    for y in range(gh):
        for x in range(gw):
            if g[y, x] and not lab[y, x]:
                n = len(comps) + 1
                q = deque([(y, x)]); lab[y, x] = n
                y0 = y1 = y; x0 = x1 = x; cnt = 0
                while q:
                    cy, cx = q.popleft(); cnt += 1
                    y0, y1, x0, x1 = min(y0, cy), max(y1, cy), min(x0, cx), max(x1, cx)
                    for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < gh and 0 <= nx < gw and g[ny, nx] and not lab[ny, nx]:
                            lab[ny, nx] = n; q.append((ny, nx))
                comps.append((n, x0 * cell, y0 * cell, x1 * cell + cell, y1 * cell + cell, cnt))
    return lab.repeat(cell, 0).repeat(cell, 1), comps


# 1) 城墙外森林：前景层里面积最大的几块连通区域（四个角的大森林）
lab, comps = label(A3 | A4)
outer_ids = [c[0] for c in comps if c[5] > 8000]
outer = np.isin(lab, outer_ids)
print('outer forest comps', len(outer_ids))

top = np.zeros((H, W, 4), np.uint8)
L4a = np.asarray(L4)
top[outer & A4] = L4a[outer & A4]
fc = Image.open(forest_canopy).convert('RGBA')
assert fc.size == (W, 1440), fc.size
canopy = Image.new('RGBA', (W, 2880))
canopy.paste(Image.fromarray(top), (0, 0))
canopy.paste(fc, (0, 1440))
canopy.save(out + 'world_canopy.webp', quality=88, alpha_quality=90, method=6)

# 2) 城内植物
C = FG.astype(int)
R, G, B = C[..., 0], C[..., 1], C[..., 2]
fol = (A3 | A4) & (G > R + 6) & (G > B + 25) & ~outer
# 叶子的暗部/描边颜色不满足条件，膨胀一点再与图层取交集把洞补上
dil = np.asarray(Image.fromarray(fol.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(7))) > 0
plant = dil & (A3 | A4) & ~outer
plab, pcomps = label(plant)
props = []
for n, x0, y0, x1, y1, cnt in pcomps:
    if cnt < 12:  # 零碎小草不要
        continue
    # 矮小的一整块按底边排序；很高的（花园那种连成片的）切成横条，每条按自己的底边排序
    strips = [(y0, y1)] if y1 - y0 <= 170 else [(y, min(y + 32, y1)) for y in range(y0, y1, 32)]
    for sy0, sy1 in strips:
        m = (plab[sy0:sy1, x0:x1] == n)
        if m.sum() < 40:
            continue
        ys, xs = np.nonzero(m)
        bx0, bx1, by0, by1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        crop = FG[sy0:sy1, x0:x1][by0:by1, bx0:bx1].copy()
        crop[..., 3] = np.where(m[by0:by1, bx0:bx1], crop[..., 3], 0)
        props.append((crop, x0 + bx0, sy0 + by0, sy0 + by1))

# 3) 城门：取结构层里城门本身的像素（门洞是透明的），按城墙前沿排序。
#    以前用底图矩形，门洞里的路面会被画到穿门而过的人身上。
ST = np.asarray(layer('02_Structures'))
for (x0, y0, x1, y1), base in [((1150, 15, 1410, 215), 178),     # 北门
                               ((1150, 1130, 1410, 1300), 1292), # 南门
                               ((60, 560, 260, 760), 790),       # 西门
                               ((2300, 560, 2500, 760), 790)]:   # 东门
    crop = ST[y0:y1, x0:x1].copy()
    ys, xs = np.nonzero(crop[..., 3] > 0)
    bx0, bx1, by0, by1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    props.append((crop[by0:by1, bx0:bx1], x0 + bx0, y0 + by0, base))

# 货架法打包成图集
props.sort(key=lambda p: -p[0].shape[0])
AW, x, y, rowh, placed = 1024, 0, 0, 0, []
for crop, wx, wy, base in props:
    h, w = crop.shape[:2]
    if x + w > AW:
        x, y, rowh = 0, y + rowh + 1, 0
    placed.append((crop, x, y, wx, wy, base))
    x += w + 1; rowh = max(rowh, h)
AH = y + rowh
atlas = np.zeros((AH, AW, 4), np.uint8)
for crop, ax, ay, *_ in placed:
    h, w = crop.shape[:2]
    atlas[ay:ay + h, ax:ax + w] = crop
Image.fromarray(atlas).save(out + 'world_props.webp', quality=90, alpha_quality=95, method=6)
# 每项: [图集x, 图集y, 宽, 高, 世界x, 世界y, 底边y]（底图像素）
json.dump([[int(v) for v in (ax, ay, c.shape[1], c.shape[0], wx, wy, base)] for c, ax, ay, wx, wy, base in placed],
          open(out + 'world_props.json', 'w'), separators=(',', ':'))
print('props', len(placed), 'atlas', AW, AH)
