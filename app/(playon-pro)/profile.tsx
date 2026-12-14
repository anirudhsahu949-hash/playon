import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  Platform,
  ActivityIndicator,
  Alert,
} from "react-native";
import { useEffect, useState, useCallback } from "react";
import { db, auth } from "../../firebaseConfig";
import {
  doc,
  getDoc,
  collection,
  query,
  where,
  getDocs,
} from "firebase/firestore";
import { onAuthStateChanged, getIdToken } from "firebase/auth";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";

// =======================================================
// 👤 USER PLAYER PROFILE  (app/(tabs)/profile.tsx)
// =======================================================

const SERVER_URL = "https://bookora-backend-95u4.onrender.com";
// ── Palette — CREX-style dark. Change a value here, whole screen follows.
const BG         = "#F2F3F5";   // page
const CARD       = "#FFFFFF";   // card surface
const CARD_ALT   = "#F0F1F3";   // pill / chip / input
const LINE       = "#E7E9EC";   // hairline + border
const INK        = "#15171C";   // primary text
const MUTED      = "#6B7280";   // secondary text
const FAINT      = "#9AA0AA";   // tertiary text
const BLUE       = "#16A34A";   // accent — links, active, brand
const BLUE_TINT  = "#E8F6ED";
const GREEN      = "#16A34A";   // positive / live league
const GREEN_TINT = "#E8F6ED";
const AMBER      = "#B4700B";
const AMBER_TINT = "#FEF6E7";
const RED        = "#E5102E";   // live / expired
const RED_TINT   = "#FDECEE";
const DARK       = INK;         // old name kept — now the light ink

// ── Sport lists ───────────────────────────────────────────────────────────────
const SPORTS_LIST = [
  "Cricket", "Football", "Badminton",
  "Basketball", "Volleyball", "Pickleball",
  "Tennis", "Table Tennis",
];

// ── helpers ───────────────────────────────────────────────────────────────────
function getInitials(name: string): string {
  if (!name) return "P";
  return name.trim().split(" ").map((w) => w[0]).join("").toUpperCase().slice(0, 2);
}

function primarySport(sports: string[]): string {
  return sports?.[0] || "";
}

// ── Types ─────────────────────────────────────────────────────────────────────
type PlayerStats = {
  matches: number;
  wins: number;
  losses: number;
  draws: number;
  // cricket
  runs: number;
  wickets: number;
  fifties: number;
  hundreds: number;
  // football
  goals: number;
  assists: number;
  // generic
  points: number;
};

type PlayerProfile = {
  displayName: string;
  displayNameLower?: string;
  city?: string;
  sports: string[];
  photoURL?: string;
  stats: PlayerStats;
  rating: number;
  isProPlayer: boolean;
  createdAt: any;
};

