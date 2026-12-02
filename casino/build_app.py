"""Build the home-screen web app into a folder ready for static hosting (e.g. GitHub Pages).

    python3 casino/build_app.py <output-dir>              # 俱乐部 (default: casino/dist)
    python3 casino/build_app.py <output-dir> --app vip    # Imperial Club: the VIP tables, accounts, top-ups and the shop

Both apps are built from the same index.html; the VIP build switches APP_VIP on, takes the Imperial Club
name and icons, and gets the admin page. index.html is authored without <!doctype>/<html> (the Claude
artifact viewer adds those), so this wraps it into a standards-mode document and copies the manifest,
service worker and icons.
"""
import os, shutil, sys, hashlib, json

HERE = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if not a.startswith("--")]
VIP = "--app" in sys.argv and sys.argv[sys.argv.index("--app") + 1] == "vip"
if VIP: args = [a for a in args if a != "vip"]
out = os.path.abspath(args[0] if args else os.path.join(HERE, "dist"))
os.makedirs(os.path.join(out, "icons"), exist_ok=True)

NAME = "Imperial Club" if VIP else "俱乐部"
src = open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
if VIP:
    for a, b in [
        ("const APP_VIP = /[?&]app=vip\\b/.test(location.search);", "const APP_VIP = true;"),
        ("<title>俱乐部</title>", "<title>Imperial Club</title>"),
        # Imperial Club keeps the black and gold look (no Christmas snow)
        ('var XMAS_THEME = "auto";', 'var XMAS_THEME = "off";'),
        ('<meta name="apple-mobile-web-app-title" content="俱乐部">', '<meta name="apple-mobile-web-app-title" content="Imperial Club">'),
    ]:
        assert src.count(a) == 1, a
        src = src.replace(a, b)
# the stylesheet's cache-busting query follows its content, so phones never keep an old copy
css_ver = hashlib.sha1(open(os.path.join(HERE, "cabinet-test.css"), "rb").read()).hexdigest()[:8]
src = src.replace("cabinet-test.css?v=0.27.0", "cabinet-test.css?v=" + css_ver)
open(os.path.join(out, "index.html"), "w", encoding="utf-8").write('<!doctype html>\n<html lang="zh-CN">\n' + src.rstrip() + "\n</html>\n")

# version the service-worker cache by content so every rebuild updates installed apps
ver = hashlib.sha1(src.encode("utf-8")).hexdigest()[:10]
sw = open(os.path.join(HERE, "sw.js"), encoding="utf-8").read().replace('const VERSION = "gbc-v1";', 'const VERSION = "' + ("icv-" if VIP else "gbc-") + ver + '";').replace("cabinet-test.css?v=0.27.0", "cabinet-test.css?v=" + css_ver)
open(os.path.join(out, "sw.js"), "w", encoding="utf-8").write(sw)

man = json.load(open(os.path.join(HERE, "manifest.webmanifest"), encoding="utf-8"))
man["name"] = man["short_name"] = NAME
if VIP: man["description"] = "Imperial Club：VIP 百家乐与龙虎，用筹码游玩。"
json.dump(man, open(os.path.join(out, "manifest.webmanifest"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
shutil.copy(os.path.join(HERE, "cabinet-test.css"), out)
if VIP:
    shutil.copy(os.path.join(HERE, "admin.html"), out)
elif os.path.exists(os.path.join(out, "admin.html")):
    os.remove(os.path.join(out, "admin.html"))
icons = os.path.join(HERE, "icons-vip" if VIP else "icons-club")
for f in os.listdir(icons):
    shutil.copy(os.path.join(icons, f), os.path.join(out, "icons", f))
# illustrations (machine art); copied as a whole folder
if os.path.isdir(os.path.join(HERE, "art")):
    shutil.copytree(os.path.join(HERE, "art"), os.path.join(out, "art"), dirs_exist_ok=True)
os.makedirs(os.path.join(out, "music"), exist_ok=True)
for f in os.listdir(os.path.join(HERE, "music")):
    shutil.copy(os.path.join(HERE, "music", f), os.path.join(out, "music", f))
print("built", NAME, out, "cache", ver)
