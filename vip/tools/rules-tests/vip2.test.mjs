import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, setDoc, updateDoc, getDoc, writeBatch, collection, increment, serverTimestamp } from "firebase/firestore";
import fs from "fs";
const env = await initializeTestEnvironment({ projectId: "imperialclub-rules", firestore: { rules: fs.readFileSync("rules.rules", "utf8"), host: "127.0.0.1", port: 8089 } });
const day = String(Math.floor((Date.now() + 28800000) / 86400000));
await env.withSecurityRulesDisabled(async (c) => { const f = c.firestore();
  await setDoc(doc(f, "users/v"), { email: "v@x", name: "v", pid: "VVVVVV", chips: 100000 });
  await setDoc(doc(f, "users/w"), { email: "w@x", name: "w", pid: "WWWWWW", chips: 1000 }); });
const v = env.authenticatedContext("v", { email: "v@x" }).firestore(), w = env.authenticatedContext("w", { email: "w@x" }).firestore();
const admin = env.authenticatedContext("admin", { email: "imperial26club@gmail.com", email_verified: true }).firestore();
const r = [], c = async (n, p, ok) => { try { await (ok ? assertSucceeds(p) : assertFails(p)); r.push("PASS " + n); } catch (e) { r.push("FAIL " + n + " " + (e.message || "").slice(0, 90)); } };
// what the app sends: chips, staked, vipNet, the day's total and a play line, together
const write = (fs, uid, delta, used, opt = {}) => {
  const b = writeBatch(fs), up = { chips: increment(delta), vipNet: increment(opt.net ?? delta) };
  if (delta > 0) { up.staked = increment(-used); up.lastWin = serverTimestamp(); } else up.staked = increment(opt.stakeAdd ?? -delta);
  b.update(doc(fs, "users/" + uid), up);
  if (!opt.noDay) b.set(doc(fs, "vipday/" + (opt.day || day)), { net: increment(opt.dayDelta ?? delta) }, { merge: true });
  b.set(doc(collection(fs, "users/" + uid + "/plays")), { game: "bac", table: "G", kind: delta > 0 ? "win" : "stake", amount: delta, at: serverTimestamp() });
  return b.commit();
};
const wait15 = () => new Promise((res) => setTimeout(res, 15500));
await c("stake 100", write(v, "v", -100), true);
await c("stake without moving the day's total refused", write(v, "v", -10, 0, { noDay: true }), false);
await c("stake that moves the day's total by the wrong amount refused", write(v, "v", -10, 0, { dayDelta: -5 }), false);
await c("stake on another day's total refused", write(v, "v", -10, 0, { day: "1" }), false);
await c("stake that does not add to staked refused", write(v, "v", -10, 0, { stakeAdd: 0 }), false);
await c("win without using a stake refused", write(v, "v", 50, 0), false);
await c("win over 201x the stake used refused", write(v, "v", 2500, 10), false);
await c("win of 190 using 100 of stake", write(v, "v", 190, 100), true);
await c("staked is back to 0", getDoc(doc(v, "users/v")).then((s) => { if (s.data().staked !== 0) throw new Error("staked " + s.data().staked); if (s.data().vipNet !== 90) throw new Error("vipNet " + s.data().vipNet); }), true);
await c("faking the day's total alone refused", setDoc(doc(v, "vipday/" + day), { net: -99999 }), false);
await c("w can't read v", getDoc(doc(w, "users/v")), false);
await c("anyone signed in reads the day's total", getDoc(doc(w, "vipday/" + day)), true);
// push the day to the cap: v stakes and wins big (several rounds)
let net = 90;
while (net < 20000) {
  await write(v, "v", -600); net -= 600;
  await wait15();
  await write(v, "v", 2500, 600); net += 2500;
}
r.push("INFO day total now " + net);
await c("no new stakes once players are 20,000 up", write(w, "w", -10), false);
await env.withSecurityRulesDisabled(async (cc) => { await updateDoc(doc(cc.firestore(), "users/w"), { staked: 50 }); });
await c("a win already on its way still lands (under 25,000)", write(w, "w", 50, 50), true);
await c("admin resets the day", setDoc(doc(admin, "vipday/" + day), { net: 0 }), true);
await c("stakes open again", write(w, "w", -10), true);
console.log(r.join("\n")); await env.cleanup(); process.exit(0);
