// app/(owner)/_layout.tsx
// ─────────────────────────────────────────────────────────────────────────────
// Owner section now has a bottom nav bar.
//
// 5 tabs:  Home · Bookings · Block Slots · Transactions · Venue
//
// The other owner screens (schedule, revenue, offer, customers, owner-gym,
// snooker-tables, profile, edit-profile, ownerguide, booking receipts) are
// declared with href: null — reachable by router.push, kept out of the bar.
//
// The bar follows the owner's light/dark choice: it reads "owner_theme" from
// AsyncStorage on mount and listens for the "owner_theme_changed" event that
// index.tsx emits when the toggle is tapped.
//
// SWIPE BETWEEN TABS
// The five tabs can also be changed with a horizontal swipe anywhere on the
// screen, the way WhatsApp moves between Chats / Updates / Calls — so the owner
// doesn't have to reach down to the bar to go Home → Bookings → Block Slots.
// Dragging left moves forward through the bar, dragging right moves back. See
// SWIPE_FORWARD_ON_LEFT below to flip that, and utils/ownerSwipe.ts for how the
// sideways-scrolling rows inside the screens keep out of its way.
//
// The gesture runs on the UI thread (no runOnJS): it decides its own activation
// through the gesture state manager, and that only works inside a worklet —
// called from the JS thread it does nothing but warn. Everything the gesture
// needs to read while a finger is down therefore lives in a shared value, and
// the navigation itself is handed back to the JS thread with runOnJS.
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  DeviceEventEmitter,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Tabs } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import { runOnJS, useSharedValue, type SharedValue } from "react-native-reanimated";
import { innerScrollBusy } from "../../utils/ownerSwipe";

type TabDef = { name: string; label: string; icon: string; iconOff: string };

const TABS: TabDef[] = [
  { name: "index",            label: "Home",         icon: "home",        iconOff: "home-outline" },
  { name: "bookings",         label: "Bookings",     icon: "calendar",    iconOff: "calendar-outline" },
  { name: "block-slots",      label: "Block Slots",  icon: "lock-closed", iconOff: "lock-closed-outline" },
  { name: "settlementscreen", label: "Transactions", icon: "wallet",      iconOff: "wallet-outline" },
  { name: "MyTurfs",          label: "Venue",        icon: "football",    iconOff: "football-outline" },
];

// The bar is drawn on the five tabs and on Profile, and nowhere else. Everything
// else in this folder is pushed on top of one of them and carries its own back
// button, so a bar there would only make the screen shorter and offer a second
// way out of it. A tab can also ask the bar to go while it shows a screen of its
// own — see the tabBarStyle check in OwnerTabBar.

// Still pushable, just not in the bar.
const HIDDEN = [
  "schedule",
  "revenue",
  "offer",
  "customers",
  "owner-gym",
  "snooker-tables",
  "profile",
  "edit-profile",
  // The Account flow: the gear on the profile opens account, and each of its
  // rows opens one of these. Real routes, so back works on its own.
  "account",
  "bank-details",
  "turf-info",
  "ownerguide",
  "booking-receipt/[id]",
  "booking-receipt/offline-receipt",
];

const BAR_ON = [...TABS.map(t => t.name), "profile"];

const LIGHT = {
  bar: "#FFFFFF",
  border: "#E5E7EB",
  active: "#15803D",
  idle: "#64748B",
};

const DARK = {
  bar: "#161B22",
  border: "rgba(255,255,255,0.08)",
  active: "#3FB950",
  idle: "#8B949E",
};

// ── Swipe tuning ─────────────────────────────────────────────────────────────
//
// Drag left = next tab (Home → Bookings → Block Slots → …), drag right = back,
// which is the direction WhatsApp and the Play Store use: the finger pushes the
// current page off to the left and pulls the next one in from the right.
// Set this to false to swap the two directions.
const SWIPE_FORWARD_ON_LEFT = true;

// How far sideways the finger has to go before the swipe takes the touch over
// from whatever is under it. Small enough to feel immediate, large enough that
// a tap on a chip or a card is never read as a swipe.
const X_ACTIVATE = 26;

// Give up as soon as the finger has moved this far up or down: that is someone
// scrolling the page, not changing tabs.
const Y_CANCEL = 22;

