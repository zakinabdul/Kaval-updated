# Kavala — UI Documentation

> A mobile-first PWA (max-width 430px) built with React + Tailwind CSS.
> Design language: warm off-white backgrounds (`#f5f0e8`), forest green primary (`#2d5a27`), cream borders (`#e0d8c8`), rounded-2xl cards, Inter typeface.

---

## Design System

| Token | Value | Usage |
|---|---|---|
| Background | `#f5f0e8` | All screens |
| Primary green | `#2d5a27` | Buttons, active states, accents |
| Dark text | `#2a2a1a` | Headings, primary labels |
| Muted text | `#5a5a4a` | Secondary labels, captions |
| Border | `#e0d8c8` | Card borders, dividers |
| Amber | `#c47c1a` | Volunteer CTA, pre-booking badges |
| Error red | `#dc2626` | Destructive actions, error toasts |
| Navy | `#1a4a8a` | Volunteer role accent |
| Font | Inter, sans-serif | Global |
| Border radius | `rounded-2xl` / `rounded-full` | Cards / buttons |
| Max width | `430px` | App container |

### Shared Components

- **Toast** — slides up from bottom center, green (success) or red (error), auto-dismisses in 3 s
- **Offline Banner** — red full-width bar fixed to top when `navigator.onLine` is false
- **Skeleton** — animated shimmer gradient used while data loads
- **OTP Input** — row of `N` large digit boxes, auto-focus, paste support
- **PWA Install Banner** — slides up from bottom: native prompt on Android, manual instructions on iOS

---

## Screen Map (Navigation Flow)

```
login
  └─► register          (new user — name + role selection)
        ├─► buyer-home  (role = BUYER)
        ├─► seller-dashboard (role = SELLER)
        └─► volunteer-registration (role = VOLUNTEER, brand new)
              └─► volunteer-review (form submitted, status = pending/rejected)
                    └─► volunteer-dashboard (status = approved)

login (admin phone 9999900000)
  └─► admin-panel

Session restore → same routing logic applied from localStorage
```

---

## 1. Login Screen (`login`)

**Purpose:** Phone number entry + OTP verification. Entry point for all users.

### Layout
- Full-screen centered column on `#f5f0e8`
- Logo image (96×96, rounded-2xl, shadow)
- "kavala." wordmark — 5xl bold forest green
- Tagline: "Your neighbourhood marketplace" — small muted text

### Step 1 — Phone entry
- White pill input row (h-52px): `+91` prefix | vertical divider | 10-digit numeric input
- "Get OTP" full-width green rounded-full button (h-48px)
- Disabled + opacity-60 while loading; shows "Sending…"

### Step 2 — OTP entry
- "OTP sent to +91 XXXXXXXXXX" text
- `OtpInput` component — 6 boxes (w-14, h-16, text-3xl, green border on focus)
- "OTP valid for 10 minutes" caption
- 60-second countdown, then "Resend OTP" underline link
- "← Change number" text button back to step 1

### Behaviour
- New user with no Firestore profile → navigated to `register`
- Existing user with a profile → routed to their role's home screen
- Admin phone (`9999900000`) → routed directly to `admin-panel`, no profile needed

---

## 2. Register / Onboarding Screen (`register`)

**Purpose:** Collects full name and role choice for first-time users.

### Layout
- Transparent header row: back arrow | "kavala." logo + wordmark | spacer
- Scrollable body

### Fields
1. **Full name** — white rounded-xl text input
2. **Role selection** — 3 option cards (full-width, white bg, green 2px border when selected):
   - 🛒 Buyer — "Browse and order fresh products from local sellers"
   - 🏪 Seller — "List your products and reach buyers within 20 km"
   - 🛵 Volunteer — "Deliver orders on your two-wheeler, earn community goodwill"
   - Selected card has a small green filled circle with white checkmark

3. **Seller-only extra section** (animates in when SELLER is chosen):
   - Section header: "🏪 Seller Shop Onboarding"
   - **Unique Shop Name** input with real-time uniqueness check badge (checking → available → taken)
   - **Shop Location / Neighborhood** text input (e.g. "West Fort, Thrissur")
   - **Product categories checklist** — 5 toggle rows (green border + checkmark when selected):
     - 🥦 Vegetables / Fruits
     - 🍲 Homecooked food
     - 🎂 Customised food (cakes, custom orders)
     - 🎨 Craft items
     - 📝 Stationary
   - **Order acceptance mode** — 2 option cards:
     - ⚡ Direct Order Acceptance (green border when selected)
     - ⏳ Pre-Booking Approval Mode (amber border when selected)

