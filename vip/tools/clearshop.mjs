// deletes every shop item (and its full picture / video) with the uploader login
import { initializeApp } from "firebase/app";
import { getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { getFirestore, collection, getDocs, doc, writeBatch } from "firebase/firestore";
import fs from "fs";
const app = initializeApp({ apiKey: "AIzaSyCgqbJq4RlwQNn47Hnr860b-_qyM6KgM8M", authDomain: "imperialclub-53433.firebaseapp.com", projectId: "imperialclub-53433" });
const pw = fs.readFileSync(new URL("../keys/uploader.pw", import.meta.url), "utf8").trim();
await signInWithEmailAndPassword(getAuth(app), "shop-uploader@imperialclub.app", pw);
const db = getFirestore(app), items = await getDocs(collection(db, "items"));
for (const it of items.docs) {
  const b = writeBatch(db);
  const full = await getDocs(collection(db, "items", it.id, "full"));
  full.docs.forEach((f) => b.delete(f.ref));
  b.delete(it.ref);
  await b.commit();
  console.log("deleted", it.id, it.data().title, "(" + full.size + " full)");
}
const left = await getDocs(collection(db, "items"));
console.log("items left:", left.size);
process.exit(0);