async function authedFetch(path: string, init: RequestInit = {}) {
  const user = auth.currentUser;
  if (!user) throw new Error("Please log in again.");
  const token = await getIdToken(user);
  const r = await fetch(`${SERVER_URL}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...(init.headers || {}) },
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok || out?.success === false) throw new Error(out?.error || "Something went wrong.");
  return out;
}

// =============================================================================
// PLAYER PROFILE — made automatically at signup (name, city, sport).
// Older accounts that don't have one yet get it made on first open.
// =============================================================================
export default function UserProfile() {
  const [authLoading, setAuthLoading]       = useState(true);
  const [userName, setUserName]             = useState("");
  const [uid, setUid]                       = useState<string | null>(null);
  const [profile, setProfile]               = useState<PlayerProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [loadError, setLoadError]           = useState("");
  const router = useRouter();

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (!user) { setUid(null); setAuthLoading(false); setProfileLoading(false); return; }
      setUid(user.uid);
      try {
        const snap = await getDoc(doc(db, "users", user.uid));
        if (snap.exists()) setUserName(snap.data().name || "Player");
      } catch { /* silent */ }
      setAuthLoading(false);
    });
    return unsub;
  }, []);

  const loadProfile = useCallback(async (currentUid: string) => {
    setProfileLoading(true);
    setLoadError("");
    try {
      let snap = await getDoc(doc(db, "playerProfiles", currentUid));
      if (!snap.exists()) {
        await authedFetch("/ensure-player-profile", { method: "POST" });
        snap = await getDoc(doc(db, "playerProfiles", currentUid));
      }
      setProfile(snap.exists() ? (snap.data() as PlayerProfile) : null);
      if (!snap.exists()) setLoadError("We couldn't set up your player profile.");
    } catch (e: any) {
      setLoadError(e?.message || "We couldn't load your player profile.");
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => { if (uid) loadProfile(uid); }, [uid]);

  if (authLoading || (uid && profileLoading)) {
    return (
      <SafeAreaView style={[s.root, s.center]}>
        <StatusBar barStyle="dark-content" backgroundColor={CARD} />
        <ActivityIndicator color={GREEN} />
      </SafeAreaView>
    );
  }

  if (!uid || !profile) {
    return (
      <SafeAreaView style={[s.root, s.center, { padding: 24 }]}>
        <StatusBar barStyle="dark-content" backgroundColor={CARD} />
        <Ionicons name="person-circle-outline" size={44} color={FAINT} />
        <Text style={s.emptyTitle}>{uid ? "Profile not ready" : "Log in to see your profile"}</Text>
        <Text style={s.emptySub}>{uid ? loadError : "Your stats and leagues show here once you log in."}</Text>
        <TouchableOpacity
          style={s.emptyBtn}
          onPress={() => (uid ? loadProfile(uid) : router.push("/(auth)/login"))}
          activeOpacity={0.85}
        >
          <Text style={s.emptyBtnTxt}>{uid ? "Try again" : "Login"}</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  return <LiveProfile profile={profile} userName={userName} uid={uid} onChanged={() => loadProfile(uid)} />;
}

// =============================================================================
// OLD MATCHES — "these matches are mine" requests
// Host side: approve / reject players who say a placeholder is them.
// Player side: see that their request is waiting.
// =============================================================================
function ClaimRequests({ onChanged }: { onChanged: () => void }) {
  const [toApprove, setToApprove] = useState<any[]>([]);
  const [mine, setMine]           = useState<any[]>([]);
  const [busy, setBusy]           = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const out = await authedFetch("/claim-requests");
      setToApprove(out.toApprove || []);
      setMine((out.mine || []).filter((r: any) => r.status === "pending"));
    } catch { /* section just stays hidden */ }
  }, []);
  useEffect(() => { load(); }, [load]);

  const decide = async (id: string, approve: boolean) => {
    setBusy(id);
    try {
      await authedFetch(`/claim-requests/${id}/decide`, { method: "POST", body: JSON.stringify({ approve }) });
      await load();
      onChanged();
    } catch (e: any) {
      Alert.alert("Could not save", e?.message || "Please try again.");
    } finally { setBusy(null); }
  };

  const line = (st: any) => [
    `${st.matches || 0} match${st.matches === 1 ? "" : "es"}`,
    st.runs ? `${st.runs} runs` : "", st.wickets ? `${st.wickets} wkts` : "",
    st.goals ? `${st.goals} goals` : "",
  ].filter(Boolean).join(" · ");

  if (!toApprove.length && !mine.length) return null;
  return (
    <View style={lp.section}>
      {toApprove.length > 0 && (
        <>
          <Text style={lp.sectionTitle}>Is this your player?</Text>
          {toApprove.map((r) => (
            <View key={r.id} style={cr.card}>
              <Text style={cr.name}>{r.userName}</Text>
              <Text style={cr.sub}>
                Says they are {r.placeholderNames?.join(", ") || "a player"} you added · {line(r.stats || {})}
              </Text>
              <View style={cr.row}>
                <TouchableOpacity style={[cr.btn, cr.no]} disabled={busy === r.id} onPress={() => decide(r.id, false)}>
                  <Text style={cr.noTxt}>Not them</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[cr.btn, cr.yes]} disabled={busy === r.id} onPress={() => decide(r.id, true)}>
                  {busy === r.id ? <ActivityIndicator color="#fff" /> : <Text style={cr.yesTxt}>Yes, approve</Text>}
                </TouchableOpacity>
              </View>
            </View>
          ))}
        </>
      )}
      {mine.length > 0 && (
        <>
          <Text style={[lp.sectionTitle, toApprove.length ? { marginTop: 14 } : null]}>Your old matches</Text>
          {mine.map((r) => (
            <View key={r.id} style={cr.card}>
              <Text style={cr.name}>{line(r.stats || {})}</Text>
              <Text style={cr.sub}>Waiting for the host to confirm it's you. Then these stats join your profile.</Text>
            </View>
          ))}
        </>
      )}
    </View>
  );
}

const cr = StyleSheet.create({
  card:  { backgroundColor: CARD, borderRadius: 14, borderWidth: 1, borderColor: LINE, padding: 14, marginTop: 10 },
  name:  { fontSize: 15, fontWeight: "700", color: INK },
  sub:   { fontSize: 13, color: MUTED, marginTop: 4, lineHeight: 18 },
  row:   { flexDirection: "row", gap: 10, marginTop: 12 },
  btn:   { flex: 1, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  no:    { backgroundColor: CARD_ALT },
  noTxt: { fontSize: 14, fontWeight: "700", color: INK },
  yes:   { backgroundColor: GREEN },
  yesTxt:{ fontSize: 14, fontWeight: "800", color: "#fff" },
});

// =============================================================================
// LIVE PROFILE  — now includes "Run your own league" card
// =============================================================================
function LiveProfile({ profile, userName, uid, onChanged }: {
  profile: PlayerProfile; userName: string; uid: string | null; onChanged: () => void;
}) {
  const stats       = profile.stats ?? {} as PlayerStats;
  const matches     = Number(stats.matches  || 0);
  const wins        = Number(stats.wins     || 0);
  const winRate     = matches > 0 ? Math.round((wins / matches) * 100) : 0;
  const primary     = primarySport(profile.sports);
  const isCricket   = primary === "Cricket";
  const isFootball  = primary === "Football";
  const router = useRouter();

  // Leagues this person is hosting — the way back into league-manage
  const [myLeagues, setMyLeagues] = useState<any[] | null>(null);
  useEffect(() => {
    if (!uid) return;
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, "leagues"), where("organizerId", "==", uid)));
        const rows = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
        // newest first, by start date where there is one
        rows.sort((a, b) => String(b.startDate || "").localeCompare(String(a.startDate || "")));
        setMyLeagues(rows);
      } catch (e) {
        console.error("load my leagues", e);
        setMyLeagues([]);
      }
    })();
  }, [uid]);

  // ── 4 headline stats (sport-aware) ───────────────────────────────────────
  const headlineStats = (() => {
    if (isCricket) return [
      { icon: "baseball-outline",     color: BLUE, bg: BLUE_TINT, label: "Matches", value: String(matches) },
      { icon: "trending-up-outline",  color: AMBER, bg: AMBER_TINT, label: "Runs",    value: String(stats.runs || 0) },
      { icon: "ellipse-outline",      color: GREEN, bg: GREEN_TINT, label: "Wickets", value: String(stats.wickets || 0) },
      { icon: "star-outline",         color: BLUE, bg: BLUE_TINT, label: "Points",  value: String(Math.round((stats.runs || 0) * 1.5 + (stats.wickets || 0) * 25)) },
    ];
    if (isFootball) return [
      { icon: "football-outline",     color: BLUE, bg: BLUE_TINT, label: "Matches", value: String(matches) },
      { icon: "trending-up-outline",  color: AMBER, bg: AMBER_TINT, label: "Goals",   value: String(stats.goals || 0) },
      { icon: "git-branch-outline",   color: GREEN, bg: GREEN_TINT, label: "Assists", value: String(stats.assists || 0) },
      { icon: "star-outline",         color: BLUE, bg: BLUE_TINT, label: "Points",  value: String((stats.goals || 0) * 3 + (stats.assists || 0)) },
    ];
    return [
      { icon: "trophy-outline",       color: BLUE, bg: BLUE_TINT, label: "Matches", value: String(matches) },
      { icon: "checkmark-circle-outline", color: AMBER, bg: AMBER_TINT, label: "Won",  value: String(wins) },
      { icon: "close-circle-outline", color: GREEN, bg: GREEN_TINT, label: "Lost",   value: String(stats.losses || 0) },
      { icon: "star-outline",         color: BLUE, bg: BLUE_TINT, label: "Win%",   value: winRate > 0 ? `${winRate}%` : "—" },
    ];
  })();

  // ── Performance overview metrics (sport-aware) ────────────────────────────
  const perfMetrics = (() => {
    if (isCricket) return [
      { label: "Batting Avg",  value: matches > 0 ? ((stats.runs || 0) / matches).toFixed(2) : "—" },
      { label: "Strike Rate",  value: "—" },
      { label: "Best Score",   value: stats.hundreds > 0 ? "100+" : stats.fifties > 0 ? "50+" : "—" },
      { label: "Economy",      value: "—" },
    ];
    if (isFootball) return [
      { label: "Goals/Game",   value: matches > 0 ? ((stats.goals || 0) / matches).toFixed(2) : "—" },
      { label: "Assists/Game", value: matches > 0 ? ((stats.assists || 0) / matches).toFixed(2) : "—" },
      { label: "Win Rate",     value: winRate > 0 ? `${winRate}%` : "—" },
      { label: "Clean Sheets", value: "—" },
    ];
    return [
      { label: "Matches",  value: String(matches) },
      { label: "Win Rate", value: winRate > 0 ? `${winRate}%` : "—" },
      { label: "Won",      value: String(wins) },
      { label: "Lost",     value: String(stats.losses || 0) },
    ];
  })();

  // ── Achievements (static placeholders until engine writes them) ───────────
  const achievements = (() => {
    if (isCricket) return [
      { icon: "medal-outline",   iconColor: BLUE, bg: BLUE_TINT, title: "Most Runs",    sub: "This Season", value: String(stats.runs || 0),     valueColor: INK },
      { icon: "baseball-outline",iconColor: AMBER, bg: AMBER_TINT, title: "Best Batter",  sub: stats.hundreds > 0 ? "This Season" : "—", value: stats.hundreds > 0 ? "Awarded" : "—", valueColor: AMBER },
      { icon: "tennisball-outline",iconColor: GREEN, bg: GREEN_TINT, title: "50+ Scores",  sub: "This Season", value: String(stats.fifties || 0),   valueColor: INK },
      { icon: "ribbon-outline",  iconColor: BLUE, bg: BLUE_TINT, title: "MVP",          sub: `${wins} Times`,  value: wins > 0 ? "Won" : "—",       valueColor: BLUE },
    ];
    if (isFootball) return [
      { icon: "medal-outline",   iconColor: BLUE, bg: BLUE_TINT, title: "Top Scorer",   sub: "This Season", value: String(stats.goals || 0),    valueColor: INK },
      { icon: "football-outline",iconColor: AMBER, bg: AMBER_TINT, title: "Best Player",  sub: "—",           value: wins > 0 ? "Awarded" : "—",   valueColor: AMBER },
      { icon: "git-branch-outline",iconColor: GREEN,bg: GREEN_TINT, title: "Assists",      sub: "This Season", value: String(stats.assists || 0),   valueColor: INK },
      { icon: "ribbon-outline",  iconColor: BLUE, bg: BLUE_TINT, title: "MVP",          sub: `${wins} Times`,  value: wins > 0 ? "Won" : "—",       valueColor: BLUE },
    ];
    return [
      { icon: "medal-outline",   iconColor: BLUE, bg: BLUE_TINT, title: "Matches",      sub: "Played",      value: String(matches),              valueColor: INK },
      { icon: "trophy-outline",  iconColor: AMBER, bg: AMBER_TINT, title: "Wins",         sub: "This Season", value: String(wins),                 valueColor: AMBER },
      { icon: "star-outline",    iconColor: GREEN, bg: GREEN_TINT, title: "Win Rate",      sub: "This Season", value: winRate > 0 ? `${winRate}%` : "—", valueColor: INK },
      { icon: "ribbon-outline",  iconColor: BLUE, bg: BLUE_TINT, title: "MVP",          sub: `${wins} Times`,  value: wins > 0 ? "Won" : "—",       valueColor: BLUE },
    ];
  })();

  return (
    <SafeAreaView style={lp.root}>
      <StatusBar barStyle="dark-content" backgroundColor={CARD} />

      {/* ── TOP BAR ── */}
      <View style={lp.topBar}>
        <Text style={lp.topLogo}>Profile</Text>
        <View style={lp.topIcons}>
          <TouchableOpacity style={lp.topIconBtn}>
            <Ionicons name="notifications-outline" size={20} color={INK} />
            <View style={lp.notifDot} />
          </TouchableOpacity>
          <TouchableOpacity style={lp.topIconBtn}>
            <Ionicons name="settings-outline" size={20} color={INK} />
          </TouchableOpacity>
        </View>
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>

        {/* ── PROFILE CARD ── */}
        <View style={lp.profileCard}>
          {/* Left: avatar */}
          <View style={lp.avatarWrap}>
            <View style={lp.avatar}>
              <Text style={lp.avatarTxt}>{getInitials(profile.displayName || userName)}</Text>
            </View>
            <View style={lp.editDot}>
              <Ionicons name="pencil" size={11} color="#fff" />
            </View>
          </View>

          {/* Centre: name + handle + location */}
          <View style={lp.profileMeta}>
            <View style={lp.nameRow}>
              <Text style={lp.profileName} numberOfLines={1}>
                {profile.displayName || userName}
              </Text>
              <Ionicons name="checkmark-circle" size={18} color={BLUE} />
            </View>
            {(!!profile.city || !!primary) && (
              <View style={lp.profileLocation}>
                <Ionicons name="location-outline" size={12} color={MUTED} />
                <Text style={lp.profileLocationTxt}>
                  {[profile.city, primary].filter(Boolean).join(" · ")}
                </Text>
              </View>
            )}
          </View>

          {/* Edit Profile button */}
           <TouchableOpacity
  style={lp.editBtn}
  onPress={() => router.push("/(playon-pro)/edit-player-profile")}
>
  <Ionicons name="person-outline" size={13} color={MUTED} />
  <Text style={lp.editBtnTxt}>Edit Profile</Text>
</TouchableOpacity>
        </View>

        <ClaimRequests onChanged={onChanged} />

        {/* ── 4-STAT BAR ── */}
        <View style={lp.statBar}>
          {headlineStats.map((st, i) => (
            <View key={st.label} style={[lp.statCell, i < 3 && lp.statCellBorder]}>
              <View style={[lp.statIconWrap, { backgroundColor: st.bg }]}>
                <Ionicons name={st.icon as any} size={16} color={st.color} />
              </View>
              <Text style={lp.statCellLabel}>{st.label}</Text>
              <Text style={lp.statCellValue}>{st.value}</Text>
            </View>
          ))}
        </View>

        {/* ── PERFORMANCE OVERVIEW ── */}
        <View style={lp.section}>
          <View style={lp.sectionHeader}>
            <Text style={lp.sectionTitle}>Performance Overview</Text>
            <TouchableOpacity style={lp.seasonBtn}>
              <Text style={lp.seasonBtnTxt}>This Season</Text>
              <Ionicons name="chevron-down" size={13} color={MUTED} />
            </TouchableOpacity>
          </View>

          {/* 2x2 grid */}
          <View style={lp.perfGrid}>
            {perfMetrics.map((m, i) => (
              <View key={m.label} style={[
                lp.perfCell,
                i % 2 === 0 && lp.perfCellRight,
                i < 2 && lp.perfCellBottom,
              ]}>
                <Text style={lp.perfLabel}>{m.label}</Text>
                <Text style={lp.perfValue}>{m.value}</Text>
              </View>
            ))}
          </View>
        </View>

        {/* ── ACHIEVEMENTS ── */}
        <View style={lp.section}>
          <Text style={lp.sectionTitle}>Achievements</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}
            contentContainerStyle={lp.achScroll}>
            {achievements.map((ach) => (
              <View key={ach.title} style={lp.achCard}>
                <View style={[lp.achIconWrap, { backgroundColor: ach.bg }]}>
                  <Ionicons name={ach.icon as any} size={28} color={ach.iconColor} />
                </View>
                <Text style={lp.achTitle}>{ach.title}</Text>
                <Text style={lp.achSub}>{ach.sub}</Text>
                <Text style={[lp.achValue, { color: ach.valueColor }]}>{ach.value}</Text>
              </View>
            ))}
          </ScrollView>
        </View>

        {/* ── My Leagues — the way back into managing one ── */}
        {!!myLeagues && myLeagues.length > 0 && (
          <View style={lp.section}>
            <View style={lp.mlHead}>
              <Text style={lp.sectionTitle}>My Leagues</Text>
              <Text style={lp.mlCount}>{myLeagues.length}</Text>
            </View>

            <View style={lp.mlCard}>
              {myLeagues.map((lg, i) => {
                const status = String(lg.status || "registration_open");
                const chip =
                  status === "ongoing"   ? { label: "Ongoing",     bg: RED_TINT, fg: RED } :
                  status === "completed" ? { label: "Completed",   bg: CARD_ALT, fg: MUTED } :
                                           { label: "Registering", bg: GREEN_TINT, fg: GREEN };
                const meta = [
                  lg.city,
                  lg.season,
                  lg.teamCount ? `${lg.teamCount}${lg.maxTeams ? `/${lg.maxTeams}` : ""} teams` : "",
                ].filter(Boolean).join(" · ");

                return (
                  <TouchableOpacity
                    key={lg.id}
                    style={[lp.mlRow, i < myLeagues.length - 1 && lp.mlRowLine]}
                    activeOpacity={0.85}
                    onPress={() =>
                      router.push({ pathname: "/(playon-pro)/league-manage", params: { id: lg.id } } as any)
                    }
                  >
                    <View style={lp.mlBadge}>
                      <Ionicons name="trophy" size={16} color={GREEN} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={lp.mlName} numberOfLines={1}>{lg.name || "League"}</Text>
                      {!!meta && <Text style={lp.mlMeta} numberOfLines={1}>{meta}</Text>}
                    </View>
                    <View style={[lp.mlChip, { backgroundColor: chip.bg }]}>
                      <Text style={[lp.mlChipTxt, { color: chip.fg }]}>{chip.label}</Text>
                    </View>
                    <Ionicons name="chevron-forward" size={17} color={FAINT} />
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={lp.mlHint}>Tap a league to add teams, make fixtures and go live.</Text>
          </View>
        )}

        {/* ── Run your own league — NEW ── */}
        <View style={lp.section}>
          <View style={lp.hostCard}>
            <View style={lp.hostIconWrap}>
              <Ionicons name="trophy" size={20} color={BLUE} />
            </View>
            <Text style={lp.hostTitle}>Run your own league</Text>
            <Text style={lp.hostSub}>
              Organize a league in your city — fixtures, teams and live scoring, all handled on Playon.
            </Text>
            <View style={lp.hostBtnRow}>
              <TouchableOpacity
  style={lp.hostBtnPrimary}
  onPress={() => router.push({ pathname: "/(playon-pro)/create-league", params: { hostType: "managed" } } as any)}
  activeOpacity={0.85}
>
  <Ionicons name="add-circle-outline" size={16} color="#fff" />
  <Text style={lp.hostBtnPrimaryTxt}>Create a League</Text>
</TouchableOpacity>
<TouchableOpacity
  style={lp.hostBtnSecondary}
  onPress={() => router.push("/(playon-pro)/my-league" as any)}
  activeOpacity={0.85}
>
  <Ionicons name="list-outline" size={16} color={BLUE} />
  <Text style={lp.hostBtnSecondaryTxt}>My leagues & teams</Text>
</TouchableOpacity>
          
            </View>
          </View>
        </View>

        {/* ── League history ── */}
        <View style={lp.section}>
          <Text style={lp.sectionTitle}>League History</Text>
          <View style={lp.historyEmpty}>
            <Ionicons name="trophy-outline" size={22} color={FAINT} />
            <Text style={lp.historyEmptyTxt}>No leagues played yet</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// LiveProfile styles
const lp = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },

  // Top bar
  topBar: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) + 8 : 8,
    paddingBottom: 10, backgroundColor: CARD,
  },
  topLogo:    { fontSize: 20, fontWeight: "800", letterSpacing: -0.3, color: INK },
  topIcons:   { flexDirection: "row", gap: 8 },
  topIconBtn: { width: 38, height: 38, borderRadius: 19, backgroundColor: CARD, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: LINE, position: "relative" },
  notifDot:   { position: "absolute", top: 8, right: 8, width: 7, height: 7, borderRadius: 4, backgroundColor: BLUE, borderWidth: 1.5, borderColor: CARD },

  // Profile card
  profileCard: {
    flexDirection: "row", alignItems: "center",
    marginHorizontal: 16, marginBottom: 14,
    backgroundColor: CARD, borderRadius: 18,
    padding: 14, gap: 12,
    borderWidth: 1, borderColor: LINE,
    shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 8, shadowOffset: { width: 0, height: 2 }, elevation: 2,
  },
  avatarWrap: { position: "relative", flexShrink: 0 },
  avatar: {
    width: 72, height: 72, borderRadius: 36, backgroundColor: BLUE,
    alignItems: "center", justifyContent: "center",
    borderWidth: 3, borderColor: BLUE_TINT,
  },
  avatarTxt:  { color: "#fff", fontWeight: "900", fontSize: 24 },
  editDot: {
    position: "absolute", bottom: 2, right: 2,
    width: 22, height: 22, borderRadius: 11, backgroundColor: BLUE,
    alignItems: "center", justifyContent: "center", borderWidth: 2, borderColor: CARD,
  },
  profileMeta: { flex: 1, gap: 2 },
  nameRow:     { flexDirection: "row", alignItems: "center", gap: 6 },
  profileName: { fontSize: 17, fontWeight: "800", color: INK, flex: 1 },
  profileHandle:{ fontSize: 13, color: MUTED, fontWeight: "500" },
  profileLocation:{ flexDirection: "row", alignItems: "center", gap: 3, marginTop: 2 },
  profileLocationTxt:{ fontSize: 12, color: MUTED },
  editBtn: {
    flexDirection: "row", alignItems: "center", gap: 5,
    borderWidth: 1, borderColor: LINE, borderRadius: 10,
    paddingHorizontal: 10, paddingVertical: 7, alignSelf: "flex-start",
    backgroundColor: CARD_ALT,
  },
  editBtnTxt: { fontSize: 12, fontWeight: "600", color: MUTED },

  // 4-stat bar
  statBar: {
    flexDirection: "row",
    marginHorizontal: 16, marginBottom: 14,
    backgroundColor: CARD, borderRadius: 16,
    borderWidth: 1, borderColor: LINE,
    overflow: "hidden",
    shadowColor: "#000", shadowOpacity: 0.03, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  statCell:       { flex: 1, alignItems: "center", paddingVertical: 16, gap: 5 },
  statCellBorder: { borderRightWidth: 1, borderRightColor: LINE },
  statIconWrap:   { width: 34, height: 34, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  statCellLabel:  { fontSize: 11, color: MUTED, fontWeight: "500" },
  statCellValue:  { fontSize: 20, fontWeight: "900", color: INK },

  // Sections
  section: { marginHorizontal: 16, marginBottom: 16 },

  // My Leagues
  mlHead:  { flexDirection: "row", alignItems: "baseline", gap: 8, marginBottom: 10 },
  mlCount: { fontSize: 13, fontWeight: "600", color: FAINT },
  mlCard:  {
    backgroundColor: CARD, borderRadius: 16, overflow: "hidden",
    borderWidth: 1, borderColor: LINE,
  },
  mlRow: {
    flexDirection: "row", alignItems: "center", gap: 11,
    paddingHorizontal: 13, paddingVertical: 12,
  },
  mlRowLine: { borderBottomWidth: 1, borderBottomColor: LINE },
  mlBadge: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: GREEN_TINT,
    alignItems: "center", justifyContent: "center",
  },
  mlName:  { fontSize: 14, fontWeight: "700", color: INK },
  mlMeta:  { fontSize: 11.5, color: MUTED, marginTop: 2 },
  mlChip:  { borderRadius: 5, paddingHorizontal: 7, paddingVertical: 3 },
  mlChipTxt: { fontSize: 9.5, fontWeight: "800", letterSpacing: 0.4 },
  mlHint:  { fontSize: 11.5, color: FAINT, marginTop: 9, lineHeight: 17 },
  sectionHeader: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  sectionTitle:  { fontSize: 16, fontWeight: "800", color: INK },
  seasonBtn:     { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, backgroundColor: CARD_ALT },
  seasonBtnTxt:  { fontSize: 12, fontWeight: "600", color: MUTED },

  // Performance grid
  perfGrid: {
    flexDirection: "row", flexWrap: "wrap",
    backgroundColor: CARD, borderRadius: 16,
    borderWidth: 1, borderColor: LINE, overflow: "hidden",
    shadowColor: "#000", shadowOpacity: 0.03, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  perfCell:       { width: "50%", paddingVertical: 18, paddingHorizontal: 20 },
  perfCellRight:  { borderRightWidth: 1, borderRightColor: LINE },
  perfCellBottom: { borderBottomWidth: 1, borderBottomColor: LINE },
  perfLabel:      { fontSize: 12, color: FAINT, fontWeight: "500", marginBottom: 6 },
  perfValue:      { fontSize: 22, fontWeight: "800", color: INK },

  // Achievements
  achScroll: { gap: 12, paddingBottom: 4, paddingTop: 2 },
  achCard: {
    width: 148, backgroundColor: CARD, borderRadius: 16,
    padding: 14, gap: 6,
    borderWidth: 1, borderColor: LINE,
    shadowColor: "#000", shadowOpacity: 0.04, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  achIconWrap: { width: 52, height: 52, borderRadius: 14, alignItems: "center", justifyContent: "center", marginBottom: 4 },
  achTitle:    { fontSize: 14, fontWeight: "700", color: INK },
  achSub:      { fontSize: 12, color: FAINT },
  achValue:    { fontSize: 16, fontWeight: "800", marginTop: 2 },

  // Run-a-league card — NEW
  hostCard: {
    backgroundColor: CARD, borderRadius: 16, borderWidth: 1, borderColor: LINE,
    padding: 16, alignItems: "flex-start",
    shadowColor: "#000", shadowOpacity: 0.03, shadowRadius: 6, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  hostIconWrap: {
    width: 40, height: 40, borderRadius: 12, backgroundColor: BLUE_TINT,
    alignItems: "center", justifyContent: "center", marginBottom: 10,
  },
  hostTitle: { fontSize: 16, fontWeight: "800", color: INK, marginBottom: 4 },
  hostSub:   { fontSize: 13, color: MUTED, lineHeight: 19, marginBottom: 14 },
  hostBtnRow: { flexDirection: "row", gap: 10, width: "100%" },
  hostBtnPrimary: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
    backgroundColor: BLUE, borderRadius: 12, paddingVertical: 12,
  },
  hostBtnPrimaryTxt: { color: "#fff", fontSize: 13, fontWeight: "700" },
  hostBtnSecondary: {
    flex: 1, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
    backgroundColor: BLUE_TINT, borderRadius: 12, paddingVertical: 12,
  },
  hostBtnSecondaryTxt: { color: BLUE, fontSize: 13, fontWeight: "700" },

  // Playing style
  styleRow:  { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  stylePill: {
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: CARD_ALT, borderColor: LINE, borderWidth: 1,
    borderRadius: 20, paddingHorizontal: 12, paddingVertical: 6,
  },
  stylePillTxt: { fontSize: 13, fontWeight: "600", color: MUTED },

  // League history empty
  historyEmpty: {
    alignItems: "center", paddingVertical: 32,
    backgroundColor: CARD, borderRadius: 16,
    borderWidth: 1, borderColor: LINE, gap: 8,
  },
  historyEmptyTxt: { fontSize: 13, color: FAINT },
});

// =============================================================================
// STYLES
// =============================================================================
const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: BG },
  center: { alignItems: "center", justifyContent: "center" },
  emptyTitle:  { fontSize: 18, fontWeight: "800", color: INK, marginTop: 10 },
  emptySub:    { fontSize: 13, color: MUTED, marginTop: 6, textAlign: "center" },
  emptyBtn:    { marginTop: 18, backgroundColor: GREEN, borderRadius: 12, paddingHorizontal: 24, height: 46, alignItems: "center", justifyContent: "center" },
  emptyBtnTxt: { color: "#fff", fontWeight: "800", fontSize: 15 },

  head: {
    alignItems: "center",
    paddingTop: Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) + 24 : 24,
    paddingBottom: 18, paddingHorizontal: 20,
  },
  avatar: {
    width: 84, height: 84, borderRadius: 42, backgroundColor: GREEN,
    alignItems: "center", justifyContent: "center", marginBottom: 10,
  },
  avatarTxt: { color: "#fff", fontSize: 30, fontWeight: "800" },
  name:    { fontSize: 20, fontWeight: "800", color: DARK, marginTop: 2 },
  phone:   { fontSize: 13, color: MUTED, marginTop: 2 },
  ageTxt:  { fontSize: 13, color: MUTED, marginTop: 2 },
  bio:     { fontSize: 13, color: MUTED, marginTop: 6, textAlign: "center", lineHeight: 19 },

  playonIdRow: { flexDirection: "row", alignItems: "center", marginTop: 5 },
  playonIdAt:  { fontSize: 16, fontWeight: "700", color: GREEN },
  playonId:    { fontSize: 16, fontWeight: "700", color: GREEN },

  metaRow:     { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 8 },
  metaPill: {
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: CARD_ALT, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20,
  },
  metaPillTxt: { fontSize: 12, color: MUTED, fontWeight: "600" },

  sportsChipsRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 6, marginTop: 8 },
  sportChip: {
    backgroundColor: GREEN_TINT, borderColor: GREEN_TINT, borderWidth: 1,
    borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4,
  },
  sportChipTxt: { fontSize: 12, fontWeight: "600", color: GREEN },

  tierBadge: {
    flexDirection: "row", alignItems: "center", gap: 4, marginTop: 8,
    backgroundColor: CARD_ALT, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20,
  },
  tierTxt: { fontSize: 12, fontWeight: "600", color: MUTED },

  statsRow:  { flexDirection: "row", gap: 10, paddingHorizontal: 16, marginTop: 6 },
  heldNote:  { fontSize: 13, color: "#15803D", fontWeight: "600", lineHeight: 19, paddingHorizontal: 18, marginTop: 10 },
  statTile: {
    flex: 1, backgroundColor: CARD_ALT, borderColor: LINE, borderWidth: 1,
    borderRadius: 14, paddingVertical: 16, alignItems: "center",
  },
  statValue: { fontSize: 22, fontWeight: "800", color: GREEN },
  statLabel: { fontSize: 12, color: MUTED, marginTop: 2 },

  section:      { paddingHorizontal: 16, marginTop: 22 },
  sectionTitle: { fontSize: 15, fontWeight: "700", color: INK, marginBottom: 10 },
  historyEmpty: { alignItems: "center", paddingVertical: 28, backgroundColor: CARD_ALT, borderRadius: 12, gap: 8 },
  historyEmptyTxt: { fontSize: 13, color: FAINT },

  // Unlock card — redesigned, no pricing
  unlockCard: {
    marginHorizontal: 16, marginTop: 22, backgroundColor: CARD,
    borderColor: GREEN_TINT, borderWidth: 1.5, borderRadius: 18, padding: 18,
    overflow: "hidden",
    shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 }, elevation: 3,
  },
  unlockGlow: {
    position: "absolute", top: 0, left: 0, right: 0, height: 4,
    backgroundColor: GREEN, borderTopLeftRadius: 18, borderTopRightRadius: 18,
  },
  unlockTop:     { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 10 },
  unlockBadge:   {
    flexDirection: "row", alignItems: "center", gap: 5,
    backgroundColor: GREEN_TINT, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20,
  },
  unlockBadgeTxt: { fontSize: 12, fontWeight: "800", color: GREEN },
  freeTag:        { backgroundColor: GREEN_TINT, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  freeTagTxt:     { fontSize: 12, fontWeight: "800", color: GREEN },
  unlockPrice:    { fontSize: 22, fontWeight: "900", color: DARK },
  unlockTitle:    { fontSize: 17, fontWeight: "800", color: DARK, marginBottom: 6 },
  unlockSub:      { fontSize: 13, color: MUTED, lineHeight: 20, marginBottom: 14 },
  featureRow:     { flexDirection: "row", alignItems: "flex-start", gap: 10, marginBottom: 8 },
  featureDot: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: GREEN_TINT,
    alignItems: "center", justifyContent: "center", flexShrink: 0,
  },
  featureTxt:   { flex: 1, fontSize: 13, color: MUTED, lineHeight: 20 },
  unlockBtn: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: GREEN, borderRadius: 14, paddingVertical: 15, marginTop: 16,
  },
  unlockBtnTxt: { fontSize: 15, fontWeight: "800", color: "#fff" },
  oneTimeNote:  { fontSize: 11, color: FAINT, textAlign: "center", marginTop: 8 },
});
