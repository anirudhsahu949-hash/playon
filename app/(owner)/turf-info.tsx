// app/(owner)/turf-info.tsx
// ─────────────────────────────────────────────────────────────────────────────
// Until now an owner could not change a turf's name or location anywhere in the
// app — only admin/turfs.tsx could, so a wrong name meant a phone call. These
// are the two fields that are safe for an owner to own; photos, sports and the
// map pin stay with the PlayOn team and the note at the bottom says so.
//
// Every turf sits on this one screen rather than a list you tap into: with two
// fields each, a second level would be more tapping than typing.
// ─────────────────────────────────────────────────────────────────────────────

import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { collection, doc, getDocs, query, updateDoc, where } from "firebase/firestore";
import { useEffect, useMemo, useState } from "react";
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
  GREEN: "#22C55E", GREEN_L: "#F0FDF4", GREEN_D: "#15803D",
  AMBER: "#B45309",
};

type Row = { id: string; name: string; location: string; active: boolean };

export default function TurfInfo() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving]   = useState(false);
  const [base, setBase]       = useState<Row[]>([]);
  const [rows, setRows]       = useState<Row[]>([]);

  useEffect(() => {
    (async () => {
      const uid = auth.currentUser?.uid;
      if (!uid) { setLoading(false); return; }
      try {
        const snap = await getDocs(query(collection(db, "turfs"), where("ownerId", "==", uid)));
        const list: Row[] = snap.docs.map(d => {
          const t = d.data() as any;
          return {
            id: d.id,
            name: t.name || "",
            location: t.location || "",
            active: t.active !== false,
          };
        });
        setBase(list);
        setRows(list);
      } catch {
        Alert.alert("Could not load", "Your turfs did not load. Pull back and try again.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Which turfs actually changed — also what the save bar summarises.
  const changed = useMemo(
    () => rows.filter(r => {
      const was = base.find(b => b.id === r.id);
      return was && (was.name !== r.name.trim() || was.location !== r.location.trim());
    }),
    [rows, base],
  );
  const dirty = changed.length > 0;

  const summary = useMemo(() => {
    if (!changed.length) return "";
    if (changed.length > 1) return `${changed.length} turfs`;
    const r = changed[0];
    const was = base.find(b => b.id === r.id)!;
    return was.name !== r.name.trim() ? `${was.name} → ${r.name.trim()}` : `${was.name} · location`;
  }, [changed, base]);

  const edit = (id: string, key: "name" | "location", value: string) =>
    setRows(prev => prev.map(r => (r.id === id ? { ...r, [key]: value } : r)));

  const save = async () => {
    const blank = changed.find(r => !r.name.trim());
    if (blank) return Alert.alert("Name needed", "A turf cannot be saved without a name.");

    setSaving(true);
    try {
      await Promise.all(changed.map(r =>
        updateDoc(doc(db, "turfs", r.id), { name: r.name.trim(), location: r.location.trim() })
      ));
      setBase(rows.map(r => ({ ...r, name: r.name.trim(), location: r.location.trim() })));
      setRows(rows.map(r => ({ ...r, name: r.name.trim(), location: r.location.trim() })));
      Alert.alert("Saved", "Players will see the new details the next time they open your turf.");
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

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={C.BRAND} />

      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={20} color="#fff" />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.kicker}>ACCOUNT</Text>
          <Text style={s.title}>Turf information</Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={[s.body, { paddingBottom: dirty || saving ? 140 : 40 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {rows.length === 0 ? (
            <View style={s.empty}>
              <Ionicons name="football-outline" size={40} color="#D1D5DB" />
              <Text style={s.emptyTitle}>No turfs yet</Text>
              <Text style={s.emptySub}>Once a turf is live on PlayOn you can change its name and location here.</Text>
            </View>
          ) : (
            <>
              <Text style={s.intro}>
                The name and location players see when your turf comes up in search.
              </Text>

              {rows.map(r => {
                const was = base.find(b => b.id === r.id);
                const touched = !!was && (was.name !== r.name.trim() || was.location !== r.location.trim());
                return (
                  <View key={r.id} style={[s.card, touched && s.cardTouched]}>
                    <View style={s.turfHead}>
                      <View style={s.turfIcon}>
                        <Ionicons name="football-outline" size={17} color={C.GREEN} />
                      </View>
                      <Text style={s.turfName} numberOfLines={1}>{was?.name || "Turf"}</Text>
                      {r.active && <Text style={s.live}>Live</Text>}
                    </View>

                    <Text style={s.label}>Turf name</Text>
                    <TextInput
                      style={[s.input, { marginBottom: 14 }]}
                      value={r.name}
                      onChangeText={v => edit(r.id, "name", v)}
                      placeholder="What players should see"
                      placeholderTextColor={C.FAINT}
                    />

                    <Text style={s.label}>Location</Text>
                    <TextInput
                      style={s.input}
                      value={r.location}
                      onChangeText={v => edit(r.id, "location", v)}
                      placeholder="Area, city"
                      placeholderTextColor={C.FAINT}
                    />
                  </View>
                );
              })}

              <View style={s.note}>
                <Ionicons name="information-circle-outline" size={16} color="#475569" />
                <Text style={s.noteTxt}>
                  Photos, sports and the map pin are set by the PlayOn team. Message us and we'll
                  change them for you.
                </Text>
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {(dirty || saving) && (
        <View style={[s.saveBar, { paddingBottom: insets.bottom + 14 }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.saveState}>Unsaved changes</Text>
            <Text style={s.saveSummary} numberOfLines={1}>{summary}</Text>
          </View>
          <TouchableOpacity style={[s.ghostBtn, saving && { opacity: 0.5 }]} onPress={() => setRows(base)} disabled={saving}>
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

const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: C.PAGE },
  header: { backgroundColor: C.BRAND, paddingHorizontal: 16, paddingBottom: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  backBtn:{ width: 44, height: 44, borderRadius: 13, backgroundColor: "rgba(255,255,255,0.14)", justifyContent: "center", alignItems: "center" },
  kicker: { fontSize: 10.5, letterSpacing: 1.3, fontWeight: "800", color: C.ON_BRAND },
  title:  { fontSize: 21, fontWeight: "900", color: "#fff" },

  body:  { padding: 16, gap: 14 },
  intro: { fontSize: 13, color: C.MUTE, lineHeight: 19 },

  card:        { backgroundColor: C.CARD, borderRadius: 20, borderWidth: 1, borderColor: C.LINE, padding: 16 },
  cardTouched: { borderWidth: 1.5, borderColor: C.GREEN },
  turfHead:    { flexDirection: "row", alignItems: "center", gap: 10, paddingBottom: 14, marginBottom: 14, borderBottomWidth: 1, borderBottomColor: "#F1F4F7" },
  turfIcon:    { width: 36, height: 36, borderRadius: 11, backgroundColor: C.GREEN_L, justifyContent: "center", alignItems: "center" },
  turfName:    { flex: 1, fontSize: 15, fontWeight: "800", color: C.INK },
  live:        { fontSize: 11, fontWeight: "700", color: C.GREEN_D, backgroundColor: C.GREEN_L, borderRadius: 999, paddingHorizontal: 9, paddingVertical: 4, overflow: "hidden" },

  label: { fontSize: 11, fontWeight: "700", color: "#6A7E8B", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 },
  input: { backgroundColor: C.SOFT, borderRadius: 12, paddingHorizontal: 14, paddingVertical: 13, fontSize: 14.5, fontWeight: "600", color: C.INK },

  note:    { flexDirection: "row", gap: 9, backgroundColor: C.SOFT, borderRadius: 13, padding: 13, alignItems: "flex-start" },
  noteTxt: { flex: 1, fontSize: 12.5, fontWeight: "600", color: "#475569", lineHeight: 18 },

  empty:      { alignItems: "center", paddingTop: 70, paddingHorizontal: 30, gap: 10 },
  emptyTitle: { fontSize: 17, fontWeight: "800", color: "#374151" },
  emptySub:   { fontSize: 13.5, color: C.FAINT, textAlign: "center", lineHeight: 20 },

  saveBar:    { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#fff", borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 13, flexDirection: "row", alignItems: "center", gap: 10, shadowColor: "#0F172A", shadowOpacity: 0.12, shadowRadius: 20, shadowOffset: { width: 0, height: -4 }, elevation: 12 },
  saveState:  { fontSize: 12, fontWeight: "800", color: C.AMBER },
  saveSummary:{ fontSize: 11.5, fontWeight: "600", color: C.MUTE, marginTop: 1 },
  ghostBtn:   { height: 46, paddingHorizontal: 15, borderRadius: 13, borderWidth: 1, borderColor: "#E2E8F0", justifyContent: "center" },
  ghostTxt:   { fontSize: 14, fontWeight: "800", color: "#334155" },
  saveBtn:    { height: 46, paddingHorizontal: 22, borderRadius: 13, backgroundColor: C.BRAND, justifyContent: "center", alignItems: "center", minWidth: 86 },
  saveTxt:    { fontSize: 15, fontWeight: "800", color: "#fff" },
});
