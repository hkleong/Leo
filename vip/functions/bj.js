/* Imperial Club blackjack (v1.5.0): tables of up to 5 players, run entirely here.
 *
 * Every phone watches bjTables/{t} (public: seats, bets, cards on the table, whose turn, the deadline). The shoe and the
 * dealer's hole card stay in bjPriv/{t}, which no phone can read. Phones only ask for things with bjAct:
 *   sit · leave · bet (adds chips to this round's bet) · clear · hit · stand · double · split · surrender · tick
 * v2.1.6: one player may sit in up to MAX_SEATS seats. bet / clear / leave name the seat (data.seat); without one, bet and
 * clear go to the player's first seat and leave leaves every seat. hit / stand / … act on the seat whose turn it is.
 * Every request runs in one transaction over the table, its private part and the accounts involved, so chips move only
 * here. Nothing runs on a timer: when a deadline passes, the next request (any phone at the table sends "tick") moves the
 * table on, and a request that comes too early changes nothing.
 *
 * Rules: 6 decks, cut card at about 75 %, dealer stands on all 17s, dealer checks for blackjack under an ace or a ten,
 * blackjack pays 3:2, double on any first two cards (also after a split, not on split aces), split a pair once
 * (split aces get one card each; 21 after a split is not a blackjack), no insurance. Late surrender (v1.5.2): on the first
 * two cards, before any other move and not after a split, give up the hand and get half the bet back (the dealer has
 * already checked for blackjack).
 * Chips: a stake takes NN first, then CC (as at the baccarat tables). What comes back gives the NN back first, the rest
 * as CC. Stakes and results count in vipNet, the day's total (vipday) and MP ('wagered') like the other VIP tables.
 *
 * Preset results target 4 losses per 6 rounds for each player at the table. bjPriv keeps, per player, how many rounds
 * of the current 6 were played (n) and lost (l). The target is L when the losses still needed fill the rounds left,
 * W once 4 are lost, and otherwise L with probability need/left. The cards then
 * follow the target as far as the player's own moves allow: the opening deal avoids dealer blackjack for W players
 * and totals of 18 or higher for L players. W hits and doubles avoid a bust if possible. L draws skip 18 through 21.
 * The dealer's hole card and draws are picked from the shoe to settle as many targets as possible. What really
 * happened (net result below zero = a loss) is what counts toward the target in the remaining rounds.
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { FieldValue } = require("firebase-admin/firestore");
const crypto = require("crypto");

// v2.1.8: six tables, all 5–200, three seats each (must match BJ_TABLES / BJ_SEATS in vip/index.html)
const TABLES = { "1": { min: 5, max: 200 }, "2": { min: 5, max: 200 }, "3": { min: 5, max: 200 }, "4": { min: 5, max: 200 }, "5": { min: 5, max: 200 }, "6": { min: 5, max: 200 } };
const SEATS = 3;
const MAX_SEATS = 3;      // v2.1.6: one player may play up to this many seats at a table
const BET_TIME = 15000;      // betting stays open this long after the first chip goes down
const ALL_IN = 4000;         // ... or this long once every seated player has bet
const TURN_TIME = 15000;     // each decision; then the hand stands by itself
const DONE_TIME = 5000;      // results stay on the table this long (plus the dealer's cards being shown one by one)
const DEALER_CARD = 900;
const IDLE_ROUNDS = 3;       // a seat with no bet for this many rounds in a row is freed
const SEAT_IDLE = 90000;     // ... and while nobody bets at all, a seat with no bet is freed after this long
const DECKS = 6;
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUITS = ["♠", "♥", "♦", "♣"];

function newShoe() {
  const c = [];
  for (let d = 0; d < DECKS; d++) for (const s of SUITS) for (const r of RANKS) c.push({ r, s });
  for (let i = c.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [c[i], c[j]] = [c[j], c[i]]; }
  // the cut card: 70–80 % of the way in
  return { cards: c, cut: Math.floor(c.length * (0.2 + crypto.randomInt(100) / 1000)) };
}
const val = (c) => (c.r === "A" ? 11 : ["10", "J", "Q", "K"].includes(c.r) ? 10 : +c.r);
function total(cards) {
  let t = 0, aces = 0;
  for (const c of cards) { t += val(c); if (c.r === "A") aces++; }
  while (t > 21 && aces) { t -= 10; aces--; }
  return { t, soft: aces > 0 };
}
const isBJ = (cards) => cards.length === 2 && total(cards).t === 21;
const r2 = (x) => Math.round(x * 100) / 100;

function emptyTable() {
  return { round: 0, phase: "idle", deadline: 0, seats: Array(SEATS).fill(null), dealer: { c: [] }, turn: null, shoeLeft: DECKS * 52, shuffled: 0 };
}
// the next hand that needs a decision: seats from the dealer's left (the players' right, the last seat) to seat 0
function nextTurn(T) {
  for (let s = T.seats.length - 1; s >= 0; s--) {
    const st = T.seats[s];
    if (!st || !st.hands) continue;
    if (st.leaving) { st.hands.forEach((x) => { if (x.st === "play") x.st = "stand"; }); continue; }   // gone: the hands stand
    for (let h = 0; h < st.hands.length; h++) if (st.hands[h].st === "play") return { s, h };
  }
  return null;
}
const anyBet = (T) => T.seats.some((st) => st && st.bet > 0);
// v2.1.8: tables from when there were five seats shrink to SEATS once nothing is riding on the extra ones
function fitSeats(T) {
  if (T.seats.length === SEATS) return;
  if (T.seats.slice(SEATS).some((st) => st && (st.hands || st.bet > 0))) return;
  T.seats = Array.from({ length: SEATS }, (_, i) => T.seats[i] || null);
  if (!T.seats.some(Boolean) && T.phase === "bet") { T.phase = "idle"; T.deadline = 0; }
}
// with no bets on the table, the next moment a seat may be freed for sitting idle
function idleDeadline(T) {
  const ts = T.seats.filter(Boolean).map((st) => (st.t || 0) + SEAT_IDLE);
  return ts.length ? Math.min(...ts) : 0;
}
function draw(P, T) {
  const c = P.shoe.pop();
  T.shoeLeft = P.shoe.length;
  return c;
}
function replaceShoe(P, T, now) {
  const shoe = newShoe();
  P.shoe = shoe.cards;
  P.cut = shoe.cut;
  T.shuffled = now;
}
function shuffleIn(a) { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// ---- preset results: target 4 losses in every 6 rounds a player plays ----
const RIG_ROUNDS = 6, RIG_LOSSES = 4, RIG_TRIES = 300, LOSS_MAX = 17;
function rigTarget(P, uid) {
  P.rig = P.rig || {};
  let r = P.rig[uid];
  // Start a new cycle for old records, which tracked wins but did not distinguish losses from pushes.
  if (r?.l === undefined || r.n >= RIG_ROUNDS) r = P.rig[uid] = { n: 0, l: 0 };
  const need = RIG_LOSSES - r.l, left = RIG_ROUNDS - r.n;
  if (need <= 0) return "W";
  if (need >= left) return "L";
  return crypto.randomInt(left) < need ? "L" : "W";
}
function drawFor(P, T, h, tgt, now) {
  if (tgt !== "W" && tgt !== "L") return draw(P, T);
  const fits = (c) => {
    const t = total([...h.c, c]).t;
    return tgt === "W" ? t <= 21 : t <= LOSS_MAX || t > 21;
  };
  let i = P.shoe.findLastIndex(fits);
  // A depleted shoe may have no card that keeps the loss hand under the cap or busts it.
  if (i < 0 && tgt === "L") {
    replaceShoe(P, T, now);
    i = P.shoe.findLastIndex(fits);
  }
  if (i >= 0) P.shoe.push(P.shoe.splice(i, 1)[0]);
  return draw(P, T);
}
// what a hand gets back against the dealer's cards d (stake included)
function handBack(h, d) {
  const dt = total(d).t, dBJ = isBJ(d), pt = total(h.c).t;
  if (h.st === "sur") return h.b / 2;
  if (h.st === "bj") return dBJ ? h.b : h.b * 2.5;
  if (h.st === "bust" || dBJ) return 0;
  if (dt > 21 || pt > dt) return h.b * 2;
  return pt === dt ? h.b : 0;
}

module.exports = function makeBj(db) {
  const tRef = (t) => db.doc("bjTables/" + t), pRef = (t) => db.doc("bjPriv/" + t);
  const dayId = (now) => String(Math.floor((now + 28800000) / 86400000));

  // take a stake from an account: NN first, then CC. Returns { nn, cc } taken; the caller writes `up`.
  function stake(u, amount) {
    const nnHave = Math.max(0, +u.nn || 0), ccHave = Math.max(0, +u.chips || 0);
    if (nnHave + ccHave < amount) throw new HttpsError("failed-precondition", "chips");
    const nn = Math.min(nnHave, amount), cc = r2(amount - nn);
    u.nn = r2(nnHave - nn); u.chips = r2(ccHave - cc);
    return { nn, cc };
  }

  // deal the round: two cards to every hand with a bet and to the dealer (the hole card stays private)
  function deal(T, P, now) {
    if (!P.shoe || !P.shoe.length || P.shoe.length < P.cut) replaceShoe(P, T, now);
    const live = [];
    for (let s = T.seats.length - 1; s >= 0; s--) { const st = T.seats[s]; if (st && st.bet > 0) { st.hands = [{ c: [], b: st.bet, st: "play" }]; live.push(st); } else if (st) st.hands = null; }
    T.dealer = { c: [] };
    // preset results: one target per player for the round
    P.tgt = {};
    for (const st of live) if (!P.tgt[st.uid]) P.tgt[st.uid] = rigTarget(P, st.uid);
    let base = P.shoe.slice();
    for (let tries = 0; ; tries++) {
      if (tries === RIG_TRIES) {
        replaceShoe(P, T, now);
        base = P.shoe.slice();
        tries = 0;
      }
      P.shoe = base.slice();
      if (tries) shuffleIn(P.shoe);
      for (const st of live) st.hands[0].c = [];
      T.dealer.c = [];
      for (let k = 0; k < 2; k++) {
        for (const st of live) st.hands[0].c.push(draw(P, T));
        if (k === 0) T.dealer.c.push(draw(P, T)); else P.hole = draw(P, T);
      }
      const dBJ = isBJ([T.dealer.c[0], P.hole]);
      const ok = live.every((st) => (P.tgt[st.uid] === "W" ? !dBJ : total(st.hands[0].c).t <= LOSS_MAX));
      if (ok) break;
    }
    T.dealer.c.push({ r: "?", s: "?" });   // face down
    for (const st of live) if (isBJ(st.hands[0].c)) st.hands[0].st = "bj";
    // the dealer looks under an ace or a ten; a blackjack ends the round at once
    const up = T.dealer.c[0];
    if (val(up) >= 10 && isBJ([up, P.hole])) return finish(T, P, now);
    T.phase = "play";
    return advance(T, P, now);
  }
  // move to the next decision, or to the dealer when there are none left
  function advance(T, P, now) {
    T.turn = nextTurn(T);
    if (T.turn) { T.phase = "play"; T.deadline = now + TURN_TIME; return null; }
    return finish(T, P, now);
  }
  // the dealer's turn and the settlement; returns the account changes to write
  function finish(T, P, now) {
    T.turn = null;
    let d = [T.dealer.c[0], P.hole];
    const hands = T.seats.filter((st) => st && st.hands).flatMap((st) => st.hands);
    const needDealer = hands.some((h) => h.st === "stand" || h.st === "double");
    // preset results: when the dealer has no blackjack, choose the hole card and the dealer's draws from the shoe so that
    // as many players as possible (weighted by their stake) end the round the way their target says
    const tg = P.tgt || {};
    if (!isBJ(d) && Object.keys(tg).length) {
      const up = T.dealer.c[0], peeked = val(up) >= 10;
      const pool = [P.hole, ...P.shoe];
      const score = (dc) => {
        const by = new Map();
        for (const st of T.seats) if (st && st.hands && tg[st.uid]) {
          const net = st.hands.reduce((a, h) => a + handBack(h, dc) - h.b, 0);
          const x = by.get(st.uid) || { net: 0, b: 0 }; x.net += net; x.b += st.hands.reduce((a, h) => a + h.b, 0); by.set(st.uid, x);
        }
        let sc = 0;
        for (const [id, x] of by) if (tg[id] === "W" ? x.net > 0 : x.net < 0) sc += x.b;
        return sc;
      };
      const maxSc = T.seats.filter((st) => st && st.hands && tg[st.uid]).reduce((a, st) => a + st.hands.reduce((b, h) => b + h.b, 0), 0);
      let best = null;
      for (let tries = 0; tries <= RIG_TRIES; tries++) {
        const sh = pool.slice();
        if (tries) shuffleIn(sh); else { sh.shift(); sh.push(P.hole); }   // try 0: the cards as they lie
        const dc = [up, sh.pop()];
        if (peeked && isBJ(dc)) continue;   // the dealer already looked: no blackjack under this card
        if (needDealer && !isBJ(dc)) while (total(dc).t < 17) dc.push(sh.pop());
        const sc = score(dc);
        if (!best || sc > best.sc) best = { sc, dc, sh };
        if (sc >= maxSc) break;
      }
      if (best) { d = best.dc; P.shoe = best.sh; T.shoeLeft = P.shoe.length; }
      else if (needDealer) while (total(d).t < 17) d.push(draw(P, T));
    } else if (needDealer && !isBJ(d)) while (total(d).t < 17) d.push(draw(P, T));
    P.hole = null;
    T.dealer = { c: d, t: total(d).t, bj: isBJ(d) };
    const pays = [];
    for (const st of T.seats) {
      if (!st || !st.hands) continue;
      let back = 0;
      for (const h of st.hands) {
        const r = handBack(h, d);   // what comes back for this hand, stake included
        h.r = r2(r - h.b); back += r;
      }
      back = r2(back);
      const staked = st.hands.reduce((a, h) => a + h.b, 0);
      st.res = r2(back - staked);
      const nnBack = Math.min(st.nnIn || 0, back), ccBack = r2(back - nnBack);
      pays.push({ uid: st.uid, back, nnBack, ccBack, net: st.res, n: st.n, p: st.p });
    }
    // Count one round per player across all their seats. A push plays a round without counting as a loss.
    const res = new Map();
    for (const p of pays) res.set(p.uid, (res.get(p.uid) || 0) + p.net);
    for (const [id, net] of res) {
      const r = P.rig?.[id];
      if (r?.l === undefined) continue; // A round already dealt before the rule changed belongs to the old cycle.
      r.n++;
      if (net < 0) r.l++;
    }
    P.tgt = {};
    T.phase = "done";
    T.deadline = now + DONE_TIME + Math.max(0, d.length - 2) * DEALER_CARD;
    return pays;
  }
  // after the results: clear the bets, free seats nobody has used for a while, and open betting again
  function nextRound(T, now) {
    T.round++;
    T.dealer = { c: [] }; T.turn = null; T.deadline = 0;
    T.seats = T.seats.map((st) => {
      if (!st || st.leaving) return null;
      const miss = st.bet > 0 ? 0 : (st.miss || 0) + 1;
      if (miss >= IDLE_ROUNDS) return null;
      return { uid: st.uid, n: st.n, p: st.p, bet: 0, nnIn: 0, ccIn: 0, miss, last: st.bet || st.last || 0, t: now };
    });
    T.phase = T.seats.some(Boolean) ? "bet" : "idle";
    T.deadline = idleDeadline(T);
  }
  // let time move the table on: betting closes, a turn runs out, results give way to the next round
  function tick(T, P, now) {
    let pays = null;
    for (let guard = 0; guard < 4; guard++) {
      if (T.phase === "bet" && !T.deadline) T.deadline = idleDeadline(T);   // (tables from before seats timed out)
      if (!T.deadline || now < T.deadline) break;
      if (T.phase === "bet") {
        if (anyBet(T)) pays = deal(T, P, now) || pays;
        else {
          // nobody has bet: free the seats that have sat idle too long
          T.seats = T.seats.map((st) => (st && now - (st.t || 0) >= SEAT_IDLE ? null : st));
          if (!T.seats.some(Boolean)) T.phase = "idle";
          T.deadline = idleDeadline(T);
        }
      } else if (T.phase === "play" && T.turn) {
        const h = T.seats[T.turn.s].hands[T.turn.h]; h.st = "stand";
        pays = advance(T, P, now) || pays;
      } else if (T.phase === "done") nextRound(T, now);
      else break;
    }
    return pays;
  }

  return async function bjAct(req) {
    const uid = req.auth && req.auth.uid;
    const { action, table } = req.data || {};
    if (!TABLES[table]) throw new HttpsError("invalid-argument", "table");
    if (!uid && action !== "tick") throw new HttpsError("unauthenticated", "sign in");
    const lim = TABLES[table];
    return db.runTransaction(async (tx) => {
      const now = Date.now();
      const [ts, ps] = await Promise.all([tx.get(tRef(table)), tx.get(pRef(table))]);
      const T = ts.exists ? Object.assign(emptyTable(), ts.data()) : emptyTable();
      const P = ps.exists ? ps.data() : {};
      delete T.at;
      // accounts read in this transaction (all reads come before any write)
      const users = new Map();
      const readUser = async (id) => { if (!users.has(id)) { const s = await tx.get(db.doc("users/" + id)); users.set(id, { snap: s, d: s.exists ? { ...s.data() } : null, up: {}, plays: [], net: 0, wag: 0 }); } return users.get(id); };
      const mine = () => T.seats.map((st, i) => (st && st.uid === uid ? i : -1)).filter((i) => i >= 0);
      // results and stakes need the accounts of everyone involved: read them all now
      for (const st of T.seats) if (st) await readUser(st.uid);
      if (uid) await readUser(uid);
      const daySnap = await tx.get(db.doc("vipday/" + dayId(now)));
      const capSnap = await tx.get(db.doc("config/vip"));
      const dayNet = daySnap.exists ? +daySnap.data().net || 0 : 0;
      const cap = capSnap.exists && +capSnap.data().dayCap > 0 ? +capSnap.data().dayCap : 20000;
      let dayDelta = 0;

      let pays = tick(T, P, now);
      fitSeats(T);
      // the seat this request is about: the one it names if it is the player's, else the player's first
      const want = Math.floor(+(req.data || {}).seat), my = mine();
      const mySeat = my.includes(want) ? want : my.length ? my[0] : -1;
      const me = mySeat >= 0 ? T.seats[mySeat] : null;
      const myTurn = () => T.phase === "play" && T.turn && T.seats[T.turn.s] && T.seats[T.turn.s].uid === uid;
      const takeStake = (amount, what, s = mySeat) => {
        const u = users.get(uid);
        if (!u.d) throw new HttpsError("failed-precondition", "no account");
        const got = stake(u.d, amount);
        u.up.nn = u.d.nn; u.up.chips = u.d.chips;
        u.net -= amount; u.wag += amount;
        dayDelta -= amount;
        u.plays.push({ game: "bj", table, kind: what, amount: -got.cc, nn: -got.nn });
        T.seats[s].nnIn = r2((T.seats[s].nnIn || 0) + got.nn);
        T.seats[s].ccIn = r2((T.seats[s].ccIn || 0) + got.cc);
      };
      // give a seat up: one with chips in play stays until the round is over, one with a bet not yet dealt gets it back
      const leaveSeat = (s) => {
        const st = T.seats[s];
        if ((T.phase === "play" || T.phase === "done") && st.hands) { st.leaving = true; return; }
        if (st.bet > 0) {
          const u = users.get(uid); u.d.nn = r2((+u.d.nn || 0) + (st.nnIn || 0)); u.d.chips = r2((+u.d.chips || 0) + (st.ccIn || 0));
          u.up.nn = u.d.nn; u.up.chips = u.d.chips; u.net += st.bet; u.wag -= st.bet; dayDelta += st.bet;
          u.plays.push({ game: "bj", table, kind: "refund", amount: st.ccIn || 0, nn: st.nnIn || 0 });
        }
        T.seats[s] = null;
      };

      switch (action) {
        case "tick": break;
        case "sit": {
          const s = Math.floor(+req.data.seat);
          if (T.seats[s] && T.seats[s].uid === uid) break;
          if (!(s >= 0 && s < SEATS) || T.seats[s]) throw new HttpsError("failed-precondition", "taken");
          if (my.length >= MAX_SEATS) throw new HttpsError("failed-precondition", "seat limit");
          const u = users.get(uid).d;
          if (!u) throw new HttpsError("failed-precondition", "no account");
          T.seats[s] = { uid, n: String(u.name || "").slice(0, 20), p: String(u.pid || "").slice(0, 8), bet: 0, nnIn: 0, ccIn: 0, miss: 0, t: now };
          if (T.phase === "idle") T.phase = "bet";
          if (T.phase === "bet" && !anyBet(T)) T.deadline = idleDeadline(T);
          break;
        }
        case "leave": {
          if (!me) break;
          // the seat named, or every seat of the player's when none is named
          (my.includes(want) ? [want] : my).forEach(leaveSeat);
          // the hand being played was one of them: it stands and the turn moves on
          if (T.phase === "play" && T.turn && T.seats[T.turn.s] && T.seats[T.turn.s].leaving) pays = advance(T, P, now) || pays;
          if (!T.seats.some(Boolean)) { T.phase = "idle"; T.deadline = 0; }
          else if (T.phase === "bet" && !anyBet(T)) T.deadline = idleDeadline(T);
          break;
        }
        case "bet": {
          const add = Math.floor(+req.data.amount);
          if (!me) throw new HttpsError("failed-precondition", "no seat");
          if (T.phase !== "bet") throw new HttpsError("failed-precondition", "closed");
          if (!(add > 0)) throw new HttpsError("invalid-argument", "amount");
          // v2.1.8: all = the same amount on every seat of the player's (all or nothing)
          const targets = req.data.all ? my : [mySeat];
          for (const s of targets) {
            if (T.seats[s].bet + add > lim.max) throw new HttpsError("failed-precondition", "max");
            if (T.seats[s].bet + add < lim.min) throw new HttpsError("failed-precondition", "min");
          }
          if (dayNet >= cap) throw new HttpsError("failed-precondition", "vip closed");
          const first = !anyBet(T);
          for (const s of targets) { takeStake(add, "stake", s); const x = T.seats[s]; x.bet += add; x.miss = 0; x.t = now; }
          if (first) T.deadline = now + BET_TIME;
          if (T.seats.every((st) => !st || st.bet > 0)) T.deadline = Math.min(T.deadline, now + ALL_IN);
          break;
        }
        case "clear": {
          if (!me || T.phase !== "bet") break;
          for (const s of req.data.all ? my : [mySeat]) {
            const x = T.seats[s]; if (!(x.bet > 0)) continue;
            const u = users.get(uid); u.d.nn = r2((+u.d.nn || 0) + (x.nnIn || 0)); u.d.chips = r2((+u.d.chips || 0) + (x.ccIn || 0));
            u.up.nn = u.d.nn; u.up.chips = u.d.chips; u.net += x.bet; u.wag -= x.bet; dayDelta += x.bet;
            u.plays.push({ game: "bj", table, kind: "refund", amount: x.ccIn || 0, nn: x.nnIn || 0 });
            x.bet = 0; x.nnIn = 0; x.ccIn = 0;
            x.t = now;
          }
          if (!anyBet(T)) T.deadline = idleDeadline(T);
          break;
        }
        case "hit": case "stand": case "double": case "split": case "surrender": {
          if (!myTurn()) throw new HttpsError("failed-precondition", "not your turn");
          const ts = T.turn.s, me = T.seats[ts];   // the player's seat whose turn it is
          const h = me.hands[T.turn.h];
          const pair = h.c.length === 2 && val(h.c[0]) === val(h.c[1]);
          const tgt = (P.tgt || {})[uid];
          if (action === "hit") {
            h.c.push(drawFor(P, T, h, tgt, now));
            const t = total(h.c).t;
            if (t > 21) h.st = "bust"; else if (t === 21) h.st = "stand";
          } else if (action === "stand") h.st = "stand";
          else if (action === "surrender") {
            if (h.c.length !== 2 || me.hands.length > 1) throw new HttpsError("failed-precondition", "can't surrender");
            h.st = "sur";
          }
          else if (action === "double") {
            if (h.c.length !== 2 || h.ace) throw new HttpsError("failed-precondition", "can't double");
            takeStake(h.b, "double", ts);
            h.b *= 2; h.c.push(drawFor(P, T, h, tgt, now));
            h.st = total(h.c).t > 21 ? "bust" : "double";
          } else {
            if (!pair || me.hands.length > 1) throw new HttpsError("failed-precondition", "can't split");
            takeStake(h.b, "split", ts);
            const aces = h.c[0].r === "A";
            const [a, b] = h.c.map((c) => ({ c: [c], b: h.b, st: "play" }));
            for (const x of [a, b]) x.c.push(tgt === "L" ? drawFor(P, T, x, tgt, now) : draw(P, T));
            for (const x of [a, b]) { if (aces) { x.ace = true; x.st = "stand"; } else if (total(x.c).t === 21) x.st = "stand"; }
            me.hands = [a, b];
          }
          pays = advance(T, P, now) || pays;
          break;
        }
        default: throw new HttpsError("invalid-argument", "action");
      }

      // results: chips back to every player at the table
      if (pays) for (const p of pays) {
        const u = await readUser(p.uid);   // already read above
        if (!u.d) continue;
        if (p.back > 0) {
          u.d.nn = r2((+u.d.nn || 0) + p.nnBack); u.d.chips = r2((+u.d.chips || 0) + p.ccBack);
          u.up.nn = u.d.nn; u.up.chips = u.d.chips;
          u.net += p.back; dayDelta += p.back;
          u.plays.push({ game: "bj", table, kind: "win", amount: p.ccBack, nn: p.nnBack });
          if (p.net > 0) u.up.lastWin = FieldValue.serverTimestamp();
        }
      }
      // write everything
      for (const [id, u] of users) {
        if (!u.d) continue;
        if (u.net) u.up.vipNet = FieldValue.increment(r2(u.net));
        if (u.wag) u.up.wagered2 = FieldValue.increment(r2(u.wag));   // v2.7.4: 1 MP for every 50
        if (!Object.keys(u.up).length) continue;
        tx.update(db.doc("users/" + id), u.up);
        for (const pl of u.plays) tx.set(db.collection("users/" + id + "/plays").doc(), { ...pl, at: FieldValue.serverTimestamp() });
      }
      if (dayDelta) tx.set(db.doc("vipday/" + dayId(now)), { net: FieldValue.increment(dayDelta) }, { merge: true });
      // the win feed: one line per player, all their seats together
      if (pays) { const by = new Map(); for (const p of pays) { const x = by.get(p.uid) || { n: p.n, p: p.p, w: 0 }; x.w = r2(x.w + p.net); by.set(p.uid, x); } T.wins = [...by.values()].filter((x) => x.w > 0); }
      else if (T.phase !== "done") T.wins = [];
      tx.set(tRef(table), { ...T, at: FieldValue.serverTimestamp() });
      tx.set(pRef(table), { shoe: P.shoe || [], cut: P.cut || 0, hole: P.hole || null, rig: P.rig || {}, tgt: P.tgt || {} });
      return { now };
    });
  };
};
