// app/admin/_screens.ts
// ─────────────────────────────────────────────────────────────────────────────
// ONE place that knows every admin screen.
// Drawer, Admin Home search, and all hub screens read from here.
// Naya screen banane ke baad sirf yahan ek entry add karo — drawer, search
// aur hub screen me automatic aa jayega.
// ─────────────────────────────────────────────────────────────────────────────

export type AdminGroupId =
  | "home"
  | "venues"
  | "banking"
  | "people"
  | "league"
  | "growth"
  | "insights"
  | "system";

export type AdminScreen = {
  /** Clean human label shown everywhere */
  label: string;
  /** Short one-line explanation (shown in hub + search results) */
  desc: string;
  /** expo-router path */
  route: string;
  /** Ionicons name */
  icon: string;
  group: AdminGroupId;
  /** Extra search words (hinglish/hindi/old names) */
  keywords?: string[];
};

export type AdminGroup = {
  id: AdminGroupId;
  title: string;
  desc: string;
  icon: string;
  color: string;
  bg: string;
  /** Hub screen route, undefined for "home" */
  route?: string;
};

import { T } from "./_theme";

// ─── Groups (the hub screens) ────────────────────────────────────────────────
export const ADMIN_GROUPS: AdminGroup[] = [
  {
    id: "venues",
    title: "Venues & Listings",
    desc: "Turf, gym, snooker, ball machine add aur manage",
    icon: "business-outline",
    color: T.color.indigo,
    bg: T.color.indigoBg,
    route: "/admin/venues",
  },
  {
    id: "banking",
    title: "Banking & Payouts",
    desc: "Payout, settlement, bank verification, PCoin",
    icon: "card-outline",
    color: T.color.success,
    bg: T.color.successBg,
    route: "/admin/banking",
  },
  {
    id: "people",
    title: "Users & Owners",
    desc: "Owner, user monitor, home control, player search",
    icon: "people-outline",
    color: T.color.info,
    bg: T.color.infoBg,
    route: "/admin/people",
  },
  {
    id: "insights",
    title: "Bookings & Insights",
    desc: "Booking list, analytics, rules, area analysis",
    icon: "analytics-outline",
    color: T.color.warning,
    bg: T.color.warningBg,
    route: "/admin/insights",
  },
  {
    id: "growth",
    title: "Marketing & Growth",
    desc: "Banner, promo code, offer, referral, notification",
    icon: "megaphone-outline",
    color: T.color.violet,
    bg: T.color.violetBg,
    route: "/admin/growth",
  },
  {
    id: "league",
    title: "League & APL",
    desc: "APL registration, settings, league owner, players",
    icon: "trophy-outline",
    color: T.color.pink,
    bg: T.color.pinkBg,
    route: "/admin/league",
  },
  {
    id: "system",
    title: "Settings & Support",
    desc: "Admin settings aur support tickets",
    icon: "settings-outline",
    color: T.color.brand,
    bg: T.color.brandSoft,
    route: "/admin/system",
  },
];

export const GROUP_BY_ID: Record<AdminGroupId, AdminGroup | undefined> =
  ADMIN_GROUPS.reduce((acc, g) => {
    acc[g.id] = g;
    return acc;
  }, {} as Record<AdminGroupId, AdminGroup | undefined>);

