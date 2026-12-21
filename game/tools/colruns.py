"""按列找竖直连续的像素段：俯视角里一个物体（房子、摊位）在每一列上是一段连续像素，
这段的最下端就是它在这一列“落地”的位置。"""
import numpy as np


def column_runs(mask, gap=3):
    """返回 (base, top)：每个属于 mask 的像素所在竖直段的底端 y 和顶端 y；其它像素为 -1。
    段内允许最多 gap 个像素的空隙（窗格、描边的缝）。"""
    H, W = mask.shape
    base = np.full((H, W), -1, np.int32)
    top = np.full((H, W), -1, np.int32)
    for x in range(W):
        ys = np.flatnonzero(mask[:, x])
        if ys.size == 0:
            continue
        cuts = np.flatnonzero(np.diff(ys) > gap + 1)
        starts = np.concatenate(([0], cuts + 1))
        ends = np.concatenate((cuts, [ys.size - 1]))
        for s, e in zip(starts, ends):
            seg = ys[s:e + 1]
            base[seg, x] = ys[e]
            top[seg, x] = ys[s]
    return base, top


def bottom_lines(mask, minrun=1, width=2, join=16):
    """物件“根部”细线：每列每段的最下端往上 width 像素；相邻两列的底端高度差在 join 以内就竖着连起来，
    线是 4 连通的，人从哪个方向都穿不过去。返回和 mask 同大小的布尔图。"""
    H, W = mask.shape
    base, top = column_runs(mask)
    yy = np.arange(H)[:, None]
    bot = mask & (base == yy) & (base - top + 1 >= minrun)
    out = np.zeros((H, W), bool)
    for d in range(width):
        out[:H - d] |= bot[d:] if d else bot
    cols = [np.flatnonzero(bot[:, x]) for x in range(W)]
    for x in range(W - 1):
        a, b = cols[x], cols[x + 1]
        if a.size == 0 or b.size == 0:
            continue
        j = np.clip(np.searchsorted(b, a), 1, b.size - 1) if b.size > 1 else np.zeros(a.size, int)
        cand = np.stack([b[np.maximum(j - 1, 0)], b[j]]) if b.size > 1 else b[None, :].repeat(a.size, 1)
        near = cand[np.argmin(np.abs(cand - a), 0), np.arange(a.size)]
        for y0, y1 in zip(a, near):
            if abs(int(y1) - int(y0)) <= join:
                lo, hi = sorted((int(y0), int(y1)))
                out[max(lo - width + 1, 0):hi + 1, x] = True
    return out


def lower_lines(mask, width=2, min_area=1, reach=None):
    """每个连通物件（树干、石头）只取最下沿的一条轮廓线：每列取这个物件最低的像素，
    相邻列之间竖着连起来（4 连通），线宽 width。"""
    from collections import deque
    H, W = mask.shape
    lab = np.zeros((H, W), np.int32)
    out = np.zeros((H, W), bool)
    ys, xs = np.nonzero(mask)
    n = 0
    for sy, sx in zip(ys, xs):
        if lab[sy, sx]:
            continue
        n += 1
        q = deque([(sy, sx)]); lab[sy, sx] = n
        low = {}
        cnt = 0
        while q:
            y, x = q.popleft(); cnt += 1
            if low.get(x, -1) < y:
                low[x] = y
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)):
                ny, nx = y + dy, x + dx
                if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not lab[ny, nx]:
                    lab[ny, nx] = n; q.append((ny, nx))
        if cnt < min_area:
            continue
        if reach is not None:   # 只保留离这个物件最低点不远的列（树干根部），树枝等高处的列不算
            bottom = max(low.values())
            low = {x: y for x, y in low.items() if bottom - y <= reach}
        cols = sorted(low)
        for i, x in enumerate(cols):
            y = low[x]
            out[max(y - width + 1, 0):y + 1, x] = True
            if i + 1 < len(cols) and cols[i + 1] == x + 1:
                y2 = low[x + 1]
                lo, hi = sorted((y, y2))
                out[max(lo - width + 1, 0):hi + 1, x] = True
    return out
