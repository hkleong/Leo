import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, writeBatch, collection, getDocs, query, where, serverTimestamp, runTransaction } from "firebase/firestore";
import fs from "fs";

const env = await initializeTestEnvironment({ projectId: "imperialclub-rules", firestore: { rules: fs.readFileSync(process.argv[2], "utf8"), host: "127.0.0.1", port: 8089 } });
const results = [];
const check = async (name, p, ok) => { try { await (ok ? assertSucceeds(p) : assertFails(p)); results.push("PASS " + name); } catch (e) { results.push("FAIL " + name + " :: " + (e.message || e).toString().slice(0, 160)); } };

const admin = env.authenticatedContext("admin", { email: "imperial26club@gmail.com", email_verified: true }).firestore();
const fake = env.authenticatedContext("fake", { email: "imperial26club@gmail.com", email_verified: false }).firestore();
const alice = env.authenticatedContext("alice", { email: "alice@x.com", email_verified: false }).firestore();
const bob = env.authenticatedContext("bob", { email: "bob@x.com" }).firestore();
const anon = env.unauthenticatedContext().firestore();

// accounts
// v2.8.0: the nickname is claimed (names/{lower-case nickname}) in the same write
const withName = (fs, uid, data) => { const b = writeBatch(fs); b.set(doc(fs, "users/" + uid), data); b.set(doc(fs, "names/" + data.name.toLowerCase()), { uid }); return b.commit(); };
await check("alice creates own account with 0 chips", withName(alice, "alice", { email: "alice@x.com", name: "A", pid: "AAAAAA", chips: 0, created: serverTimestamp() }), true);
await check("bob cannot start with chips", withName(bob, "bob", { email: "bob@x.com", name: "B", pid: "BBBBBB", chips: 500, created: serverTimestamp() }), false);
await check("bob creates own account", withName(bob, "bob", { email: "bob@x.com", name: "B", pid: "BBBBBB", chips: 0, created: serverTimestamp() }), true);
await check("alice cannot give herself chips", updateDoc(doc(alice, "users/alice"), { chips: 9999 }), false);
await check("alice renames (same nickname, other case)", updateDoc(doc(alice, "users/alice"), { name: "a" }), true);
await check("alice cannot read bob", getDoc(doc(alice, "users/bob")), false);
await check("unverified admin email is not admin", updateDoc(doc(fake, "users/alice"), { chips: 100 }), false);
await check("admin adds chips", updateDoc(doc(admin, "users/alice"), { chips: 1000 }), true);
await check("admin cannot make chips negative", updateDoc(doc(admin, "users/alice"), { chips: -5 }), false);

// shop items
await check("player cannot add an item", setDoc(doc(alice, "items/x"), { title: "x", price: 1, active: true, thumb: "" }), false);
await check("admin adds item p1 (300)", setDoc(doc(admin, "items/p1"), { title: "Photo 1", desc: "", price: 300, thumb: "data:", active: true, created: serverTimestamp() }), true);
await check("admin adds full picture", setDoc(doc(admin, "items/p1/full/main"), { img: "data:full" }), true);
await check("admin item needs whole-number price", setDoc(doc(admin, "items/bad"), { title: "b", price: 1.5, active: true }), false);
await check("admin adds item p2 (5000)", setDoc(doc(admin, "items/p2"), { title: "Photo 2", price: 5000, thumb: "", active: true }), true);
await check("admin adds item off (off the shelf)", setDoc(doc(admin, "items/off"), { title: "Old", price: 10, thumb: "", active: false }), true);
await check("anyone browses items", getDocs(collection(anon, "items")), true);
await check("alice cannot see full picture before buying", getDoc(doc(alice, "items/p1/full/main")), false);

const buy = (fs, uid, id, chipsNow, price, extra = {}) => { const b = writeBatch(fs); b.update(doc(fs, "users/" + uid), { chips: chipsNow - price, lastBuy: id, ...extra }); b.set(doc(fs, "users/" + uid + "/owned/" + id), { at: serverTimestamp(), price, title: "t" }); return b.commit(); };
await check("alice cannot pay less than the price", buy(alice, "alice", "p1", 1000, 100), false);
await check("alice cannot just record owning without paying", setDoc(doc(alice, "users/alice/owned/p1"), { at: serverTimestamp(), price: 300, title: "t" }), false);
await check("alice cannot buy what she can't afford", buy(alice, "alice", "p2", 1000, 5000), false);
await check("alice cannot buy an item off the shelf", buy(alice, "alice", "off", 1000, 10), false);
await check("alice cannot sneak a name change into a purchase", buy(alice, "alice", "p1", 1000, 300, { name: "zz" }), false);
await check("alice buys p1 for exactly 300", buy(alice, "alice", "p1", 1000, 300), true);
await check("alice now sees the full picture", getDoc(doc(alice, "items/p1/full/main")), true);
await check("alice cannot buy p1 twice", buy(alice, "alice", "p1", 700, 300), false);
await check("bob still cannot see p1 full", getDoc(doc(bob, "items/p1/full/main")), false);
await check("bob cannot record a purchase on alice", buy(bob, "alice", "p2", 700, 0), false);
// the app's own purchase path (transaction)
await updateDoc(doc(admin, "users/bob"), { chips: 400 });
await check("bob buys p1 through a transaction", runTransaction(bob, async (tx) => { const u = await tx.get(doc(bob, "users/bob")); tx.update(doc(bob, "users/bob"), { chips: u.data().chips - 300, lastBuy: "p1" }); tx.set(doc(bob, "users/bob/owned/p1"), { at: serverTimestamp(), price: 300, title: "t" }); }), true);
const bobAfter = (await getDoc(doc(admin, "users/bob"))).data().chips;
results.push((bobAfter === 100 ? "PASS" : "FAIL") + " bob has 100 chips left (" + bobAfter + ")");

// orders
await check("alice files an order", setDoc(doc(alice, "orders/o1"), { uid: "alice", pid: "AAAAAA", email: "a", name: "A", rm: 10, ref: "", status: "pending", created: serverTimestamp() }), true);
await check("alice cannot approve it", updateDoc(doc(alice, "orders/o1"), { status: "done" }), false);
await check("bob cannot see alice's orders", getDocs(query(collection(bob, "orders"), where("uid", "==", "alice"))), false);
await check("admin lists pending orders", getDocs(query(collection(admin, "orders"), where("status", "==", "pending"))), true);
await check("admin approves", updateDoc(doc(admin, "orders/o1"), { status: "done", chips: 100 }), true);

console.log(results.join("\n"));
console.log(results.filter((r) => r.startsWith("FAIL")).length + " failed of " + results.length);
await env.cleanup();
process.exit(0);
