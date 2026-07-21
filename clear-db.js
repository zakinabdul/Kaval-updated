import { initializeApp } from "firebase/app";
import { getFirestore, collection, getDocs, deleteDoc, doc } from "firebase/firestore";
import fs from "fs";
import path from "path";

// Read .env manually
const envPath = path.resolve(process.cwd(), ".env");
if (fs.existsSync(envPath)) {
  const envContent = fs.readFileSync(envPath, "utf-8");
  envContent.split("\n").forEach((line) => {
    const parts = line.trim().split("=");
    if (parts.length >= 2) {
      const key = parts[0].trim();
      const val = parts.slice(1).join("=").trim();
      process.env[key] = val;
    }
  });
}

const firebaseConfig = {
  apiKey: process.env.VITE_FIREBASE_API_KEY,
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.VITE_FIREBASE_APP_ID,
  measurementId: process.env.VITE_FIREBASE_MEASUREMENT_ID
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

async function clearCollection(collName) {
  console.log(`Clearing Firestore collection: ${collName}...`);
  const snapshot = await getDocs(collection(db, collName));
  let count = 0;
  for (const document of snapshot.docs) {
    await deleteDoc(doc(db, collName, document.id));
    count++;
  }
  console.log(`Deleted ${count} documents from ${collName}.`);
}

async function main() {
  await clearCollection("products");
  await clearCollection("orders");
  await clearCollection("profiles");
  console.log("SUCCESS: All Firebase Firestore database collections cleared!");
  process.exit(0);
}

main().catch((err) => {
  console.error("Error clearing database:", err);
  process.exit(1);
});
