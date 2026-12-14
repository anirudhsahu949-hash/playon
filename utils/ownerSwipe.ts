// utils/ownerSwipe.ts
// ─────────────────────────────────────────────────────────────────────────────
// Shared state for the owner section's swipe-between-tabs gesture.
//
// app/(owner)/_layout.tsx puts a pan gesture over the whole owner section so a
// horizontal swipe moves between the five bottom-bar tabs, the way WhatsApp
// moves between Chats / Updates / Calls.
//
// The problem that gesture creates: several owner screens have their own
// sideways-scrolling rows (the date strip, the turf chips, the saved-customer
// chips). Without this guard, dragging one of those rows would also be read as
// a tab swipe — the row would stop under the finger and the screen would
// change.
//
// The fix: every sideways-scrolling row spreads `hSwipeGuard` onto itself. The
// row then reports when it is being dragged, and the tab gesture stands down
// for as long as that is true (plus a short tail, so the fling that follows the
// finger lifting off doesn't change the tab either).
//
// These are reanimated shared values rather than plain variables because the
// two sides live on different threads: the scroll callbacks below run on the JS
// thread, while the gesture that reads them runs on the UI thread (it has to —
// a gesture that decides its own activation can only do that from a worklet).
//
// Usage in a screen:
//
//   import { hSwipeGuard } from "../../utils/ownerSwipe";
//   <ScrollView horizontal {...hSwipeGuard} ... />
//
// Any new sideways-scrolling row inside the owner tabs should get the same
// spread, otherwise it will fight the tab swipe.
// ─────────────────────────────────────────────────────────────────────────────

import { makeMutable } from "react-native-reanimated";

/** True while a finger is dragging one of the sideways rows. */
const dragging = makeMutable(false);

/** When the last drag ended — the tail below is measured from this. */
const settledAt = makeMutable(0);

/** How long after a row stops moving the tab swipe stays disabled (ms). */
const TAIL_MS = 260;

export function beginInnerScroll() {
  dragging.value = true;
}

export function endInnerScroll() {
  dragging.value = false;
  settledAt.value = Date.now();
}

/**
 * The tab gesture asks this before it activates. A worklet: it is called from
 * the gesture's own touch handler, on the UI thread.
 */
export function innerScrollBusy() {
  "worklet";
  return dragging.value || Date.now() - settledAt.value < TAIL_MS;
}

/**
 * Spread this onto every horizontal ScrollView / FlatList inside the owner
 * tabs. It only adds scroll listeners — it changes nothing about how the row
 * looks or scrolls.
 */
export const hSwipeGuard = {
  onScrollBeginDrag: beginInnerScroll,
  onScrollEndDrag: endInnerScroll,
  onMomentumScrollEnd: endInnerScroll,
};
