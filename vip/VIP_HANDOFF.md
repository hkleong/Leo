# Imperial Club（VIP App）交接包

> 写给接手 Imperial Club 的新对话。原来的对话以后只管「俱乐部」（娱乐场），Imperial Club 的事都在这里继续。
> 回复用户一律用中文。

> **2026-12-02 拆分**：Imperial Club 的代码已经从 `casino/` 搬到独立的 `vip/` 文件夹，以后**只改 `vip/` 里的文件**。
> `casino/` 归「俱乐部」的对话，它会从那边删掉所有 VIP 代码，不要再改 `casino/` 里的东西。
> 拆分时 `vip/` 构建出来的正式版、测试版和拆分前逐字节相同（v1.2.0 测试版那一份，含 iPad 版面）。

## 1. 现况一览

| 项目 | 内容 |
|---|---|
| 正式版 | https://hkleong.github.io/Leo/vip/ — **v1.3.5**（drand 已关闭、默认 NN、NN、MP、分开改 CC / MP 价格、报表 NN 当充值；规则含新上传账号） |
| 测试版 | https://hkleong.github.io/Leo/vip-test/ — **v1.2.0**（百家乐 8 桌 + 龙虎 4 桌、开牌提速、iPad 版面） |
| 管理页（旧，独立页面） | https://hkleong.github.io/Leo/vip/admin.html（App 菜单里的「管理」已取代它，可以不用） |
| 姐妹 App「俱乐部」 | https://hkleong.github.io/Leo/casino/ — 代码在 `casino/`，归另一个对话管（拆分后它会接自己的 Firebase 项目 `impcsn-708d0`，和这里无关） |

### 发布须知
以后凡是改到规则的版本，App 和规则都**必须同时上**：发布 `docs/vip`（见第 4 节）后，马上请用户到 Firebase →「Firestore Database」→「规则」，用 `vip/firestore.rules` **整段替换**后点「发布」（贴给用户时可以去掉注释行）。

## 2. 代码在哪里

- **代码仓库分支**：`claude/trusting-johnson-mb093l`（仓库 hkleong/Leo）。只推这个分支，不要开 PR，除非用户要求。
- **Imperial Club 自己的代码在 `vip/`**：`index.html`、`cabinet-test.css`、`sw.js`、`manifest.webmanifest`、`admin.html`、`icons/`、`firestore.rules`、`build_app.py`、`tools/`、`art/`（只有 VIP 用的图：付款二维码、logo）。
  - 代码是从俱乐部复制过来的，里面还留着 `APP_VIP` 开关和俱乐部的部分（别的游戏、联机房等），`vip/build_app.py` 构建时一律把 `APP_VIP` 换成 `true`。以后要清理这些俱乐部专用的代码也可以，别动到 VIP 用的就行。
  - 只给 VIP 的 CSS 用 `.app-vip` 前缀（`<html>` 上的 class）。
- **共用的大图和音乐还放在 `casino/art`、`casino/music`**（荷官、牌桌、扑克牌等，约 130 MB，不想复制两份）。`vip/build_app.py` 先复制 `casino/art`，再把 `vip/art` 盖在上面。**不要改或删 `casino/art` 里的东西**；Imperial Club 想换某张图，就把新图放进 `vip/art` 同名路径，会自动覆盖。俱乐部那边如果删了 Imperial Club 还在用的图，构建会少图，请找用户协调。
- **重要的常量 / 位置**（行号会变，用 grep 找）：
  - `VIP_BAC = { 1: "A", 2: "B", 3: "C", 4: "D", 5: "M8", 6: "M9", 7: "M10", 8: "M11" }`、`VIP_DT = { 1: "DRAGON", 2: "TIGER", 3: "M12", 4: "M13" }`：VIP 桌号和荷官（v1.2.0 起百家乐 8 桌、龙虎 4 桌，荷官按号码排；5 号甜甜没有上 VIP 桌）。VIP 桌的限红看 `tb.vip`，不看桌名。
  - drand 随机数会存在手机的 localStorage（`ic-beacons`），下次打开只抓新的；进场补抓只问一个服务器，单局开牌才两个服务器一起问。
  - `LIMIT_TIERS.vip` / `DT_VIP_LIMITS`：限红（主注 1–200；和 25、对子 18、任一对子 40、完美对子 5、龙宝 7；龙虎同花和 4）。
  - `VIP_CHIPS = [1, 5, 10, 25, 50, 100]`：VIP 筹码面额。
  - `FB_CFG`：Firebase 网页配置（项目 `imperialclub-53433`，公开的，不是机密）。
  - `ADMIN_EMAIL = "imperial26club@gmail.com"`：管理员（规则里也写死了，要邮箱已验证，即 Google 登录）。
  - `WA_NUMBER = "601154312241"`：订单通知的 WhatsApp 号码（用户本人同意公开在网页里）。
  - `art/pay-qr-vip.webp`：「增加筹码」的付款二维码（TNG / DuitNow）。`art/pay-qr.webp` 是俱乐部「请我喝杯咖啡」用的，另一张。
  - `VIP_LOCK = 3500`、`DRAND`、`beacon()`、`vipEnsure()`：drand 开牌（见第 5 节）。
  - `VQ_GAP = 15500, VQ_MAX = 2500`：派彩队列。
  - `VIP_DAY_CAP = 20000`：每日上限（规则里也写死 20000 / 25000，两边要一起改）。
