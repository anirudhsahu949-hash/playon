// ===========================================================================
// MATCH SCREEN — WEB VARIANT
//
// Why this file exists:
//   app/(playon-pro)/match/[matchid].tsx imports react-native-pager-view,
//   which is native-only (it pulls in react-native internals that don't
//   exist on web). expo-router bundles EVERY screen in app/ via
//   require.context, so that one import brought the whole web build down —
//   even when you only wanted the admin panel in the browser.
//
//   Metro picks this .web.tsx for web and the real [matchid].tsx for
//   Android/iOS, so the app on the phone is completely untouched.
//
//   When the live-league web view is wanted later, build it out here —
//   same Firestore reads, but tabs switched with state instead of a pager.
// ===========================================================================
import React from "react";
import { View, Text, StyleSheet, TouchableOpacity } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

const GREEN = "#16A34A";

export default function MatchScreenWeb() {
  const router = useRouter();
  const { matchid } = useLocalSearchParams<{ matchid: string }>();

  return (
    <View style={s.root}>
      <View style={s.bar}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={12} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color="#111827" />
        </TouchableOpacity>
        <Text style={s.barTitle}>Match</Text>
        <View style={{ width: 22 }} />
      </View>

      <View style={s.center}>
        <View style={s.iconWrap}>
          <Ionicons name="phone-portrait-outline" size={34} color={GREEN} />
        </View>
        <Text style={s.title}>Live match is on the app</Text>
        <Text style={s.sub}>
          Ball-by-ball scoring, commentary and the live video open in the PlayOn app.
          The browser version is for the admin panel.
        </Text>
        {!!matchid && <Text style={s.id}>Match ID: {String(matchid)}</Text>}

        <TouchableOpacity style={s.btn} activeOpacity={0.85} onPress={() => router.back()}>
          <Text style={s.btnTxt}>Go back</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F8F9FB" },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: "#fff",
    borderBottomWidth: 1,
    borderBottomColor: "#F1F3F6",
  },
  backBtn: { padding: 2 },
  barTitle: { fontSize: 16, fontWeight: "700", color: "#111827" },
  center: { flex: 1, alignItems: "center", justifyContent: "center", paddingHorizontal: 28 },
  iconWrap: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: "#E8F7EE",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 18,
  },
  title: { fontSize: 19, fontWeight: "800", color: "#111827", textAlign: "center" },
  sub: {
    fontSize: 14,
    lineHeight: 21,
    color: "#6B7280",
    textAlign: "center",
    marginTop: 8,
    maxWidth: 420,
  },
  id: { fontSize: 12, color: "#9CA3AF", marginTop: 14 },
  btn: {
    marginTop: 26,
    backgroundColor: GREEN,
    paddingHorizontal: 26,
    paddingVertical: 12,
    borderRadius: 10,
  },
  btnTxt: { color: "#fff", fontWeight: "700", fontSize: 14 },
});
