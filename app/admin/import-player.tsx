import {
  View,
  Text,
  TextInput,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  StatusBar,
  Platform,
  ActivityIndicator,
  Alert,
  Switch,
  Keyboard,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";

import { useState } from "react";
import { auth } from "../../firebaseConfig";
import { getIdToken } from "firebase/auth";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

// =======================================================
// 🛡️ ADMIN — IMPORT PLAYER PROFILE
// app/admin/import-player.tsx
//
// Creates a playerProfiles doc for players who come from
// other league apps and have no Playon account yet.
//
// Admin fills: name, primary sport, city, past stats, and the
// player's phone (optional). The server saves the profile
// (public: name, city, sport, stats) and keeps the number in a
// private index. When the player signs up with that number,
// an admin approves the claim and the stats move to them.
// =======================================================

const DARK  = "#0A0F1E";
const GREEN = "#16A34A";
const SERVER_URL = "https://bookora-backend-95u4.onrender.com";

// ── Sport / role config ───────────────────────────────────────────────────────
const SPORTS_LIST = [
  "Cricket", "Football", "Badminton",
  "Basketball", "Volleyball", "Pickleball",
  "Tennis", "Table Tennis",
];

function initials(name: string) {
  return (name || "?").trim().split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2);
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function ImportPlayer() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  // Identity
  const [displayName,    setDisplayName]    = useState("");
  const [phone,          setPhone]          = useState("");
  const [city,           setCity]           = useState("");

  // Sport
  const [selectedSport,  setSelectedSport]  = useState("");
  // Stats
  const [stMatches,  setStMatches]  = useState("0");
  const [stWins,     setStWins]     = useState("0");
  const [stLosses,   setStLosses]   = useState("0");
  const [stDraws,    setStDraws]    = useState("0");
  const [stRuns,     setStRuns]     = useState("0");
  const [stWickets,  setStWickets]  = useState("0");
  const [stFifties,  setStFifties]  = useState("0");
  const [stHundreds, setStHundreds] = useState("0");
  const [stGoals,    setStGoals]    = useState("0");
  const [stAssists,  setStAssists]  = useState("0");

  const isCricket  = selectedSport === "Cricket";
  const isFootball = selectedSport === "Football";

  // ── num helper ────────────────────────────────────────────────────────────
  const n = (v: string) => Math.max(0, Number(v) || 0);

  // ── Validate ──────────────────────────────────────────────────────────────
  const validate = (): boolean => {
    if (!displayName.trim()) {
      Alert.alert("Name required", "Enter the player's display name."); return false;
    }
    if (!selectedSport) {
      Alert.alert("Sport required", "Select the player's primary sport."); return false;
    }
    return true;
  };

  // ── Save ──────────────────────────────────────────────────────────────────
  const handleSave = async () => {
    if (!validate()) return;
    Keyboard.dismiss();
    setSaving(true);
    try {
      const cleanName = displayName.trim();
      const user = auth.currentUser;
      if (!user) throw new Error("Please log in again.");
      const token = await getIdToken(user);
      const r = await fetch(`${SERVER_URL}/admin/import-player`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name: cleanName, sport: selectedSport, city: city.trim(), phone: phone.trim(),
          stats: {
            matches: n(stMatches), wins: n(stWins), losses: n(stLosses), draws: n(stDraws),
            runs: n(stRuns), wickets: n(stWickets), fifties: n(stFifties), hundreds: n(stHundreds),
            goals: n(stGoals), assists: n(stAssists),
          },
        }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok || !out?.success) throw new Error(out?.error || "Could not create profile.");

      Alert.alert(
        "Profile created ✅",
        `${cleanName} is now live on the Stats screen.\n\nWhen ${cleanName} signs up on PlayOn with this phone number, you approve it and the stats move to their account.`,
        [{ text: "Create another", onPress: resetForm },
         { text: "Done", onPress: () => router.back() }]
      );
    } catch (e: any) {
      console.error("import player", e);
      Alert.alert("Error", e.message || "Could not create profile. Try again.");
    } finally { setSaving(false); }
  };

  const resetForm = () => {
    setDisplayName(""); setPhone(""); setCity("");
    setSelectedSport("");
    setStMatches("0"); setStWins("0"); setStLosses("0"); setStDraws("0");
    setStRuns("0"); setStWickets("0"); setStFifties("0"); setStHundreds("0");
    setStGoals("0"); setStAssists("0");
  };

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <View style={s.safe}>
      <StatusBar barStyle="light-content" backgroundColor={DARK} />

      {/* ── Header ── */}
       <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={20} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle}>Import Player</Text>
          <Text style={s.headerSub}>Create a profile for outside players</Text>
        </View>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 60 }}
      >
        {/* ── Info banner ── */}
        <View style={s.infoBanner}>
          <Ionicons name="information-circle-outline" size={18} color="#1D4ED8" />
          <Text style={s.infoBannerTxt}>
            This creates a public Playon profile for players from other league apps.
            They can claim it later by signing up with their phone number.
          </Text>
        </View>

        {/* ══════════════════════════════ */}
        {/* IDENTITY                       */}
        {/* ══════════════════════════════ */}
        <SectionHeader icon="person-outline" label="Identity" color="#7C3AED" />
        <View style={s.card}>

          {/* Avatar preview */}
          <View style={s.avatarPreview}>
            <View style={s.avatarCircle}>
              <Text style={s.avatarInitials}>{initials(displayName || "?")}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.avatarName}>{displayName.trim() || "Player name"}</Text>
              <Text style={s.avatarId}>
                {[city.trim(), selectedSport].filter(Boolean).join(" · ") || "City · Sport"}
              </Text>
            </View>
            {/* Imported badge */}
            <View style={s.importedBadge}>
              <Ionicons name="download-outline" size={11} color="#1D4ED8" />
              <Text style={s.importedBadgeTxt}>Imported</Text>
            </View>
          </View>

          <View style={s.divider} />

          <FieldRow label="Display name *" icon="person-outline">
            <TextInput
              style={s.fieldInput}
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="Player's full name"
              placeholderTextColor="#9CA3AF"
              maxLength={40}
            />
          </FieldRow>

          <View style={s.divider} />

          <FieldRow label="Phone number" icon="call-outline">
            <TextInput
              style={s.fieldInput}
              value={phone}
              onChangeText={setPhone}
              placeholder="98765 43210 (kept private, for claim)"
              placeholderTextColor="#9CA3AF"
              keyboardType="phone-pad"
              maxLength={15}
            />
          </FieldRow>

          <View style={s.divider} />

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

        {/* ══════════════════════════════ */}
        {/* SPORT                          */}
        {/* ══════════════════════════════ */}
        <SectionHeader icon="trophy-outline" label="Primary sport *" color="#2563EB" />
        <View style={s.card}>
          <View style={s.chipsWrap}>
            {SPORTS_LIST.map((sp) => (
              <TouchableOpacity
                key={sp}
                style={[s.chip, selectedSport === sp && s.chipActive]}
                onPress={() => setSelectedSport(sp)}
                activeOpacity={0.75}
              >
                <Text style={[s.chipTxt, selectedSport === sp && s.chipTxtActive]}>{sp}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* ══════════════════════════════ */}
        {/* PAST STATS                     */}
        {/* ══════════════════════════════ */}
        <SectionHeader
          icon="stats-chart-outline"
          label={selectedSport ? `${selectedSport} past stats` : "Past stats"}
          color="#D97706"
          hint="Enter what the player tells you"
        />
        <View style={s.card}>

          {/* Common */}
          <Text style={s.statsSubLabel}>General</Text>
          <View style={s.statsGrid}>
            <StatInput label="Matches" value={stMatches} onChange={setStMatches} />
            <StatInput label="Wins"    value={stWins}    onChange={setStWins}    />
            <StatInput label="Losses"  value={stLosses}  onChange={setStLosses}  />
            <StatInput label="Draws"   value={stDraws}   onChange={setStDraws}   />
          </View>

          {/* Cricket */}
          {isCricket && (
            <>
              <View style={s.divider} />
              <Text style={s.statsSubLabel}>Batting</Text>
              <View style={s.statsGrid}>
                <StatInput label="Runs"    value={stRuns}     onChange={setStRuns}     accent="#7C3AED" />
                <StatInput label="50s"     value={stFifties}  onChange={setStFifties}  accent="#7C3AED" />
                <StatInput label="100s"    value={stHundreds} onChange={setStHundreds} accent="#7C3AED" />
              </View>
              <View style={[s.divider, { marginTop: 12 }]} />
              <Text style={s.statsSubLabel}>Bowling</Text>
              <View style={s.statsGrid}>
                <StatInput label="Wickets" value={stWickets}  onChange={setStWickets}  accent="#16A34A" />
              </View>
            </>
          )}

          {/* Football */}
          {isFootball && (
            <>
              <View style={s.divider} />
              <Text style={s.statsSubLabel}>Attacking</Text>
              <View style={s.statsGrid}>
                <StatInput label="Goals"   value={stGoals}   onChange={setStGoals}   accent="#2563EB" />
                <StatInput label="Assists" value={stAssists} onChange={setStAssists} accent="#2563EB" />
              </View>
            </>
          )}
        </View>

        {/* ══════════════════════════════ */}
        {/* CLAIM INFO BOX                 */}
        {/* ══════════════════════════════ */}
        <View style={s.claimBox}>
          <Ionicons name="link-outline" size={18} color="#16A34A" />
          <View style={{ flex: 1 }}>
            <Text style={s.claimTitle}>How the player claims this profile</Text>
            <Text style={s.claimSub}>
              When they sign up on PlayOn with the same phone number, a request comes
              to admin. Once you approve it, all these stats move to their account.
            </Text>
          </View>
        </View>

        {/* ══════════════════════════════ */}
        {/* SAVE BUTTON                    */}
        {/* ══════════════════════════════ */}
        <View style={s.btnWrap}>
          <TouchableOpacity
            style={[s.saveBtn, saving && { opacity: 0.6 }]}
            onPress={handleSave}
            disabled={saving}
            activeOpacity={0.85}
          >
            {saving
              ? <ActivityIndicator color="#FFFFFF" />
              : <>
                  <Ionicons name="person-add-outline" size={18} color="#FFFFFF" />
                  <Text style={s.saveBtnTxt}>
                    Create Profile{displayName.trim() ? ` for ${displayName.trim().split(" ")[0]}` : ""}
                  </Text>
                </>
            }
          </TouchableOpacity>

          <TouchableOpacity style={s.cancelBtn} onPress={() => router.back()} disabled={saving}>
            <Text style={s.cancelBtnTxt}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </View>
  );
}