// ─── Every admin screen ──────────────────────────────────────────────────────
export const ADMIN_SCREENS: AdminScreen[] = [
  // ── Home ──
  {
    label: "Dashboard",
    desc: "Turf, booking, revenue ka overview",
    route: "/admin",
    icon: "grid-outline",
    group: "home",
    keywords: ["home", "dashboard", "overview", "ghar", "main"],
  },

  // ── Venues & Listings ──
  {
    label: "All Turfs",
    desc: "Saare turf dekho aur edit karo",
    route: "/admin/turfs",
    icon: "business-outline",
    group: "venues",
    keywords: ["turf", "ground", "venue", "maidan", "list", "manage"],
  },
  {
    label: "Turf Requests",
    desc: "Owner ki नई turf request approve / reject",
    route: "/admin/turf-requests",
    icon: "mail-unread-outline",
    group: "venues",
    keywords: ["request", "approve", "pending", "naya turf", "new turf"],
  },
  {
    label: "Add Turf (Full)",
    desc: "Poora turf form — slots, pricing, photos",
    route: "/admin/add-turf",
    icon: "add-circle-outline",
    group: "venues",
    keywords: ["add turf", "naya", "new", "create", "turf dalna", "sport venue"],
  },
  {
    label: "Quick Add Listing",
    desc: "Call-to-book venue jaldi se add karo",
    route: "/admin/add-listing",
    icon: "flash-outline",
    group: "venues",
    keywords: ["quick", "fast", "call to book", "listing", "jaldi", "add venue"],
  },
  {
    label: "Add Snooker Club",
    desc: "Snooker / pool club add karo",
    route: "/admin/add-snooker",
    icon: "ellipse-outline",
    group: "venues",
    keywords: ["snooker", "pool", "billiards", "club", "hunter"],
  },
  {
    label: "Add Gym",
    desc: "Gym aur membership plans add karo",
    route: "/admin/Add-gym",
    icon: "barbell-outline",
    group: "venues",
    keywords: ["gym", "fitness", "membership", "jim"],
  },
  {
    label: "Add Ball Machine",
    desc: "Cricket ball machine venue add karo",
    route: "/admin/add-ballmachine",
    icon: "baseball-outline",
    group: "venues",
    keywords: ["ball machine", "bowling machine", "cricket", "net practice"],
  },
  {
    label: "Cities",
    desc: "City add karo aur on/off karo",
    route: "/admin/cities",
    icon: "map-outline",
    group: "venues",
    keywords: ["city", "shahar", "location", "area", "india"],
  },

  // ── Banking & Payouts ──
  {
    label: "Owner Payouts",
    desc: "Owner ko paisa bhejna aur record",
    route: "/admin/admin payout",
    icon: "cash-outline",
    group: "banking",
    keywords: ["payout", "payment", "paisa", "owner payment", "transfer", "bhugtan"],
  },
  {
    label: "Settlements",
    desc: "Owner settlement calculate aur close karo",
    route: "/admin/Adminsettlementscreen",
    icon: "calculator-outline",
    group: "banking",
    keywords: ["settlement", "hisab", "hisaab", "due", "balance", "close"],
  },
  {
    label: "Settlements (New)",
    desc: "Naya settlement screen",
    route: "/admin/Adminsettlementsscreen-new",
    icon: "albums-outline",
    group: "banking",
    keywords: ["settlement new", "naya settlement", "v2"],
  },
  {
    label: "Bank Verification",
    desc: "Owner ke bank account verify karo",
    route: "/admin/admin-bank-verification",
    icon: "shield-checkmark-outline",
    group: "banking",
    keywords: ["bank", "verify", "verification", "kyc", "account check"],
  },
  {
    label: "Owner Bank Details",
    desc: "Owner ke online banking details dekho",
    route: "/admin/admin-owner-details-banking-online",
    icon: "card-outline",
    group: "banking",
    keywords: ["bank details", "ifsc", "account number", "upi", "owner bank", "banking"],
  },
  {
    label: "PCoin Settings",
    desc: "PCoin earn / redeem rules set karo",
    route: "/admin/p-coin",
    icon: "wallet-outline",
    group: "banking",
    keywords: ["pcoin", "coin", "wallet", "points", "reward", "cashback"],
  },

  // ── Users & Owners ──
  {
    label: "Owners",
    desc: "Turf owners ki list aur details",
    route: "/admin/owners",
    icon: "people-outline",
    group: "people",
    keywords: ["owner", "malik", "partner", "turf owner"],
  },
  {
    label: "Users",
    desc: "App users monitor karo",
    route: "/admin/user-monitor",
    icon: "eye-outline",
    group: "people",
    keywords: ["user", "customer", "monitor", "grahak", "app user"],
  },
  {
    label: "User Home Control",
    desc: "User ke home screen ka layout control",
    route: "/admin/user-home-control",
    icon: "apps-outline",
    group: "people",
    keywords: ["home control", "home screen", "layout", "section", "order", "arrange"],
  },
  {
    label: "Player Search",
    desc: "Player profile search aur edit",
    route: "/admin/player-profile/{uid}",
    icon: "person-circle-outline",
    group: "people",
    keywords: ["player", "khiladi", "profile", "search player"],
  },
  {
    label: "Share Link Settings",
    desc: "User share / invite link manage karo",
    route: "/admin/admin-link",
    icon: "link-outline",
    group: "people",
    keywords: ["link", "share", "invite", "deep link", "url"],
  },

  // ── League & APL ──
  {
    label: "APL Registrations",
    desc: "Amravati Premier League ki registrations",
    route: "/admin/apl-registrations",
    icon: "clipboard-outline",
    group: "league",
    keywords: ["apl", "registration", "team", "amravati premier league", "sponsor"],
  },
  {
    label: "APL Settings",
    desc: "APL ke rules aur settings",
    route: "/admin/apl-settings",
    icon: "trophy-outline",
    group: "league",
    keywords: ["apl", "settings", "league setting", "tournament"],
  },
  {
    label: "All Leagues",
    desc: "Every league: status, organiser, delete",
    route: "/admin/leagues",
    icon: "trophy-outline",
    group: "league",
    keywords: ["league", "leagues", "tournament", "delete league", "organiser"],
  },
  {
    label: "Create League Owner",
    desc: "Naya league owner account banao",
    route: "/admin/create-league-owner",
    icon: "person-add-outline",
    group: "league",
    keywords: ["league owner", "create", "naya owner", "organiser"],
  },
  {
    label: "Import Player",
    desc: "Player bulk import karo league me",
    route: "/admin/import-player",
    icon: "cloud-download-outline",
    group: "league",
    keywords: ["import", "bulk", "player add", "upload player"],
  },
  {
    label: "League Profile Update",
    desc: "League user ki profile update karo",
    route: "/admin/league-users-profile-update",
    icon: "person-outline",
    group: "league",
    keywords: ["league profile", "update", "edit player", "league user"],
  },

  // ── Marketing & Growth ──
  {
    label: "Banners",
    desc: "Home screen ke banner manage karo",
    route: "/admin/banners",
    icon: "image-outline",
    group: "growth",
    keywords: ["banner", "poster", "image", "slider", "ad", "promo image"],
  },
  {
    label: "Promo Codes",
    desc: "Discount / promo code banao",
    route: "/admin/promo-code-admin",
    icon: "pricetag-outline",
    group: "growth",
    keywords: ["promo", "coupon", "code", "discount", "offer code"],
  },
  {
    label: "Offers",
    desc: "Turf offers aur deals set karo",
    route: "/admin/offers-admin",
    icon: "gift-outline",
    group: "growth",
    keywords: ["offer", "deal", "discount", "sale"],
  },
  {
    label: "Referrals",
    desc: "Refer & earn program manage karo",
    route: "/admin/refferl-admin_user",
    icon: "share-social-outline",
    group: "growth",
    keywords: ["referral", "refer", "invite", "earn", "reference"],
  },
  {
    label: "Notification Center",
    desc: "Push notification bhejo users ko",
    route: "/admin/notification-center",
    icon: "notifications-outline",
    group: "growth",
    keywords: ["notification", "push", "send", "message", "broadcast", "alert"],
  },
  {
    label: "Notification Inbox",
    desc: "Admin ke apne notifications",
    route: "/admin/adminnotification",
    icon: "notifications-circle-outline",
    group: "growth",
    keywords: ["notification inbox", "alerts", "admin notification"],
  },

  // ── Bookings & Insights ──
  {
    label: "Bookings",
    desc: "Saari bookings dekho aur manage karo",
    route: "/admin/bookings",
    icon: "calendar-outline",
    group: "insights",
    keywords: ["booking", "order", "slot", "reservation"],
  },
  {
    label: "Booking Analytics",
    desc: "Booking trends aur numbers",
    route: "/admin/booking-analytics",
    icon: "analytics-outline",
    group: "insights",
    keywords: ["analytics", "report", "graph", "chart", "trend", "data"],
  },
  {
    label: "Booking Rules",
    desc: "Cancel, advance, slot rules set karo",
    route: "/admin/booking-rules",
    icon: "options-outline",
    group: "insights",
    keywords: ["rules", "rule", "policy", "cancellation", "advance"],
  },
  {
    label: "Area Analysis",
    desc: "Kis area me kitni demand hai",
    route: "/admin/area-analysis",
    icon: "location-outline",
    group: "insights",
    keywords: ["area", "location", "demand", "heatmap", "ilaka", "filter"],
  },

  // ── Settings & Support ──
  {
    label: "Settings",
    desc: "Admin profile aur app settings",
    route: "/admin/settings",
    icon: "settings-outline",
    group: "system",
    keywords: ["settings", "setting", "config", "profile", "account"],
  },
  {
    label: "Support Tickets",
    desc: "User aur owner ke support tickets solve karo",
    route: "/admin/support-solve",
    icon: "chatbubbles-outline",
    group: "system",
    keywords: ["support", "ticket", "help", "complaint", "shikayat", "query"],
  },
];

