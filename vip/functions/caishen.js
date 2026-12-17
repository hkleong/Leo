/* Imperial Club 财神临门 slot (v2.7.0): one machine, in place of 雷神之锤 3. Every round is decided here.
 *
 * The phone asks caishenSpin({ machine, bet }). As on the other machines, this function takes the stake (NN first, then
 * CC), deals the whole round with a crypto RNG (the paid spin and any free spins), pays it (NN back first, the rest as
 * CC) and books it in plays, vipNet, wagered and vipday in one transaction. The phone gets back every spin as dealt and
 * replays it with the same engine (the code between the ENGINE markers is copied into index.html as it is).
 *
 * Game (the package's rules): 5 columns × 4 rows, 40 fixed lines, 3–5 in a row from the left pay the line stake × the
 * table. The line stake is the bet / 40 (the package leaves this open). One win per line. The wild (财神) is one picture
 * four rows tall that lands on columns 2–4; it stands in for every picture but the scatter. A wild that lands only partly
 * in view may shift fully in (a chance on the paid spin, always in free spins); a complete wild carries a multiplier, and a
 * line with several adds them up before it multiplies its win. 3 scatters (财/神/到, any of them) anywhere give 10 free
 * spins; 3 more in free spins raise the wild level by one and add 3 spins, at most twice. Level 1 (and the paid spin):
 * ×1–3, level 2: ×3–5, level 3: ×5–10. No double chance (Leo: 不做). v2.8.1: free spins can be bought (Leo: 全部老虎机都能买免费)
 * for BUY.COST× the bet: the paid spin holds 3 scatters and its free spins deal wilds with chance BUY.PW. A round worth more than 400× the bet
 * is dealt again, as on the other machines. The dealer's weights were set by simulation (24M rounds) so the machine
 * returns what the others return.
 *
 * On the wire: spins = the paid spin, then each free spin; each { b, w } as csDeal makes it (see below).
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");

/* ENGINE BEGIN (copied into index.html) */
const CSC = {
  COLS: 5, ROWS: 4, LINE: 40,
  // rows of each of the 40 lines, column by column (0 = top row); the package's numbering 01–40 kept
  LINES: [[0,0,0,0,0],[1,1,1,1,1],[2,2,2,2,2],[3,3,3,3,3],[0,1,0,1,0],[1,2,1,2,1],[2,3,2,3,2],[3,0,3,0,3],[3,2,3,2,3],[2,1,2,1,2],[1,0,1,0,1],[0,3,0,3,0],[3,1,3,1,3],[2,0,2,0,2],[1,3,1,3,1],[0,2,0,2,0],[0,0,1,0,0],[1,1,2,1,1],[2,2,3,2,2],[3,3,0,3,3],[3,3,2,3,3],[2,2,1,2,2],[1,1,0,1,1],[0,0,3,0,0],[3,2,1,2,3],[2,1,0,1,2],[1,0,3,0,1],[0,3,2,3,0],[0,1,2,1,0],[1,2,3,2,1],[2,3,0,3,2],[3,0,1,0,3],[0,3,3,3,0],[1,0,0,0,1],[2,1,1,1,2],[3,2,2,2,3],[3,0,0,0,3],[2,3,3,3,2],[1,2,2,2,1],[0,1,1,1,0]],
  // × the line stake (the bet / 40) for 3 / 4 / 5 in a row from the left, as in the package's table
  PAY: { P: [80, 160, 960], B: [48, 96, 480], F: [40, 80, 400], G: [24, 48, 192], T: [16, 32, 128], A: [12.8, 25.6, 72], K: [12.8, 25.6, 72], Q: [8, 16, 48], J: [8, 16, 48] },
  FS: 10, RE: 3, MAXRE: 2, TRIG: 3,
  MR: [[1, 3], [3, 5], [5, 10]],   // what a complete wild can carry at each level (the paid spin uses level 1)
};
// one spin as dealt: b = 4 strings (rows, top first) of 5 letters, the pictures under everything (S = 财/神/到);
// w = [[col, landed, at, m]] for each wild stack: its top row as it landed (−3…3) and after any shift (0 = complete),
// m its multiplier (0 unless complete). A wild covers rows at…at+3 of its column.
const csCovered = (w, r, c) => w.some((x) => x[0] === c && r >= x[2] && r < x[2] + 4);
// → { wins: [{ line, k, n, m, p }], win (× the line stake), scat }
function csResolve(sp) {
  const C = CSC, at = (r, c) => (csCovered(sp.w, r, c) ? "W" : sp.b[r][c]);
  const mult = {}; sp.w.forEach((x) => { if (x[2] === 0 && x[3] > 0) mult[x[0]] = x[3]; });
  const wins = []; let win = 0, scat = 0;
  for (let r = 0; r < C.ROWS; r++) for (let c = 0; c < C.COLS; c++) if (at(r, c) === "S") scat++;
  C.LINES.forEach((rows, line) => {
    const k = at(rows[0], 0);
    if (!C.PAY[k]) return;
    let n = 1, m = 0;
    while (n < C.COLS) { const t = at(rows[n], n); if (t !== k && t !== "W") break; if (t === "W" && mult[n]) m += mult[n]; n++; }
    if (n < 3) return;
    const p = C.PAY[k][n - 3] * Math.max(1, m);
    wins.push({ line, k, n, m, p }); win += p;
  });
  return { wins, win: Math.round(win * 100) / 100, scat };
}
/* ENGINE END */