// ── Sub-components ─────────────────────────────────────────────────────────────

function SectionHeader({
  icon, label, color, hint,
}: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string; color: string; hint?: string;
}) {
  return (
    <View style={s.sectionHeader}>
      <View style={[s.sectionIconWrap, { backgroundColor: color + "18" }]}>
        <Ionicons name={icon} size={15} color={color} />
      </View>
      <Text style={s.sectionLabel}>{label}</Text>
      {!!hint && <Text style={s.sectionHint}> · {hint}</Text>}
    </View>
  );
}

function FieldRow({
  label, icon, children,
}: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  children: React.ReactNode;
}) {
  return (
    <View style={s.fieldRow}>
      <Ionicons name={icon} size={16} color="#9CA3AF" style={{ marginTop: 2 }} />
      <View style={{ flex: 1 }}>
        <Text style={s.fieldLabel}>{label}</Text>
        {children}
      </View>
    </View>
  );
}

function StatInput({
  label, value, onChange, accent,
}: {
  label: string; value: string;
  onChange: (v: string) => void;
  accent?: string;
}) {
  return (
    <View style={s.statBox}>
      <Text style={[s.statBoxLabel, accent && { color: accent }]}>{label}</Text>
      <TextInput
        style={[s.statBoxInput, accent && { borderColor: accent + "44", color: accent }]}
        value={value}
        onChangeText={(v) => onChange(v.replace(/[^0-9]/g, ""))}
        keyboardType="numeric"
        selectTextOnFocus
        maxLength={6}
      />
    </View>
  );
}

