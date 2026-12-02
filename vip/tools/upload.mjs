// usage: UPLOADER_PW_FILE=<file with the password> node upload.mjs <title> <CC price or 0> <MP price or 0> <full file> <preview jpg> [desc]
// signs in as the shop's upload-only account (shop-uploader2@imperialclub.app); it may only add / change shop items
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, doc, collection, writeBatch, serverTimestamp } from "firebase/firestore";
import fs from "fs";
const [title, price, mp, full, prev, desc = ""] = process.argv.slice(2);
const app = initializeApp({ apiKey: "AIzaSyCgqbJq4RlwQNn47Hnr860b-_qyM6KgM8M", authDomain: "imperialclub-53433.firebaseapp.com", projectId: "imperialclub-53433" });
await signInWithEmailAndPassword(getAuth(app), "shop-uploader2@imperialclub.app", fs.readFileSync(process.env.UPLOADER_PW_FILE, "utf8").trim());
const db = getFirestore(app), isVideo = /\.(mp4|mov)$/i.test(full);
const data = "data:" + (isVideo ? "video/mp4" : "image/jpeg") + ";base64," + fs.readFileSync(full).toString("base64");
const thumb = "data:image/jpeg;base64," + fs.readFileSync(prev).toString("base64");
if (data.length > 1000000) throw new Error("too big: " + data.length);
const ref = doc(collection(db, "items")), b = writeBatch(db);
const cc = Math.trunc(+price) || 0, mpv = Math.trunc(+mp) || 0;
if (!cc && !mpv) throw new Error("need a CC or an MP price");
b.set(ref, { title, desc, ...(cc > 0 ? { price: cc } : {}), ...(mpv > 0 ? { mp: mpv } : {}), thumb, kind: isVideo ? "video" : "image", active: true, created: serverTimestamp() });
b.set(doc(db, "items", ref.id, "full", "main"), isVideo ? { video: data } : { img: data });
await b.commit();
console.log("uploaded", ref.id, title, cc + " CC", mpv + " MP", isVideo ? "video" : "image", Math.round(data.length / 1024) + "KB");
process.exit(0);
