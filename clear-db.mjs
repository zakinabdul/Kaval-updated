// ESM version - Script to reset Kavala database
// Run with: node clear-db.mjs

import { initializeApp } from 'firebase/app';
import { getFirestore, collection, getDocs, deleteDoc, doc } from 'firebase/firestore';

const firebaseConfig = {
  apiKey: process.env.VITE_FIREBASE_API_KEY || 'your_api_key',
  authDomain: process.env.VITE_FIREBASE_AUTH_DOMAIN || 'your_auth_domain',
  projectId: process.env.VITE_FIREBASE_PROJECT_ID || 'your_project_id',
  storageBucket: process.env.VITE_FIREBASE_STORAGE_BUCKET || 'your_storage_bucket',
  messagingSenderId: process.env.VITE_FIREBASE_MESSAGING_SENDER_ID || 'your_messaging_sender_id',
  appId: process.env.VITE_FIREBASE_APP_ID || 'your_app_id',
  measurementId: process.env.VITE_FIREBASE_MEASUREMENT_ID || 'your_measurement_id'
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);

const ADMIN_PHONES = ["9999900000"];

async function clearCollection(collectionName) {
  try {
    const snapshot = await getDocs(collection(db, collectionName));
    let deletedCount = 0;
    let skippedCount = 0;

    for (const docSnap of snapshot.docs) {
      const data = docSnap.data();
      
      // Skip admin profiles
      if (collectionName === 'profiles' && ADMIN_PHONES.includes(data.phone)) {
        console.log(`  ⏭️  Skipping admin profile: ${data.full_name || 'Admin'} (${data.phone})`);
        skippedCount++;
        continue;
      }
      
      await deleteDoc(doc(db, collectionName, docSnap.id));
      deletedCount++;
    }
    
    console.log(`✅ ${collectionName}: Deleted ${deletedCount} documents${skippedCount > 0 ? `, kept ${skippedCount} admin profiles` : ''}`);
  } catch (error) {
    console.log(`⚠️  ${collectionName}: ${error.message}`);
  }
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
    console.log('\n📋 ADMIN LOGIN CREDENTIALS:');
    console.log('   Phone: 9999900000');
    console.log('   This admin account has been preserved.\n');
  } catch (error) {
    console.error('❌ Error resetting database:', error);
    process.exit(1);
  }
  
  process.exit(0);
}

console.log('\n🚀 Kavala Database Reset Tool\n');
resetDatabase();
