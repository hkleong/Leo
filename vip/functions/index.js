/* Imperial Club: the VIP tables' hands come from here.
 *
 * Every VIP table runs on a fixed clock (the same constants as the app: SYNC, syncOff, VIP_LOCK). When betting on a hand
 * closes, players' phones write what they staked on it (vipBets/{round}/b/{uid}, in the same write that takes the chips),
 * then ask vipHands for the cards. The first call for a hand decides it, once, inside a transaction; every later call gets
 * the same hand back, so every phone deals the same cards.
 *
 * The house rule (asked for by the owner): when players have staked more on one main side (闲 / 庄, or 龙 / 虎), that side
 * loses 4 hands out of every 6 such hands. Each table keeps a bag of 6 outcomes (4 "lose", 2 "win"), shuffled; a hand with
 * a heavier side takes the next one. Hands nobody bet on are simply random.
 * The cards always come from the table's real shoe (the same seeded 8 decks and burn the app shows), minus everything
 * dealt from it so far, shuffled again with crypto randomness for each hand; a hand is redrawn until its result fits.
 */
const { onCall, onRequest, HttpsError } = require("firebase-functions/v2/https");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const crypto = require("crypto");

initializeApp();
const db = getFirestore();

// ---- the table clock: must match vip/index.html ----
const SYNC_T0 = Date.UTC(2026, 10, 28);
const SHUFFLE = 20000;
const SYNC = { bac: { hands: 60, bet: 15000, hand: 25000 }, dt: { hands: 150, bet: 15000, hand: 20000 } };
for (const c of Object.values(SYNC)) c.period = SHUFFLE + c.hands * c.hand;
const VIP_LOCK = 3500;                       // betting closes this long before the deal
const GRACE = 1500;                          // stakes written up to this long after the close still count
const TABLES = { bac: ["1", "2", "3", "4", "5", "6", "7", "8"], dt: ["1", "2", "3", "4"] };
const syncOff = (game, table) => { const i = TABLES[game].indexOf(table); return game === "bac" ? i * 190625 : 3000 + i * 756250; };
const closeAt = (game, table, no, k) => { const c = SYNC[game]; return SYNC_T0 + syncOff(game, table) + no * c.period + SHUFFLE + k * c.hand + c.bet - VIP_LOCK; };

