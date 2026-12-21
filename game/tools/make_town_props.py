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

# 2) 城内植物：只算出遮罩 plant，切块和根部在第 4 步和房子一起做
C = FG.astype(int)
R, G, B = C[..., 0], C[..., 1], C[..., 2]
fol = (A3 | A4) & (G > R + 6) & (G > B + 25) & ~outer
# 叶子的暗部/描边颜色不满足条件，膨胀一点再与图层取交集把洞补上
dil = np.asarray(Image.fromarray(fol.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(7))) > 0
plant = dil & (A3 | A4) & ~outer
plab, pcomps = label(plant)
plant &= np.isin(plab, [c[0] for c in pcomps if c[5] >= 12])   # 零碎小草不要
props = []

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
    props.append((crop[by0:by1, bx0:bx1], x0 + bx0, y0 + by0, base, 100000 + len(props)))
    if wall and len(sys.argv) > 4:  # 预览
        v = Image.alpha_composite(Image.new('RGBA', crop.shape[1::-1], (255, 0, 255, 255)), Image.fromarray(crop))
        v.crop((1216 - x0, 75 if y0 < 100 else 25, 1348 - x0, y1 - y0)).resize((300, 270), Image.NEAREST).save(sys.argv[4] + f'_{y0}.png')

# 4) 城内物件（房子、城墙、喷泉、摊位、树）：按“每列落地位置”排序，只在根部挡路。
#    俯视角里一个物件在每一列是一段连续像素，最下端就是它在这一列落地的 y：
#    人的脚在这个 y 之上（在物件后面）时物件盖住人；落地处的轮廓画成细线，人走不过去。
#    结构层里和纯地面几乎一样的像素（平台铺地、台阶）不算。
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from colruns import column_runs
gate_mask = np.zeros((H, W), bool)
for (gx0, gy0, gx1, gy1), *_ in GATES: gate_mask[gy0:gy1, gx0:gx1] = True
occ = (ST[..., 3] > 0) & dg & ~gate_mask & ~outer
# 院子里的草地不算房子：否则房子、院子、下面的矮墙在同一列连成一段，房子自己的根部就找不到了
cR, cG, cB = (COMP[..., i].astype(np.int32) for i in range(3))
grassy = np.asarray(Image.fromarray(((cG > cR + 6) & (cG > cB + 25)).astype(np.uint8) * 255).filter(ImageFilter.MinFilter(3))) > 0
occ &= ~grassy
# 烟囱、浅色屋脊等和地面颜色接近的地方会漏掉，闭运算补上小洞（只补结构层里的像素）
oc = Image.fromarray(occ.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.MinFilter(9))
occ |= (np.asarray(oc) > 0) & (ST[..., 3] > 0) & ~gate_mask & ~outer & ~grassy
tree = plant & ~gate_mask & ~occ
from colruns import bottom_lines, lower_lines
# 根部 = 每个物件在画面上落地处的轮廓细线（约 2 像素宽），人走不过去；物件其余部分都能走进去（会被遮住/透视）
# 喷泉、路灯、花坛、长椅等在“树干与装饰”层里：和纯地面明显不同的像素才算物件（层里混着的地砖不算）
dg2 = np.abs(COMP[..., :3].astype(np.int32) - np.asarray(clean).astype(np.int32)).mean(2) > 60
decor = A3 & dg2 & ~outer & ~gate_mask & ~occ & ~tree
decor = np.asarray(Image.fromarray(decor.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))) > 0
decor &= A3
dlab, dcs = label(decor, 2)
decor &= np.isin(dlab, [c[0] for c in dcs if c[5] >= 40])
bS, _ = column_runs(occ)
bT, _ = column_runs(tree)
bD, _ = column_runs(decor)
# 道路规划图：蓝/绿/黄是路，其余（房屋地块、喷泉）是地块。规划图画在纯地面上，地块就是物件落地的范围。
plan = np.asarray(Image.open(os.environ.get('PLAN', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'town_road_plan.png'))).convert('RGB')).astype(np.int32)
pR, pG, pB = plan[..., 0], plan[..., 1], plan[..., 2]
yellow0 = (pR > 190) & (pB < 95) & (pR - pB > 110)
# 地块砖纹里也有零星偏黄的像素，只保留成片的黄色
yellow0 = np.asarray(Image.fromarray(yellow0.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))) > 0
pok = ((pB > pR + 40) | ((pG > pR + 15) & (pB > 100)) | yellow0).astype(np.uint8) * 255
pok = np.asarray(Image.fromarray(pok).filter(ImageFilter.BoxBlur(2))) > 127
inner = Image.new('L', (W, H), 0); ImageDraw.Draw(inner).rounded_rectangle((215, 150, 2357, 1243), radius=110, fill=255)
lot = ~pok & (np.asarray(inner) > 127) & ~gate_mask      # 去掉外圈城墙那一圈，免得所有地块连成一片
lot = np.asarray(Image.fromarray(lot.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))) > 0
lotd = np.asarray(Image.fromarray(lot.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(13))) > 0
lotd2 = np.asarray(Image.fromarray(lot.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(41))) > 0
yellow = np.asarray(Image.fromarray(yellow0.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(9))) > 0
def hrun(m):
    """每个像素所在横向连续段的长度"""
    h, w = m.shape
    out = np.zeros((h, w), np.int32)
    for y in range(h):
        r = m[y]
        if not r.any():
            continue
        d = np.diff(np.concatenate(([0], r.astype(np.int8), [0])))
        st, en = np.nonzero(d == 1)[0], np.nonzero(d == -1)[0]
        for a, b in zip(st, en):
            out[y, a:b] = b - a
    return out


