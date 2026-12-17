/* Imperial Club 埃及日蚀 slot (v2.3.0): three identical machines, every round decided here.
 *
 * The phone asks eclipseSpin({ machine, bet }). This function takes the stake (NN first, then CC, as at the tables),
 * deals the board with a crypto RNG, works out the expanding scarabs and the line wins, pays the result (NN back first,
 * the rest as CC) and books it in plays, vipNet, wagered and vipday, all in one transaction. The phone gets back the
 * board as dealt and only replays it (rules.mjs order: scarabs open → their columns turn wild → lines → one result).
 *
 * Game: 6 columns × 5 rows, 7 fixed lines, paid left to right from the first column. A 圣甲虫 (scarab) can land only in
 * columns 2–5; any column with one turns wholly into 日蚀百搭 (wild) before the lines are read, once however many
 * scarabs it holds. Each line pays its longest run (3–6) once. No tumbles, no multipliers.
 * v2.3.2: 3+ scarabs anywhere give FS free spins; a column that turns wild stays wild for the rest of them (new scarabs
 * add more). Once a round has won MAX_WIN× the bet its free spins stop; no spin takes it past HARD_WIN× (it is dealt
 * again, as on 雷神之锤). The table below was set (exact sums for the base game, simulation for the free spins) to
 * return what 雷神之锤 returns on its normal spin.
 *
 * On the wire: spins = boards in the order played (the paid spin, then each free spin); a board = 5 strings (rows,
 * top first) of 6 letters (columns, left first):
 * E 荷鲁斯之眼 · A 翡翠生命之钥 · R 红宝石太阳徽 · O 方尖碑 · M 紫晶簇 · S 圣甲虫.
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");

const COLS = 6, ROWS = 5;
const EGC = {
  // × the bet (the whole stake of the spin) for a run of 3 / 4 / 5 / 6 on one line
  PAY: { E: [1.1, 3.35, 11, 45], A: [0.8, 2.4, 7.5, 33], R: [0.65, 1.95, 6.5, 25.5], O: [0.55, 1.6, 5.5, 21], M: [0.45, 1.3, 4.5, 16.5] },
  // weights of one cell: the five pictures alike; the scarab only in columns 2–5
  W: { E: 99, A: 99, R: 99, O: 99, M: 99 }, S: 6,
  LINES: [[2, 2, 2, 2, 2, 2], [1, 1, 1, 1, 1, 1], [3, 3, 3, 3, 3, 3], [0, 0, 0, 0, 0, 0], [4, 4, 4, 4, 4, 4], [0, 1, 2, 3, 2, 1], [4, 3, 2, 1, 2, 3]],
  FS: 6, TRIG: 3,
};
const STAKES = [0.4, 0.8, 1.2, 2.5, 5];
const MACHINES = ["1", "2", "3"];
const MAX_WIN = 350, HARD_WIN = 400;
const r2 = (x) => Math.round(x * 100) / 100;

// v2.8.1: buying free spins costs BUY.COST× the bet; the bought paid spin holds EGC.TRIG scarabs and its free spins deal
// from BUY.W and BUY.S (no new scarabs), set by simulation so a bought round returns less than a normal spin (~75%)
const BUY = { COST: 100, W: { E: 55, A: 75, R: 99, O: 115, M: 125 }, S: 0 };
// rnd(n) gives an integer in [0, n). w = the weights (EGC, or BUY in a bought round's free spins); force = scarabs the
// board must hold at least (a bought paid spin): missing ones go on random cells of columns 2–5
function deal(rnd, w = EGC, force = 0) {
  const base = Object.keys(w.W), tot = base.reduce((a, k) => a + w.W[k], 0);
  const cell = (col) => {
    let x = rnd(tot + (col > 0 && col < COLS - 1 ? w.S : 0));
    for (const k of base) { if ((x -= w.W[k]) < 0) return k; }
    return "S";
  };
  const g = Array.from({ length: ROWS }, () => Array.from({ length: COLS }, (_, c) => cell(c)));
  let have = g.flat().filter((x) => x === "S").length;
  while (have < force) { const r = rnd(ROWS), c = 1 + rnd(COLS - 2); if (g[r][c] !== "S") { g[r][c] = "S"; have++; } }
  return g.map((row) => row.join(""));
}
// the board (5 strings) and the columns already wild → { wild: columns wild now, scarabs, wins: [{ line, k, n, p }], win: × the bet }
function resolve(board, sticky = []) {
  const wild = sticky.slice();
  for (let c = 1; c < COLS - 1; c++) if (!wild.includes(c) && board.some((row) => row[c] === "S")) wild.push(c);
  wild.sort((a, b) => a - b);
  const scarabs = board.reduce((a, row) => a + [...row].filter((x) => x === "S").length, 0);
  const at = (r, c) => (wild.includes(c) ? "W" : board[r][c]);
  const wins = []; let win = 0;
  EGC.LINES.forEach((rows, line) => {
    const k = at(rows[0], 0); let n = 1;
    while (n < COLS) { const t = at(rows[n], n); if (t !== k && t !== "W") break; n++; }
    if (n >= 3) { const p = EGC.PAY[k][n - 3]; wins.push({ line, k, n, p }); win += p; }
  });
  return { wild, scarabs, wins, win: r2(win) };
}
// a whole round for a bet of 1. A spin that would take the round past HARD_WIN is dealt again (as 雷神之锤 does);
// if 500 deals all would, it pays only what is left and the round is capped.
// bought: the paid spin holds EGC.TRIG scarabs and the free spins deal from BUY
function playRound(rnd, qa, bought) {
  const spins = [];
  let capped = false, w = EGC, force = bought ? EGC.TRIG : 0;
  const dealt = (sticky, room) => {
    let board = deal(rnd, w, force), R = resolve(board, sticky);
    for (let t = 0; R.win > room && t < 500; t++) { board = deal(rnd, w, force); R = resolve(board, sticky); }
    if (R.win > room) { R.win = r2(room); capped = true; }
    spins.push(board);
    return R;
  };
  let first = dealt([], HARD_WIN);
  // tests on the emulator only: a paid spin that starts free spins
  if (qa === "fs") { spins.length = 0; let b = deal(rnd); b = b.map((row, r) => (r < 3 ? row.slice(0, r + 1) + "S" + row.slice(r + 2) : row)); first = resolve(b, []); spins.push(b); }
  let win = first.win, free = 0;
  force = 0; if (bought) w = BUY;
  if (first.scarabs >= EGC.TRIG) {
    let sticky = first.wild;
    while (free < EGC.FS && win < MAX_WIN && !capped) {
      const R = dealt(sticky, HARD_WIN - win);
      win = r2(win + R.win); sticky = R.wild; free++;
    }
  }
  return { spins, win: Math.min(win, HARD_WIN), free, capped };
}

module.exports = function makeEgypt(db) {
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
    const total = r2(Math.min(R.win, HARD_WIN) * bet);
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
      tx.set(plays.doc(), { game: "egypt", table: machine, kind: bought ? "buy" : "spin", amount: -ccIn, nn: -nnIn, at });
      if (total > 0) tx.set(plays.doc(), { game: "egypt", table: machine, kind: "win", amount: ccBack, nn: nnBack, at });
      tx.set(dRef, { net: FieldValue.increment(r2(total - price)) }, { merge: true });
      return { spins: R.spins, board: R.spins[0], free: R.free, capped: R.capped, total, cost: price, nn, chips };
    });
  };
};
module.exports.playRound = playRound;
module.exports.resolve = resolve;
module.exports.deal = deal;
module.exports.EGC = EGC;
module.exports.BUY = BUY;
module.exports.STAKES = STAKES;
