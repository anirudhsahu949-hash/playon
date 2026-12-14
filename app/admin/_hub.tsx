// app/admin/_hub.tsx
// Shared hub screen UI. "_" prefix => expo-router ise route nahi banata.
// Har hub file (venues.tsx, banking.tsx …) sirf <AdminHub groupId="…" /> karti hai.

import { useMemo, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Keyboard,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { DrawerActions } from "@react-navigation/native";
import { useNavigation } from "expo-router";

import AdminNavBar from "./adminavabar";
import { T } from "./_theme";
import {
  GROUP_BY_ID,
  screensOfGroup,
  type AdminGroupId,
  type AdminScreen,
} from "./_screens";

const DARK = T.color.chrome;
const DARK2 = T.color.text;
const CARD = T.color.card;
const BG = T.color.bg;

export default function AdminHub({ groupId }: { groupId: AdminGroupId }) {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const group = GROUP_BY_ID[groupId];
  const all = useMemo(() => screensOfGroup(groupId), [groupId]);

  const [q, setQ] = useState("");

  const items = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return all;
    return all.filter((sc) =>
      [sc.label, sc.desc, ...(sc.keywords ?? [])]
        .join(" ")
        .toLowerCase()
        .includes(t)
    );
  }, [q, all]);

  const go = (sc: AdminScreen) => {
    Keyboard.dismiss();
    router.push(sc.route as any);
  };

  if (!group) {
    return (
      <View style={s.safe}>
        <Text style={s.emptyText}>Group not found.</Text>
      </View>
    );
  }

  return (
    <View style={s.safe}>
      <StatusBar barStyle="light-content" backgroundColor={DARK} />

      {/* Header */}
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          style={s.iconBtn}
          onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
        >
          <Ionicons name="menu" size={23} color="#FFFFFF" />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle} numberOfLines={1}>{group.title}</Text>
          <Text style={s.headerSub} numberOfLines={1}>{all.length} screens</Text>
        </View>

        <TouchableOpacity style={s.iconBtn} onPress={() => router.push("/admin" as any)}>
          <Ionicons name="home-outline" size={21} color="#FFFFFF" />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={s.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Group banner */}
        <View style={s.banner}>
          <View style={[s.bannerIcon, { backgroundColor: group.bg }]}>
            <Ionicons name={group.icon as any} size={26} color={group.color} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.bannerTitle}>{group.title}</Text>
            <Text style={s.bannerDesc}>{group.desc}</Text>
          </View>
        </View>

        {/* Search inside this hub */}
        <View style={s.searchWrap}>
          <Ionicons name="search" size={17} color="#9CA3AF" />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search"
            placeholderTextColor="#9CA3AF"
            style={s.searchInput}
            autoCorrect={false}
          />
          {q.length > 0 && (
            <TouchableOpacity onPress={() => setQ("")} hitSlop={8}>
              <Ionicons name="close-circle" size={18} color={T.color.borderStrong} />
            </TouchableOpacity>
          )}
        </View>

        {/* Screen list */}
        <View style={s.listCard}>
          {items.length === 0 ? (
            <Text style={s.emptyText}>No results</Text>
          ) : (
            items.map((sc, i) => (
              <TouchableOpacity
                key={sc.route}
                style={[s.row, i < items.length - 1 && s.rowBorder]}
                onPress={() => go(sc)}
                activeOpacity={0.75}
              >
                <View style={[s.rowIcon, { backgroundColor: group.bg }]}>
                  <Ionicons name={sc.icon as any} size={19} color={group.color} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.rowLabel}>{sc.label}</Text>
                  <Text style={s.rowDesc} numberOfLines={1}>{sc.desc}</Text>
                </View>
                <Ionicons name="chevron-forward" size={17} color="#D1D5DB" />
              </TouchableOpacity>
            ))
          )}
        </View>

        <View style={{ height: 24 }} />
      </ScrollView>

      <AdminNavBar />
    </View>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: BG },
  scroll: { paddingBottom: 16 },

  header: {
    backgroundColor: DARK,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 16,
    gap: 6,
  },
  iconBtn: { width: 38, height: 38, justifyContent: "center", alignItems: "center" },
  headerTitle: { color: "#FFFFFF", fontSize: 17, fontWeight: "800" },
  headerSub: { color: "#9CA3AF", fontSize: 11.5, fontWeight: "600", marginTop: 1 },

  banner: {
    backgroundColor: CARD,
    marginHorizontal: 16,
    marginTop: 16,
    borderRadius: 20,
    padding: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 3,
  },
  bannerIcon: { width: 54, height: 54, borderRadius: 16, justifyContent: "center", alignItems: "center" },
  bannerTitle: { fontSize: 16, fontWeight: "800", color: DARK2 },
  bannerDesc: { fontSize: 12, color: "#6B7280", fontWeight: "500", marginTop: 3, lineHeight: 16 },

  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: CARD,
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 14,
    paddingHorizontal: 13,
    height: 46,
    borderWidth: 1,
    borderColor: T.color.border,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: DARK2, fontWeight: "500", padding: 0 },

  listCard: {
    backgroundColor: CARD,
    marginHorizontal: 16,
    marginTop: 14,
    borderRadius: 20,
    overflow: "hidden",
    shadowColor: "#000",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 13 },
  rowBorder: { borderBottomWidth: 1, borderBottomColor: "#F4F6FA" },
  rowIcon: { width: 40, height: 40, borderRadius: 12, justifyContent: "center", alignItems: "center" },
  rowLabel: { fontSize: 14, fontWeight: "700", color: DARK2 },
  rowDesc: { fontSize: 11.5, color: "#9CA3AF", fontWeight: "500", marginTop: 2 },

  emptyText: { padding: 26, textAlign: "center", color: "#9CA3AF", fontSize: 13.5, fontWeight: "600" },
});