4. **"Join kavala"** full-width green rounded-full button
   - Shows "Getting Location…" while GPS is fetching
   - Disabled if shop name is taken

### Behaviour
- Requests GPS on submit; if denied, stores `0,0` and shows honest error toast (no fake Thrissur fallback)
- On success → `handleLogin` routes to correct screen based on chosen role

---

## 3. Buyer — Home (`buyer-home`)

**Purpose:** Browse nearby products and shops within 20 km.

### Sticky Header
- "kavala." wordmark (left)
- Location label: "Near you (20 km)" with MapPin icon — hidden if GPS unavailable
- Language toggle button (EN / മലയ)
- Search bar (rounded-full, `#f5f0e8` bg): searches product names, seller names, shop handles
  - Clear X button appears when query is non-empty
- **Products / Shops toggle** (rounded-full pill switcher):
  - `Nearby Products (N)` — product card grid
  - `🏪 Shops (N)` — shop card list

### Products View
- Category filter pill row (horizontal scroll, no scrollbar):
  - All, Vegetables & Fruits 🥦, Homecooked Food 🍱, Customised Food 🎂, Craft Items 🧶, Stationary ✏️
  - Active pill: green bg + white text; inactive: white bg + green text + green border
- Loading state: 2 `ProductCardSkeleton` shimmer placeholders
- Empty state: 🌾 illustration + "No products matching your search nearby"
- **ProductCard** (white rounded-2xl, green border):
  - Product image (h-40, object-cover) or 🛒 emoji fallback
  - "In Stock (N left)" green badge or "Out of Stock" red badge (absolute top-left)
  - Product name, bold green price, "Seller name · X.X km away"
  - "Add to Sanchi" full-width green button — disabled + opacity-40 if out of stock
  - "View Shop (Name) & Reviews" underline link below card

### Shops View
- Empty state: 🏪 illustration + "No shops found within 20 km"
- **Shop Card** (white rounded-2xl):
  - 🏪 icon avatar (48×48 green square)
  - Shop name (bold), owner name, location address
  - ⭐ average rating badge (amber)
  - "📍 X.X km away" · "📦 N items"
  - Order mode badge (⚡ Direct Orders green / ⏳ Pre-Booking amber)
  - "View Shop, Products & Reviews (N) →" full-width green button

### Shop Modal (bottom sheet, 92vh)
Triggered from product card link or shop card button.
- Drag handle bar
- Shop header: 🏪 icon, shop name, owner, distance
- Badges: star rating, order mode, location address
- **Products / Reviews & Ratings tab switcher** (rounded-full pill)
- **Products tab**: list of `ProductCard` components
- **Reviews tab**:
  - Write-a-review form: 5-star tap selector + comment textarea + "Submit Review ⭐" button
  - Reviews list: buyer name, star row, comment text, time-ago caption

### Volunteer CTA Banner
- Amber/sand rounded-2xl card below the product list
- "Got a two-wheeler? 🛵" heading
- "Join as Volunteer 🛵" amber button → navigates to `register`

### Bottom Navigation
Fixed 64px bar: Home | Sanchi (with cart badge) | Profile

---

## 4. Buyer — Sanchi / Cart (`sanchi`)

**Purpose:** View cart, adjust quantities, place order.

### Header
- Back arrow → `buyer-home`
- "My Sanchi" title
- Item count label

### Empty State
- 🧺 illustration
- "Your Sanchi is empty" + "Browse local sellers" button

### Cart Items
- "Items from [Seller Name]" section label
- Per item card (white rounded-2xl): product image thumbnail, name, unit price
- Quantity stepper: minus (muted bg) | count | plus (green bg)
- Items from different sellers not mixed (modal prompts to clear cart)

### Order Summary Card
- Subtotal, Delivery (Free), Total

### "Place Order · ₹N" Button
Opens confirm order bottom sheet:
- Item list with subtotal
- Delivery address textarea (required)
- "Confirm Order" green button → places order → navigates to `profile`

### Cart Cross-Seller Modal
When adding a product from a different seller:
- Bottom sheet: "Start a new cart?"
- "Clear cart and add" green button
- "Keep current cart" text button

### Bottom Navigation
Same as buyer-home (Sanchi tab active)

---

## 5. Buyer — Profile & Order Tracking (`profile`)

**Purpose:** View account info and track all placed orders.

### Header
- "My Profile" title

### Avatar Row
- Green circle with initials (64×64)
- Full name (bold), phone number
- Edit pencil icon button (top-right, currently decorative)

