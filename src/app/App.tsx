import { useState, useEffect, useRef, useCallback } from "react";
import {
  ShoppingBag, Home, User, MapPin, Plus, Minus, X, Check,
  ArrowLeft, Camera, Edit3, Package, Truck, Bell,
} from "lucide-react";
import logo from "../assets/logo.jpg";
import { auth, db } from "../firebase";
import {
  RecaptchaVerifier,
  signInWithPhoneNumber,
  ConfirmationResult,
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
  getDocs
} from "firebase/firestore";

// ─── Types ────────────────────────────────────────────────────────────────────

type Screen =
  | "login" | "register"
  | "buyer-home" | "sanchi" | "profile"
  | "seller-dashboard"
  | "volunteer-dashboard";

type Role = "BUYER" | "SELLER" | "VOLUNTEER";
type OrderStatus =
  | "PENDING" | "ACCEPTED" | "READY"
  | "OUT_FOR_DELIVERY" | "COMPLETED" | "CANCELLED";
type ProductCategory = "FARM_FRESH" | "PALAHARANGAL" | "LOCAL_KADA" | "HANDCRAFTED";
type FilterCategory = "ALL" | ProductCategory;

interface Profile {
  id: string;
  phone: string;
  full_name: string;
  role: Role;
  is_active?: boolean;
  latitude?: number;
  longitude?: number;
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
  status: OrderStatus;
  total_amount: number;
  delivery_address?: string;
  otp?: string;
  created_at: string;
  items: OrderItem[];
}

// ─── Demo data ────────────────────────────────────────────────────────────────

const DEMO_LAT = 10.5276;
const DEMO_LNG = 76.2144;

const DEMO_PROFILES: Record<string, Profile> = {
  "9876543210": {
    id: "seller-1", phone: "9876543210", full_name: "Rajan Nair",
    role: "SELLER", latitude: DEMO_LAT, longitude: DEMO_LNG,
  },
  "9876543211": {
    id: "buyer-1", phone: "9876543211", full_name: "Meera Krishnan",
    role: "BUYER", latitude: DEMO_LAT, longitude: DEMO_LNG,
  },
  "9876543212": {
    id: "volunteer-1", phone: "9876543212", full_name: "Suresh Kumar",
    role: "VOLUNTEER", is_active: true, latitude: DEMO_LAT, longitude: DEMO_LNG,
  },
};

const INIT_PRODUCTS: Product[] = [
  {
    id: "p1", seller_id: "seller-1", seller_name: "Rajan Nair",
    name: "Fresh Kappa (Tapioca)",
    description: "Farm-fresh tapioca harvested this morning. Best with fish curry.",
    price: 45, category: "FARM_FRESH",
    image_url: "https://images.unsplash.com/photo-1512621776951-a57141f2eefd?w=500&h=320&fit=crop&auto=format",
    is_in_stock: true, latitude: DEMO_LAT, longitude: DEMO_LNG,
  },
  {
    id: "p2", seller_id: "seller-1", seller_name: "Rajan Nair",
    name: "Coconut Ladoo",
    description: "Homemade coconut ladoos with jaggery. 12 pieces per pack.",
    price: 120, category: "PALAHARANGAL",
    image_url: "https://images.unsplash.com/photo-1606914501449-5a96b6ce24ca?w=500&h=320&fit=crop&auto=format",
    is_in_stock: true, latitude: DEMO_LAT, longitude: DEMO_LNG,
  },
  {
    id: "p3", seller_id: "seller-1", seller_name: "Rajan Nair",
    name: "Kerala Banana Chips",
    description: "Crispy nendran banana chips fried in coconut oil. 250g pack.",
    price: 85, category: "LOCAL_KADA",
    image_url: "https://images.unsplash.com/photo-1621939514649-280e2ee25f60?w=500&h=320&fit=crop&auto=format",
    is_in_stock: true, latitude: DEMO_LAT, longitude: DEMO_LNG,
  },
  {
    id: "p4", seller_id: "seller-1", seller_name: "Rajan Nair",
    name: "Handwoven Coir Mat",
    description: "Traditional Kerala coir doormat, 18×30 inches. Natural and durable.",
    price: 350, category: "HANDCRAFTED",
    image_url: "https://images.unsplash.com/photo-1558618666-fcd25c85cd64?w=500&h=320&fit=crop&auto=format",
    is_in_stock: false, latitude: DEMO_LAT, longitude: DEMO_LNG,
  },
];

const INIT_ORDERS: Order[] = [
  {
    id: "ORD-7429", buyer_id: "buyer-1", seller_id: "seller-1",
    seller_name: "Rajan Nair", buyer_name: "Meera Krishnan",
    status: "OUT_FOR_DELIVERY", total_amount: 205,
    delivery_address: "TC 12/345, Near Panchayath Office, Thrissur",
    otp: "7429",
    created_at: new Date(Date.now() - 3600000).toISOString(),
    items: [
      { product_name: "Fresh Kappa (Tapioca)", quantity: 2, unit_price: 45 },
      { product_name: "Coconut Ladoo", quantity: 1, unit_price: 120 },
    ],
  },
  {
    id: "ORD-3851", buyer_id: "buyer-1", seller_id: "seller-1",
    seller_name: "Rajan Nair", buyer_name: "Meera Krishnan",
    status: "COMPLETED", total_amount: 85,
    created_at: new Date(Date.now() - 86400000).toISOString(),
    items: [{ product_name: "Kerala Banana Chips", quantity: 1, unit_price: 85 }],
  },
];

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
  FARM_FRESH: "Farm Fresh 🥦",
  PALAHARANGAL: "Palaharangal 🥮",
  LOCAL_KADA: "Local Kada 🛒",
  HANDCRAFTED: "Handcrafted 🧶",
};

const STATUS_COLORS: Record<OrderStatus, string> = {
  PENDING: "bg-amber-50 text-amber-700 border-amber-200",
  ACCEPTED: "bg-blue-50 text-blue-700 border-blue-200",
  READY: "bg-purple-50 text-purple-700 border-purple-200",
  OUT_FOR_DELIVERY: "bg-orange-50 text-orange-700 border-orange-200",
  COMPLETED: "bg-green-50 text-[#2d5a27] border-green-200",
  CANCELLED: "bg-gray-50 text-gray-500 border-gray-200",
};

const STATUS_LABELS: Record<OrderStatus, string> = {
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
      className={`rounded-xl bg-gradient-to-r from-[#e0d8c8] via-[#ede8de] to-[#e0d8c8] animate-pulse ${className}`}
    />
  );
}

