// v2.8.0: claims the nicknames players already had (see names.js). Run by the deploy workflow; safe to run again.
const { initializeApp } = require("firebase-admin/app");
const { getFirestore } = require("firebase-admin/firestore");
initializeApp({ projectId: "imperialclub-53433" });
require("./names.js")(getFirestore()).backfill()
  .then((n) => console.log("nickname claims:", JSON.stringify(n)))
  .catch((e) => { console.error("nickname backfill failed:", e.message || e); process.exit(1); });
