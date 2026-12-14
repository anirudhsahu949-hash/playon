// app/(owner)/account.tsx
// ─────────────────────────────────────────────────────────────────────────────
// One way into everything an owner can change about themselves.
//
// Before this screen there were two Edit buttons sitting in different parts of
// profile.tsx — one for personal details, one for bank details — and no way at
// all to change a turf's name or location. Each row here goes to the screen
// that owns that data, and carries enough state (verified, how many turfs) to
// answer the usual question without opening anything.
// ─────────────────────────────────────────────────────────────────────────────

import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { auth, db } from "../../firebaseConfig";

const C = {
  BRAND: "#15803D", ON_BRAND: "#DCFCE7",
  PAGE: "#F1F4F7", CARD: "#FFFFFF", LINE: "#E5E7EB", SOFT: "#F1F4F7",
  INK: "#0F172A", MUTE: "#64748B", FAINT: "#94A3B8",
  GREEN_L: "#F0FDF4", GREEN_M: "#DCFCE7", GREEN_D: "#15803D",
  PURPLE_M: "#EDE9FE", PURPLE: "#6D28D9",
  BLUE_M: "#E0F2FE", BLUE: "#0369A1",
};

export default function OwnerAccount() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [verified, setVerified] = useState<boolean | null>(null);  // null = no bank details yet
  const [turfCount, setTurfCount] = useState(0);

  const load = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    try {
      const snap = await getDoc(doc(db, "users", uid));
      const banking = snap.exists() ? (snap.data() as any)?.banking : null;
      setVerified(banking ? !!banking.verified : null);
    } catch { /* the row just shows nothing rather than blocking the screen */ }
    try {
      const turfs = await getDocs(query(collection(db, "turfs"), where("ownerId", "==", uid)));
      setTurfCount(turfs.size);
    } catch { /* same */ }
  }, []);

  useEffect(() => { load(); }, [load]);

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.BRAND} />

      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.title}>Account</Text>
          <Text style={s.sub}>Everything you can change, in one place</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={s.body} showsVerticalScrollIndicator={false}>
        <View style={s.group}>
          <Row
            icon="person-outline" bg={C.GREEN_M} color={C.GREEN_D}
            title="Personal information"
            sub="Name, phone, business name and location"
            onPress={() => router.push("/(owner)/edit-profile")}
          />
          <View style={s.sep} />
          <Row
            icon="card-outline" bg={C.PURPLE_M} color={C.PURPLE}
            title="Bank details"
            sub="Where your payouts land"
            onPress={() => router.push("/(owner)/bank-details")}
            right={
              verified === null ? <Text style={s.tagMuted}>Not added</Text>
              : verified        ? <Text style={s.tagOk}>✓ Verified</Text>
              :                   <Text style={s.tagWait}>Checking</Text>
            }
          />
          <View style={s.sep} />
          <Row
            icon="football-outline" bg={C.BLUE_M} color={C.BLUE}
            title="Turf information"
            sub="Name and location of each turf"
            onPress={() => router.push("/(owner)/turf-info")}
            right={turfCount > 0 ? <Text style={s.count}>{turfCount}</Text> : null}
          />
        </View>

        <View style={s.note}>
          <Ionicons name="information-circle-outline" size={16} color={C.GREEN_D} />
          <Text style={s.noteTxt}>
            Everything that used to need two different Edit buttons now starts here.
          </Text>
        </View>
      </ScrollView>
    </View>
  );
}

function Row({ icon, bg, color, title, sub, onPress, right }: {
  icon: any; bg: string; color: string; title: string; sub: string;
  onPress: () => void; right?: React.ReactNode;
}) {
  return (
    <TouchableOpacity style={s.row} onPress={onPress} activeOpacity={0.7}>
      <View style={[s.rowIcon, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={20} color={color} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.rowTitle}>{title}</Text>
        <Text style={s.rowSub}>{sub}</Text>
      </View>
      {right}
      <Ionicons name="chevron-forward" size={17} color={C.FAINT} />
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.PAGE },
  header: { backgroundColor: C.BRAND, paddingHorizontal: 16, paddingBottom: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  backBtn:{ width: 44, height: 44, borderRadius: 13, backgroundColor: "rgba(255,255,255,0.14)", justifyContent: "center", alignItems: "center" },
  title:  { fontSize: 21, fontWeight: "900", color: "#fff" },
  sub:    { fontSize: 12.5, color: C.ON_BRAND, marginTop: 2 },

  body:   { padding: 16, gap: 14 },
  group:  { backgroundColor: C.CARD, borderRadius: 20, borderWidth: 1, borderColor: C.LINE, overflow: "hidden" },

  row:     { flexDirection: "row", alignItems: "center", gap: 13, paddingHorizontal: 16, paddingVertical: 15, backgroundColor: C.CARD },
  rowIcon: { width: 42, height: 42, borderRadius: 13, justifyContent: "center", alignItems: "center" },
  rowTitle:{ fontSize: 15, fontWeight: "800", color: C.INK },
  rowSub:  { fontSize: 12.5, color: C.MUTE, marginTop: 2 },
  sep:     { height: 1, backgroundColor: C.SOFT, marginLeft: 71 },

  tagOk:    { fontSize: 10.5, fontWeight: "800", color: C.GREEN_D, backgroundColor: C.GREEN_M, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, marginRight: 4, overflow: "hidden" },
  tagWait:  { fontSize: 10.5, fontWeight: "800", color: "#92400E", backgroundColor: "#FEF3C7", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, marginRight: 4, overflow: "hidden" },
  tagMuted: { fontSize: 10.5, fontWeight: "800", color: C.MUTE, backgroundColor: C.SOFT, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, marginRight: 4, overflow: "hidden" },
  count:    { fontSize: 12, fontWeight: "700", color: C.MUTE, marginRight: 4 },

  note:    { flexDirection: "row", gap: 9, backgroundColor: C.GREEN_L, borderRadius: 13, padding: 13, alignItems: "flex-start" },
  noteTxt: { flex: 1, fontSize: 12.5, fontWeight: "600", color: "#166534", lineHeight: 18 },
});
