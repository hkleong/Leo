#!/bin/bash
# build Imperial Club (vip/) into $1 as a test build (same flags as the published test build)
set -e
python3 "$(cd "$(dirname "$0")/.." && pwd)/build_app.py" "$1" >/dev/null
python3 - "$1/index.html" <<'PY'
import sys,re
p=sys.argv[1]; s=open(p).read()
R=[(r'const PR_ANIM = /[?&]prdealer\b/.test(location.search);','const PR_ANIM = true;'),
   (r'const MORE_DEALERS = /[?&]moredealers\b/.test(location.search);','const MORE_DEALERS = true;')]
for a,b in R:
    if s.count(a)==0: continue   # that code is gone from this app
    assert s.count(a)==1,a; s=s.replace(a,b)
s=re.sub(r'(俱乐部|版本) <b>(v[0-9.]+)</b>',r'\1 <b>\2 测试版</b>',s,count=1)
# v2.1.6 beta: the test site lets one player sit in up to 3 blackjack seats (the server allows it; live offers 1)
T=[('const BJ_MAX = 1;','const BJ_MAX = 3;'),
   ('<ol class="vlist" id="vipVlist" hidden><li>','<ol class="vlist" id="vipVlist" hidden><li><b>v2.1.6 beta 2</b><span>页面不能再用两指或双击放大；21点一个人最多可以坐 3 个位置：点空位再坐一个，点自己的位置切换要下注的那一个，轮到哪个位置就打哪个，赢输合起来显示</span></li><li>')]
for a,b in T:
    assert s.count(a)==1,a; s=s.replace(a,b)
import os
if os.environ.get('QA'):
    a='  const dtScene = new DealerScene("dt", ["D", "T"], ["龙", "虎"], cards => cards[0].r);'
    assert s.count(a)==1; s=s.replace(a,a+'\n  window.__qa = { DEALER_V3, sqPips: typeof sqPips === "function" ? sqPips : null };')
open(p,'w').write(s)
PY
# the English page follows the test build
node "$(cd "$(dirname "$0")" && pwd)/en_build.js" "$1/index.html" "$1/en.html"