// ── Styles ─────────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#F4F6FA" },

  header: {
    backgroundColor: DARK, flexDirection: "row", alignItems: "center", gap: 14,
    paddingHorizontal: 16,
    paddingBottom: 18,
  },
  backBtn:     { width: 38, height: 38, borderRadius: 12, backgroundColor: "rgba(255,255,255,0.08)", justifyContent: "center", alignItems: "center" },
  headerTitle: { color: "#FFFFFF", fontSize: 18, fontWeight: "900" },
  headerSub:   { color: "#9CA3AF", fontSize: 12, marginTop: 2 },

  infoBanner: {
    flexDirection: "row", alignItems: "flex-start", gap: 10,
    backgroundColor: "#EFF6FF", borderRadius: 14, padding: 14,
    margin: 16, borderWidth: 1, borderColor: "#BFDBFE",
  },
  infoBannerTxt: { fontSize: 13, color: "#1D4ED8", fontWeight: "500", flex: 1, lineHeight: 19 },

  sectionHeader:   { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 8 },
  sectionIconWrap: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  sectionLabel:    { fontSize: 13, fontWeight: "800", color: DARK },
  sectionHint:     { fontSize: 12, color: "#9CA3AF" },

  card: {
    marginHorizontal: 16, backgroundColor: "#FFFFFF",
    borderRadius: 16, borderWidth: 1, borderColor: "#E5E7EB",
    paddingHorizontal: 16, paddingVertical: 14,
  },

  // Avatar preview
  avatarPreview:   { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  avatarCircle:    { width: 48, height: 48, borderRadius: 24, backgroundColor: "#7C3AED", alignItems: "center", justifyContent: "center" },
  avatarInitials:  { color: "#FFFFFF", fontWeight: "900", fontSize: 18 },
  avatarName:      { fontSize: 15, fontWeight: "800", color: DARK },
  avatarId:        { fontSize: 12, color: "#6B7280", marginTop: 2 },
  importedBadge:   { flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#EFF6FF", borderRadius: 10, paddingHorizontal: 8, paddingVertical: 4 },
  importedBadgeTxt:{ fontSize: 11, fontWeight: "700", color: "#1D4ED8" },

  fieldRow:         { paddingVertical: 10, flexDirection: "row", gap: 12, alignItems: "flex-start" },
  fieldLabel:       { fontSize: 11, fontWeight: "700", color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 5 },
  fieldInput:       { fontSize: 15, color: DARK, fontWeight: "500", paddingVertical: 0 },
  fieldInputMulti:  { minHeight: 56, lineHeight: 22 },
  divider:          { height: 1, backgroundColor: "#F3F4F6", marginVertical: 4 },

  idRow:    { flexDirection: "row", alignItems: "center", gap: 4 },
  atSign:   { fontSize: 15, fontWeight: "700", color: "#9CA3AF" },
  idError:  { fontSize: 12, color: "#EF4444", marginTop: 4 },
  idHint:   { fontSize: 11, color: "#9CA3AF", marginTop: 3, lineHeight: 16 },

  chipsWrap:      { flexDirection: "row", flexWrap: "wrap", gap: 8, paddingVertical: 6 },
  chip:           { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, borderWidth: 1, borderColor: "#E5E7EB", backgroundColor: "#F9FAFB" },
  chipActive:     { backgroundColor: "#DCFCE7", borderColor: GREEN },
  chipTxt:        { fontSize: 13, fontWeight: "600", color: "#6B7280" },
  chipTxtActive:  { color: "#15803D" },
  chipGroupLabel: { fontSize: 11, fontWeight: "700", color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 8 },

  statsGrid:     { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingVertical: 8 },
  statsSubLabel: { fontSize: 11, fontWeight: "700", color: "#9CA3AF", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 4 },
  statBox:       { alignItems: "center", minWidth: 72 },
  statBoxLabel:  { fontSize: 11, fontWeight: "700", color: "#6B7280", textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 6 },
  statBoxInput: {
    fontSize: 22, fontWeight: "900", color: DARK, textAlign: "center",
    width: 80, borderWidth: 1.5, borderColor: "#E5E7EB",
    borderRadius: 12, paddingVertical: 8, paddingHorizontal: 4,
    backgroundColor: "#F9FAFB",
  },

  claimBox: {
    flexDirection: "row", alignItems: "flex-start", gap: 10,
    backgroundColor: "#F0FDF4", borderRadius: 14, padding: 14,
    marginHorizontal: 16, marginTop: 20,
    borderWidth: 1, borderColor: "#BBF7D0",
  },
  claimTitle: { fontSize: 13, fontWeight: "800", color: "#15803D", marginBottom: 4 },
  claimSub:   { fontSize: 12, color: "#15803D", lineHeight: 18, opacity: 0.85 },

  btnWrap: { marginHorizontal: 16, marginTop: 24, gap: 10 },
  saveBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: GREEN, borderRadius: 14, paddingVertical: 15,
  },
  saveBtnTxt: { fontSize: 15, fontWeight: "800", color: "#FFFFFF" },
  cancelBtn:  { alignItems: "center", paddingVertical: 13, borderRadius: 14, borderWidth: 1, borderColor: "#E5E7EB", backgroundColor: "#FFFFFF" },
  cancelBtnTxt: { fontSize: 15, fontWeight: "600", color: "#6B7280" },
});