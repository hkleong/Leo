"""把分层城镇（Lantern_Town_Layered）的前景拆成：
  1) 城墙外的大片森林树冠 -> 并入 world_canopy.webp（整张 2560x2880，画在角色之上）
  2) 城内的树木/灌木 -> 按底边 y 排序的前景小图（world_props.webp 图集 + world_props.json）
前景层里还混有广场地砖、花园小路等平铺物，所以城内只取“植物”像素，避免把地面盖到人身上。

用法: python3 -I make_town_props.py <分层城镇目录> <现有 world_canopy.webp(森林, y=1440 起)> <输出目录>
"""
import json, os, sys
from collections import deque
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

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
    h0, w0 = mask.shape
    ph, pw = -h0 % cell, -w0 % cell
    if ph or pw: mask = np.pad(mask, ((0, ph), (0, pw)))
    g = mask.reshape(mask.shape[0] // cell, cell, mask.shape[1] // cell, cell).any((1, 3))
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
    return lab.repeat(cell, 0).repeat(cell, 1)[:h0, :w0], comps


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

# 2) 城内植物（现在不用：城里的树不挡人，PLANTS=1 可以重新打开）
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
        if os.environ.get("PLANTS") == "1": props.append((crop, x0 + bx0, sy0 + by0, sy0 + by1))

# 3) 城门：取结构层里城门本身的像素，按城墙前沿排序。
#    结构层里南北门的门洞被抠成了三角形，和画面上的拱门对不上：先把三角形补回（用合成图的像素），
#    再按真正的拱形（矩形 + 半椭圆）挖出门洞。门洞透明，人走在门洞里只被拱顶挡住头部。
ST = np.asarray(layer('02_Structures'))
COMP = np.asarray(Image.alpha_composite(Image.alpha_composite(layer('01_Ground'), layer('02_Structures')), fg))
clean = Image.new('RGB', (W, H))
for t in meta['tiles']:
    clean.paste(Image.open(f"{src}{t['folder']}/ALT_Clean_Ground.png").convert('RGB'), (t['x'], t['y']))
dg = np.abs(COMP[..., :3].astype(np.int32) - np.asarray(clean).astype(np.int32)).mean(2).astype(np.uint8)
dg = np.asarray(Image.fromarray(dg).filter(ImageFilter.BoxBlur(3))) > 45
GATES = [  # 区域, 排序底边, 需要补实的墙面多边形, 拱门 (中心x, 拱顶y, 起拱y, 半宽)
    ((1150, 15, 1410, 215), 178, [(1236, 100), (1324, 100), (1324, 171), (1236, 171)], (1280, 126, 151, 33)),     # 北门
    ((1150, 1130, 1410, 1300), 1292, [(1228, 1288), (1228, 1208), (1281, 1175), (1334, 1208), (1334, 1288)], (1283, 1234, 1259, 34)),  # 南门
    # 东西门是一座塔楼，路从塔身底下穿过：整座塔（到路的下沿）做成一块，
    # 排序底边放在路下沿之下，人走在塔底下时整个人藏进塔里，不会一半露出来。
    ((70, 550, 240, 812), 818, None, [(160, 550), (212, 550), (212, 588), (226, 598), (226, 650), (208, 652), (210, 672), (228, 676),
        (228, 718), (210, 722), (214, 742), (214, 812), (93, 812), (93, 740), (86, 740), (86, 646), (122, 640), (122, 598), (160, 588)]),   # 西门塔楼
    ((2320, 550, 2490, 812), 818, None, [(2360, 550), (2400, 550), (2400, 590), (2440, 598), (2440, 645), (2474, 640), (2474, 740), (2464, 740),
        (2464, 812), (2346, 812), (2346, 730), (2354, 725), (2330, 720), (2330, 668), (2340, 660), (2334, 650), (2334, 598), (2360, 590)]),   # 东门塔楼
]
for (x0, y0, x1, y1), base, wall, arch in GATES:
    crop = ST[y0:y1, x0:x1].copy()
    if not wall:   # 塔楼轮廓按画面描出来，整块用画面像素（城垛缺口也补上，人走在塔底下整个藏进去）
        pm = Image.new('L', (x1 - x0, y1 - y0), 0)
        ImageDraw.Draw(pm).polygon([(px - x0, py - y0) for px, py in arch], fill=255)
        crop = np.where((np.asarray(pm) > 0)[..., None], COMP[y0:y1, x0:x1], 0).astype(np.uint8)
    if wall:
        hole = Image.new('L', (x1 - x0, y1 - y0), 0); dh = ImageDraw.Draw(hole)
        fill = Image.new('L', (x1 - x0, y1 - y0), 0)
        ImageDraw.Draw(fill).polygon([(px - x0, py - y0) for px, py in wall], fill=255)
        cx, top, spring, rx = arch
        dh.rectangle((cx - rx - x0, spring - y0, cx + rx - x0, y1 - y0), fill=255)
        dh.ellipse((cx - rx - x0, top - y0, cx + rx - x0, spring + (spring - top) - y0), fill=255)
        fillm = np.asarray(fill) > 0
        crop[fillm] = COMP[y0:y1, x0:x1][fillm]
        cc = COMP[y0:y1, x0:x1].astype(np.int32); cR, cG, cB = cc[..., 0], cc[..., 1], cc[..., 2]
        clum = (cR * 3 + cG * 6 + cB) / 10
        paving = (clum > 135) & (cR - cG > 18) & (cR - cG < 75) & (cG - cB < 45) & (cG > cB)
        paving = np.asarray(Image.fromarray(paving.astype(np.uint8) * 255).filter(ImageFilter.BoxBlur(2))) > 150
        crop[(np.asarray(hole) > 0) & paving, 3] = 0   # 门洞里看得见的路面才透明；上方木梁和两侧木框照样挡人
    ys, xs = np.nonzero(crop[..., 3] > 0)
    bx0, bx1, by0, by1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
    props.append((crop[by0:by1, bx0:bx1], x0 + bx0, y0 + by0, base))
    if wall and len(sys.argv) > 4:  # 预览
        v = Image.alpha_composite(Image.new('RGBA', crop.shape[1::-1], (255, 0, 255, 255)), Image.fromarray(crop))
        v.crop((1216 - x0, 75 if y0 < 100 else 25, 1348 - x0, y1 - y0)).resize((300, 270), Image.NEAREST).save(sys.argv[4] + f'_{y0}.png')

# 4) 城内建筑（结构层）：按“每列落地位置”排序。
#    俯视角里房子在每一列是一段连续像素，最下端就是它在这一列落地的 y；
#    人的脚在这个 y 之上（在房子后面）时，房子盖住人。落地位置相近（8px 内）且相连的像素合成一块。
#    结构层里和纯地面几乎一样的像素（平台铺地、台阶）不算，免得把站在平台上的人盖住。
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from colruns import column_runs
gate_mask = np.zeros((H, W), bool)
for (gx0, gy0, gx1, gy1), *_ in GATES: gate_mask[gy0:gy1, gx0:gx1] = True
# 能不能走只看道路规划图；这里只管画面前后：人走到房子后面（屋檐伸到路上那段）时屋顶盖在人上面。BUILDINGS=0 可关掉
occ = (ST[..., 3] > 0) & dg & ~gate_mask & ~outer & (os.environ.get('BUILDINGS', '1') == '1')
# 前后按道路规划图里的地块来算：结构像素往下找最近的地块（不能走的格子，160px 内），
# 以这块地块的下沿作为它的“落地”位置。人在地块下沿之上（房子后面）就被盖住，在下沿之下（房子前面）就盖住房子。
# 下方 160px 内没有地块的像素（路面上的灯柱、栏杆的地面部分等）不挡人。
plan = np.asarray(Image.open(os.environ.get('PLAN', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'town_road_plan.png'))).convert('RGB')).astype(np.int32)
pR, pG, pB = plan[..., 0], plan[..., 1], plan[..., 2]
pok = ((pB > pR + 40) | ((pG > pR + 15) & (pB > 100)) | ((pR > 190) & (pB < 95) & (pR - pB > 110))).astype(np.uint8) * 255
pok = np.asarray(Image.fromarray(pok).filter(ImageFilter.BoxBlur(2))) > 127
cityi = Image.new('L', (W, H), 0); ImageDraw.Draw(cityi).rounded_rectangle((160, 95, 2412, 1298), radius=150, fill=255)
lot = ~pok & (np.asarray(cityi) > 127)
REACH = 160
# 烟囱、浅色屋脊等和地面颜色接近的地方会漏掉，闭运算补上小洞（只补结构层里的像素）
oc = Image.fromarray(occ.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(9))
occ |= (np.asarray(oc) > 0) & (ST[..., 3] > 0) & ~gate_mask & ~outer
basey = np.full((H, W), -1, np.int32)
for x in range(W):
    col = lot[:, x]
    if not col.any(): continue
    d = np.diff(np.concatenate(([0], col.astype(np.int8), [0])))
    st, en = np.flatnonzero(d == 1), np.flatnonzero(d == -1) - 1   # 地块段 [st, en]
    ys = np.flatnonzero(occ[:, x])
    if ys.size == 0: continue
    i = np.searchsorted(en, ys)               # 第一个下沿 >= y 的地块段
    okk = i < len(st)
    ii = np.minimum(i, len(st) - 1)
    okk &= st[ii] - ys <= REACH
    basey[ys[okk], x] = en[ii[okk]]