def widen_cuts(m, up=20, ratio=1.25, extra=30):
    """地块往下突然连上一条很宽的带子（台阶矮墙、栏杆那一圈）时，在连接处画一条 2 像素的线"""
    hr = hrun(m)
    prev = np.zeros_like(hr); prev[up:] = hr[:-up]
    above = np.zeros_like(m); above[up:] = m[:-up]
    wide = m & above & (hr > prev * ratio + extra)
    first = wide.copy(); first[1:] &= ~wide[:-1]
    cut = first.copy(); cut[1:] |= first[:-1]
    ys, xs = np.nonzero(first)          # 相邻两列的接缝高低差几像素时，竖着连起来，不留缝
    col = {}
    for y, x in zip(ys, xs):
        col.setdefault(x, []).append(y)
    for x, yl in col.items():
        nx = col.get(x + 1)
        if not nx:
            continue
        for y in yl:
            y2 = min(nx, key=lambda v: abs(v - y))
            if abs(y2 - y) <= 16:
                a, b = sorted((y, y2))
                cut[a:b + 2, x:x + 2] = True
    return cut


# 根部细线（约 2 像素宽，人走不过去；物件其余部分都能走进去，被遮住/透视）：
#   房屋 = 每栋建筑正面墙脚的最下沿，左右两个底角往上折一小段（不能从侧面钻进房子再穿过去）；
#   矮墙、栏杆、台阶挡墙、摊位 = 结构层每列落地处；喷泉、路灯等装饰 = 最下沿；树 = 树干根部。
# 屋顶（红瓦、蓝瓦）：别的线不画在屋顶上
roof = ((cR > 140) & (cR - cG > 75) & (cR - cB > 100) & (cG < 150)) | ((cB > cR + 40) & (cB > cG + 30) & (cG < 130))
roof = np.asarray(Image.fromarray(roof.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))
                  .filter(ImageFilter.MinFilter(5)).filter(ImageFilter.MaxFilter(5))) > 0
