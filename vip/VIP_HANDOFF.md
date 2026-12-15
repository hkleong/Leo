# Imperial Club（VIP App）交接包

> 写给接手 Imperial Club 的新对话。**回复用户一律用中文。**
> 最后更新：2026-12-09（正式版 v1.4.9，测试版 v1.6.0，中间 6 个版本等用户说「上线」）。
> Imperial Club 的代码只在 `vip/`。`casino/`（俱乐部）归另一个对话，**不要改**。

---

## 0. 先看这里：用户的规矩

| 规矩 | 说明 |
|---|---|
| 中文回复 | 所有回复用中文。 |
| 「上线」才发正式版 | 改好的东西先发测试版（vip-test）。**只有用户说「上线」才发正式版**，然后还要跑 hosting 工作流（见第 4 节）。 |
| 「部署」= 推服务器 | 改到 `vip/functions/**`、`vip/firestore.rules`、`vip/firebase.json` 的提交，一推送就**自动部署到正式 Firebase**。先问用户，用户说「部署」再推。只改 `vip/index.html` 等网页文件可以直接推。 |
| 不显示回报率 | 玩家看到的画面、规则、更新记录里**都不能出现 RTP / 回报率**（用户「隐藏回报率」）。代码注释里也别写百分比给玩家看得到的地方。 |
| 更新记录写法 | 安全、防作弊、每日上限、开牌方式、管理员功能之类，**不要写细节**，只写「修复了安全漏洞」「小幅改进」。（v1.4.9 起更新记录只有管理员看得到，但仍照这个规矩。） |
| 密钥不进仓库 | 仓库是公开网站的来源。上传账号密码、`SHOP_UPLOAD_KEY` 都不能写进仓库；要用时请用户提供，存在对话的临时目录。 |
| 测试别碰正式数据 | 测试一律用本机 Firebase 模拟器；测试页面要打 emupatch 并拦掉所有外部 https。不要在正式数据库留测试账号。 |
| 不开 PR | 只推开发分支，除非用户要求。 |
| 新游戏要有加载画面 | 用户要求（2026-12-14）：以后每个新老虎机/新游戏都要有和雷神之锤一样的加载画面。老虎机用 `slotLoad(el, jobs)`（见埃及日蚀的 `#egLoad`、`egEnter`），牌桌类用 `gameLoad`。 |
| 视频要强制加进仓库 | 仓库的 `.gitignore` 有 `*.mp4`，新视频不会自己进 git（2026-12-14 赛博夜城的两段视频因此没上线）。新视频要 `git add -f`；Pages 分支的 `docs/vip`、`docs/vip-test` 也要 `git add -f`。发布前用 `git ls-files docs/vip docs/vip-test | grep mp4` 确认视频都在。 |

---

## 1. 现况一览

| 项目 | 内容 |
|---|---|
| **正式版（新网址）** | https://imperial-club.web.app/ — Firebase Hosting 站点 `imperial-club`，内容 = Pages 分支的 `docs/vip`，**v1.4.9** |
| 正式版（旧网址） | https://hkleong.github.io/Leo/vip/ — 同一份 `docs/vip`，但打开会显示「搬家了」，5 秒后自动跳到新网址（`vip/tools/moved.html`） |
| 英文版 | 同目录的 `en.html`（`vip/tools/en_build.js` 从中文版生成） |
| 管理 | App 菜单里的「管理」（管理员邮箱登录才看得到）；旧的独立页 `admin.html` 还在 |
| **测试版** | https://hkleong.github.io/Leo/vip-test/ — **v1.6.0**（不搬家、不跳转） |
| Firebase 项目 | `imperialclub-53433`（Blaze 方案），区域 asia-southeast1 |

### 等「上线」的内容（测试版有、正式版还没有）

| 版本 | 内容 |
|---|---|
| v1.5.0 | **21点**：1 张桌、最多 5 人，服务器发牌结算（`bjAct`） |
| v1.5.1 | **雷神之锤老虎机** 3 台（`thorSpin`），每局 0.5–20 |
| v1.5.2 | 21点加入**投降**（late surrender） |
| v1.5.3 | 老虎机按钮移进机身、旋转大圆钮居中 |
| v1.5.4 | 雷神之锤新符号图案；拿掉说明行 |
| v1.6.0 | 雷神之锤**金银边框新风格**（照用户给的效果图）、新宝石和闪电图 |

服务器部分（`bjAct`、`thorSpin`、规则）**已经部署在正式 Firebase**，所以上线只需要发网页。

