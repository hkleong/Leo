// v2.0.5: a push notice to the admin's phones for each new top-up order (and a test on request).
// Phones are kept in pushTokens/{token} (written by the admin from the 管理 page); dead tokens are removed.
const { getMessaging } = require("firebase-admin/messaging");

module.exports = (db) => {
  const fmt = (n) => Number(n || 0).toLocaleString("en-US", { maximumFractionDigits: 2 });

  async function send(tokens, data) {
    if (!tokens.length) return 0;
    const res = await getMessaging().sendEachForMulticast({
      tokens,
      data,
      webpush: { headers: { Urgency: "high", TTL: "86400" } },
    });
    // forget phones that no longer take notices (app removed, permission withdrawn)
    const dead = [];
    res.responses.forEach((r, i) => {
      const c = r.error && r.error.code;
      if (c === "messaging/registration-token-not-registered" || c === "messaging/invalid-registration-token" || c === "messaging/invalid-argument") dead.push(tokens[i]);
    });
    if (res.failureCount) console.warn("push failures", res.responses.filter((r) => r.error).map((r) => r.error.code));
    await Promise.all(dead.map((t) => db.doc("pushTokens/" + t).delete().catch(() => {})));
    return res.successCount;
  }

  // a new order
  async function onOrder(event) {
    const o = event.data && event.data.data();
    if (!o || o.status !== "pending") return;
    const snap = await db.collection("pushTokens").get();
    const tokens = snap.docs.map((d) => d.id);
    const what = o.pack ? fmt(o.pack) + " NN" : "RM " + fmt(o.rm);
    await send(tokens, {
      title: "新订单 · " + what,
      body: (o.name || "玩家") + " · " + (o.pid || "") + (o.shot ? " · 已附截图" : ""),
      tag: "order-" + event.params.id,
      url: "./?open=orders",
    });
  }

  // the 发一条测试 button: the admin writes a new `test` time on that phone's token
  async function onTokenWrite(event) {
    const before = event.data && event.data.before.exists ? event.data.before.data() : null;
    const after = event.data && event.data.after.exists ? event.data.after.data() : null;
    if (!after || !after.test) return;
    const t0 = before && before.test, t1 = after.test;
    if (t0 && t1 && t0.isEqual && t0.isEqual(t1)) return;
    await send([event.params.token], { title: "Imperial Club", body: "测试通知：有新订单时会这样提醒你", tag: "test", url: "./?open=orders" });
  }

  // v2.0.6: a withdrawal request
  async function onWithdraw(event) {
    const w = event.data && event.data.data();
    if (!w || w.status !== "pending") return;
    const snap = await db.collection("pushTokens").get();
    const phone = String(w.phone || "");
    await send(snap.docs.map((d) => d.id), {
      title: "提款申请 · " + fmt(w.cc) + " CC",
      body: (w.name || "玩家") + " · " + (w.pid || "") + " · TNG " + phone,
      tag: "wd-" + event.params.id,
      url: "./?open=wds",
    });
  }

  // v2.0.13: a player wrote to the admin from the inbox
  async function onSupport(event) {
    const m = event.data && event.data.data();
    if (!m || m.done) return;
    const snap = await db.collection("pushTokens").get();
    await send(snap.docs.map((d) => d.id), {
      title: "玩家留言 · " + (m.name || "玩家") + " · " + (m.pid || ""),
      body: String(m.text || "").slice(0, 120),
      tag: "sup-" + event.params.id,
      url: "./?open=support",
    });
  }

  return { onOrder, onTokenWrite, onWithdraw, onSupport };
};
