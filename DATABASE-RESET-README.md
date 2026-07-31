# How to Reset Kavala Database

## Quick Start

Run this command to clear all data (except admin):
```bash
node clear-db.mjs
```

## What Gets Deleted
- ❌ All user profiles (buyers, sellers, volunteers)
- ❌ All products
- ❌ All orders
- ❌ All reviews
- ❌ All earnings
- ❌ All withdrawals

## What's Preserved
- ✅ Admin account (phone: **9999900000**)

## Prerequisites
1. Make sure your `.env` file exists with Firebase credentials
2. Node.js installed

## Admin Login
After reset, you can login with:
- **Phone**: 9999900000
- **Role**: Admin (automatic)

## When to Use This
- Starting fresh for testing
- Clearing test data
- Resetting after major changes
- When you want a clean slate

## Warning
⚠️ **This action cannot be undone!** All data will be permanently deleted from Firebase.

## Alternative: Clear from Firebase Console
You can also manually delete collections from the Firebase Console:
1. Go to Firebase Console → Firestore Database
2. Select collections one by one
3. Delete documents (except admin profile in profiles collection)