occ &= basey >= 0
if os.environ.get("DBG"): np.save("dbg_occ.npy", np.stack([ST[..., 3] > 0, dg, lot, basey >= 0]))
BIN = 8
key = np.where(basey >= 0, basey // BIN, -1)
olab, ocomps = label(occ)
nb = 0
for n, x0, y0, x1, y1, cnt in ocomps:
    if cnt < 6: continue
    sub = (olab[y0:y1, x0:x1] == n) & occ[y0:y1, x0:x1]
    ks = key[y0:y1, x0:x1]
    for kv in np.unique(ks[sub]):
      mk = sub & (ks == kv)
      plab2, pc2 = label(mk, 2)   # 同一落地高度里再按连通拆开
      for n2, *_ in pc2:
        m = mk & (plab2 == n2)
        if m.sum() < 30: continue
        ys, xs = np.nonzero(m)
        bx0, bx1, by0, by1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
        crop = COMP[y0:y1, x0:x1][by0:by1, bx0:bx1].copy()
        crop[..., 3] = np.where(m[by0:by1, bx0:bx1], 255, 0)
        props.append((crop, x0 + bx0, y0 + by0, int(kv) * BIN + BIN - 1))
        nb += 1
print('building pieces', nb)

# 货架法打包成图集
props.sort(key=lambda p: -p[0].shape[0])
AW = max(2048, max(p[0].shape[1] for p in props) + 1)
x, y, rowh, placed = 0, 0, 0, []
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
