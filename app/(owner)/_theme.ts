// app/(owner)/_theme.ts
// ─────────────────────────────────────────────────────────────────────────────
// One palette for every owner screen, in light and dark.
//
// Today only index.tsx and _layout.tsx know about dark mode; the other screens
// freeze their colours into StyleSheet.create at import time, so they cannot
// change at runtime. The way across is to have each screen build its styles
// from `c` inside the component (useMemo) instead of at module level.
//
// The mode is stored under "owner_theme" and can be:
//   "system"  follow the phone's own light/dark setting  (the default)
//   "light"   always light
//   "dark"    always dark
// Changing it emits "owner_theme_changed" so every mounted screen updates at
// once, without a reload.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useState } from "react";
import { DeviceEventEmitter, useColorScheme } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";

export const THEME_KEY = "owner_theme";
export const THEME_EVENT = "owner_theme_changed";

export type OwnerMode = "system" | "light" | "dark";

export type OwnerColors = {
  BRAND: string; ON_BRAND: string;
  PAGE: string; CARD: string; SOFT: string; LINE: string;
  INK: string; SLATE: string; MUTE: string; FAINT: string;
  GREEN: string; GREEN_D: string; GREEN_L: string; GREEN_M: string;
  PURPLE: string; PURPLE_D: string; PURPLE_L: string; PURPLE_M: string;
  AMBER: string; AMBER_D: string; AMBER_L: string; AMBER_M: string;
  RED: string; RED_D: string; RED_L: string;
  BLUE: string; BLUE_M: string;
};

export const LIGHT: OwnerColors = {
  BRAND: "#15803D", ON_BRAND: "#DCFCE7",
  PAGE: "#F1F4F7", CARD: "#FFFFFF", SOFT: "#F5F7FA", LINE: "#E8ECF1",
  INK: "#0F172A", SLATE: "#475569", MUTE: "#64748B", FAINT: "#94A3B8",
  GREEN: "#22C55E", GREEN_D: "#15803D", GREEN_L: "#F0FDF4", GREEN_M: "#DCFCE7",
  PURPLE: "#6D28D9", PURPLE_D: "#4C1D95", PURPLE_L: "#F5F3FF", PURPLE_M: "#EDE9FE",
  AMBER: "#B45309", AMBER_D: "#92400E", AMBER_L: "#FFFBEB", AMBER_M: "#FEF3C7",
  RED: "#DC2626", RED_D: "#991B1B", RED_L: "#FEF2F2",
  BLUE: "#0369A1", BLUE_M: "#E0F2FE",
};

// Tints are translucent so they sit on whatever surface they land on, and the
// "deep" shades flip to light ones — #92400E on a dark card is unreadable.
export const DARK: OwnerColors = {
  BRAND: "#0E5F2C", ON_BRAND: "#DCFCE7",
  PAGE: "#0D1117", CARD: "#161B22", SOFT: "#1C2333", LINE: "rgba(255,255,255,0.08)",
  INK: "#F0F6FC", SLATE: "#C9D1D9", MUTE: "#8B949E", FAINT: "#6E7681",
  GREEN: "#3FB950", GREEN_D: "#3FB950", GREEN_L: "rgba(63,185,80,0.10)", GREEN_M: "rgba(63,185,80,0.18)",
  PURPLE: "#A78BFA", PURPLE_D: "#C4B5FD", PURPLE_L: "rgba(167,139,250,0.10)", PURPLE_M: "rgba(167,139,250,0.18)",
  AMBER: "#F0A742", AMBER_D: "#FBBF24", AMBER_L: "rgba(240,167,66,0.10)", AMBER_M: "rgba(240,167,66,0.18)",
  RED: "#F85149", RED_D: "#FF7B72", RED_L: "rgba(248,81,73,0.10)",
  BLUE: "#58A6FF", BLUE_M: "rgba(88,166,255,0.18)",
};

/** Colours for the current mode, and the setter the Home toggle calls. */
export function useOwnerTheme() {
  const system = useColorScheme();
  const [mode, setStored] = useState<OwnerMode>("system");

  useEffect(() => {
    let alive = true;
    AsyncStorage.getItem(THEME_KEY).then(v => {
      if (alive && (v === "light" || v === "dark" || v === "system")) setStored(v);
    });
    const sub = DeviceEventEmitter.addListener(THEME_EVENT, (v: OwnerMode) => setStored(v));
    return () => { alive = false; sub.remove(); };
  }, []);

  const isDark = mode === "system" ? system === "dark" : mode === "dark";

  const setMode = useCallback(async (m: OwnerMode) => {
    setStored(m);
    DeviceEventEmitter.emit(THEME_EVENT, m);
    await AsyncStorage.setItem(THEME_KEY, m);
  }, []);

  return { c: isDark ? DARK : LIGHT, isDark, mode, setMode };
}
