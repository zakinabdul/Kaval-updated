// Script to reset Kavala database - clears all data except admin profiles
// Run with: node reset-database.js

import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, deleteDoc, doc } from 'firebase/firestore';
import * as dotenv from 'dotenv';

// Load environment variables
dotenv.config();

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

const ADMIN_PHONES = ["9999900000"];

async function clearCollection(collectionName) {
  const snapshot = await getDocs(collection(db, collectionName));
  let deletedCount = 0;
  let skippedCount = 0;

  for (const docSnap of snapshot.docs) {
    const data = docSnap.data();
    
    // Skip admin profiles
    if (collectionName === 'profiles' && ADMIN_PHONES.includes(data.phone)) {
      console.log(`  ⏭️  Skipping admin profile: ${data.full_name} (${data.phone})`);
      skippedCount++;
      continue;
    }
    
    await deleteDoc(doc(db, collectionName, docSnap.id));
    deletedCount++;
  }
  
  console.log(`✅ ${collectionName}: Deleted ${deletedCount} documents${skippedCount > 0 ? `, kept ${skippedCount} admin profiles` : ''}`);
}

async function resetDatabase() {
  console.log('🔄 Starting database reset...\n');
  console.log('⚠️  This will delete all data except admin profiles!\n');
  
  try {
    await clearCollection('profiles');
    await clearCollection('products');
    await clearCollection('orders');
    await clearCollection('reviews');
    await clearCollection('earnings');
    await clearCollection('withdrawals');
    
    console.log('\n✅ Database reset complete!');
    console.log('📋 Admin accounts preserved (phone: 9999900000)');
    console.log('🔐 Admin can log in with phone number: 9999900000\n');
  } catch (error) {
    console.error('❌ Error resetting database:', error);
    process.exit(1);
  }
  
  process.exit(0);
}

resetDatabase();
