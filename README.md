# kavala.

> Fresh. Local. Nadan.

A zero-commission hyperlocal marketplace PWA connecting rural Kerala farmers, home sellers, buyers, and delivery volunteers — built for the community, by the community.

---

## What is kavala?

kavala (കവല — meaning *junction* or *crossroads* in Malayalam) is a mobile-first Progressive Web App that lets local sellers list their products, buyers discover and order from sellers within 20km, and volunteers earn by delivering goods in their neighbourhood.

No middlemen. No commission. 100% of every rupee goes directly to the seller.

---

## Features

**For Buyers**
- Browse products from nearby sellers filtered by location (20km radius)
- Category filters: Farm Fresh, Palaharangal, Local Kada, Handcrafted
- Add to Sanchi (cart) and place orders with a single tap
- Track order status in real time
- Receive a 4-digit OTP to verify delivery

**For Sellers**
- List products with photo, price, and category
- Toggle stock availability instantly from the dashboard
- Receive order notifications via Telegram
- Accept or decline orders by replying to the bot
- Mark orders as ready for pickup

**For Volunteers**
- Go active/offline with one tap
- See nearby orders ready for pickup (within 20km)
- Accept deliveries and confirm completion via buyer OTP
- Receive Telegram notifications for new pickup requests

---

## Tech Stack

| Layer | Choice |
|---|---|
| Framework | Next.js 14 (App Router) |
| Language | TypeScript |
| Styling | Tailwind CSS + shadcn/ui |
| Database | SQLite (prototype) / Supabase PostgreSQL (production) |
| Auth | Custom phone + OTP (hardcoded `123456` for prototype) |
| Notifications | Telegram Bot API |
| Deployment | Vercel |

---

## Getting Started

```bash
# Clone the repo
git clone https://github.com/yourusername/kavala.git
cd kavala

# Install dependencies
npm install

# Set up environment variables
cp .env.example .env.local
# Fill in your values (see below)

# Run the dev server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) on your phone or browser.

---

## Environment Variables

```env
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
SUPABASE_SERVICE_ROLE_KEY=
TELEGRAM_BOT_TOKEN=
NEXT_PUBLIC_APP_URL=http://localhost:3000
```

> For the prototype, the database is SQLite — only `TELEGRAM_BOT_TOKEN` and `NEXT_PUBLIC_APP_URL` are strictly required to run locally.

---

## Demo Credentials

Since this is a prototype, OTP is hardcoded:

| Field | Value |
|---|---|
| Any phone number | works |
| OTP | `123456` |

Three roles to test: **Buyer**, **Seller**, **Volunteer** — each gets a different dashboard on login.

---

## Project Structure

```
kavala/
├── app/
│   ├── (auth)/          # Login + Register
│   ├── (buyer)/         # Homepage, Cart (Sanchi), Profile
│   ├── (seller)/        # Seller dashboard, Add product
│   ├── (volunteer)/     # Volunteer dashboard
│   └── api/             # Orders, Telegram webhook, Auth
├── components/          # Reusable UI by role
├── lib/                 # Supabase client, Telegram helper, OTP, distance utils
├── hooks/               # useAuth, useCart, useGeolocation
└── types/               # Shared TypeScript types
```

---

## Design System

| Token | Value |
|---|---|
| Primary green | `#2d5a27` |
| Amber | `#c47c1a` |
| Page background | `#f5f0e8` (cream) |
| Font | Inter |
| Min tap target | 48px |

Mobile-first. 



---

*Built with ❤️ for Kerala's local economy.*
