// app/admin/_layout.tsx
import { useEffect, useMemo, useState } from "react";
import {
  ActivityIndicator,
  View,
  Text,
  StyleSheet,
  TextInput,
  ScrollView,
  TouchableOpacity,
  Keyboard,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useRouter, usePathname } from "expo-router";
import { Drawer } from "expo-router/drawer";

import { onAuthStateChanged } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";

import { auth, db } from "../../firebaseConfig";

import { Ionicons } from "@expo/vector-icons";

import { T } from "./_theme";
import {
  ADMIN_GROUPS,
  ADMIN_SCREENS,
  searchAdminScreens,
  screensOfGroup,
  type AdminScreen,
} from "./_screens";

const DARK = T.color.chrome;
const PANEL = T.color.chrome2;
const BORDER = T.color.chromeBorder;
const MUTED = T.color.textFaint;
const ACCENT = T.color.brand;

// ─── Custom drawer with search + groups ──────────────────────────────────────
function AdminDrawerContent({ navigation }: any) {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();

  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});

  const results = useMemo(() => searchAdminScreens(q), [q]);
  const searching = q.trim().length > 0;

  const go = (route: string) => {
    Keyboard.dismiss();
    setQ("");
    navigation?.closeDrawer?.();
    router.push(route as any);
  };

  const isActive = (route: string) =>
    route === "/admin" ? pathname === "/admin" : pathname === route;

  const Row = ({ sc, nested }: { sc: AdminScreen; nested?: boolean }) => {
    const active = isActive(sc.route);
    return (
      <TouchableOpacity
        style={[d.row, nested && d.rowNested, active && d.rowActive]}
        onPress={() => go(sc.route)}
        activeOpacity={0.7}
      >
        <Ionicons
          name={sc.icon as any}
          size={nested ? 17 : 19}
          color={active ? ACCENT : MUTED}
        />
        <Text
          style={[d.rowLabel, nested && d.rowLabelNested, active && d.rowLabelActive]}
          numberOfLines={1}
        >
          {sc.label}
        </Text>
      </TouchableOpacity>
    );
  };

  const dashboard = ADMIN_SCREENS.find((s) => s.group === "home")!;

  return (
    <View style={[d.wrap, { paddingTop: insets.top + 14 }]}>
      {/* Brand */}
      <View style={d.brand}>
        <View style={d.brandLogo}>
          <Ionicons name="shield-checkmark" size={18} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={d.brandTitle}>PlayOn Admin</Text>
          <Text style={d.brandSub}>{ADMIN_SCREENS.length} screens</Text>
        </View>
      </View>

      {/* Search */}
      <View style={d.searchWrap}>
        <Ionicons name="search" size={16} color={MUTED} />
        <TextInput
          value={q}
          onChangeText={setQ}
          placeholder="Search"
          placeholderTextColor="#6B7280"
          style={d.searchInput}
          autoCorrect={false}
          returnKeyType="search"
          onSubmitEditing={() => {
            if (results.length > 0) go(results[0].route);
          }}
        />
        {searching && (
          <TouchableOpacity onPress={() => setQ("")} hitSlop={8}>
            <Ionicons name="close-circle" size={17} color="#6B7280" />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {searching ? (
          results.length === 0 ? (
            <View style={d.empty}>
              <Ionicons name="search-outline" size={28} color="#374151" />
              <Text style={d.emptyText}>No results for “{q}”</Text>
            </View>
          ) : (
            <>
              <Text style={d.secTitle}>{results.length} result{results.length > 1 ? "s" : ""}</Text>
              {results.map((sc) => (
                <Row key={sc.route} sc={sc} />
              ))}
            </>
          )
        ) : (
          <>
            <Row sc={dashboard} />

            {ADMIN_GROUPS.map((g) => {
              const items = screensOfGroup(g.id);
              const expanded = !!open[g.id];
              return (
                <View key={g.id} style={d.group}>
                  <TouchableOpacity
                    style={d.groupHead}
                    onPress={() => setOpen((p) => ({ ...p, [g.id]: !p[g.id] }))}
                    activeOpacity={0.7}
                  >
                    <View style={[d.groupIcon, { backgroundColor: g.color + "22" }]}>
                      <Ionicons name={g.icon as any} size={15} color={g.color} />
                    </View>
                    <Text style={d.groupTitle} numberOfLines={1}>{g.title}</Text>
                    <Text style={d.groupCount}>{items.length}</Text>
                    <Ionicons
                      name={expanded ? "chevron-up" : "chevron-down"}
                      size={14}
                      color="#4B5563"
                    />
                  </TouchableOpacity>

                  {expanded && (
                    <View style={d.groupBody}>
                      {g.route && (
                        <TouchableOpacity
                          style={[d.row, d.rowNested]}
                          onPress={() => go(g.route!)}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="albums-outline" size={17} color={g.color} />
                          <Text style={[d.rowLabel, d.rowLabelNested, { color: g.color }]}>
                            Open {g.title}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {items.map((sc) => (
                        <Row key={sc.route} sc={sc} nested />
                      ))}
                    </View>
                  )}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
    </View>
  );
}

// ─── Layout ──────────────────────────────────────────────────────────────────
export default function AdminLayout() {
  const router = useRouter();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      try {
        if (!user) {
          router.replace("/(auth)/login");
          return;
        }

        const snap = await getDoc(doc(db, "users", user.uid));

        if (!snap.exists()) {
          router.replace("/(auth)/login");
          return;
        }

        const role = snap.data()?.role;

        if (role === "owner") {
          router.replace("/(owner)");
          return;
        }

        if (role === "turf-operator") {
          router.replace("/(turf-operator)");
          return;
        }

        if (role === "user") {
          router.replace("/(tabs)");
          return;
        }

        // ADMIN ALLOWED
        setChecking(false);
      } catch (err) {
        console.log(err);
        router.replace("/(auth)/login");
      }
    });

    return unsubscribe;
  }, []);

  if (checking) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color={ACCENT} />
      </View>
    );
  }

  return (
    <Drawer
      drawerContent={(props) => <AdminDrawerContent {...props} />}
      screenOptions={{
        headerShown: false,
        drawerType: "front",
        // har admin screen par left edge se swipe karke drawer khulta hai
        swipeEnabled: true,
        swipeEdgeWidth: 60,
        drawerStyle: {
          backgroundColor: DARK,
          width: 300,
        },
        sceneStyle: {
          backgroundColor: "#F4F6FA",
        },
      }}
    />
  );
}

const s = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    backgroundColor: T.color.bg,
  },
});

