// usage: node upload.mjs <title> <price> <full file> <preview jpg> [desc]
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, doc, collection, writeBatch, serverTimestamp } from "firebase/firestore";
import fs from "fs";
const [title, price, full, prev, desc = ""] = process.argv.slice(2);
const app = initializeApp({ apiKey: "AIzaSyCgqbJq4RlwQNn47Hnr860b-_qyM6KgM8M", authDomain: "imperialclub-53433.firebaseapp.com", projectId: "imperialclub-53433" });
await signInWithEmailAndPassword(getAuth(app), "shop-uploader@imperialclub.app", fs.readFileSync(process.argv[1].replace(/rt\/upload\.mjs$/, "keys/uploader.pw"), "utf8").trim());
const db = getFirestore(app), isVideo = /\.(mp4|mov)$/i.test(full);
const data = "data:" + (isVideo ? "video/mp4" : "image/jpeg") + ";base64," + fs.readFileSync(full).toString("base64");
const thumb = "data:image/jpeg;base64," + fs.readFileSync(prev).toString("base64");
if (data.length > 1000000) throw new Error("too big: " + data.length);
const ref = doc(collection(db, "items")), b = writeBatch(db);
b.set(ref, { title, desc, price: Math.trunc(+price), thumb, kind: isVideo ? "video" : "image", active: true, created: serverTimestamp() });
b.set(doc(db, "items", ref.id, "full", "main"), isVideo ? { video: data } : { img: data });
await b.commit();
console.log("uploaded", ref.id, title, price, isVideo ? "video" : "image", Math.round(data.length / 1024) + "KB");
process.exit(0);
