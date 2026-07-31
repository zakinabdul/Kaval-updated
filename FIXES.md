# Kavala Bug Fixes - Location & Database Reset

## Issues Fixed

### 1. ✅ Sellers Not Showing to Buyers
**Problem**: Sellers weren't appearing to buyers even when nearby.

**Root Cause**: When users don't allow location access or GPS fails, they get fallback coordinates (0, 0) which puts them in the Atlantic Ocean. The 20km radius check correctly filters by distance, but users at (0, 0) are ~11,000 km away from actual locations in India.

**Solution**: 
- Buyers and Volunteers now **must** allow location access for the app to work properly
- The location capture has been enhanced with better error handling
- **Sellers must set precise location during onboarding** (new GPS + manual coordinate feature)
- Clear error messages guide users to enable location access

**How to verify it works:**
1. Register as a seller with GPS location enabled
2. Register as a buyer with GPS location enabled  
3. Make sure both are within 20km of each other
4. Buyer should now see the seller's products and shop

---

### 2. ✅ "Near You" Generic Label → Actual Place Names
**Problem**: The header showed generic "Near you (20 km)" instead of actual place name.

**Solution**: 
- Added reverse geocoding using OpenStreetMap Nominatim API
- Fetches actual place name based on buyer's GPS coordinates
- Shows neighborhood/suburb/city name (e.g., "West Fort, Thrissur (20 km)")
- Falls back to "Near you (20 km)" if geocoding fails
- Shows nothing if location is unavailable

**Display Priority:**
1. Neighbourhood name (most specific)
2. Suburb
3. City/Town/Village
4. County
5. Fallback: "Your Area"

---

### 3. ✅ Database Reset Script
**Created**: `clear-db.mjs` - Node.js script to reset all data

**What it does:**
- Deletes ALL profiles (except admin)
- Deletes ALL products
- Deletes ALL orders
- Deletes ALL reviews
- Deletes ALL earnings
- Deletes ALL withdrawals
- **Preserves admin account (phone: 9999900000)**

**How to run:**
```bash
# Make sure you have your .env file with Firebase credentials
node clear-db.mjs
```

**Output:**
```
🔄 Starting database reset...
⚠️  This will delete all data except admin profiles!

  ⏭️  Skipping admin profile: Admin (9999900000)
✅ profiles: Deleted 15 documents, kept 1 admin profiles
✅ products: Deleted 23 documents
✅ orders: Deleted 8 documents
✅ reviews: Deleted 4 documents
✅ earnings: Deleted 12 documents
✅ withdrawals: Deleted 2 documents

✅ Database reset complete!

📋 ADMIN LOGIN CREDENTIALS:
   Phone: 9999900000
   This admin account has been preserved.
```

---

## Admin Credentials
**Phone Number**: `9999900000`

This number is hardcoded in the app at line 184 of `src/app/App.tsx`:
```typescript
const ADMIN_PHONES: string[] = ["9999900000"];
```

When this phone number logs in, they are automatically redirected to the admin panel instead of buyer/seller/volunteer flows.

---

## Technical Details

### Location Filtering Logic
The haversine formula calculates distance between two GPS points:
```typescript
function haversine(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371; // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
```

Products/Sellers are filtered:
```typescript
const visibleProducts = products.filter((p) => {
  const d = haversine(uLat, uLng, p.latitude, p.longitude);
  return d <= 20; // 20km radius
});
```

### Fallback Coordinates
```typescript
const FALLBACK_LAT = 0;  // Atlantic Ocean
const FALLBACK_LNG = 0;  // Atlantic Ocean
```
These ensure users without location never see products they shouldn't.

---

## Testing Instructions

### Test Seller Visibility
1. **Reset database**: `node clear-db.mjs`
2. **Create Seller Account**:
   - Use phone other than 9999900000
   - Choose "Seller" role
   - Click "Use Current Location" and allow GPS access
   - Or manually enter coordinates (e.g., Thrissur: 10.5276, 76.2144)
   - Set UPI ID, shop name, categories
   - Complete registration
3. **Add a product**:
   - Click "Add new product"
   - Upload image
   - Fill details and save
4. **Create Buyer Account**:
   - Logout, use different phone
   - Choose "Buyer" role  
   - Allow GPS access (or use coordinates near seller)
   - Complete registration
5. **Verify**:
   - Buyer should see seller's products
   - Location label should show actual place name
   - Click shop name to see full shop details

### Test Admin Panel
1. Login with phone: `9999900000`
2. Should redirect to admin panel automatically
3. Can approve/reject volunteer applications

---

## Files Modified
- `src/app/App.tsx` - Added reverse geocoding for place names, enhanced location display
- `clear-db.mjs` - New database reset script (ESM format)
- `reset-database.js` - New database reset script (CommonJS format)
- `FIXES.md` - This documentation

---

## Important Notes

⚠️ **Location is Critical**: The app fundamentally relies on GPS coordinates. Without accurate locations:
- Sellers won't appear to buyers
- Distance calculations will be wrong
- Delivery volunteers won't see nearby orders

✅ **Always test with real coordinates**: Use actual GPS or manually enter coordinates of real places in India for realistic testing.

🔄 **Reset Often During Development**: Use `clear-db.mjs` to start fresh when testing registration flows.
