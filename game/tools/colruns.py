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
