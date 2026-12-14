import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  ScrollView,
  StatusBar,
  Alert,
  Platform,
  Share,
} from "react-native";

import { useEffect, useState, useCallback } from "react";
import { auth, db } from "../../firebaseConfig";
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import { signOut, onAuthStateChanged } from "firebase/auth";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets, SafeAreaView } from "react-native-safe-area-context";
import { signOutGoogle } from "../../utils/googleSignIn";

// ─── Tokens ───────────────────────────────────────────────────────────────────
// Same page colour and the same white cards as Home. The dark navy hero this
// screen used to open with was the only slab of its kind in the player app, and
// it dragged two more colour families in with it — an amber strip for the
// favourite sport and a purple wallet card. Green is the one accent now.
const BRAND = "#0B1220";
const GREEN = "#15803D";
const PAGE  = "#F5F5F5";

const initials = (name: string) =>
  name.split(" ").map(w => w[0]).join("").toUpperCase().slice(0, 2) || "U";

// ─── Row — one line in a grouped white list ───────────────────────────────────
function Row({ icon, tint, bg, label, value, onPress, first }: {
  icon: any; tint: string; bg: string; label: string;
  value?: string; onPress: () => void; first?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[s.row, !first && s.rowLine]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
    >
      <View style={[s.rowIcon, { backgroundColor: bg }]}>
        <Ionicons name={icon} size={17} color={tint} />
      </View>
      <Text style={s.rowLabel} numberOfLines={1}>{label}</Text>
      {!!value && <Text style={s.rowValue} numberOfLines={1}>{value}</Text>}
      <Ionicons name="chevron-forward" size={16} color="#CBD5E1" />
    </TouchableOpacity>
  );
}

// ─── CoinTile — PCoin and VCoin, both doors into the wallet ───────────────────
function CoinTile({ emoji, bg, kicker, value, sub, loading, onPress }: {
  emoji: string; bg: string; kicker: string; value: number;
  sub: string; loading: boolean; onPress: () => void;
}) {
  return (
    <TouchableOpacity style={s.tile} onPress={onPress} activeOpacity={0.85}
      accessibilityLabel={`${value} ${kicker}. ${sub}`}>
      <View style={s.tileHead}>
        <View style={[s.tileIcon, { backgroundColor: bg }]}>
          <Text style={{ fontSize: 13 }}>{emoji}</Text>
        </View>
        <Text style={s.tileKicker}>{kicker}</Text>
      </View>
      {loading
        ? <ActivityIndicator size="small" color={GREEN} style={s.tileSpin} />
        : <Text style={s.tileValue}>{value}</Text>}
      <Text style={s.tileSub} numberOfLines={1}>{sub}</Text>
    </TouchableOpacity>
  );
}

