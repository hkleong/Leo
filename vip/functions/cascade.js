/* Imperial Club 天穹钟塔 / 赤曜神坛 slots (v2.5.0): one machine each, every round decided here.
 *
 * The phone asks cascadeSpin({ game, machine, bet }) with game "sky" (天穹钟塔) or "crimson" (赤曜神坛). As on the other
 * machines, this function takes the stake (NN first, then CC), deals the whole round with a crypto RNG (the spin, its
 * tumbles and any free spins), pays it (NN back first, the rest as CC) and books it in plays, vipNet, wagered and
 * vipday in one transaction. The phone gets back every symbol in the order it was dealt and replays the round with the
 * same engine (the code between the ENGINE markers is copied into index.html as it is).
 *
 * Game (the designers' shared rules for both machines): 6 columns × 5 rows, and above each column a door that opens
 * left to right. 8 or more of one picture anywhere pay (not on lines); every picture that pays goes, the rest fall and
 * new ones drop in, again until nothing pays. The 1st, 4th, 7th, 10th, 13th and 16th tumble that pays opens the next
 * door: that column gets a sixth cell from the next drop on. Closed doors take no part. A paid spin starts with every
 * door shut. 4+ scatters give 10 free spins; in free spins 3+ scatters give 5 more, and the doors and the tumble count
 * carry on from spin to spin (they start shut). The multiplier pictures count only on a spin that wins: in the paid
 * spin their sum multiplies that spin's win; in free spins they add up into a running multiplier for that spin and the
 * ones after. A round worth more than 400× the bet is dealt again (as on 埃及日蚀 and 赛博夜城).
 * The weights and pays below are set by simulation so the machines return what the other machines return.
 *
 * On the wire: spins = one array per spin (the paid spin first, then each free spin) of the codes in the order they were
 * dealt: the starting board column by column (left to right, each column from the bottom up), then each tumble's new
 * pictures column by column, bottom up. Codes: "A" … "G" pictures, "S" scatter, "M<v>" multiplier ×v.
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");

/* ENGINE BEGIN (copied into index.html) */
const CCG = {
  sky: {
    // A 怀表 · B 望远镜 · C 罗盘 · D 沙漏 · E 红宝石 · F 欧泊 · G 齿轮 · S 塔铃 · M 星盘
    N: [8, 10, 12],
    W: { A: 9, B: 10, C: 11, D: 12, E: 13, F: 14, G: 15, S: 1.48, M: 1 },
    FW: { A: 9, B: 10, C: 11, D: 12, E: 13, F: 14, G: 15, S: 1.4, M: 2 },
    PAY: { A: [0.72, 1.81, 3.62], B: [0.36, 0.88, 2.19], C: [0.21, 0.44, 1.08], D: [0.15, 0.29, 0.72], E: [0.09, 0.21, 0.54], F: [0.05, 0.15, 0.36], G: [0.05, 0.09, 0.21] },
    MV: [[2, 300], [3, 200], [4, 120], [5, 90], [6, 60], [8, 40], [10, 30], [12, 18], [15, 12], [20, 8], [25, 5], [50, 1.5], [100, 0.5]],
  },
  crimson: {
    // A 风火轮 · B 三尖枪 · C 元宝 · D 红金法杖 · E 翡翠如意 · F 仙桃 · S 火符 · M 雷鼓
    N: [9, 11, 13],
    W: { A: 11, B: 12, C: 12.5, D: 13, E: 13.5, F: 14, S: 1.35, M: 1 },
    FW: { A: 11, B: 12, C: 12.5, D: 13, E: 13.5, F: 14, S: 1.4, M: 2 },
    PAY: { A: [0.99, 2.45, 4.91], B: [0.48, 1.24, 2.96], C: [0.26, 0.65, 1.56], D: [0.16, 0.4, 1.02], E: [0.11, 0.26, 0.65], F: [0.08, 0.16, 0.4] },
    MV: [[2, 300], [3, 200], [4, 120], [5, 90], [6, 60], [8, 40], [10, 30], [12, 18], [15, 12], [20, 8], [25, 5], [50, 1.5], [100, 0.5]],
  },
};
const CC_RULE = { COLS: 6, ROWS: 5, UNLOCK: [1, 4, 7, 10, 13, 16], FS: 10, FS_RE: 5, TRIG: 4, RE: 3, SCAT: { 4: 3, 5: 5, 6: 100 } };
const ccOpened = (drops) => CC_RULE.UNLOCK.filter((t) => drops >= t).length;
// G.N: how many of a picture pay its first, second and third prize
const ccPay = (G, k, n) => { const p = G.PAY[k], N = G.N; if (!p || n < N[0]) return 0; return n >= N[2] ? p[2] : n >= N[1] ? p[1] : p[0]; };
const ccMult = (code) => (code[0] === "M" ? +code.slice(1) || 0 : 0);
// one spin. draw() gives the next code; st = { opened, drops } (the doors as the spin starts; a paid spin starts at 0).
// Returns the steps to show: start = the first board, tumbles = [{ wins: {k: [n, pay]}, gone: [[col, row]…],
// opened, board }]; raw = the pays added up (× the bet, before multipliers); msum = the multipliers on the last board;
// scat = scatters on the last board (they never leave, so it is the most the spin showed).
function ccSpin(G, draw, st) {
  const R = CC_RULE;
  let opened = st.opened, drops = st.drops;
  let cols = Array.from({ length: R.COLS }, (_, c) => Array.from({ length: R.ROWS + (c < opened ? 1 : 0) }, () => draw()));
  const start = cols.map((c) => c.slice()), tumbles = [];
  let raw = 0;
  for (let guard = 0; guard < 200; guard++) {
    const cnt = {};
    cols.forEach((col) => col.forEach((x) => { if (G.PAY[x]) cnt[x] = (cnt[x] || 0) + 1; }));
    const wins = {};
    let w = 0;
    for (const k of Object.keys(cnt).sort()) { const p = ccPay(G, k, cnt[k]); if (p) { wins[k] = [cnt[k], p]; w += p; } }
    if (!w) break;
    raw += w; drops++;
    const was = opened; opened = ccOpened(drops);
    const gone = [];
    cols = cols.map((col, c) => {
      const keep = [];
      col.forEach((x, r) => { if (wins[x]) gone.push([c, r]); else keep.push(x); });
      const want = R.ROWS + (c < opened ? 1 : 0);
      while (keep.length < want) keep.push(draw());
      return keep;
    });
    tumbles.push({ wins, gone, opened, newDoors: opened - was, board: cols.map((c) => c.slice()) });
  }
  let msum = 0, scat = 0;
  cols.forEach((col) => col.forEach((x) => { msum += ccMult(x); if (x === "S") scat++; }));
  return { start, tumbles, raw, msum, scat, opened, drops };
}
// a whole round from a list of spins' draws (or from a dealer): returns every spin's steps and the win (× the bet)
function ccRound(G, dealer) {
  const out = [];
  const first = ccSpin(G, dealer(0, false), { opened: 0, drops: 0 });
  let win = first.raw * (first.raw && first.msum ? first.msum : 1);
  const sp = first.scat >= CC_RULE.TRIG ? CC_RULE.SCAT[Math.min(first.scat, 6)] : 0;
  win += sp;
  out.push({ ...first, spinWin: win, scatPay: sp, acc: 0 });
  let free = 0;
  if (first.scat >= CC_RULE.TRIG) {
    let left = CC_RULE.FS, acc = 0, st = { opened: 0, drops: 0 };
    for (let i = 1; left > 0 && i < 500; i++) {
      left--;
      const draw = dealer(i, true);
      if (!draw) break;
      const s = ccSpin(G, draw, st);
      st = { opened: s.opened, drops: s.drops };
      if (s.raw && s.msum) acc += s.msum;
      const sw = s.raw * (acc || 1);
      win += sw;
      const more = s.scat >= CC_RULE.RE ? CC_RULE.FS_RE : 0;
      left += more;
      free++;
      out.push({ ...s, spinWin: sw, acc, more, left });
    }
  }
  return { spins: out, win: Math.round(win * 100) / 100, free };
}
/* ENGINE END */

