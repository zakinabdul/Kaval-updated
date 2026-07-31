import { useState, useEffect, useRef, useCallback } from "react";
import {
  ShoppingBag, Home, User, MapPin, Plus, Minus, X, Check,
  ArrowLeft, Camera, Edit3, Package, Truck, Bell,
  Clock, FileText, CheckCircle2, AlertTriangle, ShieldCheck, LogOut,
  Wallet, TrendingUp,
  Search, Star, Store, MessageSquare,
} from "lucide-react";
import logo from "../assets/logo.jpg";
import { auth, db } from "../firebase";
import {
  signInAnonymously,
  onAuthStateChanged,
  signOut
} from "firebase/auth";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  onSnapshot,
  addDoc,
  query,
  where,
  getDocs,
} from "firebase/firestore";

// Firebase Storage removed — images are now uploaded via Cloudinary

// ─── Types ────────────────────────────────────────────────────────────────────

type Screen =
  | "login" | "register"
  | "buyer-home" | "sanchi" | "profile"
  | "seller-dashboard"
  | "volunteer-dashboard"
  | "volunteer-review"
  | "volunteer-registration"
  | "admin-panel"
  | "admin-login";

type Role = "BUYER" | "SELLER" | "VOLUNTEER" | "ADMIN";
type OrderStatus =
  | "ORDER_REQUESTED"
  | "PENDING"
  | "ACCEPTED"
  | "READY"
  | "OUT_FOR_DELIVERY"
  | "COMPLETED"
  | "CANCELLED";
export type ProductCategory =
  | "VEGETABLES_FRUITS"
  | "HOMECOOKED_FOOD"
  | "CUSTOMISED_FOOD"
  | "CRAFT_ITEMS"
  | "STATIONARY";
type FilterCategory = "ALL" | ProductCategory;

export type SellerCategory =
  | "VEGETABLES_FRUITS"
  | "HOMECOOKED_FOOD"
  | "CUSTOMISED_FOOD"
  | "CRAFT_ITEMS"
  | "STATIONARY";

export type OrderAcceptanceMode = "DIRECT" | "PREBOOK";
type CheckoutAddressMode = "default" | "new" | "current";

interface Profile {
  id: string;
  phone: string;
  full_name: string;
  role: Role;
  is_active?: boolean;
  latitude?: number;
  longitude?: number;
  shop_name?: string;
  location_address?: string;
  seller_categories?: SellerCategory[];
  order_acceptance_mode?: OrderAcceptanceMode;
  upi_id?: string; // Seller UPI ID for payment collection
  default_delivery_address?: string; // Buyer default delivery address
  // Volunteer fields:
  status?: "pending" | "approved" | "rejected" | null;
  availability?: "full_time" | "part_time";
  ageConfirmed?: boolean;
  idDocUrl?: string;
  licenseDocUrl?: string;
  rejectionReason?: string | null;
  submittedAt?: string;
  volunteer_upi_id?: string; // Volunteer UPI ID for earnings withdrawal
}

interface ShopReview {
  id: string;
  seller_id: string;
  buyer_id: string;
  buyer_name: string;
  rating: number;
  comment: string;
  created_at: string;
}

interface Product {
  id: string;
  seller_id: string;
  seller_name: string;
  name: string;
  description?: string;
  price: number;
  category: ProductCategory;
  image_url?: string;
  is_in_stock: boolean;
  stock_quantity: number;
  latitude: number;
  longitude: number;
}

interface CartItem {
  productId: string;
  productName: string;
  sellerId: string;
  sellerName: string;
  quantity: number;
  unitPrice: number;
  imageUrl?: string;
}

interface OrderItem {
  product_id?: string;
  product_name: string;
  quantity: number;
  unit_price: number;
}

interface Order {
  id: string;
  buyer_id: string;
  seller_id: string;
  seller_name: string;
  buyer_name: string;
  buyer_phone: string;
  buyer_lat?: number;
  buyer_lng?: number;
  status: OrderStatus;
  total_amount: number;
  delivery_fee: number;
  delivery_address?: string;
  otp?: string;
  created_at: string;
  items: OrderItem[];
  seller_lat?: number;
  seller_lng?: number;
}

interface Earning {
  id: string;
  volunteer_id: string;
  order_id: string;
  amount: number;
  earned_at: string; // ISO string
}

interface Withdrawal {
  id: string;
  volunteer_id: string;
  amount: number;
  status: "requested" | "approved" | "paid";
  requested_at: string; // ISO string
}

// ─── Location fallback ────────────────────────────────────────────────────────
// Used only when a user's GPS coordinates are unavailable.
// Lat/lng of 0,0 is the middle of the Atlantic Ocean — guaranteed to be
// outside any real 20 km radius, so unlocated users never see wrong results.
const FALLBACK_LAT = 0;
const FALLBACK_LNG = 0;
// ─── Demo data ────────────────────────────────────────────────────────────────

const DEMO_LAT = 10.5276;
const DEMO_LNG = 76.2144;

const DEMO_PROFILES: Record<string, Profile> = {};

// ─── Admin credentials ────────────────────────────────────────────────────────
// Any phone number listed here is treated as an admin account.
// When these numbers log in they are routed directly to the admin panel.
// For demo/testing the number is 9999900000.
const ADMIN_PHONES: string[] = ["9999900000"];

const INIT_PRODUCTS: Product[] = [];

const INIT_ORDERS: Order[] = [];

// ─── Earnings ─────────────────────────────────────────────────────────────────
// Flat rate paid to a volunteer per completed delivery. Change this one
// constant to adjust the amount across the entire app.
const DELIVERY_EARNING = 20; // ₹

// Note: The delivery fee charged to buyers is calculated dynamically using calculateDeliveryFee()
// DELIVERY_EARNING is the volunteer's commission per delivery (fixed rate)

// ─── Utils ────────────────────────────────────────────────────────────────────

function haversine(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const buildGoogleMapsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps?q=${lat},${lng}`;

const buildGoogleDirectionsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

const buildMiniMapEmbedUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps?q=${lat},${lng}&z=15&output=embed`;

/**
 * Calculates the dynamic delivery fee based on distance.
 * @param distanceInKm - The calculated distance between buyer and seller.
 * @returns The final delivery fee in INR.
 */
function calculateDeliveryFee(distanceInKm: number): number {
  // 1. Define pricing rules
  const BASE_FEE = 20;       // Minimum charge in ₹
  const BASE_DISTANCE = 2;   // Distance covered by the base fee (in km)
  const PER_KM_RATE = 10;    // Charge per extra km in ₹
  const MAX_LIMIT_FEE = 80;  // Maximum delivery fee cap in ₹

  // 2. Handle edge cases (e.g., if distance is invalid or extremely close)
  if (!distanceInKm || distanceInKm <= 0) {
    return BASE_FEE;
  }

  // 3. If within base distance, return the flat base fee
  if (distanceInKm <= BASE_DISTANCE) {
    return BASE_FEE;
  }

  // 4. Calculate extra distance and additional cost
  const extraDistance = distanceInKm - BASE_DISTANCE;
  const additionalCost = extraDistance * PER_KM_RATE;
  
  // 5. Calculate total and round up to the nearest whole rupee for simplicity
  let totalFee = Math.ceil(BASE_FEE + additionalCost);

  // 6. Enforce the maximum cap rule
  if (totalFee > MAX_LIMIT_FEE) {
    totalFee = MAX_LIMIT_FEE;
  }

  return totalFee;
}

async function checkShopNameAvailable(
  shopName: string,
  currentUserId?: string
): Promise<boolean> {
  const clean = shopName.trim().toLowerCase();
  if (!clean) return false;

  for (const p of Object.values(DEMO_PROFILES)) {
    if (p.shop_name && p.shop_name.trim().toLowerCase() === clean && p.id !== currentUserId) {
      return false;
    }
  }

  try {
    const snap = await getDocs(collection(db, "profiles"));
    let available = true;
    snap.forEach((d) => {
      const p = d.data() as Profile;
      if (p.id !== currentUserId && p.shop_name && p.shop_name.trim().toLowerCase() === clean) {
        available = false;
      }
    });
    return available;
  } catch (err) {
    console.warn("Error checking shop name uniqueness via Firebase:", err);
    return true;
  }
}

async function deductProductStock(items: OrderItem[]) {
  for (const item of items) {
    if (!item.product_id) continue;
    try {
      const pRef = doc(db, "products", item.product_id);
      const snap = await getDoc(pRef);
      if (snap.exists()) {
        const pData = snap.data() as Product;
        const currentQty = pData.stock_quantity ?? (pData.is_in_stock ? 10 : 0);
        const newQty = Math.max(0, currentQty - item.quantity);
        await updateDoc(pRef, {
          stock_quantity: newQty,
          is_in_stock: newQty > 0,
        });
      }
    } catch (err) {
      console.error(`Failed to deduct stock for product ${item.product_id}:`, err);
    }
  }
}

function timeAgo(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function initials(name: string) {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

const CAT_LABELS: Record<FilterCategory, string> = {
  ALL: "All",
  VEGETABLES_FRUITS: "Vegetables & Fruits 🥦",
  HOMECOOKED_FOOD: "Homecooked Food 🍱",
  CUSTOMISED_FOOD: "Customised Food 🎂",
  CRAFT_ITEMS: "Craft Items 🧶",
  STATIONARY: "Stationary ✏️",
};

export const SELLER_CATEGORY_CONFIG: Record<SellerCategory, { label: string; emoji: string }> = {
  VEGETABLES_FRUITS: { label: "Vegetables / Fruits", emoji: "🥦" },
  HOMECOOKED_FOOD: { label: "Homecooked food", emoji: "🍲" },
  CUSTOMISED_FOOD: { label: "Customised food (cakes, custom orders)", emoji: "🎂" },
  CRAFT_ITEMS: { label: "Craft items", emoji: "🎨" },
  STATIONARY: { label: "Stationary", emoji: "📝" },
};

// ─── Theme palette (mirrors KavalaHyperlocalMarketplaceUI-main) ───────────────
const G = {
  primary: "#1E4D2B",
  light: "#2D6A3F",
  surface: "#EEF4F0",
  muted: "#C8DDD0",
  pale: "#F5F2EC",
  border: "rgba(30,77,43,0.10)",
};
const A = {
  primary: "#D97706",
  light: "#FEF3C7",
  dark: "#B45309",
};

const STATUS_COLORS: Record<OrderStatus, string> = {
  ORDER_REQUESTED: "bg-amber-100 text-amber-800 border-amber-300 font-bold",
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  ACCEPTED: "bg-blue-50 text-blue-700 border-blue-200",
  READY: "bg-purple-50 text-purple-700 border-purple-200",
  OUT_FOR_DELIVERY: "bg-orange-50 text-orange-700 border-orange-200",
  COMPLETED: "bg-green-50 text-[#1E4D2B] border-green-200",
  CANCELLED: "bg-gray-50 text-gray-500 border-gray-200",
};

const STATUS_LABELS: Record<OrderStatus, string> = {
  ORDER_REQUESTED: "Order Requested - Waiting for confirmation ⏳",
  PENDING: "Pending",
  ACCEPTED: "Accepted",
  READY: "Ready",
  OUT_FOR_DELIVERY: "Out for Delivery",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

// ─── Shared primitives ────────────────────────────────────────────────────────

function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      className={`rounded-2xl animate-pulse ${className}`}
      style={{ background: `linear-gradient(90deg, ${G.muted} 0%, ${G.surface} 50%, ${G.muted} 100%)` }}
    />
  );
}

function Toast({ message, type }: { message: string; type: "success" | "error" }) {
  return (
    <div
      className="px-5 py-3 rounded-2xl text-white text-sm font-semibold shadow-lg"
      style={{
        background: type === "success" ? G.primary : "#DC2626",
        boxShadow: type === "success" ? "0 8px 24px rgba(30,77,43,0.30)" : "0 8px 24px rgba(220,38,38,0.30)",
        animation: "slideUp 0.25s ease-out",
      }}
    >
      {message}
    </div>
  );
}

function OfflineBanner() {
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const on = () => setOffline(true);
    const off = () => setOffline(false);
    window.addEventListener("offline", on);
    window.addEventListener("online", off);
    return () => {
      window.removeEventListener("offline", on);
      window.removeEventListener("online", off);
    };
  }, []);
  if (!offline) return null;
  return (
    <div className="fixed top-0 inset-x-0 bg-[#dc2626] text-white text-xs font-semibold py-2 text-center z-[100]">
      No internet connection
    </div>
  );
}

// ─── PWA Install Prompt ───────────────────────────────────────────────────────
// Shows a native-feeling "Add to home screen" banner when the browser fires
// the beforeinstallprompt event (Android Chrome / Samsung Internet).
// iOS users are prompted via a small instructional tooltip instead.

function InstallPromptBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<Event | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [showIosTip, setShowIosTip] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Don't show if already running as installed PWA
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true;
    if (isStandalone) return;

    // Android / Chrome — capture the native prompt event
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
      // Small delay so the banner doesn't pop up immediately on load
      setTimeout(() => setVisible(true), 3000);
    };
    window.addEventListener("beforeinstallprompt", handler);

    // iOS Safari — no beforeinstallprompt, show manual tip instead
    const isIos =
      /iphone|ipad|ipod/i.test(navigator.userAgent) &&
      !(window.navigator as any).standalone;
    if (isIos) {
      setTimeout(() => setShowIosTip(true), 4000);
    }

    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    (deferredPrompt as any).prompt();
    const { outcome } = await (deferredPrompt as any).userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
      setVisible(false);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    setVisible(false);
    setShowIosTip(false);
  };

  // Android install banner
  if (visible && deferredPrompt && !dismissed) {
    return (
      <div
        className="fixed bottom-20 inset-x-3 z-[90] rounded-3xl shadow-2xl overflow-hidden"
        style={{ animation: "slideUp 0.3s ease-out", boxShadow: "0 16px 48px rgba(30,77,43,0.24)" }}
      >
        <div className="px-4 py-3 flex items-center gap-3" style={{ background: G.primary }}>
          <img
            src="/icons/icon-192.png"
            alt="Kavala"
            className="w-10 h-10 rounded-xl flex-shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm text-white leading-tight" style={{ fontFamily: "Outfit, sans-serif" }}>Install Kavala</p>
            <p className="text-[11px] text-white/75 leading-tight mt-0.5">
              Add to home screen for the best experience
            </p>
          </div>
          <button
            onClick={handleInstall}
            className="flex-shrink-0 text-xs font-bold px-3 py-1.5 rounded-full"
            style={{ background: "#fff", color: G.primary }}
          >
            Install
          </button>
          <button onClick={handleDismiss} className="flex-shrink-0 text-white/60 pl-1">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
    );
  }

  // iOS tip banner
  if (showIosTip && !dismissed) {
    return (
      <div
        className="fixed bottom-20 inset-x-3 z-[90] rounded-3xl shadow-2xl overflow-hidden"
        style={{ animation: "slideUp 0.3s ease-out" }}
      >
        <div className="px-4 py-3 flex items-start gap-3" style={{ background: G.pale, border: `1px solid ${G.border}` }}>
          <img
            src="/icons/icon-192.png"
            alt="Kavala"
            className="w-10 h-10 rounded-xl flex-shrink-0 mt-0.5"
          />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm leading-tight" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Install Kavala</p>
            <p className="text-[11px] leading-snug mt-1" style={{ color: "#6B7280" }}>
              Tap <strong>Share</strong> <span aria-label="share icon">⎋</span> then{" "}
              <strong>"Add to Home Screen"</strong> for the full app experience.
            </p>
          </div>
          <button onClick={handleDismiss} className="flex-shrink-0 pl-1 mt-0.5" style={{ color: "#6B7280" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
    );
  }

  return null;
}

// ─── OTP Input ────────────────────────────────────────────────────────────────


function OtpInput({
  length,
  onComplete,
  resetKey = 0,
}: {
  length: number;
  onComplete: (otp: string) => void;
  resetKey?: number;
}) {
  const [vals, setVals] = useState<string[]>(Array(length).fill(""));
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    setVals(Array(length).fill(""));
    setTimeout(() => refs.current[0]?.focus(), 50);
  }, [resetKey, length]);

  const handleChange = (i: number, raw: string) => {
    const digit = raw.replace(/\D/g, "").slice(-1);
    const next = [...vals];
    next[i] = digit;
    setVals(next);
    if (digit && i < length - 1) refs.current[i + 1]?.focus();
    if (next.every((v) => v !== "")) onComplete(next.join(""));
  };

  const handleKeyDown = (i: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !vals[i] && i > 0) {
      refs.current[i - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const digits = e.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, length);
    const next = Array(length).fill("");
    digits.split("").forEach((c, idx) => {
      next[idx] = c;
    });
    setVals(next);
    const fi = Math.min(digits.length, length - 1);
    refs.current[fi]?.focus();
    if (digits.length === length) onComplete(digits);
  };

  return (
    <div className="flex gap-2 justify-center w-full px-2" onPaste={handlePaste}>
      {vals.map((v, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          value={v}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          maxLength={1}
          className="flex-1 min-w-0 aspect-square text-center text-2xl font-black outline-none transition-all rounded-2xl"
          style={{
            background: "#fff",
            color: G.primary,
            boxShadow: v
              ? `0 0 0 2.5px ${G.primary}, 0 4px 16px rgba(30,77,43,0.12)`
              : `0 2px 10px rgba(30,77,43,0.08)`,
            border: v ? "none" : `1.5px solid ${G.muted}`,
          }}
        />
      ))}
    </div>
  );
}

// ─── Bottom Nav ───────────────────────────────────────────────────────────────

function BottomNav({
  active,
  cartCount,
  navigate,
}: {
  active: "home" | "sanchi" | "profile";
  cartCount: number;
  navigate: (s: Screen) => void;
}) {
  const tabs = [
    { key: "home" as const, label: "Home", Icon: Home, screen: "buyer-home" as Screen },
    { key: "sanchi" as const, label: "Sanchi", Icon: ShoppingBag, screen: "sanchi" as Screen },
    { key: "profile" as const, label: "Profile", Icon: User, screen: "profile" as Screen },
  ];
  return (
    <div
      className="fixed bottom-0 inset-x-0 h-16 bg-white flex items-center justify-around z-40 bottom-nav-safe"
      style={{ borderTop: `1px solid ${G.border}`, boxShadow: "0 -4px 24px rgba(30,77,43,0.07)" }}
    >
      {tabs.map(({ key, label, Icon, screen: s }) => {
        const on = active === key;
        return (
          <button
            key={key}
            onClick={() => navigate(s)}
            className="flex flex-col items-center gap-[3px] px-6 relative"
          >
            <div className="relative">
              <Icon
                size={22}
                color={on ? G.primary : "#9CA3AF"}
                strokeWidth={on ? 2.5 : 1.8}
              />
              {key === "sanchi" && cartCount > 0 && (
                <span className="absolute -top-1.5 -right-2 text-white text-[10px] font-black min-w-[16px] h-4 rounded-full flex items-center justify-center px-[3px]"
                  style={{ background: A.primary }}>
                  {cartCount > 9 ? "9+" : cartCount}
                </span>
              )}
            </div>
            <span
              className="text-[11px] font-semibold"
              style={{ color: on ? G.primary : "#9CA3AF" }}
            >
              {label}
            </span>
            {on && <span className="w-1 h-1 rounded-full" style={{ background: G.primary }} />}
          </button>
        );
      })}
    </div>
  );
}

// ─── Login Screen ─────────────────────────────────────────────────────────────

function LoginScreen({
  onLogin,
  onSetTempUser,
  navigate,
  showToast,
}: {
  onLogin: (p: Profile) => void;
  onSetTempUser: (p: Profile) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
}) {
  const [phone, setPhone] = useState("");
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  const [activeOtp, setActiveOtp] = useState<string | null>(null);

  const handleGetOtp = async () => {
    const clean = phone.replace(/\D/g, "");
    if (clean.length !== 10) {
      showToast("Enter a valid 10-digit number", "error");
      return;
    }
    setLoading(true);
    try {
      const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();
      setActiveOtp(generatedOtp);

      // Save verification doc to Firestore
      try {
        await setDoc(doc(db, "otp_verifications", clean), {
          otp: generatedOtp,
          expiresAt: Date.now() + 10 * 60 * 1000,
          createdAt: new Date().toISOString()
        });
      } catch (e) {
        console.warn("Firestore OTP cache save warning:", e);
      }

      const message = `${generatedOtp} is your Kavala login code. Do not share this with anyone.`;
      let sentSuccessfully = false;

      // 1. First try production Vercel serverless API (/api/send-otp)
      try {
        const apiUrl = `/api/send-otp?phone=${clean}&otp=${generatedOtp}`;
        const response = await fetch(apiUrl);
        const contentType = response.headers.get("content-type") || "";

        if (response.ok && contentType.includes("application/json")) {
          const result = await response.json();
          console.log("Serverless OTP API Response:", result);

          if (result && result.return === true) {
            sentSuccessfully = true;
            showToast("OTP sent successfully to your mobile via Fast2SMS!", "success");
          } else if (result && result.demoMode) {
            console.log("Serverless endpoint in Demo Mode:", result.message);
          } else if (result && result.message) {
            const errMsg = Array.isArray(result.message) ? result.message[0] : result.message;
            showToast(`Fast2SMS: ${errMsg}`, "error");
          }
        }
      } catch (e) {
        console.warn("Serverless OTP endpoint check error:", e);
      }

      // 2. If serverless API did not send SMS, try local Vite dev proxy (/api/fast2sms)
      if (!sentSuccessfully) {
        try {
          const proxyUrl = `/api/fast2sms?route=q&message=${encodeURIComponent(message)}&numbers=${clean}`;
          const response = await fetch(proxyUrl);
          const contentType = response.headers.get("content-type") || "";

          if (response.ok && contentType.includes("application/json")) {
            const result = await response.json();
            console.log("Fast2SMS Dev Proxy Response:", result);

            if (result && result.return === true) {
              sentSuccessfully = true;
              showToast("OTP sent successfully to your mobile via Fast2SMS!", "success");
            } else if (result && result.message) {
              const errMsg = Array.isArray(result.message) ? result.message[0] : result.message;
              showToast(`Fast2SMS: ${errMsg}`, "error");
            }
          }
        } catch (e) {
          console.warn("Dev proxy check error:", e);
        }
      }

      // 3. Fallback to Demo mode if Fast2SMS request failed or API key missing
      if (!sentSuccessfully) {
        console.log(`[Fast2SMS Demo Mode] OTP for ${clean} is: ${generatedOtp}`);
        showToast(`Demo Mode OTP: ${generatedOtp}`, "success");
      }

      setStep("otp");
      setCountdown(60);
    } catch (error: any) {
      console.error("Error sending OTP:", error);
      showToast("Failed to send OTP. " + (error.message || ""), "error");
    } finally {
      setLoading(false);
    }
  };

  const handleOtpDone = async (enteredOtp: string) => {
    const clean = phone.replace(/\D/g, "");
    setLoading(true);
    try {
      let valid = activeOtp === enteredOtp;
      if (!valid) {
        try {
          const snap = await getDoc(doc(db, "otp_verifications", clean));
          if (snap.exists()) {
            const data = snap.data();
            if (data.otp === enteredOtp && Date.now() <= data.expiresAt) {
              valid = true;
            }
          }
        } catch (e) {
          console.warn("Firestore verify check warning:", e);
        }
      }

      if (!valid) {
        showToast("Invalid OTP code. Please try again.", "error");
        setResetKey((k) => k + 1);
        return;
      }

      const uid = `phone_${clean}`;

      // ── Admin shortcut: if this number is in the admin list, route directly ──
      if (ADMIN_PHONES.includes(clean)) {
        const adminProfile: Profile = {
          id: uid,
          phone: clean,
          full_name: "Admin",
          role: "ADMIN",
        };
        onLogin(adminProfile);
        return;
      }

      let foundProfile: Profile | null = null;

      try {
        const profileDoc = await getDoc(doc(db, "profiles", uid));
        if (profileDoc.exists()) {
          foundProfile = profileDoc.data() as Profile;
        }
      } catch (e) {
        console.warn("Profile fetch warning:", e);
      }

      if (!foundProfile && DEMO_PROFILES[clean]) {
        foundProfile = DEMO_PROFILES[clean];
      }

      if (foundProfile && foundProfile.full_name) {
        onLogin(foundProfile);
      } else {
        // No profile yet — navigate to register so the user picks their role and name.
        // Pass a minimal temp profile without a role so RegisterScreen collects it fresh.
        const tempProfile: Profile = foundProfile || {
          id: uid,
          phone: clean,
          full_name: "",
          role: "BUYER", // placeholder; RegisterScreen overwrites this with the user's choice
        };
        onSetTempUser(tempProfile);
        navigate("register");
      }
    } catch (error: any) {
      console.error("Error verifying OTP:", error);
      showToast(error.message || "Invalid OTP code", "error");
      setResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      <div className="flex-1 flex flex-col items-center justify-center px-6 py-12">

        <div className="w-full max-w-[360px]">
          {step === "phone" ? (
            <>
              {/* Logo block — centered, stacked vertically */}
              <div className="flex flex-col items-center mb-10">
                <div className="w-20 h-20 rounded-[22px] overflow-hidden shadow-lg mb-4">
                  <img src={logo} alt="kavala logo" className="w-full h-full object-cover" />
                </div>
                <span
                  className="text-[42px] font-black tracking-tight leading-none mb-1"
                  style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}
                >
                  kavala.
                </span>
                <p className="text-sm font-medium" style={{ color: "#6B7280" }}>
                  Your neighbourhood marketplace
                </p>
              </div>

              <div className="flex items-center rounded-2xl overflow-hidden mb-4"
                style={{ background: "#fff", boxShadow: "0 4px 24px rgba(30,77,43,0.10)" }}>
                <div className="flex items-center gap-2 px-4 py-4 flex-shrink-0">
                  <span className="text-xl">🇮🇳</span>
                  <span className="text-lg font-bold" style={{ color: G.primary }}>+91</span>
                </div>
                <div className="self-stretch w-px" style={{ background: G.muted }} />
                <input
                  type="tel"
                  inputMode="numeric"
                  placeholder="Mobile number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  onKeyDown={(e) => e.key === "Enter" && handleGetOtp()}
                  className="flex-1 px-4 py-4 text-xl font-semibold outline-none bg-transparent"
                  style={{ color: G.primary }}
                />
              </div>

              <button
                onClick={handleGetOtp}
                disabled={loading}
                className="w-full py-4 rounded-2xl text-lg font-bold text-white disabled:opacity-60 transition-all active:scale-[0.97]"
                style={{
                  background: loading ? G.muted : G.primary,
                  boxShadow: loading ? "none" : "0 6px 22px rgba(30,77,43,0.28)",
                }}
              >
                {loading ? "Sending…" : "Get OTP"}
              </button>
            </>
          ) : (
            <div className="space-y-6">
              <div className="text-center">
                <div className="w-16 h-16 rounded-full mx-auto mb-5 flex items-center justify-center"
                  style={{ background: G.surface }}>
                  <span className="text-3xl">📱</span>
                </div>
                <h2 className="text-2xl font-bold mb-2" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Verify your number</h2>
                <p className="text-base" style={{ color: "#6B7280" }}>
                  OTP sent to <strong style={{ color: G.primary }}>+91 {phone}</strong>
                </p>
              </div>

              <OtpInput length={6} onComplete={handleOtpDone} resetKey={resetKey} />

              <p className="text-center text-sm" style={{ color: "#6B7280" }}>OTP valid for 10 minutes</p>

              <div className="text-center">
                {countdown > 0 ? (
                  <p className="text-base" style={{ color: "#6B7280" }}>
                    Resend OTP in{" "}
                    <span className="font-bold tabular-nums" style={{ color: A.dark }}>0:{String(countdown).padStart(2, "0")}</span>
                  </p>
                ) : (
                  <button
                    className="text-base font-bold underline"
                    style={{ color: G.primary }}
                    onClick={() => {
                      setCountdown(60);
                      setResetKey((k) => k + 1);
                      handleGetOtp();
                    }}
                  >
                    Resend OTP
                  </button>
                )}
              </div>

              <button
                onClick={() => setStep("phone")}
                className="w-full text-sm py-2 font-medium"
                style={{ color: "#6B7280" }}
              >
                ← Change number
              </button>
            </div>
          )}
        </div>
      </div>
      <p className="text-center text-sm pb-8 px-6" style={{ color: "#9CA3AF" }}>
        By continuing, you agree to Kavala's Terms & Privacy Policy
      </p>
    </div>
  );
}

// ─── Register Screen ──────────────────────────────────────────────────────────

function RegisterScreen({
  onRegister,
  navigate,
  showToast,
  tempUser,
}: {
  onRegister: (p: Profile) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
  tempUser: Profile | null;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role | null>(null);
  const [fetchingLocation, setFetchingLocation] = useState(false);

  // Seller onboarding fields
  const [shopName, setShopName] = useState("");
  const [checkingShopName, setCheckingShopName] = useState(false);
  const [isShopNameAvailable, setIsShopNameAvailable] = useState<boolean | null>(null);
  const [locationAddress, setLocationAddress] = useState("");
  const [manualLat, setManualLat] = useState("");
  const [manualLng, setManualLng] = useState("");
  const [locationSet, setLocationSet] = useState(false);
  const [locationCoords, setLocationCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [upiId, setUpiId] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<SellerCategory[]>([
    "VEGETABLES_FRUITS",
  ]);
  const [acceptanceMode, setAcceptanceMode] = useState<OrderAcceptanceMode>("DIRECT");

  // Buyer onboarding field
  const [defaultAddress, setDefaultAddress] = useState("");

  const handleGetCurrentLocation = () => {
    if (!navigator.geolocation) {
      showToast("Geolocation not supported by your browser", "error");
      return;
    }
    
    setFetchingLocation(true);
    showToast("Getting your location...", "success");
    
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        setLocationCoords({ lat: latitude, lng: longitude });
        setLocationSet(true);
        setManualLat(latitude.toFixed(6));
        setManualLng(longitude.toFixed(6));
        setFetchingLocation(false);
        showToast("Location captured successfully! ✓", "success");
        
        // Try to get address from reverse geocoding (optional)
        reverseGeocode(latitude, longitude);
      },
      (error) => {
        setFetchingLocation(false);
        console.warn("Geolocation error:", error);
        showToast("Could not get location. Please enter manually or allow location access.", "error");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const reverseGeocode = async (lat: number, lng: number) => {
    try {
      // Using free Nominatim API for reverse geocoding
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
        {
          headers: {
            'User-Agent': 'KavalaApp/1.0'
          }
        }
      );
      const data = await response.json();
      
      if (data.address) {
        const parts = [];
        if (data.address.road) parts.push(data.address.road);
        if (data.address.neighbourhood || data.address.suburb) {
          parts.push(data.address.neighbourhood || data.address.suburb);
        }
        if (data.address.city || data.address.town || data.address.village) {
          parts.push(data.address.city || data.address.town || data.address.village);
        }
        
        const addressString = parts.join(", ");
        if (addressString && !locationAddress) {
          setLocationAddress(addressString);
        }
      }
    } catch (error) {
      console.warn("Reverse geocoding failed:", error);
      // Silent fail - not critical
    }
  };

  const handleManualLocationSet = () => {
    const lat = parseFloat(manualLat);
    const lng = parseFloat(manualLng);
    
    if (isNaN(lat) || isNaN(lng)) {
      showToast("Please enter valid coordinates", "error");
      return;
    }
    
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      showToast("Coordinates out of range. Lat: -90 to 90, Lng: -180 to 180", "error");
      return;
    }
    
    setLocationCoords({ lat, lng });
    setLocationSet(true);
    showToast("Location set manually! ✓", "success");
  };

  const roles: { key: Role; emoji: string; title: string; desc: string }[] = [
    {
      key: "BUYER", emoji: "🛒", title: "Buyer",
      desc: "Browse and order fresh products from local sellers",
    },
    {
      key: "SELLER", emoji: "🏪", title: "Seller",
      desc: "List your products and reach buyers within 20 km",
    },
    {
      key: "VOLUNTEER", emoji: "🛵", title: "Volunteer",
      desc: "Deliver orders on your two-wheeler, earn community goodwill",
    },
  ];

  const handleShopNameInput = async (val: string) => {
    setShopName(val);
    const clean = val.trim();
    if (!clean) {
      setIsShopNameAvailable(null);
      return;
    }
    setCheckingShopName(true);
    const ok = await checkShopNameAvailable(clean);
    setIsShopNameAvailable(ok);
    setCheckingShopName(false);
  };

  const toggleCategory = (cat: SellerCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleSubmit = async () => {
    if (!name.trim()) { showToast("Enter your full name", "error"); return; }
    if (!role) { showToast("Select your role", "error"); return; }

    if (role === "SELLER") {
      if (!shopName.trim()) {
        showToast("Enter a unique shop name", "error");
        return;
      }
      const available = await checkShopNameAvailable(shopName);
      if (!available) {
        showToast("Shop name is already taken! Choose a unique shop name.", "error");
        return;
      }
      if (selectedCategories.length === 0) {
        showToast("Select at least one product category", "error");
        return;
      }
      if (!locationSet || !locationCoords) {
        showToast("Please set your shop location", "error");
        return;
      }
      if (!locationAddress.trim()) {
        showToast("Please enter your shop address/neighborhood", "error");
        return;
      }
      if (!upiId.trim()) {
        showToast("Please enter your UPI ID for receiving payments", "error");
        return;
      }
      // Basic UPI ID validation
      const upiRegex = /^[\w.-]+@[\w.-]+$/;
      if (!upiRegex.test(upiId.trim())) {
        showToast("Please enter a valid UPI ID (e.g., yourname@paytm)", "error");
        return;
      }
    }

    setFetchingLocation(true);

    const finishRegistration = (lat: number, lng: number) => {
      const profile: Profile = {
        id: tempUser?.id || `${role.toLowerCase()}-${Date.now()}`,
        phone: tempUser?.phone || "new",
        full_name: name.trim(),
        role,
        latitude: lat,
        longitude: lng,
        ...(role === "SELLER"
          ? {
            shop_name: shopName.trim(),
            location_address: locationAddress.trim() || "Local Neighborhood",
            seller_categories: selectedCategories,
            order_acceptance_mode: acceptanceMode,
            upi_id: upiId.trim(),
          }
          : {}),
        ...(role === "BUYER" && defaultAddress.trim()
          ? {
            default_delivery_address: defaultAddress.trim(),
          }
          : {}),
      };
      setFetchingLocation(false);
      showToast(`Welcome to kavala, ${name.split(" ")[0]}!`);
      onRegister(profile);
    };

    // For sellers, use the manually set location
    if (role === "SELLER" && locationCoords) {
      finishRegistration(locationCoords.lat, locationCoords.lng);
      return;
    }

    // For buyers and volunteers, try to get current location
    if (navigator.geolocation) {
      showToast("Requesting device location...", "success");
      navigator.geolocation.getCurrentPosition(
        (position) => {
          finishRegistration(position.coords.latitude, position.coords.longitude);
        },
        (error) => {
          console.warn("Geolocation failed or denied:", error);
          showToast("Location access denied. Your location won't be set — you can update it later.", "error");
          finishRegistration(FALLBACK_LAT, FALLBACK_LNG);
        },
        { enableHighAccuracy: true, timeout: 6000 }
      );
    } else {
      showToast("Geolocation not supported. Your location won't be set — you can update it later.", "error");
      finishRegistration(FALLBACK_LAT, FALLBACK_LNG);
    }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Header */}
      <div className="flex items-center px-4 pt-6 pb-2" style={{ background: "transparent" }}>
        <button onClick={() => navigate("login")} className="w-10 h-10 flex items-center justify-center rounded-2xl"
          style={{ background: G.surface }} disabled={fetchingLocation}>
          <ArrowLeft size={20} color={G.primary} />
        </button>
        <div className="flex-1 flex items-center justify-center gap-2">
          <div className="w-7 h-7 rounded-[10px] overflow-hidden flex-shrink-0">
            <img src={logo} alt="kavala logo" className="w-full h-full object-cover" />
          </div>
          <span className="text-2xl font-black tracking-tight" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>kavala</span>
        </div>
        <div className="w-10" />
      </div>

      <div className="flex-1 px-5 py-4 overflow-y-auto space-y-5">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Join kavala</h1>
          <p className="text-sm mt-0.5" style={{ color: "#6B7280" }}>Tell us about yourself</p>
        </div>

        <div>
          <label className="text-sm font-semibold block mb-1.5" style={{ color: G.primary }}>
            Full name
          </label>
          <input
            type="text"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={fetchingLocation}
            className="w-full h-12 rounded-2xl px-4 text-sm outline-none"
            style={{ background: "#fff", border: `1px solid ${G.border}`, color: "#1A2E1A", boxShadow: "0 2px 10px rgba(30,77,43,0.08)" }}
          />
        </div>

        <div>
          <label className="text-sm font-semibold block mb-2" style={{ color: G.primary }}>
            I am joining as
          </label>
          <div className="space-y-3">
            {roles.map(({ key, emoji, title, desc }) => (
              <button
                key={key}
                onClick={() => setRole(key)}
                disabled={fetchingLocation}
                className="w-full flex items-center gap-4 p-4 rounded-3xl text-left transition-all"
                style={{
                  background: role === key ? G.primary : "#fff",
                  boxShadow: role === key ? "0 10px 32px rgba(30,77,43,0.28)" : "0 4px 18px rgba(30,77,43,0.08)",
                  transform: role === key ? "translateY(-1px)" : "none",
                  minHeight: 80,
                }}
              >
                <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 text-2xl"
                  style={{ background: role === key ? "rgba(255,255,255,0.18)" : G.surface }}>
                  {emoji}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-base mb-0.5" style={{ color: role === key ? "#fff" : G.primary, fontFamily: "Outfit, sans-serif" }}>{title}</div>
                  <div className="text-sm leading-snug" style={{ color: role === key ? "rgba(255,255,255,0.72)" : "#6B7280" }}>{desc}</div>
                </div>
                {role === key && (
                  <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0"
                    style={{ background: "rgba(255,255,255,0.22)" }}>
                    <Check size={14} color="#fff" strokeWidth={3} />
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* ─── Buyer Default Address Section ─── */}
        {role === "BUYER" && (
          <div className="rounded-3xl p-4 space-y-3 animate-fadeIn"
            style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
            <div className="pb-2" style={{ borderBottom: `1px solid ${G.border}` }}>
              <h3 className="font-bold text-sm" style={{ color: G.primary }}>🏠 Set Default Delivery Address</h3>
              <p className="text-xs mt-0.5" style={{ color: "#6B7280" }}>This will be your default address for orders (you can change it later)</p>
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1" style={{ color: G.primary }}>Delivery Address (Optional)</label>
              <textarea placeholder="e.g. House No, Street Name, Landmark, Area" value={defaultAddress}
                onChange={(e) => setDefaultAddress(e.target.value)} disabled={fetchingLocation} rows={3}
                className="w-full rounded-2xl px-4 py-3 text-sm outline-none resize-none"
                style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
              <p className="text-[10px] mt-1" style={{ color: "#6B7280" }}>You can add or change this address when placing orders</p>
            </div>
          </div>
        )}

        {/* ─── Seller Onboarding Section ─── */}
        {role === "SELLER" && (
          <div className="rounded-3xl p-4 space-y-4 animate-fadeIn"
            style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
            <div className="pb-2" style={{ borderBottom: `1px solid ${G.border}` }}>
              <h3 className="font-bold text-sm" style={{ color: G.primary }}>🏪 Seller Shop Onboarding</h3>
              <p className="text-xs mt-0.5" style={{ color: "#6B7280" }}>Setup your unique store handle and order preferences</p>
            </div>

            {/* Shop Name */}
            <div>
              <label className="text-xs font-semibold block mb-1" style={{ color: G.primary }}>Unique Shop Name (Store Handle)</label>
              <input type="text" placeholder="e.g. Meera's Home Bakes" value={shopName}
                onChange={(e) => handleShopNameInput(e.target.value)} disabled={fetchingLocation}
                className="w-full h-11 rounded-xl px-4 text-sm outline-none"
                style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
              <div className="mt-1 flex items-center gap-1.5 text-xs">
                {checkingShopName ? <span style={{ color: A.primary }}>Checking…</span>
                  : isShopNameAvailable === true ? <span className="font-bold flex items-center gap-1" style={{ color: G.light }}><Check size={13} /> Available!</span>
                  : isShopNameAvailable === false ? <span className="font-bold" style={{ color: "#DC2626" }}>✗ Already taken.</span>
                  : <span style={{ color: "#6B7280" }}>Will check uniqueness</span>}
              </div>
            </div>

            {/* Location */}
            <div>
              <label className="text-xs font-semibold block mb-1" style={{ color: G.primary }}>Shop Location Coordinates</label>
              <p className="text-[10px] mb-2" style={{ color: "#6B7280" }}>We need your exact location to show your shop to nearby buyers (20km radius)</p>
              {!locationSet ? (
                <div className="space-y-2">
                  <button type="button" onClick={handleGetCurrentLocation} disabled={fetchingLocation}
                    className="w-full h-11 font-semibold rounded-2xl text-sm flex items-center justify-center gap-2 disabled:opacity-60 text-white"
                    style={{ background: G.primary, boxShadow: "0 4px 14px rgba(30,77,43,0.24)" }}>
                    <MapPin size={16} />{fetchingLocation ? "Getting Location..." : "Use Current Location (Recommended)"}
                  </button>
                  <div className="relative">
                    <div className="absolute inset-0 flex items-center"><div className="w-full border-t" style={{ borderColor: G.border }}></div></div>
                    <div className="relative flex justify-center text-xs"><span className="px-2" style={{ background: "#fff", color: "#6B7280" }}>or enter manually</span></div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] block mb-1" style={{ color: "#6B7280" }}>Latitude</label>
                      <input type="number" step="0.000001" placeholder="10.5276" value={manualLat} onChange={(e) => setManualLat(e.target.value)} disabled={fetchingLocation}
                        className="w-full h-10 rounded-xl px-3 text-xs outline-none" style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
                    </div>
                    <div>
                      <label className="text-[10px] block mb-1" style={{ color: "#6B7280" }}>Longitude</label>
                      <input type="number" step="0.000001" placeholder="76.2144" value={manualLng} onChange={(e) => setManualLng(e.target.value)} disabled={fetchingLocation}
                        className="w-full h-10 rounded-xl px-3 text-xs outline-none" style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
                    </div>
                  </div>
                  <button type="button" onClick={handleManualLocationSet} disabled={fetchingLocation || !manualLat || !manualLng}
                    className="w-full h-9 font-medium rounded-xl text-xs border disabled:opacity-40"
                    style={{ background: "#fff", color: G.primary, borderColor: G.primary }}>Set Manual Location</button>
                </div>
              ) : (
                <div className="rounded-2xl p-3" style={{ background: "#DCFCE7", border: "1px solid #86EFAC" }}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-bold text-xs flex items-center gap-1" style={{ color: G.light }}>
                      <Check size={14} strokeWidth={3} />Location Set!
                    </span>
                    <button type="button" onClick={() => { setLocationSet(false); setLocationCoords(null); setManualLat(""); setManualLng(""); }}
                      className="text-[10px] underline" style={{ color: G.primary }}>Change</button>
                  </div>
                  <div className="text-[10px] space-y-0.5" style={{ color: "#6B7280" }}>
                    <div>Lat: {locationCoords?.lat.toFixed(6)}</div>
                    <div>Lng: {locationCoords?.lng.toFixed(6)}</div>
                  </div>
                  <a href={`https://www.google.com/maps?q=${locationCoords?.lat},${locationCoords?.lng}`} target="_blank" rel="noopener noreferrer"
                    className="text-[10px] underline mt-2 inline-block" style={{ color: G.primary }}>View on Google Maps →</a>
                </div>
              )}
            </div>

            {/* Shop Address */}
            <div>
              <label className="text-xs font-semibold block mb-1" style={{ color: G.primary }}>Shop Address / Neighborhood</label>
              <input type="text" placeholder="e.g. West Fort, Thrissur" value={locationAddress}
                onChange={(e) => setLocationAddress(e.target.value)} disabled={fetchingLocation}
                className="w-full h-11 rounded-xl px-4 text-sm outline-none"
                style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
              <p className="text-[10px] mt-1" style={{ color: "#6B7280" }}>
                {locationSet ? "Auto-filled from GPS (you can edit)" : "Will auto-fill when you set location"}
              </p>
            </div>

            {/* UPI ID */}
            <div>
              <label className="text-xs font-semibold block mb-1" style={{ color: G.primary }}>UPI ID for Payment Collection</label>
              <input type="text" placeholder="e.g. yourname@paytm, 9876543210@upi" value={upiId}
                onChange={(e) => setUpiId(e.target.value.toLowerCase())} disabled={fetchingLocation}
                className="w-full h-11 rounded-xl px-4 text-sm outline-none font-mono"
                style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
              <p className="text-[10px] mt-1" style={{ color: "#6B7280" }}>💰 Buyers will scan your UPI QR code to pay for orders</p>
            </div>

            {/* Product Categories */}
            <div>
              <label className="text-xs font-semibold block mb-1.5" style={{ color: G.primary }}>What type of products do you sell?</label>
              <div className="space-y-1.5">
                {(Object.keys(SELLER_CATEGORY_CONFIG) as SellerCategory[]).map((catKey) => {
                  const { label, emoji } = SELLER_CATEGORY_CONFIG[catKey];
                  const selected = selectedCategories.includes(catKey);
                  return (
                    <button key={catKey} type="button" onClick={() => toggleCategory(catKey)}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium transition-all"
                      style={{ background: selected ? G.surface : G.pale, border: selected ? `1.5px solid ${G.primary}` : `1px solid ${G.border}`, color: selected ? G.primary : "#6B7280" }}>
                      <div className="flex items-center gap-2"><span>{emoji}</span><span>{label}</span></div>
                      <div className="w-4 h-4 rounded flex items-center justify-center"
                        style={{ background: selected ? G.primary : "transparent", border: selected ? "none" : `1px solid ${G.muted}` }}>
                        {selected && <Check size={10} strokeWidth={3} color="#fff" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Order Acceptance Mode */}
            <div>
              <label className="text-xs font-semibold block mb-1.5" style={{ color: G.primary }}>How should incoming orders be processed?</label>
              <div className="space-y-2">
                <button type="button" onClick={() => setAcceptanceMode("DIRECT")}
                  className="w-full p-3 rounded-2xl text-left transition-all"
                  style={{ background: acceptanceMode === "DIRECT" ? G.surface : G.pale, border: acceptanceMode === "DIRECT" ? `2px solid ${G.primary}` : `1px solid ${G.border}` }}>
                  <div className="flex items-center gap-1.5 font-bold text-xs" style={{ color: "#1A2E1A" }}>
                    <span>⚡ Direct Order Acceptance</span>
                    {acceptanceMode === "DIRECT" && <Check size={12} style={{ color: G.primary }} />}
                  </div>
                  <p className="text-[11px] mt-0.5 leading-snug" style={{ color: "#6B7280" }}>Buyer clicks Buy Now and order is placed directly into your active order queue.</p>
                </button>
                <button type="button" onClick={() => setAcceptanceMode("PREBOOK")}
                  className="w-full p-3 rounded-2xl text-left transition-all"
                  style={{ background: acceptanceMode === "PREBOOK" ? A.light : G.pale, border: acceptanceMode === "PREBOOK" ? `2px solid ${A.primary}` : `1px solid ${G.border}` }}>
                  <div className="flex items-center gap-1.5 font-bold text-xs" style={{ color: "#1A2E1A" }}>
                    <span>⏳ Pre-Booking Approval Mode</span>
                    {acceptanceMode === "PREBOOK" && <Check size={12} style={{ color: A.dark }} />}
                  </div>
                  <p className="text-[11px] mt-0.5 leading-snug" style={{ color: "#6B7280" }}>For homebaked cakes & custom food: Buyer end shows <b>"Order Requested - Waiting for confirmation"</b> until you approve.</p>
                </button>
              </div>
            </div>
          </div>
        )}

        <button onClick={handleSubmit} disabled={fetchingLocation || (role === "SELLER" && isShopNameAvailable === false)}
          className="w-full py-4 rounded-2xl text-base font-bold text-white mt-2 disabled:opacity-60 transition-all active:scale-[0.97]"
          style={{ background: fetchingLocation ? G.muted : G.primary, boxShadow: fetchingLocation ? "none" : "0 6px 22px rgba(30,77,43,0.28)" }}>
          {fetchingLocation ? "Getting Location…" : "Join kavala"}
        </button>
      </div>
    </div>
  );
}

// ─── Shop Modal (Profile & Reviews) ───────────────────────────────────────────

function ShopModal({
  seller,
  user,
  products,
  reviews,
  distKm,
  addToCart,
  onClose,
  onAddReview,
}: {
  seller: Profile;
  user: Profile | null;
  products: Product[];
  reviews: ShopReview[];
  distKm: number;
  addToCart: (p: Product) => void;
  onClose: () => void;
  onAddReview: (sellerId: string, rating: number, comment: string) => void;
}) {
  const [tab, setTab] = useState<"products" | "reviews">("products");
  const [ratingInput, setRatingInput] = useState(5);
  const [commentInput, setCommentInput] = useState("");

  const shopProducts = products.filter((p) => p.seller_id === seller.id);
  const shopReviews = reviews.filter((r) => r.seller_id === seller.id);

  const avgRating =
    shopReviews.length > 0
      ? (shopReviews.reduce((sum, r) => sum + r.rating, 0) / shopReviews.length).toFixed(1)
      : "New";

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim()) return;
    onAddReview(seller.id, ratingInput, commentInput.trim());
    setCommentInput("");
  };

  const distLabel =
    distKm < 0.5
      ? `${Math.round(distKm * 1000)}m away`
      : `${distKm.toFixed(1)} km away`;

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-end" onClick={onClose}>
      <div className="bg-white w-full rounded-t-[32px] max-h-[92vh] overflow-y-auto flex flex-col"
        onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="sticky top-0 bg-white pt-4 pb-3 px-5 z-20" style={{ borderBottom: `1px solid ${G.border}` }}>
          <div className="w-8 h-1 rounded-full mx-auto mb-3" style={{ background: G.muted }} />
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-xl flex-shrink-0"
                style={{ background: G.surface }}>🏪</div>
              <div>
                <h3 className="font-bold text-lg leading-snug" style={{ color: "#1A2E1A" }}>
                  {seller.shop_name || seller.full_name}
                </h3>
                <div className="text-xs flex items-center gap-2 mt-0.5" style={{ color: "#6B7280" }}>
                  <span>By {seller.full_name}</span>
                  <span>·</span>
                  <span className="flex items-center gap-1 font-semibold" style={{ color: G.primary }}>
                    <MapPin size={11} /> {distLabel}
                  </span>
                </div>
              </div>
            </div>
            <button onClick={onClose} className="p-1"><X size={22} color="#6B7280" /></button>
          </div>
          {/* Badges */}
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold"
              style={{ background: A.light, color: A.dark }}>
              <Star size={12} className="fill-current" style={{ color: A.primary }} />
              <span>{avgRating} ({shopReviews.length} reviews)</span>
            </div>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
              style={{
                background: seller.order_acceptance_mode === "PREBOOK" ? A.light : G.surface,
                color: seller.order_acceptance_mode === "PREBOOK" ? A.dark : G.primary,
              }}>
              {seller.order_acceptance_mode === "PREBOOK" ? "⏳ Pre-Booking Mode" : "⚡ Direct Orders"}
            </span>
            {seller.location_address && (
              <span className="text-xs px-2.5 py-0.5 rounded-full" style={{ background: G.pale, color: "#6B7280" }}>
                📍 {seller.location_address}
              </span>
            )}
          </div>
          {/* Tabs */}
          <div className="flex mt-4 rounded-xl p-1" style={{ background: G.surface }}>
            {(["products", "reviews"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)}
                className="flex-1 h-9 rounded-lg text-xs font-bold transition-all"
                style={{
                  background: tab === t ? "#fff" : "transparent",
                  color: tab === t ? G.primary : "#6B7280",
                  boxShadow: tab === t ? "0 2px 8px rgba(30,77,43,0.12)" : "none",
                }}>
                {t === "products" ? `Products (${shopProducts.length})` : `Reviews (${shopReviews.length})`}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {tab === "products" && (
            shopProducts.length === 0 ? (
              <div className="text-center py-12" style={{ color: "#6B7280" }}>
                <div className="text-4xl mb-2">🧺</div>
                <p className="text-sm font-semibold">No products listed by this shop yet</p>
              </div>
            ) : (
              shopProducts.map((p) => <ProductCard key={p.id} product={p} distKm={distKm} onAdd={() => addToCart(p)} />)
            )
          )}

          {tab === "reviews" && (
            <div className="space-y-5">
              <form onSubmit={handleReviewSubmit} className="rounded-2xl p-4 space-y-3"
                style={{ background: G.pale, border: `1px solid ${G.border}` }}>
                <div className="font-bold text-xs" style={{ color: "#1A2E1A" }}>Write a Review for {seller.shop_name || seller.full_name}</div>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button key={star} type="button" onClick={() => setRatingInput(star)} className="p-1">
                      <Star size={22} className={star <= ratingInput ? "fill-current" : "text-gray-300"}
                        style={{ color: star <= ratingInput ? A.primary : undefined }} />
                    </button>
                  ))}
                  <span className="text-xs font-semibold ml-2" style={{ color: "#6B7280" }}>{ratingInput} / 5 Stars</span>
                </div>
                <textarea value={commentInput} onChange={(e) => setCommentInput(e.target.value)}
                  placeholder="Share your experience with this shop…"
                  className="w-full h-20 rounded-2xl p-3 text-xs outline-none resize-none"
                  style={{ background: "#fff", border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
                <button type="submit" disabled={!commentInput.trim()}
                  className="w-full h-10 font-bold rounded-2xl text-xs text-white disabled:opacity-50"
                  style={{ background: G.primary, boxShadow: "0 4px 14px rgba(30,77,43,0.24)" }}>
                  Submit Review ⭐
                </button>
              </form>

              <div className="space-y-3">
                <h4 className="font-bold text-xs uppercase tracking-wide" style={{ color: "#1A2E1A" }}>Customer Reviews</h4>
                {shopReviews.length === 0 ? (
                  <div className="text-center py-8 rounded-2xl p-4" style={{ background: "#fff", border: `1px solid ${G.border}`, color: "#6B7280" }}>
                    <div className="text-3xl mb-1">💬</div>
                    <p className="text-xs font-medium">No reviews yet. Be the first to review!</p>
                  </div>
                ) : (
                  shopReviews.map((r) => (
                    <div key={r.id} className="rounded-2xl p-4 space-y-1.5"
                      style={{ background: "#fff", border: `1px solid ${G.border}` }}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs" style={{ color: "#1A2E1A" }}>{r.buyer_name}</span>
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star key={s} size={12}
                              className={s <= r.rating ? "fill-current" : "text-gray-200"}
                              style={{ color: s <= r.rating ? A.primary : undefined }} />
                          ))}
                        </div>
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: "#6B7280" }}>{r.comment}</p>
                      <span className="text-[10px] text-gray-400 block">{timeAgo(r.created_at)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Buyer Home ───────────────────────────────────────────────────────────────

function BuyerHome({
  user,
  products,
  sellers,
  reviews,
  cartCount,
  addToCart,
  navigate,
  showToast,
  lang,
  setLang,
  onAddReview,
}: {
  user: Profile | null;
  products: Product[];
  sellers: Profile[];
  reviews: ShopReview[];
  cartCount: number;
  addToCart: (p: Product) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
  lang: "en" | "ml";
  setLang: (l: "en" | "ml") => void;
  onAddReview: (sellerId: string, rating: number, comment: string) => void;
}) {
  const [cat, setCat] = useState<FilterCategory>("ALL");
  const [viewMode, setViewMode] = useState<"products" | "shops">("products");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedShop, setSelectedShop] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [userLocationName, setUserLocationName] = useState<string | null>(null);

  const uLat = user?.latitude ?? FALLBACK_LAT;
  const uLng = user?.longitude ?? FALLBACK_LNG;

  // Fetch user's location name on mount
  useEffect(() => {
    const fetchLocationName = async () => {
      if (uLat === FALLBACK_LAT && uLng === FALLBACK_LNG) {
        setUserLocationName(null);
        return;
      }

      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${uLat}&lon=${uLng}&zoom=14&addressdetails=1`,
          {
            headers: {
              'User-Agent': 'KavalaApp/1.0'
            }
          }
        );
        const data = await response.json();
        
        if (data.address) {
          // Get the most relevant place name
          const placeName = 
            data.address.neighbourhood || 
            data.address.suburb || 
            data.address.city || 
            data.address.town || 
            data.address.village || 
            data.address.county ||
            "Your Area";
          setUserLocationName(placeName);
        }
      } catch (error) {
        console.warn("Failed to fetch location name:", error);
        setUserLocationName(null);
      }
    };

    fetchLocationName();
  }, [uLat, uLng]);

  useEffect(() => {
    const t = setTimeout(() => setLoading(false), 800);
    return () => clearTimeout(t);
  }, []);

  // Build a human-readable location label for the header.
  // Shows actual place name if available, otherwise generic "Near you"
  const locationLabel = (uLat !== FALLBACK_LAT || uLng !== FALLBACK_LNG)
    ? (userLocationName ? `${userLocationName} (20 km)` : "Near you (20 km)")
    : null;

  const visibleProducts = products.filter((p) => {
    const d = haversine(uLat, uLng, p.latitude, p.longitude);
    const matchesDist = d <= 20;
    const matchesCat = cat === "ALL" || p.category === cat;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.seller_name.toLowerCase().includes(q);
    return matchesDist && matchesCat && matchesSearch;
  });

  const nearbySellers = sellers.filter((s) => {
    const sLat = s.latitude ?? FALLBACK_LAT;
    const sLng = s.longitude ?? FALLBACK_LNG;
    const d = haversine(uLat, uLng, sLat, sLng);
    const matchesDist = d <= 20;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (s.shop_name && s.shop_name.toLowerCase().includes(q)) ||
      s.full_name.toLowerCase().includes(q) ||
      (s.location_address && s.location_address.toLowerCase().includes(q));
    return matchesDist && matchesSearch;
  });

  const cats: FilterCategory[] = [
    "ALL",
    "VEGETABLES_FRUITS",
    "HOMECOOKED_FOOD",
    "CUSTOMISED_FOOD",
    "CRAFT_ITEMS",
    "STATIONARY",
  ];

  return (
    <div className="min-h-screen pb-20" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Sticky header — green bg like the theme */}
      <div className="sticky top-0 z-30" style={{ background: G.primary }}>
        <div className="px-4 pt-5 pb-3">
          <div className="flex items-center justify-between mb-3">
            <div>
              {locationLabel && (
                <div className="flex items-center gap-1 mb-0.5">
                  <MapPin size={12} color="rgba(255,255,255,0.6)" />
                  <span className="text-xs text-white/60 font-medium">{locationLabel}</span>
                </div>
              )}
              <span className="text-2xl font-black text-white tracking-tight" style={{ fontFamily: "Outfit, sans-serif" }}>
                {lang === "en" ? `Hi, ${user?.full_name?.split(" ")[0] ?? "there"} 👋` : `ഹായ്, ${user?.full_name?.split(" ")[0] ?? ""} 👋`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setLang(lang === "en" ? "ml" : "en")}
                className="px-3 py-2 rounded-xl text-sm font-bold"
                style={{ background: "rgba(255,255,255,0.18)", color: "#fff", minHeight: 40 }}>
                {lang === "en" ? "മലയ" : "EN"}
              </button>
            </div>
          </div>
          {/* Search */}
          <div className="flex items-center gap-3 px-4 py-3 rounded-2xl" style={{ background: "rgba(255,255,255,0.16)" }}>
            <Search size={18} color="rgba(255,255,255,0.6)" className="flex-shrink-0" />
            <input type="text" placeholder={lang === "en" ? "Search products, shops…" : "ഉൽപ്പന്നങ്ങൾ, കടകൾ തിരയുക…"}
              value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 bg-transparent outline-none text-base font-medium text-white placeholder:text-white/50" />
            {searchQuery && (
              <button onClick={() => setSearchQuery("")} className="flex-shrink-0 text-white/60">
                <X size={16} />
              </button>
            )}
          </div>
        </div>
        {/* View Mode Toggle */}
        <div className="px-4 pb-3">
          <div className="flex rounded-xl p-1" style={{ background: "rgba(255,255,255,0.12)" }}>
            {(["products", "shops"] as const).map((m) => (
              <button key={m} onClick={() => setViewMode(m)}
                className="flex-1 py-2.5 rounded-lg text-sm font-bold transition-all"
                style={{
                  background: viewMode === m ? "#fff" : "transparent",
                  color: viewMode === m ? G.primary : "rgba(255,255,255,0.8)",
                  boxShadow: viewMode === m ? "0 4px 14px rgba(30,77,43,0.20)" : "none",
                }}>
                {m === "products"
                  ? (lang === "en" ? `Nearby Products (${visibleProducts.length})` : `അടുത്തുള്ള ഉൽപ്പന്നങ്ങൾ`)
                  : (lang === "en" ? `🏪 Shops (${nearbySellers.length})` : `നാട്ടുകടകൾ`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Category pills */}
      {viewMode === "products" && (
        <div className="px-4 pt-3 pb-1">
          <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" } as React.CSSProperties}>
            {cats.map((c) => (
              <button key={c} onClick={() => setCat(c)}
                className="flex-shrink-0 h-9 px-3.5 rounded-full text-xs font-semibold transition-colors"
                style={{
                  background: cat === c ? G.primary : "#fff",
                  color: cat === c ? "#fff" : G.primary,
                  boxShadow: cat === c ? "0 4px 14px rgba(30,77,43,0.24)" : "0 2px 8px rgba(30,77,43,0.08)",
                }}>
                {CAT_LABELS[c]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Content */}
      <div className="px-4 space-y-4 pt-3">
        {loading ? (
          <><ProductCardSkeleton /><ProductCardSkeleton /></>
        ) : viewMode === "products" ? (
          visibleProducts.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center">
              <span className="text-5xl mb-4">🌾</span>
              <p className="font-semibold text-base" style={{ color: G.primary }}>No products nearby</p>
              <p className="text-xs mt-1" style={{ color: "#6B7280" }}>Try searching for a unique shop name or another category!</p>
            </div>
          ) : (
            visibleProducts.map((p) => {
              const d = haversine(uLat, uLng, p.latitude, p.longitude);
              const sellerObj = sellers.find((s) => s.id === p.seller_id);
              return (
                <div key={p.id}>
                  <ProductCard product={p} distKm={d} onAdd={() => addToCart(p)} />
                  {sellerObj && (
                    <button onClick={() => setSelectedShop(sellerObj)}
                      className="mt-1.5 text-xs font-semibold underline flex items-center gap-1"
                      style={{ color: G.light }}>
                      <Store size={12} /> View {sellerObj.shop_name || sellerObj.full_name} & Reviews
                    </button>
                  )}
                </div>
              );
            })
          )
        ) : (
          nearbySellers.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center">
              <span className="text-5xl mb-4">🏪</span>
              <p className="font-semibold text-base" style={{ color: G.primary }}>No shops within 20 km</p>
              <p className="text-xs mt-1" style={{ color: "#6B7280" }}>Check back soon as new local sellers join Kavala!</p>
            </div>
          ) : (
            nearbySellers.map((seller) => {
              const sLat = seller.latitude ?? FALLBACK_LAT;
              const sLng = seller.longitude ?? FALLBACK_LNG;
              const d = haversine(uLat, uLng, sLat, sLng);
              const shopRevs = reviews.filter((r) => r.seller_id === seller.id);
              const avgR = shopRevs.length > 0
                ? (shopRevs.reduce((sum, r) => sum + r.rating, 0) / shopRevs.length).toFixed(1)
                : "New";
              const shopItemCount = products.filter((p) => p.seller_id === seller.id).length;
              return (
                <div key={seller.id} className="rounded-3xl p-4 space-y-3"
                  style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-xl flex-shrink-0"
                        style={{ background: G.surface }}>🏪</div>
                      <div>
                        <div className="font-bold text-sm" style={{ color: "#1A2E1A" }}>{seller.shop_name || seller.full_name}</div>
                        <div className="text-xs mt-0.5" style={{ color: "#6B7280" }}>
                          {seller.full_name} · {seller.location_address || "Local area"}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold"
                      style={{ background: A.light, color: A.dark }}>
                      <Star size={11} className="fill-current" style={{ color: A.primary }} />
                      <span>{avgR}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between text-xs pt-1" style={{ borderTop: `1px solid ${G.border}` }}>
                    <div className="flex items-center gap-2">
                      <span style={{ color: "#6B7280" }}>📍 {d.toFixed(1)} km away</span>
                      <span className="font-semibold" style={{ color: G.primary }}>📦 {shopItemCount} items</span>
                    </div>
                    <span className="font-semibold px-2 py-0.5 rounded-full text-[10px]"
                      style={{
                        background: seller.order_acceptance_mode === "PREBOOK" ? A.light : G.surface,
                        color: seller.order_acceptance_mode === "PREBOOK" ? A.dark : G.primary,
                      }}>
                      {seller.order_acceptance_mode === "PREBOOK" ? "⏳ Pre-Booking" : "⚡ Direct Orders"}
                    </span>
                  </div>
                  <button onClick={() => setSelectedShop(seller)}
                    className="w-full h-11 font-bold rounded-2xl text-xs flex items-center justify-center gap-1.5 text-white"
                    style={{ background: G.primary, boxShadow: "0 4px 14px rgba(30,77,43,0.24)" }}>
                    <Store size={14} /> View Shop, Products & Reviews ({shopRevs.length}) →
                  </button>
                </div>
              );
            })
          )
        )}
      </div>

      {/* Volunteer CTA */}
      {!loading && (
        <div className="mx-4 mt-6 mb-4 rounded-3xl p-5"
          style={{ background: A.light, border: `1px solid rgba(217,119,6,0.20)` }}>
          <div className="text-base font-bold mb-1" style={{ color: "#1A2E1A" }}>Got a two-wheeler? 🛵</div>
          <div className="text-sm mb-4 leading-relaxed" style={{ color: "#6B7280" }}>
            Help your neighbors get their orders delivered and earn goodwill in your community.
          </div>
          <button onClick={() => navigate("register")}
            className="h-11 px-6 font-bold rounded-2xl text-sm text-white"
            style={{ background: A.dark, boxShadow: `0 4px 14px rgba(180,83,9,0.28)` }}>
            Join as Volunteer 🛵
          </button>
        </div>
      )}

      {selectedShop && (
        <ShopModal seller={selectedShop} user={user} products={products} reviews={reviews}
          distKm={haversine(uLat, uLng, selectedShop.latitude ?? FALLBACK_LAT, selectedShop.longitude ?? FALLBACK_LNG)}
          addToCart={addToCart} onClose={() => setSelectedShop(null)} onAddReview={onAddReview} />
      )}

      <BottomNav active="home" cartCount={cartCount} navigate={navigate} />
    </div>
  );
}

function ProductCardSkeleton() {
  return (
    <div className="rounded-3xl overflow-hidden" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
      <Skeleton className="w-full h-40" />
      <div className="p-4 space-y-2.5">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-12 w-full mt-1" />
      </div>
    </div>
  );
}

function ProductCard({
  product,
  distKm,
  onAdd,
}: {
  product: Product;
  distKm: number;
  onAdd: () => void;
}) {
  const distLabel =
    distKm < 0.5
      ? `${Math.round(distKm * 1000)}m away`
      : `${distKm.toFixed(1)} km away`;

  const available = product.is_in_stock && (product.stock_quantity === undefined || product.stock_quantity > 0);

  return (
    <div className="rounded-3xl overflow-hidden" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
      <div className="relative h-40" style={{ background: G.surface }}>
        {product.image_url ? (
          <img src={product.image_url} alt={product.name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-4xl">🛒</div>
        )}
        <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-xs font-bold"
          style={{
            background: available ? G.primary : "#DC2626",
            color: "#fff",
            boxShadow: available ? "0 2px 8px rgba(30,77,43,0.30)" : "none",
          }}>
          {available
            ? product.stock_quantity !== undefined ? `In Stock (${product.stock_quantity} left)` : "In Stock"
            : "Out of Stock"}
        </span>
      </div>
      <div className="p-4">
        <div className="font-semibold text-sm mb-1" style={{ color: "#1A2E1A" }}>{product.name}</div>
        <div className="font-black text-xl mb-1" style={{ color: G.primary }}>₹{product.price}</div>
        <div className="text-xs mb-3" style={{ color: "#6B7280" }}>
          {product.seller_name} · {distLabel}
        </div>
        <button onClick={onAdd} disabled={!available}
          className="w-full py-3 font-bold rounded-2xl text-sm text-white disabled:opacity-40 transition-all active:scale-[0.97]"
          style={{
            background: available ? G.primary : G.muted,
            boxShadow: available ? "0 6px 22px rgba(30,77,43,0.28)" : "none",
          }}>
          {available ? "Add to Sanchi 🛒" : "Out of Stock"}
        </button>
      </div>
    </div>
  );
}

// ─── Sanchi (Cart) ────────────────────────────────────────────────────────────

function SanchiScreen({
  user,
  cart,
  cartTotal,
  cartCount,
  updateQty,
  onPlaceOrder,
  navigate,
  showToast,
  sellers,
  products,
}: {
  user: Profile | null;
  cart: CartItem[];
  cartTotal: number;
  cartCount: number;
  updateQty: (id: string, delta: number) => void;
  onPlaceOrder: (address: string, location?: { lat?: number; lng?: number }) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
  sellers: Profile[];
  products: Product[];
}) {
  const [showSheet, setShowSheet] = useState(false);
  const [addressMode, setAddressMode] = useState<CheckoutAddressMode>("default");
  const [address, setAddress] = useState("");
  const [currentLocation, setCurrentLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [placing, setPlacing] = useState(false);

  const hasDefaultAddress = user?.default_delivery_address && user.default_delivery_address.trim().length > 0;

  // Initialize address mode based on whether user has default address
  useEffect(() => {
    if (hasDefaultAddress) {
      setAddressMode("default");
      setAddress(user.default_delivery_address || "");
    } else {
      setAddressMode("new");
      setAddress("");
    }
  }, [hasDefaultAddress, user?.default_delivery_address]);

  const resolveCurrentLocation = () => {
    if (!navigator.geolocation) {
      showToast("Geolocation is not supported by your browser", "error");
      return Promise.resolve(null);
    }

    return new Promise<{ lat: number; lng: number } | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
        () => {
          showToast("Could not read your current location. Please allow location access.", "error");
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
      );
    });
  };

  const handleConfirm = async () => {
    const finalAddress = addressMode === "default" && hasDefaultAddress 
      ? user?.default_delivery_address || ""
      : address;

    let finalLocation = addressMode === "current"
      ? currentLocation
      : user?.latitude && user?.longitude
        ? { lat: user.latitude, lng: user.longitude }
        : null;

    if (addressMode === "current" && !finalLocation) {
      finalLocation = await resolveCurrentLocation();
      if (finalLocation) setCurrentLocation(finalLocation);
    }

    if (!finalAddress.trim() && addressMode !== "current") { 
      showToast("Enter delivery address", "error"); 
      return; 
    }

    if (addressMode === "current" && !finalLocation) {
      showToast("Please enable current location to use this option", "error");
      return;
    }
    
    setPlacing(true);
    setTimeout(() => {
      setPlacing(false);
      setShowSheet(false);
      onPlaceOrder(
        addressMode === "current" ? "Current location" : finalAddress,
        finalLocation || undefined
      );
    }, 900);
  };

  return (
    <div className="min-h-screen pb-20" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Header — green like buyer home */}
      <div className="flex-shrink-0 px-4 pt-5 pb-4" style={{ background: G.primary }}>
        <div className="flex items-center gap-3">
          <button onClick={() => navigate("buyer-home")} className="w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0"
            style={{ background: "rgba(255,255,255,0.18)" }}>
            <ArrowLeft size={20} color="#fff" />
          </button>
          <div>
            <h1 className="text-2xl font-black text-white" style={{ fontFamily: "Outfit, sans-serif" }}>Sanchi 🛒</h1>
            {cartCount > 0 && <p className="text-white/60 text-sm">{cartCount} item{cartCount !== 1 ? "s" : ""}</p>}
          </div>
        </div>
      </div>

      {cart.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-8 text-center">
          <div className="text-6xl mb-5">🧺</div>
          <h3 className="font-bold text-lg mb-2" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Your Sanchi is empty</h3>
          <p className="text-sm mb-6" style={{ color: "#6B7280" }}>Start shopping locally!</p>
          <button onClick={() => navigate("buyer-home")}
            className="h-12 px-8 font-bold rounded-2xl text-white"
            style={{ background: G.primary, boxShadow: "0 6px 22px rgba(30,77,43,0.28)" }}>
            Browse local sellers
          </button>
        </div>
      ) : (
        <div className="px-4 pt-4 space-y-3">
          <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "#6B7280" }}>
            Items from {cart[0].sellerName}
          </p>

          {cart.map((item) => (
            <div key={item.productId} className="flex items-center gap-3 p-4 rounded-3xl"
              style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
              <div className="w-12 h-12 rounded-2xl flex-shrink-0 overflow-hidden" style={{ background: G.surface }}>
                {item.imageUrl
                  ? <img src={item.imageUrl} alt={item.productName} className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center text-xl">🛒</div>}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm truncate" style={{ color: "#1A2E1A" }}>{item.productName}</div>
                <div className="font-black text-base" style={{ color: G.primary }}>₹{item.unitPrice}</div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button onClick={() => updateQty(item.productId, -1)}
                  className="w-9 h-9 rounded-xl flex items-center justify-center"
                  style={{ background: G.surface }}>
                  <Minus size={14} color={G.primary} />
                </button>
                <span className="w-6 text-center font-black text-sm" style={{ color: "#1A2E1A" }}>{item.quantity}</span>
                <button onClick={() => updateQty(item.productId, 1)}
                  className="w-9 h-9 rounded-xl flex items-center justify-center"
                  style={{ background: G.primary }}>
                  <Plus size={14} color="#fff" />
                </button>
              </div>
            </div>
          ))}

          {/* Summary */}
          <div className="rounded-3xl p-4 space-y-3" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
            <div className="font-bold" style={{ color: G.primary }}>Order Summary</div>
            <div className="flex justify-between text-sm" style={{ color: "#6B7280" }}>
              <span>Subtotal ({cartCount} items)</span>
              <span>₹{cartTotal}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span style={{ color: "#6B7280" }}>Delivery</span>
              <span className="font-semibold" style={{ color: G.light }}>Free</span>
            </div>
            <div className="pt-3 flex justify-between font-bold" style={{ borderTop: `1px solid ${G.border}`, color: "#1A2E1A" }}>
              <span className="text-base">Total</span>
              <span className="text-2xl font-black" style={{ color: G.primary }}>₹{cartTotal}</span>
            </div>
          </div>

          <button onClick={() => setShowSheet(true)}
            className="w-full py-4 font-bold rounded-2xl text-lg text-white"
            style={{ background: G.primary, boxShadow: "0 6px 22px rgba(30,77,43,0.28)" }}>
            Place Order · ₹{cartTotal}
          </button>
        </div>
      )}

      <BottomNav active="sanchi" cartCount={cartCount} navigate={navigate} />

      {/* Checkout bottom sheet */}
      {showSheet && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end" onClick={() => setShowSheet(false)}>
          <div className="bg-white w-full rounded-t-[32px] p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
            <div className="w-8 h-1 rounded-full mx-auto" style={{ background: G.muted }} />
            <h3 className="font-bold text-xl" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Confirm Order</h3>

            <div className="rounded-2xl p-4 space-y-2" style={{ background: G.pale }}>
              {cart.map((item) => (
                <div key={item.productId} className="flex justify-between text-sm">
                  <span style={{ color: "#6B7280" }}>{item.productName} ×{item.quantity}</span>
                  <span className="font-semibold" style={{ color: "#1A2E1A" }}>₹{item.unitPrice * item.quantity}</span>
                </div>
              ))}
              <div className="pt-2 flex justify-between font-bold" style={{ borderTop: `1px solid ${G.border}`, color: "#1A2E1A" }}>
                <span>Total</span><span style={{ color: G.primary }}>₹{cartTotal}</span>
              </div>
            </div>

            <div>
              <label className="text-sm font-bold block mb-2" style={{ color: G.primary }}>Delivery address</label>
              <div className="space-y-2 mb-3">
                {hasDefaultAddress && (
                  <button type="button" onClick={() => { setAddressMode("default"); setAddress(user?.default_delivery_address || ""); setCurrentLocation(null); }}
                    className="w-full p-3 rounded-2xl text-left transition-all"
                    style={{ background: addressMode === "default" ? G.surface : G.pale, border: addressMode === "default" ? `2px solid ${G.primary}` : `1px solid ${G.border}` }}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-xs" style={{ color: G.primary }}>🏠 Use Default Address</span>
                      {addressMode === "default" && <Check size={14} strokeWidth={3} style={{ color: G.primary }} />}
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: "#6B7280" }}>{user?.default_delivery_address}</p>
                  </button>
                )}
                <button type="button" onClick={async () => {
                  setAddressMode("current");
                  const location = await resolveCurrentLocation();
                  if (location) setCurrentLocation(location);
                  else setAddressMode(hasDefaultAddress ? "default" : "new");
                }}
                  className="w-full p-3 rounded-2xl text-left transition-all"
                  style={{ background: addressMode === "current" ? "#EFF6FF" : G.pale, border: addressMode === "current" ? "2px solid #2563EB" : `1px solid ${G.border}` }}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-xs" style={{ color: "#1A2E1A" }}>📍 Use Current Location</span>
                    {addressMode === "current" && <Check size={14} strokeWidth={3} color="#2563EB" />}
                  </div>
                  <p className="text-xs" style={{ color: "#6B7280" }}>Deliver to where you are right now.</p>
                </button>
                <button type="button" onClick={() => { setAddressMode("new"); setAddress(""); setCurrentLocation(null); }}
                  className="w-full p-3 rounded-2xl text-left transition-all"
                  style={{ background: addressMode === "new" ? G.surface : G.pale, border: addressMode === "new" ? `2px solid ${G.primary}` : `1px solid ${G.border}` }}>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs" style={{ color: "#1A2E1A" }}>📝 Enter New Address</span>
                    {addressMode === "new" && <Check size={14} strokeWidth={3} style={{ color: G.primary }} />}
                  </div>
                </button>
              </div>

              {(addressMode === "new" || (!hasDefaultAddress && addressMode !== "current")) && (
                <textarea placeholder="House no., street, landmark…" value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full h-20 rounded-2xl px-4 py-3 text-sm outline-none resize-none"
                  style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
              )}

              {addressMode === "current" && currentLocation && (
                <div className="mt-3 rounded-2xl border border-blue-200 bg-blue-50 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-blue-800">
                    <span>Current location selected</span>
                    <a href={buildGoogleMapsUrl(currentLocation.lat, currentLocation.lng)} target="_blank" rel="noopener noreferrer" className="underline">Open map</a>
                  </div>
                  <div className="text-[11px] text-blue-700">Lat: {currentLocation.lat.toFixed(6)} | Lng: {currentLocation.lng.toFixed(6)}</div>
                </div>
              )}
            </div>

            <button onClick={handleConfirm} disabled={placing}
              className="w-full py-4 font-bold rounded-2xl text-lg text-white disabled:opacity-60"
              style={{ background: placing ? G.muted : G.primary, boxShadow: placing ? "none" : "0 6px 22px rgba(30,77,43,0.28)" }}>
              {placing ? "Placing order…" : "Confirm Order"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ProfileScreen({
  user,
  orders,
  navigate,
  onLogout,
}: {
  user: Profile | null;
  orders: Order[];
  navigate: (s: Screen) => void;
  onLogout: () => void;
}) {
  return (
    <div className="min-h-screen pb-20" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Green header */}
      <div className="px-4 pt-5 pb-5" style={{ background: G.primary }}>
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full flex items-center justify-center flex-shrink-0"
            style={{ background: "rgba(255,255,255,0.20)", boxShadow: "0 0 0 3px rgba(255,255,255,0.14)" }}>
            <span className="text-white text-xl font-black">{user ? initials(user.full_name) : "?"}</span>
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-white font-bold text-lg" style={{ fontFamily: "Outfit, sans-serif" }}>{user?.full_name ?? "Guest"}</div>
            <div className="text-white/60 text-sm">+91 {user?.phone}</div>
          </div>
          <button onClick={onLogout}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold"
            style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>
            Sign out
          </button>
        </div>
      </div>

      <div className="px-4 pt-5 space-y-5">
        <h3 className="font-bold text-base" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>My Orders</h3>
        {orders.length === 0 ? (
          <div className="rounded-3xl p-8 text-center" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
            <div className="text-4xl mb-3">🧺</div>
            <p className="text-sm mb-4" style={{ color: "#6B7280" }}>No orders yet</p>
            <button onClick={() => navigate("buyer-home")}
              className="h-10 px-6 rounded-2xl text-sm font-bold text-white"
              style={{ background: G.primary, boxShadow: "0 4px 14px rgba(30,77,43,0.24)" }}>
              Browse local sellers
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((o) => <OrderTrackCard key={o.id} order={o} />)}
          </div>
        )}
      </div>

      <BottomNav active="profile" cartCount={0} navigate={navigate} />
    </div>
  );
}

function OrderTrackCard({ order }: { order: Order }) {
  const showOtp = order.status === "READY" || order.status === "OUT_FOR_DELIVERY";
  return (
    <div className="rounded-3xl p-4 space-y-2" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
      <div className="flex items-start justify-between">
        <div>
          <span className="font-bold text-sm" style={{ color: "#1A2E1A" }}>{order.id}</span>
          <div className="text-xs mt-0.5" style={{ color: "#6B7280" }}>
            {order.seller_name} · {timeAgo(order.created_at)}
          </div>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${STATUS_COLORS[order.status]}`}>
          {STATUS_LABELS[order.status]}
        </span>
      </div>
      <div className="text-xs" style={{ color: "#6B7280" }}>
        {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
      </div>
      {order.status === "ORDER_REQUESTED" && (
        <div className="rounded-2xl p-3 text-xs mt-2" style={{ background: A.light, border: `1px solid rgba(217,119,6,0.25)`, color: A.dark }}>
          <div className="font-bold flex items-center gap-1.5 mb-1">⏳ Order Requested — Waiting for confirmation</div>
          <p className="leading-relaxed" style={{ color: A.dark, opacity: 0.85 }}>
            This seller requires pre-booking. Your request has been sent and is awaiting seller approval.
          </p>
        </div>
      )}
      <div className="flex items-center justify-between pt-1">
        <span className="font-black text-base" style={{ color: G.primary }}>₹{order.total_amount}</span>
        {showOtp && order.otp && (
          <div className="flex items-center gap-2 rounded-2xl px-3 py-1.5" style={{ background: "#F3F0FF", border: "1px solid #DDD6FE" }}>
            <span className="text-xs font-medium" style={{ color: "#7C3AED" }}>OTP</span>
            <span className="text-base font-black tracking-[0.2em]" style={{ color: "#6D28D9" }}>{order.otp}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function SellerDashboard({
  user, products, orders, navigate, showToast,
  onToggleStock, onAddProduct, onUpdateOrderStatus, onLogout,
}: {
  user: Profile | null; products: Product[]; orders: Order[];
  navigate: (s: Screen) => void; showToast: (m: string, t?: "success" | "error") => void;
  onToggleStock: (id: string) => void; onAddProduct: (p: Product) => void;
  onUpdateOrderStatus: (id: string, s: OrderStatus) => void; onLogout: () => void;
}) {
  const [tab, setTab] = useState<"products" | "orders">("products");
  const [addOpen, setAddOpen] = useState(false);

  const pending = orders.filter((o) => ["PENDING", "ACCEPTED", "ORDER_REQUESTED"].includes(o.status)).length;
  const requestedOrders = orders.filter((o) => o.status === "ORDER_REQUESTED");

  return (
    <div className="min-h-screen" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Green header */}
      <div className="px-4 pt-5 pb-4" style={{ background: G.primary }}>
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-full flex items-center justify-center flex-shrink-0"
              style={{ background: "rgba(255,255,255,0.20)" }}>
              <span className="text-white text-lg font-black">{user ? initials(user.full_name) : "?"}</span>
            </div>
            <div>
              <div className="text-white font-bold text-base" style={{ fontFamily: "Outfit, sans-serif" }}>{user?.full_name}</div>
              {user?.shop_name && <div className="text-white/70 text-xs font-semibold mt-0.5">🏪 {user.shop_name}</div>}
              <div className="text-white/50 text-xs">+91 {user?.phone}</div>
            </div>
          </div>
          <button onClick={onLogout} className="text-xs px-3 py-1.5 rounded-xl font-semibold"
            style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>Sign out</button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl p-3 flex flex-col items-center text-center" style={{ background: "rgba(255,255,255,0.14)" }}>
            <div className="text-2xl font-black text-white">{products.length}</div>
            <div className="text-white/60 text-xs mt-0.5">Total Products</div>
          </div>
          <div className="rounded-2xl p-3 flex flex-col items-center text-center" style={{ background: "rgba(255,255,255,0.14)" }}>
            <div className="text-2xl font-black" style={{ color: A.light }}>{pending}</div>
            <div className="text-white/60 text-xs mt-0.5">Pending Orders</div>
          </div>
        </div>

        {/* Order mode badge */}
        <div className="mt-3 flex items-center gap-2 text-xs">
          <span className="font-semibold px-2.5 py-1 rounded-full"
            style={{
              background: user?.order_acceptance_mode === "PREBOOK" ? A.light : G.surface,
              color: user?.order_acceptance_mode === "PREBOOK" ? A.dark : G.primary,
            }}>
            {user?.order_acceptance_mode === "PREBOOK" ? "⏳ Pre-Booking Mode" : "⚡ Direct Orders"}
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-4 pt-3 pb-0 bg-white" style={{ borderBottom: `1px solid ${G.border}` }}>
        <div className="flex gap-6">
          {(["products", "orders"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className="pb-3 pt-1 text-sm font-bold capitalize transition-all"
              style={{
                color: tab === t ? G.primary : "#9CA3AF",
                borderBottom: tab === t ? `3px solid ${G.primary}` : "3px solid transparent",
              }}>
              {t === "products" ? `Products (${products.length})` : `Orders (${orders.length})`}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 pt-4 pb-8 space-y-3">
        {tab === "products" && (
          <>
            <button onClick={() => setAddOpen(true)}
              className="w-full h-12 rounded-2xl font-semibold flex items-center justify-center gap-2 text-sm"
              style={{ border: `1.5px dashed ${G.primary}`, background: "transparent", color: G.primary }}>
              <Plus size={17} />Add new product
            </button>
            {products.map((p) => <SellerProductRow key={p.id} product={p} onToggle={() => onToggleStock(p.id)} />)}
          </>
        )}
        {tab === "orders" && (
          <>
            {requestedOrders.length > 0 && (
              <div className="rounded-3xl p-4 mb-4 space-y-3"
                style={{ background: A.light, border: `1px solid rgba(217,119,6,0.25)` }}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs flex items-center gap-1.5" style={{ color: A.dark }}>
                    ⏳ Pre-Booking Requests ({requestedOrders.length})
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: A.primary, color: "#fff" }}>Approval Required</span>
                </div>
                <p className="text-xs" style={{ color: A.dark, opacity: 0.8 }}>Please accept or decline the following pre-booking requests:</p>
                <div className="space-y-2">
                  {requestedOrders.map((o) => (
                    <SellerOrderCard key={o.id} order={o}
                      onAcceptRequest={() => { onUpdateOrderStatus(o.id, "ACCEPTED"); showToast("Pre-booking accepted!", "success"); }}
                      onDeclineRequest={() => { onUpdateOrderStatus(o.id, "CANCELLED"); showToast("Order request declined.", "error"); }}
                      onMarkReady={() => { onUpdateOrderStatus(o.id, "READY"); showToast("Marked as Ready!"); }} />
                  ))}
                </div>
              </div>
            )}
            {orders.length === 0 ? (
              <div className="text-center py-14">
                <div className="text-4xl mb-3">📦</div>
                <p className="text-sm" style={{ color: "#6B7280" }}>No orders yet</p>
              </div>
            ) : (
              orders.filter((o) => o.status !== "ORDER_REQUESTED").map((o) => (
                <SellerOrderCard key={o.id} order={o}
                  onMarkReady={() => { onUpdateOrderStatus(o.id, "READY"); showToast("Marked as Ready! Volunteers notified."); }} />
              ))
            )}
          </>
        )}
      </div>

      {addOpen && (
        <AddProductSheet user={user} showToast={showToast} onClose={() => setAddOpen(false)}
          onAdd={(p) => { onAddProduct(p); setAddOpen(false); showToast(`${p.name} listed!`); }} />
      )}
    </div>
  );
}

function SellerProductRow({ product, onToggle }: { product: Product; onToggle: () => void }) {
  const isAvailable = product.is_in_stock && (product.stock_quantity === undefined || product.stock_quantity > 0);
  return (
    <div className="flex items-center gap-3 p-3 rounded-3xl" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
      <div className="w-14 h-14 rounded-2xl flex-shrink-0 overflow-hidden" style={{ background: G.surface }}>
        {product.image_url
          ? <img src={product.image_url} alt={product.name} className="w-full h-full object-cover" />
          : <div className="w-full h-full flex items-center justify-center text-2xl">🛒</div>}
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-sm truncate" style={{ color: "#1A2E1A" }}>{product.name}</div>
        <div className="text-xs mt-0.5" style={{ color: "#6B7280" }}>{CAT_LABELS[product.category]}</div>
        <div className="flex items-center gap-2 mt-0.5">
          <span className="font-black text-sm" style={{ color: G.primary }}>₹{product.price}</span>
          <span className="text-xs font-medium" style={{ color: "#6B7280" }}>
            ({product.stock_quantity !== undefined ? `${product.stock_quantity} available` : isAvailable ? "In stock" : "0 available"})
          </span>
        </div>
      </div>
      <button onClick={onToggle}
        className="flex-shrink-0 h-10 px-4 rounded-2xl text-xs font-bold transition-all"
        style={{
          background: isAvailable ? "#DCFCE7" : "#FEE2E2",
          color: isAvailable ? G.light : "#DC2626",
          border: isAvailable ? "1px solid #86EFAC" : "1px solid #FCA5A5",
        }}>
        {isAvailable ? "In Stock" : "Out of Stock"}
      </button>
    </div>
  );
}

function SellerOrderCard({ order, onMarkReady, onAcceptRequest, onDeclineRequest }: {
  order: Order; onMarkReady: () => void;
  onAcceptRequest?: () => void; onDeclineRequest?: () => void;
}) {
  return (
    <div className="rounded-3xl p-4 space-y-2" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
      <div className="flex items-start justify-between">
        <div>
          <span className="font-bold text-sm" style={{ color: "#1A2E1A" }}>{order.id}</span>
          <div className="text-xs mt-0.5" style={{ color: "#6B7280" }}>{order.buyer_name} · {timeAgo(order.created_at)}</div>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${STATUS_COLORS[order.status]}`}>
          {STATUS_LABELS[order.status]}
        </span>
      </div>
      <div className="text-xs" style={{ color: "#6B7280" }}>{order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}</div>
      <div className="flex items-center justify-between pt-1">
        <span className="font-black text-lg" style={{ color: G.primary }}>₹{order.total_amount}</span>
        {order.status === "ORDER_REQUESTED" && onAcceptRequest && onDeclineRequest && (
          <div className="flex items-center gap-2">
            <button onClick={onDeclineRequest}
              className="h-9 px-3 rounded-2xl text-xs font-bold"
              style={{ background: "#FEE2E2", color: "#DC2626" }}>Decline</button>
            <button onClick={onAcceptRequest}
              className="h-9 px-4 rounded-2xl text-xs font-bold text-white"
              style={{ background: G.light, boxShadow: "0 4px 14px rgba(45,106,63,0.28)" }}>Accept</button>
          </div>
        )}
        {order.status === "ACCEPTED" && (
          <button onClick={onMarkReady}
            className="h-10 px-4 rounded-2xl text-xs font-bold text-white"
            style={{ background: "#7C3AED", boxShadow: "0 4px 14px rgba(124,58,237,0.28)" }}>
            Mark as Ready
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Image Compression Helper ─────────────────────────────────────────────────
/** Compress an image File to a Blob using a canvas, capping dimensions and quality. */
const compressImage = (file: File, maxW = 1200, maxH = 1200, quality = 0.8): Promise<Blob> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxW) { height = Math.round((height * maxW) / width); width = maxW; }
        } else {
          if (height > maxH) { width = Math.round((width * maxH) / height); height = maxH; }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => { if (blob) resolve(blob); else reject(new Error("Canvas toBlob failed")); },
          "image/jpeg",
          quality
        );
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

// ─── Cloudinary Upload Helpers ────────────────────────────────────────────────
const CLOUDINARY_CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
const CLOUDINARY_UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

/** Upload a pre-compressed Blob to Cloudinary via unsigned preset.
 *  Retries up to `retries` times with exponential backoff. */
const uploadToCloudinaryWithRetry = async (
  blob: Blob,
  folder: string,
  retries = 3,
  delay = 1000
): Promise<string> => {
  const url = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;
  for (let i = 0; i < retries; i++) {
    try {
      const formData = new FormData();
      formData.append("file", blob, `upload_${Date.now()}.jpg`);
      formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
      formData.append("folder", folder);
      const res = await fetch(url, { method: "POST", body: formData });
      if (!res.ok) throw new Error(`Cloudinary responded with status ${res.status}`);
      const data = await res.json();
      return data.secure_url as string;
    } catch (err) {
      if (i === retries - 1) throw err;
      console.warn(`Cloudinary upload attempt ${i + 1} failed. Retrying in ${delay}ms…`, err);
      await new Promise((res) => setTimeout(res, delay));
      delay *= 2;
    }
  }
  throw new Error("Cloudinary upload failed after maximum retries");
};

/** Compress + upload a volunteer document file to Cloudinary. */
const uploadDocument = async (userId: string, fieldName: string, file: File): Promise<string> => {
  const compressedBlob = await compressImage(file, 1200, 1200, 0.8);
  return uploadToCloudinaryWithRetry(compressedBlob, `kavala/volunteer_docs/${userId}/${fieldName}`);
};

// ─── UPI QR Code Generation ───────────────────────────────────────────────────

/** Generate UPI payment URL according to NPCI standard */
const generateUPIPaymentURL = (
  upiId: string,
  payeeName: string,
  amount: number,
  transactionNote: string = "Payment"
): string => {
  const params = new URLSearchParams({
    pa: upiId, // Payee address (UPI ID)
    pn: payeeName, // Payee name
    am: amount.toFixed(2), // Amount
    cu: "INR", // Currency
    tn: transactionNote, // Transaction note
  });
  return `upi://pay?${params.toString()}`;
};

/** Generate QR code data URL for UPI payment using qrcode library approach
 *  Since we don't have a QR library installed, we'll use a free QR code API */
const generateUPIQRCode = (upiPaymentURL: string): string => {
  // Using goqr.me free API to generate QR code
  const encodedURL = encodeURIComponent(upiPaymentURL);
  return `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodedURL}`;
};

function AddProductSheet({
  user,
  onClose,
  onAdd,
  showToast,
}: {
  user: Profile | null;
  onClose: () => void;
  onAdd: (p: Product) => void;
  showToast: (m: string, t?: "success" | "error") => void;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [stockQty, setStockQty] = useState("10");
  const [cat, setCat] = useState<ProductCategory>("VEGETABLES_FRUITS");
  const [desc, setDesc] = useState("");
  const [inStock, setInStock] = useState(true);
  const [saving, setSaving] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const cats: ProductCategory[] = [
    "VEGETABLES_FRUITS",
    "HOMECOOKED_FOOD",
    "CUSTOMISED_FOOD",
    "CRAFT_ITEMS",
    "STATIONARY",
  ];

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    // Validate file type
    if (!file.type.startsWith("image/")) {
      showToast("Please select an image file", "error");
      return;
    }
    
    // Validate file size (max 10MB)
    if (file.size > 10 * 1024 * 1024) {
      showToast("Image size must be less than 10MB", "error");
      return;
    }
    
    setImageFile(file);
    
    // Create preview
    const reader = new FileReader();
    reader.onload = (event) => {
      setImagePreview(event.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveImage = () => {
    setImageFile(null);
    setImagePreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSave = async () => {
    if (!name.trim()) { showToast("Enter product name", "error"); return; }
    if (!price || isNaN(Number(price)) || Number(price) <= 0) {
      showToast("Enter valid price", "error");
      return;
    }
    if (stockQty === "" || isNaN(Number(stockQty)) || Number(stockQty) < 0) {
      showToast("Enter valid quantity available", "error");
      return;
    }
    
    const qty = Math.max(0, Number(stockQty));
    setSaving(true);
    
    try {
      let imageUrl: string | undefined = undefined;
      
      // Upload image if one was selected
      if (imageFile) {
        setUploading(true);
        showToast("Uploading image...", "success");
        
        try {
          const compressedBlob = await compressImage(imageFile, 1200, 1200, 0.85);
          imageUrl = await uploadToCloudinaryWithRetry(
            compressedBlob, 
            `kavala/products/${user?.id || 'seller'}`, 
            3
          );
          showToast("Image uploaded successfully!", "success");
        } catch (uploadErr: any) {
          console.error("Image upload failed:", uploadErr);
          showToast("Image upload failed. Product will be added without image.", "error");
          // Continue without image rather than failing completely
        } finally {
          setUploading(false);
        }
      }
      
      const p: Product = {
        id: `p-${Date.now()}`,
        seller_id: user?.id ?? "seller-1",
        seller_name: user?.full_name ?? "Seller",
        name: name.trim(),
        description: desc.trim() || undefined,
        price: Number(price),
        category: cat,
        stock_quantity: qty,
        is_in_stock: qty > 0 && inStock,
        latitude: user?.latitude ?? FALLBACK_LAT,
        longitude: user?.longitude ?? FALLBACK_LNG,
        image_url: imageUrl,
      };
      
      onAdd(p);
    } catch (err: any) {
      showToast("Failed to add product: " + err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-end"
      onClick={onClose}
    >
      <div
        className="bg-white w-full rounded-t-3xl max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="sticky top-0 bg-white pt-4 pb-3 px-6"
          style={{ borderBottom: "0.5px solid #e0d8c8" }}
        >
          <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto mb-3" />
          <div className="flex items-center justify-between">
            <h3 className="text-[#2a2a1a] font-bold text-lg">Add Product</h3>
            <button onClick={onClose}>
              <X size={20} color="#5a5a4a" />
            </button>
          </div>
        </div>

        <div className="px-6 pt-5 pb-10 space-y-5">
          {/* Image upload area */}
          <div>
            <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Product Image</label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageSelect}
              className="hidden"
            />
            {imagePreview ? (
              <div className="relative w-full h-48 bg-[#f5f0e8] rounded-2xl overflow-hidden" style={{ border: "0.5px solid #e0d8c8" }}>
                <img src={imagePreview} alt="Product preview" className="w-full h-full object-cover" />
                <button
                  onClick={handleRemoveImage}
                  className="absolute top-2 right-2 w-8 h-8 bg-white/90 rounded-full flex items-center justify-center shadow-md hover:bg-white transition-colors"
                >
                  <X size={18} color="#dc2626" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => fileInputRef.current?.click()}
                type="button"
                className="w-full h-32 bg-[#f5f0e8] rounded-2xl flex flex-col items-center justify-center gap-2 hover:bg-[#ebe5dc] transition-colors"
                style={{ border: "1.5px dashed #e0d8c8" }}
              >
                <Camera size={22} color="#5a5a4a" />
                <span className="text-[#5a5a4a] text-sm">Add photo</span>
              </button>
            )}
          </div>

          <div>
            <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Product name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Fresh Coconut"
              className="w-full h-12 bg-[#f5f0e8] rounded-xl px-4 text-[#2a2a1a] text-sm outline-none"
              style={{ border: "0.5px solid #e0d8c8" }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Price (₹)</label>
              <input
                type="number"
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0"
                className="w-full h-12 bg-[#f5f0e8] rounded-xl px-4 text-[#2a2a1a] text-sm outline-none"
                style={{ border: "0.5px solid #e0d8c8" }}
              />
            </div>
            <div>
              <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Quantity Available</label>
              <input
                type="number"
                inputMode="numeric"
                value={stockQty}
                onChange={(e) => setStockQty(e.target.value)}
                placeholder="10"
                className="w-full h-12 bg-[#f5f0e8] rounded-xl px-4 text-[#2a2a1a] text-sm outline-none font-semibold text-[#2d5a27]"
                style={{ border: "0.5px solid #e0d8c8" }}
              />
            </div>
          </div>

          <div>
            <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Category</label>
            <div className="flex flex-wrap gap-2">
              {cats.map((c) => (
                <button
                  key={c}
                  onClick={() => setCat(c)}
                  className={`h-9 px-3 rounded-full text-xs font-semibold transition-colors ${cat === c ? "bg-[#2d5a27] text-white" : "bg-white text-[#2d5a27]"
                    }`}
                  style={{ border: "0.5px solid #2d5a27" }}
                >
                  {CAT_LABELS[c]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">
              Description <span className="text-[#5a5a4a] font-normal">(optional)</span>
            </label>
            <textarea
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Brief description of your product…"
              className="w-full h-20 bg-[#f5f0e8] rounded-xl px-4 py-3 text-[#2a2a1a] text-sm outline-none resize-none"
              style={{ border: "0.5px solid #e0d8c8" }}
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <div className="text-[#2a2a1a] font-semibold text-sm">In stock</div>
              <div className="text-[#5a5a4a] text-xs">Available for buyers to order</div>
            </div>
            <button
              onClick={() => setInStock(!inStock)}
              className={`relative w-14 h-8 rounded-full transition-colors ${inStock ? "bg-[#2d5a27]" : "bg-[#c8c4b8]"}`}
            >
              <div
                className={`absolute top-1 w-6 h-6 bg-white rounded-full shadow transition-transform ${inStock ? "translate-x-7" : "translate-x-1"
                  }`}
              />
            </button>
          </div>

          <button
            onClick={handleSave}
            disabled={saving || uploading}
            className="w-full h-14 bg-[#2d5a27] text-white font-bold rounded-full text-base disabled:opacity-60"
          >
            {uploading ? "Uploading Image..." : saving ? "Listing…" : "List Product"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Volunteer Dashboard ──────────────────────────────────────────────────────

function VolunteerDashboard({
  user,
  readyOrders,
  showToast,
  onAccept,
  onComplete,
  onLogout,
  volunteerEarnings,
  volunteerWithdrawals,
  onWithdraw,
  pendingOrders,
  products,
  sellers,
}: {
  user: Profile | null;
  readyOrders: Order[];
  showToast: (m: string, t?: "success" | "error") => void;
  onAccept: (id: string) => void;
  onComplete: (id: string) => void;
  onLogout: () => void;
  volunteerEarnings: Earning[];
  volunteerWithdrawals: Withdrawal[];
  onWithdraw: (amount: number) => Promise<void>;
  pendingOrders: Order[];
  products: Product[];
  sellers: Profile[];
}) {
  const [activeTab, setActiveTab] = useState<"deliveries" | "earnings">("deliveries");
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [myDeliveries, setMyDeliveries] = useState<Order[]>([]);
  const [otpOrder, setOtpOrder] = useState<Order | null>(null);
  const [active, setActive] = useState(false);
  const [delivery, setDelivery] = useState<Order | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [otpErr, setOtpErr] = useState(false);
  const [celebrated, setCelebrated] = useState(false);
  const [showWithdrawDialog, setShowWithdrawDialog] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"cod" | "upi" | null>(null);
  const [upiTransactionId, setUpiTransactionId] = useState("");
  const [showPaymentScreen, setShowPaymentScreen] = useState(false);
  const [completedOrderEarning, setCompletedOrderEarning] = useState<number>(0);

  // ── Earnings calculations ─────────────────────────────────────────────────
  const [cachedTotals] = useState<{ total: number; today: number }>(() => {
    try {
      const raw = localStorage.getItem("kavala-earnings-cache");
      return raw ? JSON.parse(raw) : { total: 0, today: 0 };
    } catch {
      return { total: 0, today: 0 };
    }
  });

  const todayStr = new Date().toISOString().slice(0, 10);

  const totalEarnings = volunteerEarnings.length > 0
    ? volunteerEarnings.reduce((s, e) => s + e.amount, 0)
    : cachedTotals.total;

  const todayEarnings = volunteerEarnings.length > 0
    ? volunteerEarnings.filter((e) => e.earned_at.slice(0, 10) === todayStr).reduce((s, e) => s + e.amount, 0)
    : cachedTotals.today;

  const withdrawnAmount = volunteerWithdrawals.reduce((s, w) => s + w.amount, 0);
  const availableBalance = Math.max(0, totalEarnings - withdrawnAmount);
  const canWithdraw = availableBalance >= 1000;

  const handleWithdraw = async () => {
    if (!canWithdraw || withdrawing) return;
    setWithdrawing(true);
    try {
      const withdrawAmount = Math.min(availableBalance, 1000);
      await onWithdraw(withdrawAmount);
      setShowWithdrawDialog(false);
      showToast("Withdrawal request submitted! ✅", "success");
    } catch (err: any) {
      showToast("Withdrawal failed: " + err.message, "error");
    } finally {
      setWithdrawing(false);
    }
  };

  const userLat = user?.latitude ?? FALLBACK_LAT;
  const userLng = user?.longitude ?? FALLBACK_LNG;

  const nearbyPendingOrders = pendingOrders.filter((order) => {
    const sLat = order.seller_lat ?? products.find((p) => p.seller_id === order.seller_id)?.latitude ?? FALLBACK_LAT;
    const sLng = order.seller_lng ?? products.find((p) => p.seller_id === order.seller_id)?.longitude ?? FALLBACK_LNG;
    const d = haversine(userLat, userLng, sLat, sLng);
    return d <= 20;
  });

  const toggleActive = () => {
    setActive((a) => !a);
    showToast(!active ? "You are now active! 🟢" : "You are now offline.");
  };

  const handleAccept = (order: Order) => {
    onAccept(order.id);
    setDelivery({ ...order, status: "OUT_FOR_DELIVERY" });
    showToast("Delivery accepted! Head to seller. 🛵");
  };

  const handleOtp = (otp: string) => {
    if (!delivery) return;
    if (otp === delivery.otp) {
      // First show payment collection screen before completing
      setOtpOrder(delivery);
      setShowPaymentScreen(true);
    } else {
      setOtpErr(true);
      setResetKey((k) => k + 1);
      showToast("Wrong OTP. Try again.", "error");
      setTimeout(() => setOtpErr(false), 1500);
    }
  };

  const handlePaymentCollected = () => {
    if (!otpOrder) return;
    // Store the delivery fee before clearing otpOrder for celebration screen
    setCompletedOrderEarning(DELIVERY_EARNING);
    onComplete(otpOrder.id);
    setCelebrated(true);
    // Clear all related states immediately to prevent re-rendering other screens
    setOtpOrder(null);
    setShowPaymentScreen(false);
    setPaymentMethod(null);
    setUpiTransactionId("");
    setOtpErr(false);
    setTimeout(() => {
      setCelebrated(false);
      setDelivery(null);
      setCompletedOrderEarning(0);
    }, 3500);
  };

  // Celebration screen (highest priority - must come first)
  if (celebrated) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 text-center"
        style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
        <div className="text-7xl mb-6" style={{ animation: "bounce 1s infinite" }}>🎉</div>
        <h2 className="text-2xl font-black mb-2" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Delivery Complete!</h2>
        <p className="text-base" style={{ color: "#6B7280" }}>
          Thank you for helping your community, {user?.full_name?.split(" ")[0]}!
        </p>
        <p className="font-bold mt-3" style={{ color: G.primary }}>+₹{completedOrderEarning || DELIVERY_EARNING} earned 🎯</p>
      </div>
    );
  }

  // Payment collection screen (after OTP verification) - only show if not celebrating
  if (otpOrder && showPaymentScreen && !celebrated) {
    const sellerProfile = sellers.find(s => s.id === otpOrder.seller_id);
    const hasUPI = sellerProfile?.upi_id && sellerProfile.upi_id.trim().length > 0;
    return (
      <div className="min-h-screen" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
        <div className="px-4 pt-5 pb-4" style={{ background: G.primary }}>
          <h1 className="text-xl font-black text-white" style={{ fontFamily: "Outfit, sans-serif" }}>💳 Collect Payment</h1>
          <div className="text-white/60 text-sm mt-0.5">{otpOrder.id}</div>
        </div>
        <div className="px-4 pt-5 space-y-4">
          {/* Payment Summary */}
          <div className="rounded-3xl p-4 space-y-3" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
            <div className="font-bold text-sm" style={{ color: G.primary }}>Payment Due</div>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span style={{ color: "#6B7280" }}>Order Amount</span>
                <span className="font-medium" style={{ color: "#1A2E1A" }}>₹{otpOrder.total_amount}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span style={{ color: "#6B7280" }}>Delivery Fee</span>
                <span className="font-medium" style={{ color: "#1A2E1A" }}>₹{otpOrder.delivery_fee}</span>
              </div>
              <div className="pt-2 flex justify-between" style={{ borderTop: `1px solid ${G.border}` }}>
                <span className="font-bold" style={{ color: "#1A2E1A" }}>Total to Collect</span>
                <span className="text-2xl font-black" style={{ color: G.primary }}>₹{otpOrder.total_amount + otpOrder.delivery_fee}</span>
              </div>
            </div>
          </div>

          {/* Payment Method Selection */}
          <div className="bg-white rounded-2xl p-4 space-y-3" style={{ border: "0.5px solid #e0d8c8" }}>
            <div className="font-semibold text-[#2a2a1a] text-sm">Payment Method</div>
            
            {!paymentMethod ? (
              <div className="space-y-2">
                <button
                  onClick={() => setPaymentMethod("cod")}
                  className="w-full p-4 rounded-xl border-2 border-[#e0d8c8] hover:border-[#2d5a27] transition-all text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
                      <span className="text-xl">💵</span>
                    </div>
                    <div>
                      <div className="font-semibold text-[#2a2a1a]">Cash on Delivery</div>
                      <div className="text-xs text-[#5a5a4a]">Collect cash from buyer</div>
                    </div>
                  </div>
                </button>
                
                {hasUPI && (
                  <button
                    onClick={() => setPaymentMethod("upi")}
                    className="w-full p-4 rounded-xl border-2 border-[#e0d8c8] hover:border-[#2d5a27] transition-all text-left"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center">
                        <span className="text-xl">📱</span>
                      </div>
                      <div>
                        <div className="font-semibold text-[#2a2a1a]">UPI Payment</div>
                        <div className="text-xs text-[#5a5a4a]">Buyer scans QR to pay seller</div>
                      </div>
                    </div>
                  </button>
                )}
              </div>
            ) : paymentMethod === "cod" ? (
              <div className="space-y-3">
                <div className="p-4 bg-green-50 border border-green-200 rounded-xl">
                  <div className="font-semibold text-green-800 text-sm mb-2">💵 Cash Collection</div>
                  <div className="text-xs text-green-700 mb-3">
                    Collect ₹{otpOrder.total_amount + otpOrder.delivery_fee} in cash from the buyer.
                  </div>
                  <button
                    onClick={handlePaymentCollected}
                    className="w-full h-11 bg-green-600 text-white font-bold rounded-lg text-sm"
                  >
                    Cash Received ✓
                  </button>
                </div>
                <button
                  onClick={() => setPaymentMethod(null)}
                  className="w-full text-center text-xs text-[#5a5a4a] underline"
                >
                  Change payment method
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl space-y-3">
                  <div className="font-semibold text-blue-800 text-sm">📱 UPI Payment</div>
                  <div className="text-xs text-blue-700">
                    Show this QR to the buyer to scan and pay the seller directly.
                  </div>
                  
                  <div className="text-center">
                    <div className="inline-block bg-white p-3 rounded-xl shadow-sm border border-blue-200">
                      <img
                        src={generateUPIQRCode(generateUPIPaymentURL(
                          sellerProfile?.upi_id || "",
                          sellerProfile?.shop_name || sellerProfile?.full_name || "",
                          otpOrder.total_amount + otpOrder.delivery_fee,
                          `Order ${otpOrder.id}`
                        ))}
                        alt="UPI QR Code"
                        className="w-48 h-48 object-contain"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Crect fill='%23f0f8ff' width='200' height='200'/%3E%3Ctext x='50%25' y='50%25' font-family='Arial' font-size='12' fill='%235a5a4a' text-anchor='middle' dy='.3em'%3EQR Code Loading...%3C/text%3E%3C/svg%3E";
                        }}
                      />
                    </div>
                  </div>

                  <div className="bg-white rounded-lg p-3 border border-blue-200">
                    <div className="text-[10px] font-bold text-blue-800 uppercase tracking-wider mb-1">UPI ID</div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm text-[#2a2a1a] font-semibold break-all">{sellerProfile?.upi_id}</span>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(sellerProfile?.upi_id || "");
                          showToast("UPI ID copied!", "success");
                        }}
                        className="text-xs text-blue-600 font-semibold underline shrink-0"
                      >
                        Copy
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-blue-800 uppercase tracking-wider mb-1 block">Enter Last 4 Digits of UPI Transaction ID</label>
                    <input
                      type="text"
                      placeholder="e.g. 1234"
                      value={upiTransactionId}
                      onChange={(e) => setUpiTransactionId(e.target.value.slice(0, 4))}
                      className="w-full h-10 bg-white border border-blue-200 rounded-lg px-3 text-sm font-mono"
                      maxLength={4}
                    />
                  </div>

                  <button
                    onClick={() => {
                      if (upiTransactionId.length === 4) {
                        handlePaymentCollected();
                      } else {
                        showToast("Please enter the last 4 digits of the transaction ID", "error");
                      }
                    }}
                    className="w-full h-11 bg-blue-600 text-white font-bold rounded-lg text-sm"
                  >
                    Verify & Complete
                  </button>
                </div>
                <button
                  onClick={() => {
                    setPaymentMethod(null);
                    setUpiTransactionId("");
                  }}
                  className="w-full text-center text-xs text-[#5a5a4a] underline"
                >
                  Change payment method
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Active delivery view - only show if not celebrating
  if (delivery && !celebrated) {
    return (
      <div className="min-h-screen bg-[#f5f0e8]" style={{ fontFamily: "Inter, sans-serif" }}>
        <div
          className="bg-white px-4 pt-12 pb-4"
          style={{ borderBottom: "0.5px solid #e0d8c8" }}
        >
          <div className="text-lg font-bold text-[#2a2a1a]">Active Delivery</div>
          <div className="text-[#5a5a4a] text-sm mt-0.5">{delivery.id}</div>
        </div>
        <div className="px-4 pt-5 space-y-4">
          <div
            className="bg-white rounded-2xl p-4"
            style={{ border: "0.5px solid #e0d8c8" }}
          >
            <div
              className="text-xs font-bold text-[#1a4a8a] bg-blue-50 rounded-full px-3 py-1 inline-block mb-3"
              style={{ border: "0.5px solid #bfdbfe" }}
            >
              OUT FOR DELIVERY
            </div>
            <div className="font-semibold text-[#2a2a1a] text-sm mb-1">
              Pick up from: {delivery.seller_name}
            </div>
            <div className="text-[#5a5a4a] text-sm mb-3">
              {delivery.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
            </div>
            
            {/* Buyer Contact Info */}
            <div className="bg-[#f0f8ff] rounded-lg p-3 mb-3 border border-blue-200">
              <div className="text-[10px] font-bold text-blue-800 uppercase tracking-wider mb-1">Buyer Contact</div>
              <div className="flex items-center justify-between">
                <span className="text-blue-900 font-semibold text-sm">{delivery.buyer_name}</span>
                <a
                  href={`tel:${delivery.buyer_phone}`}
                  className="bg-blue-600 text-white px-3 py-1 rounded-full text-xs font-semibold"
                >
                  📞 Call
                </a>
              </div>
              {(delivery.buyer_lat && delivery.buyer_lng) && (
                <div className="flex gap-2 mt-2">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${delivery.buyer_lat},${delivery.buyer_lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 bg-blue-50 text-blue-700 px-3 py-2 rounded-lg text-xs font-semibold text-center border border-blue-200"
                  >
                    🗺️ Get Directions
                  </a>
                  <a
                    href={`https://www.google.com/maps?q=${delivery.buyer_lat},${delivery.buyer_lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 bg-green-50 text-green-700 px-3 py-2 rounded-lg text-xs font-semibold text-center border border-green-200"
                  >
                    📍 View Location
                  </a>
                </div>
              )}
            </div>

            {delivery.delivery_address && (
              <div className="flex items-start gap-1.5 text-[#5a5a4a] text-sm">
                <MapPin size={13} className="mt-0.5 flex-shrink-0" />
                <span>{delivery.delivery_address}</span>
              </div>
            )}
          </div>

          <div
            className="bg-white rounded-2xl p-5"
            style={{ border: "0.5px solid #e0d8c8" }}
          >
            <h3 className="text-[#2a2a1a] font-bold text-base mb-1">
              Confirm Delivery
            </h3>
            <p className="text-[#5a5a4a] text-sm mb-5">
              Ask the buyer for their 4-digit delivery OTP
            </p>
            <OtpInput length={4} onComplete={handleOtp} resetKey={resetKey} />
            {otpErr && (
              <p className="text-center text-[#dc2626] text-sm mt-3">
                Wrong OTP. Ask the buyer again.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Main volunteer screen
  return (
    <div className="min-h-screen" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Green header */}
      <div className="px-4 pt-5 pb-4" style={{ background: G.primary }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0"
              style={{ background: "rgba(255,255,255,0.20)" }}>
              <span className="text-white font-bold">{user ? initials(user.full_name) : "?"}</span>
            </div>
            <div>
              <div className="text-white font-bold text-base" style={{ fontFamily: "Outfit, sans-serif" }}>{user?.full_name}</div>
              <div className="text-white/60 text-xs">Delivery Volunteer</div>
            </div>
          </div>
          <button onClick={onLogout} className="text-xs px-3 py-1.5 rounded-xl font-semibold"
            style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>Sign out</button>
        </div>
      </div>

      {activeTab === "deliveries" ? (
        /* ── DELIVERIES TAB ─ original content, untouched ── */
        <div className="px-4 pt-5 pb-32 space-y-5">
          <button
            onClick={toggleActive}
            className={`w-full h-14 rounded-full font-bold text-base flex items-center justify-center gap-3 transition-all ${
              active ? "bg-[#2d5a27] text-white" : "bg-white text-[#5a5a4a]"
            }`}
            style={{ border: active ? "none" : "0.5px solid #e0d8c8" }}
          >
            <span>{active ? "🟢" : "🔴"}</span>
            <span>{active ? "Active — Accepting deliveries" : "Offline — Tap to go active"}</span>
          </button>

          {!active ? (
            <div className="flex flex-col items-center py-10 text-center">
              <svg viewBox="0 0 220 150" className="w-52 h-auto mb-6" fill="none" xmlns="http://www.w3.org/2000/svg">
                <ellipse cx="110" cy="138" rx="80" ry="8" fill="#e0d8c8" />
                <rect x="70" y="68" width="80" height="42" rx="12" fill="#c47c1a" />
                <rect x="120" y="52" width="28" height="26" rx="6" fill="#e8d5b0" />
                <rect x="118" y="50" width="8" height="14" rx="3" fill="#5a5a4a" />
                <rect x="138" y="50" width="8" height="10" rx="3" fill="#5a5a4a" />
                <rect x="68" y="62" width="50" height="12" rx="6" fill="#2d5a27" />
                <rect x="148" y="78" width="8" height="26" rx="3" fill="#5a5a4a" />
                <rect x="60" y="82" width="6" height="22" rx="3" fill="#5a5a4a" />
                <circle cx="75" cy="114" r="18" fill="#2a2a1a" />
                <circle cx="75" cy="114" r="10" fill="#5a5a4a" />
                <circle cx="75" cy="114" r="4" fill="#c8c4b8" />
                <circle cx="148" cy="114" r="18" fill="#2a2a1a" />
                <circle cx="148" cy="114" r="10" fill="#5a5a4a" />
                <circle cx="148" cy="114" r="4" fill="#c8c4b8" />
                <circle cx="98" cy="48" r="12" fill="#5a5a4a" />
                <rect x="88" y="58" width="20" height="18" rx="5" fill="#5a5a4a" />
              </svg>
              <p className="text-[#2a2a1a] font-semibold text-base">{"You're offline"}</p>
              <p className="text-[#5a5a4a] text-sm mt-1">Go active to see nearby delivery requests</p>
            </div>
          ) : (
            <>
              {myDeliveries.length > 0 && (
                <div className="space-y-3">
                  <p className="text-[#2a2a1a] text-sm font-bold">
                    My Active Deliveries ({myDeliveries.length})
                  </p>
                  {myDeliveries.map((order) => (
                    <div
                      key={order.id}
                      className="bg-white rounded-2xl p-4 space-y-2"
                      style={{ border: "1.5px solid #1a4a8a" }}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="text-[#2a2a1a] font-semibold text-sm">{order.id}</span>
                          <div className="text-[#5a5a4a] text-xs mt-0.5">From: {order.seller_name}</div>
                        </div>
                        <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 text-[#1a4a8a]" style={{ border: "0.5px solid #bfdbfe" }}>
                          OUT FOR DELIVERY
                        </span>
                      </div>
                      <div className="text-[#5a5a4a] text-xs">
                        {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
                      </div>
                          <div className="bg-[#f0f8ff] rounded-lg p-3 space-y-2 border border-blue-200">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-blue-900 font-semibold text-sm">{order.buyer_name}</span>
                              {order.buyer_phone && (
                                <a
                                  href={`tel:${order.buyer_phone}`}
                                  className="bg-blue-600 text-white px-3 py-1 rounded-full text-xs font-semibold"
                                >
                                  📞 Call
                                </a>
                              )}
                            </div>
                            {order.delivery_address && (
                              <div className="flex items-start gap-1.5 text-[#5a5a4a] text-xs">
                                <MapPin size={11} className="mt-0.5 flex-shrink-0" />
                                <span>{order.delivery_address}</span>
                              </div>
                            )}
                            {order.buyer_lat && order.buyer_lng && (
                              <div className="space-y-2">
                                <iframe
                                  title={`Map preview for ${order.id}`}
                                  src={buildMiniMapEmbedUrl(order.buyer_lat, order.buyer_lng)}
                                  className="w-full h-32 rounded-lg border border-blue-200"
                                  loading="lazy"
                                />
                                <a
                                  href={buildGoogleDirectionsUrl(order.buyer_lat, order.buyer_lng)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 bg-white text-blue-700 px-3 py-1.5 rounded-full text-xs font-semibold border border-blue-200"
                                >
                                  🗺️ Open location
                                </a>
                              </div>
                            )}
                          </div>
                      {order.delivery_address && (
                        <div className="flex items-center gap-1 text-[#5a5a4a] text-xs">
                          <MapPin size={11} />
                          <span>{order.delivery_address}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[#2d5a27] font-bold">₹{order.total_amount}</span>
                        <button
                          onClick={() => setOtpOrder(order)}
                          className="h-10 px-5 bg-[#2d5a27] text-white rounded-full text-sm font-semibold cursor-pointer"
                        >
                          Confirm Delivery
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {nearbyPendingOrders.length === 0 ? (
                <div className="text-center py-14">
                  <div className="text-4xl mb-3">🛵</div>
                  <p className="text-[#2a2a1a] font-semibold">No pending orders nearby</p>
                  <p className="text-[#5a5a4a] text-sm mt-1">{"We'll notify you when there's a pickup"}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-[#5a5a4a] text-sm font-semibold">
                    {nearbyPendingOrders.length} pending order{nearbyPendingOrders.length !== 1 ? "s" : ""} available
                  </p>
                  {nearbyPendingOrders.map((order) => {
                    const alreadyAccepted = myDeliveries.some((d) => d.id === order.id);
                    const sLat = order.seller_lat ?? products.find((p) => p.seller_id === order.seller_id)?.latitude ?? FALLBACK_LAT;
                    const sLng = order.seller_lng ?? products.find((p) => p.seller_id === order.seller_id)?.longitude ?? FALLBACK_LNG;
                    const distanceVal = haversine(userLat, userLng, sLat, sLng).toFixed(1);
                    return (
                      <div
                        key={order.id}
                        className="bg-white rounded-2xl p-4 space-y-2"
                        style={{ border: "0.5px solid #e0d8c8", opacity: alreadyAccepted ? 0.5 : 1 }}
                      >
                        <div className="flex items-start justify-between">
                          <div>
                            <span className="text-[#2a2a1a] font-semibold text-sm">{order.id}</span>
                            <div className="text-[#5a5a4a] text-xs mt-0.5">
                              From: {order.seller_name} <span className="text-[#2d5a27] font-semibold">({distanceVal} km away)</span>
                            </div>
                          </div>
                          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700" style={{ border: "0.5px solid #fde68a" }}>
                            PENDING
                          </span>
                        </div>
                        <div className="text-[#5a5a4a] text-xs">
                          {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
                        </div>
                        <div className="bg-[#f0f8ff] rounded-lg p-3 space-y-2 border border-blue-200">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-blue-900 font-semibold text-sm">{order.buyer_name}</span>
                            {order.buyer_phone && (
                              <a
                                href={`tel:${order.buyer_phone}`}
                                className="bg-blue-600 text-white px-3 py-1 rounded-full text-xs font-semibold"
                              >
                                📞 Call
                              </a>
                            )}
                          </div>
                          {order.delivery_address && (
                            <div className="flex items-start gap-1.5 text-[#5a5a4a] text-xs">
                              <MapPin size={11} className="mt-0.5 flex-shrink-0" />
                              <span>{order.delivery_address}</span>
                            </div>
                          )}
                          {order.buyer_lat && order.buyer_lng && (
                            <a
                              href={buildGoogleDirectionsUrl(order.buyer_lat, order.buyer_lng)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 underline text-xs"
                            >
                              📍 Open location
                            </a>
                          )}
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-[#2d5a27] font-bold">₹{order.total_amount}</span>
                          {!alreadyAccepted && (
                            <button
                              onClick={() => setSelectedOrder(order)}
                              className="h-10 px-5 bg-[#f5f0e8] text-[#2a2a1a] rounded-full text-sm font-semibold cursor-pointer"
                              style={{ border: "0.5px solid #e0d8c8" }}
                            >
                              View Details
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* ── EARNINGS TAB ── */
        <div className="px-4 pt-5 pb-32 space-y-4">
          {/* Summary cards */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white rounded-2xl p-4 flex flex-col gap-1" style={{ border: "0.5px solid #e0d8c8" }}>
              <div className="flex items-center gap-1.5 text-[#5a5a4a] text-[10px] font-bold uppercase tracking-wider">
                <TrendingUp size={11} />
                Total Earned
              </div>
              <div className="text-3xl font-bold text-[#2d5a27] mt-1">₹{totalEarnings}</div>
              <div className="text-[#5a5a4a] text-[11px]">All time</div>
            </div>
            <div className="bg-white rounded-2xl p-4 flex flex-col gap-1" style={{ border: "0.5px solid #e0d8c8" }}>
              <div className="flex items-center gap-1.5 text-[#5a5a4a] text-[10px] font-bold uppercase tracking-wider">
                <Clock size={11} />
                Today
              </div>
              <div className="text-3xl font-bold text-[#2d5a27] mt-1">₹{todayEarnings}</div>
              <div className="text-[#5a5a4a] text-[11px]">
                {new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
              </div>
            </div>
          </div>

          {/* Available balance + Withdraw */}
          <div className="bg-white rounded-2xl p-4 space-y-3" style={{ border: "0.5px solid #e0d8c8" }}>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[#5a5a4a] text-[10px] font-bold uppercase tracking-wider mb-0.5">
                  Available for Withdrawal
                </div>
                <div className="text-2xl font-bold text-[#2a2a1a]">₹{availableBalance}</div>
              </div>
              <Wallet size={28} color={canWithdraw ? "#2d5a27" : "#b0aa98"} strokeWidth={1.5} />
            </div>
            <button
              id="volunteer-withdraw-btn"
              onClick={() => canWithdraw && setShowWithdrawDialog(true)}
              disabled={!canWithdraw}
              className={`w-full h-12 rounded-full font-bold text-sm transition-all ${
                canWithdraw
                  ? "bg-[#2d5a27] text-white active:scale-[0.98]"
                  : "bg-[#f5f0e8] text-[#b0aa98] cursor-not-allowed"
              }`}
              style={{ border: canWithdraw ? "none" : "0.5px solid #e0d8c8" }}
            >
              Withdraw
            </button>
            {!canWithdraw && (
              <p className="text-center text-[#b0aa98] text-xs">
                Minimum ₹1000 required to withdraw
                {availableBalance > 0 && ` · ₹${1000 - availableBalance} more needed`}
              </p>
            )}
          </div>

          {/* Earnings history */}
          <div>
            <p className="text-[#2a2a1a] text-sm font-bold mb-3">Earnings History</p>
            {volunteerEarnings.length === 0 ? (
              <div className="text-center py-12">
                <div className="text-4xl mb-3">💰</div>
                <p className="text-[#2a2a1a] font-semibold">No earnings yet</p>
                <p className="text-[#5a5a4a] text-sm mt-1">Complete a delivery to start earning</p>
              </div>
            ) : (
              <div className="space-y-2">
                {volunteerEarnings.map((earning) => (
                  <div
                    key={earning.id}
                    className="bg-white rounded-2xl px-4 py-3 flex items-center justify-between"
                    style={{ border: "0.5px solid #e0d8c8" }}
                  >
                    <div>
                      <div className="text-[#2a2a1a] text-sm font-semibold">{earning.order_id}</div>
                      <div className="text-[#5a5a4a] text-xs mt-0.5">
                        {new Date(earning.earned_at).toLocaleDateString("en-IN", {
                          day: "numeric", month: "short", year: "numeric",
                        })}
                        {" · "}
                        {new Date(earning.earned_at).toLocaleTimeString("en-IN", {
                          hour: "2-digit", minute: "2-digit",
                        })}
                      </div>
                    </div>
                    <div className="text-[#2d5a27] font-bold text-base">+₹{earning.amount}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Withdrawals history */}
          {volunteerWithdrawals.length > 0 && (
            <div>
              <p className="text-[#2a2a1a] text-sm font-bold mb-3">Withdrawal Requests</p>
              <div className="space-y-2">
                {volunteerWithdrawals.map((w) => {
                  const badgeClass =
                    w.status === "paid"
                      ? "bg-green-50 text-[#2d5a27] border-green-200"
                      : w.status === "approved"
                      ? "bg-blue-50 text-[#1a4a8a] border-blue-200"
                      : "bg-amber-50 text-amber-700 border-amber-200";
                  return (
                    <div
                      key={w.id}
                      className="bg-white rounded-2xl px-4 py-3 flex items-center justify-between"
                      style={{ border: "0.5px solid #e0d8c8" }}
                    >
                      <div>
                        <div className="text-[#2a2a1a] text-sm font-semibold">₹{w.amount}</div>
                        <div className="text-[#5a5a4a] text-xs mt-0.5">
                          {new Date(w.requested_at).toLocaleDateString("en-IN", {
                            day: "numeric", month: "short", year: "numeric",
                          })}
                        </div>
                      </div>
                      <span className={`text-xs font-bold px-2.5 py-1 rounded-full border capitalize ${badgeClass}`}>
                        {w.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Order Detail Sheet */}
      {selectedOrder && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end" onClick={() => setSelectedOrder(null)}>
          <div className="bg-white w-full rounded-t-3xl max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 bg-white pt-4 pb-3 px-5" style={{ borderBottom: "0.5px solid #e0d8c8" }}>
              <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto mb-3" />
              <div className="flex items-center justify-between">
                <h3 className="text-[#2a2a1a] font-bold text-base">Order Details</h3>
                <button onClick={() => setSelectedOrder(null)}>
                  <X size={20} color="#5a5a4a" />
                </button>
              </div>
            </div>

            <div className="px-5 pt-4 pb-8 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[#2a2a1a] font-bold text-sm">{selectedOrder.id}</div>
                  <div className="text-[#5a5a4a] text-xs mt-0.5">{timeAgo(selectedOrder.created_at)}</div>
                </div>
                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700" style={{ border: "0.5px solid #fde68a" }}>PENDING</span>
              </div>

              <div className="bg-[#f5f0e8] rounded-xl p-3" style={{ border: "0.5px solid #e0d8c8" }}>
                <div className="text-[10px] font-bold text-[#5a5a4a] uppercase tracking-wider mb-1">Pick up from</div>
                <div className="text-[#2a2a1a] font-semibold text-sm">
                  {selectedOrder.seller_name}
                  {(() => {
                    const sLat = selectedOrder.seller_lat ?? products.find((p) => p.seller_id === selectedOrder.seller_id)?.latitude ?? FALLBACK_LAT;
                    const sLng = selectedOrder.seller_lng ?? products.find((p) => p.seller_id === selectedOrder.seller_id)?.longitude ?? FALLBACK_LNG;
                    const distanceVal = haversine(userLat, userLng, sLat, sLng).toFixed(1);
                    return <span className="text-[#2d5a27] font-bold ml-2">({distanceVal} km away)</span>;
                  })()}
                </div>
              </div>

              <div className="bg-[#f5f0e8] rounded-xl p-3 space-y-2" style={{ border: "0.5px solid #e0d8c8" }}>
                <div className="text-[10px] font-bold text-[#5a5a4a] uppercase tracking-wider">Items</div>
                {selectedOrder.items.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between text-sm">
                    <span className="text-[#2a2a1a]">{item.product_name} <span className="text-[#5a5a4a]">×{item.quantity}</span></span>
                    <span className="text-[#2d5a27] font-semibold">₹{item.unit_price * item.quantity}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-1 border-t border-[#e0d8c8]">
                  <span className="text-[#2a2a1a] font-bold text-sm">Total</span>
                  <span className="text-[#2d5a27] font-bold">₹{selectedOrder.total_amount}</span>
                </div>
              </div>

              {selectedOrder.delivery_address && (
                <div className="bg-[#f5f0e8] rounded-xl p-3" style={{ border: "0.5px solid #e0d8c8" }}>
                  <div className="text-[10px] font-bold text-[#5a5a4a] uppercase tracking-wider mb-1">Deliver to</div>
                  <div className="flex items-start gap-2 text-sm text-[#2a2a1a]">
                    <MapPin size={14} className="mt-0.5 flex-shrink-0 text-[#2d5a27]" />
                    <span>{selectedOrder.delivery_address}</span>
                  </div>
                </div>
              )}

              <div className="bg-[#f5f0e8] rounded-xl p-3" style={{ border: "0.5px solid #e0d8c8" }}>
                <div className="text-[10px] font-bold text-[#5a5a4a] uppercase tracking-wider mb-1">Buyer Contact & Location</div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[#2a2a1a] font-semibold text-sm">{selectedOrder.buyer_name}</span>
                    <a
                      href={`tel:${selectedOrder.buyer_phone}`}
                      className="flex items-center gap-1 bg-[#2d5a27] text-white px-3 py-1 rounded-full text-xs font-semibold"
                    >
                      📞 Call
                    </a>
                  </div>
                  {(selectedOrder.buyer_lat && selectedOrder.buyer_lng) && (
                    <div className="flex items-center gap-2">
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${selectedOrder.buyer_lat},${selectedOrder.buyer_lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 bg-blue-50 text-blue-700 px-3 py-1 rounded-full text-xs font-semibold border border-blue-200"
                      >
                        🗺️ Get Directions
                      </a>
                      <a
                        href={`https://www.google.com/maps?q=${selectedOrder.buyer_lat},${selectedOrder.buyer_lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 bg-green-50 text-green-700 px-3 py-1 rounded-full text-xs font-semibold border border-green-200"
                      >
                        📍 View on Map
                      </a>
                    </div>
                  )}
                  {selectedOrder.buyer_phone && (
                    <div className="text-xs text-[#5a5a4a]">
                      Phone: {selectedOrder.buyer_phone}
                    </div>
                  )}
                </div>
              </div>

              <button
                onClick={() => handleAccept(selectedOrder)}
                className="w-full h-14 bg-[#2d5a27] text-white font-bold rounded-full text-base active:scale-[0.98] transition-transform"
              >
                Accept This Delivery 🛵
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Withdraw Confirm Dialog */}
      {showWithdrawDialog && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-end"
          onClick={() => !withdrawing && setShowWithdrawDialog(false)}
        >
          <div className="bg-white w-full rounded-t-3xl p-6" onClick={(e) => e.stopPropagation()}>
            <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto mb-5" />
            <div className="flex items-center justify-center w-14 h-14 bg-[#f5f0e8] rounded-full mx-auto mb-4" style={{ border: "0.5px solid #e0d8c8" }}>
              <Wallet size={24} color="#2d5a27" />
            </div>
            <h3 className="text-[#2a2a1a] font-bold text-lg text-center mb-1">Confirm Withdrawal</h3>
            <p className="text-[#5a5a4a] text-sm text-center mb-2">Request a withdrawal of</p>
            <div className="text-3xl font-bold text-[#2d5a27] text-center mb-1">
              ₹{Math.min(availableBalance, 1000)}
            </div>
            <p className="text-[#b0aa98] text-xs text-center mb-6">
              Capped at ₹1000 per request (prototype phase)
            </p>
            <div className="bg-[#f5f0e8] rounded-xl p-3 mb-6 text-xs text-[#5a5a4a] text-center" style={{ border: "0.5px solid #e0d8c8" }}>
              This submits a request. Our team will process it within 2–3 business days.
            </div>
            <button
              id="volunteer-withdraw-confirm-btn"
              onClick={handleWithdraw}
              disabled={withdrawing}
              className="w-full h-12 bg-[#2d5a27] text-white font-bold rounded-full mb-3 disabled:opacity-60"
            >
              {withdrawing ? "Submitting…" : "Submit Withdrawal Request"}
            </button>
            <button
              onClick={() => setShowWithdrawDialog(false)}
              disabled={withdrawing}
              className="w-full h-12 text-[#5a5a4a] font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ── Bottom Tab Bar ── */}
      <div className="fixed bottom-0 inset-x-0 h-16 bg-white flex items-center justify-around z-40 bottom-nav-safe"
        style={{ borderTop: `1px solid ${G.border}`, boxShadow: "0 -4px 24px rgba(30,77,43,0.07)" }}>
        <button id="volunteer-tab-deliveries" onClick={() => setActiveTab("deliveries")}
          className="flex flex-col items-center gap-[3px] px-6">
          <Truck size={22} color={activeTab === "deliveries" ? G.primary : "#9CA3AF"}
            strokeWidth={activeTab === "deliveries" ? 2.5 : 1.8} />
          <span className="text-[11px] font-semibold" style={{ color: activeTab === "deliveries" ? G.primary : "#9CA3AF" }}>Deliveries</span>
          {activeTab === "deliveries" && <span className="w-1 h-1 rounded-full" style={{ background: G.primary }} />}
        </button>
        <button id="volunteer-tab-earnings" onClick={() => setActiveTab("earnings")}
          className="flex flex-col items-center gap-[3px] px-6">
          <Wallet size={22} color={activeTab === "earnings" ? G.primary : "#9CA3AF"}
            strokeWidth={activeTab === "earnings" ? 2.5 : 1.8} />
          <span className="text-[11px] font-semibold" style={{ color: activeTab === "earnings" ? G.primary : "#9CA3AF" }}>Earnings</span>
          {activeTab === "earnings" && <span className="w-1 h-1 rounded-full" style={{ background: G.primary }} />}
        </button>
      </div>
    </div>
  );
}

// ─── Volunteer Registration Form ──────────────────────────────────────────────
function VolunteerRegistrationForm({
  user,
  navigate,
  showToast,
  onLogout,
}: {
  user: Profile | null;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
  onLogout: () => void;
}) {
  const [availability, setAvailability] = useState<"full_time" | "part_time">("full_time");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [idFile, setIdFile] = useState<File | null>(null);
  const [licenseFile, setLicenseFile] = useState<File | null>(null);
  const [volunteerUpiId, setVolunteerUpiId] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!ageConfirmed) {
      showToast("Please confirm you are 18+ and have a valid license", "error");
      return;
    }
    if (!idFile || !licenseFile) {
      showToast("Please upload both ID document and Driving License", "error");
      return;
    }
    if (!volunteerUpiId.trim()) {
      showToast("Please enter your UPI ID to receive earnings", "error");
      return;
    }
    // Basic UPI ID validation
    const upiRegex = /^[\w.-]+@[\w.-]+$/;
    if (!upiRegex.test(volunteerUpiId.trim())) {
      showToast("Please enter a valid UPI ID (e.g., yourname@paytm)", "error");
      return;
    }

    setLoading(true);
    try {
      showToast("Compressing and uploading documents...", "success");
      const [idDocUrl, licenseDocUrl] = await Promise.all([
        uploadDocument(user.id, "id_doc", idFile),
        uploadDocument(user.id, "license_doc", licenseFile),
      ]);

      await updateDoc(doc(db, "profiles", user.id), {
        status: "pending",
        availability,
        ageConfirmed,
        idDocUrl,
        licenseDocUrl,
        volunteer_upi_id: volunteerUpiId.trim(),
        submittedAt: new Date().toISOString(),
      });

      showToast("Application submitted successfully!", "success");
      navigate("volunteer-review");
    } catch (err: any) {
      console.error("Error submitting volunteer form:", err);
      showToast("Submission failed: " + err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Green header */}
      <div className="px-4 pt-5 pb-4 flex items-center justify-between" style={{ background: G.primary }}>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-[10px] overflow-hidden flex-shrink-0">
            <img src={logo} alt="logo" className="w-full h-full object-cover" />
          </div>
          <span className="text-xl font-black text-white tracking-tight" style={{ fontFamily: "Outfit, sans-serif" }}>kavala</span>
        </div>
        <button onClick={onLogout} className="text-xs px-3 py-1.5 rounded-xl font-semibold"
          style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>Sign out</button>
      </div>

      <div className="flex-1 px-5 py-6 overflow-y-auto space-y-5">
        <div>
          <h1 className="text-2xl font-black" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Volunteer Verification</h1>
          <p className="text-xs mt-1" style={{ color: "#6B7280" }}>Complete your registration to start delivering orders</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Availability */}
          <div className="space-y-2">
            <label className="text-[#2a2a1a] text-xs font-semibold block">Select Availability</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setAvailability("full_time")}
                className={`p-4 rounded-2xl text-left border transition-all cursor-pointer ${
                  availability === "full_time" ? "border-2 border-[#2d5a27] bg-white shadow-sm" : "border-[#e0d8c8] bg-white/60"
                }`}
              >
                <div className="font-bold text-sm text-[#2a2a1a]">Full-time ⚡</div>
                <div className="text-[11px] text-[#5a5a4a] mt-1 leading-tight">Available any time of the day for delivery</div>
              </button>
              <button
                type="button"
                onClick={() => setAvailability("part_time")}
                className={`p-4 rounded-2xl text-left border transition-all cursor-pointer ${
                  availability === "part_time" ? "border-2 border-[#2d5a27] bg-white shadow-sm" : "border-[#e0d8c8] bg-white/60"
                }`}
              >
                <div className="font-bold text-sm text-[#2a2a1a]">Part-time 🛵</div>
                <div className="text-[11px] text-[#5a5a4a] mt-1 leading-tight">Deliver on weekends or evening hours</div>
              </button>
            </div>
          </div>

          {/* Age Checkbox */}
          <label className="flex items-start gap-3 p-4 bg-white rounded-2xl cursor-pointer" style={{ border: "0.5px solid #e0d8c8" }}>
            <input
              type="checkbox"
              checked={ageConfirmed}
              onChange={(e) => setAgeConfirmed(e.target.checked)}
              className="mt-1 accent-[#2d5a27] w-4 h-4 cursor-pointer"
            />
            <div className="text-xs text-[#2a2a1a] leading-snug">
              I confirm that I am <strong className="text-[#2d5a27]">18 years of age or older</strong> and possess a valid driving license for two-wheeler vehicles in India.
            </div>
          </label>

          {/* ID Upload */}
          <div className="space-y-1.5">
            <label className="text-[#2a2a1a] text-xs font-semibold block">Government ID Document</label>
            <div
              className="relative bg-white rounded-2xl p-5 border-dashed border-2 border-[#e0d8c8] hover:border-[#2d5a27] transition-colors flex flex-col items-center justify-center cursor-pointer text-center"
            >
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setIdFile(e.target.files?.[0] || null)}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
              <Camera size={24} className="text-[#c47c1a] mb-2" />
              {idFile ? (
                <div>
                  <span className="text-xs font-semibold text-[#2d5a27] block">Selected: {idFile.name}</span>
                  <span className="text-[10px] text-[#5a5a4a] mt-0.5 block">{(idFile.size / 1024).toFixed(0)} KB</span>
                </div>
              ) : (
                <div>
                  <span className="text-xs font-semibold text-[#2a2a1a] block">Upload Aadhaar / PAN / Passport</span>
                  <span className="text-[10px] text-[#5a5a4a] mt-0.5 block">PNG, JPG up to 5MB</span>
                </div>
              )}
            </div>
          </div>

          {/* License Upload */}
          <div className="space-y-1.5">
            <label className="text-[#2a2a1a] text-xs font-semibold block">Driving License</label>
            <div
              className="relative bg-white rounded-2xl p-5 border-dashed border-2 border-[#e0d8c8] hover:border-[#2d5a27] transition-colors flex flex-col items-center justify-center cursor-pointer text-center"
            >
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setLicenseFile(e.target.files?.[0] || null)}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
              <FileText size={24} className="text-[#c47c1a] mb-2" />
              {licenseFile ? (
                <div>
                  <span className="text-xs font-semibold text-[#2d5a27] block">Selected: {licenseFile.name}</span>
                  <span className="text-[10px] text-[#5a5a4a] mt-0.5 block">{(licenseFile.size / 1024).toFixed(0)} KB</span>
                </div>
              ) : (
                <div>
                  <span className="text-xs font-semibold text-[#2a2a1a] block">Upload Driving License (DL)</span>
                  <span className="text-[10px] text-[#5a5a4a] mt-0.5 block">PNG, JPG up to 5MB</span>
                </div>
              )}
            </div>
          </div>

          {/* UPI ID for Earnings */}
          <div className="space-y-1.5">
            <label className="text-[#2a2a1a] text-xs font-semibold block">UPI ID for Receiving Earnings</label>
            <input
              type="text"
              placeholder="e.g. yourname@paytm, 9876543210@upi"
              value={volunteerUpiId}
              onChange={(e) => setVolunteerUpiId(e.target.value.toLowerCase())}
              className="w-full h-11 bg-white rounded-xl px-4 text-[#2a2a1a] text-sm outline-none font-mono focus:border-[#2d5a27]"
              style={{ border: "0.5px solid #e0d8c8" }}
            />
            <p className="text-[#5a5a4a] text-[10px]">
              💰 Your delivery earnings will be transferred to this UPI ID
            </p>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-12 bg-[#2d5a27] text-white font-bold rounded-full text-sm mt-3 disabled:opacity-60 transition-all hover:shadow-md cursor-pointer flex items-center justify-center gap-2"
          >
            {loading ? "Submitting Application..." : "Submit Application"}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Volunteer Application Review Screen ──────────────────────────────────────
function VolunteerReviewScreen({ user, onLogout }: { user: Profile | null; onLogout: () => void }) {
  const isRejected = user?.status === "rejected";

  const handleReapply = async () => {
    if (!user) return;
    try {
      await updateDoc(doc(db, "profiles", user.id), { status: null, rejectionReason: null });
    } catch (err) { console.error("Error resetting application status:", err); }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Green header */}
      <div className="px-4 pt-5 pb-4 flex items-center justify-between" style={{ background: G.primary }}>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-[10px] overflow-hidden flex-shrink-0">
            <img src={logo} alt="logo" className="w-full h-full object-cover" />
          </div>
          <span className="text-xl font-black text-white tracking-tight" style={{ fontFamily: "Outfit, sans-serif" }}>kavala</span>
        </div>
        <button onClick={onLogout} className="text-xs px-3 py-1.5 rounded-xl font-semibold"
          style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>Sign out</button>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center px-6 text-center space-y-6">
        {isRejected ? (
          <>
            <div className="w-16 h-16 rounded-full flex items-center justify-center animate-bounce"
              style={{ background: "rgba(220,38,38,0.10)" }}>
              <AlertTriangle size={32} color="#DC2626" />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-black" style={{ color: "#1A2E1A", fontFamily: "Outfit, sans-serif" }}>Application Rejected</h2>
              <p className="text-sm" style={{ color: "#6B7280" }}>Unfortunately, your application was not approved by the administrator.</p>
            </div>
            {user?.rejectionReason && (
              <div className="w-full max-w-sm rounded-3xl p-4 text-left space-y-1"
                style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
                <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: A.dark }}>Reason for Rejection</div>
                <div className="text-sm italic" style={{ color: "#1A2E1A" }}>"{user.rejectionReason}"</div>
              </div>
            )}
            <button onClick={handleReapply}
              className="w-full max-w-xs py-4 font-bold rounded-2xl text-white text-sm"
              style={{ background: G.primary, boxShadow: "0 6px 22px rgba(30,77,43,0.28)" }}>
              Update Documents & Re-apply
            </button>
          </>
        ) : (
          <>
            <div className="w-16 h-16 rounded-full flex items-center justify-center"
              style={{ background: G.surface }}>
              <Clock size={32} color={G.primary} className="animate-pulse" />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-black" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Application Under Review</h2>
              <p className="text-sm leading-relaxed px-2" style={{ color: "#6B7280" }}>
                Thanks for applying, <strong style={{ color: G.primary }}>{user?.full_name?.split(" ")[0]}</strong>! Our team is verifying your documents.
              </p>
            </div>
            <div className="w-full max-w-sm rounded-3xl p-4 text-left"
              style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
              {[
                { label: "Submitted Name", value: user?.full_name },
                { label: "Availability", value: user?.availability === "full_time" ? "Full-Time ⚡" : "Part-Time 🛵" },
                { label: "Application Status", value: "Pending Verification" },
              ].map((row, i) => (
                <div key={i} className="py-2.5 flex justify-between items-center text-xs"
                  style={{ borderTop: i > 0 ? `1px solid ${G.border}` : "none" }}>
                  <span style={{ color: "#6B7280" }}>{row.label}</span>
                  <span className="font-bold" style={{ color: i === 2 ? A.dark : "#1A2E1A" }}>{row.value}</span>
                </div>
              ))}
            </div>
            <div className="text-[11px] italic animate-pulse" style={{ color: "#6B7280" }}>
              This page updates automatically upon review.
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Admin Dashboard Component ────────────────────────────────────────────────
function AdminPanel({
  onClose,
  showToast,
}: {
  onClose: () => void;
  showToast: (m: string, t?: "success" | "error") => void;
}) {
  const [volunteers, setVolunteers] = useState<Profile[]>([]);
  const [activeTab, setActiveTab] = useState<"pending" | "approved" | "rejected">("pending");
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    // Listen to real-time updates for all profiles that are volunteers
    const q = query(collection(db, "profiles"), where("role", "==", "VOLUNTEER"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: Profile[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Profile);
      });
      // Sort: pending first, then by name
      list.sort((a, b) => {
        if (a.status === b.status) return a.full_name.localeCompare(b.full_name);
        if (a.status === "pending" || !a.status) return -1;
        if (b.status === "pending" || !b.status) return 1;
        return 0;
      });
      setVolunteers(list);
    }, (err) => {
      console.error("Error fetching volunteers for admin:", err);
      showToast("Failed to fetch volunteer applications", "error");
    });
    return () => unsubscribe();
  }, [showToast]);

  const handleApprove = async (id: string) => {
    try {
      await updateDoc(doc(db, "profiles", id), {
        status: "approved",
        rejectionReason: null
      });
      showToast("Volunteer application approved!", "success");
    } catch (err: any) {
      showToast("Approval failed: " + err.message, "error");
    }
  };

  const handleRejectSubmit = async () => {
    if (!rejectId) return;
    if (!reason.trim()) {
      showToast("Please enter a reason for rejection", "error");
      return;
    }
    try {
      await updateDoc(doc(db, "profiles", rejectId), {
        status: "rejected",
        rejectionReason: reason.trim()
      });
      showToast("Application rejected.", "success");
      setRejectId(null);
      setReason("");
    } catch (err: any) {
      showToast("Rejection failed: " + err.message, "error");
    }
  };

  const filtered = volunteers.filter((v) => {
    if (activeTab === "pending") return v.status === "pending" || !v.status;
    return v.status === activeTab;
  });

  return (
    <div className="min-h-screen flex flex-col" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Header */}
      <div className="px-4 pt-5 pb-4 flex items-center justify-between" style={{ background: G.primary }}>
        <span className="text-white font-black text-lg" style={{ fontFamily: "Outfit, sans-serif" }}>🔑 Kavala Admin Panel</span>
        <button onClick={onClose} className="text-xs px-3 py-1.5 rounded-xl font-bold"
          style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>Exit Admin</button>
      </div>

      {/* Tabs */}
      <div className="bg-white px-4 py-2 flex gap-2" style={{ borderBottom: `1px solid ${G.border}` }}>
        {(["pending", "approved", "rejected"] as const).map((tab) => {
          const count = volunteers.filter(v => tab === "pending" ? (v.status === "pending" || !v.status) : v.status === tab).length;
          return (
            <button key={tab} onClick={() => setActiveTab(tab)}
              className="flex-1 py-2 text-xs font-bold rounded-xl capitalize transition-all cursor-pointer"
              style={{
                background: activeTab === tab ? G.primary : "transparent",
                color: activeTab === tab ? "#fff" : "#6B7280",
              }}>
              {tab} ({count})
            </button>
          );
        })}
      </div>

      {/* Volunteers List */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {filtered.length === 0 ? (
          <div className="text-center py-12 bg-white/50 rounded-2xl border border-[#e0d8c8] text-[#5a5a4a] text-sm">
            No applications in this category.
          </div>
        ) : (
          filtered.map((v) => (
            <div key={v.id} className="bg-white rounded-2xl p-4 border border-[#e0d8c8] space-y-4 hover:shadow-sm transition-shadow">
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="font-bold text-[#2a2a1a] text-base">{v.full_name || "Anonymous Volunteer"}</h3>
                  <p className="text-xs text-[#5a5a4a] mt-0.5">{v.phone || "No phone linked"}</p>
                </div>
                <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full uppercase ${
                  v.status === "approved" ? "bg-green-50 text-[#2d5a27] border border-green-200" : v.status === "rejected" ? "bg-red-50 text-red-700 border border-red-200" : "bg-amber-50 text-[#c47c1a] border border-amber-200"
                }`}>
                  {v.status || "pending"}
                </span>
              </div>

              {/* Application details */}
              <div className="grid grid-cols-2 gap-2 text-xs bg-[#f5f0e8]/50 p-2.5 rounded-xl border border-[#e0d8c8]/40">
                <div>
                  <span className="text-[#5a5a4a] block text-[10px]">Availability</span>
                  <span className="font-semibold text-[#2a2a1a] capitalize">{v.availability === "full_time" ? "Full-Time ⚡" : v.availability === "part_time" ? "Part-Time 🛵" : "Not set"}</span>
                </div>
                <div>
                  <span className="text-[#5a5a4a] block text-[10px]">Age Confirmed (18+)</span>
                  <span className="font-semibold text-[#2a2a1a]">{v.ageConfirmed ? "Yes ✓" : "No ✗"}</span>
                </div>
              </div>

              {/* Document Images */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-[#2a2a1a] block">Documents submitted:</span>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <span className="text-[10px] text-[#5a5a4a] block font-medium">Govt ID:</span>
                    {v.idDocUrl ? (
                      <div
                        onClick={() => setPreviewImage(v.idDocUrl || null)}
                        className="h-24 bg-[#f5f0e8] rounded-xl border border-[#e0d8c8] overflow-hidden cursor-pointer relative group flex items-center justify-center shadow-sm"
                      >
                        <img src={v.idDocUrl} alt="ID Document" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-semibold transition-opacity">
                          Click to View
                        </div>
                      </div>
                    ) : (
                      <div className="h-24 bg-[#f5f0e8] rounded-xl border border-[#e0d8c8] flex items-center justify-center text-xs text-[#b0aa98]">
                        Not Uploaded
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] text-[#5a5a4a] block font-medium">Driving License:</span>
                    {v.licenseDocUrl ? (
                      <div
                        onClick={() => setPreviewImage(v.licenseDocUrl || null)}
                        className="h-24 bg-[#f5f0e8] rounded-xl border border-[#e0d8c8] overflow-hidden cursor-pointer relative group flex items-center justify-center shadow-sm"
                      >
                        <img src={v.licenseDocUrl} alt="Driving License" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-semibold transition-opacity">
                          Click to View
                        </div>
                      </div>
                    ) : (
                      <div className="h-24 bg-[#f5f0e8] rounded-xl border border-[#e0d8c8] flex items-center justify-center text-xs text-[#b0aa98]">
                        Not Uploaded
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Actions */}
              {(v.status === "pending" || !v.status) && (
                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setRejectId(v.id)}
                    className="flex-1 h-10 border border-[#dc2626] text-[#dc2626] text-xs font-bold rounded-full transition-colors hover:bg-red-50 cursor-pointer"
                  >
                    Reject Application
                  </button>
                  <button
                    onClick={() => handleApprove(v.id)}
                    className="flex-1 h-10 bg-[#2d5a27] text-white text-xs font-bold rounded-full transition-colors hover:bg-[#20431b] cursor-pointer"
                  >
                    Approve Volunteer
                  </button>
                </div>
              )}

              {v.status === "rejected" && (
                <div className="pt-2 text-xs text-red-700 italic bg-red-50 p-3 rounded-xl border border-red-200 space-y-2">
                  <div><strong>Reason for Rejection:</strong> "{v.rejectionReason || "No reason given."}"</div>
                  <button
                    onClick={() => handleApprove(v.id)}
                    className="w-full h-9 bg-[#2d5a27] text-white font-bold rounded-full transition-colors hover:bg-[#20431b] cursor-pointer"
                  >
                    Override & Approve Volunteer
                  </button>
                </div>
              )}

              {v.status === "approved" && (
                <div className="pt-2 flex gap-3">
                  <button
                    onClick={() => setRejectId(v.id)}
                    className="flex-1 h-10 border border-[#dc2626] text-[#dc2626] text-xs font-bold rounded-full transition-colors hover:bg-red-50 cursor-pointer"
                  >
                    Revoke & Reject Application
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Image Preview Modal */}
      {previewImage && (
        <div className="fixed inset-0 bg-black/80 z-[100] flex flex-col items-center justify-center p-4">
          <button
            onClick={() => setPreviewImage(null)}
            className="absolute top-12 right-6 w-10 h-10 bg-white/20 hover:bg-white/40 text-white rounded-full flex items-center justify-center cursor-pointer"
          >
            <X size={20} />
          </button>
          <div className="max-w-full max-h-[80vh] overflow-hidden rounded-2xl border border-white/20">
            <img src={previewImage} alt="Preview Document" className="max-w-full max-h-[80vh] object-contain" />
          </div>
        </div>
      )}

      {/* Rejection Modal */}
      {rejectId && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end">
          <div className="bg-white w-full rounded-t-3xl p-6">
            <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto mb-5" />
            <h3 className="text-[#2a2a1a] font-bold text-lg mb-2">Reject Application</h3>
            <p className="text-[#5a5a4a] text-xs mb-4">Please provide a reason why this volunteer application is rejected.</p>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Driving License document is blurry/unreadable."
              className="w-full h-24 p-3 border border-[#e0d8c8] rounded-2xl text-sm outline-none focus:border-[#dc2626] mb-5 bg-[#f5f0e8]/50"
            />
            <div className="flex gap-3">
              <button
                className="flex-1 h-12 text-[#5a5a4a] font-medium cursor-pointer"
                onClick={() => {
                  setRejectId(null);
                  setReason("");
                }}
              >
                Cancel
              </button>
              <button
                className="flex-1 h-12 bg-[#dc2626] text-white font-semibold rounded-full disabled:opacity-60 cursor-pointer"
                disabled={!reason.trim()}
                onClick={handleRejectSubmit}
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}



// ─── Root App ─────────────────────────────────────────────────────────────────

interface ToastItem {
  id: string;
  message: string;
  type: "success" | "error";
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("login");
  const [user, setUser] = useState<Profile | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [sellers, setSellers] = useState<Profile[]>([]);
  const [reviews, setReviews] = useState<ShopReview[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [lang, setLang] = useState<"en" | "ml">("en");
  const [clearModal, setClearModal] = useState<Product | null>(null);
  const [volunteerEarnings, setVolunteerEarnings] = useState<Earning[]>([]);
  const [volunteerWithdrawals, setVolunteerWithdrawals] = useState<Withdrawal[]>([]);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      const id = Math.random().toString(36).slice(2);
      setToasts((p) => [...p, { id, message, type }]);
      setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 3000);
    },
    []
  );

  const navigate = useCallback((s: Screen) => setScreen(s), []);

  // Restore user session from localStorage or Firebase Auth on mount
  useEffect(() => {
    const saved = localStorage.getItem("kavala-user");
    if (saved) {
      try {
        const profile = JSON.parse(saved) as Profile;
        setUser(profile);
        if (profile.role === "ADMIN") {
          setScreen("admin-panel");
        } else if (profile.role === "BUYER") {
          setScreen("buyer-home");
        } else if (profile.role === "SELLER") {
          setScreen("seller-dashboard");
        } else if (profile.role === "VOLUNTEER") {
          if (profile.status === "approved") setScreen("volunteer-dashboard");
          else if (profile.status === "pending" || profile.status === "rejected") setScreen("volunteer-review");
          else setScreen("volunteer-registration");
        }
        return;
      } catch (e) {
        console.warn("Session restore warning:", e);
      }
    }

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        try {
          const profileDoc = await getDoc(doc(db, "profiles", firebaseUser.uid));
          if (profileDoc.exists()) {
            const profile = profileDoc.data() as Profile;
            setUser(profile);
            localStorage.setItem("kavala-user", JSON.stringify(profile));
            if (profile.role === "ADMIN") {
              setScreen("admin-panel");
            } else if (profile.role === "BUYER") {
              setScreen("buyer-home");
            } else if (profile.role === "SELLER") {
              setScreen("seller-dashboard");
            } else if (profile.role === "VOLUNTEER") {
              if (profile.status === "approved") setScreen("volunteer-dashboard");
              else if (profile.status === "pending" || profile.status === "rejected") setScreen("volunteer-review");
              else setScreen("volunteer-registration");
            }
          }
        } catch (err) {
          console.error("Error loading user profile:", err);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  // Sync products in real-time
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "products"), async (snapshot) => {
      const list: Product[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Product);
      });

      setProducts(list);
    }, (err) => {
      console.error("Error syncing products:", err);
    });
    return () => unsubscribe();
  }, []);

  // Sync sellers in real-time
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "profiles"), (snapshot) => {
      const list: Profile[] = [];
      snapshot.forEach((d) => {
        const p = { id: d.id, ...d.data() } as Profile;
        if (p.role === "SELLER") list.push(p);
      });
      setSellers(list);
    }, (err) => {
      console.error("Error syncing sellers:", err);
    });
    return () => unsubscribe();
  }, []);

  // Sync reviews in real-time
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "reviews"), (snapshot) => {
      const list: ShopReview[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as ShopReview);
      });
      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setReviews(list);
    }, (err) => {
      console.error("Error syncing reviews:", err);
    });
    return () => unsubscribe();
  }, []);

  const handleAddReview = useCallback(
    async (sellerId: string, rating: number, comment: string) => {
      if (!user) {
        showToast("Please log in to submit a review", "error");
        return;
      }
      const newReview: ShopReview = {
        id: `rev-${Date.now()}`,
        seller_id: sellerId,
        buyer_id: user.id,
        buyer_name: user.full_name || "Buyer",
        rating,
        comment: comment.trim(),
        created_at: new Date().toISOString(),
      };
      try {
        await addDoc(collection(db, "reviews"), newReview);
        showToast("Review submitted successfully! ⭐", "success");
      } catch (err: any) {
        showToast("Failed to submit review: " + err.message, "error");
      }
    },
    [user, showToast]
  );

  // Sync orders in real-time
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "orders"), (snapshot) => {
      const list: Order[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Order);
      });
      // Sort orders by created_at desc
      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setOrders(list);
    }, (err) => {
      console.error("Error syncing orders:", err);
    });
    return () => unsubscribe();
  }, []);

  // Sync volunteer earnings + withdrawals in real-time (scoped to this volunteer only)
  useEffect(() => {
    if (!user?.id || user.role !== "VOLUNTEER") return;

    const earningsQ = query(
      collection(db, "earnings"),
      where("volunteer_id", "==", user.id)
    );
    const unsubEarnings = onSnapshot(earningsQ, (snapshot) => {
      const list: Earning[] = [];
      snapshot.forEach((d) => list.push({ id: d.id, ...d.data() } as Earning));
      list.sort((a, b) => new Date(b.earned_at).getTime() - new Date(a.earned_at).getTime());
      setVolunteerEarnings(list);
      const total = list.reduce((s, e) => s + e.amount, 0);
      const todayStr = new Date().toISOString().slice(0, 10);
      const today = list
        .filter((e) => e.earned_at.slice(0, 10) === todayStr)
        .reduce((s, e) => s + e.amount, 0);
      try {
        localStorage.setItem("kavala-earnings-cache", JSON.stringify({ total, today }));
      } catch {}
    }, (err) => {
      console.error("Error syncing earnings:", err);
    });

    const withdrawalsQ = query(
      collection(db, "withdrawals"),
      where("volunteer_id", "==", user.id)
    );
    const unsubWithdrawals = onSnapshot(withdrawalsQ, (snapshot) => {
      const list: Withdrawal[] = [];
      snapshot.forEach((d) => list.push({ id: d.id, ...d.data() } as Withdrawal));
      list.sort((a, b) => new Date(b.requested_at).getTime() - new Date(a.requested_at).getTime());
      setVolunteerWithdrawals(list);
    }, (err) => {
      console.error("Error syncing withdrawals:", err);
    });

    return () => {
      unsubEarnings();
      unsubWithdrawals();
    };
  }, [user?.id, user?.role]);

  // Persist cart
  useEffect(() => {
    try {
      const saved = localStorage.getItem("kavala-cart");
      if (saved) setCart(JSON.parse(saved));
    } catch { }
  }, []);
  useEffect(() => {
    localStorage.setItem("kavala-cart", JSON.stringify(cart));
  }, [cart]);

  const handleLogin = useCallback(
    async (profile: Profile) => {
      const completeProfile: Profile = {
        ...profile,
        id: profile.id || `user_${Date.now()}`,
        phone: profile.phone || "new",
      };

      // Admin accounts are not stored in Firestore — just set local state and route.
      if (completeProfile.role === "ADMIN") {
        setUser(completeProfile);
        localStorage.setItem("kavala-user", JSON.stringify(completeProfile));
        navigate("admin-panel");
        return;
      }

      try {
        await setDoc(doc(db, "profiles", completeProfile.id), completeProfile);
        setUser(completeProfile);
        localStorage.setItem("kavala-user", JSON.stringify(completeProfile));
        showToast(`Welcome to kavala, ${completeProfile.full_name.split(" ")[0]}!`, "success");
        if (completeProfile.role === "BUYER") {
          navigate("buyer-home");
        } else if (completeProfile.role === "SELLER") {
          navigate("seller-dashboard");
        } else if (completeProfile.role === "VOLUNTEER") {
          // New volunteers (no status or status=pending/rejected) must go through
          // the registration form first; only approved volunteers reach the dashboard.
          if (completeProfile.status === "approved") {
            navigate("volunteer-dashboard");
          } else if (completeProfile.status === "pending" || completeProfile.status === "rejected") {
            navigate("volunteer-review");
          } else {
            // status is null/undefined — brand new volunteer, needs to fill the form
            navigate("volunteer-registration");
          }
        }
      } catch (err: any) {
        console.error("Error creating profile:", err);
        showToast("Failed to create profile: " + err.message, "error");
      }
    },
    [navigate, showToast]
  );

  const handleLogout = useCallback(async () => {
    try {
      try { await signOut(auth); } catch {}
      localStorage.removeItem("kavala-user");
      setUser(null);
      setCart([]);
      setScreen("login");
      showToast("Logged out successfully", "success");
    } catch (err: any) {
      showToast("Logout failed: " + err.message, "error");
    }
  }, [showToast, navigate]);

  const addToCart = useCallback(
    (product: Product) => {
      const isAvail = product.is_in_stock && (product.stock_quantity === undefined || product.stock_quantity > 0);
      if (!isAvail) {
        showToast(`${product.name} is Out of Stock!`, "error");
        return;
      }
      if (cart.length > 0 && cart[0].sellerId !== product.seller_id) {
        setClearModal(product);
        return;
      }
      const existing = cart.find((i) => i.productId === product.id);
      const existingQty = existing ? existing.quantity : 0;
      if (product.stock_quantity !== undefined && existingQty + 1 > product.stock_quantity) {
        showToast(`Only ${product.stock_quantity} available in stock!`, "error");
        return;
      }
      setCart((prev) => {
        if (existing) {
          return prev.map((i) =>
            i.productId === product.id ? { ...i, quantity: i.quantity + 1 } : i
          );
        }
        return [
          ...prev,
          {
            productId: product.id,
            productName: product.name,
            sellerId: product.seller_id,
            sellerName: product.seller_name,
            quantity: 1,
            unitPrice: product.price,
            imageUrl: product.image_url,
          },
        ];
      });
      showToast(`${product.name} added to Sanchi 🛒`);
    },
    [cart, showToast]
  );

  const updateQty = useCallback((productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) =>
          i.productId === productId ? { ...i, quantity: i.quantity + delta } : i
        )
        .filter((i) => i.quantity > 0)
    );
  }, []);

  const handlePlaceOrder = useCallback(
    async (address: string, location?: { lat?: number; lng?: number }) => {
      if (!user || cart.length === 0) return;
      const sellerId = cart[0].sellerId;
      let initialStatus: OrderStatus = "PENDING";
      let sellerProfile: Profile | null = null;

      try {
        const sellerDoc = await getDoc(doc(db, "profiles", sellerId));
        if (sellerDoc.exists()) {
          const sProf = sellerDoc.data() as Profile;
          sellerProfile = { ...sProf, id: sellerDoc.id };
          if (sProf.order_acceptance_mode === "PREBOOK") {
            initialStatus = "ORDER_REQUESTED";
          }
        } else {
          const demoSeller = Object.values(DEMO_PROFILES).find((p) => p.id === sellerId);
          if (demoSeller) {
            sellerProfile = demoSeller;
            if (demoSeller.order_acceptance_mode === "PREBOOK") {
              initialStatus = "ORDER_REQUESTED";
            }
          }
        }
      } catch (e) {
        console.warn("Could not fetch seller profile mode, checking demo fallback:", e);
        const demoSeller = Object.values(DEMO_PROFILES).find((p) => p.id === sellerId);
        if (demoSeller) {
          sellerProfile = demoSeller;
          if (demoSeller.order_acceptance_mode === "PREBOOK") {
            initialStatus = "ORDER_REQUESTED";
          }
        }
      }

      const otp = String(Math.floor(1000 + Math.random() * 9000));
      const id = `ORD-${otp}`;
      
      // Calculate delivery fee based on distance
      const buyerLat = location?.lat ?? user.latitude ?? FALLBACK_LAT;
      const buyerLng = location?.lng ?? user.longitude ?? FALLBACK_LNG;
      const sellerLat = sellerProfile?.latitude ?? FALLBACK_LAT;
      const sellerLng = sellerProfile?.longitude ?? FALLBACK_LNG;
      const distance = haversine(buyerLat, buyerLng, sellerLat, sellerLng);
      const deliveryFee = calculateDeliveryFee(distance);
      
      const order: Order = {
        id,
        buyer_id: user.id,
        seller_id: sellerId,
        seller_name: cart[0].sellerName,
        buyer_name: user.full_name,
        buyer_phone: user.phone,
        buyer_lat: buyerLat !== FALLBACK_LAT ? buyerLat : undefined,
        buyer_lng: buyerLng !== FALLBACK_LNG ? buyerLng : undefined,
        status: initialStatus,
        total_amount: cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0),
        delivery_fee: deliveryFee,
        delivery_address: address,
        otp,
        created_at: new Date().toISOString(),
        items: cart.map((i) => ({
          product_id: i.productId,
          product_name: i.productName,
          quantity: i.quantity,
          unit_price: i.unitPrice,
        })),
        seller_lat: sellerLat !== FALLBACK_LAT ? sellerLat : undefined,
        seller_lng: sellerLng !== FALLBACK_LNG ? sellerLng : undefined,
      };
      
      try {
        await setDoc(doc(db, "orders", id), order);
        setCart([]);
        
        if (initialStatus === "ORDER_REQUESTED") {
          showToast(`Order request ${id} sent! Waiting for seller confirmation.`, "success");
          navigate("profile");
        } else {
          await deductProductStock(order.items);
          showToast(`Order ${id} placed successfully!`, "success");
          navigate("profile");
        }
      } catch (err: any) {
        showToast("Failed to place order: " + err.message, "error");
      }
    },
    [user, cart, showToast, navigate]
  );

  const cartCount = cart.reduce((s, i) => s + i.quantity, 0);
  const cartTotal = cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0);

  const sharedProps = { user, navigate, showToast, lang, setLang };

  return (
    <div
      className="min-h-screen mx-auto"
      style={{ maxWidth: 430, background: G.pale, fontFamily: "Noto Sans, sans-serif" }}
    >
      <style>{`
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes bounce {
          0%, 100% { transform: translateY(0); }
          50%       { transform: translateY(-12px); }
        }
        input[type="number"]::-webkit-inner-spin-button,
        input[type="number"]::-webkit-outer-spin-button { -webkit-appearance: none; }
        input[type="number"] { -moz-appearance: textfield; }
        ::-webkit-scrollbar { display: none; }
      `}</style>

      <OfflineBanner />
      <InstallPromptBanner />

      {screen === "login" && (
        <LoginScreen onLogin={handleLogin} onSetTempUser={setUser} navigate={navigate} showToast={showToast} />
      )}
      {screen === "register" && (
        <RegisterScreen onRegister={handleLogin} navigate={navigate} showToast={showToast} tempUser={user} />
      )}
      {screen === "buyer-home" && (
        <BuyerHome
          {...sharedProps}
          products={products}
          sellers={sellers}
          reviews={reviews}
          cartCount={cartCount}
          addToCart={addToCart}
          onAddReview={handleAddReview}
        />
      )}
      {screen === "sanchi" && (
        <SanchiScreen
          {...sharedProps}
          cart={cart}
          cartTotal={cartTotal}
          cartCount={cartCount}
          updateQty={updateQty}
          onPlaceOrder={handlePlaceOrder}
        />
      )}
      {screen === "profile" && (
        <ProfileScreen
          {...sharedProps}
          orders={orders.filter((o) => o.buyer_id === user?.id)}
          onLogout={handleLogout}
        />
      )}
      {screen === "seller-dashboard" && (
        <SellerDashboard
          {...sharedProps}
          products={products.filter((p) => p.seller_id === user?.id)}
          orders={orders.filter((o) => o.seller_id === user?.id)}
          onToggleStock={async (id) => {
            try {
              const product = products.find((p) => p.id === id);
              if (product) {
                await updateDoc(doc(db, "products", id), {
                  is_in_stock: !product.is_in_stock
                });
                showToast("Stock status updated!", "success");
              }
            } catch (err: any) {
              showToast("Failed to update stock: " + err.message, "error");
            }
          }}
          onAddProduct={async (p) => {
            try {
              await addDoc(collection(db, "products"), {
                ...p,
                seller_id: user?.id,
                seller_name: user?.full_name || "Seller",
              });
              showToast("Product added successfully!", "success");
            } catch (err: any) {
              showToast("Failed to add product: " + err.message, "error");
            }
          }}
          onUpdateOrderStatus={async (id, s) => {
            try {
              const targetOrder = orders.find((o) => o.id === id);
              await updateDoc(doc(db, "orders", id), { status: s });
              if (s === "ACCEPTED" && targetOrder) {
                await deductProductStock(targetOrder.items);
                showToast("Order accepted & stock updated!", "success");
              } else {
                showToast(`Order status updated to ${s}!`, "success");
              }
            } catch (err: any) {
              showToast("Failed to update order status: " + err.message, "error");
            }
          }}
          onLogout={handleLogout}
        />
      )}
      {screen === "volunteer-dashboard" && (
        <VolunteerDashboard
          {...sharedProps}
          volunteerEarnings={volunteerEarnings}
          volunteerWithdrawals={volunteerWithdrawals}
          onWithdraw={async (amount) => {
            if (!user?.id) return;
            await addDoc(collection(db, "withdrawals"), {
              volunteer_id: user.id,
              amount,
              status: "requested",
              requested_at: new Date().toISOString(),
            });
          }}
          pendingOrders={orders.filter((o) => o.status === "PENDING")}
          products={products}
          sellers={sellers}
          readyOrders={orders.filter((o) => o.status === "READY")}
          onAccept={async (id) => {
            try {
              await updateDoc(doc(db, "orders", id), {
                status: "OUT_FOR_DELIVERY",
                volunteer_id: user?.id,
                volunteer_name: user?.full_name || "Volunteer"
              });
              showToast("Delivery accepted!", "success");
            } catch (err: any) {
              showToast("Failed to accept delivery: " + err.message, "error");
            }
          }}
          onComplete={async (id) => {
            try {
              await updateDoc(doc(db, "orders", id), { status: "COMPLETED" });
              // Record earnings for this delivery using the order's delivery fee
              if (user?.id) {
                await addDoc(collection(db, "earnings"), {
                  volunteer_id: user.id,
                  order_id: id,
                  amount: DELIVERY_EARNING,
                  earned_at: new Date().toISOString(),
                });
              }
              showToast("Order delivery completed!", "success");
            } catch (err: any) {
              showToast("Failed to complete delivery: " + err.message, "error");
            }
          }}
          onLogout={handleLogout}
        />
      )}
      {screen === "volunteer-registration" && (
        <VolunteerRegistrationForm
          user={user}
          navigate={navigate}
          showToast={showToast}
          onLogout={handleLogout}
        />
      )}
      {screen === "volunteer-review" && (
        <VolunteerReviewScreen
          user={user}
          onLogout={handleLogout}
        />
      )}
      {screen === "admin-panel" && (
        <AdminPanel
          onClose={() => navigate("login")}
          showToast={showToast}
        />
      )}

      {/* Clear cart modal */}
      {clearModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end">
          <div className="bg-white w-full rounded-t-3xl p-6">
            <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto mb-5" />
            <h3 className="text-[#2a2a1a] font-bold text-lg mb-2">
              Start a new cart?
            </h3>
            <p className="text-[#5a5a4a] text-sm mb-6">
              Your Sanchi has items from a different seller. Clear it to add this
              item.
            </p>
            <button
              className="w-full h-12 bg-[#2d5a27] text-white font-semibold rounded-full mb-3"
              onClick={() => {
                setCart([]);
                const p = clearModal;
                setClearModal(null);
                addToCart(p);
              }}
            >
              Clear cart and add
            </button>
            <button
              className="w-full h-12 text-[#5a5a4a] font-medium"
              onClick={() => setClearModal(null)}
            >
              Keep current cart
            </button>
          </div>
        </div>
      )}

      {/* Toast stack */}
      <div className="fixed top-6 inset-x-0 flex flex-col items-center gap-2 z-[60] pointer-events-none px-6">
        {toasts.map((t) => (
          <Toast key={t.id} message={t.message} type={t.type} />
        ))}
      </div>
    </div>
  );
}

declare global {
  interface Window {
    recaptchaVerifier: any;
  }
}

import { useState, useEffect, useRef, useCallback } from "react";
import {
  ShoppingBag, Home, User, MapPin, Plus, Minus, X, Check,
  ArrowLeft, Camera, Edit3, Package, Truck, Bell,
  Clock, FileText, CheckCircle2, AlertTriangle, ShieldCheck, LogOut,
  Wallet, TrendingUp,
  Search, Star, Store, MessageSquare,
} from "lucide-react";
import logo from "../assets/logo.jpg";
import { auth, db } from "../firebase";
import {
  signInAnonymously,
  onAuthStateChanged,
  signOut
} from "firebase/auth";
import {
  doc,
  getDoc,
  setDoc,
  updateDoc,
  collection,
  onSnapshot,
  addDoc,
  query,
  where,
  getDocs,
} from "firebase/firestore";

// Firebase Storage removed — images are now uploaded via Cloudinary

// ─── Types ────────────────────────────────────────────────────────────────────

type Screen =
  | "login" | "register"
  | "buyer-home" | "sanchi" | "profile"
  | "seller-dashboard"
  | "volunteer-dashboard"
  | "volunteer-review"
  | "volunteer-registration"
  | "admin-panel"
  | "admin-login";

type Role = "BUYER" | "SELLER" | "VOLUNTEER" | "ADMIN";
type OrderStatus =
  | "ORDER_REQUESTED"
  | "PENDING"
  | "ACCEPTED"
  | "READY"
  | "OUT_FOR_DELIVERY"
  | "COMPLETED"
  | "CANCELLED";
export type ProductCategory =
  | "VEGETABLES_FRUITS"
  | "HOMECOOKED_FOOD"
  | "CUSTOMISED_FOOD"
  | "CRAFT_ITEMS"
  | "STATIONARY";
type FilterCategory = "ALL" | ProductCategory;

export type SellerCategory =
  | "VEGETABLES_FRUITS"
  | "HOMECOOKED_FOOD"
  | "CUSTOMISED_FOOD"
  | "CRAFT_ITEMS"
  | "STATIONARY";

export type OrderAcceptanceMode = "DIRECT" | "PREBOOK";
type CheckoutAddressMode = "default" | "new" | "current";

interface Profile {
  id: string;
  phone: string;
  full_name: string;
  role: Role;
  is_active?: boolean;
  latitude?: number;
  longitude?: number;
  shop_name?: string;
  location_address?: string;
  seller_categories?: SellerCategory[];
  order_acceptance_mode?: OrderAcceptanceMode;
  upi_id?: string; // Seller UPI ID for payment collection
  default_delivery_address?: string; // Buyer default delivery address
  // Volunteer fields:
  status?: "pending" | "approved" | "rejected" | null;
  availability?: "full_time" | "part_time";
  ageConfirmed?: boolean;
  idDocUrl?: string;
  licenseDocUrl?: string;
  rejectionReason?: string | null;
  submittedAt?: string;
  volunteer_upi_id?: string; // Volunteer UPI ID for earnings withdrawal
}

interface ShopReview {
  id: string;
  seller_id: string;
  buyer_id: string;
  buyer_name: string;
  rating: number;
  comment: string;
  created_at: string;
}

interface Product {
  id: string;
  seller_id: string;
  seller_name: string;
  name: string;
  description?: string;
  price: number;
  category: ProductCategory;
  image_url?: string;
  is_in_stock: boolean;
  stock_quantity: number;
  latitude: number;
  longitude: number;
}

interface CartItem {
  productId: string;
  productName: string;
  sellerId: string;
  sellerName: string;
  quantity: number;
  unitPrice: number;
  imageUrl?: string;
}

interface OrderItem {
  product_id?: string;
  product_name: string;
  quantity: number;
  unit_price: number;
}

interface Order {
  id: string;
  buyer_id: string;
  seller_id: string;
  seller_name: string;
  buyer_name: string;
  buyer_phone: string;
  buyer_lat?: number;
  buyer_lng?: number;
  status: OrderStatus;
  total_amount: number;
  delivery_fee: number;
  delivery_address?: string;
  otp?: string;
  created_at: string;
  items: OrderItem[];
  seller_lat?: number;
  seller_lng?: number;
}

interface Earning {
  id: string;
  volunteer_id: string;
  order_id: string;
  amount: number;
  earned_at: string; // ISO string
}

interface Withdrawal {
  id: string;
  volunteer_id: string;
  amount: number;
  status: "requested" | "approved" | "paid";
  requested_at: string; // ISO string
}

// ─── Location fallback ────────────────────────────────────────────────────────
// Used only when a user's GPS coordinates are unavailable.
// Lat/lng of 0,0 is the middle of the Atlantic Ocean — guaranteed to be
// outside any real 20 km radius, so unlocated users never see wrong results.
const FALLBACK_LAT = 0;
const FALLBACK_LNG = 0;
// ─── Demo data ────────────────────────────────────────────────────────────────

const DEMO_LAT = 10.5276;
const DEMO_LNG = 76.2144;

const DEMO_PROFILES: Record<string, Profile> = {};

// ─── Admin credentials ────────────────────────────────────────────────────────
// Any phone number listed here is treated as an admin account.
// When these numbers log in they are routed directly to the admin panel.
// For demo/testing the number is 9999900000.
const ADMIN_PHONES: string[] = ["9999900000"];

const INIT_PRODUCTS: Product[] = [];

const INIT_ORDERS: Order[] = [];

// ─── Earnings ─────────────────────────────────────────────────────────────────
// Flat rate paid to a volunteer per completed delivery. Change this one
// constant to adjust the amount across the entire app.
const DELIVERY_EARNING = 30; // ₹

// Note: The delivery fee charged to buyers is calculated dynamically using calculateDeliveryFee()
// DELIVERY_EARNING is the volunteer's commission per delivery (fixed rate)

// ─── Utils ────────────────────────────────────────────────────────────────────

function haversine(lat1: number, lng1: number, lat2: number, lng2: number) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const buildGoogleMapsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps?q=${lat},${lng}`;

const buildGoogleDirectionsUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;

const buildMiniMapEmbedUrl = (lat: number, lng: number) =>
  `https://www.google.com/maps?q=${lat},${lng}&z=15&output=embed`;

/**
 * Calculates the dynamic delivery fee based on distance.
 * @param distanceInKm - The calculated distance between buyer and seller.
 * @returns The final delivery fee in INR.
 */
function calculateDeliveryFee(distanceInKm: number): number {
  // 1. Define pricing rules
  const BASE_FEE = 20;       // Minimum charge in ₹
  const BASE_DISTANCE = 2;   // Distance covered by the base fee (in km)
  const PER_KM_RATE = 10;    // Charge per extra km in ₹
  const MAX_LIMIT_FEE = 80;  // Maximum delivery fee cap in ₹

  // 2. Handle edge cases (e.g., if distance is invalid or extremely close)
  if (!distanceInKm || distanceInKm <= 0) {
    return BASE_FEE;
  }

  // 3. If within base distance, return the flat base fee
  if (distanceInKm <= BASE_DISTANCE) {
    return BASE_FEE;
  }

  // 4. Calculate extra distance and additional cost
  const extraDistance = distanceInKm - BASE_DISTANCE;
  const additionalCost = extraDistance * PER_KM_RATE;
  
  // 5. Calculate total and round up to the nearest whole rupee for simplicity
  let totalFee = Math.ceil(BASE_FEE + additionalCost);

  // 6. Enforce the maximum cap rule
  if (totalFee > MAX_LIMIT_FEE) {
    totalFee = MAX_LIMIT_FEE;
  }

  return totalFee;
}

async function checkShopNameAvailable(
  shopName: string,
  currentUserId?: string
): Promise<boolean> {
  const clean = shopName.trim().toLowerCase();
  if (!clean) return false;

  for (const p of Object.values(DEMO_PROFILES)) {
    if (p.shop_name && p.shop_name.trim().toLowerCase() === clean && p.id !== currentUserId) {
      return false;
    }
  }

  try {
    const snap = await getDocs(collection(db, "profiles"));
    let available = true;
    snap.forEach((d) => {
      const p = d.data() as Profile;
      if (p.id !== currentUserId && p.shop_name && p.shop_name.trim().toLowerCase() === clean) {
        available = false;
      }
    });
    return available;
  } catch (err) {
    console.warn("Error checking shop name uniqueness via Firebase:", err);
    return true;
  }
}

async function deductProductStock(items: OrderItem[]) {
  for (const item of items) {
    if (!item.product_id) continue;
    try {
      const pRef = doc(db, "products", item.product_id);
      const snap = await getDoc(pRef);
      if (snap.exists()) {
        const pData = snap.data() as Product;
        const currentQty = pData.stock_quantity ?? (pData.is_in_stock ? 10 : 0);
        const newQty = Math.max(0, currentQty - item.quantity);
        await updateDoc(pRef, {
          stock_quantity: newQty,
          is_in_stock: newQty > 0,
        });
      }
    } catch (err) {
      console.error(`Failed to deduct stock for product ${item.product_id}:`, err);
    }
  }
}

function timeAgo(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.floor(ms / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function initials(name: string) {
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

const CAT_LABELS: Record<FilterCategory, string> = {
  ALL: "All",
  VEGETABLES_FRUITS: "Vegetables & Fruits 🥦",
  HOMECOOKED_FOOD: "Homecooked Food 🍱",
  CUSTOMISED_FOOD: "Customised Food 🎂",
  CRAFT_ITEMS: "Craft Items 🧶",
  STATIONARY: "Stationary ✏️",
};

export const SELLER_CATEGORY_CONFIG: Record<SellerCategory, { label: string; emoji: string }> = {
  VEGETABLES_FRUITS: { label: "Vegetables / Fruits", emoji: "🥦" },
  HOMECOOKED_FOOD: { label: "Homecooked food", emoji: "🍲" },
  CUSTOMISED_FOOD: { label: "Customised food (cakes, custom orders)", emoji: "🎂" },
  CRAFT_ITEMS: { label: "Craft items", emoji: "🎨" },
  STATIONARY: { label: "Stationary", emoji: "📝" },
};

// ─── Theme palette (mirrors KavalaHyperlocalMarketplaceUI-main) ───────────────
const G = {
  primary: "#1E4D2B",
  light: "#2D6A3F",
  surface: "#EEF4F0",
  muted: "#C8DDD0",
  pale: "#F5F2EC",
  border: "rgba(30,77,43,0.10)",
};
const A = {
  primary: "#D97706",
  light: "#FEF3C7",
  dark: "#B45309",
};

const STATUS_COLORS: Record<OrderStatus, string> = {
  ORDER_REQUESTED: "bg-amber-100 text-amber-800 border-amber-300 font-bold",
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  ACCEPTED: "bg-blue-50 text-blue-700 border-blue-200",
  READY: "bg-purple-50 text-purple-700 border-purple-200",
  OUT_FOR_DELIVERY: "bg-orange-50 text-orange-700 border-orange-200",
  COMPLETED: "bg-green-50 text-[#1E4D2B] border-green-200",
  CANCELLED: "bg-gray-50 text-gray-500 border-gray-200",
};

const STATUS_LABELS: Record<OrderStatus, string> = {
  ORDER_REQUESTED: "Order Requested - Waiting for confirmation ⏳",
  PENDING: "Pending",
  ACCEPTED: "Accepted",
  READY: "Ready",
  OUT_FOR_DELIVERY: "Out for Delivery",
  COMPLETED: "Completed",
  CANCELLED: "Cancelled",
};

// ─── Shared primitives ────────────────────────────────────────────────────────

function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      className={`rounded-2xl animate-pulse ${className}`}
      style={{ background: `linear-gradient(90deg, ${G.muted} 0%, ${G.surface} 50%, ${G.muted} 100%)` }}
    />
  );
}

function Toast({ message, type }: { message: string; type: "success" | "error" }) {
  return (
    <div
      className="px-5 py-3 rounded-2xl text-white text-sm font-semibold shadow-lg"
      style={{
        background: type === "success" ? G.primary : "#DC2626",
        boxShadow: type === "success" ? "0 8px 24px rgba(30,77,43,0.30)" : "0 8px 24px rgba(220,38,38,0.30)",
        animation: "slideUp 0.25s ease-out",
      }}
    >
      {message}
    </div>
  );
}

function OfflineBanner() {
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    const on = () => setOffline(true);
    const off = () => setOffline(false);
    window.addEventListener("offline", on);
    window.addEventListener("online", off);
    return () => {
      window.removeEventListener("offline", on);
      window.removeEventListener("online", off);
    };
  }, []);
  if (!offline) return null;
  return (
    <div className="fixed top-0 inset-x-0 bg-[#dc2626] text-white text-xs font-semibold py-2 text-center z-[100]">
      No internet connection
    </div>
  );
}

// ─── PWA Install Prompt ───────────────────────────────────────────────────────
// Shows a native-feeling "Add to home screen" banner when the browser fires
// the beforeinstallprompt event (Android Chrome / Samsung Internet).
// iOS users are prompted via a small instructional tooltip instead.

function InstallPromptBanner() {
  const [deferredPrompt, setDeferredPrompt] = useState<Event | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [showIosTip, setShowIosTip] = useState(false);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    // Don't show if already running as installed PWA
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as any).standalone === true;
    if (isStandalone) return;

    // Android / Chrome — capture the native prompt event
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
      // Small delay so the banner doesn't pop up immediately on load
      setTimeout(() => setVisible(true), 3000);
    };
    window.addEventListener("beforeinstallprompt", handler);

    // iOS Safari — no beforeinstallprompt, show manual tip instead
    const isIos =
      /iphone|ipad|ipod/i.test(navigator.userAgent) &&
      !(window.navigator as any).standalone;
    if (isIos) {
      setTimeout(() => setShowIosTip(true), 4000);
    }

    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    (deferredPrompt as any).prompt();
    const { outcome } = await (deferredPrompt as any).userChoice;
    if (outcome === "accepted") {
      setDeferredPrompt(null);
      setVisible(false);
    }
  };

  const handleDismiss = () => {
    setDismissed(true);
    setVisible(false);
    setShowIosTip(false);
  };

  // Android install banner
  if (visible && deferredPrompt && !dismissed) {
    return (
      <div
        className="fixed bottom-20 inset-x-3 z-[90] rounded-3xl shadow-2xl overflow-hidden"
        style={{ animation: "slideUp 0.3s ease-out", boxShadow: "0 16px 48px rgba(30,77,43,0.24)" }}
      >
        <div className="px-4 py-3 flex items-center gap-3" style={{ background: G.primary }}>
          <img
            src="/icons/icon-192.png"
            alt="Kavala"
            className="w-10 h-10 rounded-xl flex-shrink-0"
          />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm text-white leading-tight" style={{ fontFamily: "Outfit, sans-serif" }}>Install Kavala</p>
            <p className="text-[11px] text-white/75 leading-tight mt-0.5">
              Add to home screen for the best experience
            </p>
          </div>
          <button
            onClick={handleInstall}
            className="flex-shrink-0 text-xs font-bold px-3 py-1.5 rounded-full"
            style={{ background: "#fff", color: G.primary }}
          >
            Install
          </button>
          <button onClick={handleDismiss} className="flex-shrink-0 text-white/60 pl-1">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
    );
  }

  // iOS tip banner
  if (showIosTip && !dismissed) {
    return (
      <div
        className="fixed bottom-20 inset-x-3 z-[90] rounded-3xl shadow-2xl overflow-hidden"
        style={{ animation: "slideUp 0.3s ease-out" }}
      >
        <div className="px-4 py-3 flex items-start gap-3" style={{ background: G.pale, border: `1px solid ${G.border}` }}>
          <img
            src="/icons/icon-192.png"
            alt="Kavala"
            className="w-10 h-10 rounded-xl flex-shrink-0 mt-0.5"
          />
          <div className="flex-1 min-w-0">
            <p className="font-bold text-sm leading-tight" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Install Kavala</p>
            <p className="text-[11px] leading-snug mt-1" style={{ color: "#6B7280" }}>
              Tap <strong>Share</strong> <span aria-label="share icon">⎋</span> then{" "}
              <strong>"Add to Home Screen"</strong> for the full app experience.
            </p>
          </div>
          <button onClick={handleDismiss} className="flex-shrink-0 pl-1 mt-0.5" style={{ color: "#6B7280" }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M18 6 6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>
    );
  }

  return null;
}

// ─── OTP Input ────────────────────────────────────────────────────────────────


function OtpInput({
  length,
  onComplete,
  resetKey = 0,
}: {
  length: number;
  onComplete: (otp: string) => void;
  resetKey?: number;
}) {
  const [vals, setVals] = useState<string[]>(Array(length).fill(""));
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    setVals(Array(length).fill(""));
    setTimeout(() => refs.current[0]?.focus(), 50);
  }, [resetKey, length]);

  const handleChange = (i: number, raw: string) => {
    const digit = raw.replace(/\D/g, "").slice(-1);
    const next = [...vals];
    next[i] = digit;
    setVals(next);
    if (digit && i < length - 1) refs.current[i + 1]?.focus();
    if (next.every((v) => v !== "")) onComplete(next.join(""));
  };

  const handleKeyDown = (i: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !vals[i] && i > 0) {
      refs.current[i - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const digits = e.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, length);
    const next = Array(length).fill("");
    digits.split("").forEach((c, idx) => {
      next[idx] = c;
    });
    setVals(next);
    const fi = Math.min(digits.length, length - 1);
    refs.current[fi]?.focus();
    if (digits.length === length) onComplete(digits);
  };

  return (
    <div className="flex gap-2 justify-center w-full px-2" onPaste={handlePaste}>
      {vals.map((v, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          type="text"
          inputMode="numeric"
          value={v}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          maxLength={1}
          className="flex-1 min-w-0 aspect-square text-center text-2xl font-black outline-none transition-all rounded-2xl"
          style={{
            background: "#fff",
            color: G.primary,
            boxShadow: v
              ? `0 0 0 2.5px ${G.primary}, 0 4px 16px rgba(30,77,43,0.12)`
              : `0 2px 10px rgba(30,77,43,0.08)`,
            border: v ? "none" : `1.5px solid ${G.muted}`,
          }}
        />
      ))}
    </div>
  );
}

// ─── Bottom Nav ───────────────────────────────────────────────────────────────

function BottomNav({
  active,
  cartCount,
  navigate,
}: {
  active: "home" | "sanchi" | "profile";
  cartCount: number;
  navigate: (s: Screen) => void;
}) {
  const tabs = [
    { key: "home" as const, label: "Home", Icon: Home, screen: "buyer-home" as Screen },
    { key: "sanchi" as const, label: "Sanchi", Icon: ShoppingBag, screen: "sanchi" as Screen },
    { key: "profile" as const, label: "Profile", Icon: User, screen: "profile" as Screen },
  ];
  return (
    <div
      className="fixed bottom-0 inset-x-0 h-16 bg-white flex items-center justify-around z-40 bottom-nav-safe"
      style={{ borderTop: `1px solid ${G.border}`, boxShadow: "0 -4px 24px rgba(30,77,43,0.07)" }}
    >
      {tabs.map(({ key, label, Icon, screen: s }) => {
        const on = active === key;
        return (
          <button
            key={key}
            onClick={() => navigate(s)}
            className="flex flex-col items-center gap-[3px] px-6 relative"
          >
            <div className="relative">
              <Icon
                size={22}
                color={on ? G.primary : "#9CA3AF"}
                strokeWidth={on ? 2.5 : 1.8}
              />
              {key === "sanchi" && cartCount > 0 && (
                <span className="absolute -top-1.5 -right-2 text-white text-[10px] font-black min-w-[16px] h-4 rounded-full flex items-center justify-center px-[3px]"
                  style={{ background: A.primary }}>
                  {cartCount > 9 ? "9+" : cartCount}
                </span>
              )}
            </div>
            <span
              className="text-[11px] font-semibold"
              style={{ color: on ? G.primary : "#9CA3AF" }}
            >
              {label}
            </span>
            {on && <span className="w-1 h-1 rounded-full" style={{ background: G.primary }} />}
          </button>
        );
      })}
    </div>
  );
}

// ─── Login Screen ─────────────────────────────────────────────────────────────

function LoginScreen({
  onLogin,
  onSetTempUser,
  navigate,
  showToast,
}: {
  onLogin: (p: Profile) => void;
  onSetTempUser: (p: Profile) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
}) {
  const [phone, setPhone] = useState("");
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  const [activeOtp, setActiveOtp] = useState<string | null>(null);

  const handleGetOtp = async () => {
    const clean = phone.replace(/\D/g, "");
    if (clean.length !== 10) {
      showToast("Enter a valid 10-digit number", "error");
      return;
    }
    setLoading(true);
    try {
      const generatedOtp = Math.floor(100000 + Math.random() * 900000).toString();
      setActiveOtp(generatedOtp);

      // Save verification doc to Firestore
      try {
        await setDoc(doc(db, "otp_verifications", clean), {
          otp: generatedOtp,
          expiresAt: Date.now() + 10 * 60 * 1000,
          createdAt: new Date().toISOString()
        });
      } catch (e) {
        console.warn("Firestore OTP cache save warning:", e);
      }

      const message = `${generatedOtp} is your Kavala login code. Do not share this with anyone.`;
      let sentSuccessfully = false;

      // 1. Try local Vite dev proxy (/api/fast2sms)
      try {
        const proxyUrl = `/api/fast2sms?route=q&message=${encodeURIComponent(message)}&numbers=${clean}`;
        const response = await fetch(proxyUrl);
        const result = await response.json();
        console.log("Fast2SMS API Response:", result);

        if (result && result.return === true) {
          sentSuccessfully = true;
          showToast("OTP sent successfully to your mobile via Fast2SMS!", "success");
        } else if (result && result.message) {
          showToast(`Fast2SMS: ${result.message[0] || result.message}`, "error");
        }
      } catch (e) {
        console.warn("Dev proxy check error:", e);
      }

      // 2. Fallback to Demo mode if Fast2SMS request failed or API key missing
      if (!sentSuccessfully) {
        console.log(`[Fast2SMS Demo Mode] OTP for ${clean} is: ${generatedOtp}`);
        showToast(`Demo Mode OTP: ${generatedOtp}`, "success");
      }

      setStep("otp");
      setCountdown(60);
    } catch (error: any) {
      console.error("Error sending OTP:", error);
      showToast("Failed to send OTP. " + (error.message || ""), "error");
    } finally {
      setLoading(false);
    }
  };

  const handleOtpDone = async (enteredOtp: string) => {
    const clean = phone.replace(/\D/g, "");
    setLoading(true);
    try {
      let valid = activeOtp === enteredOtp;
      if (!valid) {
        try {
          const snap = await getDoc(doc(db, "otp_verifications", clean));
          if (snap.exists()) {
            const data = snap.data();
            if (data.otp === enteredOtp && Date.now() <= data.expiresAt) {
              valid = true;
            }
          }
        } catch (e) {
          console.warn("Firestore verify check warning:", e);
        }
      }

      if (!valid) {
        showToast("Invalid OTP code. Please try again.", "error");
        setResetKey((k) => k + 1);
        return;
      }

      const uid = `phone_${clean}`;

      // ── Admin shortcut: if this number is in the admin list, route directly ──
      if (ADMIN_PHONES.includes(clean)) {
        const adminProfile: Profile = {
          id: uid,
          phone: clean,
          full_name: "Admin",
          role: "ADMIN",
        };
        onLogin(adminProfile);
        return;
      }

      let foundProfile: Profile | null = null;

      try {
        const profileDoc = await getDoc(doc(db, "profiles", uid));
        if (profileDoc.exists()) {
          foundProfile = profileDoc.data() as Profile;
        }
      } catch (e) {
        console.warn("Profile fetch warning:", e);
      }

      if (!foundProfile && DEMO_PROFILES[clean]) {
        foundProfile = DEMO_PROFILES[clean];
      }

      if (foundProfile && foundProfile.full_name) {
        onLogin(foundProfile);
      } else {
        // No profile yet — navigate to register so the user picks their role and name.
        // Pass a minimal temp profile without a role so RegisterScreen collects it fresh.
        const tempProfile: Profile = foundProfile || {
          id: uid,
          phone: clean,
          full_name: "",
          role: "BUYER", // placeholder; RegisterScreen overwrites this with the user's choice
        };
        onSetTempUser(tempProfile);
        navigate("register");
      }
    } catch (error: any) {
      console.error("Error verifying OTP:", error);
      showToast(error.message || "Invalid OTP code", "error");
      setResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      <div className="flex-1 flex flex-col items-center justify-center px-6 py-12">

        <div className="w-full max-w-[360px]">
          {step === "phone" ? (
            <>
              {/* Logo block — centered, stacked vertically */}
              <div className="flex flex-col items-center mb-10">
                <div className="w-20 h-20 rounded-[22px] overflow-hidden shadow-lg mb-4">
                  <img src={logo} alt="kavala logo" className="w-full h-full object-cover" />
                </div>
                <span
                  className="text-[42px] font-black tracking-tight leading-none mb-1"
                  style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}
                >
                  kavala.
                </span>
                <p className="text-sm font-medium" style={{ color: "#6B7280" }}>
                  Your neighbourhood marketplace
                </p>
              </div>

              <div className="flex items-center rounded-2xl overflow-hidden mb-4"
                style={{ background: "#fff", boxShadow: "0 4px 24px rgba(30,77,43,0.10)" }}>
                <div className="flex items-center gap-2 px-4 py-4 flex-shrink-0">
                  <span className="text-xl">🇮🇳</span>
                  <span className="text-lg font-bold" style={{ color: G.primary }}>+91</span>
                </div>
                <div className="self-stretch w-px" style={{ background: G.muted }} />
                <input
                  type="tel"
                  inputMode="numeric"
                  placeholder="Mobile number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  onKeyDown={(e) => e.key === "Enter" && handleGetOtp()}
                  className="flex-1 px-4 py-4 text-xl font-semibold outline-none bg-transparent"
                  style={{ color: G.primary }}
                />
              </div>

              <button
                onClick={handleGetOtp}
                disabled={loading}
                className="w-full py-4 rounded-2xl text-lg font-bold text-white disabled:opacity-60 transition-all active:scale-[0.97]"
                style={{
                  background: loading ? G.muted : G.primary,
                  boxShadow: loading ? "none" : "0 6px 22px rgba(30,77,43,0.28)",
                }}
              >
                {loading ? "Sending…" : "Get OTP"}
              </button>
            </>
          ) : (
            <div className="space-y-6">
              <div className="text-center">
                <div className="w-16 h-16 rounded-full mx-auto mb-5 flex items-center justify-center"
                  style={{ background: G.surface }}>
                  <span className="text-3xl">📱</span>
                </div>
                <h2 className="text-2xl font-bold mb-2" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Verify your number</h2>
                <p className="text-base" style={{ color: "#6B7280" }}>
                  OTP sent to <strong style={{ color: G.primary }}>+91 {phone}</strong>
                </p>
              </div>

              <OtpInput length={6} onComplete={handleOtpDone} resetKey={resetKey} />

              <p className="text-center text-sm" style={{ color: "#6B7280" }}>OTP valid for 10 minutes</p>

              <div className="text-center">
                {countdown > 0 ? (
                  <p className="text-base" style={{ color: "#6B7280" }}>
                    Resend OTP in{" "}
                    <span className="font-bold tabular-nums" style={{ color: A.dark }}>0:{String(countdown).padStart(2, "0")}</span>
                  </p>
                ) : (
                  <button
                    className="text-base font-bold underline"
                    style={{ color: G.primary }}
                    onClick={() => {
                      setCountdown(60);
                      setResetKey((k) => k + 1);
                      handleGetOtp();
                    }}
                  >
                    Resend OTP
                  </button>
                )}
              </div>

              <button
                onClick={() => setStep("phone")}
                className="w-full text-sm py-2 font-medium"
                style={{ color: "#6B7280" }}
              >
                ← Change number
              </button>
            </div>
          )}
        </div>
      </div>
      <p className="text-center text-sm pb-8 px-6" style={{ color: "#9CA3AF" }}>
        By continuing, you agree to Kavala's Terms & Privacy Policy
      </p>
    </div>
  );
}

// ─── Register Screen ──────────────────────────────────────────────────────────

function RegisterScreen({
  onRegister,
  navigate,
  showToast,
  tempUser,
}: {
  onRegister: (p: Profile) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
  tempUser: Profile | null;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role | null>(null);
  const [fetchingLocation, setFetchingLocation] = useState(false);

  // Seller onboarding fields
  const [shopName, setShopName] = useState("");
  const [checkingShopName, setCheckingShopName] = useState(false);
  const [isShopNameAvailable, setIsShopNameAvailable] = useState<boolean | null>(null);
  const [locationAddress, setLocationAddress] = useState("");
  const [manualLat, setManualLat] = useState("");
  const [manualLng, setManualLng] = useState("");
  const [locationSet, setLocationSet] = useState(false);
  const [locationCoords, setLocationCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [upiId, setUpiId] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<SellerCategory[]>([
    "VEGETABLES_FRUITS",
  ]);
  const [acceptanceMode, setAcceptanceMode] = useState<OrderAcceptanceMode>("DIRECT");

  // Buyer onboarding field
  const [defaultAddress, setDefaultAddress] = useState("");

  const handleGetCurrentLocation = () => {
    if (!navigator.geolocation) {
      showToast("Geolocation not supported by your browser", "error");
      return;
    }
    
    setFetchingLocation(true);
    showToast("Getting your location...", "success");
    
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const { latitude, longitude } = position.coords;
        setLocationCoords({ lat: latitude, lng: longitude });
        setLocationSet(true);
        setManualLat(latitude.toFixed(6));
        setManualLng(longitude.toFixed(6));
        setFetchingLocation(false);
        showToast("Location captured successfully! ✓", "success");
        
        // Try to get address from reverse geocoding (optional)
        reverseGeocode(latitude, longitude);
      },
      (error) => {
        setFetchingLocation(false);
        console.warn("Geolocation error:", error);
        showToast("Could not get location. Please enter manually or allow location access.", "error");
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  };

  const reverseGeocode = async (lat: number, lng: number) => {
    try {
      // Using free Nominatim API for reverse geocoding
      const response = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`,
        {
          headers: {
            'User-Agent': 'KavalaApp/1.0'
          }
        }
      );
      const data = await response.json();
      
      if (data.address) {
        const parts = [];
        if (data.address.road) parts.push(data.address.road);
        if (data.address.neighbourhood || data.address.suburb) {
          parts.push(data.address.neighbourhood || data.address.suburb);
        }
        if (data.address.city || data.address.town || data.address.village) {
          parts.push(data.address.city || data.address.town || data.address.village);
        }
        
        const addressString = parts.join(", ");
        if (addressString && !locationAddress) {
          setLocationAddress(addressString);
        }
      }
    } catch (error) {
      console.warn("Reverse geocoding failed:", error);
      // Silent fail - not critical
    }
  };

  const handleManualLocationSet = () => {
    const lat = parseFloat(manualLat);
    const lng = parseFloat(manualLng);
    
    if (isNaN(lat) || isNaN(lng)) {
      showToast("Please enter valid coordinates", "error");
      return;
    }
    
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      showToast("Coordinates out of range. Lat: -90 to 90, Lng: -180 to 180", "error");
      return;
    }
    
    setLocationCoords({ lat, lng });
    setLocationSet(true);
    showToast("Location set manually! ✓", "success");
  };

  const roles: { key: Role; emoji: string; title: string; desc: string }[] = [
    {
      key: "BUYER", emoji: "🛒", title: "Buyer",
      desc: "Browse and order fresh products from local sellers",
    },
    {
      key: "SELLER", emoji: "🏪", title: "Seller",
      desc: "List your products and reach buyers within 20 km",
    },
    {
      key: "VOLUNTEER", emoji: "🛵", title: "Volunteer",
      desc: "Deliver orders on your two-wheeler, earn community goodwill",
    },
  ];

  const handleShopNameInput = async (val: string) => {
    setShopName(val);
    const clean = val.trim();
    if (!clean) {
      setIsShopNameAvailable(null);
      return;
    }
    setCheckingShopName(true);
    const ok = await checkShopNameAvailable(clean);
    setIsShopNameAvailable(ok);
    setCheckingShopName(false);
  };

  const toggleCategory = (cat: SellerCategory) => {
    setSelectedCategories((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : [...prev, cat]
    );
  };

  const handleSubmit = async () => {
    if (!name.trim()) { showToast("Enter your full name", "error"); return; }
    if (!role) { showToast("Select your role", "error"); return; }

    if (role === "SELLER") {
      if (!shopName.trim()) {
        showToast("Enter a unique shop name", "error");
        return;
      }
      const available = await checkShopNameAvailable(shopName);
      if (!available) {
        showToast("Shop name is already taken! Choose a unique shop name.", "error");
        return;
      }
      if (selectedCategories.length === 0) {
        showToast("Select at least one product category", "error");
        return;
      }
      if (!locationSet || !locationCoords) {
        showToast("Please set your shop location", "error");
        return;
      }
      if (!locationAddress.trim()) {
        showToast("Please enter your shop address/neighborhood", "error");
        return;
      }
      if (!upiId.trim()) {
        showToast("Please enter your UPI ID for receiving payments", "error");
        return;
      }
      // Basic UPI ID validation
      const upiRegex = /^[\w.-]+@[\w.-]+$/;
      if (!upiRegex.test(upiId.trim())) {
        showToast("Please enter a valid UPI ID (e.g., yourname@paytm)", "error");
        return;
      }
    }

    setFetchingLocation(true);

    const finishRegistration = (lat: number, lng: number) => {
      const profile: Profile = {
        id: tempUser?.id || `${role.toLowerCase()}-${Date.now()}`,
        phone: tempUser?.phone || "new",
        full_name: name.trim(),
        role,
        latitude: lat,
        longitude: lng,
        ...(role === "SELLER"
          ? {
            shop_name: shopName.trim(),
            location_address: locationAddress.trim() || "Local Neighborhood",
            seller_categories: selectedCategories,
            order_acceptance_mode: acceptanceMode,
            upi_id: upiId.trim(),
          }
          : {}),
        ...(role === "BUYER" && defaultAddress.trim()
          ? {
            default_delivery_address: defaultAddress.trim(),
          }
          : {}),
      };
      setFetchingLocation(false);
      showToast(`Welcome to kavala, ${name.split(" ")[0]}!`);
      onRegister(profile);
    };

    // For sellers, use the manually set location
    if (role === "SELLER" && locationCoords) {
      finishRegistration(locationCoords.lat, locationCoords.lng);
      return;
    }

    // For buyers and volunteers, try to get current location
    if (navigator.geolocation) {
      showToast("Requesting device location...", "success");
      navigator.geolocation.getCurrentPosition(
        (position) => {
          finishRegistration(position.coords.latitude, position.coords.longitude);
        },
        (error) => {
          console.warn("Geolocation failed or denied:", error);
          showToast("Location access denied. Your location won't be set — you can update it later.", "error");
          finishRegistration(FALLBACK_LAT, FALLBACK_LNG);
        },
        { enableHighAccuracy: true, timeout: 6000 }
      );
    } else {
      showToast("Geolocation not supported. Your location won't be set — you can update it later.", "error");
      finishRegistration(FALLBACK_LAT, FALLBACK_LNG);
    }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Header */}
      <div className="flex items-center px-4 pt-6 pb-2" style={{ background: "transparent" }}>
        <button onClick={() => navigate("login")} className="w-10 h-10 flex items-center justify-center rounded-2xl"
          style={{ background: G.surface }} disabled={fetchingLocation}>
          <ArrowLeft size={20} color={G.primary} />
        </button>
        <div className="flex-1 flex items-center justify-center gap-2">
          <div className="w-7 h-7 rounded-[10px] overflow-hidden flex-shrink-0">
            <img src={logo} alt="kavala logo" className="w-full h-full object-cover" />
          </div>
          <span className="text-2xl font-black tracking-tight" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>kavala</span>
        </div>
        <div className="w-10" />
      </div>

      <div className="flex-1 px-5 py-4 overflow-y-auto space-y-5">
        <div>
          <h1 className="text-2xl font-bold" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Join kavala</h1>
          <p className="text-sm mt-0.5" style={{ color: "#6B7280" }}>Tell us about yourself</p>
        </div>

        <div>
          <label className="text-sm font-semibold block mb-1.5" style={{ color: G.primary }}>
            Full name
          </label>
          <input
            type="text"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={fetchingLocation}
            className="w-full h-12 rounded-2xl px-4 text-sm outline-none"
            style={{ background: "#fff", border: `1px solid ${G.border}`, color: "#1A2E1A", boxShadow: "0 2px 10px rgba(30,77,43,0.08)" }}
          />
        </div>

        <div>
          <label className="text-sm font-semibold block mb-2" style={{ color: G.primary }}>
            I am joining as
          </label>
          <div className="space-y-3">
            {roles.map(({ key, emoji, title, desc }) => (
              <button
                key={key}
                onClick={() => setRole(key)}
                disabled={fetchingLocation}
                className="w-full flex items-center gap-4 p-4 rounded-3xl text-left transition-all"
                style={{
                  background: role === key ? G.primary : "#fff",
                  boxShadow: role === key ? "0 10px 32px rgba(30,77,43,0.28)" : "0 4px 18px rgba(30,77,43,0.08)",
                  transform: role === key ? "translateY(-1px)" : "none",
                  minHeight: 80,
                }}
              >
                <div className="w-12 h-12 rounded-2xl flex items-center justify-center flex-shrink-0 text-2xl"
                  style={{ background: role === key ? "rgba(255,255,255,0.18)" : G.surface }}>
                  {emoji}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="font-bold text-base mb-0.5" style={{ color: role === key ? "#fff" : G.primary, fontFamily: "Outfit, sans-serif" }}>{title}</div>
                  <div className="text-sm leading-snug" style={{ color: role === key ? "rgba(255,255,255,0.72)" : "#6B7280" }}>{desc}</div>
                </div>
                {role === key && (
                  <div className="w-7 h-7 rounded-full flex items-center justify-center flex-shrink-0"
                    style={{ background: "rgba(255,255,255,0.22)" }}>
                    <Check size={14} color="#fff" strokeWidth={3} />
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>

        {/* ─── Buyer Default Address Section ─── */}
        {role === "BUYER" && (
          <div className="rounded-3xl p-4 space-y-3 animate-fadeIn"
            style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
            <div className="pb-2" style={{ borderBottom: `1px solid ${G.border}` }}>
              <h3 className="font-bold text-sm" style={{ color: G.primary }}>🏠 Set Default Delivery Address</h3>
              <p className="text-xs mt-0.5" style={{ color: "#6B7280" }}>This will be your default address for orders (you can change it later)</p>
            </div>
            <div>
              <label className="text-xs font-semibold block mb-1" style={{ color: G.primary }}>Delivery Address (Optional)</label>
              <textarea placeholder="e.g. House No, Street Name, Landmark, Area" value={defaultAddress}
                onChange={(e) => setDefaultAddress(e.target.value)} disabled={fetchingLocation} rows={3}
                className="w-full rounded-2xl px-4 py-3 text-sm outline-none resize-none"
                style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
              <p className="text-[10px] mt-1" style={{ color: "#6B7280" }}>You can add or change this address when placing orders</p>
            </div>
          </div>
        )}

        {/* ─── Seller Onboarding Section ─── */}
        {role === "SELLER" && (
          <div className="rounded-3xl p-4 space-y-4 animate-fadeIn"
            style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
            <div className="pb-2" style={{ borderBottom: `1px solid ${G.border}` }}>
              <h3 className="font-bold text-sm" style={{ color: G.primary }}>🏪 Seller Shop Onboarding</h3>
              <p className="text-xs mt-0.5" style={{ color: "#6B7280" }}>Setup your unique store handle and order preferences</p>
            </div>

            {/* Shop Name */}
            <div>
              <label className="text-xs font-semibold block mb-1" style={{ color: G.primary }}>Unique Shop Name (Store Handle)</label>
              <input type="text" placeholder="e.g. Meera's Home Bakes" value={shopName}
                onChange={(e) => handleShopNameInput(e.target.value)} disabled={fetchingLocation}
                className="w-full h-11 rounded-xl px-4 text-sm outline-none"
                style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
              <div className="mt-1 flex items-center gap-1.5 text-xs">
                {checkingShopName ? <span style={{ color: A.primary }}>Checking…</span>
                  : isShopNameAvailable === true ? <span className="font-bold flex items-center gap-1" style={{ color: G.light }}><Check size={13} /> Available!</span>
                  : isShopNameAvailable === false ? <span className="font-bold" style={{ color: "#DC2626" }}>✗ Already taken.</span>
                  : <span style={{ color: "#6B7280" }}>Will check uniqueness</span>}
              </div>
            </div>

            {/* Location */}
            <div>
              <label className="text-xs font-semibold block mb-1" style={{ color: G.primary }}>Shop Location Coordinates</label>
              <p className="text-[10px] mb-2" style={{ color: "#6B7280" }}>We need your exact location to show your shop to nearby buyers (20km radius)</p>
              {!locationSet ? (
                <div className="space-y-2">
                  <button type="button" onClick={handleGetCurrentLocation} disabled={fetchingLocation}
                    className="w-full h-11 font-semibold rounded-2xl text-sm flex items-center justify-center gap-2 disabled:opacity-60 text-white"
                    style={{ background: G.primary, boxShadow: "0 4px 14px rgba(30,77,43,0.24)" }}>
                    <MapPin size={16} />{fetchingLocation ? "Getting Location..." : "Use Current Location (Recommended)"}
                  </button>
                  <div className="relative">
                    <div className="absolute inset-0 flex items-center"><div className="w-full border-t" style={{ borderColor: G.border }}></div></div>
                    <div className="relative flex justify-center text-xs"><span className="px-2" style={{ background: "#fff", color: "#6B7280" }}>or enter manually</span></div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[10px] block mb-1" style={{ color: "#6B7280" }}>Latitude</label>
                      <input type="number" step="0.000001" placeholder="10.5276" value={manualLat} onChange={(e) => setManualLat(e.target.value)} disabled={fetchingLocation}
                        className="w-full h-10 rounded-xl px-3 text-xs outline-none" style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
                    </div>
                    <div>
                      <label className="text-[10px] block mb-1" style={{ color: "#6B7280" }}>Longitude</label>
                      <input type="number" step="0.000001" placeholder="76.2144" value={manualLng} onChange={(e) => setManualLng(e.target.value)} disabled={fetchingLocation}
                        className="w-full h-10 rounded-xl px-3 text-xs outline-none" style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
                    </div>
                  </div>
                  <button type="button" onClick={handleManualLocationSet} disabled={fetchingLocation || !manualLat || !manualLng}
                    className="w-full h-9 font-medium rounded-xl text-xs border disabled:opacity-40"
                    style={{ background: "#fff", color: G.primary, borderColor: G.primary }}>Set Manual Location</button>
                </div>
              ) : (
                <div className="rounded-2xl p-3" style={{ background: "#DCFCE7", border: "1px solid #86EFAC" }}>
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-bold text-xs flex items-center gap-1" style={{ color: G.light }}>
                      <Check size={14} strokeWidth={3} />Location Set!
                    </span>
                    <button type="button" onClick={() => { setLocationSet(false); setLocationCoords(null); setManualLat(""); setManualLng(""); }}
                      className="text-[10px] underline" style={{ color: G.primary }}>Change</button>
                  </div>
                  <div className="text-[10px] space-y-0.5" style={{ color: "#6B7280" }}>
                    <div>Lat: {locationCoords?.lat.toFixed(6)}</div>
                    <div>Lng: {locationCoords?.lng.toFixed(6)}</div>
                  </div>
                  <a href={`https://www.google.com/maps?q=${locationCoords?.lat},${locationCoords?.lng}`} target="_blank" rel="noopener noreferrer"
                    className="text-[10px] underline mt-2 inline-block" style={{ color: G.primary }}>View on Google Maps →</a>
                </div>
              )}
            </div>

            {/* Shop Address */}
            <div>
              <label className="text-xs font-semibold block mb-1" style={{ color: G.primary }}>Shop Address / Neighborhood</label>
              <input type="text" placeholder="e.g. West Fort, Thrissur" value={locationAddress}
                onChange={(e) => setLocationAddress(e.target.value)} disabled={fetchingLocation}
                className="w-full h-11 rounded-xl px-4 text-sm outline-none"
                style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
              <p className="text-[10px] mt-1" style={{ color: "#6B7280" }}>
                {locationSet ? "Auto-filled from GPS (you can edit)" : "Will auto-fill when you set location"}
              </p>
            </div>

            {/* UPI ID */}
            <div>
              <label className="text-xs font-semibold block mb-1" style={{ color: G.primary }}>UPI ID for Payment Collection</label>
              <input type="text" placeholder="e.g. yourname@paytm, 9876543210@upi" value={upiId}
                onChange={(e) => setUpiId(e.target.value.toLowerCase())} disabled={fetchingLocation}
                className="w-full h-11 rounded-xl px-4 text-sm outline-none font-mono"
                style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
              <p className="text-[10px] mt-1" style={{ color: "#6B7280" }}>💰 Buyers will scan your UPI QR code to pay for orders</p>
            </div>

            {/* Product Categories */}
            <div>
              <label className="text-xs font-semibold block mb-1.5" style={{ color: G.primary }}>What type of products do you sell?</label>
              <div className="space-y-1.5">
                {(Object.keys(SELLER_CATEGORY_CONFIG) as SellerCategory[]).map((catKey) => {
                  const { label, emoji } = SELLER_CATEGORY_CONFIG[catKey];
                  const selected = selectedCategories.includes(catKey);
                  return (
                    <button key={catKey} type="button" onClick={() => toggleCategory(catKey)}
                      className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-medium transition-all"
                      style={{ background: selected ? G.surface : G.pale, border: selected ? `1.5px solid ${G.primary}` : `1px solid ${G.border}`, color: selected ? G.primary : "#6B7280" }}>
                      <div className="flex items-center gap-2"><span>{emoji}</span><span>{label}</span></div>
                      <div className="w-4 h-4 rounded flex items-center justify-center"
                        style={{ background: selected ? G.primary : "transparent", border: selected ? "none" : `1px solid ${G.muted}` }}>
                        {selected && <Check size={10} strokeWidth={3} color="#fff" />}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Order Acceptance Mode */}
            <div>
              <label className="text-xs font-semibold block mb-1.5" style={{ color: G.primary }}>How should incoming orders be processed?</label>
              <div className="space-y-2">
                <button type="button" onClick={() => setAcceptanceMode("DIRECT")}
                  className="w-full p-3 rounded-2xl text-left transition-all"
                  style={{ background: acceptanceMode === "DIRECT" ? G.surface : G.pale, border: acceptanceMode === "DIRECT" ? `2px solid ${G.primary}` : `1px solid ${G.border}` }}>
                  <div className="flex items-center gap-1.5 font-bold text-xs" style={{ color: "#1A2E1A" }}>
                    <span>⚡ Direct Order Acceptance</span>
                    {acceptanceMode === "DIRECT" && <Check size={12} style={{ color: G.primary }} />}
                  </div>
                  <p className="text-[11px] mt-0.5 leading-snug" style={{ color: "#6B7280" }}>Buyer clicks Buy Now and order is placed directly into your active order queue.</p>
                </button>
                <button type="button" onClick={() => setAcceptanceMode("PREBOOK")}
                  className="w-full p-3 rounded-2xl text-left transition-all"
                  style={{ background: acceptanceMode === "PREBOOK" ? A.light : G.pale, border: acceptanceMode === "PREBOOK" ? `2px solid ${A.primary}` : `1px solid ${G.border}` }}>
                  <div className="flex items-center gap-1.5 font-bold text-xs" style={{ color: "#1A2E1A" }}>
                    <span>⏳ Pre-Booking Approval Mode</span>
                    {acceptanceMode === "PREBOOK" && <Check size={12} style={{ color: A.dark }} />}
                  </div>
                  <p className="text-[11px] mt-0.5 leading-snug" style={{ color: "#6B7280" }}>For homebaked cakes & custom food: Buyer end shows <b>"Order Requested - Waiting for confirmation"</b> until you approve.</p>
                </button>
              </div>
            </div>
          </div>
        )}

        <button onClick={handleSubmit} disabled={fetchingLocation || (role === "SELLER" && isShopNameAvailable === false)}
          className="w-full py-4 rounded-2xl text-base font-bold text-white mt-2 disabled:opacity-60 transition-all active:scale-[0.97]"
          style={{ background: fetchingLocation ? G.muted : G.primary, boxShadow: fetchingLocation ? "none" : "0 6px 22px rgba(30,77,43,0.28)" }}>
          {fetchingLocation ? "Getting Location…" : "Join kavala"}
        </button>
      </div>
    </div>
  );
}

// ─── Shop Modal (Profile & Reviews) ───────────────────────────────────────────

function ShopModal({
  seller,
  user,
  products,
  reviews,
  distKm,
  addToCart,
  onClose,
  onAddReview,
}: {
  seller: Profile;
  user: Profile | null;
  products: Product[];
  reviews: ShopReview[];
  distKm: number;
  addToCart: (p: Product) => void;
  onClose: () => void;
  onAddReview: (sellerId: string, rating: number, comment: string) => void;
}) {
  const [tab, setTab] = useState<"products" | "reviews">("products");
  const [ratingInput, setRatingInput] = useState(5);
  const [commentInput, setCommentInput] = useState("");

  const shopProducts = products.filter((p) => p.seller_id === seller.id);
  const shopReviews = reviews.filter((r) => r.seller_id === seller.id);

  const avgRating =
    shopReviews.length > 0
      ? (shopReviews.reduce((sum, r) => sum + r.rating, 0) / shopReviews.length).toFixed(1)
      : "New";

  const handleReviewSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentInput.trim()) return;
    onAddReview(seller.id, ratingInput, commentInput.trim());
    setCommentInput("");
  };

  const distLabel =
    distKm < 0.5
      ? `${Math.round(distKm * 1000)}m away`
      : `${distKm.toFixed(1)} km away`;

  return (
    <div className="fixed inset-0 bg-black/40 z-50 flex items-end" onClick={onClose}>
      <div className="bg-white w-full rounded-t-[32px] max-h-[92vh] overflow-y-auto flex flex-col"
        onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="sticky top-0 bg-white pt-4 pb-3 px-5 z-20" style={{ borderBottom: `1px solid ${G.border}` }}>
          <div className="w-8 h-1 rounded-full mx-auto mb-3" style={{ background: G.muted }} />
          <div className="flex items-start justify-between">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-xl flex-shrink-0"
                style={{ background: G.surface }}>🏪</div>
              <div>
                <h3 className="font-bold text-lg leading-snug" style={{ color: "#1A2E1A" }}>
                  {seller.shop_name || seller.full_name}
                </h3>
                <div className="text-xs flex items-center gap-2 mt-0.5" style={{ color: "#6B7280" }}>
                  <span>By {seller.full_name}</span>
                  <span>·</span>
                  <span className="flex items-center gap-1 font-semibold" style={{ color: G.primary }}>
                    <MapPin size={11} /> {distLabel}
                  </span>
                </div>
              </div>
            </div>
            <button onClick={onClose} className="p-1"><X size={22} color="#6B7280" /></button>
          </div>
          {/* Badges */}
          <div className="flex flex-wrap items-center gap-2 mt-3">
            <div className="flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-bold"
              style={{ background: A.light, color: A.dark }}>
              <Star size={12} className="fill-current" style={{ color: A.primary }} />
              <span>{avgRating} ({shopReviews.length} reviews)</span>
            </div>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full"
              style={{
                background: seller.order_acceptance_mode === "PREBOOK" ? A.light : G.surface,
                color: seller.order_acceptance_mode === "PREBOOK" ? A.dark : G.primary,
              }}>
              {seller.order_acceptance_mode === "PREBOOK" ? "⏳ Pre-Booking Mode" : "⚡ Direct Orders"}
            </span>
            {seller.location_address && (
              <span className="text-xs px-2.5 py-0.5 rounded-full" style={{ background: G.pale, color: "#6B7280" }}>
                📍 {seller.location_address}
              </span>
            )}
          </div>
          {/* Tabs */}
          <div className="flex mt-4 rounded-xl p-1" style={{ background: G.surface }}>
            {(["products", "reviews"] as const).map((t) => (
              <button key={t} onClick={() => setTab(t)}
                className="flex-1 h-9 rounded-lg text-xs font-bold transition-all"
                style={{
                  background: tab === t ? "#fff" : "transparent",
                  color: tab === t ? G.primary : "#6B7280",
                  boxShadow: tab === t ? "0 2px 8px rgba(30,77,43,0.12)" : "none",
                }}>
                {t === "products" ? `Products (${shopProducts.length})` : `Reviews (${shopReviews.length})`}
              </button>
            ))}
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-4">
          {tab === "products" && (
            shopProducts.length === 0 ? (
              <div className="text-center py-12" style={{ color: "#6B7280" }}>
                <div className="text-4xl mb-2">🧺</div>
                <p className="text-sm font-semibold">No products listed by this shop yet</p>
              </div>
            ) : (
              shopProducts.map((p) => <ProductCard key={p.id} product={p} distKm={distKm} onAdd={() => addToCart(p)} />)
            )
          )}

          {tab === "reviews" && (
            <div className="space-y-5">
              <form onSubmit={handleReviewSubmit} className="rounded-2xl p-4 space-y-3"
                style={{ background: G.pale, border: `1px solid ${G.border}` }}>
                <div className="font-bold text-xs" style={{ color: "#1A2E1A" }}>Write a Review for {seller.shop_name || seller.full_name}</div>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((star) => (
                    <button key={star} type="button" onClick={() => setRatingInput(star)} className="p-1">
                      <Star size={22} className={star <= ratingInput ? "fill-current" : "text-gray-300"}
                        style={{ color: star <= ratingInput ? A.primary : undefined }} />
                    </button>
                  ))}
                  <span className="text-xs font-semibold ml-2" style={{ color: "#6B7280" }}>{ratingInput} / 5 Stars</span>
                </div>
                <textarea value={commentInput} onChange={(e) => setCommentInput(e.target.value)}
                  placeholder="Share your experience with this shop…"
                  className="w-full h-20 rounded-2xl p-3 text-xs outline-none resize-none"
                  style={{ background: "#fff", border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
                <button type="submit" disabled={!commentInput.trim()}
                  className="w-full h-10 font-bold rounded-2xl text-xs text-white disabled:opacity-50"
                  style={{ background: G.primary, boxShadow: "0 4px 14px rgba(30,77,43,0.24)" }}>
                  Submit Review ⭐
                </button>
              </form>

              <div className="space-y-3">
                <h4 className="font-bold text-xs uppercase tracking-wide" style={{ color: "#1A2E1A" }}>Customer Reviews</h4>
                {shopReviews.length === 0 ? (
                  <div className="text-center py-8 rounded-2xl p-4" style={{ background: "#fff", border: `1px solid ${G.border}`, color: "#6B7280" }}>
                    <div className="text-3xl mb-1">💬</div>
                    <p className="text-xs font-medium">No reviews yet. Be the first to review!</p>
                  </div>
                ) : (
                  shopReviews.map((r) => (
                    <div key={r.id} className="rounded-2xl p-4 space-y-1.5"
                      style={{ background: "#fff", border: `1px solid ${G.border}` }}>
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-xs" style={{ color: "#1A2E1A" }}>{r.buyer_name}</span>
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((s) => (
                            <Star key={s} size={12}
                              className={s <= r.rating ? "fill-current" : "text-gray-200"}
                              style={{ color: s <= r.rating ? A.primary : undefined }} />
                          ))}
                        </div>
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: "#6B7280" }}>{r.comment}</p>
                      <span className="text-[10px] text-gray-400 block">{timeAgo(r.created_at)}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Buyer Home ───────────────────────────────────────────────────────────────

function BuyerHome({
  user,
  products,
  sellers,
  reviews,
  cartCount,
  addToCart,
  navigate,
  showToast,
  lang,
  setLang,
  onAddReview,
}: {
  user: Profile | null;
  products: Product[];
  sellers: Profile[];
  reviews: ShopReview[];
  cartCount: number;
  addToCart: (p: Product) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
  lang: "en" | "ml";
  setLang: (l: "en" | "ml") => void;
  onAddReview: (sellerId: string, rating: number, comment: string) => void;
}) {
  const [cat, setCat] = useState<FilterCategory>("ALL");
  const [viewMode, setViewMode] = useState<"products" | "shops">("products");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedShop, setSelectedShop] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [userLocationName, setUserLocationName] = useState<string | null>(null);

  const uLat = user?.latitude ?? FALLBACK_LAT;
  const uLng = user?.longitude ?? FALLBACK_LNG;

  // Fetch user's location name on mount
  useEffect(() => {
    const fetchLocationName = async () => {
      if (uLat === FALLBACK_LAT && uLng === FALLBACK_LNG) {
        setUserLocationName(null);
        return;
      }

      try {
        const response = await fetch(
          `https://nominatim.openstreetmap.org/reverse?format=json&lat=${uLat}&lon=${uLng}&zoom=14&addressdetails=1`,
          {
            headers: {
              'User-Agent': 'KavalaApp/1.0'
            }
          }
        );
        const data = await response.json();
        
        if (data.address) {
          // Get the most relevant place name
          const placeName = 
            data.address.neighbourhood || 
            data.address.suburb || 
            data.address.city || 
            data.address.town || 
            data.address.village || 
            data.address.county ||
            "Your Area";
          setUserLocationName(placeName);
        }
      } catch (error) {
        console.warn("Failed to fetch location name:", error);
        setUserLocationName(null);
      }
    };

    fetchLocationName();
  }, [uLat, uLng]);

  useEffect(() => {
    const t = setTimeout(() => setLoading(false), 800);
    return () => clearTimeout(t);
  }, []);

  // Build a human-readable location label for the header.
  // Shows actual place name if available, otherwise generic "Near you"
  const locationLabel = (uLat !== FALLBACK_LAT || uLng !== FALLBACK_LNG)
    ? (userLocationName ? `${userLocationName} (20 km)` : "Near you (20 km)")
    : null;

  const visibleProducts = products.filter((p) => {
    const d = haversine(uLat, uLng, p.latitude, p.longitude);
    const matchesDist = d <= 20;
    const matchesCat = cat === "ALL" || p.category === cat;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.seller_name.toLowerCase().includes(q);
    return matchesDist && matchesCat && matchesSearch;
  });

  const nearbySellers = sellers.filter((s) => {
    const sLat = s.latitude ?? FALLBACK_LAT;
    const sLng = s.longitude ?? FALLBACK_LNG;
    const d = haversine(uLat, uLng, sLat, sLng);
    const matchesDist = d <= 20;
    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      (s.shop_name && s.shop_name.toLowerCase().includes(q)) ||
      s.full_name.toLowerCase().includes(q) ||
      (s.location_address && s.location_address.toLowerCase().includes(q));
    return matchesDist && matchesSearch;
  });

  const cats: FilterCategory[] = [
    "ALL",
    "VEGETABLES_FRUITS",
    "HOMECOOKED_FOOD",
    "CUSTOMISED_FOOD",
    "CRAFT_ITEMS",
    "STATIONARY",
  ];

  return (
    <div className="min-h-screen pb-20" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Sticky header — green bg like the theme */}
      <div className="sticky top-0 z-30" style={{ background: G.primary }}>
        <div className="px-4 pt-5 pb-3">
          <div className="flex items-center justify-between mb-3">
            <div>
              {locationLabel && (
                <div className="flex items-center gap-1 mb-0.5">
                  <MapPin size={12} color="rgba(255,255,255,0.6)" />
                  <span className="text-xs text-white/60 font-medium">{locationLabel}</span>
                </div>
              )}
              <span className="text-2xl font-black text-white tracking-tight" style={{ fontFamily: "Outfit, sans-serif" }}>
                {lang === "en" ? `Hi, ${user?.full_name?.split(" ")[0] ?? "there"} 👋` : `ഹായ്, ${user?.full_name?.split(" ")[0] ?? ""} 👋`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={() => setLang(lang === "en" ? "ml" : "en")}
                className="px-3 py-2 rounded-xl text-sm font-bold"
                style={{ background: "rgba(255,255,255,0.18)", color: "#fff", minHeight: 40 }}>
                {lang === "en" ? "മലയ" : "EN"}
              </button>
            </div>
          </div>
          {/* Search */}
          <div className="flex items-center gap-3 px-4 py-3 rounded-2xl" style={{ background: "rgba(255,255,255,0.16)" }}>
            <Search size={18} color="rgba(255,255,255,0.6)" className="flex-shrink-0" />
            <input type="text" placeholder={lang === "en" ? "Search products, shops…" : "ഉൽപ്പന്നങ്ങൾ, കടകൾ തിരയുക…"}
              value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1 bg-transparent outline-none text-base font-medium text-white placeholder:text-white/50" />
            {searchQuery && (
              <button onClick={() => setSearchQuery("")} className="flex-shrink-0 text-white/60">
                <X size={16} />
              </button>
            )}
          </div>
        </div>
        {/* View Mode Toggle */}
        <div className="px-4 pb-3">
          <div className="flex rounded-xl p-1" style={{ background: "rgba(255,255,255,0.12)" }}>
            {(["products", "shops"] as const).map((m) => (
              <button key={m} onClick={() => setViewMode(m)}
                className="flex-1 py-2.5 rounded-lg text-sm font-bold transition-all"
                style={{
                  background: viewMode === m ? "#fff" : "transparent",
                  color: viewMode === m ? G.primary : "rgba(255,255,255,0.8)",
                  boxShadow: viewMode === m ? "0 4px 14px rgba(30,77,43,0.20)" : "none",
                }}>
                {m === "products"
                  ? (lang === "en" ? `Nearby Products (${visibleProducts.length})` : `അടുത്തുള്ള ഉൽപ്പന്നങ്ങൾ`)
                  : (lang === "en" ? `🏪 Shops (${nearbySellers.length})` : `നാട്ടുകടകൾ`)}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Category pills */}
      {viewMode === "products" && (
        <div className="px-4 pt-3 pb-1">
          <div className="flex gap-2 overflow-x-auto pb-1" style={{ scrollbarWidth: "none" } as React.CSSProperties}>
            {cats.map((c) => (
              <button key={c} onClick={() => setCat(c)}
                className="flex-shrink-0 h-9 px-3.5 rounded-full text-xs font-semibold transition-colors"
                style={{
                  background: cat === c ? G.primary : "#fff",
                  color: cat === c ? "#fff" : G.primary,
                  boxShadow: cat === c ? "0 4px 14px rgba(30,77,43,0.24)" : "0 2px 8px rgba(30,77,43,0.08)",
                }}>
                {CAT_LABELS[c]}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Content */}
      <div className="px-4 space-y-4 pt-3">
        {loading ? (
          <><ProductCardSkeleton /><ProductCardSkeleton /></>
        ) : viewMode === "products" ? (
          visibleProducts.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center">
              <span className="text-5xl mb-4">🌾</span>
              <p className="font-semibold text-base" style={{ color: G.primary }}>No products nearby</p>
              <p className="text-xs mt-1" style={{ color: "#6B7280" }}>Try searching for a unique shop name or another category!</p>
            </div>
          ) : (
            visibleProducts.map((p) => {
              const d = haversine(uLat, uLng, p.latitude, p.longitude);
              const sellerObj = sellers.find((s) => s.id === p.seller_id);
              return (
                <div key={p.id}>
                  <ProductCard product={p} distKm={d} onAdd={() => addToCart(p)} />
                  {sellerObj && (
                    <button onClick={() => setSelectedShop(sellerObj)}
                      className="mt-1.5 text-xs font-semibold underline flex items-center gap-1"
                      style={{ color: G.light }}>
                      <Store size={12} /> View {sellerObj.shop_name || sellerObj.full_name} & Reviews
                    </button>
                  )}
                </div>
              );
            })
          )
        ) : (
          nearbySellers.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center">
              <span className="text-5xl mb-4">🏪</span>
              <p className="font-semibold text-base" style={{ color: G.primary }}>No shops within 20 km</p>
              <p className="text-xs mt-1" style={{ color: "#6B7280" }}>Check back soon as new local sellers join Kavala!</p>
            </div>
          ) : (
            nearbySellers.map((seller) => {
              const sLat = seller.latitude ?? FALLBACK_LAT;
              const sLng = seller.longitude ?? FALLBACK_LNG;
              const d = haversine(uLat, uLng, sLat, sLng);
              const shopRevs = reviews.filter((r) => r.seller_id === seller.id);
              const avgR = shopRevs.length > 0
                ? (shopRevs.reduce((sum, r) => sum + r.rating, 0) / shopRevs.length).toFixed(1)
                : "New";
              const shopItemCount = products.filter((p) => p.seller_id === seller.id).length;
              return (
                <div key={seller.id} className="rounded-3xl p-4 space-y-3"
                  style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl flex items-center justify-center text-xl flex-shrink-0"
                        style={{ background: G.surface }}>🏪</div>
                      <div>
                        <div className="font-bold text-sm" style={{ color: "#1A2E1A" }}>{seller.shop_name || seller.full_name}</div>
                        <div className="text-xs mt-0.5" style={{ color: "#6B7280" }}>
                          {seller.full_name} · {seller.location_address || "Local area"}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold"
                      style={{ background: A.light, color: A.dark }}>
                      <Star size={11} className="fill-current" style={{ color: A.primary }} />
                      <span>{avgR}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between text-xs pt-1" style={{ borderTop: `1px solid ${G.border}` }}>
                    <div className="flex items-center gap-2">
                      <span style={{ color: "#6B7280" }}>📍 {d.toFixed(1)} km away</span>
                      <span className="font-semibold" style={{ color: G.primary }}>📦 {shopItemCount} items</span>
                    </div>
                    <span className="font-semibold px-2 py-0.5 rounded-full text-[10px]"
                      style={{
                        background: seller.order_acceptance_mode === "PREBOOK" ? A.light : G.surface,
                        color: seller.order_acceptance_mode === "PREBOOK" ? A.dark : G.primary,
                      }}>
                      {seller.order_acceptance_mode === "PREBOOK" ? "⏳ Pre-Booking" : "⚡ Direct Orders"}
                    </span>
                  </div>
                  <button onClick={() => setSelectedShop(seller)}
                    className="w-full h-11 font-bold rounded-2xl text-xs flex items-center justify-center gap-1.5 text-white"
                    style={{ background: G.primary, boxShadow: "0 4px 14px rgba(30,77,43,0.24)" }}>
                    <Store size={14} /> View Shop, Products & Reviews ({shopRevs.length}) →
                  </button>
                </div>
              );
            })
          )
        )}
      </div>

      {/* Volunteer CTA */}
      {!loading && (
        <div className="mx-4 mt-6 mb-4 rounded-3xl p-5"
          style={{ background: A.light, border: `1px solid rgba(217,119,6,0.20)` }}>
          <div className="text-base font-bold mb-1" style={{ color: "#1A2E1A" }}>Got a two-wheeler? 🛵</div>
          <div className="text-sm mb-4 leading-relaxed" style={{ color: "#6B7280" }}>
            Help your neighbors get their orders delivered and earn goodwill in your community.
          </div>
          <button onClick={() => navigate("register")}
            className="h-11 px-6 font-bold rounded-2xl text-sm text-white"
            style={{ background: A.dark, boxShadow: `0 4px 14px rgba(180,83,9,0.28)` }}>
            Join as Volunteer 🛵
          </button>
        </div>
      )}

      {selectedShop && (
        <ShopModal seller={selectedShop} user={user} products={products} reviews={reviews}
          distKm={haversine(uLat, uLng, selectedShop.latitude ?? FALLBACK_LAT, selectedShop.longitude ?? FALLBACK_LNG)}
          addToCart={addToCart} onClose={() => setSelectedShop(null)} onAddReview={onAddReview} />
      )}

      <BottomNav active="home" cartCount={cartCount} navigate={navigate} />
    </div>
  );
}

function ProductCardSkeleton() {
  return (
    <div className="rounded-3xl overflow-hidden" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
      <Skeleton className="w-full h-40" />
      <div className="p-4 space-y-2.5">
        <Skeleton className="h-4 w-3/4" />
        <Skeleton className="h-5 w-1/3" />
        <Skeleton className="h-4 w-1/2" />
        <Skeleton className="h-12 w-full mt-1" />
      </div>
    </div>
  );
}

function ProductCard({
  product,
  distKm,
  onAdd,
}: {
  product: Product;
  distKm: number;
  onAdd: () => void;
}) {
  const distLabel =
    distKm < 0.5
      ? `${Math.round(distKm * 1000)}m away`
      : `${distKm.toFixed(1)} km away`;

  const available = product.is_in_stock && (product.stock_quantity === undefined || product.stock_quantity > 0);

  return (
    <div className="rounded-3xl overflow-hidden" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
      <div className="relative h-40" style={{ background: G.surface }}>
        {product.image_url ? (
          <img src={product.image_url} alt={product.name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-4xl">🛒</div>
        )}
        <span className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-xs font-bold"
          style={{
            background: available ? G.primary : "#DC2626",
            color: "#fff",
            boxShadow: available ? "0 2px 8px rgba(30,77,43,0.30)" : "none",
          }}>
          {available
            ? product.stock_quantity !== undefined ? `In Stock (${product.stock_quantity} left)` : "In Stock"
            : "Out of Stock"}
        </span>
      </div>
      <div className="p-4">
        <div className="font-semibold text-sm mb-1" style={{ color: "#1A2E1A" }}>{product.name}</div>
        <div className="font-black text-xl mb-1" style={{ color: G.primary }}>₹{product.price}</div>
        <div className="text-xs mb-3" style={{ color: "#6B7280" }}>
          {product.seller_name} · {distLabel}
        </div>
        <button onClick={onAdd} disabled={!available}
          className="w-full py-3 font-bold rounded-2xl text-sm text-white disabled:opacity-40 transition-all active:scale-[0.97]"
          style={{
            background: available ? G.primary : G.muted,
            boxShadow: available ? "0 6px 22px rgba(30,77,43,0.28)" : "none",
          }}>
          {available ? "Add to Sanchi 🛒" : "Out of Stock"}
        </button>
      </div>
    </div>
  );
}

// ─── Sanchi (Cart) ────────────────────────────────────────────────────────────

function SanchiScreen({
  user,
  cart,
  cartTotal,
  cartCount,
  updateQty,
  onPlaceOrder,
  navigate,
  showToast,
  sellers,
  products,
}: {
  user: Profile | null;
  cart: CartItem[];
  cartTotal: number;
  cartCount: number;
  updateQty: (id: string, delta: number) => void;
  onPlaceOrder: (address: string, location?: { lat?: number; lng?: number }) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
  sellers: Profile[];
  products: Product[];
}) {
  const [showSheet, setShowSheet] = useState(false);
  const [addressMode, setAddressMode] = useState<CheckoutAddressMode>("default");
  const [address, setAddress] = useState("");
  const [currentLocation, setCurrentLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [placing, setPlacing] = useState(false);

  const hasDefaultAddress = user?.default_delivery_address && user.default_delivery_address.trim().length > 0;

  // Initialize address mode based on whether user has default address
  useEffect(() => {
    if (hasDefaultAddress) {
      setAddressMode("default");
      setAddress(user.default_delivery_address || "");
    } else {
      setAddressMode("new");
      setAddress("");
    }
  }, [hasDefaultAddress, user?.default_delivery_address]);

  const resolveCurrentLocation = () => {
    if (!navigator.geolocation) {
      showToast("Geolocation is not supported by your browser", "error");
      return Promise.resolve(null);
    }

    return new Promise<{ lat: number; lng: number } | null>((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (position) => resolve({ lat: position.coords.latitude, lng: position.coords.longitude }),
        () => {
          showToast("Could not read your current location. Please allow location access.", "error");
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 0 }
      );
    });
  };

  const handleConfirm = async () => {
    const finalAddress = addressMode === "default" && hasDefaultAddress 
      ? user?.default_delivery_address || ""
      : address;

    let finalLocation = addressMode === "current"
      ? currentLocation
      : user?.latitude && user?.longitude
        ? { lat: user.latitude, lng: user.longitude }
        : null;

    if (addressMode === "current" && !finalLocation) {
      finalLocation = await resolveCurrentLocation();
      if (finalLocation) setCurrentLocation(finalLocation);
    }

    if (!finalAddress.trim() && addressMode !== "current") { 
      showToast("Enter delivery address", "error"); 
      return; 
    }

    if (addressMode === "current" && !finalLocation) {
      showToast("Please enable current location to use this option", "error");
      return;
    }
    
    setPlacing(true);
    setTimeout(() => {
      setPlacing(false);
      setShowSheet(false);
      onPlaceOrder(
        addressMode === "current" ? "Current location" : finalAddress,
        finalLocation || undefined
      );
    }, 900);
  };

  return (
    <div className="min-h-screen pb-20" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Header — green like buyer home */}
      <div className="flex-shrink-0 px-4 pt-5 pb-4" style={{ background: G.primary }}>
        <div className="flex items-center gap-3">
          <button onClick={() => navigate("buyer-home")} className="w-10 h-10 rounded-2xl flex items-center justify-center flex-shrink-0"
            style={{ background: "rgba(255,255,255,0.18)" }}>
            <ArrowLeft size={20} color="#fff" />
          </button>
          <div>
            <h1 className="text-2xl font-black text-white" style={{ fontFamily: "Outfit, sans-serif" }}>Sanchi 🛒</h1>
            {cartCount > 0 && <p className="text-white/60 text-sm">{cartCount} item{cartCount !== 1 ? "s" : ""}</p>}
          </div>
        </div>
      </div>

      {cart.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-8 text-center">
          <div className="text-6xl mb-5">🧺</div>
          <h3 className="font-bold text-lg mb-2" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Your Sanchi is empty</h3>
          <p className="text-sm mb-6" style={{ color: "#6B7280" }}>Start shopping locally!</p>
          <button onClick={() => navigate("buyer-home")}
            className="h-12 px-8 font-bold rounded-2xl text-white"
            style={{ background: G.primary, boxShadow: "0 6px 22px rgba(30,77,43,0.28)" }}>
            Browse local sellers
          </button>
        </div>
      ) : (
        <div className="px-4 pt-4 space-y-3">
          <p className="text-xs font-bold uppercase tracking-wide" style={{ color: "#6B7280" }}>
            Items from {cart[0].sellerName}
          </p>

          {cart.map((item) => (
            <div key={item.productId} className="flex items-center gap-3 p-4 rounded-3xl"
              style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
              <div className="w-12 h-12 rounded-2xl flex-shrink-0 overflow-hidden" style={{ background: G.surface }}>
                {item.imageUrl
                  ? <img src={item.imageUrl} alt={item.productName} className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center text-xl">🛒</div>}
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-semibold text-sm truncate" style={{ color: "#1A2E1A" }}>{item.productName}</div>
                <div className="font-black text-base" style={{ color: G.primary }}>₹{item.unitPrice}</div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button onClick={() => updateQty(item.productId, -1)}
                  className="w-9 h-9 rounded-xl flex items-center justify-center"
                  style={{ background: G.surface }}>
                  <Minus size={14} color={G.primary} />
                </button>
                <span className="w-6 text-center font-black text-sm" style={{ color: "#1A2E1A" }}>{item.quantity}</span>
                <button onClick={() => updateQty(item.productId, 1)}
                  className="w-9 h-9 rounded-xl flex items-center justify-center"
                  style={{ background: G.primary }}>
                  <Plus size={14} color="#fff" />
                </button>
              </div>
            </div>
          ))}

          {/* Summary */}
          <div className="rounded-3xl p-4 space-y-3" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
            <div className="font-bold" style={{ color: G.primary }}>Order Summary</div>
            <div className="flex justify-between text-sm" style={{ color: "#6B7280" }}>
              <span>Subtotal ({cartCount} items)</span>
              <span>₹{cartTotal}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span style={{ color: "#6B7280" }}>Delivery</span>
              <span className="font-semibold" style={{ color: G.light }}>Free</span>
            </div>
            <div className="pt-3 flex justify-between font-bold" style={{ borderTop: `1px solid ${G.border}`, color: "#1A2E1A" }}>
              <span className="text-base">Total</span>
              <span className="text-2xl font-black" style={{ color: G.primary }}>₹{cartTotal}</span>
            </div>
          </div>

          <button onClick={() => setShowSheet(true)}
            className="w-full py-4 font-bold rounded-2xl text-lg text-white"
            style={{ background: G.primary, boxShadow: "0 6px 22px rgba(30,77,43,0.28)" }}>
            Place Order · ₹{cartTotal}
          </button>
        </div>
      )}

      <BottomNav active="sanchi" cartCount={cartCount} navigate={navigate} />

      {/* Checkout bottom sheet */}
      {showSheet && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end" onClick={() => setShowSheet(false)}>
          <div className="bg-white w-full rounded-t-[32px] p-6 space-y-5" onClick={(e) => e.stopPropagation()}>
            <div className="w-8 h-1 rounded-full mx-auto" style={{ background: G.muted }} />
            <h3 className="font-bold text-xl" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Confirm Order</h3>

            <div className="rounded-2xl p-4 space-y-2" style={{ background: G.pale }}>
              {cart.map((item) => (
                <div key={item.productId} className="flex justify-between text-sm">
                  <span style={{ color: "#6B7280" }}>{item.productName} ×{item.quantity}</span>
                  <span className="font-semibold" style={{ color: "#1A2E1A" }}>₹{item.unitPrice * item.quantity}</span>
                </div>
              ))}
              <div className="pt-2 flex justify-between font-bold" style={{ borderTop: `1px solid ${G.border}`, color: "#1A2E1A" }}>
                <span>Total</span><span style={{ color: G.primary }}>₹{cartTotal}</span>
              </div>
            </div>

            <div>
              <label className="text-sm font-bold block mb-2" style={{ color: G.primary }}>Delivery address</label>
              <div className="space-y-2 mb-3">
                {hasDefaultAddress && (
                  <button type="button" onClick={() => { setAddressMode("default"); setAddress(user?.default_delivery_address || ""); setCurrentLocation(null); }}
                    className="w-full p-3 rounded-2xl text-left transition-all"
                    style={{ background: addressMode === "default" ? G.surface : G.pale, border: addressMode === "default" ? `2px solid ${G.primary}` : `1px solid ${G.border}` }}>
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-bold text-xs" style={{ color: G.primary }}>🏠 Use Default Address</span>
                      {addressMode === "default" && <Check size={14} strokeWidth={3} style={{ color: G.primary }} />}
                    </div>
                    <p className="text-xs leading-relaxed" style={{ color: "#6B7280" }}>{user?.default_delivery_address}</p>
                  </button>
                )}
                <button type="button" onClick={async () => {
                  setAddressMode("current");
                  const location = await resolveCurrentLocation();
                  if (location) setCurrentLocation(location);
                  else setAddressMode(hasDefaultAddress ? "default" : "new");
                }}
                  className="w-full p-3 rounded-2xl text-left transition-all"
                  style={{ background: addressMode === "current" ? "#EFF6FF" : G.pale, border: addressMode === "current" ? "2px solid #2563EB" : `1px solid ${G.border}` }}>
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-bold text-xs" style={{ color: "#1A2E1A" }}>📍 Use Current Location</span>
                    {addressMode === "current" && <Check size={14} strokeWidth={3} color="#2563EB" />}
                  </div>
                  <p className="text-xs" style={{ color: "#6B7280" }}>Deliver to where you are right now.</p>
                </button>
                <button type="button" onClick={() => { setAddressMode("new"); setAddress(""); setCurrentLocation(null); }}
                  className="w-full p-3 rounded-2xl text-left transition-all"
                  style={{ background: addressMode === "new" ? G.surface : G.pale, border: addressMode === "new" ? `2px solid ${G.primary}` : `1px solid ${G.border}` }}>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-xs" style={{ color: "#1A2E1A" }}>📝 Enter New Address</span>
                    {addressMode === "new" && <Check size={14} strokeWidth={3} style={{ color: G.primary }} />}
                  </div>
                </button>
              </div>

              {(addressMode === "new" || (!hasDefaultAddress && addressMode !== "current")) && (
                <textarea placeholder="House no., street, landmark…" value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  className="w-full h-20 rounded-2xl px-4 py-3 text-sm outline-none resize-none"
                  style={{ background: G.pale, border: `1px solid ${G.border}`, color: "#1A2E1A" }} />
              )}

              {addressMode === "current" && currentLocation && (
                <div className="mt-3 rounded-2xl border border-blue-200 bg-blue-50 p-3 space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold text-blue-800">
                    <span>Current location selected</span>
                    <a href={buildGoogleMapsUrl(currentLocation.lat, currentLocation.lng)} target="_blank" rel="noopener noreferrer" className="underline">Open map</a>
                  </div>
                  <div className="text-[11px] text-blue-700">Lat: {currentLocation.lat.toFixed(6)} | Lng: {currentLocation.lng.toFixed(6)}</div>
                </div>
              )}
            </div>

            <button onClick={handleConfirm} disabled={placing}
              className="w-full py-4 font-bold rounded-2xl text-lg text-white disabled:opacity-60"
              style={{ background: placing ? G.muted : G.primary, boxShadow: placing ? "none" : "0 6px 22px rgba(30,77,43,0.28)" }}>
              {placing ? "Placing order…" : "Confirm Order"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ProfileScreen({
  user,
  orders,
  navigate,
  onLogout,
}: {
  user: Profile | null;
  orders: Order[];
  navigate: (s: Screen) => void;
  onLogout: () => void;
}) {
  return (
    <div className="min-h-screen pb-20" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Green header */}
      <div className="px-4 pt-5 pb-5" style={{ background: G.primary }}>
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full flex items-center justify-center flex-shrink-0"
            style={{ background: "rgba(255,255,255,0.20)", boxShadow: "0 0 0 3px rgba(255,255,255,0.14)" }}>
            <span className="text-white text-xl font-black">{user ? initials(user.full_name) : "?"}</span>
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-white font-bold text-lg" style={{ fontFamily: "Outfit, sans-serif" }}>{user?.full_name ?? "Guest"}</div>
            <div className="text-white/60 text-sm">+91 {user?.phone}</div>
          </div>
          <button onClick={onLogout}
            className="px-3 py-1.5 rounded-xl text-xs font-semibold"
            style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>
            Sign out
          </button>
        </div>
      </div>

      <div className="px-4 pt-5 space-y-5">
        <h3 className="font-bold text-base" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>My Orders</h3>
        {orders.length === 0 ? (
          <div className="rounded-3xl p-8 text-center" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
            <div className="text-4xl mb-3">🧺</div>
            <p className="text-sm mb-4" style={{ color: "#6B7280" }}>No orders yet</p>
            <button onClick={() => navigate("buyer-home")}
              className="h-10 px-6 rounded-2xl text-sm font-bold text-white"
              style={{ background: G.primary, boxShadow: "0 4px 14px rgba(30,77,43,0.24)" }}>
              Browse local sellers
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {orders.map((o) => <OrderTrackCard key={o.id} order={o} />)}
          </div>
        )}
      </div>

      <BottomNav active="profile" cartCount={0} navigate={navigate} />
    </div>
  );
}

function OrderTrackCard({ order }: { order: Order }) {
  const showOtp = order.status === "READY" || order.status === "OUT_FOR_DELIVERY";
  return (
    <div className="rounded-3xl p-4 space-y-2" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
      <div className="flex items-start justify-between">
        <div>
          <span className="font-bold text-sm" style={{ color: "#1A2E1A" }}>{order.id}</span>
          <div className="text-xs mt-0.5" style={{ color: "#6B7280" }}>
            {order.seller_name} · {timeAgo(order.created_at)}
          </div>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${STATUS_COLORS[order.status]}`}>
          {STATUS_LABELS[order.status]}
        </span>
      </div>
      <div className="text-xs" style={{ color: "#6B7280" }}>
        {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
      </div>
      {order.status === "ORDER_REQUESTED" && (
        <div className="rounded-2xl p-3 text-xs mt-2" style={{ background: A.light, border: `1px solid rgba(217,119,6,0.25)`, color: A.dark }}>
          <div className="font-bold flex items-center gap-1.5 mb-1">⏳ Order Requested — Waiting for confirmation</div>
          <p className="leading-relaxed" style={{ color: A.dark, opacity: 0.85 }}>
            This seller requires pre-booking. Your request has been sent and is awaiting seller approval.
          </p>
        </div>
      )}
      <div className="flex items-center justify-between pt-1">
        <span className="font-black text-base" style={{ color: G.primary }}>₹{order.total_amount}</span>
        {showOtp && order.otp && (
          <div className="flex items-center gap-2 rounded-2xl px-3 py-1.5" style={{ background: "#F3F0FF", border: "1px solid #DDD6FE" }}>
            <span className="text-xs font-medium" style={{ color: "#7C3AED" }}>OTP</span>
            <span className="text-base font-black tracking-[0.2em]" style={{ color: "#6D28D9" }}>{order.otp}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function SellerDashboard({
  user, products, orders, navigate, showToast,
  onToggleStock, onAddProduct, onUpdateOrderStatus, onLogout,
}: {
  user: Profile | null; products: Product[]; orders: Order[];
  navigate: (s: Screen) => void; showToast: (m: string, t?: "success" | "error") => void;
  onToggleStock: (id: string) => void; onAddProduct: (p: Product) => void;
  onUpdateOrderStatus: (id: string, s: OrderStatus) => void; onLogout: () => void;
}) {
  const [tab, setTab] = useState<"products" | "orders">("products");
  const [addOpen, setAddOpen] = useState(false);

  const pending = orders.filter((o) => ["PENDING", "ACCEPTED", "ORDER_REQUESTED"].includes(o.status)).length;
  const requestedOrders = orders.filter((o) => o.status === "ORDER_REQUESTED");

  return (
    <div className="min-h-screen" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Green header */}
      <div className="px-4 pt-5 pb-4" style={{ background: G.primary }}>
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-full flex items-center justify-center flex-shrink-0"
              style={{ background: "rgba(255,255,255,0.20)" }}>
              <span className="text-white text-lg font-black">{user ? initials(user.full_name) : "?"}</span>
            </div>
            <div>
              <div className="text-white font-bold text-base" style={{ fontFamily: "Outfit, sans-serif" }}>{user?.full_name}</div>
              {user?.shop_name && <div className="text-white/70 text-xs font-semibold mt-0.5">🏪 {user.shop_name}</div>}
              <div className="text-white/50 text-xs">+91 {user?.phone}</div>
            </div>
          </div>
          <button onClick={onLogout} className="text-xs px-3 py-1.5 rounded-xl font-semibold"
            style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>Sign out</button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-2xl p-3 flex flex-col items-center text-center" style={{ background: "rgba(255,255,255,0.14)" }}>
            <div className="text-2xl font-black text-white">{products.length}</div>
            <div className="text-white/60 text-xs mt-0.5">Total Products</div>
          </div>
          <div className="rounded-2xl p-3 flex flex-col items-center text-center" style={{ background: "rgba(255,255,255,0.14)" }}>
            <div className="text-2xl font-black" style={{ color: A.light }}>{pending}</div>
            <div className="text-white/60 text-xs mt-0.5">Pending Orders</div>
          </div>
        </div>

        {/* Order mode badge */}
        <div className="mt-3 flex items-center gap-2 text-xs">
          <span className="font-semibold px-2.5 py-1 rounded-full"
            style={{
              background: user?.order_acceptance_mode === "PREBOOK" ? A.light : G.surface,
              color: user?.order_acceptance_mode === "PREBOOK" ? A.dark : G.primary,
            }}>
            {user?.order_acceptance_mode === "PREBOOK" ? "⏳ Pre-Booking Mode" : "⚡ Direct Orders"}
          </span>
        </div>
      </div>

      {/* Tabs */}
      <div className="px-4 pt-3 pb-0 bg-white" style={{ borderBottom: `1px solid ${G.border}` }}>
        <div className="flex gap-6">
          {(["products", "orders"] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)}
              className="pb-3 pt-1 text-sm font-bold capitalize transition-all"
              style={{
                color: tab === t ? G.primary : "#9CA3AF",
                borderBottom: tab === t ? `3px solid ${G.primary}` : "3px solid transparent",
              }}>
              {t === "products" ? `Products (${products.length})` : `Orders (${orders.length})`}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 pt-4 pb-8 space-y-3">
        {tab === "products" && (
          <>
            <button onClick={() => setAddOpen(true)}
              className="w-full h-12 rounded-2xl font-semibold flex items-center justify-center gap-2 text-sm"
              style={{ border: `1.5px dashed ${G.primary}`, background: "transparent", color: G.primary }}>
              <Plus size={17} />Add new product
            </button>
            {products.map((p) => <SellerProductRow key={p.id} product={p} onToggle={() => onToggleStock(p.id)} />)}
          </>
        )}
        {tab === "orders" && (
          <>
            {requestedOrders.length > 0 && (
              <div className="rounded-3xl p-4 mb-4 space-y-3"
                style={{ background: A.light, border: `1px solid rgba(217,119,6,0.25)` }}>
                <div className="flex items-center justify-between">
                  <span className="font-bold text-xs flex items-center gap-1.5" style={{ color: A.dark }}>
                    ⏳ Pre-Booking Requests ({requestedOrders.length})
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: A.primary, color: "#fff" }}>Approval Required</span>
                </div>
                <p className="text-xs" style={{ color: A.dark, opacity: 0.8 }}>Please accept or decline the following pre-booking requests:</p>
                <div className="space-y-2">
                  {requestedOrders.map((o) => (
                    <SellerOrderCard key={o.id} order={o}
                      onAcceptRequest={() => { onUpdateOrderStatus(o.id, "ACCEPTED"); showToast("Pre-booking accepted!", "success"); }}
                      onDeclineRequest={() => { onUpdateOrderStatus(o.id, "CANCELLED"); showToast("Order request declined.", "error"); }}
                      onMarkReady={() => { onUpdateOrderStatus(o.id, "READY"); showToast("Marked as Ready!"); }} />
                  ))}
                </div>
              </div>
            )}
            {orders.length === 0 ? (
              <div className="text-center py-14">
                <div className="text-4xl mb-3">📦</div>
                <p className="text-sm" style={{ color: "#6B7280" }}>No orders yet</p>
              </div>
            ) : (
              orders.filter((o) => o.status !== "ORDER_REQUESTED").map((o) => (
                <SellerOrderCard key={o.id} order={o}
                  onMarkReady={() => { onUpdateOrderStatus(o.id, "READY"); showToast("Marked as Ready! Volunteers notified."); }} />
              ))
            )}
          </>
        )}
      </div>

      {addOpen && (
        <AddProductSheet user={user} showToast={showToast} onClose={() => setAddOpen(false)}
          onAdd={(p) => { onAddProduct(p); setAddOpen(false); showToast(`${p.name} listed!`); }} />
      )}
    </div>
  );
}

function SellerProductRow({ product, onToggle }: { product: Product; onToggle: () => void }) {
  const isAvailable = product.is_in_stock && (product.stock_quantity === undefined || product.stock_quantity > 0);
  return (
    <div className="flex items-center gap-3 p-3 rounded-3xl" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
      <div className="w-14 h-14 rounded-2xl flex-shrink-0 overflow-hidden" style={{ background: G.surface }}>
        {product.image_url
          ? <img src={product.image_url} alt={product.name} className="w-full h-full object-cover" />
          : <div className="w-full h-full flex items-center justify-center text-2xl">🛒</div>}
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-sm truncate" style={{ color: "#1A2E1A" }}>{product.name}</div>
        <div className="text-xs mt-0.5" style={{ color: "#6B7280" }}>{CAT_LABELS[product.category]}</div>
        <div className="flex items-center gap-2 mt-0.5">
          <span className="font-black text-sm" style={{ color: G.primary }}>₹{product.price}</span>
          <span className="text-xs font-medium" style={{ color: "#6B7280" }}>
            ({product.stock_quantity !== undefined ? `${product.stock_quantity} available` : isAvailable ? "In stock" : "0 available"})
          </span>
        </div>
      </div>
      <button onClick={onToggle}
        className="flex-shrink-0 h-10 px-4 rounded-2xl text-xs font-bold transition-all"
        style={{
          background: isAvailable ? "#DCFCE7" : "#FEE2E2",
          color: isAvailable ? G.light : "#DC2626",
          border: isAvailable ? "1px solid #86EFAC" : "1px solid #FCA5A5",
        }}>
        {isAvailable ? "In Stock" : "Out of Stock"}
      </button>
    </div>
  );
}

function SellerOrderCard({ order, onMarkReady, onAcceptRequest, onDeclineRequest }: {
  order: Order; onMarkReady: () => void;
  onAcceptRequest?: () => void; onDeclineRequest?: () => void;
}) {
  return (
    <div className="rounded-3xl p-4 space-y-2" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
      <div className="flex items-start justify-between">
        <div>
          <span className="font-bold text-sm" style={{ color: "#1A2E1A" }}>{order.id}</span>
          <div className="text-xs mt-0.5" style={{ color: "#6B7280" }}>{order.buyer_name} · {timeAgo(order.created_at)}</div>
        </div>
        <span className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${STATUS_COLORS[order.status]}`}>
          {STATUS_LABELS[order.status]}
        </span>
      </div>
      <div className="text-xs" style={{ color: "#6B7280" }}>{order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}</div>
      <div className="flex items-center justify-between pt-1">
        <span className="font-black text-lg" style={{ color: G.primary }}>₹{order.total_amount}</span>
        {order.status === "ORDER_REQUESTED" && onAcceptRequest && onDeclineRequest && (
          <div className="flex items-center gap-2">
            <button onClick={onDeclineRequest}
              className="h-9 px-3 rounded-2xl text-xs font-bold"
              style={{ background: "#FEE2E2", color: "#DC2626" }}>Decline</button>
            <button onClick={onAcceptRequest}
              className="h-9 px-4 rounded-2xl text-xs font-bold text-white"
              style={{ background: G.light, boxShadow: "0 4px 14px rgba(45,106,63,0.28)" }}>Accept</button>
          </div>
        )}
        {order.status === "ACCEPTED" && (
          <button onClick={onMarkReady}
            className="h-10 px-4 rounded-2xl text-xs font-bold text-white"
            style={{ background: "#7C3AED", boxShadow: "0 4px 14px rgba(124,58,237,0.28)" }}>
            Mark as Ready
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Image Compression Helper ─────────────────────────────────────────────────
/** Compress an image File to a Blob using a canvas, capping dimensions and quality. */
const compressImage = (file: File, maxW = 1200, maxH = 1200, quality = 0.8): Promise<Blob> => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = (event) => {
      const img = new Image();
      img.src = event.target?.result as string;
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let width = img.width;
        let height = img.height;
        if (width > height) {
          if (width > maxW) { height = Math.round((height * maxW) / width); width = maxW; }
        } else {
          if (height > maxH) { width = Math.round((width * maxH) / height); height = maxH; }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        ctx?.drawImage(img, 0, 0, width, height);
        canvas.toBlob(
          (blob) => { if (blob) resolve(blob); else reject(new Error("Canvas toBlob failed")); },
          "image/jpeg",
          quality
        );
      };
      img.onerror = (err) => reject(err);
    };
    reader.onerror = (err) => reject(err);
  });
};

// ─── Cloudinary Upload Helpers ────────────────────────────────────────────────
const CLOUDINARY_CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME;
const CLOUDINARY_UPLOAD_PRESET = import.meta.env.VITE_CLOUDINARY_UPLOAD_PRESET;

/** Upload a pre-compressed Blob to Cloudinary via unsigned preset.
 *  Retries up to `retries` times with exponential backoff. */
const uploadToCloudinaryWithRetry = async (
  blob: Blob,
  folder: string,
  retries = 3,
  delay = 1000
): Promise<string> => {
  const url = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;
  for (let i = 0; i < retries; i++) {
    try {
      const formData = new FormData();
      formData.append("file", blob, `upload_${Date.now()}.jpg`);
      formData.append("upload_preset", CLOUDINARY_UPLOAD_PRESET);
      formData.append("folder", folder);
      const res = await fetch(url, { method: "POST", body: formData });
      if (!res.ok) throw new Error(`Cloudinary responded with status ${res.status}`);
      const data = await res.json();
      return data.secure_url as string;
    } catch (err) {
      if (i === retries - 1) throw err;
      console.warn(`Cloudinary upload attempt ${i + 1} failed. Retrying in ${delay}ms…`, err);
      await new Promise((res) => setTimeout(res, delay));
      delay *= 2;
    }
  }
  throw new Error("Cloudinary upload failed after maximum retries");
};

/** Compress + upload a volunteer document file to Cloudinary. */
const uploadDocument = async (userId: string, fieldName: string, file: File): Promise<string> => {
  const compressedBlob = await compressImage(file, 1200, 1200, 0.8);
  return uploadToCloudinaryWithRetry(compressedBlob, `kavala/volunteer_docs/${userId}/${fieldName}`);
};

// ─── UPI QR Code Generation ───────────────────────────────────────────────────

/** Generate UPI payment URL according to NPCI standard */
const generateUPIPaymentURL = (
  upiId: string,
  payeeName: string,
  amount: number,
  transactionNote: string = "Payment"
): string => {
  const params = new URLSearchParams({
    pa: upiId, // Payee address (UPI ID)
    pn: payeeName, // Payee name
    am: amount.toFixed(2), // Amount
    cu: "INR", // Currency
    tn: transactionNote, // Transaction note
  });
  return `upi://pay?${params.toString()}`;
};

/** Generate QR code data URL for UPI payment using qrcode library approach
 *  Since we don't have a QR library installed, we'll use a free QR code API */
const generateUPIQRCode = (upiPaymentURL: string): string => {
  // Using goqr.me free API to generate QR code
  const encodedURL = encodeURIComponent(upiPaymentURL);
  return `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodedURL}`;
};

function AddProductSheet({
  user,
  onClose,
  onAdd,
  showToast,
}: {
  user: Profile | null;
  onClose: () => void;
  onAdd: (p: Product) => void;
  showToast: (m: string, t?: "success" | "error") => void;
}) {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [stockQty, setStockQty] = useState("10");
  const [cat, setCat] = useState<ProductCategory>("VEGETABLES_FRUITS");
  const [desc, setDesc] = useState("");
  const [inStock, setInStock] = useState(true);
  const [saving, setSaving] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const cats: ProductCategory[] = [
    "VEGETABLES_FRUITS",
    "HOMECOOKED_FOOD",
    "CUSTOMISED_FOOD",
    "CRAFT_ITEMS",
    "STATIONARY",
  ];

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    
    // Validate file type
    if (!file.type.startsWith("image/")) {
      showToast("Please select an image file", "error");
      return;
    }
    
    // Validate file size (max 10MB)
    if (file.size > 10 * 1024 * 1024) {
      showToast("Image size must be less than 10MB", "error");
      return;
    }
    
    setImageFile(file);
    
    // Create preview
    const reader = new FileReader();
    reader.onload = (event) => {
      setImagePreview(event.target?.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveImage = () => {
    setImageFile(null);
    setImagePreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSave = async () => {
    if (!name.trim()) { showToast("Enter product name", "error"); return; }
    if (!price || isNaN(Number(price)) || Number(price) <= 0) {
      showToast("Enter valid price", "error");
      return;
    }
    if (stockQty === "" || isNaN(Number(stockQty)) || Number(stockQty) < 0) {
      showToast("Enter valid quantity available", "error");
      return;
    }
    
    const qty = Math.max(0, Number(stockQty));
    setSaving(true);
    
    try {
      let imageUrl: string | undefined = undefined;
      
      // Upload image if one was selected
      if (imageFile) {
        setUploading(true);
        showToast("Uploading image...", "success");
        
        try {
          const compressedBlob = await compressImage(imageFile, 1200, 1200, 0.85);
          imageUrl = await uploadToCloudinaryWithRetry(
            compressedBlob, 
            `kavala/products/${user?.id || 'seller'}`, 
            3
          );
          showToast("Image uploaded successfully!", "success");
        } catch (uploadErr: any) {
          console.error("Image upload failed:", uploadErr);
          showToast("Image upload failed. Product will be added without image.", "error");
          // Continue without image rather than failing completely
        } finally {
          setUploading(false);
        }
      }
      
      const p: Product = {
        id: `p-${Date.now()}`,
        seller_id: user?.id ?? "seller-1",
        seller_name: user?.full_name ?? "Seller",
        name: name.trim(),
        description: desc.trim() || undefined,
        price: Number(price),
        category: cat,
        stock_quantity: qty,
        is_in_stock: qty > 0 && inStock,
        latitude: user?.latitude ?? FALLBACK_LAT,
        longitude: user?.longitude ?? FALLBACK_LNG,
        image_url: imageUrl,
      };
      
      onAdd(p);
    } catch (err: any) {
      showToast("Failed to add product: " + err.message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 bg-black/40 z-50 flex items-end"
      onClick={onClose}
    >
      <div
        className="bg-white w-full rounded-t-3xl max-h-[92vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="sticky top-0 bg-white pt-4 pb-3 px-6"
          style={{ borderBottom: "0.5px solid #e0d8c8" }}
        >
          <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto mb-3" />
          <div className="flex items-center justify-between">
            <h3 className="text-[#2a2a1a] font-bold text-lg">Add Product</h3>
            <button onClick={onClose}>
              <X size={20} color="#5a5a4a" />
            </button>
          </div>
        </div>

        <div className="px-6 pt-5 pb-10 space-y-5">
          {/* Image upload area */}
          <div>
            <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Product Image</label>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageSelect}
              className="hidden"
            />
            {imagePreview ? (
              <div className="relative w-full h-48 bg-[#f5f0e8] rounded-2xl overflow-hidden" style={{ border: "0.5px solid #e0d8c8" }}>
                <img src={imagePreview} alt="Product preview" className="w-full h-full object-cover" />
                <button
                  onClick={handleRemoveImage}
                  className="absolute top-2 right-2 w-8 h-8 bg-white/90 rounded-full flex items-center justify-center shadow-md hover:bg-white transition-colors"
                >
                  <X size={18} color="#dc2626" />
                </button>
              </div>
            ) : (
              <button
                onClick={() => fileInputRef.current?.click()}
                type="button"
                className="w-full h-32 bg-[#f5f0e8] rounded-2xl flex flex-col items-center justify-center gap-2 hover:bg-[#ebe5dc] transition-colors"
                style={{ border: "1.5px dashed #e0d8c8" }}
              >
                <Camera size={22} color="#5a5a4a" />
                <span className="text-[#5a5a4a] text-sm">Add photo</span>
              </button>
            )}
          </div>

          <div>
            <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Product name</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Fresh Coconut"
              className="w-full h-12 bg-[#f5f0e8] rounded-xl px-4 text-[#2a2a1a] text-sm outline-none"
              style={{ border: "0.5px solid #e0d8c8" }}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Price (₹)</label>
              <input
                type="number"
                inputMode="decimal"
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0"
                className="w-full h-12 bg-[#f5f0e8] rounded-xl px-4 text-[#2a2a1a] text-sm outline-none"
                style={{ border: "0.5px solid #e0d8c8" }}
              />
            </div>
            <div>
              <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Quantity Available</label>
              <input
                type="number"
                inputMode="numeric"
                value={stockQty}
                onChange={(e) => setStockQty(e.target.value)}
                placeholder="10"
                className="w-full h-12 bg-[#f5f0e8] rounded-xl px-4 text-[#2a2a1a] text-sm outline-none font-semibold text-[#2d5a27]"
                style={{ border: "0.5px solid #e0d8c8" }}
              />
            </div>
          </div>

          <div>
            <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Category</label>
            <div className="flex flex-wrap gap-2">
              {cats.map((c) => (
                <button
                  key={c}
                  onClick={() => setCat(c)}
                  className={`h-9 px-3 rounded-full text-xs font-semibold transition-colors ${cat === c ? "bg-[#2d5a27] text-white" : "bg-white text-[#2d5a27]"
                    }`}
                  style={{ border: "0.5px solid #2d5a27" }}
                >
                  {CAT_LABELS[c]}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">
              Description <span className="text-[#5a5a4a] font-normal">(optional)</span>
            </label>
            <textarea
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Brief description of your product…"
              className="w-full h-20 bg-[#f5f0e8] rounded-xl px-4 py-3 text-[#2a2a1a] text-sm outline-none resize-none"
              style={{ border: "0.5px solid #e0d8c8" }}
            />
          </div>

          <div className="flex items-center justify-between">
            <div>
              <div className="text-[#2a2a1a] font-semibold text-sm">In stock</div>
              <div className="text-[#5a5a4a] text-xs">Available for buyers to order</div>
            </div>
            <button
              onClick={() => setInStock(!inStock)}
              className={`relative w-14 h-8 rounded-full transition-colors ${inStock ? "bg-[#2d5a27]" : "bg-[#c8c4b8]"}`}
            >
              <div
                className={`absolute top-1 w-6 h-6 bg-white rounded-full shadow transition-transform ${inStock ? "translate-x-7" : "translate-x-1"
                  }`}
              />
            </button>
          </div>

          <button
            onClick={handleSave}
            disabled={saving || uploading}
            className="w-full h-14 bg-[#2d5a27] text-white font-bold rounded-full text-base disabled:opacity-60"
          >
            {uploading ? "Uploading Image..." : saving ? "Listing…" : "List Product"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Volunteer Dashboard ──────────────────────────────────────────────────────

function VolunteerDashboard({
  user,
  readyOrders,
  showToast,
  onAccept,
  onComplete,
  onLogout,
  volunteerEarnings,
  volunteerWithdrawals,
  onWithdraw,
  pendingOrders,
  products,
  sellers,
}: {
  user: Profile | null;
  readyOrders: Order[];
  showToast: (m: string, t?: "success" | "error") => void;
  onAccept: (id: string) => void;
  onComplete: (id: string) => void;
  onLogout: () => void;
  volunteerEarnings: Earning[];
  volunteerWithdrawals: Withdrawal[];
  onWithdraw: (amount: number) => Promise<void>;
  pendingOrders: Order[];
  products: Product[];
  sellers: Profile[];
}) {
  const [activeTab, setActiveTab] = useState<"deliveries" | "earnings">("deliveries");
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [myDeliveries, setMyDeliveries] = useState<Order[]>([]);
  const [otpOrder, setOtpOrder] = useState<Order | null>(null);
  const [active, setActive] = useState(false);
  const [delivery, setDelivery] = useState<Order | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [otpErr, setOtpErr] = useState(false);
  const [celebrated, setCelebrated] = useState(false);
  const [showWithdrawDialog, setShowWithdrawDialog] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"cod" | "upi" | null>(null);
  const [upiTransactionId, setUpiTransactionId] = useState("");
  const [showPaymentScreen, setShowPaymentScreen] = useState(false);
  const [completedOrderEarning, setCompletedOrderEarning] = useState<number>(0);

  // ── Earnings calculations ─────────────────────────────────────────────────
  const [cachedTotals] = useState<{ total: number; today: number }>(() => {
    try {
      const raw = localStorage.getItem("kavala-earnings-cache");
      return raw ? JSON.parse(raw) : { total: 0, today: 0 };
    } catch {
      return { total: 0, today: 0 };
    }
  });

  const todayStr = new Date().toISOString().slice(0, 10);

  const totalEarnings = volunteerEarnings.length > 0
    ? volunteerEarnings.reduce((s, e) => s + e.amount, 0)
    : cachedTotals.total;

  const todayEarnings = volunteerEarnings.length > 0
    ? volunteerEarnings.filter((e) => e.earned_at.slice(0, 10) === todayStr).reduce((s, e) => s + e.amount, 0)
    : cachedTotals.today;

  const withdrawnAmount = volunteerWithdrawals.reduce((s, w) => s + w.amount, 0);
  const availableBalance = Math.max(0, totalEarnings - withdrawnAmount);
  const canWithdraw = availableBalance >= 1000;

  const handleWithdraw = async () => {
    if (!canWithdraw || withdrawing) return;
    setWithdrawing(true);
    try {
      const withdrawAmount = Math.min(availableBalance, 1000);
      await onWithdraw(withdrawAmount);
      setShowWithdrawDialog(false);
      showToast("Withdrawal request submitted! ✅", "success");
    } catch (err: any) {
      showToast("Withdrawal failed: " + err.message, "error");
    } finally {
      setWithdrawing(false);
    }
  };

  const userLat = user?.latitude ?? FALLBACK_LAT;
  const userLng = user?.longitude ?? FALLBACK_LNG;

  const nearbyPendingOrders = pendingOrders.filter((order) => {
    const sLat = order.seller_lat ?? products.find((p) => p.seller_id === order.seller_id)?.latitude ?? FALLBACK_LAT;
    const sLng = order.seller_lng ?? products.find((p) => p.seller_id === order.seller_id)?.longitude ?? FALLBACK_LNG;
    const d = haversine(userLat, userLng, sLat, sLng);
    return d <= 20;
  });

  const toggleActive = () => {
    setActive((a) => !a);
    showToast(!active ? "You are now active! 🟢" : "You are now offline.");
  };

  const handleAccept = (order: Order) => {
    onAccept(order.id);
    setDelivery({ ...order, status: "OUT_FOR_DELIVERY" });
    showToast("Delivery accepted! Head to seller. 🛵");
  };

  const handleOtp = (otp: string) => {
    if (!delivery) return;
    if (otp === delivery.otp) {
      // First show payment collection screen before completing
      setOtpOrder(delivery);
      setShowPaymentScreen(true);
    } else {
      setOtpErr(true);
      setResetKey((k) => k + 1);
      showToast("Wrong OTP. Try again.", "error");
      setTimeout(() => setOtpErr(false), 1500);
    }
  };

  const handlePaymentCollected = () => {
    if (!otpOrder) return;
    // Store the delivery fee before clearing otpOrder for celebration screen
    setCompletedOrderEarning(DELIVERY_EARNING);
    onComplete(otpOrder.id);
    setCelebrated(true);
    // Clear all related states immediately to prevent re-rendering other screens
    setOtpOrder(null);
    setShowPaymentScreen(false);
    setPaymentMethod(null);
    setUpiTransactionId("");
    setOtpErr(false);
    setTimeout(() => {
      setCelebrated(false);
      setDelivery(null);
      setCompletedOrderEarning(0);
    }, 3500);
  };

  // Celebration screen (highest priority - must come first)
  if (celebrated) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center px-6 text-center"
        style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
        <div className="text-7xl mb-6" style={{ animation: "bounce 1s infinite" }}>🎉</div>
        <h2 className="text-2xl font-black mb-2" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Delivery Complete!</h2>
        <p className="text-base" style={{ color: "#6B7280" }}>
          Thank you for helping your community, {user?.full_name?.split(" ")[0]}!
        </p>
        <p className="font-bold mt-3" style={{ color: G.primary }}>+₹{completedOrderEarning || DELIVERY_EARNING} earned 🎯</p>
      </div>
    );
  }

  // Payment collection screen (after OTP verification) - only show if not celebrating
  if (otpOrder && showPaymentScreen && !celebrated) {
    const sellerProfile = sellers.find(s => s.id === otpOrder.seller_id);
    const hasUPI = sellerProfile?.upi_id && sellerProfile.upi_id.trim().length > 0;
    return (
      <div className="min-h-screen" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
        <div className="px-4 pt-5 pb-4" style={{ background: G.primary }}>
          <h1 className="text-xl font-black text-white" style={{ fontFamily: "Outfit, sans-serif" }}>💳 Collect Payment</h1>
          <div className="text-white/60 text-sm mt-0.5">{otpOrder.id}</div>
        </div>
        <div className="px-4 pt-5 space-y-4">
          {/* Payment Summary */}
          <div className="rounded-3xl p-4 space-y-3" style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
            <div className="font-bold text-sm" style={{ color: G.primary }}>Payment Due</div>
            <div className="space-y-2">
              <div className="flex justify-between text-sm">
                <span style={{ color: "#6B7280" }}>Order Amount</span>
                <span className="font-medium" style={{ color: "#1A2E1A" }}>₹{otpOrder.total_amount}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span style={{ color: "#6B7280" }}>Delivery Fee</span>
                <span className="font-medium" style={{ color: "#1A2E1A" }}>₹{otpOrder.delivery_fee}</span>
              </div>
              <div className="pt-2 flex justify-between" style={{ borderTop: `1px solid ${G.border}` }}>
                <span className="font-bold" style={{ color: "#1A2E1A" }}>Total to Collect</span>
                <span className="text-2xl font-black" style={{ color: G.primary }}>₹{otpOrder.total_amount + otpOrder.delivery_fee}</span>
              </div>
            </div>
          </div>

          {/* Payment Method Selection */}
          <div className="bg-white rounded-2xl p-4 space-y-3" style={{ border: "0.5px solid #e0d8c8" }}>
            <div className="font-semibold text-[#2a2a1a] text-sm">Payment Method</div>
            
            {!paymentMethod ? (
              <div className="space-y-2">
                <button
                  onClick={() => setPaymentMethod("cod")}
                  className="w-full p-4 rounded-xl border-2 border-[#e0d8c8] hover:border-[#2d5a27] transition-all text-left"
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-green-100 flex items-center justify-center">
                      <span className="text-xl">💵</span>
                    </div>
                    <div>
                      <div className="font-semibold text-[#2a2a1a]">Cash on Delivery</div>
                      <div className="text-xs text-[#5a5a4a]">Collect cash from buyer</div>
                    </div>
                  </div>
                </button>
                
                {hasUPI && (
                  <button
                    onClick={() => setPaymentMethod("upi")}
                    className="w-full p-4 rounded-xl border-2 border-[#e0d8c8] hover:border-[#2d5a27] transition-all text-left"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-blue-100 flex items-center justify-center">
                        <span className="text-xl">📱</span>
                      </div>
                      <div>
                        <div className="font-semibold text-[#2a2a1a]">UPI Payment</div>
                        <div className="text-xs text-[#5a5a4a]">Buyer scans QR to pay seller</div>
                      </div>
                    </div>
                  </button>
                )}
              </div>
            ) : paymentMethod === "cod" ? (
              <div className="space-y-3">
                <div className="p-4 bg-green-50 border border-green-200 rounded-xl">
                  <div className="font-semibold text-green-800 text-sm mb-2">💵 Cash Collection</div>
                  <div className="text-xs text-green-700 mb-3">
                    Collect ₹{otpOrder.total_amount + otpOrder.delivery_fee} in cash from the buyer.
                  </div>
                  <button
                    onClick={handlePaymentCollected}
                    className="w-full h-11 bg-green-600 text-white font-bold rounded-lg text-sm"
                  >
                    Cash Received ✓
                  </button>
                </div>
                <button
                  onClick={() => setPaymentMethod(null)}
                  className="w-full text-center text-xs text-[#5a5a4a] underline"
                >
                  Change payment method
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="p-4 bg-blue-50 border border-blue-200 rounded-xl space-y-3">
                  <div className="font-semibold text-blue-800 text-sm">📱 UPI Payment</div>
                  <div className="text-xs text-blue-700">
                    Show this QR to the buyer to scan and pay the seller directly.
                  </div>
                  
                  <div className="text-center">
                    <div className="inline-block bg-white p-3 rounded-xl shadow-sm border border-blue-200">
                      <img
                        src={generateUPIQRCode(generateUPIPaymentURL(
                          sellerProfile?.upi_id || "",
                          sellerProfile?.shop_name || sellerProfile?.full_name || "",
                          otpOrder.total_amount + otpOrder.delivery_fee,
                          `Order ${otpOrder.id}`
                        ))}
                        alt="UPI QR Code"
                        className="w-48 h-48 object-contain"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Crect fill='%23f0f8ff' width='200' height='200'/%3E%3Ctext x='50%25' y='50%25' font-family='Arial' font-size='12' fill='%235a5a4a' text-anchor='middle' dy='.3em'%3EQR Code Loading...%3C/text%3E%3C/svg%3E";
                        }}
                      />
                    </div>
                  </div>

                  <div className="bg-white rounded-lg p-3 border border-blue-200">
                    <div className="text-[10px] font-bold text-blue-800 uppercase tracking-wider mb-1">UPI ID</div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm text-[#2a2a1a] font-semibold break-all">{sellerProfile?.upi_id}</span>
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(sellerProfile?.upi_id || "");
                          showToast("UPI ID copied!", "success");
                        }}
                        className="text-xs text-blue-600 font-semibold underline shrink-0"
                      >
                        Copy
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-[10px] font-bold text-blue-800 uppercase tracking-wider mb-1 block">Enter Last 4 Digits of UPI Transaction ID</label>
                    <input
                      type="text"
                      placeholder="e.g. 1234"
                      value={upiTransactionId}
                      onChange={(e) => setUpiTransactionId(e.target.value.slice(0, 4))}
                      className="w-full h-10 bg-white border border-blue-200 rounded-lg px-3 text-sm font-mono"
                      maxLength={4}
                    />
                  </div>

                  <button
                    onClick={() => {
                      if (upiTransactionId.length === 4) {
                        handlePaymentCollected();
                      } else {
                        showToast("Please enter the last 4 digits of the transaction ID", "error");
                      }
                    }}
                    className="w-full h-11 bg-blue-600 text-white font-bold rounded-lg text-sm"
                  >
                    Verify & Complete
                  </button>
                </div>
                <button
                  onClick={() => {
                    setPaymentMethod(null);
                    setUpiTransactionId("");
                  }}
                  className="w-full text-center text-xs text-[#5a5a4a] underline"
                >
                  Change payment method
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Active delivery view - only show if not celebrating
  if (delivery && !celebrated) {
    return (
      <div className="min-h-screen bg-[#f5f0e8]" style={{ fontFamily: "Inter, sans-serif" }}>
        <div
          className="bg-white px-4 pt-12 pb-4"
          style={{ borderBottom: "0.5px solid #e0d8c8" }}
        >
          <div className="text-lg font-bold text-[#2a2a1a]">Active Delivery</div>
          <div className="text-[#5a5a4a] text-sm mt-0.5">{delivery.id}</div>
        </div>
        <div className="px-4 pt-5 space-y-4">
          <div
            className="bg-white rounded-2xl p-4"
            style={{ border: "0.5px solid #e0d8c8" }}
          >
            <div
              className="text-xs font-bold text-[#1a4a8a] bg-blue-50 rounded-full px-3 py-1 inline-block mb-3"
              style={{ border: "0.5px solid #bfdbfe" }}
            >
              OUT FOR DELIVERY
            </div>
            <div className="font-semibold text-[#2a2a1a] text-sm mb-1">
              Pick up from: {delivery.seller_name}
            </div>
            <div className="text-[#5a5a4a] text-sm mb-3">
              {delivery.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
            </div>
            
            {/* Buyer Contact Info */}
            <div className="bg-[#f0f8ff] rounded-lg p-3 mb-3 border border-blue-200">
              <div className="text-[10px] font-bold text-blue-800 uppercase tracking-wider mb-1">Buyer Contact</div>
              <div className="flex items-center justify-between">
                <span className="text-blue-900 font-semibold text-sm">{delivery.buyer_name}</span>
                <a
                  href={`tel:${delivery.buyer_phone}`}
                  className="bg-blue-600 text-white px-3 py-1 rounded-full text-xs font-semibold"
                >
                  📞 Call
                </a>
              </div>
              {(delivery.buyer_lat && delivery.buyer_lng) && (
                <div className="flex gap-2 mt-2">
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${delivery.buyer_lat},${delivery.buyer_lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 bg-blue-50 text-blue-700 px-3 py-2 rounded-lg text-xs font-semibold text-center border border-blue-200"
                  >
                    🗺️ Get Directions
                  </a>
                  <a
                    href={`https://www.google.com/maps?q=${delivery.buyer_lat},${delivery.buyer_lng}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 bg-green-50 text-green-700 px-3 py-2 rounded-lg text-xs font-semibold text-center border border-green-200"
                  >
                    📍 View Location
                  </a>
                </div>
              )}
            </div>

            {delivery.delivery_address && (
              <div className="flex items-start gap-1.5 text-[#5a5a4a] text-sm">
                <MapPin size={13} className="mt-0.5 flex-shrink-0" />
                <span>{delivery.delivery_address}</span>
              </div>
            )}
          </div>

          <div
            className="bg-white rounded-2xl p-5"
            style={{ border: "0.5px solid #e0d8c8" }}
          >
            <h3 className="text-[#2a2a1a] font-bold text-base mb-1">
              Confirm Delivery
            </h3>
            <p className="text-[#5a5a4a] text-sm mb-5">
              Ask the buyer for their 4-digit delivery OTP
            </p>
            <OtpInput length={4} onComplete={handleOtp} resetKey={resetKey} />
            {otpErr && (
              <p className="text-center text-[#dc2626] text-sm mt-3">
                Wrong OTP. Ask the buyer again.
              </p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Main volunteer screen
  return (
    <div className="min-h-screen" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Green header */}
      <div className="px-4 pt-5 pb-4" style={{ background: G.primary }}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-full flex items-center justify-center flex-shrink-0"
              style={{ background: "rgba(255,255,255,0.20)" }}>
              <span className="text-white font-bold">{user ? initials(user.full_name) : "?"}</span>
            </div>
            <div>
              <div className="text-white font-bold text-base" style={{ fontFamily: "Outfit, sans-serif" }}>{user?.full_name}</div>
              <div className="text-white/60 text-xs">Delivery Volunteer</div>
            </div>
          </div>
          <button onClick={onLogout} className="text-xs px-3 py-1.5 rounded-xl font-semibold"
            style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>Sign out</button>
        </div>
      </div>

      {activeTab === "deliveries" ? (
        /* ── DELIVERIES TAB ─ original content, untouched ── */
        <div className="px-4 pt-5 pb-32 space-y-5">
          <button
            onClick={toggleActive}
            className={`w-full h-14 rounded-full font-bold text-base flex items-center justify-center gap-3 transition-all ${
              active ? "bg-[#2d5a27] text-white" : "bg-white text-[#5a5a4a]"
            }`}
            style={{ border: active ? "none" : "0.5px solid #e0d8c8" }}
          >
            <span>{active ? "🟢" : "🔴"}</span>
            <span>{active ? "Active — Accepting deliveries" : "Offline — Tap to go active"}</span>
          </button>

          {!active ? (
            <div className="flex flex-col items-center py-10 text-center">
              <svg viewBox="0 0 220 150" className="w-52 h-auto mb-6" fill="none" xmlns="http://www.w3.org/2000/svg">
                <ellipse cx="110" cy="138" rx="80" ry="8" fill="#e0d8c8" />
                <rect x="70" y="68" width="80" height="42" rx="12" fill="#c47c1a" />
                <rect x="120" y="52" width="28" height="26" rx="6" fill="#e8d5b0" />
                <rect x="118" y="50" width="8" height="14" rx="3" fill="#5a5a4a" />
                <rect x="138" y="50" width="8" height="10" rx="3" fill="#5a5a4a" />
                <rect x="68" y="62" width="50" height="12" rx="6" fill="#2d5a27" />
                <rect x="148" y="78" width="8" height="26" rx="3" fill="#5a5a4a" />
                <rect x="60" y="82" width="6" height="22" rx="3" fill="#5a5a4a" />
                <circle cx="75" cy="114" r="18" fill="#2a2a1a" />
                <circle cx="75" cy="114" r="10" fill="#5a5a4a" />
                <circle cx="75" cy="114" r="4" fill="#c8c4b8" />
                <circle cx="148" cy="114" r="18" fill="#2a2a1a" />
                <circle cx="148" cy="114" r="10" fill="#5a5a4a" />
                <circle cx="148" cy="114" r="4" fill="#c8c4b8" />
                <circle cx="98" cy="48" r="12" fill="#5a5a4a" />
                <rect x="88" y="58" width="20" height="18" rx="5" fill="#5a5a4a" />
              </svg>
              <p className="text-[#2a2a1a] font-semibold text-base">{"You're offline"}</p>
              <p className="text-[#5a5a4a] text-sm mt-1">Go active to see nearby delivery requests</p>
            </div>
          ) : (
            <>
              {myDeliveries.length > 0 && (
                <div className="space-y-3">
                  <p className="text-[#2a2a1a] text-sm font-bold">
                    My Active Deliveries ({myDeliveries.length})
                  </p>
                  {myDeliveries.map((order) => (
                    <div
                      key={order.id}
                      className="bg-white rounded-2xl p-4 space-y-2"
                      style={{ border: "1.5px solid #1a4a8a" }}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <span className="text-[#2a2a1a] font-semibold text-sm">{order.id}</span>
                          <div className="text-[#5a5a4a] text-xs mt-0.5">From: {order.seller_name}</div>
                        </div>
                        <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-blue-50 text-[#1a4a8a]" style={{ border: "0.5px solid #bfdbfe" }}>
                          OUT FOR DELIVERY
                        </span>
                      </div>
                      <div className="text-[#5a5a4a] text-xs">
                        {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
                      </div>
                          <div className="bg-[#f0f8ff] rounded-lg p-3 space-y-2 border border-blue-200">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-blue-900 font-semibold text-sm">{order.buyer_name}</span>
                              {order.buyer_phone && (
                                <a
                                  href={`tel:${order.buyer_phone}`}
                                  className="bg-blue-600 text-white px-3 py-1 rounded-full text-xs font-semibold"
                                >
                                  📞 Call
                                </a>
                              )}
                            </div>
                            {order.delivery_address && (
                              <div className="flex items-start gap-1.5 text-[#5a5a4a] text-xs">
                                <MapPin size={11} className="mt-0.5 flex-shrink-0" />
                                <span>{order.delivery_address}</span>
                              </div>
                            )}
                            {order.buyer_lat && order.buyer_lng && (
                              <div className="space-y-2">
                                <iframe
                                  title={`Map preview for ${order.id}`}
                                  src={buildMiniMapEmbedUrl(order.buyer_lat, order.buyer_lng)}
                                  className="w-full h-32 rounded-lg border border-blue-200"
                                  loading="lazy"
                                />
                                <a
                                  href={buildGoogleDirectionsUrl(order.buyer_lat, order.buyer_lng)}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 bg-white text-blue-700 px-3 py-1.5 rounded-full text-xs font-semibold border border-blue-200"
                                >
                                  🗺️ Open location
                                </a>
                              </div>
                            )}
                          </div>
                      {order.delivery_address && (
                        <div className="flex items-center gap-1 text-[#5a5a4a] text-xs">
                          <MapPin size={11} />
                          <span>{order.delivery_address}</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[#2d5a27] font-bold">₹{order.total_amount}</span>
                        <button
                          onClick={() => setOtpOrder(order)}
                          className="h-10 px-5 bg-[#2d5a27] text-white rounded-full text-sm font-semibold cursor-pointer"
                        >
                          Confirm Delivery
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {nearbyPendingOrders.length === 0 ? (
                <div className="text-center py-14">
                  <div className="text-4xl mb-3">🛵</div>
                  <p className="text-[#2a2a1a] font-semibold">No pending orders nearby</p>
                  <p className="text-[#5a5a4a] text-sm mt-1">{"We'll notify you when there's a pickup"}</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <p className="text-[#5a5a4a] text-sm font-semibold">
                    {nearbyPendingOrders.length} pending order{nearbyPendingOrders.length !== 1 ? "s" : ""} available
                  </p>
                  {nearbyPendingOrders.map((order) => {
                    const alreadyAccepted = myDeliveries.some((d) => d.id === order.id);
                    const sLat = order.seller_lat ?? products.find((p) => p.seller_id === order.seller_id)?.latitude ?? FALLBACK_LAT;
                    const sLng = order.seller_lng ?? products.find((p) => p.seller_id === order.seller_id)?.longitude ?? FALLBACK_LNG;
                    const distanceVal = haversine(userLat, userLng, sLat, sLng).toFixed(1);
                    return (
                      <div
                        key={order.id}
                        className="bg-white rounded-2xl p-4 space-y-2"
                        style={{ border: "0.5px solid #e0d8c8", opacity: alreadyAccepted ? 0.5 : 1 }}
                      >
                        <div className="flex items-start justify-between">
                          <div>
                            <span className="text-[#2a2a1a] font-semibold text-sm">{order.id}</span>
                            <div className="text-[#5a5a4a] text-xs mt-0.5">
                              From: {order.seller_name} <span className="text-[#2d5a27] font-semibold">({distanceVal} km away)</span>
                            </div>
                          </div>
                          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700" style={{ border: "0.5px solid #fde68a" }}>
                            PENDING
                          </span>
                        </div>
                        <div className="text-[#5a5a4a] text-xs">
                          {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
                        </div>
                        <div className="bg-[#f0f8ff] rounded-lg p-3 space-y-2 border border-blue-200">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-blue-900 font-semibold text-sm">{order.buyer_name}</span>
                            {order.buyer_phone && (
                              <a
                                href={`tel:${order.buyer_phone}`}
                                className="bg-blue-600 text-white px-3 py-1 rounded-full text-xs font-semibold"
                              >
                                📞 Call
                              </a>
                            )}
                          </div>
                          {order.delivery_address && (
                            <div className="flex items-start gap-1.5 text-[#5a5a4a] text-xs">
                              <MapPin size={11} className="mt-0.5 flex-shrink-0" />
                              <span>{order.delivery_address}</span>
                            </div>
                          )}
                          {order.buyer_lat && order.buyer_lng && (
                            <a
                              href={buildGoogleDirectionsUrl(order.buyer_lat, order.buyer_lng)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-blue-600 underline text-xs"
                            >
                              📍 Open location
                            </a>
                          )}
                        </div>
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-[#2d5a27] font-bold">₹{order.total_amount}</span>
                          {!alreadyAccepted && (
                            <button
                              onClick={() => setSelectedOrder(order)}
                              className="h-10 px-5 bg-[#f5f0e8] text-[#2a2a1a] rounded-full text-sm font-semibold cursor-pointer"
                              style={{ border: "0.5px solid #e0d8c8" }}
                            >
                              View Details
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      ) : (
        /* ── EARNINGS TAB ── */
        <div className="px-4 pt-5 pb-32 space-y-4">
          {/* Summary cards */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-white rounded-2xl p-4 flex flex-col gap-1" style={{ border: "0.5px solid #e0d8c8" }}>
              <div className="flex items-center gap-1.5 text-[#5a5a4a] text-[10px] font-bold uppercase tracking-wider">
                <TrendingUp size={11} />
                Total Earned
              </div>
              <div className="text-3xl font-bold text-[#2d5a27] mt-1">₹{totalEarnings}</div>
              <div className="text-[#5a5a4a] text-[11px]">All time</div>
            </div>
            <div className="bg-white rounded-2xl p-4 flex flex-col gap-1" style={{ border: "0.5px solid #e0d8c8" }}>
              <div className="flex items-center gap-1.5 text-[#5a5a4a] text-[10px] font-bold uppercase tracking-wider">
                <Clock size={11} />
                Today
              </div>
              <div className="text-3xl font-bold text-[#2d5a27] mt-1">₹{todayEarnings}</div>
              <div className="text-[#5a5a4a] text-[11px]">
                {new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short" })}
              </div>
            </div>
          </div>

          {/* Available balance + Withdraw */}
          <div className="bg-white rounded-2xl p-4 space-y-3" style={{ border: "0.5px solid #e0d8c8" }}>
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[#5a5a4a] text-[10px] font-bold uppercase tracking-wider mb-0.5">
                  Available for Withdrawal
                </div>
                <div className="text-2xl font-bold text-[#2a2a1a]">₹{availableBalance}</div>
              </div>
              <Wallet size={28} color={canWithdraw ? "#2d5a27" : "#b0aa98"} strokeWidth={1.5} />
            </div>
            <button
              id="volunteer-withdraw-btn"
              onClick={() => canWithdraw && setShowWithdrawDialog(true)}
              disabled={!canWithdraw}
              className={`w-full h-12 rounded-full font-bold text-sm transition-all ${
                canWithdraw
                  ? "bg-[#2d5a27] text-white active:scale-[0.98]"
                  : "bg-[#f5f0e8] text-[#b0aa98] cursor-not-allowed"
              }`}
              style={{ border: canWithdraw ? "none" : "0.5px solid #e0d8c8" }}
            >
              Withdraw
            </button>
            {!canWithdraw && (
              <p className="text-center text-[#b0aa98] text-xs">
                Minimum ₹1000 required to withdraw
                {availableBalance > 0 && ` · ₹${1000 - availableBalance} more needed`}
              </p>
            )}
          </div>

          {/* Earnings history */}
          <div>
            <p className="text-[#2a2a1a] text-sm font-bold mb-3">Earnings History</p>
            {volunteerEarnings.length === 0 ? (
              <div className="text-center py-12">
                <div className="text-4xl mb-3">💰</div>
                <p className="text-[#2a2a1a] font-semibold">No earnings yet</p>
                <p className="text-[#5a5a4a] text-sm mt-1">Complete a delivery to start earning</p>
              </div>
            ) : (
              <div className="space-y-2">
                {volunteerEarnings.map((earning) => (
                  <div
                    key={earning.id}
                    className="bg-white rounded-2xl px-4 py-3 flex items-center justify-between"
                    style={{ border: "0.5px solid #e0d8c8" }}
                  >
                    <div>
                      <div className="text-[#2a2a1a] text-sm font-semibold">{earning.order_id}</div>
                      <div className="text-[#5a5a4a] text-xs mt-0.5">
                        {new Date(earning.earned_at).toLocaleDateString("en-IN", {
                          day: "numeric", month: "short", year: "numeric",
                        })}
                        {" · "}
                        {new Date(earning.earned_at).toLocaleTimeString("en-IN", {
                          hour: "2-digit", minute: "2-digit",
                        })}
                      </div>
                    </div>
                    <div className="text-[#2d5a27] font-bold text-base">+₹{earning.amount}</div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Withdrawals history */}
          {volunteerWithdrawals.length > 0 && (
            <div>
              <p className="text-[#2a2a1a] text-sm font-bold mb-3">Withdrawal Requests</p>
              <div className="space-y-2">
                {volunteerWithdrawals.map((w) => {
                  const badgeClass =
                    w.status === "paid"
                      ? "bg-green-50 text-[#2d5a27] border-green-200"
                      : w.status === "approved"
                      ? "bg-blue-50 text-[#1a4a8a] border-blue-200"
                      : "bg-amber-50 text-amber-700 border-amber-200";
                  return (
                    <div
                      key={w.id}
                      className="bg-white rounded-2xl px-4 py-3 flex items-center justify-between"
                      style={{ border: "0.5px solid #e0d8c8" }}
                    >
                      <div>
                        <div className="text-[#2a2a1a] text-sm font-semibold">₹{w.amount}</div>
                        <div className="text-[#5a5a4a] text-xs mt-0.5">
                          {new Date(w.requested_at).toLocaleDateString("en-IN", {
                            day: "numeric", month: "short", year: "numeric",
                          })}
                        </div>
                      </div>
                      <span className={`text-xs font-bold px-2.5 py-1 rounded-full border capitalize ${badgeClass}`}>
                        {w.status}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Order Detail Sheet */}
      {selectedOrder && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end" onClick={() => setSelectedOrder(null)}>
          <div className="bg-white w-full rounded-t-3xl max-h-[80vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
            <div className="sticky top-0 bg-white pt-4 pb-3 px-5" style={{ borderBottom: "0.5px solid #e0d8c8" }}>
              <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto mb-3" />
              <div className="flex items-center justify-between">
                <h3 className="text-[#2a2a1a] font-bold text-base">Order Details</h3>
                <button onClick={() => setSelectedOrder(null)}>
                  <X size={20} color="#5a5a4a" />
                </button>
              </div>
            </div>

            <div className="px-5 pt-4 pb-8 space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-[#2a2a1a] font-bold text-sm">{selectedOrder.id}</div>
                  <div className="text-[#5a5a4a] text-xs mt-0.5">{timeAgo(selectedOrder.created_at)}</div>
                </div>
                <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-amber-50 text-amber-700" style={{ border: "0.5px solid #fde68a" }}>PENDING</span>
              </div>

              <div className="bg-[#f5f0e8] rounded-xl p-3" style={{ border: "0.5px solid #e0d8c8" }}>
                <div className="text-[10px] font-bold text-[#5a5a4a] uppercase tracking-wider mb-1">Pick up from</div>
                <div className="text-[#2a2a1a] font-semibold text-sm">
                  {selectedOrder.seller_name}
                  {(() => {
                    const sLat = selectedOrder.seller_lat ?? products.find((p) => p.seller_id === selectedOrder.seller_id)?.latitude ?? FALLBACK_LAT;
                    const sLng = selectedOrder.seller_lng ?? products.find((p) => p.seller_id === selectedOrder.seller_id)?.longitude ?? FALLBACK_LNG;
                    const distanceVal = haversine(userLat, userLng, sLat, sLng).toFixed(1);
                    return <span className="text-[#2d5a27] font-bold ml-2">({distanceVal} km away)</span>;
                  })()}
                </div>
              </div>

              <div className="bg-[#f5f0e8] rounded-xl p-3 space-y-2" style={{ border: "0.5px solid #e0d8c8" }}>
                <div className="text-[10px] font-bold text-[#5a5a4a] uppercase tracking-wider">Items</div>
                {selectedOrder.items.map((item, idx) => (
                  <div key={idx} className="flex items-center justify-between text-sm">
                    <span className="text-[#2a2a1a]">{item.product_name} <span className="text-[#5a5a4a]">×{item.quantity}</span></span>
                    <span className="text-[#2d5a27] font-semibold">₹{item.unit_price * item.quantity}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between pt-1 border-t border-[#e0d8c8]">
                  <span className="text-[#2a2a1a] font-bold text-sm">Total</span>
                  <span className="text-[#2d5a27] font-bold">₹{selectedOrder.total_amount}</span>
                </div>
              </div>

              {selectedOrder.delivery_address && (
                <div className="bg-[#f5f0e8] rounded-xl p-3" style={{ border: "0.5px solid #e0d8c8" }}>
                  <div className="text-[10px] font-bold text-[#5a5a4a] uppercase tracking-wider mb-1">Deliver to</div>
                  <div className="flex items-start gap-2 text-sm text-[#2a2a1a]">
                    <MapPin size={14} className="mt-0.5 flex-shrink-0 text-[#2d5a27]" />
                    <span>{selectedOrder.delivery_address}</span>
                  </div>
                </div>
              )}

              <div className="bg-[#f5f0e8] rounded-xl p-3" style={{ border: "0.5px solid #e0d8c8" }}>
                <div className="text-[10px] font-bold text-[#5a5a4a] uppercase tracking-wider mb-1">Buyer Contact & Location</div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[#2a2a1a] font-semibold text-sm">{selectedOrder.buyer_name}</span>
                    <a
                      href={`tel:${selectedOrder.buyer_phone}`}
                      className="flex items-center gap-1 bg-[#2d5a27] text-white px-3 py-1 rounded-full text-xs font-semibold"
                    >
                      📞 Call
                    </a>
                  </div>
                  {(selectedOrder.buyer_lat && selectedOrder.buyer_lng) && (
                    <div className="flex items-center gap-2">
                      <a
                        href={`https://www.google.com/maps/dir/?api=1&destination=${selectedOrder.buyer_lat},${selectedOrder.buyer_lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 bg-blue-50 text-blue-700 px-3 py-1 rounded-full text-xs font-semibold border border-blue-200"
                      >
                        🗺️ Get Directions
                      </a>
                      <a
                        href={`https://www.google.com/maps?q=${selectedOrder.buyer_lat},${selectedOrder.buyer_lng}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex items-center gap-1 bg-green-50 text-green-700 px-3 py-1 rounded-full text-xs font-semibold border border-green-200"
                      >
                        📍 View on Map
                      </a>
                    </div>
                  )}
                  {selectedOrder.buyer_phone && (
                    <div className="text-xs text-[#5a5a4a]">
                      Phone: {selectedOrder.buyer_phone}
                    </div>
                  )}
                </div>
              </div>

              <button
                onClick={() => handleAccept(selectedOrder)}
                className="w-full h-14 bg-[#2d5a27] text-white font-bold rounded-full text-base active:scale-[0.98] transition-transform"
              >
                Accept This Delivery 🛵
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Withdraw Confirm Dialog */}
      {showWithdrawDialog && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-end"
          onClick={() => !withdrawing && setShowWithdrawDialog(false)}
        >
          <div className="bg-white w-full rounded-t-3xl p-6" onClick={(e) => e.stopPropagation()}>
            <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto mb-5" />
            <div className="flex items-center justify-center w-14 h-14 bg-[#f5f0e8] rounded-full mx-auto mb-4" style={{ border: "0.5px solid #e0d8c8" }}>
              <Wallet size={24} color="#2d5a27" />
            </div>
            <h3 className="text-[#2a2a1a] font-bold text-lg text-center mb-1">Confirm Withdrawal</h3>
            <p className="text-[#5a5a4a] text-sm text-center mb-2">Request a withdrawal of</p>
            <div className="text-3xl font-bold text-[#2d5a27] text-center mb-1">
              ₹{Math.min(availableBalance, 1000)}
            </div>
            <p className="text-[#b0aa98] text-xs text-center mb-6">
              Capped at ₹1000 per request (prototype phase)
            </p>
            <div className="bg-[#f5f0e8] rounded-xl p-3 mb-6 text-xs text-[#5a5a4a] text-center" style={{ border: "0.5px solid #e0d8c8" }}>
              This submits a request. Our team will process it within 2–3 business days.
            </div>
            <button
              id="volunteer-withdraw-confirm-btn"
              onClick={handleWithdraw}
              disabled={withdrawing}
              className="w-full h-12 bg-[#2d5a27] text-white font-bold rounded-full mb-3 disabled:opacity-60"
            >
              {withdrawing ? "Submitting…" : "Submit Withdrawal Request"}
            </button>
            <button
              onClick={() => setShowWithdrawDialog(false)}
              disabled={withdrawing}
              className="w-full h-12 text-[#5a5a4a] font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* ── Bottom Tab Bar ── */}
      <div className="fixed bottom-0 inset-x-0 h-16 bg-white flex items-center justify-around z-40 bottom-nav-safe"
        style={{ borderTop: `1px solid ${G.border}`, boxShadow: "0 -4px 24px rgba(30,77,43,0.07)" }}>
        <button id="volunteer-tab-deliveries" onClick={() => setActiveTab("deliveries")}
          className="flex flex-col items-center gap-[3px] px-6">
          <Truck size={22} color={activeTab === "deliveries" ? G.primary : "#9CA3AF"}
            strokeWidth={activeTab === "deliveries" ? 2.5 : 1.8} />
          <span className="text-[11px] font-semibold" style={{ color: activeTab === "deliveries" ? G.primary : "#9CA3AF" }}>Deliveries</span>
          {activeTab === "deliveries" && <span className="w-1 h-1 rounded-full" style={{ background: G.primary }} />}
        </button>
        <button id="volunteer-tab-earnings" onClick={() => setActiveTab("earnings")}
          className="flex flex-col items-center gap-[3px] px-6">
          <Wallet size={22} color={activeTab === "earnings" ? G.primary : "#9CA3AF"}
            strokeWidth={activeTab === "earnings" ? 2.5 : 1.8} />
          <span className="text-[11px] font-semibold" style={{ color: activeTab === "earnings" ? G.primary : "#9CA3AF" }}>Earnings</span>
          {activeTab === "earnings" && <span className="w-1 h-1 rounded-full" style={{ background: G.primary }} />}
        </button>
      </div>
    </div>
  );
}

// ─── Volunteer Registration Form ──────────────────────────────────────────────
function VolunteerRegistrationForm({
  user,
  navigate,
  showToast,
  onLogout,
}: {
  user: Profile | null;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
  onLogout: () => void;
}) {
  const [availability, setAvailability] = useState<"full_time" | "part_time">("full_time");
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [idFile, setIdFile] = useState<File | null>(null);
  const [licenseFile, setLicenseFile] = useState<File | null>(null);
  const [volunteerUpiId, setVolunteerUpiId] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!ageConfirmed) {
      showToast("Please confirm you are 18+ and have a valid license", "error");
      return;
    }
    if (!idFile || !licenseFile) {
      showToast("Please upload both ID document and Driving License", "error");
      return;
    }
    if (!volunteerUpiId.trim()) {
      showToast("Please enter your UPI ID to receive earnings", "error");
      return;
    }
    // Basic UPI ID validation
    const upiRegex = /^[\w.-]+@[\w.-]+$/;
    if (!upiRegex.test(volunteerUpiId.trim())) {
      showToast("Please enter a valid UPI ID (e.g., yourname@paytm)", "error");
      return;
    }

    setLoading(true);
    try {
      showToast("Compressing and uploading documents...", "success");
      const [idDocUrl, licenseDocUrl] = await Promise.all([
        uploadDocument(user.id, "id_doc", idFile),
        uploadDocument(user.id, "license_doc", licenseFile),
      ]);

      await updateDoc(doc(db, "profiles", user.id), {
        status: "pending",
        availability,
        ageConfirmed,
        idDocUrl,
        licenseDocUrl,
        volunteer_upi_id: volunteerUpiId.trim(),
        submittedAt: new Date().toISOString(),
      });

      showToast("Application submitted successfully!", "success");
      navigate("volunteer-review");
    } catch (err: any) {
      console.error("Error submitting volunteer form:", err);
      showToast("Submission failed: " + err.message, "error");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Green header */}
      <div className="px-4 pt-5 pb-4 flex items-center justify-between" style={{ background: G.primary }}>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-[10px] overflow-hidden flex-shrink-0">
            <img src={logo} alt="logo" className="w-full h-full object-cover" />
          </div>
          <span className="text-xl font-black text-white tracking-tight" style={{ fontFamily: "Outfit, sans-serif" }}>kavala</span>
        </div>
        <button onClick={onLogout} className="text-xs px-3 py-1.5 rounded-xl font-semibold"
          style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>Sign out</button>
      </div>

      <div className="flex-1 px-5 py-6 overflow-y-auto space-y-5">
        <div>
          <h1 className="text-2xl font-black" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Volunteer Verification</h1>
          <p className="text-xs mt-1" style={{ color: "#6B7280" }}>Complete your registration to start delivering orders</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5">
          {/* Availability */}
          <div className="space-y-2">
            <label className="text-[#2a2a1a] text-xs font-semibold block">Select Availability</label>
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setAvailability("full_time")}
                className={`p-4 rounded-2xl text-left border transition-all cursor-pointer ${
                  availability === "full_time" ? "border-2 border-[#2d5a27] bg-white shadow-sm" : "border-[#e0d8c8] bg-white/60"
                }`}
              >
                <div className="font-bold text-sm text-[#2a2a1a]">Full-time ⚡</div>
                <div className="text-[11px] text-[#5a5a4a] mt-1 leading-tight">Available any time of the day for delivery</div>
              </button>
              <button
                type="button"
                onClick={() => setAvailability("part_time")}
                className={`p-4 rounded-2xl text-left border transition-all cursor-pointer ${
                  availability === "part_time" ? "border-2 border-[#2d5a27] bg-white shadow-sm" : "border-[#e0d8c8] bg-white/60"
                }`}
              >
                <div className="font-bold text-sm text-[#2a2a1a]">Part-time 🛵</div>
                <div className="text-[11px] text-[#5a5a4a] mt-1 leading-tight">Deliver on weekends or evening hours</div>
              </button>
            </div>
          </div>

          {/* Age Checkbox */}
          <label className="flex items-start gap-3 p-4 bg-white rounded-2xl cursor-pointer" style={{ border: "0.5px solid #e0d8c8" }}>
            <input
              type="checkbox"
              checked={ageConfirmed}
              onChange={(e) => setAgeConfirmed(e.target.checked)}
              className="mt-1 accent-[#2d5a27] w-4 h-4 cursor-pointer"
            />
            <div className="text-xs text-[#2a2a1a] leading-snug">
              I confirm that I am <strong className="text-[#2d5a27]">18 years of age or older</strong> and possess a valid driving license for two-wheeler vehicles in India.
            </div>
          </label>

          {/* ID Upload */}
          <div className="space-y-1.5">
            <label className="text-[#2a2a1a] text-xs font-semibold block">Government ID Document</label>
            <div
              className="relative bg-white rounded-2xl p-5 border-dashed border-2 border-[#e0d8c8] hover:border-[#2d5a27] transition-colors flex flex-col items-center justify-center cursor-pointer text-center"
            >
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setIdFile(e.target.files?.[0] || null)}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
              <Camera size={24} className="text-[#c47c1a] mb-2" />
              {idFile ? (
                <div>
                  <span className="text-xs font-semibold text-[#2d5a27] block">Selected: {idFile.name}</span>
                  <span className="text-[10px] text-[#5a5a4a] mt-0.5 block">{(idFile.size / 1024).toFixed(0)} KB</span>
                </div>
              ) : (
                <div>
                  <span className="text-xs font-semibold text-[#2a2a1a] block">Upload Aadhaar / PAN / Passport</span>
                  <span className="text-[10px] text-[#5a5a4a] mt-0.5 block">PNG, JPG up to 5MB</span>
                </div>
              )}
            </div>
          </div>

          {/* License Upload */}
          <div className="space-y-1.5">
            <label className="text-[#2a2a1a] text-xs font-semibold block">Driving License</label>
            <div
              className="relative bg-white rounded-2xl p-5 border-dashed border-2 border-[#e0d8c8] hover:border-[#2d5a27] transition-colors flex flex-col items-center justify-center cursor-pointer text-center"
            >
              <input
                type="file"
                accept="image/*"
                onChange={(e) => setLicenseFile(e.target.files?.[0] || null)}
                className="absolute inset-0 opacity-0 cursor-pointer"
              />
              <FileText size={24} className="text-[#c47c1a] mb-2" />
              {licenseFile ? (
                <div>
                  <span className="text-xs font-semibold text-[#2d5a27] block">Selected: {licenseFile.name}</span>
                  <span className="text-[10px] text-[#5a5a4a] mt-0.5 block">{(licenseFile.size / 1024).toFixed(0)} KB</span>
                </div>
              ) : (
                <div>
                  <span className="text-xs font-semibold text-[#2a2a1a] block">Upload Driving License (DL)</span>
                  <span className="text-[10px] text-[#5a5a4a] mt-0.5 block">PNG, JPG up to 5MB</span>
                </div>
              )}
            </div>
          </div>

          {/* UPI ID for Earnings */}
          <div className="space-y-1.5">
            <label className="text-[#2a2a1a] text-xs font-semibold block">UPI ID for Receiving Earnings</label>
            <input
              type="text"
              placeholder="e.g. yourname@paytm, 9876543210@upi"
              value={volunteerUpiId}
              onChange={(e) => setVolunteerUpiId(e.target.value.toLowerCase())}
              className="w-full h-11 bg-white rounded-xl px-4 text-[#2a2a1a] text-sm outline-none font-mono focus:border-[#2d5a27]"
              style={{ border: "0.5px solid #e0d8c8" }}
            />
            <p className="text-[#5a5a4a] text-[10px]">
              💰 Your delivery earnings will be transferred to this UPI ID
            </p>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full h-12 bg-[#2d5a27] text-white font-bold rounded-full text-sm mt-3 disabled:opacity-60 transition-all hover:shadow-md cursor-pointer flex items-center justify-center gap-2"
          >
            {loading ? "Submitting Application..." : "Submit Application"}
          </button>
        </form>
      </div>
    </div>
  );
}

// ─── Volunteer Application Review Screen ──────────────────────────────────────
function VolunteerReviewScreen({ user, onLogout }: { user: Profile | null; onLogout: () => void }) {
  const isRejected = user?.status === "rejected";

  const handleReapply = async () => {
    if (!user) return;
    try {
      await updateDoc(doc(db, "profiles", user.id), { status: null, rejectionReason: null });
    } catch (err) { console.error("Error resetting application status:", err); }
  };

  return (
    <div className="min-h-screen flex flex-col" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Green header */}
      <div className="px-4 pt-5 pb-4 flex items-center justify-between" style={{ background: G.primary }}>
        <div className="flex items-center gap-2">
          <div className="w-7 h-7 rounded-[10px] overflow-hidden flex-shrink-0">
            <img src={logo} alt="logo" className="w-full h-full object-cover" />
          </div>
          <span className="text-xl font-black text-white tracking-tight" style={{ fontFamily: "Outfit, sans-serif" }}>kavala</span>
        </div>
        <button onClick={onLogout} className="text-xs px-3 py-1.5 rounded-xl font-semibold"
          style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>Sign out</button>
      </div>

      <div className="flex-1 flex flex-col items-center justify-center px-6 text-center space-y-6">
        {isRejected ? (
          <>
            <div className="w-16 h-16 rounded-full flex items-center justify-center animate-bounce"
              style={{ background: "rgba(220,38,38,0.10)" }}>
              <AlertTriangle size={32} color="#DC2626" />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-black" style={{ color: "#1A2E1A", fontFamily: "Outfit, sans-serif" }}>Application Rejected</h2>
              <p className="text-sm" style={{ color: "#6B7280" }}>Unfortunately, your application was not approved by the administrator.</p>
            </div>
            {user?.rejectionReason && (
              <div className="w-full max-w-sm rounded-3xl p-4 text-left space-y-1"
                style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
                <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: A.dark }}>Reason for Rejection</div>
                <div className="text-sm italic" style={{ color: "#1A2E1A" }}>"{user.rejectionReason}"</div>
              </div>
            )}
            <button onClick={handleReapply}
              className="w-full max-w-xs py-4 font-bold rounded-2xl text-white text-sm"
              style={{ background: G.primary, boxShadow: "0 6px 22px rgba(30,77,43,0.28)" }}>
              Update Documents & Re-apply
            </button>
          </>
        ) : (
          <>
            <div className="w-16 h-16 rounded-full flex items-center justify-center"
              style={{ background: G.surface }}>
              <Clock size={32} color={G.primary} className="animate-pulse" />
            </div>
            <div className="space-y-2">
              <h2 className="text-2xl font-black" style={{ color: G.primary, fontFamily: "Outfit, sans-serif" }}>Application Under Review</h2>
              <p className="text-sm leading-relaxed px-2" style={{ color: "#6B7280" }}>
                Thanks for applying, <strong style={{ color: G.primary }}>{user?.full_name?.split(" ")[0]}</strong>! Our team is verifying your documents.
              </p>
            </div>
            <div className="w-full max-w-sm rounded-3xl p-4 text-left"
              style={{ background: "#fff", boxShadow: "0 4px 20px rgba(30,77,43,0.08)" }}>
              {[
                { label: "Submitted Name", value: user?.full_name },
                { label: "Availability", value: user?.availability === "full_time" ? "Full-Time ⚡" : "Part-Time 🛵" },
                { label: "Application Status", value: "Pending Verification" },
              ].map((row, i) => (
                <div key={i} className="py-2.5 flex justify-between items-center text-xs"
                  style={{ borderTop: i > 0 ? `1px solid ${G.border}` : "none" }}>
                  <span style={{ color: "#6B7280" }}>{row.label}</span>
                  <span className="font-bold" style={{ color: i === 2 ? A.dark : "#1A2E1A" }}>{row.value}</span>
                </div>
              ))}
            </div>
            <div className="text-[11px] italic animate-pulse" style={{ color: "#6B7280" }}>
              This page updates automatically upon review.
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── Admin Dashboard Component ────────────────────────────────────────────────
function AdminPanel({
  onClose,
  showToast,
}: {
  onClose: () => void;
  showToast: (m: string, t?: "success" | "error") => void;
}) {
  const [volunteers, setVolunteers] = useState<Profile[]>([]);
  const [activeTab, setActiveTab] = useState<"pending" | "approved" | "rejected">("pending");
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    // Listen to real-time updates for all profiles that are volunteers
    const q = query(collection(db, "profiles"), where("role", "==", "VOLUNTEER"));
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const list: Profile[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Profile);
      });
      // Sort: pending first, then by name
      list.sort((a, b) => {
        if (a.status === b.status) return a.full_name.localeCompare(b.full_name);
        if (a.status === "pending" || !a.status) return -1;
        if (b.status === "pending" || !b.status) return 1;
        return 0;
      });
      setVolunteers(list);
    }, (err) => {
      console.error("Error fetching volunteers for admin:", err);
      showToast("Failed to fetch volunteer applications", "error");
    });
    return () => unsubscribe();
  }, [showToast]);

  const handleApprove = async (id: string) => {
    try {
      await updateDoc(doc(db, "profiles", id), {
        status: "approved",
        rejectionReason: null
      });
      showToast("Volunteer application approved!", "success");
    } catch (err: any) {
      showToast("Approval failed: " + err.message, "error");
    }
  };

  const handleRejectSubmit = async () => {
    if (!rejectId) return;
    if (!reason.trim()) {
      showToast("Please enter a reason for rejection", "error");
      return;
    }
    try {
      await updateDoc(doc(db, "profiles", rejectId), {
        status: "rejected",
        rejectionReason: reason.trim()
      });
      showToast("Application rejected.", "success");
      setRejectId(null);
      setReason("");
    } catch (err: any) {
      showToast("Rejection failed: " + err.message, "error");
    }
  };

  const filtered = volunteers.filter((v) => {
    if (activeTab === "pending") return v.status === "pending" || !v.status;
    return v.status === activeTab;
  });

  return (
    <div className="min-h-screen flex flex-col" style={{ background: G.pale, fontFamily: "Noto Sans, sans-serif" }}>
      {/* Header */}
      <div className="px-4 pt-5 pb-4 flex items-center justify-between" style={{ background: G.primary }}>
        <span className="text-white font-black text-lg" style={{ fontFamily: "Outfit, sans-serif" }}>🔑 Kavala Admin Panel</span>
        <button onClick={onClose} className="text-xs px-3 py-1.5 rounded-xl font-bold"
          style={{ background: "rgba(255,255,255,0.18)", color: "#fff" }}>Exit Admin</button>
      </div>

      {/* Tabs */}
      <div className="bg-white px-4 py-2 flex gap-2" style={{ borderBottom: `1px solid ${G.border}` }}>
        {(["pending", "approved", "rejected"] as const).map((tab) => {
          const count = volunteers.filter(v => tab === "pending" ? (v.status === "pending" || !v.status) : v.status === tab).length;
          return (
            <button key={tab} onClick={() => setActiveTab(tab)}
              className="flex-1 py-2 text-xs font-bold rounded-xl capitalize transition-all cursor-pointer"
              style={{
                background: activeTab === tab ? G.primary : "transparent",
                color: activeTab === tab ? "#fff" : "#6B7280",
              }}>
              {tab} ({count})
            </button>
          );
        })}
      </div>

      {/* Volunteers List */}
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3">
        {filtered.length === 0 ? (
          <div className="text-center py-12 bg-white/50 rounded-2xl border border-[#e0d8c8] text-[#5a5a4a] text-sm">
            No applications in this category.
          </div>
        ) : (
          filtered.map((v) => (
            <div key={v.id} className="bg-white rounded-2xl p-4 border border-[#e0d8c8] space-y-4 hover:shadow-sm transition-shadow">
              <div className="flex justify-between items-start">
                <div>
                  <h3 className="font-bold text-[#2a2a1a] text-base">{v.full_name || "Anonymous Volunteer"}</h3>
                  <p className="text-xs text-[#5a5a4a] mt-0.5">{v.phone || "No phone linked"}</p>
                </div>
                <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full uppercase ${
                  v.status === "approved" ? "bg-green-50 text-[#2d5a27] border border-green-200" : v.status === "rejected" ? "bg-red-50 text-red-700 border border-red-200" : "bg-amber-50 text-[#c47c1a] border border-amber-200"
                }`}>
                  {v.status || "pending"}
                </span>
              </div>

              {/* Application details */}
              <div className="grid grid-cols-2 gap-2 text-xs bg-[#f5f0e8]/50 p-2.5 rounded-xl border border-[#e0d8c8]/40">
                <div>
                  <span className="text-[#5a5a4a] block text-[10px]">Availability</span>
                  <span className="font-semibold text-[#2a2a1a] capitalize">{v.availability === "full_time" ? "Full-Time ⚡" : v.availability === "part_time" ? "Part-Time 🛵" : "Not set"}</span>
                </div>
                <div>
                  <span className="text-[#5a5a4a] block text-[10px]">Age Confirmed (18+)</span>
                  <span className="font-semibold text-[#2a2a1a]">{v.ageConfirmed ? "Yes ✓" : "No ✗"}</span>
                </div>
              </div>

              {/* Document Images */}
              <div className="space-y-1.5">
                <span className="text-xs font-semibold text-[#2a2a1a] block">Documents submitted:</span>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <span className="text-[10px] text-[#5a5a4a] block font-medium">Govt ID:</span>
                    {v.idDocUrl ? (
                      <div
                        onClick={() => setPreviewImage(v.idDocUrl || null)}
                        className="h-24 bg-[#f5f0e8] rounded-xl border border-[#e0d8c8] overflow-hidden cursor-pointer relative group flex items-center justify-center shadow-sm"
                      >
                        <img src={v.idDocUrl} alt="ID Document" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-semibold transition-opacity">
                          Click to View
                        </div>
                      </div>
                    ) : (
                      <div className="h-24 bg-[#f5f0e8] rounded-xl border border-[#e0d8c8] flex items-center justify-center text-xs text-[#b0aa98]">
                        Not Uploaded
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <span className="text-[10px] text-[#5a5a4a] block font-medium">Driving License:</span>
                    {v.licenseDocUrl ? (
                      <div
                        onClick={() => setPreviewImage(v.licenseDocUrl || null)}
                        className="h-24 bg-[#f5f0e8] rounded-xl border border-[#e0d8c8] overflow-hidden cursor-pointer relative group flex items-center justify-center shadow-sm"
                      >
                        <img src={v.licenseDocUrl} alt="Driving License" className="w-full h-full object-cover" />
                        <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white text-[10px] font-semibold transition-opacity">
                          Click to View
                        </div>
                      </div>
                    ) : (
                      <div className="h-24 bg-[#f5f0e8] rounded-xl border border-[#e0d8c8] flex items-center justify-center text-xs text-[#b0aa98]">
                        Not Uploaded
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Actions */}
              {(v.status === "pending" || !v.status) && (
                <div className="flex gap-3 pt-2">
                  <button
                    onClick={() => setRejectId(v.id)}
                    className="flex-1 h-10 border border-[#dc2626] text-[#dc2626] text-xs font-bold rounded-full transition-colors hover:bg-red-50 cursor-pointer"
                  >
                    Reject Application
                  </button>
                  <button
                    onClick={() => handleApprove(v.id)}
                    className="flex-1 h-10 bg-[#2d5a27] text-white text-xs font-bold rounded-full transition-colors hover:bg-[#20431b] cursor-pointer"
                  >
                    Approve Volunteer
                  </button>
                </div>
              )}

              {v.status === "rejected" && (
                <div className="pt-2 text-xs text-red-700 italic bg-red-50 p-3 rounded-xl border border-red-200 space-y-2">
                  <div><strong>Reason for Rejection:</strong> "{v.rejectionReason || "No reason given."}"</div>
                  <button
                    onClick={() => handleApprove(v.id)}
                    className="w-full h-9 bg-[#2d5a27] text-white font-bold rounded-full transition-colors hover:bg-[#20431b] cursor-pointer"
                  >
                    Override & Approve Volunteer
                  </button>
                </div>
              )}

              {v.status === "approved" && (
                <div className="pt-2 flex gap-3">
                  <button
                    onClick={() => setRejectId(v.id)}
                    className="flex-1 h-10 border border-[#dc2626] text-[#dc2626] text-xs font-bold rounded-full transition-colors hover:bg-red-50 cursor-pointer"
                  >
                    Revoke & Reject Application
                  </button>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Image Preview Modal */}
      {previewImage && (
        <div className="fixed inset-0 bg-black/80 z-[100] flex flex-col items-center justify-center p-4">
          <button
            onClick={() => setPreviewImage(null)}
            className="absolute top-12 right-6 w-10 h-10 bg-white/20 hover:bg-white/40 text-white rounded-full flex items-center justify-center cursor-pointer"
          >
            <X size={20} />
          </button>
          <div className="max-w-full max-h-[80vh] overflow-hidden rounded-2xl border border-white/20">
            <img src={previewImage} alt="Preview Document" className="max-w-full max-h-[80vh] object-contain" />
          </div>
        </div>
      )}

      {/* Rejection Modal */}
      {rejectId && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end">
          <div className="bg-white w-full rounded-t-3xl p-6">
            <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto mb-5" />
            <h3 className="text-[#2a2a1a] font-bold text-lg mb-2">Reject Application</h3>
            <p className="text-[#5a5a4a] text-xs mb-4">Please provide a reason why this volunteer application is rejected.</p>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Driving License document is blurry/unreadable."
              className="w-full h-24 p-3 border border-[#e0d8c8] rounded-2xl text-sm outline-none focus:border-[#dc2626] mb-5 bg-[#f5f0e8]/50"
            />
            <div className="flex gap-3">
              <button
                className="flex-1 h-12 text-[#5a5a4a] font-medium cursor-pointer"
                onClick={() => {
                  setRejectId(null);
                  setReason("");
                }}
              >
                Cancel
              </button>
              <button
                className="flex-1 h-12 bg-[#dc2626] text-white font-semibold rounded-full disabled:opacity-60 cursor-pointer"
                disabled={!reason.trim()}
                onClick={handleRejectSubmit}
              >
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}



// ─── Root App ─────────────────────────────────────────────────────────────────

interface ToastItem {
  id: string;
  message: string;
  type: "success" | "error";
}

export default function App() {
  const [screen, setScreen] = useState<Screen>("login");
  const [user, setUser] = useState<Profile | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [sellers, setSellers] = useState<Profile[]>([]);
  const [reviews, setReviews] = useState<ShopReview[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [lang, setLang] = useState<"en" | "ml">("en");
  const [clearModal, setClearModal] = useState<Product | null>(null);
  const [volunteerEarnings, setVolunteerEarnings] = useState<Earning[]>([]);
  const [volunteerWithdrawals, setVolunteerWithdrawals] = useState<Withdrawal[]>([]);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      const id = Math.random().toString(36).slice(2);
      setToasts((p) => [...p, { id, message, type }]);
      setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 3000);
    },
    []
  );

  const navigate = useCallback((s: Screen) => setScreen(s), []);

  // Restore user session from localStorage or Firebase Auth on mount
  useEffect(() => {
    const saved = localStorage.getItem("kavala-user");
    if (saved) {
      try {
        const profile = JSON.parse(saved) as Profile;
        setUser(profile);
        if (profile.role === "ADMIN") {
          setScreen("admin-panel");
        } else if (profile.role === "BUYER") {
          setScreen("buyer-home");
        } else if (profile.role === "SELLER") {
          setScreen("seller-dashboard");
        } else if (profile.role === "VOLUNTEER") {
          if (profile.status === "approved") setScreen("volunteer-dashboard");
          else if (profile.status === "pending" || profile.status === "rejected") setScreen("volunteer-review");
          else setScreen("volunteer-registration");
        }
        return;
      } catch (e) {
        console.warn("Session restore warning:", e);
      }
    }

    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        try {
          const profileDoc = await getDoc(doc(db, "profiles", firebaseUser.uid));
          if (profileDoc.exists()) {
            const profile = profileDoc.data() as Profile;
            setUser(profile);
            localStorage.setItem("kavala-user", JSON.stringify(profile));
            if (profile.role === "ADMIN") {
              setScreen("admin-panel");
            } else if (profile.role === "BUYER") {
              setScreen("buyer-home");
            } else if (profile.role === "SELLER") {
              setScreen("seller-dashboard");
            } else if (profile.role === "VOLUNTEER") {
              if (profile.status === "approved") setScreen("volunteer-dashboard");
              else if (profile.status === "pending" || profile.status === "rejected") setScreen("volunteer-review");
              else setScreen("volunteer-registration");
            }
          }
        } catch (err) {
          console.error("Error loading user profile:", err);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  // Sync products in real-time
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "products"), async (snapshot) => {
      const list: Product[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Product);
      });

      setProducts(list);
    }, (err) => {
      console.error("Error syncing products:", err);
    });
    return () => unsubscribe();
  }, []);

  // Sync sellers in real-time
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "profiles"), (snapshot) => {
      const list: Profile[] = [];
      snapshot.forEach((d) => {
        const p = { id: d.id, ...d.data() } as Profile;
        if (p.role === "SELLER") list.push(p);
      });
      setSellers(list);
    }, (err) => {
      console.error("Error syncing sellers:", err);
    });
    return () => unsubscribe();
  }, []);

  // Sync reviews in real-time
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "reviews"), (snapshot) => {
      const list: ShopReview[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as ShopReview);
      });
      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setReviews(list);
    }, (err) => {
      console.error("Error syncing reviews:", err);
    });
    return () => unsubscribe();
  }, []);

  const handleAddReview = useCallback(
    async (sellerId: string, rating: number, comment: string) => {
      if (!user) {
        showToast("Please log in to submit a review", "error");
        return;
      }
      const newReview: ShopReview = {
        id: `rev-${Date.now()}`,
        seller_id: sellerId,
        buyer_id: user.id,
        buyer_name: user.full_name || "Buyer",
        rating,
        comment: comment.trim(),
        created_at: new Date().toISOString(),
      };
      try {
        await addDoc(collection(db, "reviews"), newReview);
        showToast("Review submitted successfully! ⭐", "success");
      } catch (err: any) {
        showToast("Failed to submit review: " + err.message, "error");
      }
    },
    [user, showToast]
  );

  // Sync orders in real-time
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "orders"), (snapshot) => {
      const list: Order[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Order);
      });
      // Sort orders by created_at desc
      list.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
      setOrders(list);
    }, (err) => {
      console.error("Error syncing orders:", err);
    });
    return () => unsubscribe();
  }, []);

  // Sync volunteer earnings + withdrawals in real-time (scoped to this volunteer only)
  useEffect(() => {
    if (!user?.id || user.role !== "VOLUNTEER") return;

    const earningsQ = query(
      collection(db, "earnings"),
      where("volunteer_id", "==", user.id)
    );
    const unsubEarnings = onSnapshot(earningsQ, (snapshot) => {
      const list: Earning[] = [];
      snapshot.forEach((d) => list.push({ id: d.id, ...d.data() } as Earning));
      list.sort((a, b) => new Date(b.earned_at).getTime() - new Date(a.earned_at).getTime());
      setVolunteerEarnings(list);
      const total = list.reduce((s, e) => s + e.amount, 0);
      const todayStr = new Date().toISOString().slice(0, 10);
      const today = list
        .filter((e) => e.earned_at.slice(0, 10) === todayStr)
        .reduce((s, e) => s + e.amount, 0);
      try {
        localStorage.setItem("kavala-earnings-cache", JSON.stringify({ total, today }));
      } catch {}
    }, (err) => {
      console.error("Error syncing earnings:", err);
    });

    const withdrawalsQ = query(
      collection(db, "withdrawals"),
      where("volunteer_id", "==", user.id)
    );
    const unsubWithdrawals = onSnapshot(withdrawalsQ, (snapshot) => {
      const list: Withdrawal[] = [];
      snapshot.forEach((d) => list.push({ id: d.id, ...d.data() } as Withdrawal));
      list.sort((a, b) => new Date(b.requested_at).getTime() - new Date(a.requested_at).getTime());
      setVolunteerWithdrawals(list);
    }, (err) => {
      console.error("Error syncing withdrawals:", err);
    });

    return () => {
      unsubEarnings();
      unsubWithdrawals();
    };
  }, [user?.id, user?.role]);

  // Persist cart
  useEffect(() => {
    try {
      const saved = localStorage.getItem("kavala-cart");
      if (saved) setCart(JSON.parse(saved));
    } catch { }
  }, []);
  useEffect(() => {
    localStorage.setItem("kavala-cart", JSON.stringify(cart));
  }, [cart]);

  const handleLogin = useCallback(
    async (profile: Profile) => {
      const completeProfile: Profile = {
        ...profile,
        id: profile.id || `user_${Date.now()}`,
        phone: profile.phone || "new",
      };

      // Admin accounts are not stored in Firestore — just set local state and route.
      if (completeProfile.role === "ADMIN") {
        setUser(completeProfile);
        localStorage.setItem("kavala-user", JSON.stringify(completeProfile));
        navigate("admin-panel");
        return;
      }

      try {
        await setDoc(doc(db, "profiles", completeProfile.id), completeProfile);
        setUser(completeProfile);
        localStorage.setItem("kavala-user", JSON.stringify(completeProfile));
        showToast(`Welcome to kavala, ${completeProfile.full_name.split(" ")[0]}!`, "success");
        if (completeProfile.role === "BUYER") {
          navigate("buyer-home");
        } else if (completeProfile.role === "SELLER") {
          navigate("seller-dashboard");
        } else if (completeProfile.role === "VOLUNTEER") {
          // New volunteers (no status or status=pending/rejected) must go through
          // the registration form first; only approved volunteers reach the dashboard.
          if (completeProfile.status === "approved") {
            navigate("volunteer-dashboard");
          } else if (completeProfile.status === "pending" || completeProfile.status === "rejected") {
            navigate("volunteer-review");
          } else {
            // status is null/undefined — brand new volunteer, needs to fill the form
            navigate("volunteer-registration");
          }
        }
      } catch (err: any) {
        console.error("Error creating profile:", err);
        showToast("Failed to create profile: " + err.message, "error");
      }
    },
    [navigate, showToast]
  );

  const handleLogout = useCallback(async () => {
    try {
      try { await signOut(auth); } catch {}
      localStorage.removeItem("kavala-user");
      setUser(null);
      setCart([]);
      setScreen("login");
      showToast("Logged out successfully", "success");
    } catch (err: any) {
      showToast("Logout failed: " + err.message, "error");
    }
  }, [showToast, navigate]);

  const addToCart = useCallback(
    (product: Product) => {
      const isAvail = product.is_in_stock && (product.stock_quantity === undefined || product.stock_quantity > 0);
      if (!isAvail) {
        showToast(`${product.name} is Out of Stock!`, "error");
        return;
      }
      if (cart.length > 0 && cart[0].sellerId !== product.seller_id) {
        setClearModal(product);
        return;
      }
      const existing = cart.find((i) => i.productId === product.id);
      const existingQty = existing ? existing.quantity : 0;
      if (product.stock_quantity !== undefined && existingQty + 1 > product.stock_quantity) {
        showToast(`Only ${product.stock_quantity} available in stock!`, "error");
        return;
      }
      setCart((prev) => {
        if (existing) {
          return prev.map((i) =>
            i.productId === product.id ? { ...i, quantity: i.quantity + 1 } : i
          );
        }
        return [
          ...prev,
          {
            productId: product.id,
            productName: product.name,
            sellerId: product.seller_id,
            sellerName: product.seller_name,
            quantity: 1,
            unitPrice: product.price,
            imageUrl: product.image_url,
          },
        ];
      });
      showToast(`${product.name} added to Sanchi 🛒`);
    },
    [cart, showToast]
  );

  const updateQty = useCallback((productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) =>
          i.productId === productId ? { ...i, quantity: i.quantity + delta } : i
        )
        .filter((i) => i.quantity > 0)
    );
  }, []);

  const handlePlaceOrder = useCallback(
    async (address: string, location?: { lat?: number; lng?: number }) => {
      if (!user || cart.length === 0) return;
      const sellerId = cart[0].sellerId;
      let initialStatus: OrderStatus = "PENDING";
      let sellerProfile: Profile | null = null;

      try {
        const sellerDoc = await getDoc(doc(db, "profiles", sellerId));
        if (sellerDoc.exists()) {
          const sProf = sellerDoc.data() as Profile;
          sellerProfile = { ...sProf, id: sellerDoc.id };
          if (sProf.order_acceptance_mode === "PREBOOK") {
            initialStatus = "ORDER_REQUESTED";
          }
        } else {
          const demoSeller = Object.values(DEMO_PROFILES).find((p) => p.id === sellerId);
          if (demoSeller) {
            sellerProfile = demoSeller;
            if (demoSeller.order_acceptance_mode === "PREBOOK") {
              initialStatus = "ORDER_REQUESTED";
            }
          }
        }
      } catch (e) {
        console.warn("Could not fetch seller profile mode, checking demo fallback:", e);
        const demoSeller = Object.values(DEMO_PROFILES).find((p) => p.id === sellerId);
        if (demoSeller) {
          sellerProfile = demoSeller;
          if (demoSeller.order_acceptance_mode === "PREBOOK") {
            initialStatus = "ORDER_REQUESTED";
          }
        }
      }

      const otp = String(Math.floor(1000 + Math.random() * 9000));
      const id = `ORD-${otp}`;
      
      // Calculate delivery fee based on distance
      const buyerLat = location?.lat ?? user.latitude ?? FALLBACK_LAT;
      const buyerLng = location?.lng ?? user.longitude ?? FALLBACK_LNG;
      const sellerLat = sellerProfile?.latitude ?? FALLBACK_LAT;
      const sellerLng = sellerProfile?.longitude ?? FALLBACK_LNG;
      const distance = haversine(buyerLat, buyerLng, sellerLat, sellerLng);
      const deliveryFee = calculateDeliveryFee(distance);
      
      const order: Order = {
        id,
        buyer_id: user.id,
        seller_id: sellerId,
        seller_name: cart[0].sellerName,
        buyer_name: user.full_name,
        buyer_phone: user.phone,
        buyer_lat: buyerLat !== FALLBACK_LAT ? buyerLat : undefined,
        buyer_lng: buyerLng !== FALLBACK_LNG ? buyerLng : undefined,
        status: initialStatus,
        total_amount: cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0),
        delivery_fee: deliveryFee,
        delivery_address: address,
        otp,
        created_at: new Date().toISOString(),
        items: cart.map((i) => ({
          product_id: i.productId,
          product_name: i.productName,
          quantity: i.quantity,
          unit_price: i.unitPrice,
        })),
        seller_lat: sellerLat !== FALLBACK_LAT ? sellerLat : undefined,
        seller_lng: sellerLng !== FALLBACK_LNG ? sellerLng : undefined,
      };
      
      try {
        await setDoc(doc(db, "orders", id), order);
        setCart([]);
        
        if (initialStatus === "ORDER_REQUESTED") {
          showToast(`Order request ${id} sent! Waiting for seller confirmation.`, "success");
          navigate("profile");
        } else {
          await deductProductStock(order.items);
          showToast(`Order ${id} placed successfully!`, "success");
          navigate("profile");
        }
      } catch (err: any) {
        showToast("Failed to place order: " + err.message, "error");
      }
    },
    [user, cart, showToast, navigate]
  );

  const cartCount = cart.reduce((s, i) => s + i.quantity, 0);
  const cartTotal = cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0);

  const sharedProps = { user, navigate, showToast, lang, setLang };

  return (
    <div
      className="min-h-screen mx-auto"
      style={{ maxWidth: 430, background: G.pale, fontFamily: "Noto Sans, sans-serif" }}
    >
      <style>{`
        @keyframes slideUp {
          from { opacity: 0; transform: translateY(12px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        @keyframes bounce {
          0%, 100% { transform: translateY(0); }
          50%       { transform: translateY(-12px); }
        }
        input[type="number"]::-webkit-inner-spin-button,
        input[type="number"]::-webkit-outer-spin-button { -webkit-appearance: none; }
        input[type="number"] { -moz-appearance: textfield; }
        ::-webkit-scrollbar { display: none; }
      `}</style>

      <OfflineBanner />
      <InstallPromptBanner />

      {screen === "login" && (
        <LoginScreen onLogin={handleLogin} onSetTempUser={setUser} navigate={navigate} showToast={showToast} />
      )}
      {screen === "register" && (
        <RegisterScreen onRegister={handleLogin} navigate={navigate} showToast={showToast} tempUser={user} />
      )}
      {screen === "buyer-home" && (
        <BuyerHome
          {...sharedProps}
          products={products}
          sellers={sellers}
          reviews={reviews}
          cartCount={cartCount}
          addToCart={addToCart}
          onAddReview={handleAddReview}
        />
      )}
      {screen === "sanchi" && (
        <SanchiScreen
          {...sharedProps}
          cart={cart}
          cartTotal={cartTotal}
          cartCount={cartCount}
          updateQty={updateQty}
          onPlaceOrder={handlePlaceOrder}
        />
      )}
      {screen === "profile" && (
        <ProfileScreen
          {...sharedProps}
          orders={orders.filter((o) => o.buyer_id === user?.id)}
          onLogout={handleLogout}
        />
      )}
      {screen === "seller-dashboard" && (
        <SellerDashboard
          {...sharedProps}
          products={products.filter((p) => p.seller_id === user?.id)}
          orders={orders.filter((o) => o.seller_id === user?.id)}
          onToggleStock={async (id) => {
            try {
              const product = products.find((p) => p.id === id);
              if (product) {
                await updateDoc(doc(db, "products", id), {
                  is_in_stock: !product.is_in_stock
                });
                showToast("Stock status updated!", "success");
              }
            } catch (err: any) {
              showToast("Failed to update stock: " + err.message, "error");
            }
          }}
          onAddProduct={async (p) => {
            try {
              await addDoc(collection(db, "products"), {
                ...p,
                seller_id: user?.id,
                seller_name: user?.full_name || "Seller",
              });
              showToast("Product added successfully!", "success");
            } catch (err: any) {
              showToast("Failed to add product: " + err.message, "error");
            }
          }}
          onUpdateOrderStatus={async (id, s) => {
            try {
              const targetOrder = orders.find((o) => o.id === id);
              await updateDoc(doc(db, "orders", id), { status: s });
              if (s === "ACCEPTED" && targetOrder) {
                await deductProductStock(targetOrder.items);
                showToast("Order accepted & stock updated!", "success");
              } else {
                showToast(`Order status updated to ${s}!`, "success");
              }
            } catch (err: any) {
              showToast("Failed to update order status: " + err.message, "error");
            }
          }}
          onLogout={handleLogout}
        />
      )}
      {screen === "volunteer-dashboard" && (
        <VolunteerDashboard
          {...sharedProps}
          volunteerEarnings={volunteerEarnings}
          volunteerWithdrawals={volunteerWithdrawals}
          onWithdraw={async (amount) => {
            if (!user?.id) return;
            await addDoc(collection(db, "withdrawals"), {
              volunteer_id: user.id,
              amount,
              status: "requested",
              requested_at: new Date().toISOString(),
            });
          }}
          pendingOrders={orders.filter((o) => o.status === "PENDING")}
          products={products}
          sellers={sellers}
          readyOrders={orders.filter((o) => o.status === "READY")}
          onAccept={async (id) => {
            try {
              await updateDoc(doc(db, "orders", id), {
                status: "OUT_FOR_DELIVERY",
                volunteer_id: user?.id,
                volunteer_name: user?.full_name || "Volunteer"
              });
              showToast("Delivery accepted!", "success");
            } catch (err: any) {
              showToast("Failed to accept delivery: " + err.message, "error");
            }
          }}
          onComplete={async (id) => {
            try {
              await updateDoc(doc(db, "orders", id), { status: "COMPLETED" });
              // Record earnings for this delivery using the order's delivery fee
              if (user?.id) {
                await addDoc(collection(db, "earnings"), {
                  volunteer_id: user.id,
                  order_id: id,
                  amount: DELIVERY_EARNING,
                  earned_at: new Date().toISOString(),
                });
              }
              showToast("Order delivery completed!", "success");
            } catch (err: any) {
              showToast("Failed to complete delivery: " + err.message, "error");
            }
          }}
          onLogout={handleLogout}
        />
      )}
      {screen === "volunteer-registration" && (
        <VolunteerRegistrationForm
          user={user}
          navigate={navigate}
          showToast={showToast}
          onLogout={handleLogout}
        />
      )}
      {screen === "volunteer-review" && (
        <VolunteerReviewScreen
          user={user}
          onLogout={handleLogout}
        />
      )}
      {screen === "admin-panel" && (
        <AdminPanel
          onClose={() => navigate("login")}
          showToast={showToast}
        />
      )}

      {/* Clear cart modal */}
      {clearModal && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end">
          <div className="bg-white w-full rounded-t-3xl p-6">
            <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto mb-5" />
            <h3 className="text-[#2a2a1a] font-bold text-lg mb-2">
              Start a new cart?
            </h3>
            <p className="text-[#5a5a4a] text-sm mb-6">
              Your Sanchi has items from a different seller. Clear it to add this
              item.
            </p>
            <button
              className="w-full h-12 bg-[#2d5a27] text-white font-semibold rounded-full mb-3"
              onClick={() => {
                setCart([]);
                const p = clearModal;
                setClearModal(null);
                addToCart(p);
              }}
            >
              Clear cart and add
            </button>
            <button
              className="w-full h-12 text-[#5a5a4a] font-medium"
              onClick={() => setClearModal(null)}
            >
              Keep current cart
            </button>
          </div>
        </div>
      )}

      {/* Toast stack */}
      <div className="fixed top-6 inset-x-0 flex flex-col items-center gap-2 z-[60] pointer-events-none px-6">
        {toasts.map((t) => (
          <Toast key={t.id} message={t.message} type={t.type} />
        ))}
      </div>
    </div>
  );
}

declare global {
  interface Window {
    recaptchaVerifier: any;
  }
}