// the dealer (server only). rnd(n) gives an integer in [0, n)
const CSD = {
  W: { P: 5, B: 7, F: 8, G: 11, T: 13, A: 15, K: 15, Q: 18, J: 18 },
  WC: [1, 2, 3],                          // columns a wild can land on
  PW: [0.0565, 0.175],   // chance a wild-able column holds a wild stack: paid spin, free spin
  OFF: [[-3, 1], [-2, 1], [-1, 1], [0, 1], [1, 1], [2, 1], [3, 1]],   // where its top lands
  SHIFT: 0.3,                             // paid spin: chance a partial wild shifts in (free spins: always)
  PS: [0.1, 0.1],        // chance a column with no wild holds one scatter
  MW: [[[1, 60], [2, 30], [3, 10]], [[3, 55], [4, 30], [5, 15]], [[5, 34], [6, 24], [7, 17], [8, 12], [9, 8], [10, 5]]],
};
// v2.8.1: a bought round (set by simulation so it returns a little less than a normal spin)
const BUY = { COST: 100, PW: 0.237 };
const pickW = (rnd, list) => { const t = list.reduce((a, x) => a + x[1], 0); let x = rnd(1e6) / 1e6 * t; for (const e of list) { if ((x -= e[1]) < 0) return e[0]; } return list[list.length - 1][0]; };
const chance = (rnd, p) => rnd(1e6) < p * 1e6;
function csDeal(rnd, free, lv, bought) {
  const C = CSC, D = CSD, keys = Object.keys(D.W), tot = keys.reduce((a, k) => a + D.W[k], 0);
  const sym = () => { let x = rnd(tot); for (const k of keys) { if ((x -= D.W[k]) < 0) return k; } return keys[0]; };
  const g = Array.from({ length: C.ROWS }, () => Array.from({ length: C.COLS }, sym));
  const w = [];
  for (let c = 0; c < C.COLS; c++) {
    if (D.WC.includes(c) && chance(rnd, free && bought ? BUY.PW : D.PW[free ? 1 : 0])) {
      const landed = pickW(rnd, D.OFF), at = landed === 0 || free || chance(rnd, D.SHIFT) ? 0 : landed;
      const mr = D.MW[free ? lv : 0];
      w.push([c, landed, at, at === 0 ? pickW(rnd, mr) : 0]);
    } else if (chance(rnd, D.PS[free ? 1 : 0])) g[rnd(C.ROWS)][c] = "S";
  }
  return { b: g.map((row) => row.join("")), w };
}
// a bought paid spin: scatters on random columns (one each, never under a wild) until there are C.TRIG
function csForce(rnd, sp) {
  const C = CSC, g = sp.b.map((row) => row.split(""));
  const has = (c) => g.some((row) => row[c] === "S");
  for (let guard = 0; guard < 50 && [...Array(C.COLS).keys()].filter(has).length < C.TRIG; guard++) {
    const free = [...Array(C.COLS).keys()].filter((c) => !has(c) && !sp.w.some((x) => x[0] === c));
    if (!free.length) { sp.w.splice(rnd(sp.w.length), 1); continue; }
    const c = free[rnd(free.length)]; g[rnd(C.ROWS)][c] = "S";
  }
  sp.b = g.map((row) => row.join(""));
  return sp;
}
// a whole round for a line stake of 1 (qa: tests only) → { spins, win (× line stake), free, lv }
function csRound(rnd, qa, bought) {
  const C = CSC;
  const first = csDeal(rnd, false, 0);
  if (bought) csForce(rnd, first);
  // tests on the emulator only: "fs" = a paid spin that starts free spins, "wild" = a complete wild on column 3
  if (qa === "fs") { first.w = []; first.b = first.b.map((row, r) => (r === 1 ? "S" + row.slice(1, 2) + "S" + row.slice(3, 4) + "S" : row)); }
  if (qa === "wild") { first.w = [[2, -2, 0, 3]]; first.b = first.b.map((row) => row.replace(/S/g, "J")); }
  const R0 = csResolve(first);
  const spins = [first]; let win = R0.win, free = 0, left = 0, lv = 0, re = 0;
  if (R0.scat >= C.TRIG) {
    left = C.FS;
    while (left > 0) {
      const sp = csDeal(rnd, true, lv, bought), R = csResolve(sp);
      spins.push(sp); win += R.win; left--; free++;
      if (R.scat >= C.TRIG && re < C.MAXRE) { re++; lv++; left += C.RE; }
    }
  }
  return { spins, win: Math.round(win * 100) / 100, free, lv };
}

const STAKES = [0.4, 0.8, 1.2, 2.5, 5];
const MACHINES = ["1"];
const HARD_WIN = 400;
const r2 = (x) => Math.round(x * 100) / 100;
// a round for a bet of 1 (× the bet); over HARD_WIN it is dealt again, after 500 tries it is capped
function playRound(rnd, qa, bought) {
  for (let t = 0; ; t++) {
    const R = csRound(rnd, qa, bought);
    const win = r2(R.win / CSC.LINE);
    if (win <= HARD_WIN || t >= 500) return { spins: R.spins, win: Math.min(win, HARD_WIN), free: R.free, lv: R.lv, capped: win > HARD_WIN };
  }
}

module.exports = function makeCaishen(db) {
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
      tx.set(plays.doc(), { game: "caishen", table: machine, kind: bought ? "buy" : "spin", amount: -ccIn, nn: -nnIn, at });
      if (total > 0) tx.set(plays.doc(), { game: "caishen", table: machine, kind: "win", amount: ccBack, nn: nnBack, at });
      tx.set(dRef, { net: FieldValue.increment(r2(total - price)) }, { merge: true });
      return { spins: R.spins, free: R.free, lv: R.lv, capped: R.capped, total, cost: price, nn, chips };
    });
  };
};
module.exports.playRound = playRound;
module.exports.csRound = csRound;
module.exports.csResolve = csResolve;
module.exports.CSC = CSC;
module.exports.CSD = CSD;
module.exports.BUY = BUY;
module.exports.STAKES = STAKES;