// ─── Search ──────────────────────────────────────────────────────────────────
/** Simple fuzzy-ish search over label + desc + keywords + route. */
export function searchAdminScreens(raw: string): AdminScreen[] {
  const q = raw.trim().toLowerCase();
  if (!q) return [];

  const terms = q.split(/\s+/).filter(Boolean);

  const scored = ADMIN_SCREENS.map((sc) => {
    const label = sc.label.toLowerCase();
    const hay = [
      label,
      sc.desc.toLowerCase(),
      sc.route.toLowerCase(),
      ...(sc.keywords ?? []).map((k) => k.toLowerCase()),
    ].join(" ");

    let score = 0;
    for (const t of terms) {
      if (!hay.includes(t)) return { sc, score: -1 }; // every term must match
      if (label.startsWith(t)) score += 100;
      else if (label.includes(t)) score += 60;
      else if ((sc.keywords ?? []).some((k) => k.toLowerCase().startsWith(t))) score += 40;
      else score += 15;
    }
    return { sc, score };
  });

  return scored
    .filter((r) => r.score >= 0)
    .sort((a, b) => b.score - a.score)
    .map((r) => r.sc);
}

/** Screens of one group, in registry order. */
export function screensOfGroup(group: AdminGroupId): AdminScreen[] {
  return ADMIN_SCREENS.filter((s) => s.group === group);
}