### My Orders Section
- Empty state: 🧺 + "No orders yet" + "Browse local sellers" button
- **OrderTrackCard** (white rounded-2xl) per order:
  - Order ID, seller name, time-ago
  - Status badge (color-coded by OrderStatus)
  - Item list summary
  - Total amount
  - For `ORDER_REQUESTED`: amber info box "Waiting for confirmation"
  - For `READY` / `OUT_FOR_DELIVERY`: purple OTP display box

### Sign Out
- Full-width muted border button

### Bottom Navigation
Profile tab active

---

## 6. Seller — Dashboard (`seller-dashboard`)

**Purpose:** Manage products and handle incoming orders.

### Header
- Green circle avatar with initials (56×56)
- Full name, 🏪 shop name (bold green), phone
- "Sign out" pill button (top-right)
- **Shop info card** (`#f5f0e8` bg):
  - Order Mode badge (⚡ Direct / ⏳ Pre-Booking)
  - Selected category pills
- **Stats row**: Total Products (green number) | Pending Orders (amber number)
- **Products / Orders tab switcher** (rounded-full pill)

### Products Tab
- "Add new product" dashed border button with + icon
- **SellerProductRow** (white rounded-2xl) per product:
  - Product image thumbnail (64×64)
  - Name, category label, price, stock count
  - "In Stock" (green) / "Out of Stock" (red) toggle pill button

### Orders Tab
- **Pre-Booking Requests** section (amber box, shown only when ORDER_REQUESTED orders exist):
  - Per order: Decline (red outline) + Accept Request (green) buttons
- Regular order list (status ≠ ORDER_REQUESTED):
  - **SellerOrderCard**: order ID, buyer name, time-ago, status badge, items, total
  - "Mark as Ready" purple button when status = ACCEPTED

### Add Product Bottom Sheet
- Product image placeholder (camera icon, dashed border)
- Product name input
- Price (₹) + Quantity Available — 2-column grid
- Category pill selector (5 options)
- Description textarea (optional)
- "In stock" toggle switch
- "List Product" green button

---

## 7. Volunteer — Registration Form (`volunteer-registration`)

**Purpose:** Collect documents and availability for brand-new volunteers before admin review.

### Header
- kavala. logo + wordmark (left)
- "Sign out" pill button (right)

### Body
- "Volunteer Verification" heading
- "Complete your registration to start delivering orders" subheading

### Form Fields
1. **Availability** — 2 option cards:
   - Full-time ⚡ (green 2px border when selected)
   - Part-time 🛵 (green 2px border when selected)
2. **Age confirmation checkbox** — "I confirm that I am 18+ and possess a valid driving license"
3. **Government ID Document** upload — dashed border drop zone, camera icon, shows filename + size after selection
4. **Driving License** upload — same style, file icon

### Submit
- "Submit Application" full-width green button — shows "Submitting Application…" while uploading
- On success → navigated to `volunteer-review`

---

## 8. Volunteer — Application Review Screen (`volunteer-review`)

**Purpose:** Shown while application is pending or after rejection.

### Pending State
- Animated green pulsing clock icon (64×64 circle)
- "Application Under Review" heading (green)
- Thank-you message with first name
- Summary card: Submitted Name | Availability | Status (amber "Pending Verification")
- "This page updates automatically upon review…" pulsing caption

### Rejected State
- Animated red alert triangle (bouncing)
- "Application Rejected" heading (dark)
- Rejection reason card (amber-bordered, italic quote)
- "Update Documents & Re-apply" green button — resets status in Firestore → returns to registration form

---

## 9. Volunteer — Dashboard (`volunteer-dashboard`)

**Purpose:** Accept and complete deliveries; track earnings.

### Header
- Navy circle avatar with initials (48×48)
- Full name, "Delivery Volunteer" label
- "Sign out" pill button

### Bottom Tab Bar (volunteer-specific)
- 🚚 Deliveries | 💰 Earnings

### Deliveries Tab

**Offline state (toggle off):**
- Go Active / Offline toggle button (full-width, green when active, muted when offline)
- SVG illustration of a delivery bike
- "You're offline — Tap to go active"

**Online state (toggle on):**
- Active Deliveries sub-section (if any accepted):
  - Card: order ID, seller name, OUT FOR DELIVERY badge, items, delivery address, "Confirm Delivery" button
- Nearby Pending Orders sub-section:
  - Per order card: order ID, "From: Seller (X.X km away)", PENDING badge, items, delivery address
  - "View Details" button → opens Order Detail bottom sheet

**Order Detail Bottom Sheet:**
- Pick up from (seller + distance)
- Items list with subtotal
- Deliver to address
- Buyer name
- "Accept This Delivery 🛵" full-width green button