---

## 2. 代码在哪里

- 仓库 `hkleong/Leo`。
- **开发分支** `claude/trusting-johnson-mb093l`：源代码，只推这个分支。
- **Pages 分支** `claude/nice-mayer-kj72ni`：放构建好的网站。另一位作者 EvilWind 也会推这个分支，**发布前一定先 fetch 并合并**。

```
vip/
  index.html            整个 App（HTML + CSS + JS 都在里面，约 7,500 行）
  cabinet-test.css      老虎机机身的共用样式
  admin.html            旧的独立管理页
  sw.js                 Service Worker（VERSION 改了才会让手机换新版）
  manifest.webmanifest, icons/
  art/                  VIP 专用的图（盖在 casino/art 上面）
    thor/*.webp         雷神之锤 12 个符号（从用户给的图去底而来）
    thor-idle.webp, thor-reward-24.webp   雷神人物（平时 / 中奖动画 24 帧）。以后换人物只要换这两张
  firestore.rules       Firestore 规则（推送即自动部署）
  firebase.json         部署设定
  functions/            Cloud Functions（Node 22）
    index.js            vipHands（百家乐/龙虎发牌）、shopUpload（商城上传）、并挂上 bjAct、thorSpin
    bj.js               21点 bjAct
    thor.js             雷神之锤 thorSpin
  build_app.py          构建：复制 casino/art + vip/art，APP_VIP=true，插入搬家提示，生成 en.html
  tools/
    mktest.sh           构建测试版
    emupatch.py         让构建好的页面在 ?emu 时连本机模拟器（index.html 和 en.html）
    en_build.js         中文 → 英文；有剩下的中文会报错，把词条加到 W 字典最上面
    moved.html          旧网址的「搬家了」提示（只在 *.github.io 的 /Leo/vip/ 生效）
    cutout.py           把深色/白色底的图标去底成透明 webp（见第 7 节）
    upload.mjs, clearshop.mjs, setmp.mjs   商城 / MP 小工具
    rules-tests/        规则单元测试
    app-tests/          Playwright 和服务器测试（见第 6 节）
    lint/               只看 no-undef / no-unused-vars 的 eslint
.github/workflows/
  imperial-functions.yml   推送 functions/规则 → 自动部署
  imperial-hosting.yml     手动运行 → 把 docs/vip 部署到 imperial-club.web.app
```

- 共用的大图和音乐（荷官、牌桌、扑克牌…约 130 MB）在 `casino/art`、`casino/music`，构建时复制。**不要改 `casino/art`**；想换图就在 `vip/art` 放同名文件覆盖。
- 代码里还留着俱乐部的部分和 `APP_VIP` 开关（构建时换成 `true`）。只给 VIP 的 CSS 用 `.app-vip` 前缀。
- 英文：JS 里的字串写成 `(EN ? \`English\` : "中文")`；HTML 里的中文靠 `en_build.js` 的 W 字典。

### 重要常量（行号会变，用 grep）
- `FB_CFG`：Firebase 网页配置（公开）。`ADMIN_EMAIL = "imperial26club@gmail.com"`（规则里也写死）。
- `WA_NUMBER = "601154312241"`：订单 WhatsApp（用户同意公开）。
- `VIP_BAC` / `VIP_DT`：百家乐 8 桌、龙虎 4 桌的荷官。`LIMIT_TIERS.vip`、`vip5`（7、8 桌 5–500）、`DT_VIP_LIMITS`。
- `VIP_LOCK = 3500`：开牌前停止下注。时钟常数要和 `functions/index.js` 一致。
- 每日上限（本钱）：`config/vip.dayCap`，管理员在「管理」里改；默认 20,000，派彩可到上限 + 5,000。
- 雷神之锤：`THC`（赔率表，**和 `functions/thor.js` 的 THC 要一致**）、`TN_STAKES`、`TN_MACHINES`、`TN_PIC`（符号图）、`TN_NAME`。

---

## 3. Firebase

