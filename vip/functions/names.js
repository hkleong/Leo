/* v2.8.0: sign in with the nickname (username) or the email, and passwords.
 *
 * A nickname belongs to one player: names/{lower-case nickname} = { uid } (see firestore.rules). The app writes that
 * claim together with the nickname; nicknames that were taken before v2.8.0 are claimed by tools/names-backfill.js
 * (the earliest account gets a nickname several players share; the others sign in with their email until they change it).
 *
 * nameLogin   — a visitor gives a nickname and a password. The server finds the account, checks the password itself
 *               (Firebase Auth's own sign-in endpoint) and only then hands back the account's email, so the app can
 *               sign in with email + password as before. A wrong password and an unknown nickname get the same answer,
 *               so nobody can learn players' emails or test which nicknames exist this way. Repeated failures are slowed
 *               down per nickname and per address.
 * nameFree    — is a nickname still free? (for signing up; the same thing the sign-up itself would tell)
 * adminSetPassword — the admin gives a player a new password (the admin account only, checked here).
 */
const { HttpsError } = require("firebase-functions/v2/https");
const { getAuth } = require("firebase-admin/auth");
const crypto = require("crypto");

const ADMIN_EMAIL = "imperial26club@gmail.com";
const WEB_KEY = "AIzaSyCgqbJq4RlwQNn47Hnr860b-_qyM6KgM8M";   // the app's public web key (the same as in index.html)
const SITE = "https://imperial-club.web.app/";
const WINDOW = 15 * 60 * 1000, MAX_NAME_FAILS = 8, MAX_IP_FAILS = 40;

// the same nickname as the app stores it: trimmed, inner spaces made single; compared in lower case
const tidy = (s) => String(s == null ? "" : s).trim().replace(/\s+/g, " ");
const keyOf = (s) => tidy(s).toLowerCase();
const nameOk = (n) => typeof n === "string" && n.length > 0 && [...n].length <= 20 && n === n.trim()
  && !/[/@]/.test(n) && !/^__.*__$/.test(n) && n !== "." && n !== "..";
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex").slice(0, 40);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