function Toast({ message, type }: { message: string; type: "success" | "error" }) {
  return (
    <div
      className={`px-5 py-3 rounded-2xl text-white text-sm font-medium shadow-lg ${
        type === "success" ? "bg-[#2d5a27]" : "bg-[#dc2626]"
      }`}
      style={{ animation: "slideUp 0.25s ease-out" }}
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
    <div className="flex gap-3 justify-center" onPaste={handlePaste}>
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
          className="w-14 h-16 text-center text-3xl font-bold text-[#2d5a27] bg-[#f5f0e8] border-2 border-[#e0d8c8] rounded-xl outline-none transition-colors focus:border-[#2d5a27]"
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
      className="fixed bottom-0 inset-x-0 h-16 bg-white flex items-center justify-around z-40"
      style={{ borderTop: "0.5px solid #e0d8c8" }}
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
                color={on ? "#2d5a27" : "#5a5a4a"}
                strokeWidth={on ? 2.5 : 1.8}
              />
              {key === "sanchi" && cartCount > 0 && (
                <span className="absolute -top-1.5 -right-2 bg-red-500 text-white text-[10px] font-bold min-w-[16px] h-4 rounded-full flex items-center justify-center px-[3px]">
                  {cartCount > 9 ? "9+" : cartCount}
                </span>
              )}
            </div>
            <span
              className={`text-[11px] font-medium ${on ? "text-[#2d5a27]" : "text-[#5a5a4a]"}`}
            >
              {label}
            </span>
          </button>
        );
      })}
    </div>
  );
}

// ─── Login Screen ─────────────────────────────────────────────────────────────

