import {
  View, Text, StyleSheet, StatusBar,
  ScrollView, TouchableOpacity, ActivityIndicator,
  RefreshControl, Alert, Image, Dimensions,
  TextInput, Keyboard,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useEffect, useState, useCallback, useMemo } from "react";
import { db, auth } from "../../firebaseConfig";
import {
  collection, getDocs, query, where, doc, getDoc,
} from "firebase/firestore";
import { onAuthStateChanged } from "firebase/auth";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import Svg, {
  Path, Circle, Line, Text as SvgText,
  Defs, LinearGradient, Stop, G,
} from "react-native-svg";
import AdminNavBar from "./adminavabar";
import { DrawerActions } from "@react-navigation/native";
import { useNavigation } from "expo-router";

import { T, STATUS_TONE, toneFor } from "./_theme";
import { ADMIN_GROUPS, ADMIN_SCREENS, searchAdminScreens } from "./_screens";

const { width: SW } = Dimensions.get("window");

type Booking = {
  id: string;
  turfName?: string;
  turfId?: string;
  userName?: string;
  date?: any;
  dateString?: string;
  selectedSlots?: string[];
  slotTime?: string;
  totalAmount?: number;
  paidAmount?: number;
  price?: number;
  status?: string;
  images?: string[];
  image?: string;
};

type DayPoint = { label: string; value: number };
type TurfRevenue = { name: string; amount: number; color: string };

function getSafeDate(v: any): Date | null {
  if (!v) return null;
  if (typeof v?.toDate === "function") return v.toDate();
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d;
}

function fmtAmount(n: number): string {
  if (n >= 10000000) return `₹${(n / 10000000).toFixed(2)}Cr`;
  if (n >= 100000) return `₹${(n / 100000).toFixed(2)}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1)}K`;
  return `₹${Math.round(n)}`;
}

function fmtDate(v: any): string {
  const d = getSafeDate(v);
  if (!d) return "—";
  return d.toLocaleDateString("en-IN", { month: "short", day: "numeric" });
}

function fmtSlot(b: Booking): string {
  if (Array.isArray(b.selectedSlots) && b.selectedSlots.length > 0)
    return b.selectedSlots[0] + (b.selectedSlots.length > 1 ? ` +${b.selectedSlots.length - 1}` : "");
  return b.slotTime || "—";
}

function getAmount(b: Booking): number {
  return Number(b.totalAmount ?? b.paidAmount ?? b.price ?? 0);
}