module.exports = (db, deps = {}) => {
  const auth = deps.auth || getAuth();
  const checkPassword = deps.checkPassword || (async (email, password) => {
    const r = await fetch("https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=" + WEB_KEY, {
      method: "POST",
      headers: { "Content-Type": "application/json", Referer: SITE },
      body: JSON.stringify({ email, password, returnSecureToken: false }),
    });
    if (r.ok) return "ok";
    let msg = "";
    try { msg = String(((await r.json()).error || {}).message || ""); } catch (e) { /* not JSON */ }
    if (/TOO_MANY_ATTEMPTS/.test(msg)) return "busy";
    if (/USER_DISABLED/.test(msg)) return "disabled";
    if (/INVALID_PASSWORD|INVALID_LOGIN_CREDENTIALS|EMAIL_NOT_FOUND|INVALID_EMAIL/.test(msg)) return "wrong";
    console.error("nameLogin: sign-in check failed", r.status, msg);
    return "error";
  });
  const now = deps.now || (() => Date.now());
  const pause = deps.sleep || sleep;

  const fails = db.collection("loginFails");
  async function blocked(ids) {
    const snaps = await db.getAll(...ids.map(([id]) => fails.doc(id)));
    return snaps.some((s, i) => s.exists && now() - (s.get("first") || 0) < WINDOW && (s.get("n") || 0) >= ids[i][1]);
  }
  async function failed(ids) {
    await Promise.all(ids.map(([id]) => db.runTransaction(async (tx) => {
      const ref = fails.doc(id), s = await tx.get(ref), t = now();
      if (!s.exists || t - (s.get("first") || 0) >= WINDOW) tx.set(ref, { n: 1, first: t });
      else tx.update(ref, { n: (s.get("n") || 0) + 1 });
    })));
  }
  const wrong = () => new HttpsError("permission-denied", "用户名或密码不对", { reason: "wrong" });
  const busy = () => new HttpsError("resource-exhausted", "尝试太多次了，请过 15 分钟再试", { reason: "busy" });

  // who owns a nickname now (the claim, and the player's current nickname still being it)
  async function owner(key) {
    const c = await db.collection("names").doc(key).get();
    const uid = c.exists && c.get("uid");
    if (!uid) return null;
    const u = await db.collection("users").doc(uid).get();
    if (!u.exists || String(u.get("name") || "").toLowerCase() !== key) return null;
    return uid;
  }

  async function nameLogin(req) {
    const d = req.data || {}, name = tidy(d.name), password = d.password;
    if (!name || [...name].length > 40 || typeof password !== "string" || !password || password.length > 128) throw wrong();
    const key = keyOf(name);
    const ip = String((req.rawRequest && (req.rawRequest.ip || (req.rawRequest.headers || {})["x-forwarded-for"])) || "?").split(",")[0].trim();
    const ids = [["n_" + sha(key), MAX_NAME_FAILS], ["i_" + sha(ip), MAX_IP_FAILS]];
    if (await blocked(ids)) throw busy();
    const t0 = now();
    let email = "", result = "wrong";
    const uid = nameOk(name) ? await owner(key) : null;
    if (uid) {
      try { email = (await auth.getUser(uid)).email || ""; } catch (e) { email = ""; }
      if (email) result = await checkPassword(email, password);
    }
    if (result === "ok") return { email };
    if (result === "busy") throw busy();
    if (result === "error") throw new HttpsError("unavailable", "连不上登录服务，请稍后再试");
    await failed(ids);
    // an unknown nickname takes about as long as a wrong password
    const spent = now() - t0; if (spent < 600) await pause(600 - spent);
    if (result === "disabled") throw new HttpsError("permission-denied", "这个账号已被停用", { reason: "disabled" });
    throw wrong();
  }

  async function nameFree(req) {
    const name = tidy((req.data || {}).name);
    if (!nameOk(name)) return { ok: false, free: false };
    const c = await db.collection("names").doc(keyOf(name)).get();
    return { ok: true, free: !c.exists || (!!req.auth && c.get("uid") === req.auth.uid) };
  }

  async function adminSetPassword(req) {
    const t = req.auth && req.auth.token;
    if (!t || t.email !== ADMIN_EMAIL || t.email_verified !== true) throw new HttpsError("permission-denied", "只有管理员可以重设密码");
    const { uid, password } = req.data || {};
    if (typeof uid !== "string" || !uid || uid.includes("/") || uid.length > 128) throw new HttpsError("invalid-argument", "没有选玩家");
    if (typeof password !== "string" || password.length < 6 || password.length > 64) throw new HttpsError("invalid-argument", "密码要 6 到 64 位");
    let user;
    try { user = await auth.getUser(uid); } catch (e) { throw new HttpsError("not-found", "找不到这个玩家的登录账号"); }
    if (!user.email) throw new HttpsError("failed-precondition", "这个玩家的账号没有邮箱，不能设密码");
    await auth.updateUser(uid, { password });
    console.log("adminSetPassword: new password set for", uid);
    return { ok: true };
  }

  // claim every nickname taken before v2.8.0 (run once per deploy; never takes a claim away)
  async function backfill() {
    const [users, claims] = await Promise.all([db.collection("users").select("name", "created").get(), db.collection("names").get()]);
    const taken = new Set(claims.docs.map((d) => d.id));
    const ms = (u) => { const c = u.get("created"); return c && c.toMillis ? c.toMillis() : Number.MAX_SAFE_INTEGER; };
    const docs = users.docs.slice().sort((a, b) => ms(a) - ms(b) || (a.id < b.id ? -1 : 1));
    const n = { users: docs.length, had: 0, claimed: 0, shared: 0, unusable: 0 };
    let batch = db.batch(), inBatch = 0;
    for (const u of docs) {
      const name = u.get("name");
      if (!nameOk(name)) { n.unusable++; continue; }
      const key = name.toLowerCase();
      if (taken.has(key)) {
        const c = claims.docs.find((d) => d.id === key);
        if (c && c.get("uid") === u.id) n.had++; else n.shared++;
        continue;
      }
      taken.add(key);
      batch.create(db.collection("names").doc(key), { uid: u.id }); inBatch++; n.claimed++;
      if (inBatch === 400) { await batch.commit(); batch = db.batch(); inBatch = 0; }
    }
    if (inBatch) await batch.commit();
    return n;
  }

  return { nameLogin, nameFree, adminSetPassword, backfill, _t: { tidy, keyOf, nameOk } };
};
