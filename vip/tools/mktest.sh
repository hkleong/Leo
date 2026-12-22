#!/bin/bash
# build Imperial Club (vip/) into $1 as a test build (same flags as the published test build)
set -e
python3 "$(cd "$(dirname "$0")/.." && pwd)/build_app.py" "$1" >/dev/null
python3 - "$1/index.html" <<'PY'
import sys,re
p=sys.argv[1]; s=open(p).read()
s=re.sub(r'(俱乐部|版本) <b>(v[0-9.]+)</b>',r'\1 <b>\2 测试版</b>',s,count=1)
import os
if os.environ.get('QA'):
    a='  const dtScene = new FeltScene("dt", ["D", "T"], cards => cards[0].r);'
    assert s.count(a)==1; s=s.replace(a,a+'\n  window.__qa = { sqPips: typeof sqPips === "function" ? sqPips : null };')
# test build only (Leo, 2026-12-14): a play button beside 埃及日蚀's rules button shows the big-win clip, no money involved
# (v2.4.0: the same button at 赛博夜城 plays its clip)
a='html.on-egypt #hdrTnSet::after { background-image: url("art/egypt/settings.svg"); }'
assert s.count(a)==1
s=s.replace(a,a+'\nhtml:not(.on-egypt):not(.on-cyber):not(.czon) #egBwTest { display: none !important; }\nhtml.on-egypt #egBwTest::after, html.on-cyber #egBwTest::after, html.czon #egBwTest::after { inset: 31% 27% 31% 35%; background: linear-gradient(160deg, #f5ddb4, #ddb983); clip-path: polygon(0 0, 100% 50%, 0 100%); }')
a='<button class="iconbtn hdr-tn" id="hdrTnRules"'
assert s.count(a)==1
s=s.replace(a,'<button class="iconbtn hdr-tn" id="egBwTest" type="button" aria-label="播放大奖动画" title="播放大奖动画">▶</button>\n      '+a)
a='  $("#egSpin").addEventListener("click", () => { if (!eg.auto && !eg.spinning) egRound(); });'
assert s.count(a)==1
s=s.replace(a,a+'\n  $("#egBwTest").addEventListener("click", () => { if (!$("#bigwin").hidden) return; if (S.view === "caishen") { if (!cx.spinning && !cx.auto) bigWin(r2(cx.bet * 300), cx.bet, cx.speed, "", "caishen"); return; } if (S.view === "cyber") { if (!cy.spinning && !cy.auto) bigWin(r2(cy.bet * 300), cy.bet, cy.speed, "", "cyber"); return; } if (CZM[S.view]) { CZM[S.view].bigTest(); return; } if (eg.spinning || eg.auto) return; bigWin(r2(eg.bet * 300), eg.bet, eg.speed, "", "egypt"); });')
# v2.5.0 (test build only): ?demo plays 天穹钟塔 and 赤曜神坛 with rounds dealt on the phone, no money and no sign-in (for
# screenshots); ?demo=fs starts free spins, ?demo=big adds multipliers in them; the ▶ button plays their big-win clips too
# v2.7.0 (test build only): the same ?demo for 财神临门; ?demo=fs starts free spins, ?demo=wild lands a wild that slides in,
# ?demo=big puts more wilds in the free spins (plain weights dealt on the phone, not the server's)
a='  const CX_DEMO = false;'
assert s.count(a)==1; s=s.replace(a,'  const CX_DEMO = /[?&]demo\\b/.test(location.search);')
a='  const CZ_DEMO = false;'
assert s.count(a)==1; s=s.replace(a,'  const CZ_DEMO = /[?&]demo\\b/.test(location.search);')
# v2.8.0 (test build only): ?demo=acct shows the account page as a signed-in player (made-up data, nothing is saved),
# ?demo=acctpw opens the change-password form, ?demo=acctg is a Google-only player; ?demo=login shows the sign-in page
a='  const acClose = () => { $("#acPage").hidden = true; };'
assert s.count(a)==1
s=s.replace(a,a+'\n  { const q = location.search.match(/[?&]demo=(acct\\w*|login)/); if (q) setTimeout(() => { if (q[1] !== "login") { acUser = { email: "demo@example.com", providerData: [{ providerId: q[1] === "acctg" ? "google.com" : "password" }] }; acDoc = { name: "演示玩家", pid: "ABC234", chips: 1234 }; acRender(); } acOpen(); if (q[1] === "acctpw" || q[1] === "acctg") $("#acPwEdit").click(); }, 3000); }')
# v2.8.5 (test build only): ?demo=ad plays a made-up lobby video ad on this phone only, looping (?demo=ad3: a picture, the video, a picture);
# (art/demo-ad.webm is a test-only copy of the 雷神 banner, since the screenshot browser cannot play MP4)
# ?demo=adadm opens the admin page's lobby-ad list with the same three (nothing is read from or written to the database)
a='    const ADS = { list: [], i: 0, t: 0, sig: "", sound: false };'
assert s.count(a)==1
s=s.replace(a,a+'\n    if (/[?&]demo=ad3?\\b/.test(location.search)) { ADS.demo = true; setTimeout(() => { ADS.list = [{ id: "b", kind: "video", data: "art/demo-ad.webm" }]; if (/demo=ad3\b/.test(location.search)) ADS.list.unshift({ id: "a", kind: "image", data: "art/promo-xmas.webp" }), ADS.list.push({ id: "c", kind: "image", data: "art/promo-new-models.webp" }); ADS.i = 0; adsPlay(); }, 300); }')
a='        if (sig === ADS.sig) return;'
assert s.count(a)==1; s=s.replace(a,'        if (sig === ADS.sig || ADS.demo) return;')
a='      adAdsUnsub = F.onSnapshot(F.collection(db, "ads"), (snap) => adAdsRender(snap.docs), adFail);\n    }'
assert s.count(a)==1
s=s.replace(a,a+'\n    if (/[?&]demo=adadm\\b/.test(location.search)) setTimeout(() => { adTab("m"); adAdsWatch(false); adBcWatch(false); $("#adBcList").innerHTML = "<p class=\\"ad-empty\\">（演示）</p>"; $("#adPage").hidden = false; const mk = (id, kind, data, order, extra) => ({ id, ref: null, data: () => Object.assign({ kind, data, order, active: true, lang: "all" }, extra || {}) }); adAdsRender([mk("a", "image", "art/promo-xmas.webp", 1), mk("b", "video", "art/demo-ad.webm", 2), mk("c", "image", "art/promo-new-models.webp", 3, { active: false })]); }, 1500);')
# test build only (Leo, 2026-12-22 「加上演示」): with ?demo the other six games (百家乐, 龙虎, 21点, 雷神之锤, 埃及日蚀, 赛博夜城)
# open from the lobby without signing in, to look at the layout only: betting, sitting down and spinning still ask to sign in,
# and a signed-out 21点 table sends nothing to the server
a='  let vipReady = () => false,'
assert s.count(a)==1; s=s.replace(a,'  const DEMO_LOOK = /[?&]demo\\b/.test(location.search);\n'+a)
for a in ['b.addEventListener("click", () => { if (tb.vip && !vipReady()) return; if (tables[i] !== bac',
          'b.addEventListener("click", () => { if (tb.vip && !vipReady()) return; if (dtTables[i] !== dt',
          'b.addEventListener("click", () => { if (!vipReady()) return; bjS.cur = t;',
          'b.addEventListener("click", () => { if (!vipReady()) return; go("cyber"); });',
          'if (!vipReady()) return;\n      if (m !== tn.machine)',
          'if (!vipReady()) return;\n      if (m !== eg.machine)']:
    assert s.count(a)==1, a
    s=s.replace(a,a.replace('!vipReady()','!DEMO_LOOK && !vipReady()',1))
a='  async function bjDo(data) {\n'
assert s.count(a)==1; s=s.replace(a,a+'    if (DEMO_LOOK && !acUser) return;\n')
open(p,'w').write(s)
PY
# test build only (2026-12-15): every test build gets its own offline-cache name, so a phone that kept an older test page
# drops it as soon as the new service worker takes over, even while the version number stays the same
python3 - "$1/sw.js" "$1/index.html" <<'PY'
import sys,re,hashlib
p=sys.argv[1]; s=open(p).read(); h=hashlib.sha1(open(sys.argv[2],'rb').read()).hexdigest()[:8]
s2=re.sub(r'const VERSION = "([^"]+)";',lambda m:'const VERSION = "'+m.group(1)+'-t'+h+'";',s,count=1)
assert s2!=s; open(p,'w').write(s2)
PY
# the English page follows the test build
node "$(cd "$(dirname "$0")" && pwd)/en_build.js" "$1/index.html" "$1/en.html"