- **⚠️ 更新记录玩家都看得到**：凡是安全、防作弊、每日上限、开牌方式、规则限制、管理员功能之类的改动，**一律不要写细节**，只写「修复了安全漏洞」或「小幅改进」。（用户要求，不能让别人知道。）
- **版本号**：VIP 有自己的更新记录 `<ol id="vipVlist">`，第一行就是版本号（菜单底部显示）。规则：小改 +0.0.1，大改版 +0.1.0 并加 `<i class="vmaj">大改版</i>`。俱乐部的更新记录是 `#clubVlist`，别动。

## 3. Firebase（免费 Spark 方案，没有服务器）

- 项目：`imperialclub-53433`；Firestore 位置 asia-southeast1；登录方式：邮箱/密码 + Google。已授权网域含 `hkleong.github.io`。
- 用户**决定不升级 Blaze**（要预付 RM 120）。所以没有 Cloud Functions，结算在手机上做，靠规则限制。
- **规则只能由用户自己在 Firebase 控制台发布**，我们改不了。规则源文件：`vip/firestore.rules`，每次改都给用户整段贴上。
- 数据结构：
  - `users/{uid}`：`email, name, pid(6 位), chips, created`，VIP 另加 `staked`（已扣未结算的下注）、`vipNet`（累计输赢）、`lastWin`（上次派彩时间）、`lastBuy`（商场）。
    - 子集合 `ledger`（管理员加减记录）、`plays`（每笔扣注/派彩）、`owned`（买过的商品）。
  - `orders/{id}`：玩家「我已付款」的订单（`pending / done / rejected`）。
  - `items/{id}` + `items/{id}/full/main`：商场商品（预览公开；原图 / 短视频只有买家能读；免费方案所以存成 data URL，视频限 0.7 MB）。
  - `vipday/{马来西亚日期序号}`：`net` = 当天所有玩家合计净赢。
- 规则要点（详见文件注释）：
  - 玩家只能改自己的昵称、商场购买（扣刚好标价）、VIP 扣注（≤600，记入 staked）、VIP 派彩（≤2500、≤ 用掉的 staked × 201、距上次 ≥15 秒）。
  - 每笔扣注/派彩必须同时把 `vipday` 移动同样金额；当天合计 ≥20,000 不能再扣注，≥25,000 派彩也停。
  - 管理员能改任何人的筹码、处理订单、归零 `vipday`。
  - `isUploader()`：上传专用账号 `shop-uploader2@imperialclub.app`（UID `jYfJvnQMk4PM05rJLzUPUY3X4Bo1`，2026-12-02 新建）只能新增 / 修改商场商品，不能碰筹码、订单、玩家。**密码不放在仓库里**（仓库是公开网站的来源）；用户手上有，新对话需要时请用户提供，存成文件后用 `UPLOADER_PW_FILE=<文件> node tools/upload.mjs <名称> <CC价格或0> <MP价格或0> <原图/视频> <预览jpg> [介绍]`。旧的 `shop-uploader@imperialclub.app`（UID NseHsz…）已从规则移除。

## NN 与 MP（v1.3.0）