- 项目 `imperialclub-53433`，Firestore asia-southeast1，登录：邮箱/密码 + Google。
- 已授权网域：`hkleong.github.io`、`imperial-club.web.app`、`imperial-club.firebaseapp.com`。
- **自动部署**：`imperial-functions.yml`，推送 `vip/functions/**`、`vip/firestore.rules`、`vip/firebase.json` 到开发分支时，部署 functions + 规则。
  - GitHub Secret `IMPERIAL_FIREBASE_SA`：服务账号 github-deploy 的 JSON 密钥。
  - GitHub Secret `SHOP_UPLOAD_KEY`：shopUpload 的密钥。
  - 只想推不想部署：提交说明加 `[skip ci]`。之后手动部署：
    `gh api -X POST repos/hkleong/Leo/actions/workflows/imperial-functions.yml/dispatches -f ref=claude/trusting-johnson-mb093l`
  - 查部署结果：
    `gh api "repos/hkleong/Leo/actions/runs?branch=claude/trusting-johnson-mb093l&per_page=1" --jq '.workflow_runs[0] | [.head_sha[0:7], .name, .status, .conclusion] | @tsv'`

### Cloud Functions（全在 asia-southeast1）
| 函数 | 类型 | 做什么 |
|---|---|---|
| `vipHands` | callable | 百家乐/龙虎每局发牌。下注多的主注方每 6 局输 4 局（`vipBag` 4L+2W），牌来自该靴，crypto 重洗到结果符合。也算赢家播报。 |
| `shopUpload` | HTTP | 商城上架：`x-shop-key` 头要等于 `SHOP_UPLOAD_KEY`。`{action:"list"}` / `{action:"add", title, desc, price, mp, thumb, media:[{kind,data}]}`。网址 `https://shopupload-lavwrmfx4a-as.a.run.app` |
| `bjAct` | callable | 21点一切动作（sit/leave/bet/clear/hit/stand/double/split/surrender/tick），一次交易里改桌子、私密牌靴和玩家筹码。 |
| `thorSpin` | callable | 雷神之锤一局：`{machine, bet, mode: spin/ante/buy}`，扣注、整局开奖、派彩、记账，回传每个落下的符号给手机重播。 |

### 资料结构
- `users/{uid}`：`email, name, pid, chips(CC), nn(NN), staked, nnStaked, vipNet, wagered, wagered2, mpSpent, mpBonus, lastWin, lastBuy, agent, upline, invite`
  - 子集合：`ledger`（管理员加减）、`plays`（每笔下注/派彩；老虎机 `game:"thor"`，`table` = 机号，`kind` = spin/ante/buy/win）、`owned`、`inbox`、`meta/inbox`
- `orders/{id}`：充值订单（pending / done / rejected）。
- `items/{id}` + `items/{id}/full/main|1|2…`：商城商品（预览公开，原文件只有买家能读）。
- `vipday/{马来西亚日期序号}`：当天全站净赢 `net`（每日上限用）。
- `vipShoes/*`、`vipBag/*`、`vipBets/{round}/b/{uid}`：百家乐/龙虎服务器开牌。
- `bjTables/{t}`（公开：座位、下注、桌上的牌、轮到谁、期限）、`bjPriv/{t}`（牌靴和庄家暗牌，手机读不到）。
- `config/vip`（dayCap）、`notices`、`invites`、`ads`。

### 钱怎么算（所有游戏一样）
- **CC** 红色筹码 `chips`；**NN** 蓝色筹码 `nn`（只有管理员能加）；**MP** 积分 = `int(wagered/50)*10 + int(wagered2/50) + mpBonus - mpSpent`（v2.7.4 起新下注记在 `wagered2`，每 50 得 1；`wagered` 是之前的下注，不再增加，每 50 得 10）。
- 下注**先用 NN** 再用 CC；赢了**先把 NN 本金还回 NN**，其余给 CC。
- 每笔都记进 `plays`、`vipNet`、`wagered2`（v2.7.4 前是 `wagered`）、`vipday`。当天 `vipday.net ≥ dayCap` 时 VIP 关闭（"vip closed"）。
- 报表：NN 当充值，1 NN = 1 CC。

---

## 4. 发布流程

用到的路径：
```bash
P=<Pages 分支的 worktree>   # 没有就：git worktree add $P origin/claude/nice-mayer-kj72ni
cd $P && git fetch -q origin claude/nice-mayer-kj72ni && git merge -q --no-edit FETCH_HEAD
```

**测试版**（随时可以）：
```bash
cd /home/user/Leo/vip && bash tools/mktest.sh $P/docs/vip-test
cd $P && git add -A docs/vip-test && git commit -m "vip-test: … [skip ci]" && git push origin HEAD:claude/nice-mayer-kj72ni
```

