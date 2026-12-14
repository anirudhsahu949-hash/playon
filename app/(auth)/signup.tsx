import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  ScrollView,
  KeyboardAvoidingView,
  useColorScheme,
  Linking,
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useState, useCallback, useEffect } from "react";
import { auth, db } from "../../firebaseConfig";
import { createUserWithEmailAndPassword, signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { signInWithGoogle, signOutGoogle, googleAvailable } from "../../utils/googleSignIn";
import { useRouter, Stack, useFocusEffect, useLocalSearchParams } from "expo-router";
import { BackHandler } from "react-native";
import * as Location from "expo-location";
import { Ionicons } from "@expo/vector-icons";
import { City, fetchCities, guessCity, nearestCity } from "../../utils/cities"; // 🏙️ all-India

// Saved on the booking account and shown on the PlayOn Pro profile.
const SPORTS = ["Cricket", "Football", "Badminton", "Pickleball", "Swimming"];

// 🤝 Refer & Earn
const SERVER_URL = "https://bookora-backend-95u4.onrender.com";

const STEPS = [
  { name: "Your details",   title: "Create Account",     blurb: "Tell us who's booking — takes 30 seconds." },
  { name: "Where you play", title: "Where do you play?",  blurb: "This helps us show the closest turfs first." },
  { name: "Account",        title: "Secure your account", blurb: "Last step — your login details." },
];
// Google path: name comes from Google, no password step.
const GOOGLE_STEPS = [
  { name: "Your details",   title: "Complete your profile", blurb: "Just 2 quick steps and you are in." },
  { name: "Where you play", title: "Where do you play?",    blurb: "This helps us show the closest turfs first." },
];

type Mode = "choose" | "email" | "google";

// ── Signup colours ─────────────────────────────────────────────────────────
// Light = same as the app's LightTheme. Dark = fixed for this screen only:
// green buttons (was blue #0028dd), one dark-grey family for background /
// inputs / borders, and real grey hint text (was almost white).
const LIGHT = {
  background: "#FFFFFF",
  card:       "#F5F5F5",
  text:       "#111111",
  subText:    "#666666",
  border:     "#E5E5E5",
  primary:    "#00B14F", // links, progress bar, strength meter
  button:     "#00B14F", // filled buttons
  chipOnBg:   "#111111", // selected venue
  chipOnText: "#FFFFFF",
  link:       "#2563EB", // "Have a referral code?"
};
const DARK = {
  background: "#0F1115",
  card:       "#1A1D24",
  text:       "#F5F5F5",
  subText:    "#9CA3AF",
  border:     "#2A2F3A",
  primary:    "#22C55E",
  button:     "#16A34A",
  chipOnBg:   "#22C55E",
  chipOnText: "#06210F",
  link:       "#60A5FA",
};
type SignupTheme = typeof LIGHT;

type Errors = Partial<Record<"name" | "phone" | "location" | "email" | "password", string>>;

// Three lines on the start screen: what one account gives you.
const BENEFITS: { icon: any; title: string; sub: string; color: string; bgLight: string; bgDark: string }[] = [
  { icon: "calendar",    title: "Book turfs near you",    sub: "See free slots and pay in seconds",  color: "#16A34A", bgLight: "#DCFCE7", bgDark: "#16351F" },
  { icon: "trophy",      title: "Play leagues & matches", sub: "Join a team or host your own",       color: "#F97316", bgLight: "#FFEDD5", bgDark: "#3A2613" },
  { icon: "stats-chart", title: "Track your stats",       sub: "Runs, wickets and wins, all saved",  color: "#3B82F6", bgLight: "#DBEAFE", bgDark: "#132A42" },
];

export default function Signup() {
  const scheme = useColorScheme();
  const theme: SignupTheme = scheme === "dark" ? DARK : LIGHT;
  const insets = useSafeAreaInsets();
  const router = useRouter();

  // ?mode=complete → signed in (Google) but the profile is not finished yet
  const params = useLocalSearchParams<{ mode?: string }>();
  const resuming = params.mode === "complete" && !!auth.currentUser;

  const [mode, setMode] = useState<Mode>(resuming ? "google" : "choose");
  const [step, setStep] = useState(resuming ? 1 : 0);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [showRef, setShowRef] = useState(false);

  const [name,     setName]     = useState("");
  const [phone,    setPhone]    = useState("");
  const [location, setLocation] = useState("");
  const [sport,    setSport]    = useState("");
  const [email,    setEmail]    = useState("");
  const [password, setPassword] = useState("");
  const [showPw,   setShowPw]   = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [locating, setLocating] = useState(false);
  const [errors,   setErrors]   = useState<Errors>({});
  const [userCoords, setUserCoords] = useState<{ latitude: number; longitude: number } | null>(null);

  // 🏙️ PlayOn city found from GPS. liveCity = a city where PlayOn is Live.
  // If the player is somewhere we're not live yet, liveCity stays null and we
  // keep the GPS city name (gpsCity) + the nearest live city for the home screen.
  const [gpsCity,     setGpsCity]     = useState("");
  const [gpsArea,     setGpsArea]     = useState("");
  const [liveCity,    setLiveCity]    = useState<City | null>(null);
  const [nearestLive, setNearestLive] = useState<{ city: City; km: number } | null>(null);

  // 🤝 Friend's referral code (optional)
  const [referralCode, setReferralCode] = useState("");

  const located = !!location && !!userCoords;
  const steps   = mode === "google" ? GOOGLE_STEPS : STEPS;
  const total   = steps.length;

  useEffect(() => {
    if (resuming && auth.currentUser?.displayName) setName((n) => n || auth.currentUser!.displayName || "");
  }, [resuming]);

  // Hardware back → previous step, or back to login
  const goBack = useCallback(() => {
    setErrors({});
    if (step > 1) { setStep(step - 1); return; }
    if (step === 1) {
      // Leaving a half-done Google signup signs that Google account out again.
      if (mode === "google") { signOutGoogle(); signOut(auth).catch(() => {}); }
      setMode("choose"); setStep(0); return;
    }
    router.back();
  }, [router, step, mode]);

  useFocusEffect(
    useCallback(() => {
      const onBackPress = () => { goBack(); return true; };
      const sub = BackHandler.addEventListener("hardwareBackPress", onBackPress);
      return () => sub.remove();
    }, [goBack])
  );

  // Location is REQUIRED to finish signup (step 2 can't be skipped).
  const getLocation = async () => {
    setLocating(true);
    try {
      // Phone's GPS / location services switched off
      let servicesOn = await Location.hasServicesEnabledAsync();
      if (!servicesOn) {
        if (Platform.OS === "android") {
          // Android: show Google's built-in "Turn on location?" popup right
          // here in the app — user taps OK, no trip to Settings needed.
          try {
            await Location.enableNetworkProviderAsync();
          } catch {
            // User tapped "No thanks" on the popup
          }
          servicesOn = await Location.hasServicesEnabledAsync();
        }
        if (!servicesOn) {
          // iOS (no in-app popup exists) or Android user said no →
          // one tap takes them to Settings.
          Alert.alert(
            "Turn on location",
            "Your phone's location is off. Turn it on, then come back and tap Detect My Location.",
            [
              { text: "Cancel", style: "cancel" },
              {
                text: "Open Settings",
                onPress: () => {
                  if (Platform.OS === "android") {
                    Linking.sendIntent("android.settings.LOCATION_SOURCE_SETTINGS").catch(() => Linking.openSettings());
                  } else {
                    Linking.openSettings();
                  }
                },
              },
            ]
          );
          return;
        }
      }

      const { status, canAskAgain } = await Location.requestForegroundPermissionsAsync();
      if (status !== "granted") {
        // "Don't ask again" was chosen — the popup won't show any more, so
        // send them to the app's settings to allow it there.
        Alert.alert(
          "Location needed",
          "PlayOn needs your location to finish signup and show the turfs closest to you.",
          canAskAgain
            ? [{ text: "OK" }]
            : [
                { text: "Cancel", style: "cancel" },
                { text: "Open Settings", onPress: () => Linking.openSettings() },
              ]
        );
        return;
      }

      const loc = await Location.getCurrentPositionAsync({});
      const coords = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };

      // City name is nice to have — if reverse geocoding fails we still have
      // the coordinates, so signup isn't blocked on it.
      let label = "";
      let city  = "";
      let area  = "";
      try {
        const address = await Location.reverseGeocodeAsync(loc.coords);
        if (address.length > 0) {
          const a = address[0];
          city  = a.city || a.subregion || "";
          area  = a.district || a.street || a.name || "";
          label = [city, a.region].filter(Boolean).join(", ");
        }
      } catch {}

      // 🏙️ Match the GPS point to a PlayOn city. Never blocks signup.
      setGpsCity(city);
      setGpsArea(area);
      try {
        const live = (await fetchCities()).filter((c) => c.status === "live");
        const hit  = guessCity({ lat: coords.latitude, lng: coords.longitude, text: city }, live);
        setLiveCity(hit);
        setNearestLive(hit ? null : nearestCity(coords.latitude, coords.longitude, live, false));
      } catch {
        setLiveCity(null);
        setNearestLive(null);
      }

      setUserCoords(coords);
      setLocation(label || "Current location");
      setErrors((e) => ({ ...e, location: undefined }));
    } catch {
      Alert.alert("Error", "Failed to get location. Please try again.");
    } finally {
      setLocating(false);
    }
  };

  // password strength 0-4
  const strength = (() => {
    let n = 0;
    if (password.length >= 6)  n++;
    if (password.length >= 10) n++;
    if (/\d/.test(password))   n++;
    if (/[^A-Za-z0-9]/.test(password)) n++;
    return n;
  })();
  const strengthLabel = !password
    ? "Use 6+ characters with a number for a stronger password."
    : ["Too short", "Weak", "Fair", "Good", "Strong"][strength] + " password";

  const validate = (): Errors => {
    const e: Errors = {};
    if (step === 1) {
      if (!name.trim())  e.name  = "Please enter your full name.";
      if (!phone.trim()) e.phone = "Please enter your phone number.";
      else if (phone.replace(/\D/g, "").length < 10) e.phone = "Enter a valid 10-digit number.";
    }
    if (step === 2) {
      if (!located) e.location = "Please tap Detect My Location to continue.";
    }
    if (step === 3) {
      if (!email.trim()) e.email = "Please enter your email.";
      else if (!/^\S+@\S+\.\S+$/.test(email.trim())) e.email = "Please enter a valid email address.";
      if (!password) e.password = "Please choose a password.";
      else if (password.length < 6) e.password = "Password must be at least 6 characters.";
    }
    return e;
  };

  // Where to go once the person is signed in with Google
  const onGoogle = async () => {
    setGoogleBusy(true);
    try {
      const user = await signInWithGoogle();
      if (!user) return;                       // closed the picker
      const snap = await getDoc(doc(db, "users", user.uid));
      const u = snap.exists() ? snap.data() : null;
      if (u && (u.phone || u.role !== "user")) {
        // Already has an account → straight in (root layout routes by role)
        router.replace("/(tabs)");
        return;
      }
      setName(user.displayName || "");
      setMode("google");
      setStep(1);
    } catch (e: any) {
      Alert.alert("Google sign-in failed", e?.message || "Please try again.");
    } finally {
      setGoogleBusy(false);
    }
  };

  const onNext = () => {
    const e = validate();
    if (Object.keys(e).length) return setErrors(e);
    setErrors({});
    if (step < total) return setStep(step + 1);
    handleSignup();
  };

  const handleSignup = async () => {
    // Safety net — never create an account without a location.
    if (!userCoords) {
      setErrors({ location: "Please tap Detect My Location to continue." });
      setStep(2);
      return;
    }
    setLoading(true);
    try {
      // Email path makes the login first; Google path is already signed in.
      let user = auth.currentUser;
      if (mode === "email") {
        const res = await createUserWithEmailAndPassword(auth, email.trim(), password);
        user = res.user;
      }
      if (!user) throw new Error("Please sign in again.");
      const token = await user.getIdToken();

      // One call makes the booking account AND the PlayOn Pro profile.
      const r = await fetch(`${SERVER_URL}/complete-signup`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          name:          name.trim(),
          phone:         phone.trim(),
          location,
          latitude:      userCoords.latitude,
          longitude:     userCoords.longitude,
          cityId:        liveCity?.id   ?? "",
          cityName:      liveCity?.name ?? "",
          city:          gpsCity,          // raw GPS city name, e.g. "Pune"
          area:          gpsArea,
          nearestCityId: nearestLive?.city.id ?? "",
          favoriteSport: sport,
        }),
      });
      const out = await r.json().catch(() => ({}));
      if (!r.ok || !out?.success) {
        if (r.status === 409) { setStep(1); setErrors({ phone: out?.error || "This number is already registered." }); }
        // An email login made a moment ago with no account behind it is removed,
        // so the same email can be used again.
        if (mode === "email") { try { await user.delete(); } catch {} }
        if (r.status !== 409) Alert.alert("Signup Failed", out?.error || "Could not finish signup. Please try again.");
        return;
      }

      const notes: string[] = [];

      // ── 🤝 Apply a friend's referral code — never blocks signup ──────────
      const enteredCode = referralCode.trim().toUpperCase();
      if (enteredCode) {
        try {
          const rr = await fetch(`${SERVER_URL}/apply-referral-code`, {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
            body: JSON.stringify({ code: enteredCode }),
          });
          const data = await rr.json().catch(() => ({}));
          if (!rr.ok || !data?.success) notes.push(`Referral code not applied: ${data?.error || "please check the code."}`);
        } catch {
          notes.push("We couldn't reach the server to apply your referral code.");
        }
      }

      // Matches played on this number before joining
      if (Array.isArray(out.claims) && out.claims.length) {
        notes.push("We found matches played on your number before you joined. We've asked the host to confirm it's you, then the stats join your profile.");
      }

      if (notes.length) {
        Alert.alert("Your account is ready", notes.join("\n\n"),
          [{ text: "Continue", onPress: () => router.replace("/(tabs)") }], { cancelable: false });
      } else {
        router.replace("/(tabs)");
      }
    } catch (error: any) {
      const code = error?.code || "";
      if      (code === "auth/email-already-in-use") Alert.alert("Account Exists", "An account with this email already exists. Please login instead.");
      else if (code === "auth/invalid-email")        Alert.alert("Invalid Email", "Please enter a valid email address.");
      else if (code === "auth/weak-password")        Alert.alert("Weak Password", "Password must be at least 6 characters.");
      else if (code === "auth/network-request-failed") Alert.alert("Network Error", "Please check your connection and try again.");
      else                                           Alert.alert("Signup Failed", error?.message || "Something went wrong.");
    } finally {
      setLoading(false);
    }
  };

  const s = makeStyles(theme);
  const meta = steps[Math.max(step, 1) - 1];

  return (
    <>
      <Stack.Screen
        options={{
          title: "Create Account",
          headerStyle: { backgroundColor: theme.background },
          headerTintColor: theme.text,
        }}
      />
      {/* Same keyboard fix as login: the footer scrolls with the form, so
          Continue and Create Account cannot end up behind the keyboard. */}
      <KeyboardAvoidingView
        style={s.kav}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          style={s.scroll}
          contentContainerStyle={[s.content, { paddingTop: insets.top + 20 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {step === 0 ? (
            <>
              <Text style={s.title}>Create Account</Text>
              <Text style={s.subtitle}>one account for everything bookings and leagues</Text>

              {/* What you get — fills the space above the buttons */}
              <View style={s.benefits}>
                {BENEFITS.map((b) => (
                  <View key={b.title} style={s.benefitRow}>
                    <View style={[s.benefitIcon, { backgroundColor: scheme === "dark" ? b.bgDark : b.bgLight }]}>
                      <Ionicons name={b.icon} size={22} color={b.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.benefitTitle}>{b.title}</Text>
                      <Text style={s.benefitSub}>{b.sub}</Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          ) : (
            <>
              <Text style={s.title}>{meta.title}</Text>
              <Text style={s.subtitle}>{meta.blurb}</Text>
            </>
          )}

          {step === 1 && mode === "google" && !!auth.currentUser && (
            <View style={s.gCard}>
              <View style={s.gAvatar}><Text style={s.gAvatarTxt}>{(name || auth.currentUser.email || "P").trim().charAt(0).toUpperCase()}</Text></View>
              <View style={{ flex: 1 }}>
                <Text style={s.gTitle}>Signed in with Google</Text>
                <Text style={s.gMail} numberOfLines={1}>{auth.currentUser.email}</Text>
              </View>
              <Ionicons name="logo-google" size={18} color={theme.subText} />
            </View>
          )}

          {step === 1 && (
            <>
              <Text style={s.label}>Full Name *</Text>
              <TextInput
                style={[s.input, !!errors.name && s.inputError]}
                placeholder="Enter your full name"
                placeholderTextColor={theme.subText}
                value={name}
                onChangeText={(t) => { setName(t); setErrors({}); }}
                autoCapitalize="words"
                returnKeyType="next"
              />
              {!!errors.name && <Text style={s.error}>{errors.name}</Text>}
              {mode === "google" && <Text style={s.hint}>Filled from Google. You can edit it.</Text>}

              <Text style={s.label}>Phone Number *</Text>
              <TextInput
                style={[s.input, !!errors.phone && s.inputError]}
                placeholder="+91 XXXXX XXXXX"
                placeholderTextColor={theme.subText}
                value={phone}
                onChangeText={(t) => { setPhone(t); setErrors({}); }}
                keyboardType="phone-pad"
                returnKeyType="next"
              />
              {!!errors.phone && <Text style={s.error}>{errors.phone}</Text>}
              <Text style={s.hint}>Used by turf owners to confirm your booking.</Text>
            </>
          )}

          {step === 2 && (
            <>
              <Text style={s.label}>City *</Text>
              {located ? (
                <View style={s.locCard}>
                  <View style={s.locLeft}>
                    <Ionicons name="location" size={18} color={theme.primary} />
                    <View>
                      <Text style={s.locCity}>{location}</Text>
                      <Text style={s.locTag}>Detected</Text>
                    </View>
                  </View>
                  <TouchableOpacity
                    onPress={() => { setLocation(""); setUserCoords(null); setLiveCity(null); setNearestLive(null); setGpsCity(""); setGpsArea(""); }}
                    style={s.changeBtn}
                    activeOpacity={0.7}
                  >
                    <Text style={s.changeTxt}>Change</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={[s.locationBtn, !!errors.location && s.locationBtnError]}
                  onPress={getLocation}
                  disabled={locating}
                  activeOpacity={0.85}
                >
                  {locating
                    ? <ActivityIndicator color="#fff" />
                    : (
                      <>
                        <Ionicons name="location-outline" size={16} color="#FFFFFF" />
                        <Text style={s.locationBtnText}>Detect My Location</Text>
                      </>
                    )}
                </TouchableOpacity>
              )}
              {/* 🏙️ Is PlayOn live where they are? Info only — signup continues either way */}
              {located && (
                liveCity ? (
                  <View style={s.cityNote}>
                    <Ionicons name="checkmark-circle" size={16} color={theme.primary} />
                    <Text style={s.cityNoteTxt}>PlayOn is live in {liveCity.name}</Text>
                  </View>
                ) : (
                  <View style={[s.cityNote, s.cityNoteSoon]}>
                    <Ionicons name="time-outline" size={16} color="#B45309" />
                    <Text style={[s.cityNoteTxt, { color: "#B45309" }]}>
                      PlayOn isn't in {gpsCity || "your city"} yet
                      {nearestLive ? ` — nearest: ${nearestLive.city.name} (${Math.round(nearestLive.km)} km)` : ""}
                    </Text>
                  </View>
                )
              )}
              {!!errors.location && <Text style={s.error}>{errors.location}</Text>}
              <Text style={s.hint}>Required — we use this to show turfs in your city.</Text>

              <Text style={s.label}>Favorite Sport</Text>
              <View style={s.venueGrid}>
                {SPORTS.map((item) => {
                  const active = sport === item;
                  return (
                    <TouchableOpacity
                      key={item}
                      style={[s.venueBtn, active && s.venueBtnActive]}
                      onPress={() => setSport(active ? "" : item)}
                      activeOpacity={0.8}
                    >
                      <Text style={[s.venueTxt, active && s.venueTxtActive]}>{item}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={s.hint}>Optional — shown on your player profile.</Text>

              {/* ── 🤝 Referral code: hidden until asked for ───────────────── */}
              {!showRef ? (
                <TouchableOpacity style={s.refLink} onPress={() => setShowRef(true)} activeOpacity={0.7}>
                  <Ionicons name="add" size={16} color={theme.link} />
                  <Text style={s.refLinkTxt}>Have a referral code?</Text>
                </TouchableOpacity>
              ) : (
                <>
                  <Text style={s.label}>Referral Code (optional)</Text>
                  <View style={s.refWrap}>
                    <Ionicons name="gift-outline" size={18} color={theme.subText} />
                    <TextInput
                      style={s.refInput}
                      placeholder="PLAYXXXXXX"
                      placeholderTextColor={theme.subText}
                      value={referralCode}
                      onChangeText={(t) => setReferralCode(t.toUpperCase().replace(/\s/g, ""))}
                      autoCapitalize="characters"
                      autoCorrect={false}
                      maxLength={12}
                      returnKeyType="done"
                      autoFocus
                    />
                    {!!referralCode && (
                      <TouchableOpacity onPress={() => setReferralCode("")} style={s.refClear} hitSlop={8}>
                        <Ionicons name="close-circle" size={18} color={theme.subText} />
                      </TouchableOpacity>
                    )}
                  </View>
                </>
              )}
            </>
          )}

          {step === 3 && mode === "email" && (
            <>
              <Text style={s.label}>Email *</Text>
              <TextInput
                style={[s.input, !!errors.email && s.inputError]}
                placeholder="you@email.com"
                placeholderTextColor={theme.subText}
                value={email}
                onChangeText={(t) => { setEmail(t); setErrors({}); }}
                autoCapitalize="none"
                keyboardType="email-address"
                returnKeyType="next"
              />
              {!!errors.email && <Text style={s.error}>{errors.email}</Text>}

              <Text style={s.label}>Password *</Text>
              <View style={[s.pwWrap, !!errors.password && s.inputError]}>
                <TextInput
                  style={s.pwInput}
                  placeholder="Min. 6 characters"
                  placeholderTextColor={theme.subText}
                  value={password}
                  onChangeText={(t) => { setPassword(t); setErrors({}); }}
                  secureTextEntry={!showPw}
                  autoCapitalize="none"
                  returnKeyType="done"
                />
                <TouchableOpacity style={s.eyeBtn} onPress={() => setShowPw((p) => !p)}>
                  <Ionicons name={showPw ? "eye-off-outline" : "eye-outline"} size={20} color={theme.subText} />
                </TouchableOpacity>
              </View>
              <View style={s.meter}>
                {[1, 2, 3, 4].map((i) => (
                  <View key={i} style={[s.meterCell, i <= strength && s.meterCellOn]} />
                ))}
              </View>
              <Text style={s.hint}>{strengthLabel}</Text>
              {!!errors.password && <Text style={s.error}>{errors.password}</Text>}

            </>
          )}

          {step === 0 ? (
            <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
              {googleAvailable && (
                <>
                  <TouchableOpacity
                    collapsable={false}
                    style={[s.googleBtn, googleBusy && { opacity: 0.65 }]}
                    onPress={onGoogle}
                    disabled={googleBusy}
                    activeOpacity={0.85}
                  >
                    {googleBusy
                      ? <ActivityIndicator color={theme.text} />
                      : (
                        <>
                          <Ionicons name="logo-google" size={20} color="#EA4335" />
                          <Text style={s.googleTxt}>Continue with Google</Text>
                        </>
                      )}
                  </TouchableOpacity>
                  <View style={s.orRow}>
                    <View style={s.orLine} /><Text style={s.orTxt}>or</Text><View style={s.orLine} />
                  </View>
                </>
              )}
              <TouchableOpacity
                style={[s.btn, { flex: 0, flexDirection: "row", gap: 10 }]}
                onPress={() => { setMode("email"); setStep(1); }}
                activeOpacity={0.85}
              >
                <Ionicons name="mail-outline" size={20} color="#FFFFFF" />
                <Text style={s.btnText}>Sign up with Email</Text>
              </TouchableOpacity>
              <TouchableOpacity style={s.loginWrap} onPress={() => router.push("/(auth)/login")} activeOpacity={0.7}>
                <Text style={s.loginText}>Already have an account? </Text>
                <Text style={[s.loginText, { color: theme.primary, fontWeight: "700" }]}>Login</Text>
              </TouchableOpacity>
            </View>
          ) : (
          <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          {/* Step progress — above the buttons, clear of the status bar */}
          <View style={s.progressWrap}>
            <View style={s.progressRow}>
              <Text style={s.stepName}>{meta.name}</Text>
              <Text style={s.stepCount}>{`Step ${step} of ${total}`}</Text>
            </View>
            <View style={s.cells}>
              {steps.map((_, k) => k + 1).map((i) => (
                <View key={i} style={[s.cell, i <= step && s.cellOn]} />
              ))}
            </View>
          </View>

          <View style={s.footerRow}>
            {step >= 1 && (
              <TouchableOpacity style={s.backBtn} onPress={goBack} activeOpacity={0.8}>
                <Ionicons name="arrow-back" size={20} color={theme.text} />
              </TouchableOpacity>
            )}
            <TouchableOpacity
              collapsable={false}
              style={[s.btn, loading && { opacity: 0.65 }]}
              onPress={onNext}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading
                ? <ActivityIndicator color="#fff" />
                : <Text style={s.btnText}>{step === total ? "Create Account" : "Continue"}</Text>}
            </TouchableOpacity>
          </View>

            <TouchableOpacity style={s.loginWrap} onPress={() => router.push("/(auth)/login")} activeOpacity={0.7}>
              <Text style={s.loginText}>Already have an account? </Text>
              <Text style={[s.loginText, { color: theme.primary, fontWeight: "700" }]}>Login</Text>
            </TouchableOpacity>
          </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </>
  );
}

const makeStyles = (theme: SignupTheme) =>
  StyleSheet.create({
    kav:     { flex: 1, backgroundColor: theme.background },
    scroll:  { flex: 1, backgroundColor: theme.background },
    content: { paddingHorizontal: 24, paddingTop: 20, flexGrow: 1 },

    // Step progress
    progressWrap: { paddingBottom: 14 },
    progressRow:  { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
    stepName:     { fontSize: 13, fontWeight: "700", color: theme.text, textTransform: "uppercase", letterSpacing: 0.4 },
    stepCount:    { fontSize: 13, fontWeight: "600", color: theme.subText },
    cells:        { flexDirection: "row", gap: 6 },
    cell:         { flex: 1, height: 5, borderRadius: 4, backgroundColor: theme.border },
    cellOn:       { backgroundColor: theme.primary },

    title:    { fontSize: 28, fontWeight: "800", color: theme.text, marginBottom: 6 },
    subtitle: { fontSize: 14, color: theme.subText, marginBottom: 6, fontWeight: "500" },
    benefits:     { marginVertical: "auto", paddingVertical: 24, gap: 22 },
    benefitRow:   { flexDirection: "row", alignItems: "center", gap: 14 },
    benefitIcon:  { width: 46, height: 46, borderRadius: 14, alignItems: "center", justifyContent: "center" },
    benefitTitle: { fontSize: 15.5, fontWeight: "700", color: theme.text },
    benefitSub:   { fontSize: 13, color: theme.subText, marginTop: 2 },

    label: {
      fontSize: 13, fontWeight: "700", color: theme.text,
      marginBottom: 6, marginTop: 16,
      textTransform: "uppercase", letterSpacing: 0.4,
    },
    hint:  { fontSize: 12, color: theme.subText, marginTop: 8 },
    error: { fontSize: 12.5, fontWeight: "600", color: "#E5484D", marginTop: 6 },

    input: {
      backgroundColor: theme.card,
      color:           theme.text,
      padding:         14,
      borderRadius:    12,
      fontSize:        15,
      borderWidth:     1,
      borderColor:     theme.border,
    },
    inputError: { borderColor: "#E5484D" },

    // 🤝 Referral code input
    refWrap: {
      flexDirection: "row", alignItems: "center", gap: 10,
      backgroundColor: theme.card, borderRadius: 12,
      borderWidth: 1.5, borderColor: theme.border, borderStyle: "dashed",
      paddingHorizontal: 14,
    },
    refInput: {
      flex: 1, paddingVertical: 14, fontSize: 15,
      color: theme.text, fontWeight: "700", letterSpacing: 1.5,
    },
    refClear: { padding: 4 },

    // Location
    locationBtn: {
      backgroundColor: theme.button,
      flexDirection: "row", alignItems: "center", justifyContent: "center",
      gap: 8, padding: 14, borderRadius: 12,
    },
    locationBtnText: { color: "#FFFFFF", fontWeight: "700", fontSize: 15 },
    locationBtnError: { borderWidth: 2, borderColor: "#E5484D" },

    locCard: {
      flexDirection: "row", alignItems: "center", justifyContent: "space-between",
      backgroundColor: theme.card, borderRadius: 12, borderWidth: 1, borderColor: theme.border,
      paddingVertical: 12, paddingLeft: 14, paddingRight: 8,
    },
    locLeft:   { flexDirection: "row", alignItems: "center", gap: 10 },
    locCity:   { fontSize: 15, fontWeight: "700", color: theme.text },
    locTag:    { fontSize: 12, color: theme.subText, marginTop: 1 },
    cityNote:     { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 10, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: theme.primary + "18" },
    cityNoteSoon: { backgroundColor: "#FEF3C7" },
    cityNoteTxt:  { flex: 1, fontSize: 13, fontWeight: "700", color: theme.primary },
    changeBtn: { paddingVertical: 10, paddingHorizontal: 12 },
    changeTxt: { color: theme.primary, fontWeight: "700", fontSize: 14 },

    // Venue chips
    venueGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    venueBtn: {
      width: "31%", minHeight: 48, alignItems: "center", justifyContent: "center",
      borderRadius: 10, backgroundColor: theme.card,
      borderWidth: 1, borderColor: theme.border, paddingHorizontal: 4,
    },
    venueBtnActive: { backgroundColor: theme.chipOnBg, borderColor: theme.chipOnBg },
    venueTxt:       { color: theme.text, fontWeight: "600", fontSize: 13 },
    venueTxtActive: { color: theme.chipOnText, fontWeight: "700" },

    // Password
    pwWrap: {
      flexDirection: "row", alignItems: "center",
      backgroundColor: theme.card, borderRadius: 12,
      borderWidth: 1, borderColor: theme.border, paddingRight: 8,
    },
    pwInput: { flex: 1, padding: 14, fontSize: 15, color: theme.text },
    eyeBtn:  { padding: 8 },

    meter:       { flexDirection: "row", gap: 6, marginTop: 10 },
    meterCell:   { flex: 1, height: 4, borderRadius: 3, backgroundColor: theme.border },
    meterCellOn: { backgroundColor: theme.primary },

    // Review

    // Footer
    footer:    { marginTop: "auto", paddingTop: 28, backgroundColor: theme.background },
    footerRow: { flexDirection: "row", gap: 10 },
    backBtn: {
      width: 54, height: 54, borderRadius: 14, alignItems: "center", justifyContent: "center",
      backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border,
    },
    btn: {
      flex: 1, backgroundColor: theme.button,
      height: 54, borderRadius: 14, alignItems: "center", justifyContent: "center",
    },
    btnText: { color: "#FFFFFF", fontWeight: "800", fontSize: 16 },

    loginWrap: { flexDirection: "row", justifyContent: "center", marginTop: 18 },

    // Start screen
    googleBtn: {
      height: 54, borderRadius: 14, flexDirection: "row", gap: 10,
      alignItems: "center", justifyContent: "center",
      backgroundColor: theme.background, borderWidth: 1.5, borderColor: theme.border,
    },
    googleTxt: { color: theme.text, fontWeight: "700", fontSize: 16 },
    orRow:  { flexDirection: "row", alignItems: "center", gap: 12, marginVertical: 18 },
    orLine: { flex: 1, height: 1, backgroundColor: theme.border },
    orTxt:  { fontSize: 13, color: theme.subText },

    // Signed-in-with-Google card
    gCard: {
      flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12,
      backgroundColor: theme.card, borderRadius: 14, borderWidth: 1, borderColor: theme.border, padding: 12,
    },
    gAvatar:    { width: 44, height: 44, borderRadius: 22, backgroundColor: "#2563EB", alignItems: "center", justifyContent: "center" },
    gAvatarTxt: { color: "#FFFFFF", fontWeight: "800", fontSize: 18 },
    gTitle:     { fontSize: 15, fontWeight: "700", color: theme.text },
    gMail:      { fontSize: 13, color: theme.subText, marginTop: 1 },

    // "Have a referral code?"
    refLink:    { flexDirection: "row", alignItems: "center", gap: 6, marginTop: 18, minHeight: 44, alignSelf: "flex-start" },
    refLinkTxt: { color: theme.link, fontSize: 14, fontWeight: "700" },
    loginText: { fontSize: 14, color: theme.subText },
  });