// v2.8.1: buying free spins costs COST× the bet; the bought paid spin holds CC_RULE.TRIG scatters and its free spins
// deal from FW (set by simulation so a bought round returns a little less than a normal spin)
const BUY = {
  COST: 100,
  FW: { sky: { ...CCG.sky.FW, G: 16 }, crimson: { ...CCG.crimson.FW, F: 21 } },
};
const STAKES = [0.4, 0.8, 1.2, 2.5, 5];
const GAMES = { sky: ["1"], crimson: ["1"] };
const HARD_WIN = 400;
const r2 = (x) => Math.round(x * 100) / 100;

// weighted tables for the crypto dealer
const tab = (w) => { const ks = Object.keys(w), iw = ks.map((k) => Math.round(w[k] * 100)); return { ks, iw, tot: iw.reduce((a, b) => a + b, 0) }; };
const pickT = (t, rnd) => { let x = rnd(t.tot); for (let i = 0; i < t.ks.length; i++) { if ((x -= t.iw[i]) < 0) return t.ks[i]; } return t.ks[0]; };
const TABS = {};
for (const g of Object.keys(CCG)) {
  const G = CCG[g];
  TABS[g] = { base: tab(G.W), free: tab(G.FW), mult: tab(Object.fromEntries(G.MV.map((m, i) => [i, m[1]]))) };
}
const buyTabs = () => { for (const g of Object.keys(CCG)) TABS[g].buy = tab(BUY.FW[g]); };
buyTabs();
// deal one round with rnd(n) → integer in [0, n). qa (emulator tests only): "fs" starts free spins, "big" a big round
// bought: 4 of the paid spin's 30 starting cells (random) are scatters and the free spins deal from BUY.FW
function dealRound(game, rnd, qa, bought) {
  const G = CCG[game], T = TABS[game];
  for (let t = 0; ; t++) {
    const lists = [];
    let forceS = qa === "fs" || qa === "big" ? 4 : 0;
    const at = new Set();
    if (bought) while (at.size < CC_RULE.TRIG) at.add(rnd(CC_RULE.COLS * CC_RULE.ROWS));
    const dealer = (i, free) => {
      const list = []; lists[i] = list;
      const table = free ? (bought ? T.buy : T.free) : T.base;
      let n = 0;
      return () => {
        let k;
        // qa: the first 4 cells of the paid spin's board are scatters, spread over the columns
        if (i === 0 && forceS > 0 && n < 30 && n % 7 === 3) { k = "S"; forceS--; }
        else if (i === 0 && n < 30 && at.has(n)) k = "S";
        else k = pickT(table, rnd);
        if (qa === "big" && free && k !== "S" && rnd(6) === 0) k = "M";
        n++;
        const code = k === "M" ? "M" + G.MV[+pickT(T.mult, rnd)][0] : k;
        list.push(code);
        return code;
      };
    };
    const R = ccRound(G, dealer);
    if (R.win <= HARD_WIN || t >= 500) return { spins: lists, win: Math.min(R.win, HARD_WIN), free: R.free, capped: R.win > HARD_WIN };
  }
}