function LoginScreen({
  onLogin,
  navigate,
  showToast,
}: {
  onLogin: (p: Profile) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
}) {
  const [phone, setPhone] = useState("");
  const [step, setStep] = useState<"phone" | "otp">("phone");
  const [loading, setLoading] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const [resetKey, setResetKey] = useState(0);
  const [confirmResult, setConfirmResult] = useState<ConfirmationResult | null>(null);

  useEffect(() => {
    if (countdown <= 0) return;
    const t = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  useEffect(() => {
    if (!window.recaptchaVerifier) {
      window.recaptchaVerifier = new RecaptchaVerifier(auth, "recaptcha-container", {
        size: "invisible",
      });
    }
  }, []);

  const handleGetOtp = async () => {
    const clean = phone.replace(/\D/g, "");
    if (clean.length !== 10) {
      showToast("Enter a valid 10-digit number", "error");
      return;
    }
    setLoading(true);
    try {
      const appVerifier = window.recaptchaVerifier;
      const formattedNumber = `+91${clean}`;
      const confirmation = await signInWithPhoneNumber(auth, formattedNumber, appVerifier);
      setConfirmResult(confirmation);
      setStep("otp");
      setCountdown(60);
      showToast("OTP sent successfully!");
    } catch (error: any) {
      console.error("Error sending OTP:", error);
      showToast("Failed to send OTP. " + (error.message || ""), "error");
    } finally {
      setLoading(false);
    }
  };

  const handleOtpDone = async (otp: string) => {
    if (!confirmResult) {
      showToast("No active OTP request found", "error");
      return;
    }
    setLoading(true);
    try {
      await confirmResult.confirm(otp);
      showToast("OTP verified successfully!", "success");
      const clean = phone.replace(/\D/g, "");
      const profile = DEMO_PROFILES[clean];
      if (profile) onLogin(profile);
      else navigate("register");
    } catch (error: any) {
      console.error("Error verifying OTP:", error);
      showToast("Invalid OTP code", "error");
      setResetKey((k) => k + 1);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f0e8] flex flex-col" style={{ fontFamily: "Inter, sans-serif" }}>
      <div id="recaptcha-container"></div>
      <div className="flex-1 flex flex-col items-center justify-center px-6">
        <div className="text-center mb-8 flex flex-col items-center">
          <img
            src={logo}
            alt="kavala logo"
            className="w-24 h-24 rounded-2xl mb-4 shadow-md object-cover border border-[#e0d8c8]"
          />
          <div className="text-5xl font-bold text-[#2d5a27] mb-2 tracking-tight">kavala.</div>
          <div className="text-[#5a5a4a] text-sm">Your neighbourhood marketplace</div>
        </div>

        <div className="w-full max-w-sm space-y-4">
          {step === "phone" ? (
            <>
              <div
                className="flex items-center gap-3 bg-white px-4 rounded-xl"
                style={{ height: 52, border: "0.5px solid #e0d8c8" }}
              >
                <span className="text-[#2a2a1a] font-semibold text-base select-none">+91</span>
                <div className="w-px h-6 bg-[#e0d8c8]" />
                <input
                  type="tel"
                  inputMode="numeric"
                  placeholder="Mobile number"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
                  onKeyDown={(e) => e.key === "Enter" && handleGetOtp()}
                  className="flex-1 bg-transparent text-[#2a2a1a] text-base outline-none placeholder:text-[#b0aa98]"
                />
              </div>
              <button
                onClick={handleGetOtp}
                disabled={loading}
                className="w-full h-12 bg-[#2d5a27] text-white font-semibold rounded-full disabled:opacity-60 text-base"
              >
                {loading ? "Sending…" : "Get OTP"}
              </button>
            </>
          ) : (
            <div className="space-y-5">
              <div className="text-center space-y-0.5">
                <p className="text-[#5a5a4a] text-sm">OTP sent to</p>
                <p className="text-[#2a2a1a] font-semibold">+91 {phone}</p>
              </div>
              <OtpInput length={6} onComplete={handleOtpDone} resetKey={resetKey} />
              <p className="text-center text-[#5a5a4a] text-xs">OTP valid for 10 minutes</p>
              <div className="text-center">
                {countdown > 0 ? (
                  <span className="text-[#5a5a4a] text-sm">Resend in {countdown}s</span>
                ) : (
                  <button
                    className="text-[#2d5a27] text-sm font-medium underline underline-offset-2"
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
                className="w-full text-[#5a5a4a] text-sm py-2"
              >
                ← Change number
              </button>
            </div>
          )}
        </div>
      </div>


    </div>
  );
}

// ─── Register Screen ──────────────────────────────────────────────────────────

function RegisterScreen({
  onRegister,
  navigate,
  showToast,
}: {
  onRegister: (p: Profile) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
}) {
  const [name, setName] = useState("");
  const [role, setRole] = useState<Role | null>(null);
  const [fetchingLocation, setFetchingLocation] = useState(false);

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

  const handleSubmit = () => {
    if (!name.trim()) { showToast("Enter your full name", "error"); return; }
    if (!role) { showToast("Select your role", "error"); return; }
    
    setFetchingLocation(true);

    if (navigator.geolocation) {
      showToast("Requesting device location...", "success");
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const profile: Profile = {
            id: `${role.toLowerCase()}-${Date.now()}`,
            phone: "new",
            full_name: name.trim(),
            role,
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          };
          setFetchingLocation(false);
          showToast(`Welcome to kavala, ${name.split(" ")[0]}!`);
          onRegister(profile);
        },
        (error) => {
          console.warn("Geolocation failed or denied, using default Thrissur location:", error);
          showToast("Location denied. Defaulting to Thrissur location.", "error");
          const profile: Profile = {
            id: `${role.toLowerCase()}-${Date.now()}`,
            phone: "new",
            full_name: name.trim(),
            role,
            latitude: DEMO_LAT,
            longitude: DEMO_LNG,
          };
          setFetchingLocation(false);
          showToast(`Welcome to kavala, ${name.split(" ")[0]}!`);
          onRegister(profile);
        },
        { enableHighAccuracy: true, timeout: 6000 }
      );
    } else {
      showToast("Geolocation not supported. Defaulting to Thrissur location.", "error");
      const profile: Profile = {
        id: `${role.toLowerCase()}-${Date.now()}`,
        phone: "new",
        full_name: name.trim(),
        role,
        latitude: DEMO_LAT,
        longitude: DEMO_LNG,
      };
      setFetchingLocation(false);
      showToast(`Welcome to kavala, ${name.split(" ")[0]}!`);
      onRegister(profile);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f0e8] flex flex-col" style={{ fontFamily: "Inter, sans-serif" }}>
      <div className="bg-transparent flex items-center px-4 pt-6 pb-2">
        <button onClick={() => navigate("login")} className="w-10 h-10 flex items-center justify-center" disabled={fetchingLocation}>
          <ArrowLeft size={20} color="#2a2a1a" />
        </button>
        <div className="flex-1 flex items-center justify-center gap-2">
          <img
            src={logo}
            alt="kavala logo"
            className="w-8 h-8 rounded-lg object-cover border border-[#e0d8c8]"
          />
          <span className="text-2xl font-bold text-[#2d5a27] tracking-tight">kavala.</span>
        </div>
        <div className="w-10" />
      </div>

      <div className="flex-1 px-5 py-4 overflow-y-auto space-y-4">
        <div>
          <h1 className="text-xl font-bold text-[#2a2a1a]">Join kavala</h1>
          <p className="text-[#5a5a4a] text-xs mt-0.5">Tell us about yourself</p>
        </div>

        <div>
          <label className="text-[#2a2a1a] text-xs font-semibold block mb-1.5">
            Full name
          </label>
          <input
            type="text"
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            disabled={fetchingLocation}
            className="w-full h-11 bg-white rounded-xl px-4 text-[#2a2a1a] text-sm outline-none focus:border-[#2d5a27]"
            style={{ border: "0.5px solid #e0d8c8" }}
          />
        </div>

        <div>
          <label className="text-[#2a2a1a] text-xs font-semibold block mb-2">
            I am joining as
          </label>
          <div className="space-y-2">
            {roles.map(({ key, emoji, title, desc }) => (
              <button
                key={key}
                onClick={() => setRole(key)}
                disabled={fetchingLocation}
                className="w-full flex items-start gap-3 p-3 bg-white rounded-2xl text-left transition-all"
                style={{
                  border: role === key ? "2px solid #2d5a27" : "0.5px solid #e0d8c8",
                }}
              >
                <span className="text-xl mt-0.5 flex-shrink-0">{emoji}</span>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold text-sm text-[#2a2a1a]">{title}</div>
                  <div className="text-[#5a5a4a] text-xs mt-0.5 leading-tight">{desc}</div>
                </div>
                {role === key && (
                  <div className="w-5 h-5 bg-[#2d5a27] rounded-full flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Check size={11} color="white" strokeWidth={3} />
                  </div>
                )}
              </button>
            ))}
          </div>
        </div>

        <button
          onClick={handleSubmit}
          disabled={fetchingLocation}
          className="w-full h-12 bg-[#2d5a27] text-white font-bold rounded-full text-sm mt-2 disabled:opacity-60"
        >
          {fetchingLocation ? "Getting Location…" : "Join kavala"}
        </button>
      </div>
    </div>
  );
}

// ─── Buyer Home ───────────────────────────────────────────────────────────────

function BuyerHome({
  user,
  products,
  cartCount,
  addToCart,
  navigate,
  showToast,
  lang,
  setLang,
}: {
  user: Profile | null;
  products: Product[];
  cartCount: number;
  addToCart: (p: Product) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
  lang: "en" | "ml";
  setLang: (l: "en" | "ml") => void;
}) {
  const [cat, setCat] = useState<FilterCategory>("ALL");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => setLoading(false), 900);
    return () => clearTimeout(t);
  }, []);

  const uLat = user?.latitude ?? DEMO_LAT;
  const uLng = user?.longitude ?? DEMO_LNG;

  const visible = products.filter((p) => {
    const d = haversine(uLat, uLng, p.latitude, p.longitude);
    return d <= 20 && (cat === "ALL" || p.category === cat);
  });

  const cats: FilterCategory[] = [
    "ALL", "FARM_FRESH", "PALAHARANGAL", "LOCAL_KADA", "HANDCRAFTED",
  ];

  return (
    <div className="min-h-screen bg-[#f5f0e8] pb-20" style={{ fontFamily: "Inter, sans-serif" }}>
      {/* Sticky header */}
      <div
        className="sticky top-0 bg-white z-30 px-4 py-3"
        style={{ borderBottom: "0.5px solid #e0d8c8" }}
      >
        <div className="flex items-center justify-between">
          <span className="text-xl font-bold text-[#2d5a27] tracking-tight">kavala.</span>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 text-[#5a5a4a] text-xs">
              <MapPin size={11} color="#5a5a4a" />
              <span>Thrissur, Kerala</span>
            </div>
            <button
              onClick={() => setLang(lang === "en" ? "ml" : "en")}
              className="text-xs bg-[#f5f0e8] text-[#2d5a27] font-semibold px-2.5 py-1 rounded-full"
              style={{ border: "0.5px solid #e0d8c8" }}
            >
              {lang === "en" ? "EN" : "മലയ"}
            </button>
          </div>
        </div>
      </div>

      {/* Category pills */}
      <div className="px-4 pt-4 pb-2">
        <div
          className="flex gap-2 overflow-x-auto pb-1"
          style={{ scrollbarWidth: "none", msOverflowStyle: "none" } as React.CSSProperties}
        >
          {cats.map((c) => (
            <button
              key={c}
              onClick={() => setCat(c)}
              className={`flex-shrink-0 h-11 px-4 rounded-full text-sm font-medium transition-colors ${
                cat === c
                  ? "bg-[#2d5a27] text-white"
                  : "bg-white text-[#2d5a27]"
              }`}
              style={{
                border: cat === c ? "0.5px solid #2d5a27" : "0.5px solid #2d5a27",
              }}
            >
              {CAT_LABELS[c]}
            </button>
          ))}
        </div>
      </div>

      {/* Products */}
      <div className="px-4 space-y-4 pt-2">
        {loading ? (
          <>
            <ProductCardSkeleton />
            <ProductCardSkeleton />
          </>
        ) : visible.length === 0 ? (
          <div className="flex flex-col items-center py-16 text-center">
            <span className="text-5xl mb-4">🌾</span>
            <p className="text-[#2a2a1a] font-semibold text-base">No sellers nearby yet</p>
            <p className="text-[#5a5a4a] text-sm mt-1">Check back soon!</p>
          </div>
        ) : (
          visible.map((p) => {
            const d = haversine(uLat, uLng, p.latitude, p.longitude);
            return (
              <ProductCard
                key={p.id}
                product={p}
                distKm={d}
                onAdd={() => addToCart(p)}
              />
            );
          })
        )}
      </div>

      {/* Volunteer CTA banner */}
      {!loading && (
        <div
          className="mx-4 mt-6 mb-4 bg-[#e8d5b0] rounded-2xl p-5"
          style={{ border: "0.5px solid #d4c090" }}
        >
          <div className="text-base font-bold text-[#2a2a1a] mb-1">
            Got a two-wheeler? 🛵
          </div>
          <div className="text-[#5a5a4a] text-sm mb-4 leading-relaxed">
            Help your neighbors get their orders delivered and earn goodwill in your
            community. Zero fees, pure impact.
          </div>
          <button
            onClick={() => navigate("register")}
            className="h-11 px-6 bg-[#c47c1a] text-white font-semibold rounded-full text-sm"
          >
            Join as Volunteer 🛵
          </button>
        </div>
      )}

      <BottomNav active="home" cartCount={cartCount} navigate={navigate} />
    </div>
  );
}

function ProductCardSkeleton() {
  return (
    <div className="bg-white rounded-2xl overflow-hidden" style={{ border: "0.5px solid #e0d8c8" }}>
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

  return (
    <div className="bg-white rounded-2xl overflow-hidden" style={{ border: "0.5px solid #e0d8c8" }}>
      <div className="relative h-40 bg-[#e8d5b0]">
        {product.image_url ? (
          <img
            src={product.image_url}
            alt={product.name}
            className="w-full h-full object-cover"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-4xl">🛒</div>
        )}
        <span
          className={`absolute top-2.5 left-2.5 px-2.5 py-1 rounded-full text-xs font-semibold ${
            product.is_in_stock
              ? "bg-[#2d5a27] text-white"
              : "bg-gray-500 text-white"
          }`}
        >
          {product.is_in_stock ? "In Stock" : "Out of Stock"}
        </span>
      </div>
      <div className="p-4">
        <div className="text-[#2a2a1a] font-medium text-sm mb-1">{product.name}</div>
        <div className="text-[#2d5a27] font-bold text-lg mb-1">₹{product.price}</div>
        <div className="text-[#5a5a4a] text-xs mb-3">
          {product.seller_name} · {distLabel}
        </div>
        <button
          onClick={onAdd}
          disabled={!product.is_in_stock}
          className="w-full h-12 bg-[#2d5a27] text-white font-semibold rounded-full text-sm disabled:opacity-40 transition-opacity"
        >
          {product.is_in_stock ? "Add to Sanchi" : "Out of Stock"}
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
}: {
  user: Profile | null;
  cart: CartItem[];
  cartTotal: number;
  cartCount: number;
  updateQty: (id: string, delta: number) => void;
  onPlaceOrder: (address: string) => void;
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
}) {
  const [showSheet, setShowSheet] = useState(false);
  const [address, setAddress] = useState("");
  const [placing, setPlacing] = useState(false);

  const handleConfirm = () => {
    if (!address.trim()) { showToast("Enter delivery address", "error"); return; }
    setPlacing(true);
    setTimeout(() => {
      setPlacing(false);
      setShowSheet(false);
      onPlaceOrder(address);
    }, 900);
  };

  return (
    <div className="min-h-screen bg-[#f5f0e8] pb-20" style={{ fontFamily: "Inter, sans-serif" }}>
      {/* Header */}
      <div
        className="sticky top-0 bg-white z-30 px-4 py-4 flex items-center gap-3"
        style={{ borderBottom: "0.5px solid #e0d8c8" }}
      >
        <button onClick={() => navigate("buyer-home")} className="w-10 h-10 flex items-center justify-center">
          <ArrowLeft size={20} color="#2a2a1a" />
        </button>
        <span className="text-lg font-bold text-[#2a2a1a] flex-1">My Sanchi</span>
        {cartCount > 0 && (
          <span className="text-[#5a5a4a] text-sm">
            {cartCount} item{cartCount !== 1 ? "s" : ""}
          </span>
        )}
      </div>

      {cart.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 px-8 text-center">
          <div className="text-6xl mb-5">🧺</div>
          <h3 className="text-[#2a2a1a] font-bold text-lg mb-2">Your Sanchi is empty</h3>
          <p className="text-[#5a5a4a] text-sm mb-6">
            Start shopping locally!
          </p>
          <button
            onClick={() => navigate("buyer-home")}
            className="h-12 px-8 bg-[#2d5a27] text-white font-semibold rounded-full"
          >
            Browse local sellers
          </button>
        </div>
      ) : (
        <div className="px-4 pt-4 space-y-3">
          <p className="text-[#5a5a4a] text-xs font-semibold uppercase tracking-wide">
            Items from {cart[0].sellerName}
          </p>

          {cart.map((item) => (
            <div
              key={item.productId}
              className="bg-white rounded-2xl p-4 flex items-center gap-3"
              style={{ border: "0.5px solid #e0d8c8" }}
            >
              <div className="w-12 h-12 rounded-xl bg-[#e8d5b0] flex-shrink-0 overflow-hidden">
                {item.imageUrl ? (
                  <img src={item.imageUrl} alt={item.productName} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xl">🛒</div>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="text-[#2a2a1a] font-medium text-sm truncate">{item.productName}</div>
                <div className="text-[#2d5a27] font-semibold text-sm">₹{item.unitPrice}</div>
              </div>
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  onClick={() => updateQty(item.productId, -1)}
                  className="w-8 h-8 rounded-full bg-[#f5f0e8] flex items-center justify-center"
                  style={{ border: "0.5px solid #e0d8c8" }}
                >
                  <Minus size={13} color="#2a2a1a" />
                </button>
                <span className="w-6 text-center text-[#2a2a1a] font-bold text-sm">
                  {item.quantity}
                </span>
                <button
                  onClick={() => updateQty(item.productId, 1)}
                  className="w-8 h-8 rounded-full bg-[#2d5a27] flex items-center justify-center"
                >
                  <Plus size={13} color="white" />
                </button>
              </div>
            </div>
          ))}

          {/* Summary */}
          <div
            className="bg-white rounded-2xl p-4 space-y-3 mt-2"
            style={{ border: "0.5px solid #e0d8c8" }}
          >
            <div className="font-semibold text-[#2a2a1a]">Order Summary</div>
            <div className="flex justify-between text-sm text-[#5a5a4a]">
              <span>Subtotal ({cartCount} items)</span>
              <span>₹{cartTotal}</span>
            </div>
            <div className="flex justify-between text-sm text-[#5a5a4a]">
              <span>Delivery</span>
              <span className="text-[#2d5a27] font-semibold">Free</span>
            </div>
            <div
              className="pt-3 flex justify-between font-bold text-[#2a2a1a] text-base"
              style={{ borderTop: "0.5px solid #e0d8c8" }}
            >
              <span>Total</span>
              <span>₹{cartTotal}</span>
            </div>
          </div>

          <button
            onClick={() => setShowSheet(true)}
            className="w-full h-14 bg-[#2d5a27] text-white font-bold rounded-full text-base"
          >
            Place Order · ₹{cartTotal}
          </button>
        </div>
      )}

      <BottomNav active="sanchi" cartCount={cartCount} navigate={navigate} />

      {/* Checkout bottom sheet */}
      {showSheet && (
        <div
          className="fixed inset-0 bg-black/40 z-50 flex items-end"
          onClick={() => setShowSheet(false)}
        >
          <div
            className="bg-white w-full rounded-t-3xl p-6 space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-8 h-1 bg-[#e0d8c8] rounded-full mx-auto" />
            <h3 className="text-[#2a2a1a] font-bold text-lg">Confirm Order</h3>

            <div className="bg-[#f5f0e8] rounded-xl p-4 space-y-2">
              {cart.map((item) => (
                <div key={item.productId} className="flex justify-between text-sm">
                  <span className="text-[#5a5a4a]">
                    {item.productName} ×{item.quantity}
                  </span>
                  <span className="text-[#2a2a1a] font-medium">
                    ₹{item.unitPrice * item.quantity}
                  </span>
                </div>
              ))}
              <div
                className="pt-2 flex justify-between font-bold text-[#2a2a1a]"
                style={{ borderTop: "0.5px solid #e0d8c8" }}
              >
                <span>Total</span>
                <span>₹{cartTotal}</span>
              </div>
            </div>

            <div>
              <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">
                Delivery address
              </label>
              <textarea
                placeholder="House no., street, landmark…"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full h-20 bg-[#f5f0e8] rounded-xl px-4 py-3 text-[#2a2a1a] text-sm outline-none resize-none focus:outline-none"
                style={{ border: "0.5px solid #e0d8c8" }}
              />
            </div>

            <button
              onClick={handleConfirm}
              disabled={placing}
              className="w-full h-14 bg-[#2d5a27] text-white font-bold rounded-full text-base disabled:opacity-60"
            >
              {placing ? "Placing order…" : "Confirm Order"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Profile / Order Tracking ─────────────────────────────────────────────────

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
    <div className="min-h-screen bg-[#f5f0e8] pb-20" style={{ fontFamily: "Inter, sans-serif" }}>
      <div
        className="sticky top-0 bg-white z-30 px-4 py-4"
        style={{ borderBottom: "0.5px solid #e0d8c8" }}
      >
        <span className="text-lg font-bold text-[#2a2a1a]">My Profile</span>
      </div>

      <div className="px-4 pt-6 space-y-6">
        {/* Avatar row */}
        <div className="flex items-center gap-4">
          <div className="w-16 h-16 rounded-full bg-[#2d5a27] flex items-center justify-center flex-shrink-0">
            <span className="text-white text-xl font-bold">
              {user ? initials(user.full_name) : "?"}
            </span>
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-[#2a2a1a] font-bold text-lg">{user?.full_name ?? "Guest"}</div>
            <div className="text-[#5a5a4a] text-sm">+91 {user?.phone}</div>
          </div>
          <button className="w-10 h-10 flex items-center justify-center">
            <Edit3 size={18} color="#5a5a4a" />
          </button>
        </div>

        {/* Orders */}
        <div>
          <h3 className="text-[#2a2a1a] font-bold text-base mb-3">My Orders</h3>
          {orders.length === 0 ? (
            <div
              className="bg-white rounded-2xl p-8 text-center"
              style={{ border: "0.5px solid #e0d8c8" }}
            >
              <div className="text-4xl mb-3">🧺</div>
              <p className="text-[#5a5a4a] text-sm mb-4">No orders yet</p>
              <button
                onClick={() => navigate("buyer-home")}
                className="h-10 px-6 bg-[#2d5a27] text-white rounded-full text-sm font-semibold"
              >
                Browse local sellers
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {orders.map((o) => (
                <OrderTrackCard key={o.id} order={o} />
              ))}
            </div>
          )}
        </div>

        <button
          onClick={onLogout}
          className="w-full h-12 rounded-full text-[#5a5a4a] font-medium"
          style={{ border: "0.5px solid #e0d8c8" }}
        >
          Sign out
        </button>
      </div>

      <BottomNav active="profile" cartCount={0} navigate={navigate} />
    </div>
  );
}

function OrderTrackCard({ order }: { order: Order }) {
  const showOtp =
    order.status === "READY" || order.status === "OUT_FOR_DELIVERY";

  return (
    <div
      className="bg-white rounded-2xl p-4 space-y-2"
      style={{ border: "0.5px solid #e0d8c8" }}
    >
      <div className="flex items-start justify-between">
        <div>
          <span className="text-[#2a2a1a] font-semibold text-sm">{order.id}</span>
          <div className="text-[#5a5a4a] text-xs mt-0.5">
            {order.seller_name} · {timeAgo(order.created_at)}
          </div>
        </div>
        <span
          className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${STATUS_COLORS[order.status]}`}
        >
          {STATUS_LABELS[order.status]}
        </span>
      </div>
      <div className="text-[#5a5a4a] text-xs">
        {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
      </div>
      <div className="flex items-center justify-between pt-1">
        <span className="text-[#2d5a27] font-bold">₹{order.total_amount}</span>
        {showOtp && order.otp && (
          <div className="flex items-center gap-2 bg-purple-50 rounded-xl px-3 py-1.5" style={{ border: "0.5px solid #d8b4fe" }}>
            <span className="text-xs text-purple-600 font-medium">OTP</span>
            <span className="text-base font-bold text-purple-700 tracking-[0.2em]">
              {order.otp}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Seller Dashboard ─────────────────────────────────────────────────────────

function SellerDashboard({
  user,
  products,
  orders,
  navigate,
  showToast,
  onToggleStock,
  onAddProduct,
  onUpdateOrderStatus,
  onLogout,
}: {
  user: Profile | null;
  products: Product[];
  orders: Order[];
  navigate: (s: Screen) => void;
  showToast: (m: string, t?: "success" | "error") => void;
  onToggleStock: (id: string) => void;
  onAddProduct: (p: Product) => void;
  onUpdateOrderStatus: (id: string, s: OrderStatus) => void;
  onLogout: () => void;
}) {
  const [tab, setTab] = useState<"products" | "orders">("products");
  const [addOpen, setAddOpen] = useState(false);

  const pending = orders.filter((o) =>
    ["PENDING", "ACCEPTED"].includes(o.status)
  ).length;

  return (
    <div className="min-h-screen bg-[#f5f0e8]" style={{ fontFamily: "Inter, sans-serif" }}>
      {/* Header */}
      <div
        className="bg-white px-4 pt-12 pb-4"
        style={{ borderBottom: "0.5px solid #e0d8c8" }}
      >
        <div className="flex items-start justify-between mb-4">
          <div className="flex items-center gap-3">
            <div className="w-14 h-14 rounded-full bg-[#2d5a27] flex items-center justify-center flex-shrink-0">
              <span className="text-white text-lg font-bold">
                {user ? initials(user.full_name) : "?"}
              </span>
            </div>
            <div>
              <div className="text-[#2a2a1a] font-bold text-base">{user?.full_name}</div>
              <div className="text-[#5a5a4a] text-xs">+91 {user?.phone}</div>
              <div className="mt-1.5 inline-flex items-center gap-1.5 bg-green-50 rounded-full px-2.5 py-0.5" style={{ border: "0.5px solid #bbf7d0" }}>
                <div className="w-1.5 h-1.5 bg-[#2d5a27] rounded-full" />
                <span className="text-[#2d5a27] text-xs font-semibold">Active</span>
              </div>
            </div>
          </div>
          <button onClick={onLogout} className="text-[#5a5a4a] text-xs mt-1 px-3 py-1.5 rounded-full" style={{ border: "0.5px solid #e0d8c8" }}>
            Sign out
          </button>
        </div>

        {/* Stats */}
        <div className="flex gap-3">
          <div className="flex-1 bg-[#f5f0e8] rounded-xl p-3" style={{ border: "0.5px solid #e0d8c8" }}>
            <div className="text-2xl font-bold text-[#2d5a27]">{products.length}</div>
            <div className="text-[#5a5a4a] text-xs mt-0.5">Total Products</div>
          </div>
          <div className="flex-1 bg-[#f5f0e8] rounded-xl p-3" style={{ border: "0.5px solid #e0d8c8" }}>
            <div className="text-2xl font-bold text-amber-600">{pending}</div>
            <div className="text-[#5a5a4a] text-xs mt-0.5">Pending Orders</div>
          </div>
        </div>

        {/* Tabs */}
        <div className="flex mt-4 bg-[#f5f0e8] rounded-full p-1" style={{ border: "0.5px solid #e0d8c8" }}>
          {(["products", "orders"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`flex-1 h-9 rounded-full text-sm font-semibold transition-colors ${
                tab === t ? "bg-white text-[#2a2a1a]" : "text-[#5a5a4a]"
              }`}
            >
              {t === "products" ? `Products (${products.length})` : `Orders (${orders.length})`}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 pt-4 pb-8 space-y-3">
        {tab === "products" && (
          <>
            <button
              onClick={() => setAddOpen(true)}
              className="w-full h-12 rounded-xl text-[#2d5a27] font-semibold flex items-center justify-center gap-2 text-sm"
              style={{ border: "1.5px dashed #2d5a27", background: "transparent" }}
            >
              <Plus size={17} />
              Add new product
            </button>
            {products.map((p) => (
              <SellerProductRow key={p.id} product={p} onToggle={() => onToggleStock(p.id)} />
            ))}
          </>
        )}
        {tab === "orders" && (
          <>
            {orders.length === 0 ? (
              <div className="text-center py-14">
                <div className="text-4xl mb-3">📦</div>
                <p className="text-[#5a5a4a] text-sm">No orders yet</p>
              </div>
            ) : (
              orders.map((o) => (
                <SellerOrderCard
                  key={o.id}
                  order={o}
                  onMarkReady={() => {
                    onUpdateOrderStatus(o.id, "READY");
                    showToast("Marked as Ready! Volunteers notified.");
                  }}
                />
              ))
            )}
          </>
        )}
      </div>

      {addOpen && (
        <AddProductSheet
          user={user}
          showToast={showToast}
          onClose={() => setAddOpen(false)}
          onAdd={(p) => {
            onAddProduct(p);
            setAddOpen(false);
            showToast(`${p.name} listed!`);
          }}
        />
      )}
    </div>
  );
}

function SellerProductRow({
  product,
  onToggle,
}: {
  product: Product;
  onToggle: () => void;
}) {
  return (
    <div
      className="bg-white rounded-2xl p-3 flex items-center gap-3"
      style={{ border: "0.5px solid #e0d8c8" }}
    >
      <div className="w-16 h-16 rounded-xl bg-[#e8d5b0] flex-shrink-0 overflow-hidden">
        {product.image_url ? (
          <img src={product.image_url} alt={product.name} className="w-full h-full object-cover" />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-2xl">🛒</div>
        )}
      </div>
      <div className="flex-1 min-w-0">
        <div className="text-[#2a2a1a] font-medium text-sm truncate">{product.name}</div>
        <div className="text-[#5a5a4a] text-xs mt-0.5">{CAT_LABELS[product.category]}</div>
        <div className="text-[#2d5a27] font-bold text-sm mt-0.5">₹{product.price}</div>
      </div>
      <button
        onClick={onToggle}
        className={`flex-shrink-0 h-11 px-4 rounded-full text-xs font-semibold transition-colors ${
          product.is_in_stock
            ? "bg-green-50 text-[#2d5a27]"
            : "bg-red-50 text-red-600"
        }`}
        style={{
          border: product.is_in_stock ? "0.5px solid #bbf7d0" : "0.5px solid #fecaca",
        }}
      >
        {product.is_in_stock ? "In Stock" : "Out of Stock"}
      </button>
    </div>
  );
}

function SellerOrderCard({
  order,
  onMarkReady,
}: {
  order: Order;
  onMarkReady: () => void;
}) {
  return (
    <div
      className="bg-white rounded-2xl p-4 space-y-2"
      style={{ border: "0.5px solid #e0d8c8" }}
    >
      <div className="flex items-start justify-between">
        <div>
          <span className="text-[#2a2a1a] font-semibold text-sm">{order.id}</span>
          <div className="text-[#5a5a4a] text-xs mt-0.5">
            {order.buyer_name} · {timeAgo(order.created_at)}
          </div>
        </div>
        <span
          className={`text-xs font-semibold px-2.5 py-1 rounded-full border ${STATUS_COLORS[order.status]}`}
        >
          {STATUS_LABELS[order.status]}
        </span>
      </div>
      <div className="text-[#5a5a4a] text-xs">
        {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
      </div>
      <div className="flex items-center justify-between pt-1">
        <span className="text-[#2d5a27] font-bold">₹{order.total_amount}</span>
        {order.status === "ACCEPTED" && (
          <button
            onClick={onMarkReady}
            className="h-10 px-4 bg-purple-600 text-white rounded-full text-xs font-semibold"
          >
            Mark as Ready
          </button>
        )}
      </div>
    </div>
  );
}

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
  const [cat, setCat] = useState<ProductCategory>("FARM_FRESH");
  const [desc, setDesc] = useState("");
  const [inStock, setInStock] = useState(true);
  const [saving, setSaving] = useState(false);

  const cats: ProductCategory[] = [
    "FARM_FRESH", "PALAHARANGAL", "LOCAL_KADA", "HANDCRAFTED",
  ];

  const handleSave = () => {
    if (!name.trim()) { showToast("Enter product name", "error"); return; }
    if (!price || isNaN(Number(price)) || Number(price) <= 0) {
      showToast("Enter valid price", "error");
      return;
    }
    setSaving(true);
    setTimeout(() => {
      const p: Product = {
        id: `p-${Date.now()}`,
        seller_id: user?.id ?? "seller-1",
        seller_name: user?.full_name ?? "Seller",
        name: name.trim(),
        description: desc.trim() || undefined,
        price: Number(price),
        category: cat,
        is_in_stock: inStock,
        latitude: user?.latitude ?? DEMO_LAT,
        longitude: user?.longitude ?? DEMO_LNG,
      };
      setSaving(false);
      onAdd(p);
    }, 600);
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
          {/* Image placeholder */}
          <div
            className="w-full h-32 bg-[#f5f0e8] rounded-2xl flex flex-col items-center justify-center gap-2"
            style={{ border: "1.5px dashed #e0d8c8" }}
          >
            <Camera size={22} color="#5a5a4a" />
            <span className="text-[#5a5a4a] text-sm">Add photo</span>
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
            <label className="text-[#2a2a1a] text-sm font-semibold block mb-2">Category</label>
            <div className="flex flex-wrap gap-2">
              {cats.map((c) => (
                <button
                  key={c}
                  onClick={() => setCat(c)}
                  className={`h-9 px-3 rounded-full text-xs font-semibold transition-colors ${
                    cat === c ? "bg-[#2d5a27] text-white" : "bg-white text-[#2d5a27]"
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
              className={`relative w-14 h-8 rounded-full transition-colors ${
                inStock ? "bg-[#2d5a27]" : "bg-[#c8c4b8]"
              }`}
            >
              <div
                className={`absolute top-1 w-6 h-6 bg-white rounded-full shadow transition-transform ${
                  inStock ? "translate-x-7" : "translate-x-1"
                }`}
              />
            </button>
          </div>

          <button
            onClick={handleSave}
            disabled={saving}
            className="w-full h-14 bg-[#2d5a27] text-white font-bold rounded-full text-base disabled:opacity-60"
          >
            {saving ? "Listing…" : "List Product"}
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
}: {
  user: Profile | null;
  readyOrders: Order[];
  showToast: (m: string, t?: "success" | "error") => void;
  onAccept: (id: string) => void;
  onComplete: (id: string) => void;
  onLogout: () => void;
}) {
  const [active, setActive] = useState(false);
  const [delivery, setDelivery] = useState<Order | null>(null);
  const [resetKey, setResetKey] = useState(0);
  const [otpErr, setOtpErr] = useState(false);
  const [celebrated, setCelebrated] = useState(false);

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
      onComplete(delivery.id);
      setCelebrated(true);
      setTimeout(() => {
        setCelebrated(false);
        setDelivery(null);
      }, 3500);
    } else {
      setOtpErr(true);
      setResetKey((k) => k + 1);
      showToast("Wrong OTP. Try again.", "error");
      setTimeout(() => setOtpErr(false), 1500);
    }
  };

  // Celebration screen
  if (celebrated) {
    return (
      <div
        className="min-h-screen bg-[#f5f0e8] flex flex-col items-center justify-center px-6 text-center"
        style={{ fontFamily: "Inter, sans-serif" }}
      >
        <div className="text-7xl mb-6" style={{ animation: "bounce 1s infinite" }}>🎉</div>
        <h2 className="text-2xl font-bold text-[#2d5a27] mb-2">Delivery Complete!</h2>
        <p className="text-[#5a5a4a] text-base">
          Thank you for helping your community, {user?.full_name?.split(" ")[0]}!
        </p>
      </div>
    );
  }

  // Active delivery view
  if (delivery) {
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
    <div className="min-h-screen bg-[#f5f0e8]" style={{ fontFamily: "Inter, sans-serif" }}>
      {/* Header */}
      <div
        className="bg-white px-4 pt-12 pb-4 flex items-center justify-between"
        style={{ borderBottom: "0.5px solid #e0d8c8" }}
      >
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-full bg-[#1a4a8a] flex items-center justify-center flex-shrink-0">
            <span className="text-white font-bold">
              {user ? initials(user.full_name) : "?"}
            </span>
          </div>
          <div>
            <div className="text-[#2a2a1a] font-bold text-base">{user?.full_name}</div>
            <div className="text-[#5a5a4a] text-xs">Delivery Volunteer</div>
          </div>
        </div>
        <button
          onClick={onLogout}
          className="text-xs text-[#5a5a4a] px-3 py-1.5 rounded-full"
          style={{ border: "0.5px solid #e0d8c8" }}
        >
          Sign out
        </button>
      </div>

      <div className="px-4 pt-5 space-y-5">
        {/* Active toggle */}
        <button
          onClick={toggleActive}
          className={`w-full h-14 rounded-full font-bold text-base flex items-center justify-center gap-3 transition-all ${
            active
              ? "bg-[#2d5a27] text-white"
              : "bg-white text-[#5a5a4a]"
          }`}
          style={{
            border: active ? "none" : "0.5px solid #e0d8c8",
          }}
        >
          <span>{active ? "🟢" : "🔴"}</span>
          <span>
            {active ? "Active — Accepting deliveries" : "Offline — Tap to go active"}
          </span>
        </button>

        {!active ? (
          // Offline state
          <div className="flex flex-col items-center py-10 text-center">
            {/* Scooter illustration */}
            <svg
              viewBox="0 0 220 150"
              className="w-52 h-auto mb-6"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <ellipse cx="110" cy="138" rx="80" ry="8" fill="#e0d8c8" />
              {/* Body */}
              <rect x="70" y="68" width="80" height="42" rx="12" fill="#c47c1a" />
              {/* Windshield */}
              <rect x="120" y="52" width="28" height="26" rx="6" fill="#e8d5b0" />
              {/* Handle bars */}
              <rect x="118" y="50" width="8" height="14" rx="3" fill="#5a5a4a" />
              <rect x="138" y="50" width="8" height="10" rx="3" fill="#5a5a4a" />
              {/* Seat */}
              <rect x="68" y="62" width="50" height="12" rx="6" fill="#2d5a27" />
              {/* Front fork */}
              <rect x="148" y="78" width="8" height="26" rx="3" fill="#5a5a4a" />
              {/* Rear strut */}
              <rect x="60" y="82" width="6" height="22" rx="3" fill="#5a5a4a" />
              {/* Wheels */}
              <circle cx="75" cy="114" r="18" fill="#2a2a1a" />
              <circle cx="75" cy="114" r="10" fill="#5a5a4a" />
              <circle cx="75" cy="114" r="4" fill="#c8c4b8" />
              <circle cx="148" cy="114" r="18" fill="#2a2a1a" />
              <circle cx="148" cy="114" r="10" fill="#5a5a4a" />
              <circle cx="148" cy="114" r="4" fill="#c8c4b8" />
              {/* Rider silhouette */}
              <circle cx="98" cy="48" r="12" fill="#5a5a4a" />
              <rect x="88" y="58" width="20" height="18" rx="5" fill="#5a5a4a" />
            </svg>
            <p className="text-[#2a2a1a] font-semibold text-base">
              {"You're offline"}
            </p>
            <p className="text-[#5a5a4a] text-sm mt-1">
              Go active to see nearby delivery requests
            </p>
          </div>
        ) : readyOrders.length === 0 ? (
          <div className="text-center py-14">
            <div className="text-4xl mb-3">🛵</div>
            <p className="text-[#2a2a1a] font-semibold">No orders nearby</p>
            <p className="text-[#5a5a4a] text-sm mt-1">
              {"We'll notify you when there's a pickup"}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            <p className="text-[#5a5a4a] text-sm font-semibold">
              {readyOrders.length} order{readyOrders.length !== 1 ? "s" : ""} ready for pickup
            </p>
            {readyOrders.map((order) => (
              <div
                key={order.id}
                className="bg-white rounded-2xl p-4 space-y-2"
                style={{ border: "0.5px solid #e0d8c8" }}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-[#2a2a1a] font-semibold text-sm">{order.id}</span>
                    <div className="text-[#5a5a4a] text-xs mt-0.5">
                      From: {order.seller_name}
                    </div>
                  </div>
                  <span
                    className="text-xs font-bold px-2.5 py-1 rounded-full bg-purple-50 text-purple-700"
                    style={{ border: "0.5px solid #d8b4fe" }}
                  >
                    READY FOR PICKUP
                  </span>
                </div>
                <div className="text-[#5a5a4a] text-xs">
                  {order.items.map((i) => `${i.product_name} ×${i.quantity}`).join(", ")}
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
                    onClick={() => handleAccept(order)}
                    className="h-10 px-5 bg-[#1a4a8a] text-white rounded-full text-sm font-semibold"
                  >
                    Accept Delivery
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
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
  const [orders, setOrders] = useState<Order[]>([]);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [lang, setLang] = useState<"en" | "ml">("en");
  const [clearModal, setClearModal] = useState<Product | null>(null);

  const showToast = useCallback(
    (message: string, type: "success" | "error" = "success") => {
      const id = Math.random().toString(36).slice(2);
      setToasts((p) => [...p, { id, message, type }]);
      setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 3000);
    },
    []
  );

  const navigate = useCallback((s: Screen) => setScreen(s), []);

  // Listen for auth state changes and sync user profile
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (firebaseUser) {
        try {
          const profileDoc = await getDoc(doc(db, "profiles", firebaseUser.uid));
          if (profileDoc.exists()) {
            const profile = profileDoc.data() as Profile;
            setUser(profile);
            if (profile.role === "BUYER") setScreen("buyer-home");
            else if (profile.role === "SELLER") setScreen("seller-dashboard");
            else if (profile.role === "VOLUNTEER") setScreen("volunteer-dashboard");
          } else {
            // User exists but has no profile document yet, route to registration
            setUser({
              id: firebaseUser.uid,
              phone: firebaseUser.phoneNumber || "",
              full_name: "",
              role: "BUYER", // default temporary role
              latitude: DEMO_LAT,
              longitude: DEMO_LNG,
            });
            setScreen("register");
          }
        } catch (err) {
          console.error("Error loading user profile:", err);
          showToast("Error loading user profile", "error");
        }
      } else {
        setUser(null);
        setScreen("login");
      }
    });
    return () => unsubscribe();
  }, [showToast]);

  // Sync products in real-time
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "products"), async (snapshot) => {
      const list: Product[] = [];
      snapshot.forEach((d) => {
        list.push({ id: d.id, ...d.data() } as Product);
      });

      // Auto-seed default products if database is empty
      if (list.length === 0) {
        try {
          for (const p of INIT_PRODUCTS) {
            await addDoc(collection(db, "products"), p);
          }
        } catch (err) {
          console.error("Error auto-seeding products:", err);
        }
      } else {
        setProducts(list);
      }
    }, (err) => {
      console.error("Error syncing products:", err);
    });
    return () => unsubscribe();
  }, []);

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

  // Persist cart
  useEffect(() => {
    try {
      const saved = localStorage.getItem("kavala-cart");
      if (saved) setCart(JSON.parse(saved));
    } catch {}
  }, []);
  useEffect(() => {
    localStorage.setItem("kavala-cart", JSON.stringify(cart));
  }, [cart]);

  const handleLogin = useCallback(
    async (profile: Profile) => {
      const fUser = auth.currentUser;
      if (!fUser) {
        showToast("No active session found", "error");
        return;
      }
      const completeProfile: Profile = {
        ...profile,
        id: fUser.uid,
        phone: fUser.phoneNumber || profile.phone,
      };
      try {
        await setDoc(doc(db, "profiles", fUser.uid), completeProfile);
        setUser(completeProfile);
        showToast(`Welcome to kavala, ${completeProfile.full_name.split(" ")[0]}!`, "success");
        if (completeProfile.role === "BUYER") navigate("buyer-home");
        else if (completeProfile.role === "SELLER") navigate("seller-dashboard");
        else navigate("volunteer-dashboard");
      } catch (err: any) {
        console.error("Error creating profile:", err);
        showToast("Failed to create profile: " + err.message, "error");
      }
    },
    [navigate, showToast]
  );

  const handleLogout = useCallback(async () => {
    try {
      await signOut(auth);
      setCart([]);
      showToast("Logged out successfully", "success");
    } catch (err: any) {
      showToast("Logout failed: " + err.message, "error");
    }
  }, [showToast]);

  const addToCart = useCallback(
    (product: Product) => {
      if (!product.is_in_stock) return;
      if (cart.length > 0 && cart[0].sellerId !== product.seller_id) {
        setClearModal(product);
        return;
      }
      setCart((prev) => {
        const existing = prev.find((i) => i.productId === product.id);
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
    async (address: string) => {
      if (!user || cart.length === 0) return;
      const otp = String(Math.floor(1000 + Math.random() * 9000));
      const id = `ORD-${otp}`;
      const order: Order = {
        id,
        buyer_id: user.id,
        seller_id: cart[0].sellerId,
        seller_name: cart[0].sellerName,
        buyer_name: user.full_name,
        status: "PENDING",
        total_amount: cart.reduce((s, i) => s + i.unitPrice * i.quantity, 0),
        delivery_address: address,
        otp,
        created_at: new Date().toISOString(),
        items: cart.map((i) => ({
          product_name: i.productName,
          quantity: i.quantity,
          unit_price: i.unitPrice,
        })),
      };
      try {
        await setDoc(doc(db, "orders", id), order);
        setCart([]);
        showToast(`Order ${id} placed!`);
        navigate("profile");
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
      className="min-h-screen bg-[#f5f0e8] mx-auto"
      style={{ maxWidth: 430, fontFamily: "Inter, sans-serif" }}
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

      {screen === "login" && (
        <LoginScreen onLogin={handleLogin} navigate={navigate} showToast={showToast} />
      )}
      {screen === "register" && (
        <RegisterScreen onRegister={handleLogin} navigate={navigate} showToast={showToast} />
      )}
      {screen === "buyer-home" && (
        <BuyerHome
          {...sharedProps}
          products={products}
          cartCount={cartCount}
          addToCart={addToCart}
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
              await updateDoc(doc(db, "orders", id), { status: s });
              showToast(`Order status updated to ${s}!`, "success");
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
              showToast("Order delivery completed!", "success");
            } catch (err: any) {
              showToast("Failed to complete delivery: " + err.message, "error");
            }
          }}
          onLogout={handleLogout}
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
      <div className="fixed bottom-20 inset-x-0 flex flex-col items-center gap-2 z-[60] pointer-events-none px-6">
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
