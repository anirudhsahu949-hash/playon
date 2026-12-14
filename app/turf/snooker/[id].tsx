/**
 * app/turf/snooker/[id].tsx — the club page AND its booking flow, one file.
 *
 * Reached from the snooker cards on Home and Explore.
 * Everything a player does with a club happens here:
 *   club details → Book a Table → day · table type · how long · start time → reserve.
 *
 * WHAT IT WRITES
 * A normal doc in `bookings`, with the snooker fields added:
 *   tableGroupId · tableGroupLabel · tableId · tableName · startTime ·
 *   durationMinutes · venueType: "snooker"
 * plus `selectedSlots` in the usual half-hour string format, so owner
 * bookings, schedule, settlement and revenue all keep working untouched.
 *
 * PAYMENT
 * Exactly like a turf booking: the server creates the Razorpay order and the
 * server writes the booking. The app never decides the amount and never writes
 * the booking doc — it only says which club, table type, day, start and
 * duration. Needs these two routes in server.js:
 *     POST /create-snooker-order     → { orderId, amount, currency, key }
 *     POST /verify-snooker-payment   → { success, bookingId, tableName }
 * The table number is picked by the server inside a transaction, so two players
 * paying at the same moment can never land on the same table. If the last table
 * goes while someone is on the Razorpay screen, the server refunds them
 * automatically and answers autoRefunded: true.
 */
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Image, Modal,
  ActivityIndicator, Alert, StatusBar, Linking, RefreshControl, Dimensions,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { db, auth } from "../../../firebaseConfig";
import { doc, getDoc, collection, query, where, getDocs } from "firebase/firestore";
import RazorpayCheckout from "react-native-razorpay";
import { DEFAULT_TURF_IMAGE } from "../../../utils/turfDisplay";
import {
  BusyDoc, StartOption, TableGroup,
  groupsOf, groupById, tablesOf, durationOptions,
  openHour, closeHour, priceFor, fromPrice,
  fmtShort, startOptions,
  nowOnClubDay, clubDayOf, dateKeyOf,
} from "../../../utils/snooker";

const { width: SCREEN_W } = Dimensions.get("window");

const SERVER_URL = "https://bookora-backend-95u4.onrender.com";

const BRAND = "#0B1220";
const GREEN = "#15803D";
const MUTED = "#6B7280";

const DAYS_AHEAD = 7;

const DOW = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"];

const durLabel = (m: number): string =>
  m < 60 ? `${m} min` : m % 60 === 0 ? `${m / 60} hr` : `${Math.floor(m / 60)}.${(m % 60) / 6} hr`;

