"""野外（底图 y≥1440）的挡人细线：树干根部、石头根部、池塘水边、西侧石砌高台的墙沿/墙脚/边沿。
线宽约 2 像素，沿画面上的实际轮廓画（树干用 02_Trunks 图层，石头和水按颜色从底图里找）。
输出 forest_roots.png（2560x1440，对应底图 y=1440..2880）。

用法: python3 -I make_forest_roots.py <分层森林目录> <world.webp> <输出目录> [预览.png]
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from colruns import lower_lines

src, world, out = sys.argv[1].rstrip('/') + '/', sys.argv[2], sys.argv[3].rstrip('/') + '/'
meta = json.load(open(src + 'Tile_Layers.json'))
W, H, Y0 = 2560, 1440, 1440

trunk = Image.new('RGBA', (W, H))
for t in meta['tiles']:
    trunk.paste(Image.open(f"{src}{t['folder']}/02_Trunks.png").convert('RGBA'), (t['x'], t['y'] - Y0))
trunk = np.asarray(trunk)[..., 3] > 0

g = np.asarray(Image.open(world).convert('RGB').crop((0, Y0, W, Y0 + H))).astype(np.int32)
R, G, B = g[..., 0], g[..., 1], g[..., 2]
lum = g.mean(2)


def clean(m, close=5, grow=7, shrink=3):
    im = Image.fromarray(m.astype(np.uint8) * 255)
    return np.asarray(im.filter(ImageFilter.MinFilter(shrink)).filter(ImageFilter.MaxFilter(grow)).filter(ImageFilter.MinFilter(close))) > 0


def components(m, min_area, min_h):
    """按连通块过滤（PIL 洪水填充，块数不多）"""
    lab = np.zeros(m.shape, np.int32); keep = np.zeros(m.shape, bool)
    im = Image.fromarray(m.astype(np.uint8) * 255)
    ys, xs = np.nonzero(m)
    seen = np.zeros(m.shape, bool)
    for y, x in zip(ys, xs):
        if seen[y, x]: continue
        tmp = im.copy(); ImageDraw.floodfill(tmp, (int(x), int(y)), 128)
        c = np.asarray(tmp) == 128
        seen |= c
        cy = np.nonzero(c.any(1))[0]
        if c.sum() >= min_area and cy[-1] - cy[0] + 1 >= min_h: keep |= c
    return keep


# 石头：偏灰的米褐色（路面土色更橙、更饱和），去掉零碎小石子
rock = (R - B < 0.5 * R) & (R - G < 50) & (R - G > 8) & (G - B > 8) & (lum > 80)
rock = clean(rock)
NO_ROCK = [(1200, 0, 1360, 110), (0, 700, 690, 870)]   # 城南石板路、高台石墙（高台单独描）
for x0, y0, x1, y1 in NO_ROCK: rock[y0:y1, x0:x1] = False
rock = components(rock, 250, 12)
# 一块石头常被亮面/暗面拆成几片：膨胀合并、补洞、再收回，得到整块石头的外形
rb = Image.fromarray(rock.astype(np.uint8) * 255).filter(ImageFilter.MaxFilter(9))
rf = Image.fromarray(np.pad(~(np.asarray(rb) > 0), 1, constant_values=True).astype(np.uint8) * 255).copy()
ImageDraw.floodfill(rf, (0, 0), 128)
rock = (np.asarray(rb) > 0) | (np.asarray(rf)[1:-1, 1:-1] == 255)
rock = np.asarray(Image.fromarray(rock.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(7))) > 0
# 石头下半部是暗面和描边，颜色认不出来：往下长到草地为止（最多 16px），让线落在石头真正的根部
grass = (G > R + 3) & (G > B + 30) & (lum > 60)
for _ in range(16):
    rock[1:] |= rock[:-1] & ~grass[1:]

# 池塘：大块的青绿色水面，整圈水边都挡
water = (B > R + 20) & (G > R + 10) & (lum > 60)
water = clean(water, close=7, grow=9)
water = components(water, 3000, 30)
fm = Image.fromarray(np.pad(~water, 1, constant_values=True).astype(np.uint8) * 255).copy()   # copy：fromarray 的图是只读的，洪水填充会无效
ImageDraw.floodfill(fm, (0, 0), 128)
water |= np.asarray(fm)[1:-1, 1:-1] == 255   # 补上荷叶等造成的洞
edge = water & ~(np.asarray(Image.fromarray(water.astype(np.uint8) * 255).filter(ImageFilter.MinFilter(3))) > 0)

roots = lower_lines(trunk, min_area=60, reach=22) | lower_lines(rock) | edge   # 树干只取根部（最低点往上 22px 以内），树枝那几列不算

# 西侧石砌高台（底图坐标，y 已含 1440）：墙面上沿 + 墙脚两条细线把墙面围住，北沿/草坡/台阶右侧落差也是细线；台阶是唯一上下口
RIM = [(55, 2186), (65, 2198), (120, 2203), (210, 2203), (230, 2200), (290, 2200), (320, 2205), (370, 2208), (380, 2218), (500, 2226), (548, 2228)]
FOOT = [(548, 2292), (450, 2288), (400, 2285), (300, 2282), (230, 2278), (130, 2272), (60, 2252), (52, 2240)]
LINES = [
    RIM, FOOT,
    [(548, 2228), (548, 2292)],                                   # 墙面东端（贴着台阶左边）
    [(52, 2240), (55, 2186)],                                     # 墙面西端
    [(0, 2160), (30, 2170), (55, 2186)],                          # 墙西端往地图边的收口
    [(0, 2012), (70, 2020), (160, 2026), (250, 2030), (318, 2046)],  # 北面石块边沿
    [(318, 2046), (420, 2086), (500, 2124), (546, 2160)],         # 东北草坡
    [(546, 2160), (546, 2178)],                                   # 草坡接到台阶顶端左侧
    [(546, 2162), (600, 2170), (662, 2182), (662, 2292)],         # 台阶右侧与顶端靠小路的落差
]
STAIRS = (550, 2180, 660, 2290)   # 台阶本身可走（线不画进台阶）
lm = Image.new('L', (W, H), 0); d = ImageDraw.Draw(lm)
for pts in LINES:
    d.line([(x, y - Y0) for x, y in pts], fill=255, width=2)
lm = np.asarray(lm) > 0
sx0, sy0, sx1, sy1 = STAIRS
lm[sy0 - Y0:sy1 - Y0, sx0:sx1] = False
roots |= lm
roots[700:870, 0:690] &= lm[700:870, 0:690] | trunk[700:870, 0:690]   # 高台一带只用手描的线（加树干）

Image.fromarray(roots.astype(np.uint8) * 255).save(out + 'forest_roots.png')
print('forest root px', int(roots.sum()), 'rocks', int(rock.sum()), 'water', int(water.sum()))
if len(sys.argv) > 4:
    v = g.astype(np.uint8).copy(); v[roots] = [255, 0, 0]
    Image.fromarray(v).save(sys.argv[4])
