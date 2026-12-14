// app/admin/_theme.ts
// ─────────────────────────────────────────────────────────────────────────────
// PlayOn Admin — single source of truth for the admin panel's look.
// Naya screen banao to colors yahan se lo, hardcode mat karo:
//
//   import { T } from "./_theme";
//   backgroundColor: T.color.card, borderRadius: T.radius.lg
//
// Palette: Tailwind-based. Brand = teal, dark navy chrome, neutral greys,
// 4 semantic colors (success / warning / danger / info) + 2 accents.
// ─────────────────────────────────────────────────────────────────────────────

export const T = {
  color: {
    // ── Brand ──
    brand: "#0EA5A4",
    brandDark: "#0F766E",
    brandSoft: "#CCFBF1",
    brandFaint: "#F0FDFA",

    // ── Chrome (headers, drawer) ──
    chrome: "#0A0F1E",
    chrome2: "#111A2E",
    chromeBorder: "#1F2937",

    // ── Surfaces ──
    bg: "#F4F6FA", // page background — har screen par yahi
    card: "#FFFFFF",
    cardAlt: "#F9FAFB", // list rows, inputs
    divider: "#F3F4F6",
    border: "#E5E7EB",
    borderStrong: "#D1D5DB",

    // ── Text ──
    text: "#111827",
    textSoft: "#374151",
    textMuted: "#6B7280",
    textFaint: "#9CA3AF",
    onDark: "#FFFFFF",
    onDarkMuted: "#9CA3AF",

    // ── Semantic ──
    success: "#16A34A",
    successStrong: "#15803D",
    successBright: "#22C55E",
    successBg: "#DCFCE7",
    successFaint: "#F0FDF4",
    successBorder: "#BBF7D0",

    warning: "#D97706",
    warningStrong: "#B45309",
    warningBright: "#F59E0B",
    warningBg: "#FEF3C7",
    warningFaint: "#FFFBEB",
    warningBorder: "#FDE68A",

    danger: "#DC2626",
    dangerStrong: "#B91C1C",
    dangerBright: "#EF4444",
    dangerBg: "#FEE2E2",
    dangerFaint: "#FEF2F2",
    dangerBorder: "#FECACA",

    info: "#2563EB",
    infoStrong: "#1D4ED8",
    infoBright: "#3B82F6",
    infoBg: "#DBEAFE",
    infoFaint: "#EFF6FF",
    infoBorder: "#BFDBFE",

    // ── Accents (charts, category icons) ──
    indigo: "#6366F1",
    indigoBg: "#EEF2FF",
    violet: "#7C3AED",
    violetBg: "#EDE9FE",
    pink: "#EC4899",
    pinkBg: "#FCE7F3",

    // ── Third-party brand colors — inko kabhi change na karo ──
    whatsapp: "#25D366",
    instagram: "#C13584",
  },

  /** Chart series order — har chart me yahi sequence use karo */
  chart: ["#0EA5A4", "#2563EB", "#F59E0B", "#7C3AED", "#EC4899", "#16A34A"],

  radius: {
    xs: 8,
    sm: 10,
    md: 12,
    lg: 16, // default card
    xl: 20, // big / hero card
    pill: 999,
  },

  space: { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 },

  /** Font sizes + weights — screen title se caption tak */
  type: {
    h1: { fontSize: 20, fontWeight: "800" as const },
    h2: { fontSize: 17, fontWeight: "800" as const },
    h3: { fontSize: 15, fontWeight: "700" as const },
    body: { fontSize: 14, fontWeight: "500" as const },
    bodyStrong: { fontSize: 14, fontWeight: "700" as const },
    small: { fontSize: 12.5, fontWeight: "500" as const },
    caption: { fontSize: 11, fontWeight: "600" as const },
    overline: {
      fontSize: 10,
      fontWeight: "800" as const,
      letterSpacing: 0.5,
      textTransform: "uppercase" as const,
    },
  },

  shadow: {
    card: {
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.04,
      shadowRadius: 8,
      elevation: 2,
    },
    raised: {
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.06,
      shadowRadius: 10,
      elevation: 3,
    },
    header: {
      shadowColor: "#000",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.12,
      shadowRadius: 8,
      elevation: 4,
    },
  },

  /** Bottom nav ki height — ScrollView ke paddingBottom me use karo */
  navBarHeight: 76,
} as const;

/** Status pill ke rang — booking / payout / request sab ek jaise dikhein. */
export const STATUS_TONE = {
  success: { bg: T.color.successBg, fg: T.color.successStrong },
  warning: { bg: T.color.warningBg, fg: T.color.warningStrong },
  danger: { bg: T.color.dangerBg, fg: T.color.dangerStrong },
  info: { bg: T.color.infoBg, fg: T.color.infoStrong },
  neutral: { bg: T.color.divider, fg: T.color.textSoft },
} as const;

export type StatusTone = keyof typeof STATUS_TONE;

/** Common status strings ko tone me badalta hai. */
export function toneFor(status?: string): StatusTone {
  const s = (status || "").toLowerCase();
  if (["confirmed", "approved", "active", "paid", "verified", "success", "settled", "resolved"].includes(s))
    return "success";
  if (["pending", "processing", "requested", "review", "hold", "partial"].includes(s)) return "warning";
  if (["cancelled", "canceled", "rejected", "failed", "blocked", "expired"].includes(s)) return "danger";
  if (["completed", "closed", "done"].includes(s)) return "neutral";
  return "info";
}

export default T;
