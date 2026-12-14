import {
  View,
  Text,
  StyleSheet,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  
  StatusBar,
  RefreshControl,
  Alert,

  Platform,
  Switch,
} from "react-native";
import { QUICK_VIEW_SUPPORTED, isQuickViewOn, setQuickViewOn, clearOwnerQuickView } from "../../utils/ownerQuickView";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useEffect, useRef, useState } from "react";
import { auth, db } from "../../firebaseConfig";
import {
  doc,
  getDoc,
  collection,
  getDocs,
  query,
  where,
  updateDoc,
} from "firebase/firestore";
import { signOut } from "firebase/auth";
import { useFocusEffect, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

const SERVER_URL = "https://bookora-backend-95u4.onrender.com"; // ← your actual server URL

// ── Types ─────────────────────────────────────────────────────────────────────
type OwnerUser = {
  name?: string;
  email?: string;
  photo?: string;
  phone?: string;
  businessName?: string;
  location?: string;
  description?: string;
  banking?: {                    // ← ADD THIS
    accountNo?: string;
    ifsc?: string;
    name?: string;
    upi?: string | null;
    verified?: boolean;
    updatedAt?: any;
  };
};

type Operator = {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
  status?: string;
  turfId?: string;
  turfName?: string;
};

type Turf = {
  id: string;
  name?: string;
  operatorId?: string;
  operatorName?: string;
  operatorEmail?: string;
};

// ── Initials helper ───────────────────────────────────────────────────────────
function initials(name: string) {
  return (name || "?").split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2);
}

