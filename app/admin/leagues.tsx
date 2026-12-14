// app/admin/leagues.tsx
// =============================================================================
// 🏆 ADMIN · ALL LEAGUES
// Every league on PlayOn in one list: who runs it, how far it has got, and
// the controls an admin needs — reopen / complete, or delete a bad league.
// Deleting goes through the server (/delete-league), which removes the
// league's teams, fixtures and scorecards with it.
// =============================================================================
import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View, Text, StyleSheet, FlatList, TouchableOpacity, TextInput, ActivityIndicator,
  Alert, RefreshControl, StatusBar, Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { collection, getDocs, query, orderBy, limit } from "firebase/firestore";
import { getIdToken } from "firebase/auth";
import { db, auth } from "../../firebaseConfig";

const SERVER_URL = "https://bookora-backend-95u4.onrender.com";

const BG = "#F4F6FA", CARD = "#FFFFFF", INK = "#111827", MUTED = "#6B7280", FAINT = "#9CA3AF";
const LINE = "#E5E7EB", CHROME = "#0A0F1E", BRAND = "#0EA5A4", RED = "#DC2626", AMBER = "#B45309";

const FORMAT: Record<string, string> = {
  round_robin: "Round Robin", knockout: "Knockout", groups_knockout: "Groups + Knockout",
};
const STATUS: Record<string, { label: string; fg: string; bg: string }> = {
  registration_open: { label: "NOT STARTED", fg: "#1D4ED8", bg: "#EFF6FF" },
  ongoing:           { label: "ONGOING",     fg: "#15803D", bg: "#F0FDF4" },
  completed:         { label: "COMPLETED",   fg: MUTED,     bg: "#F3F4F6" },
};

type L = {
  id: string; name: string; sport: string; format: string; city: string; status: string;
  organizerName: string; teamCount: number; createdAt: number;
};