**正式版**（用户说「上线」才做）：
```bash
python3 /home/user/Leo/vip/build_app.py $P/docs/vip      # 会自动插入搬家提示、生成 en.html
cd $P && git add -A docs/vip && git commit -m "vip: v… [skip ci]" && git push origin HEAD:claude/nice-mayer-kj72ni
# 然后部署新网址：
gh api -X POST repos/hkleong/Leo/actions/workflows/imperial-hosting.yml/dispatches -f ref=claude/trusting-johnson-mb093l
# 等它跑完，curl https://imperial-club.web.app/ 确认版本号
```
- 只动 `docs/vip`、`docs/vip-test`；`docs/casino*` 归另一个对话。
- 构建完对比 `sw.js` 的 VERSION 有变（手机才会换新版）。
- 提交结尾加两行：
  ```
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
  Claude-Session: <本对话的 session 链接>
  ```

---

## 5. 各游戏重点

### 百家乐 / 龙虎（正式版就有）
- 服务器 `vipHands` 决定牌；手机在 `VIP_LOCK` 截止时扣注（同一笔写 `vipBets`），然后要牌、在手机上结算派彩（规则限制上限）。
- 抽佣 / 免佣开关；长按注码拖到另一边；赢家播报（`winFeed`）。

### 21点（v1.5.0，测试版）
- 规则：6 副牌，切牌约 75%，庄家所有 17 点停，A/10 明牌会先查 Blackjack，BJ 赔 3:2，任两张可加倍（分牌后也可，A 分牌不行），对子分一次，**不保险**，v1.5.2 起可**投降**（前两张、未分牌，退一半）。
- 桌 1：1–50，5 座。没有计时器在服务器上跑：期限过了，下一个请求（桌上手机会送 "tick"）推动牌局。
- 手机 UI：`.bj-acts` 5 个按钮（要牌、停牌、加倍、分牌、投降）。

### 雷神之锤（v1.5.1，测试版）
- 6×5，任意位置 8 个以上中奖，连环消除，雷球倍数在一轮消除结束相加乘以奖金；4/5/6 个雷电盾徽赔 3/5/100 倍并送 15 次免费旋转（免费旋转中雷球倍数会累积，3 个以上再送 5 次）。加注 ×1.25（盾徽更常出现）；买免费旋转 88 倍；每局最多 5000 倍。
- **赔率是俱乐部 v0.27.3 之前的原版**（用户指定）。数学只在 `functions/thor.js`，手机的 `THC` 只用来显示赔付表和重播，必须和服务器一致。
- 手机流程 `tnRound`：先用 `acShow` 把画面上的余额扣掉下注，拿到服务器结果后逐格重播，每次中奖用 `tnAdd` 把钱加回画面，最后用服务器的 `R.total`。
- 画面（v1.6.0，金银风格）：
  - 标题区：金字「雷神之锤」+ 机号 + 「买免费旋转」红色按钮 + 雷神人物（`--sprite-height`）+ 右上 **i**（规则）。
  - 转轮：每格一个深蓝小格子（`.tboard` 的背景画格线），符号图 `art/thor/*.webp`，占格子 78%。
  - 控制台：左「下注 − 1 +」+「自动」；中金币「旋转」+ 月桂叶 SVG；右「赢取」+「3×（速度）」「加注」。余额只显示在最上面那一行（`#tnBal` 留着但隐藏）。
  - 格子大小 `--tc` 由屏幕高度算（`calc((87.5dvh - 322px)/5)`，高 ≥700 用 338），保证一个画面放得下。改了标题区或控制台高度要重新量。
- 大厅「老虎机」分页有 3 台机器的卡片（`#vipSlot`）。

### 商城、MP、收件箱、代理
- 商城：商品可用 CC 和/或 MP 买，最多 10 个文件；用户把图/视频发进对话，由 Claude 压缩（视频 < 700 KB）、做模糊预览后用 `shopUpload` 上架。
- 收件箱：`notices`（给所有人）、`users/{uid}/inbox`（给个人）。
- 代理：管理员设 `agent`；代理邀请玩家（`invites`），玩家同意后成为下线；代理能看下线的盈亏、充值、退款。

---

## 6. 测试方法（全部用本机模拟器）