// ── Main ──────────────────────────────────────────────────────────────────────
export default function OwnerProfile() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [user, setUser]             = useState<OwnerUser | null>(null);
  const [turfs, setTurfs]           = useState<Turf[]>([]);
  const [operators, setOperators]   = useState<Operator[]>([]);
  const [loading, setLoading]       = useState(true);
  const [refreshing, setRefreshing] = useState(false);



  // 🔔 QUICK VIEW on/off
  const [qvOn, setQvOn]     = useState(false);
  const [qvBusy, setQvBusy] = useState(false);
  useEffect(() => { isQuickViewOn().then(setQvOn); }, []);

  const toggleQuickView = async (next: boolean) => {
    setQvBusy(true);
    const final = await setQuickViewOn(next);
    setQvOn(final);
    setQvBusy(false);
    if (next && !final) {
      Alert.alert("Notifications are off", "Allow notifications for PlayOn in your phone settings to see your slots when you pull down.");
    } else if (next) {
      Alert.alert("Slot Quick View is on", "Pull down your phone to see today's slots of all your turfs.");
    }
  };
  

  useEffect(() => { fetchAll(); }, []);

  // Settings, the photo, the bank account — all of it is edited on screens
  // pushed on top of this one, so this screen never unmounts and never
  // refetched. A saved change only appeared after a pull-to-refresh. Skip
  // the first focus, since mount has already fetched.
  const settled = useRef(false);
  useFocusEffect(useCallback(() => {
    if (!settled.current) { settled.current = true; return; }
    fetchAll(true);
  }, []));

  const fetchAll = async (isRefresh = false) => {
    const uid = auth.currentUser?.uid;
    if (!uid) { setLoading(false); return; }
    isRefresh ? setRefreshing(true) : setLoading(true);
    try {
      const [userSnap, turfSnap, bookingSnap, opSnap] = await Promise.all([
        getDoc(doc(db, "users", uid)),
        getDocs(query(collection(db, "turfs"), where("ownerId", "==", uid))),
        getDocs(query(collection(db, "bookings"), where("ownerId", "==", uid))),
        getDocs(query(collection(db, "users"), where("role", "==", "turf-operator"), where("ownerId", "==", uid))),
      ]);

      if (userSnap.exists()) setUser(userSnap.data() as OwnerUser);

      const turfData = turfSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Turf));
      setTurfs(turfData);

      const opData = opSnap.docs.map((d) => {
        const raw = d.data();
        // Find which turf this operator is assigned to
        const assignedTurf = turfData.find((t) => t.operatorId === d.id);
        return {
          id: d.id,
          ...raw,
          turfId:   assignedTurf?.id   || raw.turfId   || "",
          turfName: assignedTurf?.name || raw.turfName || "",
        } as Operator;
      });
      setOperators(opData);

      let earnings = 0;
      bookingSnap.forEach((d) => {
        const b = d.data();
        if (b.status !== "cancelled") earnings += Number(b.paidAmount || b.advanceAmount || 0);
      });
    

    } catch (e) {
      console.log(e);
      Alert.alert("Error", "Unable to load profile.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };



  // ── Toggle operator status ────────────────────────────────────────────────
  const toggleOperatorStatus = async (op: Operator) => {
    const next = op.status === "active" ? "inactive" : "active";
    try {
      await updateDoc(doc(db, "users", op.id), { status: next });
      setOperators((prev) => prev.map((o) => o.id === op.id ? { ...o, status: next } : o));
    } catch {
      Alert.alert("Error", "Could not update status.");
    }
  };

  // ── Delete operator ───────────────────────────────────────────────────────
  const deleteOperator = (op: Operator) => {
    Alert.alert(
      "Remove Operator",
      `Remove ${op.name}? Their login account will also be deleted.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove", style: "destructive",
          onPress: async () => {
            try {
              const res = await fetch(`${SERVER_URL}/delete-owner/${op.id}`, { method: "DELETE" });
              const data = await res.json();
              if (!res.ok) throw new Error(data.error || "Failed");

              // Unassign from turf if assigned
              if (op.turfId) {
                await updateDoc(doc(db, "turfs", op.turfId), {
                  operatorId: "", operatorName: "", operatorEmail: "",
                });
              }

              setOperators((prev) => prev.filter((o) => o.id !== op.id));
            } catch (e: any) {
              Alert.alert("Error", e.message);
            }
          },
        },
      ]
    );
  };

const handleLogout = async () => {
  // On web, Alert.alert doesn't work - just logout directly
  if (Platform.OS === 'web') {
    try {
      await signOut(auth);
      router.replace("/login");
    } catch (err: any) {
      Alert.alert("Error", err.message || "Logout failed");
    }
    return;
  }

  // On native, show confirmation
  Alert.alert("Logout", "Are you sure?", [
    { text: "Cancel", style: "cancel" },
    { text: "Logout", style: "destructive", onPress: () => signOut(auth).then(() => router.replace("/login")) },
  ]);
};



  // ── Loading ───────────────────────────────────────────────────────────────
  if (loading) return (
    <SafeAreaView style={s.center}>
      <StatusBar barStyle="light-content" backgroundColor="#15803D" />
      <ActivityIndicator size="large" color="#0F766E" />
      <Text style={s.loadText}>Loading profile...</Text>
    </SafeAreaView>
  );

  return (
    <View style={s.safe}>
      <StatusBar barStyle="light-content" backgroundColor="#15803D" />

      <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" automaticallyAdjustKeyboardInsets
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.scroll}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => fetchAll(true)} />}
      >
        {/* ── Header ── */}
        <View style={[s.header, { paddingTop: insets.top + 12 }]}>
          <Image
            source={{ uri: user?.photo || "https://cdn-icons-png.flaticon.com/512/149/149071.png" }}
            style={s.avatar}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.name} numberOfLines={1}>{user?.name || "Owner"}</Text>
            <Text style={s.email} numberOfLines={1}>{user?.email || "No email"}</Text>
            <View style={s.badge}>
              <Ionicons name="business-outline" size={11} color="#fff" style={{ marginRight: 5 }} />
              <Text style={s.badgeText}>Business Account</Text>
            </View>
          </View>
          <TouchableOpacity style={s.gearBtn} onPress={() => router.push("/(owner)/account")} accessibilityLabel="Settings">
            <Ionicons name="settings-outline" size={20} color="#fff" />
          </TouchableOpacity>
        </View>

        {/* ── Stats row ── */}
       

        {/* ── Business info ── */}
        <View style={s.card}>
          <Text style={s.cardTitle}>Business Information</Text>
          {[
            { label: "Business Name", value: user?.businessName },
            { label: "Location",      value: user?.location },
            { label: "Phone",         value: user?.phone },
          ].map((row) => (
            <View key={row.label}>
              <View style={s.infoRow}>
                <Text style={s.infoLabel}>{row.label}</Text>
                <Text style={s.infoValue}>{row.value || "Not added yet"}</Text>
              </View>
              <View style={s.divider} />
            </View>
          ))}
          {user?.description ? (
            <View style={s.infoRow}>
              <Text style={s.infoLabel}>Description</Text>
              <Text style={s.infoDesc}>{user.description}</Text>
            </View>
          ) : null}
        </View>

        {/* ── Bank, at a glance ─ the form itself lives in bank-details.tsx ── */}
        <TouchableOpacity style={s.bankRow} onPress={() => router.push("/(owner)/bank-details")} activeOpacity={0.7}>
          <View style={s.bankIcon}>
            <Ionicons name="card-outline" size={20} color="#6D28D9" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.bankLabel}>PAYOUTS GO TO</Text>
            <Text style={s.bankValue} numberOfLines={1}>
              {user?.banking?.accountNo
                ? `${user.banking.ifsc ? user.banking.ifsc.slice(0, 4) + " · " : ""}****${user.banking.accountNo.slice(-4)}`
                : "No bank account yet"}
            </Text>
          </View>
          {user?.banking?.accountNo
            ? <Text style={user.banking.verified ? s.bankTagOk : s.bankTagWait}>
                {user.banking.verified ? "✓ Verified" : "Checking"}
              </Text>
            : <Text style={s.bankTagAdd}>Add</Text>}
          <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
        </TouchableOpacity>

        {/* ── My Turfs (quick list) ── */}
        {turfs.length > 0 && (
          <View style={s.card}>
            <View style={s.cardHeader}>
              <Text style={s.cardTitle}>My Venue</Text>
              <TouchableOpacity onPress={() => router.push("/(owner)/MyTurfs" as any)}>
                <Text style={s.cardLink}>Manage →</Text>
              </TouchableOpacity>
            </View>
            {turfs.map((turf) => (
              <View key={turf.id} style={s.turfRow}>
                <View style={s.turfIcon}>
                  <Ionicons name="football-outline" size={18} color="#22C55E" />
                </View>
                <View style={{ flex: 1, marginLeft: 12 }}>
                  <Text style={s.turfName}>{turf.name || "Unnamed"}</Text>
                  {turf.operatorName
                    ? <Text style={s.turfOp}>👤 {turf.operatorName}</Text>
                    : <Text style={s.turfOpEmpty}>No operator assigned</Text>}
                </View>
                <View style={[s.turfStatusPill, { backgroundColor: turf.operatorId ? "#DCFCE7" : "#F3F4F6" }]}>
                  <Text style={[s.turfStatusText, { color: turf.operatorId ? "#15803D" : "#9CA3AF" }]}>
                    {turf.operatorId ? "Assigned" : "Unassigned"}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}

        {/* ── Operators section ── */}

                {/* 🔔 Slot Quick View switch (Android only) */}
        {QUICK_VIEW_SUPPORTED && (
          <View style={s.card}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <View style={s.turfIcon}>
                <Ionicons name="notifications-outline" size={18} color="#22C55E" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.turfName}>Slot Quick View</Text>
                <Text style={s.turfOp}>See today's free, booked and blocked slots of all turfs when you pull down your phone</Text>
              </View>
              <Switch
                value={qvOn}
                onValueChange={toggleQuickView}
                disabled={qvBusy}
                trackColor={{ false: "#D1D5DB", true: "#86EFAC" }}
                thumbColor={qvOn ? "#15803D" : "#F9FAFB"}
              />
            </View>
          </View>
        )}
        

        {/* ── Quick actions ── */}
        <View style={s.card}>
          <Text style={s.cardTitle}>Account</Text>
          <TouchableOpacity style={s.settingsRow} onPress={() => router.push("/(owner)/account")} activeOpacity={0.7}>
            <View style={s.settingsIcon}>
              <Ionicons name="settings-outline" size={19} color="#0F172A" />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.settingsTitle}>Settings</Text>
              <Text style={s.settingsSub}>Profile, bank and turf details</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
          </TouchableOpacity>
          <TouchableOpacity style={s.dangerBtn} onPress={handleLogout}>
            <Ionicons name="log-out-outline" size={16} color="#B42318" style={{ marginRight: 8 }} />
            <Text style={s.dangerBtnText}>Logout</Text>
          </TouchableOpacity>
        </View>

        <View style={{ height: 40 }} />
      </ScrollView>

    </View>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const DARK = "#081120";
const BRAND = "#15803D";
const GREEN = "#22C55E";

const s = StyleSheet.create({
  safe:     { flex: 1, backgroundColor: "#EEF4F7" },
  scroll:   { paddingBottom: 24 },
  center:   { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: "#EEF4F7" },
  loadText: { marginTop: 12, fontSize: 15, color: "#4B6575", fontWeight: "600" },

  // Hero
  // Header — the same square green strip every other owner screen uses, with
  // the avatar beside the name rather than stacked above it.
  header:      { backgroundColor: BRAND, flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingBottom: 18 },
  avatar:      { width: 64, height: 64, borderRadius: 32, borderWidth: 2.5, borderColor: "rgba(255,255,255,0.25)", backgroundColor: "#D6E3EA" },
  name:        { color: "#fff", fontSize: 20, fontWeight: "900" },
  email:       { color: "#DCFCE7", fontSize: 12.5, marginTop: 2 },
  badge:       { flexDirection: "row", alignItems: "center", alignSelf: "flex-start", marginTop: 8, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: "rgba(255,255,255,0.14)" },
  badgeText:   { color: "#fff", fontSize: 11, fontWeight: "800" },
  gearBtn:     { width: 40, height: 40, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.14)", justifyContent: "center", alignItems: "center" },

  // Bank, at a glance — the form itself is bank-details.tsx
  bankRow:     { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#fff", marginHorizontal: 16, marginTop: 16, borderRadius: 18, borderWidth: 1, borderColor: "#E5E7EB", padding: 14 },
  bankIcon:    { width: 42, height: 42, borderRadius: 13, backgroundColor: "#EDE9FE", justifyContent: "center", alignItems: "center" },
  bankLabel:   { fontSize: 10.5, letterSpacing: 1, fontWeight: "800", color: "#6A7E8B" },
  bankValue:   { fontSize: 14.5, fontWeight: "800", color: "#0F172A", marginTop: 3 },
  bankTagOk:   { fontSize: 10.5, fontWeight: "800", color: "#15803D", backgroundColor: "#DCFCE7", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, overflow: "hidden" },
  bankTagWait: { fontSize: 10.5, fontWeight: "800", color: "#92400E", backgroundColor: "#FEF3C7", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, overflow: "hidden" },
  bankTagAdd:  { fontSize: 10.5, fontWeight: "800", color: "#475569", backgroundColor: "#F1F4F7", borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, overflow: "hidden" },

  // Settings — the second way into Account, sitting next to Logout
  settingsRow:   { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: "#F5F7FA", borderRadius: 14, paddingHorizontal: 13, paddingVertical: 12 },
  settingsIcon:  { width: 38, height: 38, borderRadius: 12, backgroundColor: "#fff", justifyContent: "center", alignItems: "center" },
  settingsTitle: { fontSize: 14.5, fontWeight: "800", color: "#0F172A" },
  settingsSub:   { fontSize: 12, color: "#64748B", marginTop: 2 },

  // Stats


  // Card
  card:       { backgroundColor: "#fff", marginHorizontal: 16, marginTop: 16, borderRadius: 22, padding: 18, borderWidth: 1, borderColor: "#E5E7EB", shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 6, elevation: 2 },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 },
  cardTitle:  { fontSize: 17, fontWeight: "900", color: "#0F172A", marginBottom: 14 },
  cardLink:   { fontSize: 13, fontWeight: "700", color: "#16A34A" },

  // Info rows
  infoRow:   { paddingVertical: 4 },
  infoLabel: { color: "#6A7E8B", fontSize: 11, fontWeight: "700", marginBottom: 4, textTransform: "uppercase", letterSpacing: 0.4 },
  infoValue: { color: "#0F172A", fontSize: 14, fontWeight: "600" },
  infoDesc:  { color: "#4D6475", fontSize: 14, lineHeight: 22, fontWeight: "500" },
  divider:   { height: 1, backgroundColor: "#F3F4F6", marginVertical: 12 },

  // Turf rows in profile
  turfRow:         { flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#F3F4F6" },
  turfIcon:        { width: 40, height: 40, borderRadius: 12, backgroundColor: "#F0FDF4", justifyContent: "center", alignItems: "center" },
  turfName:        { fontSize: 14, fontWeight: "800", color: "#0F172A" },
  turfOp:          { fontSize: 12, color: "#6B7280", marginTop: 2 },
  turfOpEmpty:     { fontSize: 12, color: "#D1D5DB", marginTop: 2 },
  turfStatusPill:  { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999 },
  turfStatusText:  { fontSize: 11, fontWeight: "700" },

  // Operator cards



  // Buttons
  dangerBtn:      { flexDirection: "row", alignItems: "center", justifyContent: "center", backgroundColor: "#FEF2F2", paddingVertical: 14, borderRadius: 14, marginTop: 10, borderWidth: 1, borderColor: "#FECACA" },
  dangerBtnText:  { color: "#B42318", fontWeight: "700", fontSize: 15 },

  // Bank Details
  
  
  
  
  
});

