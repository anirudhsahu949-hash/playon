/**
 * app/admin/add-snooker.tsx — Add a Snooker / Pool club (admin only)
 *
 * WHY THIS IS A SEPARATE SCREEN
 * A turf is ONE bookable ground: one price, one slot grid. A snooker club is
 * SIX bookable tables in two price groups, all playable at the same time.
 * The turf booking engine has no idea of "how many of this thing are free",
 * so this venue gets its own shape and its own booking screen, exactly the way
 * Add-gym.tsx and add-ballmachine.tsx did it.
 *
 * Saved to the SAME `turfs` collection with venueType: "snooker", so the admin
 * turf list, settlements, booking-rules and owner screens pick it up with no
 * changes.
 *
 * ⚠️ AFTER THIS SCREEN, DO STEP 2 (cards + filters) BEFORE TESTING THE APP:
 *    app/(tabs)/index.tsx    → actualTurfs must also exclude venueType "snooker"
 *    app/(tabs)/explore.tsx  → same, plus the snooker card
 * Without that, this club shows a turf card with ₹0/hr and opens the wrong
 * booking flow — the same bug ball_machine venues had.
 *
 * Needs nothing new installed: expo-image-picker / expo-image-manipulator are
 * already used by utils/cloudinary.ts.
 */
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, TextInput,
  Alert, ActivityIndicator, Switch, StatusBar, Image, Platform,
  KeyboardAvoidingView,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useEffect, useMemo, useState } from "react";
import { db } from "../../firebaseConfig";
import {
  collection, addDoc, getDocs, query, where, serverTimestamp,
} from "firebase/firestore";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { City, fetchCities } from "../../utils/cities";
import { pickPhotos, takePhoto, uploadPhoto, cldThumb } from "../../utils/cloudinary";

const DARK   = "#0A0F1E";
const ACCENT = "#0EA5A4";
const GREEN  = "#15803D";

// ── Facilities a snooker/pool club actually has ───────────────────────────────
const FACILITIES = [
  "AC Hall", "Parking", "Canteen", "Cold Drinks", "Washroom",
  "Waiting Area", "Music", "CCTV", "Card Payment", "Smoking Zone",
];

// ── One table group = one price tier (e.g. 4 big snooker tables at ₹270) ─────
type DraftGroup = {
  key: string;        // local-only React key
  id: string;         // stored id: "big" | "small" | custom slug
  label: string;      // "Snooker" / "Pool"
  count: string;      // how many tables of this kind
  price: string;      // ₹ per hour
};

let groupSeq = 0;
const newGroup = (id: string, label: string, count: string, price: string): DraftGroup => ({
  key: `g${++groupSeq}`, id, label, count, price,
});

// Durations a player may book. 30-min steps, as decided.
const DURATION_OPTIONS = [30, 60, 90, 120];

type Owner = {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
  businessName?: string;
};

function fmtHour(h: number): string {
  const x = ((h % 24) + 24) % 24;
  if (x === 0) return "12:00 AM";
  if (x === 12) return "12:00 PM";
  return x < 12 ? `${x}:00 AM` : `${x - 12}:00 PM`;
}

// Turns "Snooker Big" → "snooker-big" for a stable group id
function slugify(s: string): string {
  return s.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "group";
}

function SectionHeader({ number, title, subtitle }: { number: string; title: string; subtitle: string }) {
  return (
    <View style={s.sectionHeader}>
      <View style={s.sectionNum}><Text style={s.sectionNumText}>{number}</Text></View>
      <View style={{ flex: 1 }}>
        <Text style={s.sectionTitle}>{title}</Text>
        <Text style={s.sectionSub}>{subtitle}</Text>
      </View>
    </View>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={{ marginTop: 14 }}>
      <Text style={s.fieldLabel}>{label}</Text>
      {children}
    </View>
  );
}

