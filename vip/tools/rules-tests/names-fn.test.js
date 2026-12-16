const Module = require("module"), assert = require("assert");
class HttpsError extends Error { constructor(code, msg, details) { super(msg); this.code = code; this.details = details; } }
const orig = Module._load;
Module._load = function (req, ...a) {
  if (req === "firebase-functions/v2/https") return { HttpsError };
  if (req === "firebase-admin/auth") return { getAuth: () => { throw new Error("no"); } };
  return orig.call(this, req, ...a);
};
// tiny fake Firestore
function fakeDb(init) {
  const data = new Map(Object.entries(init));
  const snap = (p) => ({ exists: data.has(p), id: p.split("/").pop(), get: (k) => (data.get(p) || {})[k], ref: { path: p } });
  const doc = (p) => ({ path: p, get: async () => snap(p), collection: (c) => coll(p + "/" + c) });
  const coll = (c) => ({ doc: (id) => doc(c + "/" + (id || Math.random())), get: async () => ({ docs: [...data.keys()].filter((k) => k.startsWith(c + "/") && k.split("/").length === c.split("/").length + 1).map(snap) }),
    select: () => coll(c) });
  return { data, collection: coll, getAll: async (...refs) => refs.map((r) => snap(r.path)),
    runTransaction: async (f) => f({ get: async (r) => snap(r.path), set: (r, v) => data.set(r.path, { ...v }), update: (r, v) => data.set(r.path, { ...data.get(r.path), ...v }) }),
    batch: () => { const ops = []; return { create: (r, v) => ops.push(() => { if (data.has(r.path)) throw new Error("exists"); data.set(r.path, v); }), commit: async () => ops.forEach((f) => f()) }; } };
}
const ts = (ms) => ({ toMillis: () => ms });
(async () => {
  const db = fakeDb({
    "users/u1": { name: "Leo", created: ts(1) }, "users/u2": { name: "leo", created: ts(2) }, "users/u3": { name: "阿明", created: ts(3) },
    "users/u4": { name: "a/b", created: ts(4) }, "users/u5": { name: "Ming", created: ts(0) }, "names/ming": { uid: "u5" },
  });
  const emails = { u1: "l@x.com", u3: "m@x.com", u5: "g@x.com" };
  let t = 0, calls = [];
  const N = require(require("path").join(__dirname, "../../functions/names.js"))(db, {
    auth: { getUser: async (uid) => ({ email: emails[uid] }), updateUser: async (uid, o) => calls.push([uid, o]) },
    checkPassword: async (e, p) => (p === "right" ? "ok" : "wrong"), now: () => t, sleep: async () => {},
  });
  const n = await N.backfill();
  assert.deepStrictEqual(n, { users: 5, had: 1, claimed: 2, shared: 1, unusable: 1 });
  assert.strictEqual(db.data.get("names/leo").uid, "u1");
  assert.strictEqual(db.data.get("names/阿明").uid, "u3");
  assert.deepStrictEqual(await N.backfill(), { users: 5, had: 3, claimed: 0, shared: 1, unusable: 1 });
  const rq = (name, password, ip = "1.1.1.1") => ({ data: { name, password }, rawRequest: { ip } });
  assert.deepStrictEqual(await N.nameLogin(rq("  LEO ", "right")), { email: "l@x.com" });
  assert.deepStrictEqual(await N.nameLogin(rq("阿明", "right")), { email: "m@x.com" });
  for (const [nm, pw] of [["leo", "bad"], ["nobody", "right"], ["a/b", "right"], ["", "x"]]) {
    await assert.rejects(N.nameLogin(rq(nm, pw)), (e) => e.code === "permission-denied" && e.details.reason === "wrong");
  }
  // 8 wrong tries on one name: blocked, also with the right password, until 15 minutes pass
  for (let i = 0; i < 8; i++) await assert.rejects(N.nameLogin(rq("ming", "bad", "2.2.2." + i)), (e) => e.details.reason === "wrong");
  await assert.rejects(N.nameLogin(rq("ming", "right", "3.3.3.3")), (e) => e.code === "resource-exhausted");
  t += 15 * 60 * 1000 + 1;
  assert.deepStrictEqual(await N.nameLogin(rq("Ming", "right")), { email: "g@x.com" });
  // renamed player: the old claim no longer leads to them
  db.data.set("users/u3", { name: "Ah Ming" });
  await assert.rejects(N.nameLogin(rq("阿明", "right")), (e) => e.details.reason === "wrong");
  // nameFree
  assert.deepStrictEqual(await N.nameFree({ data: { name: "LEO" } }), { ok: true, free: false });
  assert.deepStrictEqual(await N.nameFree({ data: { name: "leo" }, auth: { uid: "u1" } }), { ok: true, free: true });
  assert.deepStrictEqual(await N.nameFree({ data: { name: "新名字" } }), { ok: true, free: true });
  assert.deepStrictEqual(await N.nameFree({ data: { name: "x@y" } }), { ok: false, free: false });
  // admin only
  const admin = { token: { email: "imperial26club@gmail.com", email_verified: true } };
  await assert.rejects(N.adminSetPassword({ data: { uid: "u1", password: "123456" }, auth: { token: { email: "l@x.com", email_verified: true } } }), (e) => e.code === "permission-denied");
  await assert.rejects(N.adminSetPassword({ data: { uid: "u1", password: "123456" }, auth: { token: { email: "imperial26club@gmail.com", email_verified: false } } }), (e) => e.code === "permission-denied");
  await assert.rejects(N.adminSetPassword({ data: { uid: "u1", password: "123" }, auth: admin }), (e) => e.code === "invalid-argument");
  await assert.rejects(N.adminSetPassword({ data: { uid: "u1", password: "123456" } }), (e) => e.code === "permission-denied");
  assert.deepStrictEqual(await N.adminSetPassword({ data: { uid: "u1", password: "newpass1" }, auth: admin }), { ok: true });
  assert.deepStrictEqual(calls, [["u1", { password: "newpass1" }]]);
  console.log("names.js tests passed");
})().catch((e) => { console.error(e); process.exit(1); });