module.exports = function makeCascade(db) {
  const dayId = (now) => String(Math.floor((now + 28800000) / 86400000));
  const rnd = (n) => crypto.randomInt(n);
  return async (req) => {
    const uid = req.auth && req.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "sign in");
    const d = req.data || {};
    const game = String(d.game || ""), machine = String(d.machine || ""), bet = +d.bet, bought = d.mode === "buy";
    if (!GAMES[game] || !GAMES[game].includes(machine)) throw new HttpsError("invalid-argument", "machine");
    if (!STAKES.includes(bet)) throw new HttpsError("invalid-argument", "bet");
    if (d.mode !== undefined && d.mode !== "spin" && !bought) throw new HttpsError("invalid-argument", "mode");
    const price = bought ? r2(bet * BUY.COST) : bet;
    const R = dealRound(game, rnd, process.env.FUNCTIONS_EMULATOR === "true" ? d.qa : undefined, bought);
    const total = r2(R.win * bet);
    const now = Date.now(), dRef = db.doc("vipday/" + dayId(now));
    const [ds, cs] = await Promise.all([dRef.get(), db.doc("config/vip").get()]);
    const dayNet = ds.exists ? +ds.data().net || 0 : 0;
    const cap = cs.exists && +cs.data().dayCap > 0 ? +cs.data().dayCap : 20000;
    if (dayNet >= cap) throw new HttpsError("failed-precondition", "vip closed");
    return db.runTransaction(async (tx) => {
      const uRef = db.doc("users/" + uid);
      const us = await tx.get(uRef);
      if (!us.exists) throw new HttpsError("failed-precondition", "no account");
      const u = us.data();
      const nnHave = Math.max(0, +u.nn || 0), ccHave = Math.max(0, +u.chips || 0);
      if (nnHave + ccHave < price) throw new HttpsError("failed-precondition", "chips");
      const nnIn = Math.min(nnHave, price), ccIn = r2(price - nnIn);
      const nnBack = Math.min(nnIn, total), ccBack = r2(total - nnBack);
      const nn = r2(nnHave - nnIn + nnBack), chips = r2(ccHave - ccIn + ccBack);
      const up = { nn, chips, vipNet: FieldValue.increment(r2(total - price)), wagered2: FieldValue.increment(price) };   // v2.7.4: 1 MP for every 50
      if (total > price) up.lastWin = FieldValue.serverTimestamp();
      tx.update(uRef, up);
      const plays = db.collection("users/" + uid + "/plays"), at = FieldValue.serverTimestamp();
      tx.set(plays.doc(), { game, table: machine, kind: bought ? "buy" : "spin", amount: -ccIn, nn: -nnIn, at });
      if (total > 0) tx.set(plays.doc(), { game, table: machine, kind: "win", amount: ccBack, nn: nnBack, at });
      tx.set(dRef, { net: FieldValue.increment(r2(total - price)) }, { merge: true });
      return { spins: R.spins, total, cost: price, free: R.free, capped: R.capped, nn, chips };
    });
  };
};
module.exports.CCG = CCG;
module.exports.CC_RULE = CC_RULE;
module.exports.ccSpin = ccSpin;
module.exports.ccRound = ccRound;
module.exports.dealRound = dealRound;
module.exports.BUY = BUY;
module.exports.buyTabs = buyTabs;
module.exports.STAKES = STAKES;