// ---- the shoe: must match the app's Shoe / seeded / hashStr / burn ----
const RANKS = ["A", "2", "3", "4", "5", "6", "7", "8", "9", "10", "J", "Q", "K"];
const SUITS = ["♠", "♥", "♦", "♣"];
const hashStr = (str) => { let h = 2166136261; for (const ch of str) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
function seeded(a) {
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function seededShoe(seed) {
  const rng = seeded(seed), c = [];
  for (let d = 0; d < 8; d++) for (const s of SUITS) for (const r of RANKS) c.push({ r, s });
  for (let i = c.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [c[i], c[j]] = [c[j], c[i]]; }
  return c;
}
const burnCount = (c) => (c.r === "A" ? 1 : ["10", "J", "Q", "K"].includes(c.r) ? 10 : +c.r);
// what is left of a table's shoe after the burn (the app burns from the same seed: game|table|no)
function afterBurn(game, table, no) {
  const cards = seededShoe(hashStr(game + "|" + table + "|" + no)), first = cards.pop();
  for (let i = 0; i < burnCount(first); i++) cards.pop();
  return cards;
}
const key = (c) => c.r + c.s;
// fair shuffle with crypto randomness
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---- baccarat and dragon tiger hands: must match the app's drawHand / dtv ----
const bv = (c) => (c.r === "A" ? 1 : ["10", "J", "Q", "K"].includes(c.r) ? 0 : +c.r);
const bt = (h) => h.reduce((a, c) => a + bv(c), 0) % 10;
function drawBac(cards) {
  const P = [], B = [], order = [];
  const d = (h, s) => { const c = cards.pop(); h.push(c); order.push([s, c]); return c; };
  d(P, "P"); d(B, "B"); d(P, "P"); d(B, "B");
  const p = bt(P), b = bt(B);
  if (p < 8 && b < 8) {
    let p3 = null;
    if (p <= 5) p3 = d(P, "P");
    if (p3 === null) { if (b <= 5) d(B, "B"); }
    else {
      const t = bv(p3);
      const draw = b <= 2 || (b === 3 && t !== 8) || (b === 4 && t >= 2 && t <= 7) || (b === 5 && t >= 4 && t <= 7) || (b === 6 && (t === 6 || t === 7));
      if (draw) d(B, "B");
    }
  }
  return { P, B, order };
}
const dtv = (c) => ({ A: 1, J: 11, Q: 12, K: 13 }[c.r] || +c.r);
// which main side a hand pays: "a" (闲 / 龙), "b" (庄 / 虎) or "tie"
function winner(game, h) {
  if (game === "bac") { const p = bt(h.P), b = bt(h.B); return p > b ? "a" : b > p ? "b" : "tie"; }
  const d = dtv(h.D), t = dtv(h.T); return d > t ? "a" : t > d ? "b" : "tie";
}
function drawHand(game, remaining, want) {
  // want: null (any), or "a" / "b": the side that must win (a tie never counts as a win for either side)
  for (let tries = 0; tries < 500; tries++) {
    const cards = shuffle(remaining.slice());
    const h = game === "bac" ? drawBac(cards) : { D: cards.pop(), T: cards.pop() };
    if (!want || winner(game, h) === want) return h;
  }
  const cards = shuffle(remaining.slice());
  return game === "bac" ? drawBac(cards) : { D: cards.pop(), T: cards.pop() };
}
const handCards = (game, h) => (game === "bac" ? h.P.concat(h.B) : [h.D, h.T]);
// one player's result on the main bets of a hand (a = 闲/龙, b = 庄/虎, t = 和), for the winners' list
// nc: the player chose 免佣 (banker 1:1, half when the banker wins with 6); b6: the banker won with 6
function netOf(game, won, a, b, t, nc, b6) {
  if (game === "bac") return won === "a" ? a - b - t : won === "b" ? (nc ? (b6 ? 0.5 : 1) : 0.95) * b - a - t : 8 * t;
  return won === "a" ? a - b - t : won === "b" ? b - a - t : 8 * t - 0.5 * a - 0.5 * b;
}

exports.vipHands = onCall({ region: "asia-southeast1", memory: "256MiB", timeoutSeconds: 30, maxInstances: 20 }, async (req) => {
  const { game, table } = req.data || {};
  const no = Math.floor(+req.data.no), upto = Math.floor(+req.data.upto);
  if (!SYNC[game] || !TABLES[game].includes(String(table)) || !(no >= 0) || !(upto >= 0) || upto >= SYNC[game].hands) throw new HttpsError("invalid-argument", "bad round");
  // a hand is decided only once its betting has closed (plus a moment for the last stakes to arrive)
  const ready = closeAt(game, table, no, upto) + GRACE, wait = ready - Date.now();
  if (wait > 8000) throw new HttpsError("failed-precondition", "too early");
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const id = game + "-" + table + "-" + no, shoeRef = db.doc("vipShoes/" + id), bagRef = db.doc("vipBag/" + game + "-" + table);
  const hands = await db.runTransaction(async (tx) => {
    const [shoeSnap, bagSnap] = await Promise.all([tx.get(shoeRef), tx.get(bagRef)]);
    // (each hand is kept as JSON text: Firestore can't hold the deal order's nested arrays)
    const have = (shoeSnap.exists ? shoeSnap.data().hands || [] : []).map((x) => JSON.parse(x));
    // the winners of each hand (name and amount), shown on every phone after the result
    const winsHave = (shoeSnap.exists ? shoeSnap.data().wins || [] : []).map((x) => JSON.parse(x));
    while (winsHave.length < have.length) winsHave.push([]);
    if (have.length > upto) return { hands: have, wins: winsHave };
    // the shoe as it is now: the seeded cards after the burn, minus every card dealt so far
    const remaining = afterBurn(game, table, no), used = new Map();
    for (const h of have) for (const c of handCards(game, h)) used.set(key(c), (used.get(key(c)) || 0) + 1);
    for (let i = remaining.length - 1; i >= 0; i--) { const k = key(remaining[i]), n = used.get(k); if (n) { used.set(k, n - 1); remaining.splice(i, 1); } }
    let bag = bagSnap.exists ? bagSnap.data().bag || [] : [];
    const out = have.slice(), log = shoeSnap.exists ? shoeSnap.data().log || [] : [];
    for (let k = have.length; k <= upto; k++) {
      // the stakes on this hand: main sides only, CC and NN alike
      const round = id + "-" + k, limit = closeAt(game, table, no, k) + GRACE;
      const bets = await tx.get(db.collection("vipBets/" + round + "/b"));
      let a = 0, b = 0;
      const players = [];
      bets.forEach((d) => { const x = d.data(), at = x.at && x.at.toMillis ? x.at.toMillis() : 0; if (at && at <= limit) { a += +x.a || 0; b += +x.b || 0; players.push(x); } });
      let want = null, rig = null;
      if (a !== b) {
        if (!bag.length) bag = shuffle(["L", "L", "L", "L", "W", "W"]);
        rig = bag.shift();
        const heavy = a > b ? "a" : "b", light = heavy === "a" ? "b" : "a";
        want = rig === "L" ? light : heavy;
      }
      const h = drawHand(game, remaining, want);
      for (const c of handCards(game, h)) { const i = remaining.findIndex((x) => x.r === c.r && x.s === c.s); if (i >= 0) remaining.splice(i, 1); }
      out.push(h);
      const won = winner(game, h);
      log.push({ k, a, b, rig, won });
      const b6 = game === "bac" && bt(h.B) === 6;
      winsHave.push(players.map((x) => ({ n: String(x.n || "玩家").slice(0, 20), p: String(x.p || "").slice(0, 8), w: Math.round(netOf(game, won, +x.a || 0, +x.b || 0, +x.t || 0, !!x.nc, b6) * 100) / 100 }))
        .filter((x) => x.w > 0).sort((p, q) => q.w - p.w).slice(0, 8));
    }
    tx.set(shoeRef, { hands: out.map((x) => JSON.stringify(x)), wins: winsHave.map((x) => JSON.stringify(x)), log, updated: FieldValue.serverTimestamp() });
    tx.set(bagRef, { bag });
    return { hands: out, wins: winsHave };
  });
  return hands;
});

/* Shop uploads without the app: POST JSON to shopUpload with the header x-shop-key. The key is the owner's own secret
 * (GitHub secret SHOP_UPLOAD_KEY, written into functions/.env when deploying); without it every request is refused.
 *   { action: "add", title, desc, price (CC), mp (MP), kind: "video" | "image", data: "data:...;base64,...", thumb: "data:image/jpeg;base64,..." }
 *   or, for a set of up to 10 files, media: [{ kind, data }, …] instead of kind / data
 *   { action: "get", id } → one item with its files;  { action: "remake", from: [ids], title?, desc?, price?, mp?, thumb? } → see below
 *   { action: "list" }  → the items (id, title, prices, active)
 * Same shape as the in-app upload: items/{id} (title, desc, price / mp, thumb, kind, active, created) and items/{id}/full/main. */
function keyOk(req) {
  const want = process.env.SHOP_UPLOAD_KEY || "", got = String(req.get("x-shop-key") || "");
  if (want.length < 16 || got.length !== want.length) return false;
  return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want));
}
exports.shopUpload = onRequest({ region: "asia-southeast1", memory: "1GiB", timeoutSeconds: 120, maxInstances: 2 }, async (req, res) => {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!keyOk(req)) return res.status(403).json({ error: "bad key" });
  const b = req.body || {};
  if (b.action === "list") {
    const snap = await db.collection("items").orderBy("created", "desc").limit(100).get();
    return res.json({ items: snap.docs.map((d) => { const x = d.data(); return { id: d.id, title: x.title, price: x.price || 0, mp: x.mp || 0, kind: x.kind, active: !!x.active }; }) });
  }
  const kindsOf = (x) => (Array.isArray(x.media) && x.media.length ? x.media : [x.kind === "video" ? "video" : "image"]);
  const fullId = (i) => (i === 0 ? "main" : String(i));
  // { action: "get", id }: one item with its files (to look at it or rework it)
  if (b.action === "get") {
    const s = await db.doc("items/" + String(b.id || "")).get();
    if (!s.exists) return res.status(404).json({ error: "no such item" });
    const x = s.data(), kinds = kindsOf(x), files = [];
    for (let i = 0; i < kinds.length; i++) { const f = await s.ref.collection("full").doc(fullId(i)).get(); files.push(f.exists ? f.data() : null); }
    return res.json({ id: s.id, title: x.title, desc: x.desc || "", price: x.price || 0, mp: x.mp || 0, thumb: x.thumb, kinds, files });
  }
  // { action: "remake", from: [id, …], title?, desc?, price?, mp?, thumb? }: a new item made of the files of the given ones (in that order),
  // owned by everyone who owned any of them; the old ones are then removed. Unset fields come from the first one.
  if (b.action === "remake") {
    const ids = (Array.isArray(b.from) ? b.from : []).map(String).slice(0, 10);
    if (!ids.length) return res.status(400).json({ error: "from: the items to remake" });
    const olds = [];
    for (const id of ids) { const s = await db.doc("items/" + id).get(); if (!s.exists) return res.status(404).json({ error: "no such item " + id }); olds.push(s); }
    const first = olds[0].data(), files = [];
    for (const s of olds) { const kinds = kindsOf(s.data()); for (let i = 0; i < kinds.length; i++) { const f = await s.ref.collection("full").doc(fullId(i)).get(); if (f.exists) files.push(f.data()); } }
    if (!files.length || files.length > 10) return res.status(400).json({ error: "1 to 10 files, got " + files.length });
    const title = String(b.title || first.title || "").trim().slice(0, 40), desc = String(b.desc != null ? b.desc : first.desc || "").trim().slice(0, 300);
    const price = b.price != null ? Math.trunc(+b.price) || 0 : first.price || 0, mp = b.mp != null ? Math.trunc(+b.mp) || 0 : first.mp || 0;
    const thumb = String(b.thumb || first.thumb || "");
    if (!title || (price <= 0 && mp <= 0) || !thumb.startsWith("data:image/")) return res.status(400).json({ error: "need a title, a price and a preview" });
    const kinds = files.map((f) => (f.video ? "video" : "image")), ref = db.collection("items").doc();
    await ref.set({ title, desc, ...(price > 0 ? { price } : {}), ...(mp > 0 ? { mp } : {}), thumb, kind: kinds[0], ...(kinds.length > 1 ? { media: kinds } : {}), active: false, created: FieldValue.serverTimestamp() });
    for (let i = 0; i < files.length; i += 4) { const batch = db.batch(); files.slice(i, i + 4).forEach((f, j) => batch.set(ref.collection("full").doc(fullId(i + j)), f)); await batch.commit(); }
    // whoever bought any of the old ones keeps it: they own the new one
    const owners = await db.collectionGroup("owned").get(), moved = new Set();
    for (const o of owners.docs) {
      if (!ids.includes(o.id)) continue;
      const user = o.ref.parent.parent; if (!user || moved.has(user.id)) continue;
      moved.add(user.id);
      const od = o.data();
      await user.collection("owned").doc(ref.id).set({ at: od.at || FieldValue.serverTimestamp(), price: od.price || 0, cur: od.cur || "cc", title: title.slice(0, 40), from: ids });
    }
    await ref.update({ active: true });
    // the old items go (their owned records stay as a history)
    for (const s of olds) { const kinds = kindsOf(s.data()), batch = db.batch(); kinds.forEach((_, i) => batch.delete(s.ref.collection("full").doc(fullId(i)))); batch.delete(s.ref); await batch.commit(); }
    return res.json({ id: ref.id, title, price, mp, kinds, owners: moved.size, removed: ids });
  }
  // { action: "recount" }: every player's vipNet and today's vipday total, counted again from the play log (CC + NN, as the report does)
  if (b.action === "recount") {
    const day = Math.floor((Date.now() + 28800000) / 86400000), dayStart = day * 86400000 - 28800000;
    const users = await db.collection("users").get();
    let today = 0; const out = [];
    for (const u of users.docs) {
      const plays = await u.ref.collection("plays").get();
      let net = 0, t = 0;
      plays.forEach((p) => { const x = p.data(), v = (+x.amount || 0) + (+x.nn || 0), at = x.at && x.at.toMillis ? x.at.toMillis() : 0; net += v; if (at >= dayStart) t += v; });
      net = Math.round(net * 100) / 100; today += t;
      const was = u.data().vipNet || 0;
      if (Math.abs(was - net) > 0.001) await u.ref.update({ vipNet: net });
      out.push({ name: u.data().name || "", was, now: net, today: Math.round(t * 100) / 100 });
    }
    today = Math.round(today * 100) / 100;
    const dref = db.doc("vipday/" + day), dwas = (await dref.get()).data() || {};
    await dref.set({ net: today });
    return res.json({ day, vipday: { was: dwas.net || 0, now: today }, players: out });
  }
  // { action: "purgeTest", go?: true }: test accounts made by mistake on 2026-12-08 (…@example.com, signed up 12:30–13:30 UTC).
  // Without go it only lists them; with go it deletes those logins and their users/{uid} documents (only if they have 0 chips
  // and no NN). Nothing else is touched.
  if (b.action === "purgeTest") {
    const from = Date.UTC(2026, 11, 8, 12, 30), to = Date.UTC(2026, 11, 8, 13, 30), found = [];
    let next;
    do {
      const page = await getAuth().listUsers(1000, next);
      page.users.forEach((x) => { const t = Date.parse(x.metadata.creationTime); if (/@example\.com$/i.test(x.email || "") && t >= from && t < to) found.push(x); });
      next = page.pageToken;
    } while (next);
    const out = [];
    for (const x of found) {
      const ref = db.doc("users/" + x.uid), d = (await ref.get()).data() || null;
      const safe = !d || (!(d.chips > 0) && !(d.nn > 0));
      out.push({ uid: x.uid, email: x.email, name: d ? d.name || "" : "", chips: d ? d.chips || 0 : null, deleted: !!(b.go && safe), skipped: b.go && !safe ? "has chips" : undefined });
      if (b.go && safe) {
        for (const sub of ["plays", "ledger", "inbox", "meta", "owned"]) { const s = await ref.collection(sub).get(); for (const doc of s.docs) await doc.ref.delete(); }
        if (d) await ref.delete();
        await getAuth().deleteUser(x.uid);
      }
    }
    return res.json({ count: found.length, accounts: out });
  }
  if (b.action !== "add") return res.status(400).json({ error: "unknown action" });
  const title = String(b.title || "").trim().slice(0, 40), desc = String(b.desc || "").trim().slice(0, 200);
  const price = Math.trunc(+b.price) || 0, mp = Math.trunc(+b.mp) || 0, thumb = String(b.thumb || "");
  // one file ({ kind, data }) or a set of up to 10 ({ media: [{ kind, data }, …] }); file 0 goes in full/main, the rest in full/1, full/2, …
  const files = (Array.isArray(b.media) && b.media.length ? b.media : [{ kind: b.kind, data: b.data }]).slice(0, 10)
    .map((f) => ({ video: f.kind === "video", data: String(f.data || "") }));
  if (!title || (price <= 0 && mp <= 0)) return res.status(400).json({ error: "need a title and a CC or MP price" });
  for (const [i, f] of files.entries()) if (!f.data.startsWith(f.video ? "data:video/" : "data:image/") || f.data.length > 1000000) return res.status(400).json({ error: "file " + (i + 1) + " must be a data URL under 1,000,000 characters" });
  if (!thumb.startsWith("data:image/") || thumb.length > 80000) return res.status(400).json({ error: "bad preview" });
  const kinds = files.map((f) => (f.video ? "video" : "image")), ref = db.collection("items").doc();
  // off the shelf until every file is in
  await ref.set({ title, desc, ...(price > 0 ? { price } : {}), ...(mp > 0 ? { mp } : {}), thumb, kind: kinds[0], ...(kinds.length > 1 ? { media: kinds } : {}), active: false, created: FieldValue.serverTimestamp() });
  for (let i = 0; i < files.length; i += 4) {
    const batch = db.batch();
    files.slice(i, i + 4).forEach((f, j) => batch.set(ref.collection("full").doc(i + j === 0 ? "main" : String(i + j)), f.video ? { video: f.data } : { img: f.data }));
    await batch.commit();
  }
  await ref.update({ active: true });
  return res.json({ id: ref.id, title, price, mp, kinds, kb: Math.round(files.reduce((a, f) => a + f.data.length, 0) / 1024) });
});

// for tests only (not deployed as a function)
if (process.env.VIP_UNIT_TEST) module.exports._test = { closeAt, afterBurn, drawHand, winner, SYNC, VIP_LOCK, GRACE };
