// Run locally with node vip/tools/app-tests/session-regression.js [path/to/index.html]
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { chromium } = require("playwright");
const html = fs.readFileSync(process.argv[2] || path.join(__dirname, "../../index.html"), "utf8");
function section(start, end) {
  const i = html.indexOf(start), j = html.indexOf(end, i);
  assert(i >= 0 && j > i, start);
  return html.slice(i, j);
}
async function checkQueue() {
  const saved = new Map();
  let rejectWrite;
  const ctx = {
    VIP: { queue: [] }, acUser: { uid: "a" }, acDoc: {}, acHooks: [],
    vipWrite: () => new Promise((_, reject) => { rejectWrite = reject; }),
    balMirrors() {}, setTimeout() {}, clearTimeout() {},
    localStorage: { setItem: (k, v) => saved.set(k, v), getItem: k => saved.get(k) }
  };
  vm.runInNewContext(section("    const VQ_GAP", "    // one change to the account"), ctx);
  const login = uid => { ctx.acUser = { uid }; ctx.acHooks[0](); };
  ctx.VIP.queue.push({ amount: 1, game: "sample", table: "a" });
  ctx.vipFlush();
  login("b");
  rejectWrite(new Error("offline"));
  await new Promise(setImmediate);
  assert.equal(ctx.VIP.queue.length, 0);
  login("a");
  assert.equal(ctx.VIP.queue.length, 1);
  assert.equal(ctx.VIP.queue[0].table, "a");
}
async function checkMail() {
  const docs = [...Array(151).fill({ kind: "agentMessage" }), { kind: "approved" }, { sup: true }, { body: "legacy" }];
  const F = {
    collection() {}, orderBy() {}, limit: n => n, query: (_, sort, n) => n,
    onSnapshot(n, callback) {
      let live = true;
      queueMicrotask(() => {
        if (live) callback({ docs: docs.slice(0, n).map((d, id) => ({ id, get: k => d[k], data: () => d })) });
      });
      return () => { live = false; };
    }
  };
  const ctx = { FB: { F } };
  vm.runInNewContext(section("    function watchMail(", "    function ibWatch("), ctx);
  let mail, replies;
  const off = ctx.watchMail("a", 50, () => true, m => { mail = m; });
  const close = ctx.watchMail("a", 60, x => x.sup, m => { replies = m; });
  await new Promise(setImmediate);
  assert.equal(mail.length, 3);
  assert.equal(mail[0].kind, "approved");
  assert.equal(mail[2].body, "legacy");
  assert.equal(replies.length, 1);
  off(); close();
}
async function checkAdmin() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || (fs.existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined) });
  try {
    const page = await browser.newPage();
    await page.setContent('<section id="adEdit"><form id="adAdd"></form><form id="adPm"></form></section>' +
      "adSup adCountS adAgent adLedger adSelName adSelSub adSelChips adSelNN adSelMP adQ".split(" ").map(id => '<div id="'+id+'"></div>').join(""));
    await page.evaluate(async source => {
      const $ = s => document.querySelector(s), $$ = s => Array.from(document.querySelectorAll(s));
      const el = (tag, cls, t) => Object.assign(document.createElement(tag), { className: cls || "", textContent: t || "" });
      const acHooks = [], acUser = {}, SUP = {}, EN = false, listeners = {}, pending = {};
      const adGp = { reset() {} }, adPlaceEdit = () => {}, adRenderPlayers = () => {}, isAdmin = () => true;
      const fmt = String, noteText = String, mpOf = () => 0, when = () => "", tsMs = Number;
      const adFail = err => { throw err; }, adNewOrder = () => {}, ibCount = () => {}, ibRender = () => {};
      let adSelUnsub, adSel, adSelection = 0, adUsersUnsub;
      const FB = { F: {
        collection: ref => ref, doc: (db, path, id) => id, query: (ref, order) => ref || order,
        orderBy: () => "recent", where: () => "pending", limit() {},
        getDocs: id => new Promise(ok => { pending[id] = ok; }),
        onSnapshot(id, cb) { listeners[id] = cb; return () => delete listeners[id]; }
      }};
      const api = eval('"use strict";' + source + ';({adPick, adSupWatch, adPlayersWatch})');
      const snapshot = rows => ({ docs: rows.map(id => ({ id, data: () => ({ uid:id, name:id, text:id, at:1, done:false }) })) });
      api.adSupWatch();
      listeners.recent(snapshot(["a"])); listeners.pending(snapshot(["a"]));
      const draft = $("textarea");
      draft.value = "unfinished"; draft.focus();
      listeners.pending(snapshot(["b","a"]));
      if (!draft.isConnected || draft.value !== "unfinished" || document.activeElement !== draft) throw Error("lost reply");
      for (const id of ["a","b"]) { api.adPick(id); listeners[id]({data:()=>({name:id})}); }
      for (const id of ["b","a"]) {
        pending[id]({forEach: f => f({data:()=>({note:id,amount:1})})});
        await Promise.resolve();
      }
      if ($("#adSelName").textContent !== "b" || !$("#adLedger").textContent.includes("b")) throw Error("stale ledger");
      api.adPlayersWatch(false);
      if (listeners.b || !$("#adEdit").hidden) throw Error("listener leak");
    }, section("    let supUnsub", "    acHooks.push(() => adSupWatch") + section("    function clearPlayer()", "    const adGp ="));
  } finally { await browser.close(); }
}
(async () => {
  await checkQueue();
  await checkMail();
  await checkAdmin();
  console.log("Passed: account switching, mail history, support drafts and ledger selection");
})().catch(e => { console.error(e); process.exitCode = 1; });