async function post(path: string, body: any) {
  const u = auth.currentUser;
  if (!u) throw new Error("Please log in again.");
  const token = await getIdToken(u);
  const res = await fetch(`${SERVER_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new Error(data.error || "Something went wrong.");
  return data;
}

export default function AdminLeagues() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [list, setList]       = useState<L[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [q, setQ]             = useState("");
  const [busyId, setBusyId]   = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const snap = await getDocs(query(collection(db, "leagues"), orderBy("createdAt", "desc"), limit(300)));
      setList(snap.docs.map((d) => {
        const l: any = d.data();
        return {
          id: d.id, name: l.name || "League", sport: l.sport || "", format: l.format || "",
          city: l.city || "", status: l.status || "registration_open",
          organizerName: l.organizerName || "", teamCount: Number(l.teamCount || 0),
          createdAt: l.createdAt?.toMillis ? l.createdAt.toMillis() : 0,
        };
      }));
    } catch (e: any) {
      Alert.alert("Couldn't load leagues", e.message || "Try again.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return list;
    return list.filter((l) =>
      [l.name, l.city, l.sport, l.organizerName].some((x) => x.toLowerCase().includes(t)));
  }, [list, q]);

  const setStatus = async (l: L, status: string) => {
    setBusyId(l.id);
    try {
      await post("/update-league", { leagueId: l.id, status });
      setList((prev) => prev.map((x) => (x.id === l.id ? { ...x, status } : x)));
    } catch (e: any) { Alert.alert("Couldn't change it", e.message); }
    finally { setBusyId(null); }
  };

  const remove = (l: L) => {
    Alert.alert(
      `Delete ${l.name}?`,
      "Its teams, fixtures and scorecards are deleted too. This can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: async () => {
          setBusyId(l.id);
          try {
            await post("/delete-league", { leagueId: l.id });
            setList((prev) => prev.filter((x) => x.id !== l.id));
          } catch (e: any) { Alert.alert("Couldn't delete", e.message); }
          finally { setBusyId(null); }
        } },
      ]
    );
  };

  const counts = {
    all: list.length,
    ongoing: list.filter((l) => l.status === "ongoing").length,
    done: list.filter((l) => l.status === "completed").length,
  };

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={CHROME} />
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={10} style={s.back}>
          <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.title}>Leagues</Text>
          <Text style={s.sub}>{counts.all} total · {counts.ongoing} ongoing · {counts.done} completed</Text>
        </View>
      </View>

      <View style={s.search}>
        <Ionicons name="search-outline" size={17} color={FAINT} />
        <TextInput
          value={q} onChangeText={setQ}
          placeholder="Search name, city, sport or organiser"
          placeholderTextColor={FAINT}
          style={s.searchInput}
        />
      </View>

      {loading ? (
        <View style={s.center}><ActivityIndicator color={BRAND} size="large" /></View>
      ) : (
        <FlatList
          data={shown}
          keyExtractor={(l) => l.id}
          contentContainerStyle={{ paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} />}
          ListEmptyComponent={<Text style={s.empty}>{q ? "No league matches that search." : "No leagues yet."}</Text>}
          renderItem={({ item: l }) => {
            const st = STATUS[l.status] || STATUS.registration_open;
            const busy = busyId === l.id;
            return (
              <View style={s.row}>
                <View style={s.rowTop}>
                  <Text style={s.name} numberOfLines={1}>{l.name}</Text>
                  <View style={[s.pill, { backgroundColor: st.bg }]}>
                    <Text style={[s.pillTxt, { color: st.fg }]}>{st.label}</Text>
                  </View>
                </View>
                <Text style={s.meta} numberOfLines={1}>
                  {[l.sport, FORMAT[l.format] || l.format, l.city, `${l.teamCount} teams`].filter(Boolean).join(" · ")}
                </Text>
                {!!l.organizerName && <Text style={s.meta}>By {l.organizerName}</Text>}
                <View style={s.actions}>
                  {busy ? <ActivityIndicator color={BRAND} /> : (
                    <>
                      {l.status !== "completed" ? (
                        <TouchableOpacity style={s.btn} onPress={() => setStatus(l, "completed")}>
                          <Text style={s.btnTxt}>Mark completed</Text>
                        </TouchableOpacity>
                      ) : (
                        <TouchableOpacity style={s.btn} onPress={() => setStatus(l, "ongoing")}>
                          <Text style={s.btnTxt}>Reopen</Text>
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity style={s.btn} onPress={() => remove(l)}>
                        <Text style={[s.btnTxt, { color: RED }]}>Delete</Text>
                      </TouchableOpacity>
                    </>
                  )}
                </View>
              </View>
            );
          }}
        />
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: BG },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: CHROME, paddingHorizontal: 14, paddingBottom: 14 },
  back:   { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  title:  { fontSize: 18, fontWeight: "800", color: "#FFFFFF" },
  sub:    { fontSize: 12, color: "#9CA3AF", marginTop: 2 },
  search: {
    flexDirection: "row", alignItems: "center", gap: 8, margin: 12, paddingHorizontal: 12,
    height: 42, borderRadius: 12, backgroundColor: CARD, borderWidth: 1, borderColor: LINE,
  },
  searchInput: { flex: 1, fontSize: 14, color: INK, padding: 0 },
  empty:  { textAlign: "center", color: MUTED, paddingVertical: 40 },
  row:    { backgroundColor: CARD, borderBottomWidth: 1, borderBottomColor: LINE, paddingHorizontal: 16, paddingVertical: 12 },
  rowTop: { flexDirection: "row", alignItems: "center", gap: 8 },
  name:   { flex: 1, fontSize: 15, fontWeight: "700", color: INK },
  meta:   { fontSize: 12.5, color: MUTED, marginTop: 3 },
  pill:   { borderRadius: 6, paddingHorizontal: 7, paddingVertical: 3 },
  pillTxt:{ fontSize: 9.5, fontWeight: "800", letterSpacing: 0.5 },
  actions:{ flexDirection: "row", gap: 8, marginTop: 10, alignItems: "center", minHeight: 32 },
  btn:    { borderWidth: 1, borderColor: LINE, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 7 },
  btnTxt: { fontSize: 12.5, fontWeight: "700", color: INK },
});
