import React from "react";
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  Platform,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

// =============================================================================
// 👥 PLAYON — SOCIAL
// Placeholder for now: the tab exists so the bar has its five slots, and the
// screen says so plainly instead of showing a blank white page.
// =============================================================================

const GREEN      = "#16A34A";
const GREEN_TINT = "#E8F6ED";
const INK        = "#15171C";
const MUTED      = "#6B7280";
const PAGE_BG    = "#F2F3F5";
const CARD       = "#FFFFFF";

export default function Social() {
  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar barStyle="dark-content" backgroundColor={CARD} />

      <View style={s.header}>
        <Text style={s.title}>Social</Text>
      </View>

      <View style={s.body}>
        <View style={s.icon}>
          <Ionicons name="people-outline" size={30} color={GREEN} />
        </View>
        <Text style={s.emptyTitle}>Coming soon</Text>
        <Text style={s.emptySub}>
          Player posts, match clips and league chatter will live here.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PAGE_BG },

  header: {
    paddingHorizontal: 16,
    paddingTop: Platform.OS === "android" ? 10 : 8,
    paddingBottom: 12,
    backgroundColor: CARD,
    borderBottomWidth: 1,
    borderBottomColor: "#E7E9EC",
  },
  title: { fontSize: 22, fontWeight: "800", color: INK, letterSpacing: -0.4 },

  body: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 40,
    gap: 10,
  },
  icon: {
    width: 68, height: 68, borderRadius: 34, backgroundColor: GREEN_TINT,
    alignItems: "center", justifyContent: "center", marginBottom: 4,
  },
  emptyTitle: { fontSize: 17, fontWeight: "700", color: INK },
  emptySub: {
    fontSize: 13.5, color: MUTED,
    textAlign: "center", lineHeight: 20,
  },
});