// Once the swipe is running, it only changes the tab if the finger travelled
// this far, or left the screen moving this fast — so a short tug snaps back
// instead of jumping to another screen.
const MIN_DISTANCE = 64;
const MIN_VELOCITY = 320;

// Sideways has to beat up-and-down by this much, both to start the swipe and to
// commit it. Keeps diagonal drags out.
const X_OVER_Y = 1.6;

// What the gesture needs from the navigator. The gesture lives above <Tabs> and
// has no navigation object of its own; the bar has one and re-renders on every
// navigation change, so it keeps this filled in. `go` is the same path a tap
// takes, tabPress event included, so a screen that intercepts tabPress is still
// obeyed.
type SwipeBridge = { tab: string | null; go: ((name: string) => void) | null };

function OwnerTabBar({
  state,
  descriptors,
  navigation,
  swipeEnabled,
  bridge,
}: any & { swipeEnabled: SharedValue<boolean>; bridge: { current: SwipeBridge } }) {
  const insets = useSafeAreaInsets();
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem("owner_theme").then((val) => {
      if (val === "dark") setIsDark(true);
      if (val === "light") setIsDark(false);
    });

    const sub = DeviceEventEmitter.addListener(
      "owner_theme_changed",
      (val: string) => setIsDark(val === "dark")
    );

    return () => sub.remove();
  }, []);

  const c = isDark ? DARK : LIGHT;
  const activeRoute = state.routes[state.index];
  const activeKey = activeRoute?.key;

  // Why the bar is or isn't drawn — worked out before anything returns, because
  // the gesture needs the answer too, and hooks can't sit after a return.
  //
  // A tab can ask the bar to step aside while it is showing a screen of its
  // own. Manage Turf does this for the turf hub and the six editors: each of
  // those is a full screen with its own back button, so a bar underneath it
  // only takes space and offers a second way out. The tab sets tabBarStyle in
  // its own setOptions.
  const barHiddenByScreen =
    descriptors?.[activeKey]?.options?.tabBarStyle?.display === "none";
  const visible = BAR_ON.includes(activeRoute?.name) && !barHiddenByScreen;

  // One path for both a tap on the bar and a swipe, so they behave identically:
  // tabPress is always emitted (a screen may listen for a re-tap on the tab it
  // is already on), and the navigation only happens when it is another tab and
  // nothing prevented it.
  const goToTab = (name: string) => {
    const route = state.routes.find((r: any) => r.name === name);
    if (!route) return;
    const event = navigation.emit({
      type: "tabPress",
      target: route.key,
      canPreventDefault: true,
    });
    if (route.key !== activeKey && !event.defaultPrevented) navigation.navigate(name);
  };

  // Swiping is offered on the five tabs only: Profile keeps the bar but is not
  // in it, and a tab showing a screen of its own has its own back gesture.
  // No dependency array on purpose: this has to follow every navigation change,
  // and it only writes to a shared value and a ref, so there is nothing to
  // re-subscribe.
  useEffect(() => {
    swipeEnabled.value = visible && TABS.some(t => t.name === activeRoute?.name);
    bridge.current.tab = activeRoute?.name ?? null;
    bridge.current.go = goToTab;
  });

  if (!visible) return null;

  return (
    <View
      style={[
        s.bar,
        {
          backgroundColor: c.bar,
          borderTopColor: c.border,
          paddingBottom: Math.max(insets.bottom, 11),
        },
      ]}
    >
      {TABS.map((tab) => {
        const route = state.routes.find((r: any) => r.name === tab.name);
        if (!route) return null;

        const focused = activeKey === route.key;

        const onPress = () => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          goToTab(tab.name);
        };

        return (
          <TouchableOpacity
            key={tab.name}
            style={s.item}
            onPress={onPress}
            onLongPress={() =>
              navigation.emit({ type: "tabLongPress", target: route.key })
            }
            accessibilityRole="button"
            accessibilityState={focused ? { selected: true } : {}}
            accessibilityLabel={tab.label}
            activeOpacity={1}
          >
            <View style={s.iconWrap}>
              <Ionicons
                name={(focused ? tab.icon : tab.iconOff) as any}
                size={23}
                color={focused ? c.active : c.idle}
              />
            </View>
            <Text
              style={[
                s.label,
                { color: focused ? c.active : c.idle, fontWeight: focused ? "800" : "700" },
              ]}
              numberOfLines={1}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export default function OwnerLayout() {
  // Read by the gesture on the UI thread, written by the bar on the JS thread.
  const swipeEnabled = useSharedValue(false);

  // Read only on the JS thread, inside step() below.
  const bridge = useRef<SwipeBridge>({ tab: null, go: null });

  // Where the finger went down, so the gesture can measure its own distance.
  // The pan's own translation isn't available until it activates, and the whole
  // point of manual activation is deciding whether to activate at all. Shared
  // values, because both the writer and the reader are worklets.
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);

  const step = useCallback((dir: 1 | -1) => {
    const { tab, go } = bridge.current;
    if (!tab || !go) return;
    const i = TABS.findIndex(t => t.name === tab);
    if (i < 0) return;
    const next = i + dir;
    // First tab swiped back, last tab swiped forward: nothing to go to, and no
    // wrap-around — Venue should not land on Home.
    if (next < 0 || next >= TABS.length) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    go(TABS[next].name);
  }, []);

  // manualActivation: the gesture watches the touch without claiming it, and
  // only takes it over once the movement is clearly a sideways swipe. That is
  // what keeps the vertical page scroll and the sideways chip rows working —
  // a gesture that claimed every touch up front would cancel both.
  const pan = useMemo(
    () =>
      Gesture.Pan()
        .manualActivation(true)
        .onTouchesDown((e) => {
          const t = e.allTouches[0];
          if (t) {
            startX.value = t.absoluteX;
            startY.value = t.absoluteY;
          }
        })
        .onTouchesMove((e, stateManager) => {
          // Not on a tab, or one of the sideways rows is being dragged: stay
          // out of the way for the rest of this touch.
          if (!swipeEnabled.value || innerScrollBusy()) {
            stateManager.fail();
            return;
          }

          const t = e.allTouches[0];
          if (!t) return;

          const dx = t.absoluteX - startX.value;
          const dy = t.absoluteY - startY.value;

          if (Math.abs(dy) > Y_CANCEL) {
            stateManager.fail();
            return;
          }

          if (Math.abs(dx) > X_ACTIVATE && Math.abs(dx) > Math.abs(dy) * X_OVER_Y) {
            stateManager.activate();
          }
        })
        .onEnd((e) => {
          const farEnough = Math.abs(e.translationX) >= MIN_DISTANCE;
          const fastEnough = Math.abs(e.velocityX) >= MIN_VELOCITY;
          if (!farEnough && !fastEnough) return;
          if (Math.abs(e.translationX) < Math.abs(e.translationY) * X_OVER_Y) return;

          const draggedLeft = e.translationX < 0;
          const forward = SWIPE_FORWARD_ON_LEFT ? draggedLeft : !draggedLeft;
          runOnJS(step)(forward ? 1 : -1);
        }),
    [step, startX, startY, swipeEnabled]
  );

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <GestureDetector gesture={pan}>
        <View style={{ flex: 1 }} collapsable={false}>
          <Tabs
            // Back returns to the screen you actually came from. The tab router's default
            // is firstRoute, which sent every back press to Home — so Venue → Offers → back
            // landed on Home instead of Venue. Same for every other pushed screen here.
            backBehavior="history"
            tabBar={(props) => (
              <OwnerTabBar {...props} swipeEnabled={swipeEnabled} bridge={bridge} />
            )}
            screenOptions={{ headerShown: false }}
          >
            {TABS.map((t) => (
              <Tabs.Screen key={t.name} name={t.name} options={{ title: t.label }} />
            ))}
            {HIDDEN.map((n) => (
              <Tabs.Screen key={n} name={n} options={{ href: null } as any} />
            ))}
          </Tabs>
        </View>
      </GestureDetector>
    </GestureHandlerRootView>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: "row",
    borderTopWidth: 1,
    paddingTop: 12,
    // 2, not 4: "Transactions" is the longest label and needs every pixel of its
    // fifth of the width to stay on one line.
    paddingHorizontal: 2,
  },
  item: { flex: 1, alignItems: "center", gap: 4 },
  // Keeps the bar the same height as before; the active tab is told apart by the
  // filled icon and the green bold label, with nothing drawn behind it.
  iconWrap: {
    width: 42,
    height: 31,
    justifyContent: "center",
    alignItems: "center",
  },
  label: { fontSize: 10.5, textAlign: "center" },
});
