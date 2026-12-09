import sys, numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage
src, dst = sys.argv[1], sys.argv[2]
crop = [float(x) for x in sys.argv[3].split(',')] if len(sys.argv) > 3 and sys.argv[3] else None
im = Image.open(src).convert('RGB')
if crop:
    w, h = im.size; im = im.crop((int(crop[0]*w), int(crop[1]*h), int(crop[2]*w), int(crop[3]*h)))
a = np.asarray(im).astype(float)
h, w = a.shape[:2]
if crop:  # wipe what is left of the card frame along the edges
    b = 5; bgc = np.median(np.concatenate([a[b+2, :], a[-b-3, :]]), axis=0)
    a[:b] = bgc; a[-b:] = bgc; a[:, :b] = bgc; a[:, -b:] = bgc
border = np.concatenate([a[0], a[-1], a[:, 0], a[:, -1]])
bg = np.median(border, axis=0)
# local background: a heavily blurred image of the near-background pixels (handles vignettes)
diff = np.abs(a - bg).max(axis=2)
near = diff < 22
lab, n = ndimage.label(near)
edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
bgmask = np.isin(lab, list(edge))
obj = ~bgmask
obj = ndimage.binary_fill_holes(obj)
obj = ndimage.binary_opening(obj, iterations=1)
# soft alpha for glows outside the solid object: how far a pixel is from the background
soft = np.clip((diff - 8) / 90.0, 0, 1)
alpha = np.where(obj, 1.0, soft)
# feather the solid edge
af = np.asarray(Image.fromarray((alpha*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))).astype(float)/255
alpha = np.maximum(np.minimum(af, alpha), soft)
alpha = np.where(obj & (ndimage.binary_erosion(obj, iterations=2)), 1.0, alpha)
# un-blend the background out of the half-transparent pixels
A = np.clip(alpha, 1e-3, 1)[..., None]
rgb = np.clip((a - bg * (1 - A)) / A, 0, 255)
out = np.dstack([rgb, alpha * 255]).astype(np.uint8)
img = Image.fromarray(out, 'RGBA')
bb = img.getchannel('A').point(lambda v: 255 if v > 12 else 0).getbbox()
img = img.crop(bb)
W, H = img.size; s = max(W, H); pad = int(s * 0.04)
sq = Image.new('RGBA', (s + 2*pad, s + 2*pad), (0, 0, 0, 0)); sq.paste(img, ((s - W)//2 + pad, (s - H)//2 + pad))
sq.resize((200, 200), Image.LANCZOS).save(dst, 'WEBP', quality=88, method=6)