roof &= ~gate_mask & ~outer
# 每栋建筑正面墙脚线（按画面逐栋描的，底图像素坐标）：自动找墙脚会被窗户、灯光、前面房子的屋顶带偏，
# 所以房屋根部一律手描。多段折线表示前后错开的两翼；两端会自动往上折一小段。
BUILDINGS = {
    'church': [(862, 375), (1034, 375), (1038, 380), (1082, 380), (1086, 375), (1232, 375)],
    'observatory': [(1545, 332), (1560, 338), (1590, 344), (1630, 346), (1670, 344), (1700, 340), (1725, 332)],
    'inn': [(317, 735), (652, 735)],
    'library_house': [(607, 313), (860, 313)],
    'n_house_f': [(1390, 285), (1540, 285)],
    'n_house_g': [(1867, 272), (1972, 272)],
    'ne_house_i': [(2112, 357), (2242, 357)],
    'ne_house_h': [(2047, 485), (2172, 485)],
    'ne_house_j': [(2222, 503), (2310, 503)],
    'nw_house_a': [(307, 352), (435, 352)],
    'nw_house_b': [(275, 485), (445, 485)],
    'nw_house_c': [(520, 495), (668, 495)],
    'blacksmith': [(1930, 728), (2305, 728)],
    'w_house_l': [(747, 630), (800, 630)],
    'w_house_m': [(802, 722), (900, 722)],
    'w_house_n': [(952, 664), (1085, 664)],
    'e_house_o': [(1457, 630), (1562, 630)],
    'row_p_q': [(303, 899), (530, 899)],
    'row_r_s': [(588, 900), (760, 900)],
    'row_v': [(812, 895), (948, 895)],
    'row_w': [(952, 892), (1092, 892)],
    'market_t': [(373, 1028), (412, 1028)],
    'market_u': [(262, 1148), (372, 1148)],
    's_house_y': [(857, 1157), (957, 1157)],
    's_house_z': [(990, 1022), (1165, 1022)],
    's_house_aa': [(1068, 1108), (1095, 1108), (1095, 1162), (1187, 1162)],
    'se_house_ab': [(1500, 913), (1630, 913)],
    'se_house_ac': [(1370, 1090), (1520, 1090), (1520, 1057), (1556, 1057)],
    'se_house_ad': [(1392, 1162), (1502, 1162)],
    'se_house_ae': [(1556, 1162), (1657, 1162)],
    'mid_house_ba': [(1785, 872), (1898, 872)],
    'mid_house_bb': [(1955, 872), (2082, 872)],
    'forge': [(2172, 932), (2303, 932)],
    'se_corner_house': [(2240, 1095), (2322, 1095)],
}
FOLD, BH = 20, 130
blines = np.zeros((H, W), bool)
bzone = np.zeros((H, W), bool)
yard = np.zeros((H, W), bool)
_bi = Image.new('L', (W, H), 0); _bd = ImageDraw.Draw(_bi)
FOLDS = {}
for name, pts in BUILDINGS.items():
    _bd.line(pts, fill=255, width=2)
    tops = []
    for (X, Y), dx in ((pts[0], 3), (pts[-1], -3)):
        # 两端往上折到这一角的屋檐（侧墙有多高折多高）：侧面进不去房子，只能从房子后面走进屋顶底下
        col = roof[max(0, Y - 150):Y - 4, X + dx][::-1]
        hit = np.nonzero(col)[0]
        top = Y - 4 - int(hit[0]) if len(hit) else Y - 40
        top = min(Y - 45, max(Y - 90, top))   # 至少 45 像素高
        _bd.line([(X, Y), (X, top)], fill=255, width=2)
        tops.append(top)
    FOLDS[name] = tops
    for (xa, ya), (xb, yb) in zip(pts[:-1], pts[1:]):
        if xa == xb:
            continue
        for X in range(min(xa, xb), max(xa, xb) + 1):
            Y = int(round(ya + (yb - ya) * (X - xa) / (xb - xa)))
            bzone[max(0, Y - BH):Y - 1, max(0, X - 2):X + 3] = True   # 房子本身（屋顶、墙面）：别的线不画在这里
            yard[Y + 1:Y + 36, max(0, X - 20):X + 21] = True          # 房前院子：地块下沿的线不画在这里
blines = np.asarray(_bi) > 0
print('buildings', len(BUILDINGS))
if os.environ.get('DBG'):
    json.dump({k: [BUILDINGS[k], FOLDS[k]] for k in BUILDINGS}, open(out + 'folds.json', 'w'))
trunkc = (cR > cG + 8) & (cG >= cB) & (cR - cB > 35) & ((cR * 3 + cG * 6 + cB) / 10 < 140)
trunk = (A3 | A4) & trunkc & (np.asarray(Image.fromarray(tree.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(9))) > 0) & ~bzone
# 城墙：只在墙脚（城内一侧）画一条细线，墙面、墙顶上不再有零碎线；城门处留口（城门区域用原来的可走图）
WALL_IN = (214, 210, 2348, 1186)
inner2 = Image.new('L', (W, H), 0); ImageDraw.Draw(inner2).rounded_rectangle(WALL_IN, radius=130, fill=255)
inner2 = np.asarray(Image.fromarray(np.asarray(inner2)).filter(ImageFilter.MinFilter(9))) > 127
wl_ = Image.new('L', (W, H), 0); ImageDraw.Draw(wl_).rounded_rectangle(WALL_IN, radius=130, outline=255, width=2)
wall_line = (np.asarray(wl_) > 0) & ~gate_mask   # 贴墙的房子挡住的地方（屋顶上）下面再去掉
r_occ = bottom_lines(occ & ~bzone, minrun=6) & ~bzone
# 结构层的下沿如果接着的是树冠、屋顶、房子（被挡住了），那不是落地处，不画线
obst = A4 | tree | plant | roof | bzone
bad = np.zeros_like(obst)
for k in range(2, 7):
    bad[:-k] |= obst[k:]
r_occ &= ~bad & ~(np.asarray(Image.fromarray(obst.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(7))) > 0)
r_dec = lower_lines(decor & ~bzone, min_area=150, reach=8)
r_tr = lower_lines(trunk, min_area=60, reach=10)
# 台阶挡墙、广场高台等（画在纯地面层里，结构层找不到）：规划图地块下沿，但房前院子不算
r_lot = bottom_lines(lot, minrun=8) & ~yard & ~bzone & ~bad
roots = blines | r_occ | r_dec | r_tr | r_lot
if os.environ.get('DBG'):
    np.savez_compressed(out + 'dbg.npz', b=blines, o=r_occ | r_lot, d=r_dec, t=r_tr)