**Active Delivery Screen** (replaces full screen):
- "Active Delivery" header with order ID
- OUT FOR DELIVERY badge + seller name + items + delivery address
- "Confirm Delivery" card with `OtpInput` (4 digits) — ask buyer for OTP
- Wrong OTP: red error text below input

**Celebration Screen** (after correct OTP):
- 🎉 bouncing emoji
- "Delivery Complete!" heading
- "+₹30 earned 🎯" message
- Auto-returns to dashboard after 3.5 s

### Earnings Tab

**Summary cards row (2-column):**
- Total Earned (₹, all time)
- Today (₹, current date)

**Available for Withdrawal card:**
- Balance amount
- Wallet icon
- "Withdraw" green button — enabled only when balance ≥ ₹1000
- Disabled state: "Minimum ₹1000 required" caption

**Withdraw Confirm Bottom Sheet:**
- Wallet icon
- "Confirm Withdrawal" heading
- Amount (capped at ₹1000)
- "Capped at ₹1000 per request (prototype phase)" caption
- Note: "processed within 2–3 business days"
- "Submit Withdrawal Request" green button
- "Cancel" text button

**Earnings History list:**
- Per entry: order ID, date + time, +₹30 green amount
- Empty state: 💰 "No earnings yet"

**Withdrawal Requests list** (shown only if any):
- Per entry: amount, date, status badge (requested = amber, approved = blue, paid = green)

---

## 10. Admin Panel (`admin-panel`)

**Access:** Phone number `9999900000` (or any number in `ADMIN_PHONES`). Routed directly on login — no role selection needed.

### Header
- "🔑 Kavala Admin Panel" title
- "Exit Admin" button → navigates back to `login`

### Tabs
- **Pending (N)** | **Approved (N)** | **Rejected (N)**
- Active tab: green bg, white text; inactive: transparent, muted

### Volunteer Application Cards (per tab)
Each card (white rounded-2xl) shows:
- Volunteer full name, phone number
- Status badge (amber = pending, green = approved, red = rejected)
- Application details grid: Availability | Age Confirmed (18+)
- Documents section:
  - Govt ID thumbnail (h-24, clickable to full-screen preview)
  - Driving License thumbnail (h-24, clickable to full-screen preview)
  - "Not Uploaded" placeholder if missing

**Pending tab actions:**
- "Reject Application" red outline button → opens Rejection Modal
- "Approve Volunteer" green button → updates Firestore `status = approved`

**Approved tab actions:**
- "Revoke & Reject Application" red outline button

**Rejected tab actions:**
- Rejection reason box (red bg, italic quote)
- "Override & Approve Volunteer" green button

### Document Preview Modal
- Full screen black overlay (80% opacity)
- Image centered, max 80vh
- X close button (top-right, white/translucent)

### Rejection Modal (bottom sheet)
- "Reject Application" heading
- Reason textarea (required)
- "Cancel" | "Confirm Reject" (red) button row

### Empty State
- Muted rounded card: "No applications in this category."

---

## 11. Global / Overlay Components

### Offline Banner
- Fixed to very top of screen
- Red background, white text: "No internet connection"
- Shown/hidden reactively via `navigator.onLine` events

### Toast Stack
- Fixed above bottom nav (bottom-20)
- Green for success, red for error
- Slides up on appear, auto-dismisses after 3 s
- Multiple toasts stack vertically

### PWA Install Banner (Android)
- Fixed bottom (above nav), slides up after 3 s
- Green card: kavala icon + "Install Kavala" text + "Install" white pill button + dismiss X

### PWA Install Banner (iOS)
- Same position, cream card
- "Tap Share ⎋ then Add to Home Screen" instruction text

### Clear Cart Modal (Buyer)
- Bottom sheet shown when buyer tries to add item from a different seller
- "Start a new cart?" heading
- "Clear cart and add" green button
- "Keep current cart" muted text button

---

## Screen Reference Table

| Screen key | Component | Who sees it |
|---|---|---|
| `login` | `LoginScreen` | Everyone (entry point) |
| `register` | `RegisterScreen` | New users only |
| `buyer-home` | `BuyerHome` | Buyers |
| `sanchi` | `SanchiScreen` | Buyers |
| `profile` | `ProfileScreen` | Buyers |
| `seller-dashboard` | `SellerDashboard` | Sellers |
| `volunteer-registration` | `VolunteerRegistrationForm` | New volunteers |
| `volunteer-review` | `VolunteerReviewScreen` | Pending / rejected volunteers |
| `volunteer-dashboard` | `VolunteerDashboard` | Approved volunteers |
| `admin-panel` | `AdminPanel` | Admin (phone whitelist) |