export default function Profile() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [user,      setUser]      = useState<any>(null);
  const [userData,  setUserData]  = useState<any>(null);
  const [loading,   setLoading]   = useState(true);
  const [shareLink, setShareLink] = useState<string>("");

  const [pcoinBalance,  setPcoinBalance]  = useState<number>(0);
  const [vcoinTotal,    setVcoinTotal]    = useState<number>(0);
  const [vcoinTurfs,    setVcoinTurfs]    = useState<number>(0);
  const [walletLoading, setWalletLoading] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) await Promise.all([fetchUser(u.uid), fetchAppConfig()]);
      setLoading(false);
    });
    return unsub;
  }, []);

  // Name, photo and city are all edited on screens pushed on top of this one,
  // so this screen never unmounts. Re-read on focus or a saved change only
  // shows up after the app is restarted.
  useFocusEffect(
    useCallback(() => {
      const uid = auth.currentUser?.uid;
      if (!uid) return;
      fetchUser(uid);
      fetchWalletBalances(uid);
    }, [])
  );

  const fetchUser = async (uid: string) => {
    try {
      const snap = await getDoc(doc(db, "users", uid));
      if (snap.exists()) setUserData(snap.data());
    } catch (e) { console.error(e); }
  };

  const fetchAppConfig = async () => {
    try {
      const snap = await getDoc(doc(db, "appConfig", "general"));
      if (snap.exists()) {
        const rawLink = snap.data()?.shareLink || "";
        setShareLink(rawLink.startsWith("http") ? rawLink : `https://${rawLink}`);
      }
    } catch (e) { console.error("fetchAppConfig error:", e); }
  };

  const fetchWalletBalances = async (uid: string) => {
    setWalletLoading(true);
    try {
      const pcSnap = await getDoc(doc(db, "pcoinWallets", uid));
      setPcoinBalance(pcSnap.exists() ? Number(pcSnap.data().balance || 0) : 0);

      // VCoin is held per turf, so this is the sum across every turf the
      // player has earned at, and the count of those turfs for the sub-line.
      const vcSnap = await getDocs(query(collection(db, "vcoinWallets"), where("uid", "==", uid)));
      const earning = vcSnap.docs.filter(d => Number(d.data().balance || 0) > 0);
      setVcoinTotal(earning.reduce((sum, d) => sum + Number(d.data().balance || 0), 0));
      setVcoinTurfs(earning.length);
    } catch (e) {
      console.log("Wallet fetch error:", e);
    } finally {
      setWalletLoading(false);
    }
  };

  const handleShare = async () => {
    const rawLink = shareLink || "https://playon.app";
    const link    = rawLink.startsWith("http") ? rawLink : `https://${rawLink}`;
    const message = `*PlayOn — Book Sports Venues!*\n\nFind and book turfs, courts & more near you instantly.\n\n  Download now: ${link}`;
    try {
      await Share.share({ message, title: "Play On — Book Sports Venues" });
    } catch {
      Alert.alert("Error", "Unable to share right now.");
    }
  };

  const handleLogout = () => {
    const doLogout = async () => {
      try {
        await signOut(auth);
        await signOutGoogle();
        router.replace("/(auth)/login");
      } catch {
        Alert.alert("Error", "Unable to log out. Try again.");
      }
    };
    if (Platform.OS === "web") {
      if (window.confirm("Are you sure you want to log out?")) doLogout();
    } else {
      Alert.alert("Log out", "Are you sure you want to log out?", [
        { text: "Cancel", style: "cancel" },
        { text: "Log Out", style: "destructive", onPress: doLogout },
      ]);
    }
  };

  // ── Guards ──────────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={s.center}>
        <StatusBar barStyle="dark-content" backgroundColor={PAGE} />
        <ActivityIndicator size="large" color={BRAND} />
      </SafeAreaView>
    );
  }

  if (!user) {
    return (
      <SafeAreaView style={s.notLoggedIn}>
        <StatusBar barStyle="dark-content" backgroundColor={PAGE} />
        <Ionicons name="person-circle-outline" size={72} color="#D1D5DB" />
        <Text style={s.notLoggedInTitle}>You're not logged in</Text>
        <Text style={s.notLoggedInSub}>Log in to see your profile, coins and bookings.</Text>
        <TouchableOpacity style={s.loginBtn} onPress={() => router.replace("/(auth)/signup")}>
          <Text style={s.loginBtnTxt}>sign up</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const displayName  = userData?.name  || user.displayName || "User";
  const displayEmail = userData?.email || user.email       || "";
  const displayPhone = userData?.phone || "";
  // 🏙️ PlayOn city first (set on the City Picker screen), then the GPS text
  const displayLocation =
    (userData?.cityName ? [userData?.area, userData.cityName].filter(Boolean).join(", ") : "") ||
    userData?.location ||
    [userData?.area, userData?.city].filter(Boolean).join(", ") ||
    "Add your location";
  const cityOnly = userData?.cityName || userData?.city || "Not set";
  const hasPhoto = !!userData?.photo;

  return (
    <View style={s.root}>
      <StatusBar barStyle="dark-content" backgroundColor={PAGE} />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.scroll}>

        {/* ── Header ── */}
        <View style={[s.header, { paddingTop: insets.top + 14 }]}>
          <Text style={s.headerTitle}>Profile</Text>
          <TouchableOpacity
            style={s.gear}
            onPress={() => router.push("/settings/editProfile")}
            activeOpacity={0.8}
            accessibilityLabel="Edit your details"
          >
            <Ionicons name="settings-outline" size={20} color={BRAND} />
          </TouchableOpacity>
        </View>

        {/* ── The card ── */}
        {/* Name, contact and city in one block, so the top of the screen says
            who you are instead of filling a third of it with a coloured slab. */}
        <View style={s.idCard}>
          <View style={s.idGlow} pointerEvents="none" />

          <View style={s.idTop}>
            {hasPhoto ? (
              <Image source={{ uri: userData.photo }} style={s.avatar} />
            ) : (
              <View style={[s.avatar, s.avatarFallback]}>
                <Text style={s.avatarInitials}>{initials(displayName)}</Text>
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.name} numberOfLines={1}>{displayName}</Text>
              {!!displayEmail && <Text style={s.contact} numberOfLines={1}>{displayEmail}</Text>}
              {!!displayPhone && <Text style={s.contact} numberOfLines={1}>{displayPhone}</Text>}
            </View>
          </View>

          {/* 🏙️ Tap → City Picker (search a city, GPS, turfs in that city) */}
          <TouchableOpacity
            style={s.cityRow}
            onPress={() => router.push("/city-picker" as any)}
            activeOpacity={0.8}
            accessibilityLabel={`City ${displayLocation}. Tap to change city`}
          >
            <Ionicons name="location" size={14} color={GREEN} />
            <Text style={s.cityTxt} numberOfLines={1}>{displayLocation}</Text>
            <Text style={s.cityChange}>Change</Text>
          </TouchableOpacity>
        </View>

        {/* ── Coins ── */}
        <View style={s.tiles}>
          <CoinTile
            emoji="🪙" bg="#EDE9FE" kicker="PCOIN"
            value={pcoinBalance} sub="Use at any turf"
            loading={walletLoading}
            onPress={() => router.push("/(tabs)/wallet" as any)}
          />
          <CoinTile
            emoji="🎟️" bg="#FEF3C7" kicker="VCOIN"
            value={vcoinTotal}
            sub={vcoinTurfs === 1 ? "Earned at 1 turf" : `Earned at ${vcoinTurfs} turfs`}
            loading={walletLoading}
            onPress={() => router.push("/(tabs)/wallet" as any)}
          />
        </View>

        {/* ── Account ── */}
        <View style={s.sec}>
          <Text style={s.kicker}>ACCOUNT</Text>
          <View style={s.card}>
            <Row
              first icon="person-outline" tint={GREEN} bg="#ECFDF5"
              label="Personal information"
              onPress={() => router.push("/settings/editProfile")}
            />
            <Row
              icon="location-outline" tint="#2563EB" bg="#EFF6FF"
              label="City" value={cityOnly}
              onPress={() => router.push("/city-picker" as any)}
            />
          </View>
        </View>

        {/* ── More ── */}
        <View style={s.sec}>
          <Text style={s.kicker}>MORE</Text>
          <View style={s.card}>
            <Row
              first icon="gift-outline" tint="#EA580C" bg="#FFF7ED"
              label="Share PlayOn & earn"
              onPress={handleShare}
            />
            <Row
              icon="help-circle-outline" tint="#4B5563" bg="#F3F4F6"
              label="Help & support"
              onPress={() => router.push("/support/user-support")}
            />
          </View>
        </View>

        {/* ── Log out ── */}
        <TouchableOpacity style={s.logout} onPress={handleLogout} activeOpacity={0.85}>
          <Ionicons name="log-out-outline" size={17} color="#DC2626" />
          <Text style={s.logoutTxt}>Log out</Text>
        </TouchableOpacity>

        <Text style={s.version}>Playon v1.0.1</Text>

      </ScrollView>
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: PAGE },
  center: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: PAGE },
  scroll: { paddingBottom: 110 },

  notLoggedIn:      { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: PAGE, paddingHorizontal: 32 },
  notLoggedInTitle: { fontSize: 20, fontWeight: "800", color: BRAND, marginTop: 16 },
  notLoggedInSub:   { fontSize: 14, color: "#9CA3AF", textAlign: "center", marginTop: 6, lineHeight: 21 },
  loginBtn:         { marginTop: 24, backgroundColor: BRAND, paddingHorizontal: 32, paddingVertical: 13, borderRadius: 14 },
  loginBtnTxt:      { color: "#fff", fontWeight: "700", fontSize: 15 },

  header:      { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingBottom: 14 },
  headerTitle: { flex: 1, fontSize: 21, fontWeight: "900", color: BRAND, letterSpacing: -0.4 },
  gear:        { width: 40, height: 40, borderRadius: 20, backgroundColor: "#fff", borderWidth: 1, borderColor: "#E5E7EB", alignItems: "center", justifyContent: "center" },

  // The card
  idCard: {
    marginHorizontal: 16, backgroundColor: "#fff", borderRadius: 18, padding: 16,
    overflow: "hidden",
    shadowColor: "#0B1220", shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06, shadowRadius: 10, elevation: 2,
  },
  idGlow:  { position: "absolute", top: -34, right: -34, width: 118, height: 118, borderRadius: 59, backgroundColor: GREEN, opacity: 0.05 },
  idTop:   { flexDirection: "row", alignItems: "center", gap: 14 },
  avatar:  { width: 64, height: 64, borderRadius: 32, borderWidth: 2.5, borderColor: GREEN, backgroundColor: BRAND },
  avatarFallback: { alignItems: "center", justifyContent: "center" },
  avatarInitials: { fontSize: 21, fontWeight: "900", color: "#fff" },
  name:    { fontSize: 18, fontWeight: "900", color: BRAND, letterSpacing: -0.3 },
  contact: { fontSize: 12.5, color: "#6B7280", marginTop: 3 },

  cityRow:    { flexDirection: "row", alignItems: "center", gap: 7, height: 38, marginTop: 14, paddingHorizontal: 12, backgroundColor: "#F7FAF8", borderWidth: 1, borderColor: "#E6EDE8", borderRadius: 11 },
  cityTxt:    { flex: 1, minWidth: 0, fontSize: 13, fontWeight: "700", color: BRAND },
  cityChange: { fontSize: 11.5, fontWeight: "800", color: GREEN },

  // Coins
  tiles:      { flexDirection: "row", gap: 10, marginHorizontal: 16, marginTop: 12 },
  tile:       { flex: 1, backgroundColor: "#fff", borderRadius: 16, padding: 13, shadowColor: "#0B1220", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 },
  tileHead:   { flexDirection: "row", alignItems: "center", gap: 7 },
  tileIcon:   { width: 26, height: 26, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  tileKicker: { fontSize: 10.5, fontWeight: "800", color: "#9CA3AF", letterSpacing: 0.6 },
  tileValue:  { fontSize: 20, fontWeight: "900", color: BRAND, marginTop: 7 },
  tileSpin:   { marginTop: 11, alignSelf: "flex-start" },
  tileSub:    { fontSize: 11, color: "#6B7280", marginTop: 1 },

  // Lists
  sec:    { marginHorizontal: 16, marginTop: 22 },
  kicker: { fontSize: 11, fontWeight: "800", color: "#9CA3AF", letterSpacing: 0.9, marginLeft: 4, marginBottom: 9 },
  card:   { backgroundColor: "#fff", borderRadius: 18, overflow: "hidden", shadowColor: "#0B1220", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 },

  row:      { flexDirection: "row", alignItems: "center", gap: 12, height: 56, paddingHorizontal: 14 },
  rowLine:  { borderTopWidth: 1, borderTopColor: "#F1F3F5" },
  rowIcon:  { width: 34, height: 34, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  rowLabel: { flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: "700", color: BRAND },
  rowValue: { fontSize: 13, fontWeight: "700", color: "#6B7280", maxWidth: 130 },

  logout:    { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, height: 52, marginHorizontal: 16, marginTop: 20, backgroundColor: "#fff", borderRadius: 18, shadowColor: "#0B1220", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 10, elevation: 2 },
  logoutTxt: { fontSize: 14.5, fontWeight: "800", color: "#DC2626" },

  version: { textAlign: "center", fontSize: 11.5, color: "#9CA3AF", marginTop: 14 },
});
