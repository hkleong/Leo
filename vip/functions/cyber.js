/* Imperial Club 赛博夜城 slot (v2.4.0): one machine, every round decided here.
 *
 * The phone asks cyberSpin({ machine, bet }). As on 埃及日蚀, this function takes the stake (NN first, then CC), deals
 * the round with a crypto RNG, pays it (NN back first, the rest as CC) and books it in plays, vipNet, wagered and vipday
 * in one transaction. The phone only replays what it gets back.
 *
 * Game (the designer's 5 × 3 handoff): 5 columns × 3 rows. The normal spin reads only the middle row: a run of 3, 4 or 5
 * of the same picture from the left pays. 6 or more 能量核心 (cores) anywhere on the board start 锁核重转 (hold and
 * respin): every core locks with a value, the other cells respin, 3 respins; a new core sets the respins back to 3.
 * A row of 5 locked cores pays its row prize once. It ends when all 15 cells are locked or the respins run out; then
 * every locked core's value and the row prizes are paid. No circuit feature, no columns, no multipliers.
 * Each open cell has a 6% respin chance. Mean core value is 1.5 times the stake.
 *
 * On the wire: board = 15 letters, row by row (top row first, left to right), cell i = row * 5 + col:
 * C 能量核心 · D 巡航无人机 · X 粉晶六边体 · B 赤红电池 · P 紫晶芯片 · K 金色权限卡 · H 暗铠面具.
 * cores = { cell: value } for the cores locked by the paid spin (only when it starts the respins);
 * respins = one { cell: value } per respin with the cores it added ({} = none).
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");

const COLS = 5, ROWS = 3, CELLS = 15;
const CYC = {
  // × the bet for a run of 3 / 4 / 5 on the middle row, from the left
  PAY: { H: [25, 120, 400], K: [15, 60, 250], P: [10, 30, 120], B: [6, 18, 60], X: [4, 12, 40], D: [3, 9, 30] },
  // weights of one cell on the paid spin
  W: { C: 18, D: 22, X: 20, B: 15, P: 12, K: 8, H: 5 },
  TRIG: 6, LIVES: 3,
  // in a respin each open cell turns into a core with chance Q / QD
  Q: 600, QD: 10000,
  // the value of a core, × the bet: [value, weight]
  VAL: [[0.5, 800], [1, 645], [2, 300], [3, 160], [5, 45], [10, 40], [25, 10]],
  ROW: 8,   // × the bet for a whole row of 5 locked cores, once per row
};
// v2.8.1: buying the respins costs COST× the bet; the bought paid spin holds TRIG cores and that round's cores take
// their values from VAL (set by simulation so a bought round returns a little less than a normal spin)
const BUY = { COST: 100, VAL: [[1, 135], [2, 235], [3, 250], [5, 230], [10, 190], [25, 85], [50, 32], [100, 11]] };
const STAKES = [0.4, 0.8, 1.2, 2.5, 5];
const MACHINES = ["1"];
const HARD_WIN = 400;
const r2 = (x) => Math.round(x * 100) / 100;

// rnd(n) gives an integer in [0, n)
function pick(rnd, table) {
  const tot = table.reduce((a, [, w]) => a + w, 0);
  let x = rnd(tot);
  for (const [k, w] of table) if ((x -= w) < 0) return k;
  return table[table.length - 1][0];
}
const CELL = Object.entries(CYC.W);
const deal = (rnd) => Array.from({ length: CELLS }, () => pick(rnd, CELL)).join("");
const coreValue = (rnd, bought) => pick(rnd, bought ? BUY.VAL : CYC.VAL);
// the middle row: the longest run from the left, 3+ of one picture (cores don't pay here)
function lineWin(board) {
  const row = board.slice(COLS, COLS * 2), k = row[0];
  if (k === "C") return { k, n: 0, p: 0 };
  let n = 1; while (n < COLS && row[n] === k) n++;
  return n >= 3 ? { k, n, p: CYC.PAY[k][n - 3] } : { k, n: 0, p: 0 };
}
// the hold and respin round from its locked cores → { respins, rows, win } (win × the bet)
function respin(rnd, cores, bought) {
  const held = { ...cores }, respins = [];
  let lives = CYC.LIVES;
  while (lives > 0 && Object.keys(held).length < CELLS) {
    const add = {};
    for (let i = 0; i < CELLS; i++) if (!(i in held) && rnd(CYC.QD) < CYC.Q) { add[i] = coreValue(rnd, bought); held[i] = add[i]; }
    respins.push(add);
    lives = Object.keys(add).length ? CYC.LIVES : lives - 1;
  }
  const rows = [];
  for (let r = 0; r < ROWS; r++) if ([0, 1, 2, 3, 4].every((c) => r * COLS + c in held)) rows.push(r);
  const win = Object.values(held).reduce((a, v) => a + v, 0) + rows.length * CYC.ROW;
  return { respins, rows, win: r2(win) };
}
// a whole round for a bet of 1; a round over HARD_WIN is dealt again (as on 埃及日蚀); after 500 tries it is capped
// bought: the paid spin holds CYC.TRIG cores (missing ones on random cells) and the cores take BUY.VAL
function playRound(rnd, qa, bought) {
  for (let t = 0; ; t++) {
    let board = deal(rnd);
    if (bought) { const b = [...board]; let have = b.filter((x) => x === "C").length; while (have < CYC.TRIG) { const i = rnd(CELLS); if (b[i] !== "C") { b[i] = "C"; have++; } } board = b.join(""); }
    // tests on the emulator only: a paid spin that starts the respins
    if (qa === "bonus") board = board.split("").map((x, i) => ([0, 2, 6, 8, 12, 14].includes(i) ? "C" : x)).join("");
    const L = lineWin(board);
    const at = [...board].map((x, i) => (x === "C" ? i : -1)).filter((i) => i >= 0);
    let cores = {}, B = { respins: [], rows: [], win: 0 };
    if (at.length >= CYC.TRIG) {
      at.forEach((i) => { cores[i] = coreValue(rnd, bought); });
      B = respin(rnd, cores, bought);
    } else cores = {};
    const win = r2(L.p + B.win);
    if (win <= HARD_WIN || t >= 500) return { board, line: L, cores, respins: B.respins, rows: B.rows, win: Math.min(win, HARD_WIN), capped: win > HARD_WIN };
  }
}

module.exports = function makeCyber(db) {
  const dayId = (now) => String(Math.floor((now + 28800000) / 86400000));
  const rnd = (n) => crypto.randomInt(n);
  return async (req) => {
    const uid = req.auth && req.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "sign in");
    const d = req.data || {};
    const machine = String(d.machine || ""), bet = +d.bet, bought = d.mode === "buy";
    if (!MACHINES.includes(machine)) throw new HttpsError("invalid-argument", "machine");
    if (!STAKES.includes(bet)) throw new HttpsError("invalid-argument", "bet");
    if (d.mode !== undefined && d.mode !== "spin" && !bought) throw new HttpsError("invalid-argument", "mode");
    const price = bought ? r2(bet * BUY.COST) : bet;
    const R = playRound(rnd, process.env.FUNCTIONS_EMULATOR === "true" ? d.qa : undefined, bought);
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
      tx.set(plays.doc(), { game: "cyber", table: machine, kind: bought ? "buy" : "spin", amount: -ccIn, nn: -nnIn, at });
      if (total > 0) tx.set(plays.doc(), { game: "cyber", table: machine, kind: "win", amount: ccBack, nn: nnBack, at });
      tx.set(dRef, { net: FieldValue.increment(r2(total - price)) }, { merge: true });
      return { board: R.board, cores: R.cores, respins: R.respins, capped: R.capped, total, cost: price, nn, chips };
    });
  };
};
module.exports.playRound = playRound;
module.exports.lineWin = lineWin;
module.exports.deal = deal;
module.exports.CYC = CYC;
module.exports.BUY = BUY;
module.exports.STAKES = STAKES;
