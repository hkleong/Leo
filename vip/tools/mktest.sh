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
# test-only replacements (beta changelog lines and the like): (old, new) pairs
T=[('<ol class="vlist" id="vipVlist" hidden><li>','<ol class="vlist" id="vipVlist" hidden><li><b>v2.1.7 beta 1</b><span>21点改成 6 张桌子，都是 5–200，每张 3 个位置；坐了几个位置，下面就并排显示几个位置的牌和下注，点一下切换；新开关「所有位置同时下注」（默认打开）：下一注，自己的每个位置都下一样的金额；大厅右上角的限额不再用牌子，直接印上「最低–最高」，颜色跟限额等级</span></li><li>')]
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
