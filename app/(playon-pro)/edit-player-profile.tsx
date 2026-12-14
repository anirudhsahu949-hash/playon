import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  Platform,
  ActivityIndicator,
  Alert,
  Switch,
  Keyboard,
} from "react-native";
import { useEffect, useState, useCallback } from "react";
import { db, auth } from "../../firebaseConfig";
import { doc, getDoc, updateDoc, serverTimestamp } from "firebase/firestore";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

// =======================================================
// ✏️ EDIT PLAYER PROFILE  (app/(playon-pro)/edit-player-profile.tsx)
//
// Edits playerProfiles/{uid}: only what other players see.
//   Display name   → playerProfiles + users
//   City           → playerProfiles
//   Sports (chips) → playerProfiles  (first = primary)
//   Public profile → playerProfiles  (isPublic toggle)
// Phone stays private in users/{uid}; it is never shown here.
// =======================================================

const GREEN  = "#16A34A";
const PURPLE = "#7C3AED";
const DARK   = "#0B1220";

// ── Sport / role config ───────────────────────────────────────────────────────
const SPORTS_LIST = [
  "Cricket", "Football", "Badminton", "Pickleball", "Swimming",
  "Basketball", "Volleyball", "Tennis", "Table Tennis",
];

function initials(name: string) {
  return (name || "?").trim().split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2);
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function EditPlayerProfile() {
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving,  setSaving]  = useState(false);

  // Profile fields
  const [displayName,   setDisplayName]   = useState("");
  const [city,          setCity]          = useState("");
  const [selectedSports,setSelectedSports]= useState<string[]>([]);
  const [isPublic,      setIsPublic]      = useState(true);

  const primary   = selectedSports[0] || "";

  // ── Load ──────────────────────────────────────────────────────────────────
  const load = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) { setLoading(false); return; }
    try {
      const snap = await getDoc(doc(db, "playerProfiles", uid));
      if (!snap.exists()) {
        Alert.alert("No profile", "Open your player profile once, then try again.");
        router.back();
        return;
      }
      const d = snap.data();
      setDisplayName(d.displayName || "");
      setCity(d.city || "");
      setSelectedSports(Array.isArray(d.sports) ? d.sports : []);
      setIsPublic(d.isPublic !== false); // default public
    } catch (e) {
      console.error("load profile", e);
      Alert.alert("Error", "Could not load your profile.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  // ── Sport toggle ──────────────────────────────────────────────────────────
  const toggleSport = (sp: string) => {
    setSelectedSports((prev) => {
      const next = prev.includes(sp)
        ? prev.filter((x) => x !== sp)
        : [...prev, sp];
      return next;
    });
  };

  // ── Validate ──────────────────────────────────────────────────────────────
  const validate = (): boolean => {
    if (!displayName.trim()) {
      Alert.alert("Name required", "Enter your display name."); return false;
    }
    if (selectedSports.length === 0) {
      Alert.alert("Sport required", "Select at least one sport."); return false;
    }
    return true;
  };

  // ── Save ──────────────────────────────────────────────────────────────────
  const handleSave = async () => {
    if (!validate()) return;
    Keyboard.dismiss();
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    setSaving(true);
    try {
      const cleanName = displayName.trim();

      // Update playerProfiles/{uid}
      await updateDoc(doc(db, "playerProfiles", uid), {
        displayName:      cleanName,
        displayNameLower: cleanName.toLowerCase(),
        city:             city.trim(),
        sports:           selectedSports,
        isPublic,
        updatedAt:        serverTimestamp(),
      });

      // Sync displayName back to users/{uid} so the main app stays in sync
      await updateDoc(doc(db, "users", uid), {
        name: cleanName,
      });

      Alert.alert("Saved ✅", "Your player profile has been updated.", [
        { text: "OK", onPress: () => router.back() },
      ]);
    } catch (e: any) {
      console.error("save profile", e);
      Alert.alert("Error", e.message || "Could not save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  // ── Loading ───────────────────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={[s.root, s.center]}>
        <StatusBar barStyle="dark-content" backgroundColor="#F8F9FB" />
        <ActivityIndicator color={GREEN} size="large" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle="dark-content" backgroundColor="#F8F9FB" />

      {/* ── Top bar ── */}
      <View style={s.topBar}>
        <TouchableOpacity onPress={() => router.back()} style={s.backBtn} hitSlop={10}>
          <Ionicons name="chevron-back" size={22} color={DARK} />
        </TouchableOpacity>
        <Text style={s.topTitle}>Edit Profile</Text>
        {/* Save shortcut in header */}
        <TouchableOpacity
          collapsable={false}
          onPress={handleSave}
          disabled={saving}
          style={[s.headerSaveBtn, saving && { opacity: 0.5 }]}
        >
          {saving
            ? <ActivityIndicator size="small" color={GREEN} />
            : <Text style={s.headerSaveTxt}>Save</Text>
          }
        </TouchableOpacity>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 60 }}
      >
        {/* ── Avatar preview ── */}
        <View style={s.avatarSection}>
          <View style={s.avatar}>
            <Text style={s.avatarTxt}>{initials(displayName || "?")}</Text>
          </View>
        </View>

        {/* ════════════════════════════════ */}
        {/* SECTION 1 — Identity            */}
        {/* ════════════════════════════════ */}
        <SectionLabel label="Identity" />

        <View style={s.card}>
          {/* Display name */}
          <FieldRow
            label="Display name"
            icon="person-outline"
            required
          >
            <TextInput
              style={s.fieldInput}
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Your full name"
              placeholderTextColor="#9CA3AF"
              maxLength={40}
            />
          </FieldRow>

          <Divider />

          {/* City */}
          <FieldRow label="City" icon="location-outline">
            <TextInput
              style={s.fieldInput}
              value={city}
              onChangeText={setCity}
              placeholder="e.g. Amravati"
              placeholderTextColor="#9CA3AF"
              maxLength={40}
            />
          </FieldRow>
        </View>

        {/* ════════════════════════════════ */}
        {/* SECTION 2 — Sports              */}
        {/* ════════════════════════════════ */}
        <SectionLabel label="Sports you play" hint="First selected = primary sport" />

        <View style={s.card}>
          <View style={s.chipsWrap}>
            {SPORTS_LIST.map((sp) => {
              const active    = selectedSports.includes(sp);
              const isPrimary = selectedSports[0] === sp;
              return (
                <TouchableOpacity
                  key={sp}
                  style={[s.chip, active && s.chipActive]}
                  onPress={() => toggleSport(sp)}
                  activeOpacity={0.75}
                >
                  {isPrimary && <Ionicons name="star" size={11} color="#15803D" />}
                  <Text style={[s.chipTxt, active && s.chipTxtActive]}>
                    {sp}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {selectedSports.length > 0 && (
            <Text style={s.primaryHint}>
              Primary sport: <Text style={{ color: GREEN, fontWeight: "700" }}>{primary}</Text>
              {" — your stats card shows this sport"}
            </Text>
          )}
        </View>

        {/* ════════════════════════════════ */}
        {/* SECTION 5 — Privacy             */}
        {/* ════════════════════════════════ */}
        <SectionLabel label="Privacy" />

        <View style={s.card}>
          <View style={s.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={s.switchLabel}>Public profile</Text>
              <Text style={s.switchSub}>
                {isPublic
                  ? "Anyone can view your stats and profile on the Stats screen"
                  : "Your profile is hidden from the Stats leaderboard and search"
                }
              </Text>
            </View>
            <Switch
              value={isPublic}
              onValueChange={setIsPublic}
              trackColor={{ false: "#E5E7EB", true: "#BBF7D0" }}
              thumbColor={isPublic ? GREEN : "#9CA3AF"}
            />
          </View>
        </View>

        {/* ════════════════════════════════ */}
        {/* Save button                      */}
        {/* ════════════════════════════════ */}
        <View style={s.btnWrap}>
          <TouchableOpacity
            collapsable={false}
            style={[s.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.85}
          >
            {saving
              ? <ActivityIndicator color="#fff" />
              : <>
                  <Ionicons name="checkmark-circle-outline" size={18} color="#fff" />
                  <Text style={s.saveBtnTxt}>Save Changes</Text>
                </>
            }
          </TouchableOpacity>

          <TouchableOpacity
            style={s.cancelBtn}
            onPress={() => router.back()}
            disabled={saving}
          >
            <Text style={s.cancelBtnTxt}>Cancel</Text>
          </TouchableOpacity>
        </View>

      </ScrollView>
    </SafeAreaView>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function SectionLabel({ label, hint }: { label: string; hint?: string }) {
  return (
    <View style={s.sectionLabelWrap}>
      <Text style={s.sectionLabel}>{label.toUpperCase()}</Text>
      {!!hint && <Text style={s.sectionHint}>{hint}</Text>}
    </View>
  );
}

function FieldRow({
  label, icon, required, children,
}: {
  label: string; icon: keyof typeof Ionicons.glyphMap;
  required?: boolean; children: React.ReactNode;
}) {
  return (
    <View style={s.fieldRow}>
      <View style={s.fieldRowLeft}>
        <Ionicons name={icon} size={16} color="#9CA3AF" />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.fieldLabel}>
          {label}
          {required && <Text style={{ color: GREEN }}> *</Text>}
        </Text>
        {children}
      </View>
    </View>
  );
}

function Divider() {
  return <View style={s.divider} />;
}

// ── Styles ─────────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: "#F9FAFB" },
  center: { alignItems: "center", justifyContent: "center" },

  // Top bar
  topBar: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) + 8 : 8,
    paddingBottom: 12,
    backgroundColor: "#F9FAFB",
  },
  backBtn:      { width: 36, height: 36, borderRadius: 18, backgroundColor: "#fff", alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: "#E5E7EB" },
  topTitle:     { fontSize: 17, fontWeight: "800", color: DARK },
  headerSaveBtn:{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: 20, backgroundColor: "#F0FDF4", borderWidth: 1, borderColor: "#BBF7D0" },
  headerSaveTxt:{ fontSize: 14, fontWeight: "800", color: GREEN },

  // Avatar
  avatarSection: { alignItems: "center", paddingVertical: 20 },
  avatar: {
    width: 80, height: 80, borderRadius: 40, backgroundColor: PURPLE,
    alignItems: "center", justifyContent: "center",
    borderWidth: 3, borderColor: "#EDE9FE", marginBottom: 10,
  },
  avatarTxt: { color: "#fff", fontWeight: "900", fontSize: 26 },
  // Section label
  sectionLabelWrap: { paddingHorizontal: 16, paddingTop: 20, paddingBottom: 6 },
  sectionLabel:     { fontSize: 11, fontWeight: "700", color: "#9CA3AF", letterSpacing: 0.6 },
  sectionHint:      { fontSize: 11, color: "#9CA3AF", marginTop: 2 },

  // Card
  card: {
    marginHorizontal: 16,
    backgroundColor: "#fff",
    borderRadius: 16,
    borderWidth: 1, borderColor: "#F3F4F6",
    paddingHorizontal: 16, paddingVertical: 12,
  },

  // Field row inside card
  fieldRow: {
    flexDirection: "row", alignItems: "flex-start", gap: 12,
    paddingVertical: 10,
  },
  fieldRowLeft: { width: 22, paddingTop: 2 },
  fieldLabel:   { fontSize: 11, fontWeight: "700", color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 4 },
  fieldInput:   { fontSize: 15, color: DARK, fontWeight: "500", paddingVertical: 0, paddingHorizontal: 0 },

  divider: { height: 1, backgroundColor: "#F3F4F6", marginVertical: 2 },

  // Chips
  chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 6 },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 4,
    paddingHorizontal: 12, paddingVertical: 7,
    borderRadius: 20, borderWidth: 1,
    borderColor: "#E5E7EB", backgroundColor: "#F9FAFB",
  },
  chipActive:    { backgroundColor: "#DCFCE7", borderColor: GREEN },
  chipTxt:       { fontSize: 13, fontWeight: "600", color: "#6B7280" },
  chipTxtActive: { color: "#15803D" },
  primaryHint:   { fontSize: 12, color: "#9CA3AF", marginTop: 8, lineHeight: 17 },

  // Privacy switch
  switchRow:  { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 6 },
  switchLabel:{ fontSize: 15, fontWeight: "700", color: DARK, marginBottom: 3 },
  switchSub:  { fontSize: 12, color: "#6B7280", lineHeight: 17 },

  // Buttons
  btnWrap: { marginHorizontal: 16, marginTop: 28, gap: 10 },
  saveBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: GREEN, borderRadius: 14, paddingVertical: 15,
  },
  saveBtnTxt: { fontSize: 15, fontWeight: "800", color: "#fff" },
  cancelBtn: {
    alignItems: "center", justifyContent: "center",
    paddingVertical: 13, borderRadius: 14,
    borderWidth: 1, borderColor: "#E5E7EB", backgroundColor: "#fff",
  },
  cancelBtnTxt: { fontSize: 15, fontWeight: "600", color: "#6B7280" },
});