export default function AddSnookerClub() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  // ── 1 · Club details ──────────────────────────────────────────────────────
  const [name,     setName]     = useState("");
  const [locality, setLocality] = useState("");
  const [location, setLocation] = useState("");
  const [mapLink,  setMapLink]  = useState("");
  const [lat,      setLat]      = useState("");
  const [lng,      setLng]      = useState("");

  const [cities, setCities] = useState<City[]>([]);
  const [cityId, setCityId] = useState("");
  const selectedCity = cities.find((c) => c.id === cityId) || null;

  // ── 2 · Tables & price ────────────────────────────────────────────────────
  // Defaults are Hunter Snooker Club's numbers — change them for other clubs.
  const [groups, setGroups] = useState<DraftGroup[]>([
    newGroup("big",   "Snooker", "4", "270"),
    newGroup("small", "Pool",    "2", "170"),
  ]);

  // ── 3 · Timings ───────────────────────────────────────────────────────────
  const [openingTime, setOpeningTime] = useState("11");
  const [closingTime, setClosingTime] = useState("25");   // 25 = 1 AM next day

  // ── 4 · Contact ───────────────────────────────────────────────────────────
  const [clubPhone,    setClubPhone]    = useState("");
  const [clubWhatsapp, setClubWhatsapp] = useState("");

  // ── 5 · Payment ───────────────────────────────────────────────────────────
  // "full"    → player pays the whole amount in the app
  // "advance" → player pays `advanceAmount`, rest at the club counter
  const [payMode,       setPayMode]       = useState<"full" | "advance">("full");
  const [advanceAmount, setAdvanceAmount] = useState("50");

  // ── 6 · Photos ────────────────────────────────────────────────────────────
  const [images,     setImages]     = useState<string[]>([]);
  const [imageInput, setImageInput] = useState("");
  const [uploading,  setUploading]  = useState(false);

  // ── 7 · Facilities ────────────────────────────────────────────────────────
  const [facilities, setFacilities] = useState<string[]>([]);

  // ── 8 · Owner (optional — a club can go live before its login exists) ─────
  const [owners,        setOwners]        = useState<Owner[]>([]);
  const [loadingOwners, setLoadingOwners] = useState(true);
  const [ownerSearch,   setOwnerSearch]   = useState("");
  const [selectedOwner, setSelectedOwner] = useState<Owner | null>(null);

  const [active, setActive] = useState(true);
  const [saving, setSaving] = useState(false);

  // ── Load cities + owners ──────────────────────────────────────────────────
  useEffect(() => {
    (async () => {
      try {
        const list = await fetchCities(true);
        setCities(list);
        const def = list.find((c) => c.isDefault && c.status === "live");
        if (def) setCityId(def.id);
      } catch {
        Alert.alert("Cities", "Could not load cities. Add one in Admin → Cities first.");
      }
    })();

    (async () => {
      try {
        const snap = await getDocs(query(collection(db, "users"), where("role", "==", "owner")));
        setOwners(snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })));
      } catch {
        // not fatal — owner is optional on this screen
      } finally {
        setLoadingOwners(false);
      }
    })();
  }, []);

  const filteredOwners = useMemo(() => {
    const q = ownerSearch.trim().toLowerCase();
    if (!q) return owners;
    return owners.filter((o) =>
      [o.name, o.email, o.phone, o.businessName].some((f) => String(f || "").toLowerCase().includes(q))
    );
  }, [owners, ownerSearch]);

  // ── Group helpers ─────────────────────────────────────────────────────────
  const setGroupField = (key: string, field: keyof DraftGroup, value: string) =>
    setGroups((prev) => prev.map((g) => (g.key === key ? { ...g, [field]: value } : g)));

  const addGroup = () => setGroups((prev) => [...prev, newGroup("", "", "1", "")]);

  const removeGroup = (key: string) => {
    if (groups.length <= 1) return Alert.alert("Keep one", "A club needs at least one table type.");
    setGroups((prev) => prev.filter((g) => g.key !== key));
  };

  const totalTables = groups.reduce((sum, g) => sum + (Number(g.count) || 0), 0);

  const cheapest = useMemo(() => {
    const prices = groups.map((g) => Number(g.price) || 0).filter((p) => p > 0);
    return prices.length ? Math.min(...prices) : 0;
  }, [groups]);

  // ── Facilities ────────────────────────────────────────────────────────────
  const toggleFacility = (label: string) =>
    setFacilities((prev) => (prev.includes(label) ? prev.filter((f) => f !== label) : [...prev, label]));

  // ── Photos ────────────────────────────────────────────────────────────────
  const addPhotos = async (fromCamera: boolean) => {
    try {
      setUploading(true);
      const uris = fromCamera
        ? [await takePhoto()].filter(Boolean) as string[]
        : await pickPhotos(5 - images.length);
      if (uris.length === 0) return;
      const urls: string[] = [];
      for (const uri of uris) urls.push(await uploadPhoto(uri, "snooker-club"));
      setImages((prev) => [...prev, ...urls].slice(0, 5));
    } catch (e: any) {
      if (e?.message === "PERMISSION") {
        Alert.alert("Permission needed", "Allow photo access to add club photos.");
      } else {
        Alert.alert("Upload failed", e?.message || "Check your internet and try again.");
      }
    } finally {
      setUploading(false);
    }
  };

  const addImageLink = () => {
    const url = imageInput.trim();
    if (!url) return;
    setImages((prev) => [...prev, url].slice(0, 5));
    setImageInput("");
  };

  const removeImage = (i: number) => setImages((prev) => prev.filter((_, idx) => idx !== i));

  // ── Validate ──────────────────────────────────────────────────────────────
  const validate = (): string | null => {
    if (!name.trim())     return "Club name is required.";
    if (!cityId)          return cities.length === 0
      ? "No cities set up yet. Go to Admin → Cities and add one first."
      : "Pick the city this club is in.";
    if (!locality.trim()) return "Area / locality is required (e.g. Rajapeth, Camp).";
    if (!location.trim()) return "Location is required.";

    for (const g of groups) {
      if (!g.label.trim())               return "Every table type needs a name (e.g. Snooker, Pool).";
      if (!(Number(g.count) >= 1))       return `How many ${g.label.trim()} tables? Enter 1 or more.`;
      if (!(Number(g.price) > 0))        return `Enter a valid hourly price for ${g.label.trim()}.`;
    }
    const ids = groups.map((g) => (g.id.trim() ? slugify(g.id) : slugify(g.label)));
    if (new Set(ids).size !== ids.length) return "Two table types have the same name. Make them different.";
    if (totalTables > 40)                 return "That's more than 40 tables — check the counts.";

    const o = Number(openingTime), c = Number(closingTime);
    if (!(o >= 0 && o <= 23))  return "Opening hour must be 0–23.";
    if (!(c >= 1 && c <= 28))  return "Closing hour must be 1–28 (25 = 1 AM, 26 = 2 AM, 28 = 4 AM).";
    if (c <= o)                return "Closing hour must be after opening hour.";
    if (c > 24 && o < c - 24)
      return `A club open past midnight must open at ${c - 24} AM or later, so late slots don't overlap the next morning.`;
    if (c - o < 1)             return "The club must be open for at least an hour.";

    if (clubPhone.trim() && clubPhone.replace(/\D/g, "").length < 10)
      return "Enter a valid 10-digit club phone number, or leave it empty.";

    if (payMode === "advance") {
      const a = Number(advanceAmount);
      if (!(a > 0))        return "Enter a valid advance amount.";
      if (a > cheapest)    return `Advance can't be more than the cheapest half-hour-plus rate (₹${cheapest}).`;
    }

    if (lat.trim() || lng.trim()) {
      const la = Number(lat), ln = Number(lng);
      if (!lat.trim() || !lng.trim())        return "Enter both latitude and longitude, or leave both empty.";
      if (isNaN(la) || la < -90  || la > 90) return "Latitude must be between -90 and 90.";
      if (isNaN(ln) || ln < -180 || ln > 180) return "Longitude must be between -180 and 180.";
    }

    return null;
  };

  // ── Confirm, then save ────────────────────────────────────────────────────
  const confirmSave = () => {
    const err = validate();
    if (err) return Alert.alert("Check this", err);

    const lines = [
      `${name.trim()} · ${locality.trim()}, ${selectedCity?.name || ""}`,
      ...groups.map((g) => `${g.label.trim()}: ${g.count} tables · ₹${g.price}/hr`),
      `Total: ${totalTables} tables`,
      `Hours: ${fmtHour(Number(openingTime))} – ${fmtHour(Number(closingTime))}`,
      `Slots: 30 min steps · ${DURATION_OPTIONS.map((m) => (m < 60 ? `${m}m` : `${m / 60}h`)).join(" / ")}`,
      payMode === "full" ? "Player pays the full amount in the app" : `Advance ₹${advanceAmount}, rest at the club`,
      `Photos: ${images.length || "none (default photo will show)"}`,
      `Owner: ${selectedOwner ? selectedOwner.name || selectedOwner.email : "not assigned yet"}`,
      `Status: ${active ? "Live now" : "Hidden (saved)"}`,
    ];

    Alert.alert("Add this club?", lines.map((l) => `• ${l}`).join("\n"), [
      { text: "Cancel", style: "cancel" },
      { text: "Add Club", onPress: save },
    ]);
  };

  const save = async () => {
    if (!selectedCity) return;
    setSaving(true);
    try {
      const localityTrim = locality.trim();

      // tableGroups → the price tiers. tables[] → one entry per real table, so
      // the owner board and `assignTable` have a stable id and a human name.
      const tableGroups = groups.map((g) => ({
        id:           g.id.trim() ? slugify(g.id) : slugify(g.label),
        label:        g.label.trim(),
        count:        Number(g.count),
        pricePerHour: Number(g.price),
      }));

      const tables: { id: string; groupId: string; name: string }[] = [];
      let n = 0;
      tableGroups.forEach((grp) => {
        for (let i = 0; i < grp.count; i++) {
          n += 1;
          tables.push({ id: `t${n}`, groupId: grp.id, name: `Table ${n}` });
        }
      });

      const hasPin = !!lat.trim() && !!lng.trim();
      const phone  = clubPhone.replace(/\D/g, "").slice(-10);
      const wa     = (clubWhatsapp.replace(/\D/g, "").slice(-10)) || phone;

      await addDoc(collection(db, "turfs"), {
        // ── identity ──
        name:     name.trim(),
        location: location.trim(),
        area:     localityTrim,
        locality: localityTrim,
        city:     selectedCity.name,
        state:    selectedCity.state,
        cityId:   selectedCity.id,
        cityName: selectedCity.name,

        // ── what kind of venue this is ──
        venueType: "snooker",
        // Sports are what the filter chips and search read.
        sport: ["Snooker", "Pool"],

        // ── the tables ──
        tableGroups,
        tables,
        tableCount: tables.length,

        // ── booking rules ──
        slotDuration:    30,                 // the grid step, in minutes
        durationOptions: DURATION_OPTIONS,   // what a player may pick
        openingTime: Number(openingTime),
        closingTime: Number(closingTime),

        // No single-ground slot booking here — the per-table flow replaces it.
        // Any screen reading this knows to skip the turf slot picker.
        slotBookingEnabled: false,

        // ── price ──
        // fromPrice is what the card shows ("From ₹170/hr").
        // dayPrice/nightPrice/price are filled with the same number so older
        // screens that read them (admin list, settlement) never see ₹0/NaN.
        fromPrice:  cheapest,
        dayPrice:   cheapest,
        nightPrice: cheapest,
        price:      cheapest,

        advancePayment: payMode,                                  // "full" | "advance"
        bookingPrice:   payMode === "advance" ? Number(advanceAmount) : 0,

        // ── contact ──
        bookingMode:  "online",
        bookingPhone: "",            // online club — the call option is not the main path
        venuePhone:   phone,
        venueWhatsapp: wa,

        // ── map ──
        mapLink: mapLink.trim() || (hasPin ? `https://maps.google.com/?q=${lat.trim()},${lng.trim()}` : ""),
        ...(hasPin ? { latitude: Number(Number(lat).toFixed(6)), longitude: Number(Number(lng).toFixed(6)) } : {}),

        // ── media & facilities ──
        image:  images[0] || "",
        images,
        facilities,

        // ── owner ──
        ownerId:    selectedOwner?.id    || "",
        ownerName:  selectedOwner?.name  || "",
        ownerEmail: selectedOwner?.email || "",

        // ── meta ──
        active,
        rating:    0,
        createdAt: serverTimestamp(),
      });

      Alert.alert(
        "Club added ✓",
        `${name.trim()} is ${active ? "live" : "saved as hidden"} with ${tables.length} tables.`,
        [{ text: "OK", onPress: () => router.back() }],
      );
    } catch (e: any) {
      console.error(e);
      Alert.alert("Error", e?.message || "Could not add the club. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  // ── UI ────────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <StatusBar barStyle="light-content" backgroundColor={DARK} />

      <View style={s.header}>
        <TouchableOpacity style={s.backBtn} onPress={() => router.back()} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={22} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={{ flex: 1 }}>
          <Text style={s.headerTitle}>Add Snooker / Pool Club</Text>
          <Text style={s.headerSub}>Tables, hourly price, 30-minute slots</Text>
        </View>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 120 }}
          keyboardShouldPersistTaps="handled"
        >

          {/* ═══ 1 · CLUB DETAILS ═══ */}
          <View style={s.card}>
            <SectionHeader number="1" title="Club details" subtitle="Name, city and where it is" />

            <Field label="Club Name *">
              <TextInput
                style={s.input} placeholder="e.g. Hunter Snooker Club"
                placeholderTextColor="#9CA3AF" value={name} onChangeText={setName}
              />
            </Field>

            <Field label="City *">
              {cities.length === 0 ? (
                <Text style={s.hint}>No cities yet. Add one in Admin → Cities.</Text>
              ) : (
                <View style={s.chipRow}>
                  {cities.map((c) => {
                    const on = cityId === c.id;
                    return (
                      <TouchableOpacity
                        key={c.id}
                        style={[s.chip, on && s.chipOn]}
                        onPress={() => setCityId(c.id)}
                      >
                        <Text style={[s.chipTxt, on && s.chipTxtOn]}>
                          {c.name}{c.status !== "live" ? " (soon)" : ""}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}
            </Field>

            <Field label="Area / Locality *">
              <TextInput
                style={s.input} placeholder="e.g. Rajapeth"
                placeholderTextColor="#9CA3AF" value={locality} onChangeText={setLocality}
              />
            </Field>

            <Field label="Full location *">
              <TextInput
                style={s.input} placeholder="e.g. Shop 4, Jaistambh Chowk, Rajapeth"
                placeholderTextColor="#9CA3AF" value={location} onChangeText={setLocation}
              />
              <Text style={s.hint}>Shown on the club page under the name.</Text>
            </Field>

            <Field label="Latitude / Longitude (optional)">
              <View style={s.row2}>
                <TextInput
                  style={[s.input, { flex: 1 }]} placeholder="20.932000"
                  placeholderTextColor="#9CA3AF" keyboardType="numbers-and-punctuation"
                  value={lat} onChangeText={setLat}
                />
                <View style={{ width: 12 }} />
                <TextInput
                  style={[s.input, { flex: 1 }]} placeholder="77.750000"
                  placeholderTextColor="#9CA3AF" keyboardType="numbers-and-punctuation"
                  value={lng} onChangeText={setLng}
                />
              </View>
              <Text style={s.hint}>Without these, no distance shows on the card. Copy them from Google Maps.</Text>
            </Field>

            <Field label="Google Maps link (optional)">
              <TextInput
                style={s.input} placeholder="https://maps.app.goo.gl/..."
                placeholderTextColor="#9CA3AF" autoCapitalize="none"
                value={mapLink} onChangeText={setMapLink}
              />
            </Field>
          </View>

          {/* ═══ 2 · TABLES & PRICE ═══ */}
          <View style={s.card}>
            <SectionHeader
              number="2" title="Tables & price"
              subtitle="One row per table type — this is what players pick from"
            />

            {groups.map((g, i) => (
              <View key={g.key} style={s.groupBox}>
                <View style={s.groupTop}>
                  <Text style={s.groupTitle}>Table type {i + 1}</Text>
                  {groups.length > 1 && (
                    <TouchableOpacity onPress={() => removeGroup(g.key)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                      <Ionicons name="trash-outline" size={17} color="#DC2626" />
                    </TouchableOpacity>
                  )}
                </View>

                <TextInput
                  style={s.input} placeholder="Name players see — e.g. Snooker (big table)"
                  placeholderTextColor="#9CA3AF"
                  value={g.label} onChangeText={(v) => setGroupField(g.key, "label", v)}
                />

                <View style={[s.row2, { marginTop: 10 }]}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.smallLabel}>How many tables</Text>
                    <TextInput
                      style={s.input} placeholder="4" placeholderTextColor="#9CA3AF"
                      keyboardType="numeric"
                      value={g.count} onChangeText={(v) => setGroupField(g.key, "count", v.replace(/\D/g, ""))}
                    />
                  </View>
                  <View style={{ width: 12 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={s.smallLabel}>₹ per hour</Text>
                    <TextInput
                      style={s.input} placeholder="270" placeholderTextColor="#9CA3AF"
                      keyboardType="numeric"
                      value={g.price} onChangeText={(v) => setGroupField(g.key, "price", v.replace(/\D/g, ""))}
                    />
                  </View>
                </View>

                {Number(g.price) > 0 && (
                  <Text style={s.hint}>
                    30 min ₹{Math.round(Number(g.price) / 2)} · 1 hr ₹{Number(g.price)} · 2 hr ₹{Number(g.price) * 2}
                  </Text>
                )}
              </View>
            ))}

            <TouchableOpacity style={s.addGroupBtn} onPress={addGroup}>
              <Ionicons name="add" size={18} color={ACCENT} />
              <Text style={s.addGroupTxt}>Add another table type</Text>
            </TouchableOpacity>

            <View style={s.totalBox}>
              <Ionicons name="grid-outline" size={16} color={GREEN} />
              <Text style={s.totalTxt}>
                {totalTables} table{totalTables === 1 ? "" : "s"} in total
                {cheapest > 0 ? ` · card will show "From ₹${cheapest}/hr"` : ""}
              </Text>
            </View>
            <Text style={s.hint}>
              Tables get numbered automatically — Table 1, Table 2 … in the order of the rows above.
              A player books a table TYPE; the number is given at the counter.
            </Text>
          </View>

          {/* ═══ 3 · TIMINGS ═══ */}
          <View style={s.card}>
            <SectionHeader number="3" title="Timings" subtitle="Clubs that run past midnight are fine" />

            <View style={s.row2}>
              <View style={{ flex: 1 }}>
                <Text style={s.smallLabel}>Opens (0–23)</Text>
                <TextInput
                  style={s.input} placeholder="11" placeholderTextColor="#9CA3AF"
                  keyboardType="numeric" value={openingTime} onChangeText={setOpeningTime}
                />
              </View>
              <View style={{ width: 12 }} />
              <View style={{ flex: 1 }}>
                <Text style={s.smallLabel}>Closes (1–28)</Text>
                <TextInput
                  style={s.input} placeholder="25" placeholderTextColor="#9CA3AF"
                  keyboardType="numeric" value={closingTime} onChangeText={setClosingTime}
                />
              </View>
            </View>
            <Text style={s.hint}>
              25 = 1 AM · 26 = 2 AM · 27 = 3 AM · 28 = 4 AM (next morning).
              {Number(openingTime) >= 0 && Number(closingTime) > Number(openingTime)
                ? `  Players will see: ${fmtHour(Number(openingTime))} – ${fmtHour(Number(closingTime))}.`
                : ""}
            </Text>

            <View style={s.infoBox}>
              <Ionicons name="time-outline" size={16} color="#1D4ED8" />
              <Text style={s.infoTxt}>
                Slots are fixed at 30-minute steps, and a player can book{" "}
                {DURATION_OPTIONS.map((m) => (m < 60 ? `${m} min` : `${m / 60} hr`)).join(" / ")}.
              </Text>
            </View>
          </View>

          {/* ═══ 4 · CONTACT ═══ */}
          <View style={s.card}>
            <SectionHeader number="4" title="Club contact" subtitle="For the Call button and booking alerts" />

            <Field label="Club phone (optional)">
              <TextInput
                style={s.input} placeholder="10 digits" placeholderTextColor="#9CA3AF"
                keyboardType="phone-pad" maxLength={13}
                value={clubPhone} onChangeText={setClubPhone}
              />
            </Field>

            <Field label="WhatsApp (optional)">
              <TextInput
                style={s.input} placeholder="Leave empty to use the phone number"
                placeholderTextColor="#9CA3AF" keyboardType="phone-pad" maxLength={13}
                value={clubWhatsapp} onChangeText={setClubWhatsapp}
              />
              <Text style={s.hint}>Every booking alert goes to this number until the club has its own login.</Text>
            </Field>
          </View>

          {/* ═══ 5 · PAYMENT ═══ */}
          <View style={s.card}>
            <SectionHeader number="5" title="Payment" subtitle="How much the player pays in the app" />

            <View style={s.modeRow}>
              {([
                { key: "full",    label: "Full amount", icon: "card-outline" },
                { key: "advance", label: "Advance only", icon: "cash-outline" },
              ] as const).map((m) => {
                const on = payMode === m.key;
                return (
                  <TouchableOpacity
                    key={m.key} style={[s.modeBtn, on && s.modeBtnOn]}
                    onPress={() => setPayMode(m.key)}
                  >
                    <Ionicons name={m.icon as any} size={14} color={on ? "#FFFFFF" : "#6B7280"} style={{ marginRight: 6 }} />
                    <Text style={[s.modeTxt, on && s.modeTxtOn]}>{m.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {payMode === "advance" ? (
              <Field label="Advance amount (₹) *">
                <TextInput
                  style={s.input} placeholder="50" placeholderTextColor="#9CA3AF"
                  keyboardType="numeric"
                  value={advanceAmount} onChangeText={(v) => setAdvanceAmount(v.replace(/\D/g, ""))}
                />
                <Text style={s.hint}>Rest is collected at the club counter.</Text>
              </Field>
            ) : (
              <Text style={s.hint}>
                A 1-hour snooker table = ₹{groups[0] ? Number(groups[0].price) || 0 : 0} paid in the app.
                Simplest for the club — nothing to collect at the counter.
              </Text>
            )}
          </View>

          {/* ═══ 6 · PHOTOS ═══ */}
          <View style={s.card}>
            <SectionHeader number="6" title="Photos" subtitle="Up to 5 · first one is the cover" />

            <View style={s.photoBtnRow}>
              <TouchableOpacity
                style={[s.photoBtn, (uploading || images.length >= 5) && { opacity: 0.5 }]}
                onPress={() => addPhotos(false)} disabled={uploading || images.length >= 5}
              >
                <Ionicons name="images-outline" size={17} color="#FFFFFF" />
                <Text style={s.photoBtnTxt}>Gallery</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[s.photoBtn, (uploading || images.length >= 5) && { opacity: 0.5 }]}
                onPress={() => addPhotos(true)} disabled={uploading || images.length >= 5}
              >
                <Ionicons name="camera-outline" size={17} color="#FFFFFF" />
                <Text style={s.photoBtnTxt}>Camera</Text>
              </TouchableOpacity>
            </View>

            {uploading && (
              <View style={s.uploadingRow}>
                <ActivityIndicator size="small" color={ACCENT} />
                <Text style={s.hint}>Uploading…</Text>
              </View>
            )}

            {images.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 12 }}>
                {images.map((url, i) => (
                  <View key={`${url}-${i}`} style={s.thumbWrap}>
                    <Image source={{ uri: cldThumb(url, 300) }} style={s.thumb} />
                    {i === 0 && <View style={s.coverTag}><Text style={s.coverTagTxt}>COVER</Text></View>}
                    <TouchableOpacity style={s.thumbX} onPress={() => removeImage(i)} accessibilityLabel="Remove photo">
                      <Ionicons name="close" size={13} color="#FFFFFF" />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}

            <Field label="…or paste a photo link">
              <View style={s.row2}>
                <TextInput
                  style={[s.input, { flex: 1 }]} placeholder="https://..."
                  placeholderTextColor="#9CA3AF" autoCapitalize="none"
                  value={imageInput} onChangeText={setImageInput}
                />
                <TouchableOpacity style={s.addLinkBtn} onPress={addImageLink}>
                  <Ionicons name="add" size={20} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
            </Field>
          </View>

          {/* ═══ 7 · FACILITIES ═══ */}
          <View style={s.card}>
            <SectionHeader number="7" title="Facilities" subtitle="Shown as chips on the club page" />
            <View style={s.chipRow}>
              {FACILITIES.map((f) => {
                const on = facilities.includes(f);
                return (
                  <TouchableOpacity key={f} style={[s.chip, on && s.chipOn]} onPress={() => toggleFacility(f)}>
                    <Text style={[s.chipTxt, on && s.chipTxtOn]}>{f}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* ═══ 8 · OWNER ═══ */}
          <View style={s.card}>
            <SectionHeader number="8" title="Owner" subtitle="Optional — a club can go live before its login exists" />

            {loadingOwners ? (
              <ActivityIndicator size="small" color={ACCENT} style={{ marginTop: 14 }} />
            ) : owners.length === 0 ? (
              <Text style={s.hint}>No owner accounts yet. Create one in Admin → Owners, then edit this club.</Text>
            ) : (
              <>
                <TextInput
                  style={[s.input, { marginTop: 14 }]} placeholder="Search owner by name, phone or email"
                  placeholderTextColor="#9CA3AF" value={ownerSearch} onChangeText={setOwnerSearch}
                />
                <View style={{ marginTop: 10 }}>
                  <TouchableOpacity
                    style={[s.ownerRow, !selectedOwner && s.ownerRowOn]}
                    onPress={() => setSelectedOwner(null)}
                  >
                    <Ionicons
                      name={!selectedOwner ? "radio-button-on" : "radio-button-off"}
                      size={18} color={!selectedOwner ? GREEN : "#9CA3AF"}
                    />
                    <Text style={s.ownerName}>No owner yet (assign later)</Text>
                  </TouchableOpacity>

                  {filteredOwners.slice(0, 15).map((o) => {
                    const on = selectedOwner?.id === o.id;
                    return (
                      <TouchableOpacity
                        key={o.id} style={[s.ownerRow, on && s.ownerRowOn]}
                        onPress={() => setSelectedOwner(o)}
                      >
                        <Ionicons
                          name={on ? "radio-button-on" : "radio-button-off"}
                          size={18} color={on ? GREEN : "#9CA3AF"}
                        />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.ownerName} numberOfLines={1}>{o.name || "Unnamed"}</Text>
                          <Text style={s.ownerMeta} numberOfLines={1}>
                            {[o.phone, o.email].filter(Boolean).join(" · ")}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
          </View>

          {/* ═══ STATUS ═══ */}
          <View style={s.card}>
            <View style={s.switchRow}>
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={s.switchTitle}>Show in the app now</Text>
                <Text style={s.hint}>Turn off to save the club without players seeing it.</Text>
              </View>
              <Switch
                value={active} onValueChange={setActive}
                trackColor={{ false: "#E5E7EB", true: GREEN }} thumbColor="#FFFFFF"
              />
            </View>
          </View>

          <View style={s.warnBox}>
            <Ionicons name="warning-outline" size={16} color="#B45309" />
            <Text style={s.warnTxt}>
              Next step after saving: add {`venueType !== "snooker"`} to the turf filters in
              (tabs)/index.tsx and explore.tsx, or this club will show a turf card with ₹0/hr.
            </Text>
          </View>

        </ScrollView>

        <View style={[s.saveBar, { paddingBottom: insets.bottom + 12 }]}>
          <TouchableOpacity
            style={[s.saveBtn, saving && { opacity: 0.6 }]}
            onPress={confirmSave} disabled={saving}
          >
            {saving
              ? <ActivityIndicator size="small" color="#FFFFFF" />
              : <>
                  <Ionicons name="checkmark-circle-outline" size={19} color="#FFFFFF" />
                  <Text style={s.saveTxt}>Add Club</Text>
                </>}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F4F6FA" },

  header:      { backgroundColor: DARK, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 14 },
  backBtn:     { width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(255,255,255,0.1)", alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 17, fontWeight: "800", color: "#FFFFFF" },
  headerSub:   { fontSize: 11.5, color: "#9CA3AF", marginTop: 2 },

  card: { backgroundColor: "#FFFFFF", borderRadius: 16, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: "#E5E7EB" },

  sectionHeader:  { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  sectionNum:     { width: 26, height: 26, borderRadius: 13, backgroundColor: ACCENT, alignItems: "center", justifyContent: "center" },
  sectionNumText: { fontSize: 13, fontWeight: "900", color: "#FFFFFF" },
  sectionTitle:   { fontSize: 15.5, fontWeight: "800", color: DARK },
  sectionSub:     { fontSize: 11.5, color: "#6B7280", marginTop: 2 },

  fieldLabel: { fontSize: 12, fontWeight: "800", color: "#374151", marginBottom: 6, letterSpacing: 0.2 },
  smallLabel: { fontSize: 11, fontWeight: "700", color: "#6B7280", marginBottom: 5 },
  input:      { borderWidth: 1, borderColor: "#D1D5DB", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 11, fontSize: 14, color: DARK, backgroundColor: "#FFFFFF" },
  hint:       { fontSize: 11.5, color: "#6B7280", marginTop: 6, lineHeight: 16 },
  row2:       { flexDirection: "row", alignItems: "flex-start" },

  chipRow:   { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 },
  chip:      { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 99, borderWidth: 1, borderColor: "#D1D5DB", backgroundColor: "#FFFFFF" },
  chipOn:    { backgroundColor: DARK, borderColor: DARK },
  chipTxt:   { fontSize: 12.5, fontWeight: "600", color: "#374151" },
  chipTxtOn: { color: "#FFFFFF", fontWeight: "700" },

  groupBox:   { marginTop: 14, padding: 12, borderRadius: 12, backgroundColor: "#F9FAFB", borderWidth: 1, borderColor: "#E5E7EB" },
  groupTop:   { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 },
  groupTitle: { fontSize: 12, fontWeight: "800", color: "#6B7280", letterSpacing: 0.3 },

  addGroupBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, marginTop: 12, paddingVertical: 11, borderRadius: 10, borderWidth: 1.5, borderColor: ACCENT, borderStyle: "dashed" },
  addGroupTxt: { fontSize: 13, fontWeight: "800", color: ACCENT },

  totalBox: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 14, padding: 11, borderRadius: 10, backgroundColor: "#F0FDF4" },
  totalTxt: { flex: 1, fontSize: 12.5, fontWeight: "700", color: "#15803D" },

  infoBox: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginTop: 14, padding: 11, borderRadius: 10, backgroundColor: "#EFF6FF" },
  infoTxt: { flex: 1, fontSize: 12, color: "#1D4ED8", lineHeight: 17, fontWeight: "600" },

  warnBox: { flexDirection: "row", alignItems: "flex-start", gap: 8, padding: 12, borderRadius: 12, backgroundColor: "#FEF3C7", marginBottom: 14 },
  warnTxt: { flex: 1, fontSize: 11.5, color: "#B45309", lineHeight: 17, fontWeight: "600" },

  modeRow:   { flexDirection: "row", gap: 8, marginTop: 14 },
  modeBtn:   { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: 11, borderRadius: 10, borderWidth: 1, borderColor: "#D1D5DB", backgroundColor: "#FFFFFF" },
  modeBtnOn: { backgroundColor: GREEN, borderColor: GREEN },
  modeTxt:   { fontSize: 12.5, fontWeight: "700", color: "#6B7280" },
  modeTxtOn: { color: "#FFFFFF" },

  photoBtnRow:  { flexDirection: "row", gap: 10, marginTop: 14 },
  photoBtn:     { flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 7, paddingVertical: 12, borderRadius: 10, backgroundColor: DARK },
  photoBtnTxt:  { fontSize: 13, fontWeight: "800", color: "#FFFFFF" },
  uploadingRow: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10 },

  thumbWrap:   { marginRight: 10, position: "relative" },
  thumb:       { width: 92, height: 92, borderRadius: 10, backgroundColor: "#E5E7EB" },
  thumbX:      { position: "absolute", top: -5, right: -5, width: 22, height: 22, borderRadius: 11, backgroundColor: "#DC2626", alignItems: "center", justifyContent: "center" },
  coverTag:    { position: "absolute", bottom: 6, left: 6, backgroundColor: GREEN, paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5 },
  coverTagTxt: { fontSize: 8.5, fontWeight: "900", color: "#FFFFFF", letterSpacing: 0.4 },

  addLinkBtn: { marginLeft: 10, width: 44, height: 44, borderRadius: 10, backgroundColor: ACCENT, alignItems: "center", justifyContent: "center" },

  ownerRow:   { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 11, paddingHorizontal: 11, borderRadius: 10, borderWidth: 1, borderColor: "#E5E7EB", marginBottom: 8 },
  ownerRowOn: { borderColor: GREEN, backgroundColor: "#F0FDF4" },
  ownerName:  { fontSize: 13.5, fontWeight: "700", color: DARK },
  ownerMeta:  { fontSize: 11.5, color: "#6B7280", marginTop: 1 },

  switchRow:   { flexDirection: "row", alignItems: "center" },
  switchTitle: { fontSize: 14, fontWeight: "800", color: DARK },

  saveBar: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#FFFFFF", borderTopWidth: 1, borderTopColor: "#E5E7EB", paddingHorizontal: 16, paddingTop: 12 },
  saveBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: GREEN, paddingVertical: 15, borderRadius: 13 },
  saveTxt: { fontSize: 15.5, fontWeight: "800", color: "#FFFFFF" },
});