- **CC** = 原来的红色筹码（`chips`）。**NN** = 蓝色筹码（`nn`），只有管理员能加减（管理页「找玩家」选 NN）。**MP** = 金色积分，不存余额，按公式算：`int(wagered / 50) * 10 + mpBonus - mpSpent`（App 的 `mpOf()` 和规则的 `mpEarned()` 要一致）。
- **不能押两边**：同一局不能同时押闲+庄、龙+虎、龙单+龙双、虎单+虎双（`VIP_OPP`，只在 App 里挡；规则看不到注项）。
- 牌桌下方的 CC / NN 切换（`VIP.cur`）：v1.3.4 起每次打开 App 都默认 NN（用户要求），切到 CC 只到关掉 App 为止，不记住。一张桌一局只能用一种（`tb.cur`）；桌上有注时不能换。
- NN 结算（用户决定）：赢了**本金退回 NN、赢的部分给 CC**；和局退回 NN；龙虎和局押龙/虎退一半 NN。按注项算：倍数 ≥1 的本金回 NN，多出的给 CC（`vipPay` 的 `nnBack`）。
- 用户字段：`nn`、`nnStaked`（NN 在桌上未结算）、`wagered`（CC+NN 累积下注，算 MP）、`mpSpent`、`mpBonus`（预留，管理员可手动改）。`plays` 多了 `nn` 字段；`ledger` 多了 `cur`（"cc"/"nn"）。
- 规则：`isNNStake`（≤600，记入 nnStaked 和 wagered，不动 vipday）；`isWin` 一次可同时给 CC 和退 NN：CC ≤ 用掉的 CC 注 ×201 + NN 注 ×200，退的 NN ≤ 用掉的 NN 注。CC 下注的 `wagered` 可加可不加（旧版 App 不加，所以旧 App 配新规则仍能玩）。
- 报表（v1.3.3 起）：NN 当成充值购买，1 NN = 1 CC。输赢 = plays 的 `amount + nn`；买入 / 拿出 = ledger 里 CC 和 NN 的加 / 扣合计（小字列出其中 NN 和订单 RM）。
- 商场：商品可以有 `price`（CC）和/或 `mp`（MP），至少一个；管理员「改价格」会问两个价格，留空就是不能用那种买。`owned` 多了 `cur`。
- 规则测试：`tools/rules-tests/nnmp.test.mjs`（35 项）。

## 4. 发布流程

Pages 分支是 `claude/nice-mayer-kj72ni`（另一位作者 EvilWind 也会推这个分支，**每次发布前先 fetch，确认本地和远端一致**）。

```bash
P=<Pages 分支的 worktree>     # 例如：git worktree add $P origin/claude/nice-mayer-kj72ni
cd $P && git fetch -q origin claude/nice-mayer-kj72ni   # 远端要和本地 HEAD 一样，不一样先合并
python3 /home/user/Leo/vip/build_app.py $P/docs/vip        # 正式版（用户说「上正式版」才做）
bash /home/user/Leo/vip/tools/mktest.sh $P/docs/vip-test     # 测试版
git add docs/vip docs/vip-test && git commit && git push origin HEAD:claude/nice-mayer-kj72ni
```

