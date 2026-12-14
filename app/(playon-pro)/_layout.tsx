import { Tabs, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { Platform } from "react-native";

// =======================================================
// 🏆 PLAYON LEAGUES — bottom navigation for the league world
// This is a SEPARATE tab navigator from the main (tabs) app.
// The user enters here via the center "Leagues" button on the
// main Playon bottom bar (router.push("/playon-pro")).
//
// IMPORTANT: every .tsx file in this folder becomes a VISIBLE
// tab automatically unless it's listed here with href: null.
// So when you add a screen to this folder, add it to the
// hidden list below too — otherwise it shows up in the bar.
//
// ✅ CHANGES IN THIS VERSION:
//   • Only 4 tabs now: Home · Explore · Profile · Bookings.
//   • "My Leagues", "Matches" and "Manage Matches" were showing
//     in the bar — moved to the hidden list.
//   • "Matches" was registered as "matches" (lowercase) while the
//     file is Matches.tsx, so it never matched and leaked into the
//     bar. Fixed to the real route name.
//   • Bookings now points at the real bookings.tsx file instead of
//     "(tabs)", which lives outside this folder and could never
//     resolve from here.
// =======================================================
export default function PlayonProLayout() {
  const router = useRouter();

  return (
    <Tabs
      // Back from any screen in this section (My Games, Profile, Social,
      // Start a match, Host a league…) lands on the league Home tab,
      // instead of stepping back through every screen opened before.
      backBehavior="firstRoute"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: "#16A34A",
        tabBarInactiveTintColor: "#9CA3AF",
        tabBarStyle: {
          backgroundColor: "#fff",
          borderTopColor: "#F3F4F6",
          borderTopWidth: 1,
          height: Platform.OS === "android" ? 90 : 110,
          paddingBottom: Platform.OS === "android" ? 24 : 8,
          paddingTop: 6,
        },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
      }}
    >
      {/* ── Visible tabs — these four, nothing else ────────── */}
      {/* Five tabs, and this is their order in the bar:
          Home · Social · Book · My Games · Profile */}
      <Tabs.Screen
        name="index"
        options={{
          title: "Home",
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "home" : "home-outline"} size={size} color={color} />
          ),
        }}
      />

      {/* Social — empty for now; the tab just holds its place. */}
      <Tabs.Screen
        name="social"
        options={{
          title: "Social",
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "people" : "people-outline"} size={size} color={color} />
          ),
        }}
      />

      {/* Book — the centre slot, and not really a screen: it hands the
          player back to the booking app, so the press is redirected. */}
      <Tabs.Screen
        name="bookings"
        options={{
          title: "Book",
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "calendar" : "calendar-outline"} size={size} color={color} />
          ),
        }}
        listeners={{
          tabPress: (e) => {
            e.preventDefault();
            router.replace("/(tabs)" as any);
          },
        }}
      />

      {/* My Games — what you're running and playing, as against who you are. */}
      <Tabs.Screen
        name="my-games"
        options={{
          title: "My Games",
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "trophy" : "trophy-outline"} size={size} color={color} />
          ),
        }}
      />

      <Tabs.Screen
        name="profile"
        options={{
          title: "Profile",
          tabBarIcon: ({ color, size, focused }) => (
            <Ionicons name={focused ? "person" : "person-outline"} size={size} color={color} />
          ),
        }}
      />

      {/* ── Hidden routes (reachable by navigation only) ──── */}
      {/* Explore — pulled out of the bottom bar for now. File kept;
          flip this back to a visible tab when it's redesigned. */}
      <Tabs.Screen name="explore"              options={{ href: null }} />
      <Tabs.Screen name="my-league"            options={{ href: null }} />
      <Tabs.Screen name="Matches"              options={{ href: null }} />
      <Tabs.Screen name="manage-matches"       options={{ href: null }} />
      {/* Match screen hides the bottom bar so the scoreboard gets the
          whole screen. Same one-liner works on any other full-screen route. */}
      <Tabs.Screen name="match/[matchid]"      options={{ href: null, tabBarStyle: { display: "none" } }} />
      <Tabs.Screen name="player/[uid]"         options={{ href: null }} />
      <Tabs.Screen name="edit-player-profile"  options={{ href: null }} />
      <Tabs.Screen name="league-card/[id]"     options={{ href: null, tabBarStyle: { display: "none" } }} />
      {/* Create League runs full-screen too — bottom bar hidden. */}
      <Tabs.Screen name="create-league"        options={{ href: null, tabBarStyle: { display: "none" } }} />
      {/* Host console — four steps, needs the whole screen. */}
      <Tabs.Screen name="league-manage"        options={{ href: null, tabBarStyle: { display: "none" } }} />
      <Tabs.Screen name="manage-match"         options={{ href: null }} />
      {/* Scorer also runs full-screen — bottom bar hidden. */}
      <Tabs.Screen name="score/[matchid]"      options={{ href: null, tabBarStyle: { display: "none" } }} />
      {/* Start a match runs full-screen — the bottom bar has no job there. */}
      <Tabs.Screen name="host-match"           options={{ href: null, tabBarStyle: { display: "none" } }} />

      {/* ⚠️ DEAD FILES — DELETE host-league.tsx and the whole
          manege-league folder from (playon-pro), then remove
          these two lines. They are not used anywhere. */}
      <Tabs.Screen name="host-league"          options={{ href: null }} />
      <Tabs.Screen name="manege-league/[id]"   options={{ href: null }} />
    </Tabs>
  );
}
