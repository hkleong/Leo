/* Imperial Club 埃及日蚀 slot (v2.3.0): three identical machines, every round decided here.
 *
 * The phone asks eclipseSpin({ machine, bet }). This function takes the stake (NN first, then CC, as at the tables),
 * deals the board with a crypto RNG, works out the expanding scarabs and the line wins, pays the result (NN back first,
 * the rest as CC) and books it in plays, vipNet, wagered and vipday, all in one transaction. The phone gets back the
 * board as dealt and only replays it (rules.mjs order: scarabs open → their columns turn wild → lines → one result).
 *
 * Game: 6 columns × 5 rows, 7 fixed lines, paid left to right from the first column. A 圣甲虫 (scarab) can land only in
 * columns 2–5; any column with one turns wholly into 日蚀百搭 (wild) before the lines are read, once however many
 * scarabs it holds. Each line pays its longest run (3–6) once. No tumbles, no free spins, no multipliers.
 * The table below was set (by simulation) to return what 雷神之锤 returns on its normal spin; one round pays at most
 * HARD_WIN× the bet, as on 雷神之锤.
 *
 * On the wire: board = 5 strings (rows, top first) of 6 letters (columns, left first):
 * E 荷鲁斯之眼 · A 翡翠生命之钥 · R 红宝石太阳徽 · O 方尖碑 · M 紫晶簇 · S 圣甲虫.
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");

const COLS = 6, ROWS = 5;
const EGC = {
  // × the bet (the whole stake of the spin) for a run of 3 / 4 / 5 / 6 on one line
  PAY: { E: [1.45, 4.35, 14.5, 58], A: [1.05, 3.1, 10, 42.5], R: [0.8, 2.5, 8.5, 33], O: [0.7, 2.05, 7, 27], M: [0.55, 1.65, 5.5, 21.5] },
  // weights of one cell: the five pictures alike; the scarab only in columns 2–5
  W: { E: 99, A: 99, R: 99, O: 99, M: 99 }, S: 6,
  LINES: [[2, 2, 2, 2, 2, 2], [1, 1, 1, 1, 1, 1], [3, 3, 3, 3, 3, 3], [0, 0, 0, 0, 0, 0], [4, 4, 4, 4, 4, 4], [0, 1, 2, 3, 2, 1], [4, 3, 2, 1, 2, 3]],
};
const STAKES = [0.4, 0.8, 1.2, 2.5, 5];
const MACHINES = ["1", "2", "3"];
const HARD_WIN = 400;
const r2 = (x) => Math.round(x * 100) / 100;

// rnd(n) gives an integer in [0, n)
function deal(rnd) {
  const base = Object.keys(EGC.W), tot = base.reduce((a, k) => a + EGC.W[k], 0);
  const cell = (col) => {
    let x = rnd(tot + (col > 0 && col < COLS - 1 ? EGC.S : 0));
    for (const k of base) { if ((x -= EGC.W[k]) < 0) return k; }
    return "S";
  };
  return Array.from({ length: ROWS }, () => Array.from({ length: COLS }, (_, c) => cell(c)).join(""));
}
// the board (5 strings) → { wild: columns turned wild, wins: [{ line, k, n }], win: × the bet }
function resolve(board) {
  const wild = [];
  for (let c = 1; c < COLS - 1; c++) if (board.some((row) => row[c] === "S")) wild.push(c);
  const at = (r, c) => (wild.includes(c) ? "W" : board[r][c]);
  const wins = []; let win = 0;
  EGC.LINES.forEach((rows, line) => {
    const k = at(rows[0], 0); let n = 1;
    while (n < COLS) { const t = at(rows[n], n); if (t !== k && t !== "W") break; n++; }
    if (n >= 3) { const p = EGC.PAY[k][n - 3]; wins.push({ line, k, n, p }); win += p; }
  });
  return { wild, wins, win: r2(win) };
}
// a whole round for a bet of 1; a board that would pay past HARD_WIN is dealt again (as 雷神之锤 does)
function playRound(rnd) {
  let board = deal(rnd), R = resolve(board);
  for (let t = 0; R.win > HARD_WIN && t < 500; t++) { board = deal(rnd); R = resolve(board); }
  return { board, ...R };
}

module.exports = function makeEgypt(db) {
  const dayId = (now) => String(Math.floor((now + 28800000) / 86400000));
  const rnd = (n) => crypto.randomInt(n);
  return async (req) => {
    const uid = req.auth && req.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "sign in");
    const d = req.data || {};
    const machine = String(d.machine || ""), bet = +d.bet;
    if (!MACHINES.includes(machine)) throw new HttpsError("invalid-argument", "machine");
    if (!STAKES.includes(bet)) throw new HttpsError("invalid-argument", "bet");
    const price = bet;
    const R = playRound(rnd);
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
      const up = { nn, chips, vipNet: FieldValue.increment(r2(total - price)), wagered: FieldValue.increment(price) };
      if (total > price) up.lastWin = FieldValue.serverTimestamp();
      tx.update(uRef, up);
      const plays = db.collection("users/" + uid + "/plays"), at = FieldValue.serverTimestamp();
      tx.set(plays.doc(), { game: "egypt", table: machine, kind: "spin", amount: -ccIn, nn: -nnIn, at });
      if (total > 0) tx.set(plays.doc(), { game: "egypt", table: machine, kind: "win", amount: ccBack, nn: nnBack, at });
      tx.set(dRef, { net: FieldValue.increment(r2(total - price)) }, { merge: true });
      return { board: R.board, total, cost: price, nn, chips };
    });
  };
};
module.exports.playRound = playRound;
module.exports.resolve = resolve;
module.exports.deal = deal;
module.exports.EGC = EGC;
module.exports.STAKES = STAKES;
