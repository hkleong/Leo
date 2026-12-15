/* Imperial Club 雷神之锤 slot (v1.5.1): three identical machines, every round decided here.
 *
 * The phone asks thorSpin({ machine, bet, mode }) with mode "spin" | "ante" | "buy". This function takes the stake
 * (NN first, then CC, as at the tables), plays the whole round (the spin, its tumbles and any free spins) with a
 * crypto RNG, pays the result (NN back first, the rest as CC) and books it in plays, vipNet, wagered and vipday, all
 * in one transaction. The phone gets back every symbol in the order it lands, so it only replays the round.
 *
 * Maths: the game's first version (before casino v0.27.3): 6×5, pay anywhere with 8+ of a kind, tumbles, 雷球
 * multipliers summed at the end of a winning spin; 4+ 雷电盾徽 pay 3/5/100× and give 15 free spins in which the 雷球
 * add up into a running multiplier (3+ 雷电盾徽 give 5 more). Base ≈96 %, free spins about 1 in 370 spins.
 *
 * Symbols on the wire: "I" … "B", "S" (雷电盾徽) and "M<v>" (雷球 ×v). spins[i] lists the 30 cells of the first
 * grid column by column (top to bottom), then each fresh symbol in the order the tumbles take them: column by column,
 * the top new symbol first.
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");

const THC = {
  W: { I: 5, C: 7, J: 8, L: 9, R: 11, P: 12, Y: 13, E: 14, B: 15, S: 1.75, M: 1 },
  PAY: { I: [15.3, 38.25, 76.5], C: [3.83, 15.3, 38.25], J: [3.06, 7.65, 22.95], L: [2.3, 3.06, 18.36], R: [1.53, 2.3, 15.3], P: [1.22, 1.84, 12.24], Y: [0.77, 1.53, 7.65], E: [0.61, 1.38, 6.12], B: [0.38, 1.15, 3.06] },
  SCAT_PAY: { 4: 3, 5: 5, 6: 100 },
  MULTS: [[2, 300], [3, 200], [4, 120], [5, 90], [6, 60], [8, 40], [10, 30], [12, 18], [15, 12], [20, 8], [25, 5], [50, 1.5], [100, 0.5], [250, 0.1], [500, 0.02]],
  FS: 15, FS_RE: 5, BUY: 100, ANTE: 1.25, ANTE_S: 1.24, FS_M: 10,
};
// v2.1.6: stakes 0.4–5, buying free spins costs 100× the bet
const STAKES = [0.4, 0.8, 1.2, 2.5, 5];
const MACHINES = ["1", "2", "3"];
// v2.0.0: the big 雷球 (×50 and up) come up less often, so the very big rounds are rarer
// v2.1.1: once a round has won MAX_WIN× the bet, its remaining free spins win nothing; the spin that crosses it pays in
// full. HARD_WIN is the most one round can ever pay.
// v2.1.6: 350× / 400× (was 200× / 250×)
const MAX_WIN = 350, HARD_WIN = 400;
const COLS = 6, ROWS = 5;
const r2 = (x) => Math.round(x * 100) / 100;

const tab = (w) => { const ks = Object.keys(w), iw = ks.map((k) => Math.round(w[k] * 100)); return { ks, iw, tot: iw.reduce((a, b) => a + b, 0) }; };
const TABS = {
  base: tab({ ...THC.W, M: 0.96 }), ante: tab({ ...THC.W, M: 0.96, S: THC.W.S * 1.245 }), free: tab({ ...THC.W, M: 11.5 }),
  mult: tab(Object.fromEntries(THC.MULTS.map((m, i) => [i, m[1]]))),
};
const pick = (t, rnd) => { let x = rnd(t.tot); for (let i = 0; i < t.ks.length; i++) { if ((x -= t.iw[i]) < 0) return t.ks[i]; } return t.ks[0]; };
const pay = (k, n) => { const p = THC.PAY[k]; if (!p || n < 8) return 0; return n >= 12 ? p[2] : n >= 10 ? p[1] : p[0]; };
const code = (c) => (c.k === "M" ? "M" + c.v : c.k);

// the whole round for a bet of 1. rnd(n) gives an integer in [0, n).
// cap (v2.1.1): once the round has won this much, the free spins still to come are dealt as spins that win nothing
// (and give no more free spins), so what the player watches stops where the pay stops
// hard (v2.1.5): no spin may take the round past this; a spin that would is dealt again, so what the player
// watches never adds up to more than the round pays
function playRound(mode, rnd, cap = Infinity, hard = Infinity) {
  let table = mode === "ante" ? TABS.ante : TABS.base;
  const draw = () => { const k = pick(table, rnd); return k === "M" ? { k, v: THC.MULTS[+pick(TABS.mult, rnd)][0] } : { k }; };
  const spins = [];
  // one spin: returns { raw, msum, stars }; its symbols go into spins
  const quiet = (g) => { const cnt = {}; g.forEach((col) => col.forEach((x) => { cnt[x.k] = (cnt[x.k] || 0) + 1; })); return !Object.keys(cnt).some((k) => pay(k, cnt[k])) && (cnt.S || 0) < 3; };
  function spin(scatters, dead) {
    const out = [];
    let g = Array.from({ length: COLS }, () => Array.from({ length: ROWS }, draw));
    for (let t = 0; dead && !quiet(g) && t < 500; t++) g = Array.from({ length: COLS }, () => Array.from({ length: ROWS }, draw));
    if (scatters) { let have = g.flat().filter((c) => c.k === "S").length; while (have < scatters) { const c = rnd(COLS), r = rnd(ROWS); if (g[c][r].k !== "S") { g[c][r] = { k: "S" }; have++; } } }
    g.forEach((col) => col.forEach((x) => out.push(code(x))));
    let raw = 0;
    for (;;) {
      const cnt = {}; g.forEach((col) => col.forEach((x) => { cnt[x.k] = (cnt[x.k] || 0) + 1; }));
      let w = 0; const ws = []; for (const k in cnt) { const p = pay(k, cnt[k]); if (p) { w += p; ws.push(k); } }
      if (!w) break;
      raw += w;
      g = g.map((col) => { const keep = col.filter((x) => !ws.includes(x.k)), n = ROWS - keep.length, fresh = []; for (let i = 0; i < n; i++) { const d = draw(); fresh.push(d); out.push(code(d)); } return fresh.concat(keep); });
    }
    let msum = 0, stars = 0; g.forEach((col) => col.forEach((x) => { if (x.k === "M") msum += x.v; if (x.k === "S") stars++; }));
    return { raw, msum, stars, out };
  }
  // deal a spin; if what it adds (gain) would take the round past hard, deal it again (a quiet spin after 500 tries)
  function dealt(scatters, dead, gain, room) {
    let r = spin(scatters, dead);
    for (let t = 0; gain(r) > room && t < 500; t++) r = spin(scatters, dead || t >= 499);
    spins.push(r.out);
    return r;
  }
  const firstGain = (r) => r.raw * (r.raw && r.msum ? r.msum : 1) + (r.stars >= 4 ? THC.SCAT_PAY[Math.min(r.stars, 6)] : 0);
  const first = dealt(mode === "buy" ? 4 : 0, false, firstGain, hard);
  let win = firstGain(first), free = 0;
  if (first.stars >= 4) {
    table = TABS.free;
    let left = THC.FS, acc = 0;
    while (left > 0) {
      left--;
      const r = dealt(0, win >= cap, (x) => x.raw * ((acc + (x.raw && x.msum ? x.msum : 0)) || 1), hard - win);
      if (r.raw && r.msum) acc += r.msum;
      win += r.raw * (acc || 1);
      if (r.stars >= 3) left += THC.FS_RE;
      free++;
    }
  }
  return { win, spins, free };
}
const cost = (bet, mode) => r2(bet * (mode === "buy" ? THC.BUY : mode === "ante" ? THC.ANTE : 1));

module.exports = function makeThor(db) {
  const dayId = (now) => String(Math.floor((now + 28800000) / 86400000));
  const rnd = (n) => crypto.randomInt(n);
  return async (req) => {
    const uid = req.auth && req.auth.uid;
    if (!uid) throw new HttpsError("unauthenticated", "sign in");
    const d = req.data || {};
    const machine = String(d.machine || ""), bet = +d.bet, mode = String(d.mode || "spin");
    if (!MACHINES.includes(machine)) throw new HttpsError("invalid-argument", "machine");
    if (!STAKES.includes(bet)) throw new HttpsError("invalid-argument", "bet");
    if (!["spin", "ante", "buy"].includes(mode)) throw new HttpsError("invalid-argument", "mode");
    const price = cost(bet, mode);
    const R = playRound(mode, rnd, MAX_WIN, HARD_WIN);
    let total = r2(R.win * bet), capped = false;
    if (total > HARD_WIN * bet) { total = r2(HARD_WIN * bet); capped = true; }
    // the day's total and the cap are shared by every player: read them before the transaction, so many players
    // spinning at once don't queue on that one document (the total itself is still added to inside, without a read)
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
      tx.set(plays.doc(), { game: "thor", table: machine, kind: mode, amount: -ccIn, nn: -nnIn, at });
      if (total > 0) tx.set(plays.doc(), { game: "thor", table: machine, kind: "win", amount: ccBack, nn: nnBack, at });
      tx.set(dRef, { net: FieldValue.increment(r2(total - price)) }, { merge: true });
      return { spins: R.spins, total, cost: price, capped, free: R.free, nn, chips };
    });
  };
};
module.exports.playRound = playRound;
module.exports.THC = THC;
module.exports.STAKES = STAKES;
module.exports.cost = cost;