准备一个工作目录（`$WORK`，测试脚本默认 `/tmp/vipwork`）：
```bash
WORK=/tmp/vipwork; mkdir -p $WORK/rt $WORK/vipemu $WORK/qa
cd $WORK/rt && npm i firebase-tools@13 firebase@10.12.2 playwright   # 浏览器用环境里预装的 Chromium
cd $WORK/vipemu && ln -s /home/user/Leo/vip/functions functions && cp /home/user/Leo/vip/firestore.rules rules.rules
cat > firebase.json <<'J'
{ "functions": { "source": "functions", "runtime": "nodejs20" }, "firestore": { "rules": "rules.rules" },
  "emulators": { "firestore": { "host": "127.0.0.1", "port": 8089 }, "auth": { "host": "127.0.0.1", "port": 9099 }, "functions": { "host": "127.0.0.1", "port": 5001 }, "ui": { "enabled": false } } }
J
(cd /home/user/Leo/vip/functions && npm install)
(nohup $WORK/rt/node_modules/.bin/firebase emulators:start --project imperialclub-53433 > emu.log 2>&1 &)   # 等 "All emulators ready"
# 构建测试站并打补丁，开 http 服务
cd /home/user/Leo/vip && D=$WORK/vipemu/site && rm -rf $D && bash tools/mktest.sh $D && python3 tools/emupatch.py $D
cd $D && (nohup python3 -m http.server 8766 --bind 127.0.0.1 > ../http.log 2>&1 &)
```
- 页面网址加 `?emu`：`http://127.0.0.1:8766/index.html?emu`（App 会连模拟器的 Auth、Firestore、Functions）。
- 容器重启后模拟器和 http 服务会停，要重开。

`vip/tools/app-tests/` 里的脚本（`WORK=$WORK node <脚本>`）：
| 脚本 | 测什么 |
|---|---|
| `thor.js` | 雷神之锤完整玩：注册、几次旋转、买免费旋转，检查画面余额 = 服务器余额、plays 记录、无错误；截图 `qa/tn_*.png` |
| `thorbuy.js` | 服务器层：买 10/20/50 次免费旋转的盈亏 |
| `fit.js` | 5 种机型（SE、13、Pixel 7、14 Pro Max、iPad Mini）一个画面放不放得下；截图 `qa/fit_*.png` |
| `w.js` | 量机身、转轮位置 |
| `bj.js`、`bj2.js`、`bj3.js`、`bjsurui.js` | 21点画面流程（多人、加倍分牌、投降按钮） |
| `bjsrv.js`、`bjsim.js`、`bjsur.js` | 21点服务器层（结算、超时、投降） |
| `moved.js` | 旧网址搬家提示（中/英） |
| `vip-table.js` 等旧脚本 | 百家乐/龙虎、多桌、商城、管理页、订单 |

其他：
- Lint：`bash vip/tools/lint/lint.sh vip/index.html | grep -v warning`（要 eslint；这个环境装在 `/opt/node-tools`）。
- 英文版检查：`node vip/tools/en_build.js vip/index.html /tmp/en.html`（失败会列出剩下的中文）。
- 规则测试：`vip/tools/rules-tests/`（旧的 Spark 时期写法，部分规则已改，需要时再更新）。

---

## 7. 美术素材

- 雷神之锤符号：`vip/art/thor/` 12 张 200×200 透明 webp：hammer、gauntlet（护手）、halo（雷神之冠）、lightning（闪电）、ruby、amethyst、citrine（黄水晶）、emerald、sapphire、token（雷电盾徽）、orb / orb-off（雷球亮/暗）。
- 来源是用户给的两个压缩包（ThunderGod_12_Icons1.zip、Gems_and_Lightning.zip），用 `tools/cutout.py` 去底：
  ```bash
  python3 vip/tools/cutout.py 原图.png 输出.webp [裁切 x0,y0,x1,y1]   # 需要 numpy、scipy、Pillow
  ```
  深色底和白色底都行；有卡片边框的（雷球、白底宝石）加裁切比例去掉边框。
- 闪电现在用的是 `Lightning_UI_Original`（只有 131px，放大后略糊），用户有大图可以换。
- 用户效果图的**标题区大插画**（雷暴、城堡、大雷神）还没有素材，现在用 CSS 雷暴背景 + 雷神小图。用户给图后可放进 `.cabinet-crown` 当背景。

---

## 8. 已知限制 / 可以做的下一步

- 百家乐/龙虎的**派彩还在手机上结算**（规则限制上限）；21点和老虎机已经是服务器结算。要彻底防作弊，可把百家乐/龙虎派彩也搬到函数里。
- 订单通知是玩家点按钮发 WhatsApp，不是自动推送。
- 付款不能一键跳 TNG（个人收款码没有链接）。
- 1.5.3 更新记录写「上排显示余额」，1.6.0 已改成余额只在顶栏，不影响使用。
- 老虎机目前只有 1 款（3 台同样的机器）；21点只有 1 张桌。

---

## 8. 埃及日蚀（v2.3.0，2026-12-14 直接上线）