/** Local start of day. */
function dayStart(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/** % change vs previous period. null = nothing to compare against. */
function pctChange(now: number, prev: number): number | null {
  if (prev === 0) return now === 0 ? 0 : null;
  return ((now - prev) / prev) * 100;
}

const PERIODS = [7, 30] as const;
type Period = (typeof PERIODS)[number];

// ─── Line chart ───────────────────────────────────────────────────────────────
function LineChart({ data }: { data: DayPoint[] }) {
  if (!data.length) return null;
  const W = SW - 64;
  const H = 150;
  const PL = 28, PR = 8, PT = 12, PB = 28;
  const iW = W - PL - PR;
  const iH = H - PT - PB;
  const maxV = Math.max(...data.map((d) => d.value), 1);
  const dense = data.length > 10;
  const every = dense ? Math.ceil(data.length / 6) : 1;

  const pts = data.map((d, i) => ({
    x: PL + (i / Math.max(data.length - 1, 1)) * iW,
    y: PT + (1 - d.value / maxV) * iH,
    label: d.label,
    value: d.value,
  }));

  const pathD = pts.reduce((acc, pt, i) => {
    if (i === 0) return `M ${pt.x} ${pt.y}`;
    const prev = pts[i - 1];
    const cx = (prev.x + pt.x) / 2;
    return `${acc} C ${cx} ${prev.y} ${cx} ${pt.y} ${pt.x} ${pt.y}`;
  }, "");

  const fillD = `${pathD} L ${pts[pts.length - 1].x} ${PT + iH} L ${pts[0].x} ${PT + iH} Z`;

  return (
    <Svg width={W} height={H}>
      <Defs>
        <LinearGradient id="lg" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0%" stopColor={T.color.brand} stopOpacity="0.22" />
          <Stop offset="100%" stopColor={T.color.brand} stopOpacity="0" />
        </LinearGradient>
      </Defs>
      {[0, Math.round(maxV / 2), maxV].map((val, i) => {
        const y = PT + (1 - val / maxV) * iH;
        return (
          <G key={i}>
            <Line x1={PL} y1={y} x2={W - PR} y2={y} stroke={T.color.divider} strokeWidth="1" />
            <SvgText x={PL - 4} y={y + 3} fontSize="8" fill={T.color.textFaint} textAnchor="end">{val}</SvgText>
          </G>
        );
      })}
      <Path d={fillD} fill="url(#lg)" />
      <Path
        d={pathD}
        stroke={T.color.brand}
        strokeWidth="2.2"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {pts.map((pt, i) => {
        const show = i % every === 0 || i === pts.length - 1;
        return (
          <G key={i}>
            {(!dense || show) && (
              <Circle cx={pt.x} cy={pt.y} r="3.5" fill={T.color.card} stroke={T.color.brand} strokeWidth="2" />
            )}
            {show && (
              <SvgText x={pt.x} y={H - 6} fontSize="8" fill={T.color.textFaint} textAnchor="middle">
                {pt.label}
              </SvgText>
            )}
          </G>
        );
      })}
    </Svg>
  );
}

// ─── Donut chart ──────────────────────────────────────────────────────────────
function DonutChart({ data }: { data: TurfRevenue[] }) {
  const SIZE = 130;
  const CX = SIZE / 2, CY = SIZE / 2;
  const R = 50, IR = 30;
  const total = data.reduce((s, d) => s + d.amount, 0);
  if (!total) return null;

  let angle = -Math.PI / 2;
  const slices = data.map((d) => {
    const sweep = (d.amount / total) * 2 * Math.PI;
    const sa = angle;
    angle += sweep;
    return { ...d, sa, ea: angle };
  });

  const arc = (sa: number, ea: number, r: number, ir: number) => {
    const x1 = CX + r * Math.cos(sa), y1 = CY + r * Math.sin(sa);
    const x2 = CX + r * Math.cos(ea), y2 = CY + r * Math.sin(ea);
    const ix1 = CX + ir * Math.cos(ea), iy1 = CY + ir * Math.sin(ea);
    const ix2 = CX + ir * Math.cos(sa), iy2 = CY + ir * Math.sin(sa);
    const lg = ea - sa > Math.PI ? 1 : 0;
    return `M ${x1} ${y1} A ${r} ${r} 0 ${lg} 1 ${x2} ${y2} L ${ix1} ${iy1} A ${ir} ${ir} 0 ${lg} 0 ${ix2} ${iy2} Z`;
  };

  return (
    <Svg width={SIZE} height={SIZE}>
      {slices.map((sl, i) => <Path key={i} d={arc(sl.sa, sl.ea, R, IR)} fill={sl.color} />)}
      <Circle cx={CX} cy={CY} r={IR - 1} fill={T.color.card} />
    </Svg>
  );
}

// ─── Main ─────────────────────────────────────────────────────────────────────
export default function AdminDashboard() {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const [adminName, setAdminName] = useState("Admin");
  const [adminPhoto, setAdminPhoto] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [period, setPeriod] = useState<Period>(7);

  const [turfCount, setTurfCount] = useState(0);
  const [ownerCount, setOwnerCount] = useState(0);
  const [bookings, setBookings] = useState<Booking[]>([]);

  // ── search across every admin screen ──
  const [q, setQ] = useState("");
  const searchResults = useMemo(() => searchAdminScreens(q), [q]);
  const searching = q.trim().length > 0;

  const openScreen = (route: string) => {
    Keyboard.dismiss();
    setQ("");
    router.push(route as any);
  };

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) { router.replace("/(auth)/login"); return; }
      try {
        const snap = await getDoc(doc(db, "users", user.uid));
        if (!snap.exists() || snap.data()?.role !== "admin") { router.replace("/"); return; }
        setAdminName(snap.data()?.name || "Admin");
        setAdminPhoto(snap.data()?.photo || null);
      } catch { router.replace("/(auth)/login"); }
    });
    return () => unsub();
  }, []);

  const fetchAll = useCallback(async (isRefresh = false) => {
    isRefresh ? setRefreshing(true) : setLoading(true);
    try {
      const [turfSnap, ownerSnap, bookingSnap] = await Promise.all([
        getDocs(collection(db, "turfs")),
        getDocs(query(collection(db, "users"), where("role", "==", "owner"))),
        getDocs(collection(db, "bookings")),
      ]);

      setTurfCount(turfSnap.size);
      setOwnerCount(ownerSnap.size);
      setBookings(bookingSnap.docs.map((d) => ({ id: d.id, ...d.data() } as Booking)));
    } catch {
      Alert.alert("Couldn't load dashboard", "Check your connection, then pull down to retry.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { fetchAll(); }, []);

  // ── metrics: recomputed when the data or the period changes ──
  const m = useMemo(() => {
    const today = dayStart(new Date());
    const curFrom = new Date(today);
    curFrom.setDate(curFrom.getDate() - (period - 1));
    const prevFrom = new Date(curFrom);
    prevFrom.setDate(prevFrom.getDate() - period);

    let curCount = 0, prevCount = 0, curRev = 0, prevRev = 0, allRev = 0, liveCount = 0;
    const byDay = new Map<string, number>();
    const byTurf = new Map<string, { name: string; amount: number }>();

    for (const b of bookings) {
      const cancelled = b.status === "cancelled";
      if (!cancelled) { allRev += getAmount(b); liveCount++; }

      const d = getSafeDate(b.date || b.dateString);
      if (!d) continue;
      const ds = dayStart(d);

      if (ds >= curFrom && ds <= today) {
        curCount++;
        byDay.set(ds.toDateString(), (byDay.get(ds.toDateString()) || 0) + 1);
        if (!cancelled) {
          curRev += getAmount(b);
          const key = b.turfId || b.turfName || "Unknown";
          const e = byTurf.get(key) || { name: b.turfName || "Unknown venue", amount: 0 };
          e.amount += getAmount(b);
          byTurf.set(key, e);
        }
      } else if (ds >= prevFrom && ds < curFrom) {
        prevCount++;
        if (!cancelled) prevRev += getAmount(b);
      }
    }

    const series: DayPoint[] = [];
    for (let i = period - 1; i >= 0; i--) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      series.push({
        label: period > 7
          ? String(d.getDate())
          : d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
        value: byDay.get(d.toDateString()) || 0,
      });
    }

    const topTurfs: TurfRevenue[] = [...byTurf.values()]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6)
      .map((t, i) => ({ ...t, color: T.chart[i % T.chart.length] }));

    const recent = [...bookings]
      .sort((a, b) =>
        (getSafeDate(b.date || b.dateString)?.getTime() ?? 0) -
        (getSafeDate(a.date || a.dateString)?.getTime() ?? 0))
      .slice(0, 5);

    return {
      curCount, curRev, allRev, liveCount,
      bookingTrend: pctChange(curCount, prevCount),
      revenueTrend: pctChange(curRev, prevRev),
      pending: bookings.filter((b) => b.status === "pending").length,
      series, topTurfs, recent,
    };
  }, [bookings, period]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const periodLabel = period === 7 ? "last 7 days" : "last 30 days";
  const donutTotal = m.topTurfs.reduce((sum, t) => sum + t.amount, 0);

  if (loading) return (
    <View style={s.loadWrap}>
      <StatusBar barStyle="light-content" backgroundColor={T.color.chrome} />
      <ActivityIndicator size="large" color={T.color.brand} />
      <Text style={s.loadText}>Loading dashboard…</Text>
    </View>
  );

  const stats = [
    { key: "turfs",   icon: "business", color: T.color.indigo,  bg: T.color.indigoBg,  label: "Turfs",    value: String(turfCount),     sub: "total listed", trend: null as number | null },
    { key: "owners",  icon: "people",   color: T.color.success, bg: T.color.successBg, label: "Owners",   value: String(ownerCount),    sub: "total",        trend: null as number | null },
    { key: "bookings",icon: "calendar", color: T.color.warning, bg: T.color.warningBg, label: "Bookings", value: String(m.curCount),    sub: periodLabel,    trend: m.bookingTrend },
    { key: "revenue", icon: "cash",     color: T.color.info,    bg: T.color.infoBg,    label: "Revenue",  value: fmtAmount(m.curRev),   sub: periodLabel,    trend: m.revenueTrend },
  ];

  return (
    <View style={s.safe}>
      <StatusBar barStyle="light-content" backgroundColor={T.color.chrome} />

      {/* Header */}
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        <TouchableOpacity
          style={s.menuBtn}
          hitSlop={6}
          onPress={() => navigation.dispatch(DrawerActions.openDrawer())}
        >
          <Ionicons name="menu" size={24} color={T.color.onDark} />
        </TouchableOpacity>

        <View style={s.headerCenter}>
          <Text style={s.headerTitle}>Admin Dashboard</Text>
          <Text style={s.headerSub} numberOfLines={1}>{greeting}, {adminName}</Text>
        </View>

        <View style={s.headerRight}>
          <TouchableOpacity
            style={s.bellWrap}
            hitSlop={6}
            onPress={() => router.push("/admin/adminnotification" as any)}
          >
            <Ionicons name="notifications-outline" size={22} color={T.color.onDark} />
            {m.pending > 0 && (
              <View style={s.badge}>
                <Text style={s.badgeText}>{m.pending > 9 ? "9+" : m.pending}</Text>
              </View>
            )}
          </TouchableOpacity>

          <TouchableOpacity onPress={() => router.push("/admin/settings" as any)} hitSlop={6}>
            {adminPhoto ? (
              <Image source={{ uri: adminPhoto }} style={s.avatar} />
            ) : (
              <View style={[s.avatar, s.avatarFallback]}>
                <Text style={s.avatarInitial}>{adminName[0]?.toUpperCase()}</Text>
              </View>
            )}
          </TouchableOpacity>
        </View>
      </View>

      {/* Search */}
      <View style={s.searchHost}>
        <View style={s.searchBar}>
          <Ionicons name="search" size={17} color={T.color.textFaint} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search"
            placeholderTextColor={T.color.textFaint}
            style={s.searchInput}
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => {
              if (searchResults.length > 0) openScreen(searchResults[0].route);
            }}
          />
          {searching && (
            <TouchableOpacity onPress={() => setQ("")} hitSlop={8}>
              <Ionicons name="close-circle" size={19} color={T.color.borderStrong} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={s.scrollContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => fetchAll(true)} tintColor={T.color.brand} />
        }
      >
        {/* Search results */}
        {searching && (
          <View style={s.section}>
            <Text style={s.sectionTitle}>
              {searchResults.length} result{searchResults.length === 1 ? "" : "s"}
            </Text>
            <View style={[s.listCard, { marginTop: 12 }]}>
              {searchResults.length === 0 ? (
                <Text style={s.emptyText}>No results for “{q}”</Text>
              ) : (
                searchResults.map((sc, i) => (
                  <TouchableOpacity
                    key={sc.route}
                    style={[s.resRow, i < searchResults.length - 1 && s.listRowBorder]}
                    onPress={() => openScreen(sc.route)}
                    activeOpacity={0.75}
                  >
                    <View style={s.resIcon}>
                      <Ionicons name={sc.icon as any} size={18} color={T.color.info} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={s.resLabel}>{sc.label}</Text>
                      <Text style={s.resDesc} numberOfLines={1}>{sc.desc}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={16} color={T.color.borderStrong} />
                  </TouchableOpacity>
                ))
              )}
            </View>
          </View>
        )}

        {/* Period switch */}
        <View style={[s.section, { marginTop: 16 }]}>
          <View style={s.segment}>
            {PERIODS.map((p) => {
              const on = period === p;
              return (
                <TouchableOpacity
                  key={p}
                  style={[s.segmentBtn, on && s.segmentBtnOn]}
                  onPress={() => setPeriod(p)}
                  activeOpacity={0.8}
                >
                  <Text style={[s.segmentText, on && s.segmentTextOn]}>Last {p} days</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Stat cards */}
        <View style={s.statsCard}>
          {stats.map((st, i) => (
            <View key={st.key} style={[s.statItem, i < 3 && s.statBorder]}>
              <View style={[s.statIcon, { backgroundColor: st.bg }]}>
                <Ionicons name={st.icon as any} size={19} color={st.color} />
              </View>
              <Text style={s.statLabel}>{st.label}</Text>
              <Text style={s.statValue} numberOfLines={1} adjustsFontSizeToFit>{st.value}</Text>
              {st.trend === null ? (
                <Text style={s.statSub} numberOfLines={1}>{st.sub}</Text>
              ) : (
                <>
                  <View style={s.trendRow}>
                    <Ionicons
                      name={st.trend >= 0 ? "arrow-up" : "arrow-down"}
                      size={9}
                      color={st.trend >= 0 ? T.color.success : T.color.danger}
                    />
                    <Text style={[s.trendText, { color: st.trend >= 0 ? T.color.success : T.color.danger }]}>
                      {Math.abs(st.trend) >= 1000 ? ">999" : Math.abs(Math.round(st.trend))}%
                    </Text>
                  </View>
                  <Text style={s.statSub} numberOfLines={1}>vs prev {period}d</Text>
                </>
              )}
            </View>
          ))}
        </View>

        {/* Sections */}
        <View style={s.section}>
          <View style={s.sectionRow}>
            <Text style={s.sectionTitle}>Sections</Text>
            <Text style={s.sectionHint}>{ADMIN_SCREENS.length} screens</Text>
          </View>
          <View style={s.hubGrid}>
            {ADMIN_GROUPS.map((g) => (
              <TouchableOpacity
                key={g.id}
                style={s.hubCard}
                onPress={() => router.push(g.route as any)}
                activeOpacity={0.8}
              >
                <View style={[s.hubIcon, { backgroundColor: g.bg }]}>
                  <Ionicons name={g.icon as any} size={21} color={g.color} />
                </View>
                <Text style={s.hubTitle} numberOfLines={2}>{g.title}</Text>
                <Text style={s.hubCount}>
                  {ADMIN_SCREENS.filter((x) => x.group === g.id).length} screens
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Quick actions */}
        <View style={s.section}>
          <View style={s.sectionRow}>
            <Text style={s.sectionTitle}>Quick Actions</Text>
            <TouchableOpacity onPress={() => router.push("/admin/venues" as any)}>
              <Text style={s.sectionLink}>View all</Text>
            </TouchableOpacity>
          </View>
          <View style={s.quickGrid}>
            {([
              { icon: "add-circle-outline",  label: "Add\nTurf",      route: "/admin/add-turf",              color: T.color.indigo,   bg: T.color.indigoBg },
              { icon: "flash-outline",       label: "Quick\nAdd",     route: "/admin/add-listing",           color: T.color.brand,    bg: T.color.brandSoft },
              { icon: "grid-outline",        label: "Manage\nTurfs",  route: "/admin/turfs",                 color: T.color.success,  bg: T.color.successBg },
              { icon: "people-outline",      label: "Manage\nOwners", route: "/admin/owners",                color: T.color.info,     bg: T.color.infoBg },
              { icon: "cash-outline",        label: "Payouts",        route: "/admin/admin payout",          color: T.color.success,  bg: T.color.successBg },
              { icon: "image-outline",       label: "Banners",        route: "/admin/banners",               color: T.color.violet,   bg: T.color.violetBg },
              { icon: "apps-outline",        label: "Home\nControl",  route: "/admin/user-home-control",     color: T.color.textSoft, bg: T.color.border },
              { icon: "chatbubbles-outline", label: "Support",        route: "/admin/support-solve",         color: T.color.warning,  bg: T.color.warningBg },
              { icon: "map-outline",         label: "Cities",         route: "/admin/cities",                color: T.color.brand,    bg: T.color.brandSoft },
              { icon: "calculator-outline",  label: "Settle\nments",  route: "/admin/Adminsettlementscreen", color: T.color.pink,     bg: T.color.pinkBg },
            ] as const).map((qa) => (
              <TouchableOpacity
                key={qa.route}
                style={s.quickItem}
                onPress={() => router.push(qa.route as any)}
                activeOpacity={0.75}
              >
                <View style={[s.quickIcon, { backgroundColor: qa.bg }]}>
                  <Ionicons name={qa.icon as any} size={23} color={qa.color} />
                </View>
                <Text style={s.quickLabel}>{qa.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Bookings chart */}
        <View style={s.section}>
          <View style={s.chartCard}>
            <Text style={s.sectionTitle}>Bookings</Text>
            <Text style={s.cardHint}>{m.curCount} in the {periodLabel}</Text>
            <View style={{ marginTop: 10 }}>
              <LineChart data={m.series} />
            </View>
          </View>
        </View>

        {/* Recent bookings */}
        <View style={s.section}>
          <View style={s.sectionRow}>
            <Text style={s.sectionTitle}>Recent Bookings</Text>
            <TouchableOpacity onPress={() => router.push("/admin/bookings" as any)}>
              <Text style={s.sectionLink}>View all</Text>
            </TouchableOpacity>
          </View>
          <View style={s.listCard}>
            {m.recent.length === 0 ? (
              <Text style={s.emptyText}>No bookings yet.</Text>
            ) : m.recent.map((b, i) => {
              const tone = STATUS_TONE[toneFor(b.status)];
              const label = (b.status || "pending").replace(/^./, (c) => c.toUpperCase());
              const cover = Array.isArray(b.images) ? b.images[0] : b.image;
              return (
                <TouchableOpacity
                  key={b.id}
                  style={[s.listRow, i < m.recent.length - 1 && s.listRowBorder]}
                  onPress={() => router.push("/admin/bookings" as any)}
                  activeOpacity={0.8}
                >
                  {cover ? (
                    <Image source={{ uri: cover }} style={s.thumb} />
                  ) : (
                    <View style={[s.thumb, s.thumbFallback]}>
                      <Ionicons name="location" size={16} color={T.color.textFaint} />
                    </View>
                  )}
                  <View style={s.listInfo}>
                    <Text style={s.listTitle} numberOfLines={1}>{b.turfName || "Unknown venue"}</Text>
                    <Text style={s.listSub}>{fmtDate(b.date || b.dateString)} · {fmtSlot(b)}</Text>
                  </View>
                  <View style={s.listRight}>
                    <View style={[s.statusBadge, { backgroundColor: tone.bg }]}>
                      <Text style={[s.statusText, { color: tone.fg }]}>{label}</Text>
                    </View>
                    <Text style={s.listAmount}>{fmtAmount(getAmount(b))}</Text>
                  </View>
                  <Ionicons
                    name="chevron-forward"
                    size={15}
                    color={T.color.borderStrong}
                    style={{ marginLeft: 2 }}
                  />
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Top venues by revenue */}
        {m.topTurfs.length > 0 && (
          <View style={s.section}>
            <Text style={s.sectionTitle}>Top Venues by Revenue</Text>
            <Text style={[s.cardHint, { marginBottom: 12 }]}>
              {fmtAmount(donutTotal)} in the {periodLabel}
            </Text>
            <View style={s.donutCard}>
              <DonutChart data={m.topTurfs} />
              <View style={s.donutLegend}>
                {m.topTurfs.map((t) => {
                  const pct = donutTotal > 0 ? Math.round((t.amount / donutTotal) * 100) : 0;
                  return (
                    <View key={t.name} style={s.legendRow}>
                      <View style={[s.legendDot, { backgroundColor: t.color }]} />
                      <View style={{ flex: 1 }}>
                        <Text style={s.legendName} numberOfLines={1}>{t.name}</Text>
                        <Text style={s.legendAmt}>{fmtAmount(t.amount)} · {pct}%</Text>
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          </View>
        )}

        {/* All-time totals */}
        <View style={[s.section, { marginTop: 18 }]}>
          <View style={s.allTime}>
            <View style={s.allTimeItem}>
              <Text style={s.allTimeValue}>{m.liveCount}</Text>
              <Text style={s.allTimeLabel}>bookings all time</Text>
            </View>
            <View style={s.allTimeDivider} />
            <View style={s.allTimeItem}>
              <Text style={s.allTimeValue}>{fmtAmount(m.allRev)}</Text>
              <Text style={s.allTimeLabel}>revenue all time</Text>
            </View>
          </View>
        </View>

        <View style={{ height: 20 }} />
      </ScrollView>

      <AdminNavBar />
    </View>
  );
}

// ─── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: T.color.bg },
  loadWrap: { flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: T.color.chrome },
  loadText: { marginTop: 12, color: T.color.onDarkMuted, fontSize: 15, fontWeight: "600" },
  scrollContent: { paddingBottom: 16 },

  header: {
    backgroundColor: T.color.chrome,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    gap: 10,
    paddingBottom: 14,
  },
  menuBtn: { width: 36, height: 36, justifyContent: "center", alignItems: "center" },
  headerCenter: { flex: 1 },
  headerTitle: { color: T.color.onDark, fontSize: 17, fontWeight: "800" },
  headerSub: { color: T.color.onDarkMuted, fontSize: 12, fontWeight: "500", marginTop: 1 },
  headerRight: { flexDirection: "row", alignItems: "center", gap: 10 },
  bellWrap: { width: 36, height: 36, justifyContent: "center", alignItems: "center" },
  badge: {
    position: "absolute", top: 2, right: 2,
    backgroundColor: T.color.danger, borderRadius: T.radius.xs,
    minWidth: 16, height: 16, justifyContent: "center", alignItems: "center", paddingHorizontal: 3,
  },
  badgeText: { color: "#FFFFFF", fontSize: 9, fontWeight: "800" },
  avatar: { width: 36, height: 36, borderRadius: 18 },
  avatarFallback: { backgroundColor: T.color.brand, justifyContent: "center", alignItems: "center" },
  avatarInitial: { color: "#FFFFFF", fontWeight: "800", fontSize: 14 },

  searchHost: { backgroundColor: T.color.chrome, paddingHorizontal: 16, paddingBottom: 16 },
  searchBar: {
    flexDirection: "row", alignItems: "center", gap: 9,
    backgroundColor: T.color.card, borderRadius: T.radius.md,
    paddingHorizontal: 13, height: 46,
    ...T.shadow.header,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: T.color.text, fontWeight: "500", padding: 0 },

  resRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12 },
  resIcon: {
    width: 38, height: 38, borderRadius: T.radius.sm, backgroundColor: T.color.infoFaint,
    justifyContent: "center", alignItems: "center",
  },
  resLabel: { fontSize: 13.5, fontWeight: "700", color: T.color.text },
  resDesc: { fontSize: 11.5, color: T.color.textFaint, fontWeight: "500", marginTop: 2 },

  segment: {
    flexDirection: "row",
    backgroundColor: T.color.card,
    borderRadius: T.radius.sm,
    padding: 4,
    gap: 4,
    ...T.shadow.card,
  },
  segmentBtn: { flex: 1, paddingVertical: 8, borderRadius: T.radius.xs, alignItems: "center" },
  segmentBtnOn: { backgroundColor: T.color.chrome },
  segmentText: { fontSize: 12.5, fontWeight: "700", color: T.color.textMuted },
  segmentTextOn: { color: T.color.onDark },

  statsCard: {
    backgroundColor: T.color.card, marginHorizontal: 16, marginTop: 14,
    borderRadius: T.radius.xl, flexDirection: "row", paddingVertical: 18,
    ...T.shadow.raised,
  },
  statItem: { flex: 1, alignItems: "center", paddingHorizontal: 4 },
  statBorder: { borderRightWidth: 1, borderRightColor: T.color.divider },
  statIcon: { width: 40, height: 40, borderRadius: 20, justifyContent: "center", alignItems: "center", marginBottom: 7 },
  statLabel: {
    fontSize: 9, fontWeight: "700", color: T.color.textFaint,
    textTransform: "uppercase", letterSpacing: 0.3, marginBottom: 3,
  },
  statValue: { fontSize: 16, fontWeight: "800", color: T.color.text, paddingHorizontal: 2 },
  trendRow: { flexDirection: "row", alignItems: "center", gap: 2, marginTop: 4 },
  trendText: { fontSize: 10, fontWeight: "700" },
  statSub: { fontSize: 8.5, color: T.color.textFaint, fontWeight: "500", marginTop: 2, textAlign: "center" },

  section: { marginHorizontal: 16, marginTop: 20 },
  sectionRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 12 },
  sectionTitle: { fontSize: 17, fontWeight: "800", color: T.color.text },
  sectionLink: { fontSize: 13, fontWeight: "700", color: T.color.info },
  sectionHint: { fontSize: 11.5, fontWeight: "700", color: T.color.textFaint },
  cardHint: { fontSize: 11.5, fontWeight: "600", color: T.color.textFaint, marginTop: 2 },

  hubGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  hubCard: {
    width: (SW - 32 - 20) / 3,
    backgroundColor: T.color.card, borderRadius: T.radius.lg,
    paddingVertical: 14, paddingHorizontal: 10, alignItems: "center",
    ...T.shadow.card,
  },
  hubIcon: {
    width: 44, height: 44, borderRadius: T.radius.md,
    justifyContent: "center", alignItems: "center", marginBottom: 8,
  },
  hubTitle: { fontSize: 10.5, fontWeight: "800", color: T.color.text, textAlign: "center", lineHeight: 13.5 },
  hubCount: { fontSize: 9, fontWeight: "600", color: T.color.textFaint, marginTop: 3 },

  quickGrid: {
    backgroundColor: T.color.card, borderRadius: T.radius.xl,
    flexDirection: "row", flexWrap: "wrap", paddingVertical: 14, paddingHorizontal: 4,
    ...T.shadow.card,
  },
  quickItem: { width: "20%", alignItems: "center", paddingVertical: 7 },
  quickIcon: {
    width: 48, height: 48, borderRadius: T.radius.md,
    justifyContent: "center", alignItems: "center", marginBottom: 6,
  },
  quickLabel: { fontSize: 9, fontWeight: "600", color: T.color.text, textAlign: "center", lineHeight: 12 },

  chartCard: {
    backgroundColor: T.color.card, borderRadius: T.radius.xl, padding: 16,
    ...T.shadow.card,
  },

  listCard: {
    backgroundColor: T.color.card, borderRadius: T.radius.xl, overflow: "hidden",
    ...T.shadow.card,
  },
  listRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 14, paddingVertical: 11, gap: 10 },
  listRowBorder: { borderBottomWidth: 1, borderBottomColor: T.color.bg },
  thumb: { width: 42, height: 42, borderRadius: T.radius.sm, backgroundColor: T.color.border },
  thumbFallback: { justifyContent: "center", alignItems: "center" },
  listInfo: { flex: 1 },
  listTitle: { fontSize: 13, fontWeight: "700", color: T.color.text },
  listSub: { fontSize: 11, color: T.color.textFaint, fontWeight: "500", marginTop: 2 },
  listRight: { alignItems: "flex-end", gap: 3 },
  statusBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: T.radius.xs },
  statusText: { fontSize: 10, fontWeight: "800" },
  listAmount: { fontSize: 13, fontWeight: "800", color: T.color.text },
  emptyText: { padding: 24, textAlign: "center", color: T.color.textFaint, fontSize: 13.5, fontWeight: "600" },

  donutCard: {
    backgroundColor: T.color.card, borderRadius: T.radius.xl, padding: 16,
    flexDirection: "row", alignItems: "center", gap: 16,
    ...T.shadow.card,
  },
  donutLegend: { flex: 1, gap: 8 },
  legendRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  legendDot: { width: 9, height: 9, borderRadius: 5, flexShrink: 0 },
  legendName: { fontSize: 12, fontWeight: "700", color: T.color.text },
  legendAmt: { fontSize: 10, color: T.color.textFaint, fontWeight: "500" },

  allTime: {
    flexDirection: "row", alignItems: "center",
    backgroundColor: T.color.card, borderRadius: T.radius.lg, paddingVertical: 14,
    ...T.shadow.card,
  },
  allTimeItem: { flex: 1, alignItems: "center" },
  allTimeDivider: { width: 1, height: 28, backgroundColor: T.color.divider },
  allTimeValue: { fontSize: 15.5, fontWeight: "800", color: T.color.text },
  allTimeLabel: { fontSize: 10, fontWeight: "600", color: T.color.textFaint, marginTop: 3 },
});