export default function SnookerClubScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();

  const [club,    setClub]    = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);

  // ── Booking sheet state ───────────────────────────────────────────────────
  const [sheetOpen, setSheetOpen] = useState(false);
  const [dayIndex,  setDayIndex]  = useState(0);         // 0 = today (club day)
  const [groupId,   setGroupId]   = useState("");
  const [minutes,   setMinutes]   = useState(60);
  const [start,     setStart]     = useState<number | null>(null);

  const [busyDocs,  setBusyDocs]  = useState<BusyDoc[]>([]);
  const [loadingAvail, setLoadingAvail] = useState(false);
  const [saving,    setSaving]    = useState(false);

  // ── Load the club ─────────────────────────────────────────────────────────
  const loadClub = useCallback(async () => {
    if (!id) return;
    try {
      const snap = await getDoc(doc(db, "turfs", String(id)));
      if (!snap.exists()) { setNotFound(true); return; }
      const data = { id: snap.id, ...(snap.data() as any) };
      setClub(data);

      const groups = groupsOf(data);
      if (groups.length > 0) {
        // Default to the dearest group — usually the full-size snooker table,
        // which is what most players come for.
        const main = [...groups].sort((a, b) => b.pricePerHour - a.pricePerHour)[0];
        setGroupId((prev) => prev || main.id);
      }
      const durs = durationOptions(data);
      setMinutes((prev) => (durs.includes(prev) ? prev : durs.includes(60) ? 60 : durs[0]));
    } catch (e) {
      console.error("snooker club load error:", e);
      Alert.alert("Error", "Could not load this club. Pull down to try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [id]);

  useEffect(() => { loadClub(); }, [loadClub]);

  // ── The 7 days a player may pick, on the CLUB's day scale ─────────────────
  const days = useMemo(() => {
    if (!club) return [];
    const base = clubDayOf(club);
    return Array.from({ length: DAYS_AHEAD }, (_, i) => {
      const d = new Date(base);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [club]);

  const selectedDate = days[dayIndex] || null;
  const dateKey = selectedDate ? dateKeyOf(selectedDate) : "";

  // ── Availability for the chosen day ───────────────────────────────────────
  // Two equality-only queries, so no composite index is needed. If either ever
  // fails we fall back to "whole club" queries and filter in memory, because a
  // booking screen that can't read availability must not let anyone book.
  const loadAvailability = useCallback(async () => {
    if (!club || !dateKey) return;
    setLoadingAvail(true);
    try {
      const [bookSnap, blockSnap] = await Promise.all([
        getDocs(query(
          collection(db, "bookings"),
          where("turfId", "==", club.id),
          where("dateString", "==", dateKey),
        )),
        getDocs(query(
          collection(db, "blockedSlots"),
          where("turfId", "==", club.id),
          where("date", "==", dateKey),
        )),
      ]);
      setBusyDocs([
        ...bookSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })),
        ...blockSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })),
      ]);
    } catch (e) {
      console.error("snooker availability error:", e);
      try {
        const [bookSnap, blockSnap] = await Promise.all([
          getDocs(query(collection(db, "bookings"),     where("turfId", "==", club.id))),
          getDocs(query(collection(db, "blockedSlots"), where("turfId", "==", club.id))),
        ]);
        const keep = (x: any) => (x.dateString || x.date) === dateKey;
        setBusyDocs([
          ...bookSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })).filter(keep),
          ...blockSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) })).filter(keep),
        ]);
      } catch {
        setBusyDocs([]);
        Alert.alert("Couldn't check availability", "Please check your internet and try again.");
      }
    } finally {
      setLoadingAvail(false);
    }
  }, [club, dateKey]);

  useEffect(() => { if (sheetOpen) loadAvailability(); }, [sheetOpen, loadAvailability]);

  // ── Derived ───────────────────────────────────────────────────────────────
  const groups   = useMemo(() => groupsOf(club), [club]);
  const tables   = useMemo(() => tablesOf(club), [club]);
  const durs     = useMemo(() => durationOptions(club), [club]);
  const group    = useMemo(() => groupById(club, groupId), [club, groupId]);
  const total    = useMemo(() => priceFor(group, minutes), [group, minutes]);

  const images: string[] = useMemo(() => {
    const list = Array.isArray(club?.images) ? club.images.filter(Boolean) : [];
    if (list.length > 0) return list;
    return [club?.image || DEFAULT_TURF_IMAGE];
  }, [club]);

  const starts: StartOption[] = useMemo(() => {
    if (!club || !groupId) return [];
    const isToday = dayIndex === 0;
    return startOptions(club, groupId, minutes, busyDocs, isToday ? nowOnClubDay(club) : undefined);
  }, [club, groupId, minutes, busyDocs, dayIndex]);

  const anyFree = starts.some((o) => !o.past && o.free > 0);

  // Reset the chosen time whenever anything that changes availability changes
  useEffect(() => { setStart(null); }, [groupId, minutes, dayIndex]);

  // ── Open / close the sheet ────────────────────────────────────────────────
  const openSheet = () => {
    if (!auth.currentUser) {
      Alert.alert("Login required", "Please log in to book a table.", [
        { text: "Cancel", style: "cancel" },
        { text: "Log In", onPress: () => router.push("/(auth)/login") },
      ]);
      return;
    }
    setSheetOpen(true);
  };

  const callClub = () => {
    const phone = String(club?.venuePhone || club?.bookingPhone || club?.ownerPhone || "").replace(/\D/g, "");
    if (!phone) return Alert.alert("No number yet", "This club hasn't added a phone number.");
    Linking.openURL(`tel:${phone}`).catch(() => Alert.alert("Couldn't call", `Dial ${phone} instead.`));
  };

  const openMap = () => {
    const link = club?.mapLink
      || (club?.latitude != null ? `https://maps.google.com/?q=${club.latitude},${club.longitude}` : "");
    if (!link) return Alert.alert("Map unavailable", "No location saved for this club yet.");
    Linking.openURL(link).catch(() => Alert.alert("Couldn't open the map", "Please try again."));
  };

  // ── Pay, then the server books ────────────────────────────────────────────
  const payAndBook = async () => {
    const user = auth.currentUser;
    if (!user || !club || !group || start == null || !selectedDate) return;

    setSaving(true);
    try {
      // 1 · Ask the server for an order. It reads the price off the club doc,
      //     re-checks that a table of this group is free, and only then makes
      //     the Razorpay order — the app can never decide the amount.
      const orderRes = await fetch(`${SERVER_URL}/create-snooker-order`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          turfId:          club.id,
          dateString:      dateKey,
          groupId:         group.id,
          startMinutes:    Math.round(start * 60),   // 7:30 PM → 1170
          durationMinutes: minutes,
          userId:          user.uid,
        }),
      });
      const order = await orderRes.json();

      if (!orderRes.ok || !order?.orderId) {
        if (orderRes.status === 409) {
          await loadAvailability();
          setStart(null);
          Alert.alert(
            "Just taken",
            order?.error || "That time was booked a moment ago. Please pick another one.",
          );
          return;
        }
        throw new Error(order?.error || "Could not start the payment.");
      }

      // 2 · Razorpay
      const payment: any = await RazorpayCheckout.open({
        description: `${group.label} · ${club.name}`,
        image:       images[0],
        currency:    order.currency || "INR",
        key:         order.key,
        amount:      order.amount,
        name:        "Playon",
        order_id:    order.orderId,
        prefill:     { email: user.email || "" },
        theme:       { color: GREEN },
      } as any);

      // 3 · Verify. The server checks the signature, picks the table inside a
      //     transaction and writes the booking.
      const verifyRes = await fetch(`${SERVER_URL}/verify-snooker-payment`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          order_id:   payment.razorpay_order_id,
          payment_id: payment.razorpay_payment_id,
          signature:  payment.razorpay_signature,
        }),
      });
      const verify = await verifyRes.json();

      if (verify?.success) {
        setSheetOpen(false);
        setStart(null);
        const end = start + minutes / 60;
        Alert.alert(
          "Booked ✓",
          `${verify.tableName || group.label} · ${group.label}\n` +
          `${fmtShort(start)} – ${fmtShort(end)}, ${durLabel(minutes)}\n\n` +
          `₹${priceFor(group, minutes)} paid.`,
          [
            { text: "Done", style: "cancel" },
            {
              text: "My bookings",
              onPress: () => verify.bookingId
                ? router.push({ pathname: "/(tabs)/booking-users", params: { id: verify.bookingId } } as any)
                : router.push("/(tabs)/booking-users"),
            },
          ],
        );
      } else if (verify?.autoRefunded === true) {
        setStart(null);
        Alert.alert(
          "Table just went",
          verify.message ||
            "That table was taken a moment before your payment went through. Your money has been refunded and will reflect in 5–7 business days.",
        );
      } else if (verify?.autoRefunded === false) {
        Alert.alert(
          "Booking failed",
          `${verify.message || "That table is no longer available."}\n\nPayment ID: ${payment.razorpay_payment_id}`,
        );
      } else {
        throw new Error(verify?.error || "Payment could not be verified.");
      }
    } catch (e: any) {
      // Razorpay reports cancel / failure through its own error shape.
      const rp   = e?.error || {};
      const code = rp.code || e?.code || "";
      const desc = String(rp.description || e?.description || e?.message || "");
      const low  = desc.toLowerCase();

      if (code === "PAYMENT_CANCELLED" || low.includes("cancel")) {
        Alert.alert("Payment cancelled", "Your table was not booked.");
      } else if (code === "NETWORK_ERROR" || low.includes("network") || low.includes("internet")) {
        Alert.alert("Network error", "Please check your internet and try again.");
      } else {
        Alert.alert("Couldn't book", desc || "Please try again in a moment.");
      }
    } finally {
      setSaving(false);
      loadAvailability();
    }
  };

  // ── Loading / missing ─────────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={s.center}>
        <StatusBar barStyle="dark-content" />
        <ActivityIndicator size="large" color={BRAND} />
        <Text style={s.centerTxt}>Loading club…</Text>
      </SafeAreaView>
    );
  }

  if (notFound || !club) {
    return (
      <SafeAreaView style={s.center}>
        <StatusBar barStyle="dark-content" />
        <Ionicons name="alert-circle-outline" size={46} color="#D1D5DB" />
        <Text style={s.centerTitle}>Club not found</Text>
        <Text style={s.centerTxt}>It may have been removed.</Text>
        <TouchableOpacity style={s.centerBtn} onPress={() => router.back()}>
          <Text style={s.centerBtnTxt}>Go back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const open  = openHour(club);
  const close = closeHour(club);

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" />

      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 130 }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); loadClub(); }}
            tintColor={BRAND}
          />
        }
      >
        {/* ══ PHOTOS ══ */}
        <View style={s.photoWrap}>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) =>
              setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / SCREEN_W))}
          >
            {images.map((uri, i) => (
              <Image key={`${uri}-${i}`} source={{ uri }} style={s.photo} resizeMode="cover" />
            ))}
          </ScrollView>

          <View style={[s.photoTop, { paddingTop: insets.top + 8 }]}>
            <TouchableOpacity style={s.roundBtn} onPress={() => router.back()} accessibilityLabel="Back">
              <Ionicons name="chevron-back" size={21} color="#fff" />
            </TouchableOpacity>
            <View style={s.typeTag}>
              <View style={s.ball}><View style={s.ballDot} /></View>
              <Text style={s.typeTagTxt}>Snooker &amp; Pool</Text>
            </View>
          </View>

          {images.length > 1 && (
            <View style={s.dots}>
              {images.map((_, i) => (
                <View key={i} style={[s.dot, i === photoIndex && s.dotOn]} />
              ))}
            </View>
          )}
        </View>

        {/* ══ NAME & BASICS ══ */}
        <View style={s.block}>
          <Text style={s.name}>{club.name || "Snooker Club"}</Text>
          <View style={s.locRow}>
            <Ionicons name="location-outline" size={14} color={MUTED} />
            <Text style={s.locTxt}>{club.location || "—"}</Text>
          </View>

          <View style={s.pillRow}>
            <View style={s.pill}>
              <Ionicons name="time-outline" size={12} color={GREEN} />
              <Text style={s.pillTxt}>{fmtShort(open)} – {fmtShort(close)}</Text>
            </View>
            <View style={s.pill}>
              <Ionicons name="grid-outline" size={12} color={GREEN} />
              <Text style={s.pillTxt}>{tables.length} tables</Text>
            </View>
            {durs.length > 0 && (
              <View style={s.pill}>
                <Ionicons name="hourglass-outline" size={12} color={GREEN} />
                <Text style={s.pillTxt}>from {durLabel(durs[0])}</Text>
              </View>
            )}
          </View>
        </View>

        {/* ══ TABLES & PRICE ══ */}
        <View style={s.block}>
          <Text style={s.h2}>Tables &amp; price</Text>
          <Text style={s.h2sub}>You pick the table type — the number is given at the counter</Text>

          <View style={{ gap: 10, marginTop: 13 }}>
            {groups.map((g: TableGroup) => (
              <View key={g.id} style={s.groupRow}>
                <View style={s.groupIcon}>
                  <View style={s.tableIcon}>
                    <View style={[s.tableBall, { left: 7, top: 8 }]} />
                    <View style={[s.tableBall, { left: 15, top: 5, backgroundColor: "#fff" }]} />
                    <View style={[s.tableBall, { left: 22, top: 11 }]} />
                  </View>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.groupLabel}>{g.label}</Text>
                  <Text style={s.groupMeta}>
                    {g.count} table{g.count === 1 ? "" : "s"} · ₹{Math.round(g.pricePerHour / 2)} for 30 min
                  </Text>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={s.groupPrice}>₹{g.pricePerHour}</Text>
                  <Text style={s.groupUnit}>per hour</Text>
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* ══ FACILITIES ══ */}
        {Array.isArray(club.facilities) && club.facilities.length > 0 && (
          <View style={s.block}>
            <Text style={s.h2}>Facilities</Text>
            <View style={s.chipWrap}>
              {club.facilities.map((f: string) => (
                <View key={f} style={s.chip}><Text style={s.chipTxt}>{f}</Text></View>
              ))}
            </View>
          </View>
        )}

        {/* ══ DIRECTIONS ══ */}
        <View style={s.block}>
          <TouchableOpacity style={s.rowBtn} onPress={openMap} activeOpacity={0.8}>
            <View style={s.rowIcon}>
              <Ionicons name="navigate-outline" size={18} color={GREEN} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.rowTitle}>Get directions</Text>
              <Text style={s.rowSub} numberOfLines={1}>{club.location || "Open in Maps"}</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
          </TouchableOpacity>
        </View>
      </ScrollView>

      {/* ══ STICKY BOOK BAR ══ */}
      <View style={[s.bookBar, { paddingBottom: insets.bottom + 12 }]}>
        <TouchableOpacity style={s.callBtn} onPress={callClub} accessibilityLabel="Call the club">
          <Ionicons name="call-outline" size={20} color={GREEN} />
        </TouchableOpacity>
        <View style={{ marginRight: 4 }}>
          <Text style={s.barLabel}>Starts from</Text>
          <Text style={s.barPrice}>₹{fromPrice(club)}<Text style={s.barUnit}>/hr</Text></Text>
        </View>
        <TouchableOpacity style={s.bookBtn} onPress={openSheet} activeOpacity={0.9}>
          <Text style={s.bookBtnTxt}>Book a Table</Text>
        </TouchableOpacity>
      </View>

      {/* ══ BOOKING SHEET ══ */}
      <Modal visible={sheetOpen} transparent animationType="slide" onRequestClose={() => setSheetOpen(false)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 10 }]}>
            <View style={s.handle} />

            <View style={s.sheetHead}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.sheetTitle}>Book a Table</Text>
                <Text style={s.sheetSub} numberOfLines={1}>{club.name}</Text>
              </View>
              <TouchableOpacity
                style={s.closeBtn}
                onPress={() => setSheetOpen(false)}
                disabled={saving}
                accessibilityLabel="Close"
              >
                <Ionicons name="close" size={18} color="#374151" />
              </TouchableOpacity>
            </View>

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 460 }}>
              {/* 1 · DAY */}
              <Text style={s.stepLabel}>1 · Pick a day</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {days.map((d, i) => {
                  const on = i === dayIndex;
                  return (
                    <TouchableOpacity
                      key={i}
                      style={[s.dayChip, on && s.dayChipOn]}
                      onPress={() => setDayIndex(i)}
                      activeOpacity={0.85}
                    >
                      <Text style={[s.dayDow, on && s.dayTxtOn]}>
                        {i === 0 ? "TODAY" : DOW[d.getDay()]}
                      </Text>
                      <Text style={[s.dayNum, on && s.dayTxtOn]}>{d.getDate()}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>

              {/* 2 · TABLE TYPE */}
              <Text style={s.stepLabel}>2 · Which table?</Text>
              <View style={{ flexDirection: "row", gap: 10 }}>
                {groups.map((g) => {
                  const on = groupId === g.id;
                  return (
                    <TouchableOpacity
                      key={g.id}
                      style={[s.typeCard, on && s.typeCardOn]}
                      onPress={() => setGroupId(g.id)}
                      activeOpacity={0.9}
                    >
                      <View style={s.typeCardTop}>
                        <Text style={s.typeName} numberOfLines={1}>{g.label}</Text>
                        <Ionicons
                          name={on ? "radio-button-on" : "radio-button-off"}
                          size={17} color={on ? GREEN : "#D1D5DB"}
                        />
                      </View>
                      <Text style={s.typeMeta}>{g.count} total</Text>
                      <Text style={s.typePrice}>₹{g.pricePerHour}<Text style={s.typeUnit}>/hr</Text></Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 3 · DURATION */}
              <Text style={s.stepLabel}>3 · How long?</Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                {durs.map((m) => {
                  const on = minutes === m;
                  return (
                    <TouchableOpacity
                      key={m}
                      style={[s.durChip, on && s.durChipOn]}
                      onPress={() => setMinutes(m)}
                      activeOpacity={0.85}
                    >
                      <Text style={[s.durTxt, on && s.durTxtOn]}>{durLabel(m)}</Text>
                      <Text style={[s.durPrice, on && s.durTxtOn]}>₹{priceFor(group, m)}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* 4 · START TIME */}
              <View style={s.timeHead}>
                <Text style={[s.stepLabel, { marginTop: 0 }]}>4 · Start time</Text>
                {loadingAvail
                  ? <ActivityIndicator size="small" color={GREEN} />
                  : <Text style={s.freeNote}>{group ? `${group.count} ${group.label.toLowerCase()} tables` : ""}</Text>}
              </View>

              {loadingAvail ? (
                <View style={s.availBox}><ActivityIndicator size="small" color={GREEN} /></View>
              ) : starts.length === 0 ? (
                <Text style={s.emptyTxt}>This club has no slots set up yet.</Text>
              ) : !anyFree ? (
                <View style={s.availBox}>
                  <Ionicons name="calendar-outline" size={22} color="#9CA3AF" />
                  <Text style={s.emptyTxt}>
                    No {group?.label.toLowerCase()} table free for {durLabel(minutes)} on this day.
                    Try a shorter time, the other table type, or another day.
                  </Text>
                </View>
              ) : (
                <View style={s.timeGrid}>
                  {starts.map((o) => {
                    const disabled = o.past || o.free === 0;
                    const on = start === o.start;
                    return (
                      <TouchableOpacity
                        key={o.start}
                        style={[s.timeChip, disabled && s.timeChipOff, on && s.timeChipOn]}
                        disabled={disabled}
                        onPress={() => setStart(o.start)}
                        activeOpacity={0.85}
                        accessibilityLabel={`${o.label}, ${o.free} free`}
                      >
                        <Text style={[s.timeTxt, disabled && s.timeTxtOff, on && s.timeTxtOn]}>{o.label}</Text>
                        <Text style={[s.timeSub, disabled && s.timeTxtOff, on && s.timeTxtOn]}>
                          {o.past ? "gone" : o.free === 0 ? "full" : `${o.free} free`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              <View style={s.noteBox}>
                <Ionicons name="information-circle-outline" size={15} color={MUTED} />
                <Text style={s.noteTxt}>
                  Pay ₹{total} now. Your table number is given at the club counter when you arrive.
                </Text>
              </View>
            </ScrollView>

            {/* FOOTER */}
            <View style={s.sheetFooter}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.footLabel} numberOfLines={1}>
                  {start == null
                    ? "Pick a start time"
                    : `${fmtShort(start)} – ${fmtShort(start + minutes / 60)} · ${durLabel(minutes)}`}
                </Text>
                <Text style={s.footPrice}>₹{start == null ? 0 : total}</Text>
              </View>
              <TouchableOpacity
                style={[s.reserveBtn, (start == null || saving) && s.reserveBtnOff]}
                onPress={payAndBook}
                disabled={start == null || saving}
                activeOpacity={0.9}
              >
                {saving
                  ? <ActivityIndicator size="small" color="#fff" />
                  : <Text style={s.reserveTxt}>{start == null ? "Pay" : `Pay ₹${total}`}</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#F4F5F7" },

  center:      { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#fff", padding: 32 },
  centerTitle: { fontSize: 17, fontWeight: "800", color: BRAND, marginTop: 12 },
  centerTxt:   { fontSize: 13, color: MUTED, marginTop: 6, textAlign: "center" },
  centerBtn:   { marginTop: 18, backgroundColor: BRAND, paddingHorizontal: 22, paddingVertical: 11, borderRadius: 11 },
  centerBtnTxt:{ fontSize: 13.5, fontWeight: "800", color: "#fff" },

  // photos
  photoWrap: { width: SCREEN_W, height: 250, backgroundColor: "#1B2330" },
  photo:     { width: SCREEN_W, height: 250 },
  photoTop:  { position: "absolute", top: 0, left: 0, right: 0, flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14 },
  roundBtn:  { width: 34, height: 34, borderRadius: 17, backgroundColor: "rgba(11,18,32,0.7)", alignItems: "center", justifyContent: "center" },
  typeTag:   { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: "rgba(11,18,32,0.72)", paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99 },
  typeTagTxt:{ fontSize: 11.5, fontWeight: "800", color: "#fff" },
  ball:      { width: 12, height: 12, borderRadius: 6, borderWidth: 1.6, borderColor: "#fff", alignItems: "center", justifyContent: "center" },
  ballDot:   { width: 4, height: 4, borderRadius: 2, backgroundColor: "#fff" },
  dots:      { position: "absolute", bottom: 12, left: 0, right: 0, flexDirection: "row", justifyContent: "center", gap: 5 },
  dot:       { width: 6, height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.45)" },
  dotOn:     { width: 18, backgroundColor: "#fff" },

  // blocks
  block:  { backgroundColor: "#fff", paddingHorizontal: 16, paddingVertical: 15, marginBottom: 10 },
  name:   { fontSize: 21, fontWeight: "900", color: BRAND, letterSpacing: -0.4 },
  locRow: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 5 },
  locTxt: { flex: 1, fontSize: 13, color: MUTED, fontWeight: "500" },

  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 13 },
  pill:    { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "#F7F8FA", paddingHorizontal: 11, paddingVertical: 7, borderRadius: 99 },
  pillTxt: { fontSize: 11.5, fontWeight: "700", color: "#374151" },

  h2:    { fontSize: 15.5, fontWeight: "900", color: BRAND },
  h2sub: { fontSize: 12, color: MUTED, marginTop: 3, fontWeight: "500" },

  groupRow:   { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderColor: "#E8EAED", borderRadius: 13, padding: 12 },
  groupIcon:  { width: 46, height: 46, borderRadius: 11, backgroundColor: "#0E3B2E", alignItems: "center", justifyContent: "center" },
  tableIcon:  { width: 32, height: 20, borderRadius: 4, borderWidth: 1.5, borderColor: "#4ADE80", position: "relative" },
  tableBall:  { position: "absolute", width: 4, height: 4, borderRadius: 2, backgroundColor: "#4ADE80" },
  groupLabel: { fontSize: 14.5, fontWeight: "800", color: BRAND },
  groupMeta:  { fontSize: 12, color: MUTED, marginTop: 2, fontWeight: "500" },
  groupPrice: { fontSize: 16, fontWeight: "900", color: BRAND },
  groupUnit:  { fontSize: 10.5, color: MUTED, fontWeight: "600" },

  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 },
  chip:     { backgroundColor: "#F7F8FA", borderRadius: 99, paddingHorizontal: 12, paddingVertical: 7 },
  chipTxt:  { fontSize: 12, fontWeight: "600", color: "#374151" },

  rowBtn:   { flexDirection: "row", alignItems: "center", gap: 11 },
  rowIcon:  { width: 42, height: 42, borderRadius: 10, backgroundColor: "#E7F6EC", alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 13.5, fontWeight: "800", color: BRAND },
  rowSub:   { fontSize: 11.5, color: MUTED, fontWeight: "500", marginTop: 1 },

  // sticky bar
  bookBar:   { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#fff", borderTopWidth: 1, borderTopColor: "#E8EAED", paddingHorizontal: 16, paddingTop: 12, flexDirection: "row", alignItems: "center", gap: 12 },
  callBtn:   { width: 48, height: 48, borderRadius: 12, borderWidth: 1.5, borderColor: GREEN, alignItems: "center", justifyContent: "center" },
  barLabel:  { fontSize: 11, color: MUTED, fontWeight: "600" },
  barPrice:  { fontSize: 17, fontWeight: "900", color: BRAND, lineHeight: 21 },
  barUnit:   { fontSize: 12, color: MUTED, fontWeight: "700" },
  bookBtn:   { flex: 1, backgroundColor: GREEN, paddingVertical: 15, borderRadius: 12, alignItems: "center" },
  bookBtnTxt:{ fontSize: 15, fontWeight: "800", color: "#fff" },

  // sheet
  backdrop:  { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  sheet:     { backgroundColor: "#fff", borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 10 },
  handle:    { width: 40, height: 4, borderRadius: 2, backgroundColor: "#DDE1E6", alignSelf: "center", marginBottom: 12 },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 4 },
  sheetTitle:{ fontSize: 18, fontWeight: "900", color: BRAND, letterSpacing: -0.3 },
  sheetSub:  { fontSize: 12, color: MUTED, fontWeight: "500", marginTop: 1 },
  closeBtn:  { width: 32, height: 32, borderRadius: 16, borderWidth: 1, borderColor: "#E8EAED", alignItems: "center", justifyContent: "center" },

  stepLabel: { fontSize: 12.5, fontWeight: "800", color: BRAND, marginTop: 16, marginBottom: 9 },

  dayChip:   { width: 62, alignItems: "center", paddingVertical: 9, borderRadius: 11, borderWidth: 1, borderColor: "#E8EAED", backgroundColor: "#fff" },
  dayChipOn: { backgroundColor: GREEN, borderColor: GREEN },
  dayDow:    { fontSize: 10, fontWeight: "700", color: "#9CA3AF" },
  dayNum:    { fontSize: 15, fontWeight: "900", color: BRAND, marginTop: 2 },
  dayTxtOn:  { color: "#fff" },

  typeCard:   { flex: 1, borderRadius: 13, borderWidth: 1, borderColor: "#DDE1E6", padding: 11, backgroundColor: "#fff" },
  typeCardOn: { borderWidth: 2, borderColor: GREEN },
  typeCardTop:{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 },
  typeName:   { flex: 1, fontSize: 13.5, fontWeight: "800", color: BRAND },
  typeMeta:   { fontSize: 11, color: MUTED, fontWeight: "600", marginTop: 3 },
  typePrice:  { fontSize: 15, fontWeight: "900", color: GREEN, marginTop: 6 },
  typeUnit:   { fontSize: 11, color: MUTED, fontWeight: "700" },

  durChip:   { flex: 1, alignItems: "center", justifyContent: "center", height: 50, borderRadius: 11, borderWidth: 1, borderColor: "#DDE1E6", backgroundColor: "#fff" },
  durChipOn: { backgroundColor: BRAND, borderColor: BRAND },
  durTxt:    { fontSize: 12.5, fontWeight: "800", color: BRAND },
  durPrice:  { fontSize: 10.5, fontWeight: "700", color: MUTED, marginTop: 2 },
  durTxtOn:  { color: "#fff" },

  timeHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 16, marginBottom: 9 },
  freeNote: { fontSize: 11.5, color: MUTED, fontWeight: "600" },

  availBox: { alignItems: "center", gap: 8, paddingVertical: 22, paddingHorizontal: 20, backgroundColor: "#F7F8FA", borderRadius: 12 },
  emptyTxt: { fontSize: 12.5, color: MUTED, fontWeight: "600", textAlign: "center", lineHeight: 18 },

  timeGrid:    { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  timeChip:    { width: "31.5%", height: 50, alignItems: "center", justifyContent: "center", borderRadius: 11, borderWidth: 1, borderColor: "#DDE1E6", backgroundColor: "#fff" },
  timeChipOn:  { backgroundColor: GREEN, borderColor: GREEN, borderWidth: 1.5 },
  timeChipOff: { backgroundColor: "#F1F2F4", borderColor: "#E8EAED" },
  timeTxt:     { fontSize: 12.5, fontWeight: "800", color: BRAND },
  timeSub:     { fontSize: 9.5, fontWeight: "700", color: MUTED, marginTop: 2 },
  timeTxtOn:   { color: "#fff" },
  timeTxtOff:  { color: "#B6BBC3" },

  noteBox: { flexDirection: "row", alignItems: "flex-start", gap: 8, backgroundColor: "#F7F8FA", borderRadius: 10, padding: 11, marginTop: 15, marginBottom: 6 },
  noteTxt: { flex: 1, fontSize: 11.5, color: "#4B5563", fontWeight: "600", lineHeight: 17 },

  sheetFooter:   { flexDirection: "row", alignItems: "center", gap: 12, borderTopWidth: 1, borderTopColor: "#E8EAED", paddingTop: 12, marginTop: 6 },
  footLabel:     { fontSize: 11.5, color: MUTED, fontWeight: "600" },
  footPrice:     { fontSize: 20, fontWeight: "900", color: BRAND, lineHeight: 25 },
  reserveBtn:    { backgroundColor: GREEN, paddingHorizontal: 22, paddingVertical: 15, borderRadius: 12, minWidth: 140, alignItems: "center" },
  reserveBtnOff: { backgroundColor: "#C3CAD3" },
  reserveTxt:    { fontSize: 15, fontWeight: "800", color: "#fff" },
});