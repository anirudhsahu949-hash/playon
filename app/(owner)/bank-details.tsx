// app/(owner)/bank-details.tsx
// ─────────────────────────────────────────────────────────────────────────────
// The bank form, lifted out of the modal that used to live inside profile.tsx.
// Same four fields and the same validation; what it adds is telling the owner
// where the money goes right now, and that editing sends the account back for
// checking — which today they only find out after saving, when payouts stop.
// ─────────────────────────────────────────────────────────────────────────────

import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { useEffect, useState } from "react";
import {
  ActivityIndicator, Alert, KeyboardAvoidingView, Platform, ScrollView,
  StatusBar, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { auth, db } from "../../firebaseConfig";

const C = {
  BRAND: "#15803D", ON_BRAND: "#DCFCE7",
  PAGE: "#F1F4F7", CARD: "#FFFFFF", LINE: "#E5E7EB", SOFT: "#F5F7FA",
  INK: "#0F172A", MUTE: "#64748B", FAINT: "#94A3B8",
  GREEN_L: "#F0FDF4", GREEN_M: "#DCFCE7", GREEN_D: "#15803D",
  AMBER_L: "#FFFBEB", AMBER_B: "#FDE68A", AMBER_D: "#92400E", AMBER: "#B45309",
};

type Banking = {
  accountNo?: string; ifsc?: string; name?: string;
  upi?: string | null; verified?: boolean;
};

export default function BankDetails() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving]   = useState(false);
  const [base, setBase]       = useState<Banking | null>(null);

  const [name, setName]       = useState("");
  const [account, setAccount] = useState("");
  const [ifsc, setIfsc]       = useState("");
  const [upi, setUpi]         = useState("");

  useEffect(() => {
    (async () => {
      const uid = auth.currentUser?.uid;
      if (!uid) { setLoading(false); return; }
      try {
        const snap = await getDoc(doc(db, "users", uid));
        const b: Banking | null = snap.exists() ? (snap.data() as any)?.banking ?? null : null;
        setBase(b);
        setName(b?.name || "");
        setAccount(b?.accountNo || "");
        setIfsc(b?.ifsc || "");
        setUpi(b?.upi || "");
      } catch {
        Alert.alert("Could not load", "Your bank details did not load. Pull back and try again.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const dirty =
    name.trim()    !== (base?.name || "") ||
    account.trim() !== (base?.accountNo || "") ||
    ifsc.trim().toUpperCase() !== (base?.ifsc || "") ||
    upi.trim()     !== (base?.upi || "");

  // Same rules the modal used, kept word for word so nothing that saved before
  // starts failing now.
  const validate = (): string | null => {
    const acc = account.trim();
    const code = ifsc.trim().toUpperCase();
    const who = name.trim();
    if (!acc || acc.length < 9) return "Account number must be at least 9 digits";
    if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(code)) return "Invalid IFSC code (e.g., SBIN0001234)";
    if (!who || who.length < 3) return "Account holder name required";
    return null;
  };

  const discard = () => {
    setName(base?.name || "");
    setAccount(base?.accountNo || "");
    setIfsc(base?.ifsc || "");
    setUpi(base?.upi || "");
  };

  const save = async () => {
    const problem = validate();
    if (problem) return Alert.alert("Check this first", problem);

    setSaving(true);
    try {
      const uid = auth.currentUser?.uid;
      if (!uid) throw new Error("Not authenticated");
      const next: Banking = {
        accountNo: account.trim(),
        ifsc: ifsc.trim().toUpperCase(),
        name: name.trim(),
        upi: upi.trim() || null,
        verified: false,
      };
      await updateDoc(doc(db, "users", uid), { banking: { ...next, updatedAt: new Date() } });
      setBase(next);
      Alert.alert("Saved", "We'll check the account and start payouts to it once it clears.");
    } catch (e: any) {
      Alert.alert("Could not save", e?.message || "Please try again.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={[s.root, { justifyContent: "center", alignItems: "center" }]}>
        <ActivityIndicator size="large" color={C.BRAND} />
      </View>
    );
  }

  const lastFour = base?.accountNo ? base.accountNo.slice(-4) : "";

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.BRAND} />

      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.kicker}>ACCOUNT</Text>
          <Text style={s.title}>Bank details</Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={[s.body, { paddingBottom: dirty || saving ? 140 : 40 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {!!base && (
            <View style={s.strip}>
              <View style={s.stripIcon}>
                <Ionicons name="card-outline" size={21} color="#4ADE80" />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.stripLabel}>PAYOUTS GO TO</Text>
                <Text style={s.stripValue} numberOfLines={1}>
                  {base.ifsc ? `${base.ifsc.slice(0, 4)} · ` : ""}****{lastFour}
                </Text>
              </View>
              <Text style={base.verified ? s.tagOk : s.tagWait}>
                {base.verified ? "✓ Verified" : "Checking"}
              </Text>
            </View>
          )}

          <View style={s.card}>
            <Field label="Account holder name" value={name} onChange={setName}
              placeholder="Your name as per bank records"
              hint="Exactly as it appears in your bank records" />

            <Field label="Account number" value={account} onChange={setAccount}
              placeholder="123456789012" keyboardType="number-pad" maxLength={18}
              hint="9–18 digits, no spaces" />

            <Field label="IFSC code" value={ifsc} onChange={(v) => setIfsc(v.toUpperCase())}
              placeholder="SBIN0001234" autoCapitalize="characters" maxLength={11}
              hint="4 letters, then 0, then 6 more" />

            <Field label="UPI address · optional" value={upi} onChange={setUpi}
              placeholder="yourname@bankname" autoCapitalize="none" last />
          </View>

          <View style={s.warn}>
            <Ionicons name="time-outline" size={16} color={C.AMBER} />
            <Text style={s.warnTxt}>
              Changing any of these sends the account back for checking. Payouts pause until it
              clears, usually the same day.
            </Text>
          </View>

          <View style={s.safe}>
            <Ionicons name="shield-checkmark-outline" size={16} color="#059669" />
            <Text style={s.safeTxt}>
              Used only to send you your settlement money. Never shown to players.
            </Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>

      {(dirty || saving) && (
        <View style={[s.saveBar, { paddingBottom: insets.bottom + 14 }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.saveState}>Unsaved changes</Text>
            <Text style={s.saveSummary} numberOfLines={1}>
              {base ? "Will need checking again" : "New account"}
            </Text>
          </View>
          <TouchableOpacity style={[s.ghostBtn, saving && { opacity: 0.5 }]} onPress={discard} disabled={saving}>
            <Text style={s.ghostTxt}>Discard</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[s.saveBtn, saving && { opacity: 0.5 }]} onPress={save} disabled={saving}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveTxt}>Save</Text>}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

function Field({ label, value, onChange, placeholder, hint, keyboardType, maxLength, autoCapitalize, last }: {
  label: string; value: string; onChange: (v: string) => void; placeholder: string;
  hint?: string; keyboardType?: any; maxLength?: number; autoCapitalize?: any; last?: boolean;
}) {
  return (
    <View style={last ? undefined : { marginBottom: 14 }}>
      <Text style={s.label}>{label}</Text>
      <TextInput
        style={s.input}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={C.FAINT}
        keyboardType={keyboardType}
        maxLength={maxLength}
        autoCapitalize={autoCapitalize}
      />
      {!!hint && <Text style={s.hint}>{hint}</Text>}
    </View>
  );
}

const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.PAGE },
  header: { backgroundColor: C.BRAND, paddingHorizontal: 16, paddingBottom: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  backBtn:{ width: 44, height: 44, borderRadius: 13, backgroundColor: "rgba(255,255,255,0.14)", justifyContent: "center", alignItems: "center" },
  kicker: { fontSize: 10.5, letterSpacing: 1.3, fontWeight: "800", color: C.ON_BRAND },
  title:  { fontSize: 21, fontWeight: "900", color: "#fff" },

  body:   { padding: 16, gap: 14 },

  strip:      { flexDirection: "row", alignItems: "center", gap: 13, backgroundColor: C.INK, borderRadius: 18, padding: 15 },
  stripIcon:  { width: 44, height: 44, borderRadius: 13, backgroundColor: "rgba(255,255,255,0.1)", justifyContent: "center", alignItems: "center" },
  stripLabel: { fontSize: 10.5, letterSpacing: 1, fontWeight: "800", color: "#94A3B8" },
  stripValue: { fontSize: 15, fontWeight: "800", color: "#fff", marginTop: 3 },
  tagOk:      { fontSize: 11, fontWeight: "800", color: C.GREEN_D, backgroundColor: C.GREEN_M, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, overflow: "hidden" },
  tagWait:    { fontSize: 11, fontWeight: "800", color: C.AMBER_D, backgroundColor: "#FEF3C7", borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5, overflow: "hidden" },

  card:  { backgroundColor: C.CARD, borderRadius: 20, borderWidth: 1, borderColor: C.LINE, padding: 16 },
  label: { fontSize: 11, fontWeight: "700", color: "#6A7E8B", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 },
  input: { backgroundColor: C.SOFT, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 14.5, fontWeight: "600", color: C.INK },
  hint:  { fontSize: 11.5, color: C.FAINT, marginTop: 6 },

  warn:    { flexDirection: "row", gap: 9, backgroundColor: C.AMBER_L, borderWidth: 1, borderColor: C.AMBER_B, borderRadius: 13, padding: 13, alignItems: "flex-start" },
  warnTxt: { flex: 1, fontSize: 12.5, fontWeight: "600", color: C.AMBER_D, lineHeight: 18 },
  safe:    { flexDirection: "row", gap: 9, backgroundColor: C.GREEN_L, borderRadius: 13, padding: 13, alignItems: "flex-start" },
  safeTxt: { flex: 1, fontSize: 12.5, fontWeight: "600", color: "#166534", lineHeight: 18 },

  saveBar:    { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#fff", borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 13, flexDirection: "row", alignItems: "center", gap: 10, shadowColor: "#0F172A", shadowOpacity: 0.12, shadowRadius: 20, shadowOffset: { width: 0, height: -4 }, elevation: 12 },
  saveState:  { fontSize: 12, fontWeight: "800", color: C.AMBER },
  saveSummary:{ fontSize: 11.5, fontWeight: "600", color: C.MUTE, marginTop: 1 },
  ghostBtn:   { height: 46, paddingHorizontal: 15, borderRadius: 13, borderWidth: 1, borderColor: "#E2E8F0", justifyContent: "center" },
  ghostTxt:   { fontSize: 14, fontWeight: "800", color: "#334155" },
  saveBtn:    { height: 46, paddingHorizontal: 22, borderRadius: 13, backgroundColor: C.BRAND, justifyContent: "center", alignItems: "center", minWidth: 86 },
  saveTxt:    { fontSize: 15, fontWeight: "800", color: "#fff" },
});