const d = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: DARK, paddingHorizontal: 12 },

  brand: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 4, marginBottom: 14 },
  brandLogo: {
    width: 36, height: 36, borderRadius: 11,
    backgroundColor: ACCENT, justifyContent: "center", alignItems: "center",
  },
  brandTitle: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
  brandSub: { color: "#6B7280", fontSize: 11, fontWeight: "600", marginTop: 1 },

  searchWrap: {
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: PANEL, borderWidth: 1, borderColor: BORDER,
    borderRadius: 12, paddingHorizontal: 11, height: 42, marginBottom: 12,
  },
  searchInput: { flex: 1, color: "#FFFFFF", fontSize: 13, fontWeight: "500", padding: 0 },

  secTitle: {
    color: "#6B7280", fontSize: 10, fontWeight: "800",
    textTransform: "uppercase", letterSpacing: 0.5,
    paddingHorizontal: 8, marginBottom: 6, marginTop: 2,
  },

  row: {
    flexDirection: "row", alignItems: "center", gap: 11,
    paddingHorizontal: 10, paddingVertical: 10, borderRadius: 10,
  },
  rowNested: { paddingLeft: 16, paddingVertical: 8 },
  rowActive: { backgroundColor: "#0EA5A41F" },
  rowLabel: { flex: 1, color: "#D1D5DB", fontSize: 13.5, fontWeight: "600" },
  rowLabelNested: { fontSize: 12.5, color: "#9CA3AF" },
  rowLabelActive: { color: ACCENT, fontWeight: "800" },

  group: { marginTop: 4 },
  groupHead: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingHorizontal: 10, paddingVertical: 10, borderRadius: 10,
  },
  groupIcon: { width: 26, height: 26, borderRadius: 8, justifyContent: "center", alignItems: "center" },
  groupTitle: { flex: 1, color: "#E5E7EB", fontSize: 13, fontWeight: "700" },
  groupCount: {
    color: "#6B7280", fontSize: 10, fontWeight: "800",
    backgroundColor: PANEL, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6, overflow: "hidden",
  },
  groupBody: {
    marginLeft: 12, paddingLeft: 6, marginTop: 2,
    borderLeftWidth: 1, borderLeftColor: BORDER,
  },

  empty: { alignItems: "center", paddingVertical: 36, gap: 10 },
  emptyText: { color: "#4B5563", fontSize: 12.5, fontWeight: "600", textAlign: "center", paddingHorizontal: 20 },
});
