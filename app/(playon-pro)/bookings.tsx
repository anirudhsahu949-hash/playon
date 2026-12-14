import { Redirect } from "expo-router";

// =======================================================
// 📅 BOOKINGS — tab-bar exit only
//
// The "Bookings" tab in _layout.tsx intercepts the press and
// sends the user back to the main booking app, so this screen
// is never actually shown. It exists because expo-router needs
// a real file in this folder to hang that tab button on, and
// the redirect is a safety net in case it ever does get focus.
// =======================================================
export default function BookingsExit() {
  return <Redirect href="/(tabs)" />;
}
