// usage: UPLOADER_PW_FILE=<file> node setmp.mjs <new MP price> <item id>...
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, doc, updateDoc, getDoc } from "firebase/firestore";
import fs from "fs";
const [mp, ...ids] = process.argv.slice(2);
const app = initializeApp({ apiKey: "AIzaSyCgqbJq4RlwQNn47Hnr860b-_qyM6KgM8M", authDomain: "imperialclub-53433.firebaseapp.com", projectId: "imperialclub-53433" });
await signInWithEmailAndPassword(getAuth(app), "shop-uploader2@imperialclub.app", fs.readFileSync(process.env.UPLOADER_PW_FILE, "utf8").trim());
const db = getFirestore(app);
for (const id of ids) { await updateDoc(doc(db, "items", id), { mp: Math.trunc(+mp) }); const d = (await getDoc(doc(db, "items", id))).data(); console.log(id, d.title, d.price + " CC", d.mp + " MP"); }
process.exit(0);