small = (r_occ | r_lot | r_dec) & inner2 & ~gate_mask
# 零碎短线、小点不要（不卡人）：矮墙、台阶、装饰的线短于约 40 像素的都去掉
rl, rc = label(small, 2)
small &= np.isin(rl, [c[0] for c in rc if c[5] >= 30])
wall_line &= ~(np.asarray(Image.fromarray((roof | bzone).astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(5))) > 0)
tl_, tc_ = label(r_tr & inner2, 2)
# 城里的台阶（按画面描的台阶范围）：台阶上不画线，上下都能走
STAIRS = [
    [(918, 402), (992, 402), (1040, 518), (958, 518)],        # 教堂西侧斜台阶
    [(1240, 398), (1326, 398), (1326, 522), (1240, 522)],     # 中央大台阶
    [(1554, 386), (1646, 386), (1594, 524), (1516, 524)],     # 天文台下的斜台阶
    [(1914, 1098), (1996, 1098), (1996, 1188), (1914, 1188)], # 东南花园台阶
]
_si = Image.new('L', (W, H), 0)
for poly in STAIRS:
    ImageDraw.Draw(_si).polygon(poly, fill=255)
stairs_m = np.asarray(_si) > 0
small &= ~stairs_m
roots = blines | small | (r_tr & inner2 & np.isin(tl_, [c[0] for c in tc_ if c[5] >= 6])) | wall_line
# 城墙外密林：树干根部细线（和野外一样）
otr = (A3 | A4) & outer & trunkc
outer_roots = lower_lines(otr, min_area=60, reach=14)
Image.fromarray(outer_roots.astype(np.uint8) * 255).save(out + 'outer_roots.png')
Image.fromarray(roots.astype(np.uint8) * 255).save(out + 'town_roots.png')
print('root px', int(roots.sum()))

BIN, GBIN = 8, 32
nb, ng = 0, 0
for mask, basey in ((occ, bS), (tree, bT), (decor, bD)):
    key = np.where(basey >= 0, basey // BIN, -1)
    gkey = np.where(basey >= 0, basey // GBIN, -1)
    # 同一“组”（相连、落地位置相近，大致就是一栋房子/一棵树）在透视时整体变半透明
    for gv in np.unique(gkey[mask]):
        gm = mask & (gkey == gv)
        glab, gcs = label(gm, 2)
        for gn, gx0, gy0, gx1, gy1, gcnt in gcs:
            sub = (glab[gy0:gy1, gx0:gx1] == gn) & gm[gy0:gy1, gx0:gx1]
            if sub.sum() < 30: continue
            ng += 1
            ks = key[gy0:gy1, gx0:gx1]
            for kv in np.unique(ks[sub]):
                mk = sub & (ks == kv)
                plab2, pc2 = label(mk, 2)   # 同一落地高度里再按连通拆开
                for n2, *_ in pc2:
                    m = mk & (plab2 == n2)
                    if m.sum() < 20: continue
                    ys, xs = np.nonzero(m)
                    bx0, bx1, by0, by1 = xs.min(), xs.max() + 1, ys.min(), ys.max() + 1
                    crop = COMP[gy0:gy1, gx0:gx1][by0:by1, bx0:bx1].copy()
                    crop[..., 3] = np.where(m[by0:by1, bx0:bx1], 255, 0)
                    props.append((crop, gx0 + bx0, gy0 + by0, int(kv) * BIN + BIN - 1, ng))
                    nb += 1
print('object pieces', nb, 'groups', ng)

# 货架法打包成图集
props.sort(key=lambda p: -p[0].shape[0])
AW = max(2048, max(p[0].shape[1] for p in props) + 1)
x, y, rowh, placed = 0, 0, 0, []
for crop, wx, wy, base, grp in props:
    h, w = crop.shape[:2]
    if x + w > AW:
        x, y, rowh = 0, y + rowh + 1, 0
    placed.append((crop, x, y, wx, wy, base, grp))
    x += w + 1; rowh = max(rowh, h)
AH = y + rowh
atlas = np.zeros((AH, AW, 4), np.uint8)
for crop, ax, ay, *_ in placed:
    h, w = crop.shape[:2]
    atlas[ay:ay + h, ax:ax + w] = crop
Image.fromarray(atlas).save(out + 'world_props.webp', quality=90, alpha_quality=95, method=6)
# 每项: [图集x, 图集y, 宽, 高, 世界x, 世界y, 底边y, 组号]（底图像素；同组一起变半透明）
json.dump([[int(v) for v in (ax, ay, c.shape[1], c.shape[0], wx, wy, base, grp)] for c, ax, ay, wx, wy, base, grp in placed],
          open(out + 'world_props.json', 'w'), separators=(',', ':'))
print('props', len(placed), 'atlas', AW, AH)