- 3 台（`eclipseSpin`，`functions/egypt.js`），每局 0.4–5，和雷神之锤同样的注码。6×5、7 条固定线、从第 1 列起算；圣甲虫（只在第 2–5 列）所在整列变日蚀百搭；每条线只算最长一段；无消除、无倍数、无免费旋转；每局最多 400 倍。
- **机率**：用户要求「和雷神一样」。赔率表按雷神之锤一般旋转的实测回报（3,000 万局模拟）对齐；埃及日蚀的回报可精确计算（每条线独立期望 × 7）。改赔率或圣甲虫权重时，`functions/egypt.js` 的 `EGC` 和 `index.html` 的 `EGC.PAY / LINES` 要一致。不要把回报率写进玩家看得到的地方。
- 素材在 `vip/art/egypt/`（来自用户的 Egypt_Eclipse 交接包，符号缩到 256px）。画面：`#v-egypt`、CSS 前缀 `#v-egypt` / `html.on-egypt`；规则 `#rules-eg`（顶栏 i 按钮进入哪个机器就开哪个规则）。
- 测试：`tools/app-tests/egypt.js`（`DEV=机型 PG=en.html N=局数`）。
- v2.3.2 加了免费旋转（3 只以上圣甲虫送 6 次，百搭列整轮保留）、差一只的悬念、逐条亮线、埃及大奖画面（之后用户会给视频替换）；一般赔率因此下调，整体仍对齐雷神之锤。
- v2.3.3 加载画面 `#egLoad`（共用的 `slotLoad`）；转轮转动不模糊（用户要求）。
- 免费旋转测试：`tools/app-tests/egypt-fs.js`（服务器只在模拟器里接受 `qa:"fs"`）。
- v2.3.4 大奖画面换成阿努比斯动画：`art/egypt/win.mp4`（上半彩色、下半透明遮罩，720×2160）+ `win-still.webp`，和雷神之锤共用播放器 `bwHero(theme)`（`BW_CLIPS`），播完停在最后一帧。
- v2.3.5 机器顶部换成用户给的循环视频 `art/egypt/hero.mp4`（3:1）+ `hero-poster.webp`，只在机器里播放；v2.3.6 赢钱时黑日发光叠在视频的日蚀上（`.eg-sun`，位置按视频量好）。
- 测试站专用：`tools/mktest.sh` 在埃及日蚀顶栏规则按钮旁加 ▶ 按钮（`#egBwTest`），播放大奖画面，不动余额；正式站没有。

---

## 9. 赛博夜城（v2.4.0，2026-12-14 直接上线）

- 1 台（`cyberSpin`，`functions/cyber.js`），顶替埃及日蚀 3 号机（用户说「替换掉其中一个埃及的老虎机」，没指定哪台，默认 3 号）。埃及日蚀前端只剩 1、2 号；`functions/egypt.js` 仍接受 3 号，免得旧页面出错。
- 5×3。平常只看中间一行，从最左起 3 / 4 / 5 连中奖（交接包的 demo 只算 5 连，demo 数值写明只是离线用，上线改成 3 连起，用户若要改回告诉他）。6 颗以上能量核心 → 锁定重转：3 次，新核心回到 3 次；整行 5 颗另赢 8 倍；15 格满或次数用完结束。每局最多 400 倍（超过重开，和埃及日蚀一样）。
- **机率**：用户要求「和其他老虎机一样」。精确计算（逐行核心数 × 剩余次数的动态规划）总回报 0.8875，和雷神之锤 ≈0.887、埃及日蚀 ≈0.8871 对齐；4 × 500 万局模拟确认。改 `CYC` 时 `index.html` 的 `CYC.PAY / TRIG / LIVES / ROW` 要一致。不要把回报率写进玩家看得到的地方。
- 素材在 `vip/art/cyber/`（用户的 Cyber_Night_5x3 交接包和视频）：顶部是会动的夜城视频（已含面具守卫），大奖用 `win.mp4`（颜色在上、透明遮罩在下，720×2160），只播一次、播完消失（交接包要求不循环）。
- 画面 `#v-cyber`、CSS 前缀 `#v-cyber` / `html.on-cyber` / `.cy-`；规则 `#rules-cy`；加载画面 `#cyLoad`（共用 `slotLoad`）。
- 模拟器测试：服务器只在模拟器里接受 `qa:"bonus"`（强制 6 颗核心）；页面在 `?emu` 下可设 `window.__cyQa = "bonus"`。