- **只动 `docs/vip` 和 `docs/vip-test`**。`docs/casino`、`docs/casino-test` 归原来的对话。
- 发布到正式版前要用户明确同意（自动安全检查也会拦）。
- 发布后用 curl 轮询正式网址，确认新内容上线（例如 grep 新版本号）。
- commit 结尾加：
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: <本对话的 session 链接>
  ```

## 5. drand 开牌（v1.1.0–v1.3.4，**v1.3.5 起已关闭**）

> ⚠️ 2026-12-02 用户因为卡顿要求退回：v1.3.5 起 VIP 桌和 v1.0 一样，每靴开局时用公开种子把整靴牌预先洗好（`shoePlan`），倒数到 0 就发牌（`VIP_LOCK = 0`）。**风险已向用户说明**：代码公开，懂技术的人能算出未来每一局。drand 的代码（`beacon`、`vipEnsure`）还留着但不会被用到；要恢复，把 `shoePlan` 里 VIP 的提前返回加回去、`VIP_LOCK` 改回 3500 即可。


- 每张 VIP 桌的牌靴组成在洗牌时定好（`shoePlan`，种子公开无所谓）；**每一局**在停止下注（开牌前 `VIP_LOCK` = 3.5 秒）之后，用 drand quicknet（每 3 秒一个随机数）在那一刻之后发布的第一个随机数，把剩余牌洗一次再抽牌（`vipEnsure`）。下注时谁都算不出结果，所有手机拿到同一个随机数，所以仍是全球同步。
- 中途进场会一次抓回这一靴之前每局的随机数（约几十个请求，会缓存）。
- 两个来源：`api.drand.sh`、`drand.cloudflare.com`。连不上会停在「开牌中」，连上后自动补开。

## 6. 测试方法（Firebase 官方模拟器，本机）

工具在 `vip/tools/`：
- `mktest.sh <目录>`：生成测试版（用 `vip/build_app.py`；`QA=1` 时多出 `window.__qa` 方便测试，不要发布 QA 版）。
- `emupatch.py <目录>`：让该目录的 App 加 `?emu` 时连本机模拟器。
- `firebase.json`：模拟器设定（Firestore 8089、Auth 9099）。
- `rules-tests/`：规则测试（`rules.test.mjs` 34 项、`vip2.test.mjs` 17 项 VIP、`up.test.mjs` 9 项上传账号）。
- `app-tests/`：Playwright 走完整流程（VIP 牌桌、多桌派彩队列、三项防护、商场、管理页、订单 WhatsApp）。

做法（在一个放了 `firebase-tools@13`、`@firebase/rules-unit-testing@3`、`firebase@10` 的目录里）：
```bash
cp vip/firestore.rules rules.rules   # 测试读 rules.rules
npx firebase emulators:exec --only firestore --project imperialclub-rules "node vip2.test.mjs; node rules.test.mjs rules.rules; node up.test.mjs"
# App 流程：先 build + emupatch，开 http.server，再
npx firebase emulators:exec --only firestore,auth --project imperialclub-53433 "node vip-protections.js http://localhost:8791"
```
- 规则里用 `int()` 不要用 `math.floor()`（后者变成 "20789.0"，日期对不上）。
- 管理员账号在模拟器里要把 emailVerified 设为 true（测试脚本里有写法）。
- **不要在正式数据库里留测试账号**；之前留下的 7 个 `@example.com` 测试账号资料，已请用户在控制台删除（登录已删）。

## 7. 已知限制 / 可以做的下一步

- **伪造派彩**：手机结算，懂技术的人仍能在规则上限内伪造（每次 ≤2,500、≤已下注×201、每 15 秒一次、全站每天约 2 万多封顶）。彻底解决要服务器结算：Blaze + Cloud Functions，或免费的 Cloudflare Workers（用 Firebase 服务账号写入）。用户目前选择不做。
- 订单通知是玩家点按钮发 WhatsApp，不是自动推送（自动推送要服务器）。
- 付款不能一键跳 TNG（个人收款码没有公开链接；要 TNG 商家账号的付款链接）。现在是「保存二维码到相册 → 在 TNG 里从相册扫」。
- 用户想要自定义网址（impclub.com 已被注册；impclubapp.com、imperialclubvip.com 等可用），要用户自己买域名，且 GitHub Pages 自定义域名会作用于整个站点。
- 可以加：管理页「删除玩家」按钮（规则已允许管理员删 users）。

## v1.4.1：VIP 牌由服务器发（云端函数 vipHands）

- 用户要求：同一局里**下注多的主注方（闲/庄，或龙/虎）每 6 局输 4 局**。这只能在服务器上做，所以 VIP 桌的牌改由 Firebase 云端函数决定（项目 imperialclub-53433，已升级 Blaze）。
- **服务器**：`vip/functions/index.js`（Node.js 22，区域 asia-southeast1）。
  - 每桌每副牌靴存在 `vipShoes/{game}-{table}-{no}`（每局一段 JSON 文字，另有 `log`：每局的 a/b 下注额、rig = L/W、结果）。
  - 每桌一个「6 局袋子」`vipBag/{game}-{table}`：4 个 L（下注多的一方输）+ 2 个 W（赢），打乱后依序取；没人下主注的局纯随机、不消耗袋子。
  - 牌一定来自这副牌靴（和 App 同一个种子、同样的烧牌），扣掉已发的牌，每局用 crypto 随机重洗后按标准补牌规则发，直到结果符合。
  - 时钟常数（SYNC、syncOff、VIP_LOCK、桌名）**必须和 `vip/index.html` 一致**，改其中一边就要改另一边。
- **App**：下注在开牌前 `VIP_LOCK = 3500` 毫秒截止；截止时扣筹码（`vipStake`），同一笔写入带上 `vipBets/{game}-{table}-{no}-{k}/b/{uid}`（a = 闲/龙，b = 庄/虎）；然后 `vipEnsure` 调用 `vipHands` 拿牌。派彩、NN/CC、每日上限等都没改，仍在手机上结算。
- **规则**：`vipBets` 只能和真实扣筹码的同一笔写入一起创建，a + b 不能超过这笔扣掉的 CC + NN，每局一次，玩家不能读；`vipShoes`/`vipBag` 玩家不能读写。
- **部署**：`.github/workflows/imperial-functions.yml`。推送 `vip/functions/**`、`vip/firestore.rules`、`vip/firebase.json` 到 `claude/trusting-johnson-mb093l` 时自动部署函数**和规则**（GitHub Secret `IMPERIAL_FIREBASE_SA` = 服务账号 github-deploy 的 JSON 密钥）。所以以后改规则**不用再请用户手动贴**，推送就会生效。
- **测试**：模拟器 `firebase emulators:start --only firestore,auth,functions --project imperialclub-53433`（functions 端口 5001；App 带 `?emu` 会自动连）。

## v1.4.3 / v1.4.4：赢家播报、商城多文件、服务器上传接口

- **赢家播报（v1.4.3）**：`vipHands` 决定每局时顺便算出每位玩家在主注（a/b/t = 闲/庄/和 或 龙/虎/和）上的净赢，存进 `vipShoes` 的 `wins`（每局一段 JSON），随牌一起返回；App 结果出来后在荷官画面左下角逐条浮现「🏆 昵称 +金额」（`winFeed`）。下注单 `vipBets` 多了 `t`（押和）和 `n`（昵称），规则要求 a + b + t ≤ 这笔扣掉的 CC + NN。边注（对子、单双等）不算进播报。
- **商城多文件（v1.4.4）**：一件商品最多 10 个文件。商品文档多了 `media`（每个文件的类型列表），文件 0 在 `full/main`，其余在 `full/1`、`full/2`…；只有一个文件的旧商品没有 `media`，照旧。上传时先以 `active: false` 建商品，所有文件写完才改成 `true`。删除商品会删掉全部文件。
- **服务器上传接口 `shopUpload`**（HTTP，`https://shopupload-lavwrmfx4a-as.a.run.app`）：POST JSON，请求头 `x-shop-key` 必须等于 GitHub Secret `SHOP_UPLOAD_KEY`（部署时写进 `functions/.env`）。`{ action: "list" }` 列商品；`{ action: "add", title, desc, price, mp, thumb, kind, data }` 或 `media: [{ kind, data }, …]` 上架。用户会把照片 / 视频发进对话，由 Claude 压缩（视频 < 700 KB）、做模糊预览（缩到 32 px 再放大模糊，360 px 宽）后上架。密钥不要写进仓库。
- 推送时如果**不想**马上部署服务器（`vip/functions/**` 有改动），提交说明里加 `[skip ci]`；之后用 `gh api -X POST repos/hkleong/Leo/actions/workflows/imperial-functions.yml/dispatches -f ref=claude/trusting-johnson-mb093l` 手动部署。

## v1.4.9 (2026-12-08)
- config/vip.dayCap: the admin sets the daily cap (本钱) in 管理; rules read it (default 20,000; wins allowed up to cap + 5,000).
- Stakes up to 1,000 per write and wins up to 5,000 (baccarat tables 7 and 8 are 5–500; LIMIT_TIERS.vip5, VIP_HI).
- vipBets may carry p (player ID) and nc (免佣). vipHands winners carry p; netOf pays 免佣 banker 1:1, or half on a banker 6.
- NN is used first automatically (VIP.cur is a getter); the CC/NN switch is gone. Hold a stack 0.4 s and drag it to another spot.
- Inbox: notices/{id} (to everyone), users/{uid}/inbox/{id} (to one player), users/{uid}/meta/inbox.seen.
- Agents: users.agent (set by the admin). invites/{id} {from, fromName, fromPid, toPid, status}; a player joins by setting
  upline + invite in the same write that flips the invite to accepted (only with no upline yet). Agents read their downlines'
  users doc, plays, ledger and orders. Admin can clear upline (移出下线).
- shopUpload action purgeTest: one-off cleanup of test logins made by mistake on 2026-12-08 (…@example.com, 12:30–13:30 UTC).
