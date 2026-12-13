"""Build Imperial Club (the VIP app) into a folder ready for static hosting (GitHub Pages).

    python3 vip/build_app.py <output-dir>          # default: vip/dist

Imperial Club has its own code here in vip/ (index.html, cabinet-test.css, sw.js, manifest, admin.html, icons),
split off from 俱乐部 (casino/) on 2026-12-02. The big shared artwork (dealers, tables, cards, music) still lives in
casino/art and casino/music and is copied from there; vip/art holds the pictures only Imperial Club uses and is
copied on top. index.html is authored without <!doctype>/<html>, so this wraps it into a standards-mode document.
"""
import os, shutil, sys, hashlib, json

HERE = os.path.dirname(os.path.abspath(__file__))
CASINO = os.path.join(os.path.dirname(HERE), "casino")
out = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 and not sys.argv[1].startswith("--") else os.path.join(HERE, "dist"))
os.makedirs(os.path.join(out, "icons"), exist_ok=True)

src = open(os.path.join(HERE, "index.html"), encoding="utf-8").read()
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
# v2.0.0: the page carries its build's content hash; the app compares it with the website's to offer an update
build = hashlib.sha1(src.encode("utf-8")).hexdigest()[:10] + css_ver
assert src.count('const APP_BUILD = "dev";') == 1
src = src.replace('const APP_BUILD = "dev";', 'const APP_BUILD = "' + build + '";')
open(os.path.join(out, "index.html"), "w", encoding="utf-8").write('<!doctype html>\n<html lang="zh-CN">\n' + src.rstrip() + "\n</html>\n")
# v1.4.9: the English page is built from the Chinese one (the app's messages already carry both languages)
import subprocess
subprocess.run(["node", os.path.join(HERE, "tools", "en_build.js"), os.path.join(out, "index.html"), os.path.join(out, "en.html")], check=True)

# version the service-worker cache by content so every rebuild updates installed apps
ver = hashlib.sha1(src.encode("utf-8")).hexdigest()[:10]
sw = open(os.path.join(HERE, "sw.js"), encoding="utf-8").read().replace('const VERSION = "gbc-v1";', 'const VERSION = "icv-' + ver + '";').replace("cabinet-test.css?v=0.27.0", "cabinet-test.css?v=" + css_ver)
open(os.path.join(out, "sw.js"), "w", encoding="utf-8").write(sw)

man = json.load(open(os.path.join(HERE, "manifest.webmanifest"), encoding="utf-8"))
json.dump(man, open(os.path.join(out, "manifest.webmanifest"), "w", encoding="utf-8"), ensure_ascii=False, indent=2)
shutil.copy(os.path.join(HERE, "cabinet-test.css"), out)
shutil.copy(os.path.join(HERE, "admin.html"), out)
for f in os.listdir(os.path.join(HERE, "icons")):
    shutil.copy(os.path.join(HERE, "icons", f), os.path.join(out, "icons", f))
# Both card tables use FeltScene. Keep legacy animation sheets in the shared source only.
skip_dealers = shutil.ignore_patterns("baccarat-dealers", "dealers-v2", "dealers-v3")
for root in (CASINO, HERE):
    art = os.path.join(root, "art")
    if os.path.isdir(art):
        shutil.copytree(art, os.path.join(out, "art"), dirs_exist_ok=True, ignore=skip_dealers)
os.makedirs(os.path.join(out, "music"), exist_ok=True)
for f in os.listdir(os.path.join(CASINO, "music")):
    shutil.copy(os.path.join(CASINO, "music", f), os.path.join(out, "music", f))
# 2026-12-09: the app moved to https://imperial-club.web.app; the old GitHub Pages address shows a notice and goes there
moved = open(os.path.join(HERE, "tools", "moved.html"), encoding="utf-8").read()
for f in ("index.html", "en.html", "admin.html"):
    fp = os.path.join(out, f); t = open(fp, encoding="utf-8").read()
    import re
    m = re.search(r"<html[^>]*>\n?", t); assert m, f   # right after <html>, before anything else runs
    open(fp, "w", encoding="utf-8").write(t[:m.end()] + moved + t[m.end():])
print("built Imperial Club", out, "cache", ver)
