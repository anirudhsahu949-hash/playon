import React, { useCallback, useMemo, useRef, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, StatusBar,
  ActivityIndicator, RefreshControl, Image, Modal, Pressable, Share, Linking, Platform, BackHandler,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter, useFocusEffect } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { auth, db } from "../../firebaseConfig";
import { collection, query, where, getDocs, getDoc, doc, limit } from "firebase/firestore";
import { cldThumb } from "../../utils/cloudinary";

// =============================================================================
// 🏏 PLAYON — MY GAMES   (app/(playon-pro)/my-games.tsx)
// Dark header like Home: name, 4 numbers, three tabs.
//   Playing  → live match, next match, leagues I play in, recent results
//   Hosting  → quick actions, "needs your attention", leagues I run,
//              quick matches I posted
//   My stats → playerProfiles.stats + per-league record from matches
// Everything here comes from data the app already saves:
//   leagueTeams (playerUids), leagues, leagueMatches, playerProfiles.
// =============================================================================

const HEAD_BG    = "#101418";
const HEAD_LINE  = "#222930";
const HEAD_FAINT = "#9AA3AD";
const TAB_LINE   = "#2FD36A";
const MINT       = "#7EE0C3";
const PAGE_BG    = "#F2F3F5";
const CARD       = "#FFFFFF";
const INK        = "#15171C";
const MUTED      = "#6B7280";
const FAINT      = "#9AA0AA";
const LINE       = "#EDEEF1";
const BORDER     = "#DCDFE4";
const GREEN      = "#16A34A";
const GREEN_DARK = "#15803D";
const GREEN_TINT = "#E8F6ED";
const RED        = "#E5102E";
const RED_TINT   = "#FDECEE";
const AMBER      = "#B45309";
const AMBER_DOT  = "#F59E0B";
const BLUE       = "#2563EB";
const FILL       = "#F4F5F7";

type Tab = "playing" | "hosting" | "stats";

type League = {
  id: string; name: string; city: string; season: string; sport: string; format: string;
  status: string; logoUrl: string | null; teamCount: number; maxTeams: number;
  startDate: string; registrationDeadline: string; groups: number; qualifyPerGroup: number;
  pointsWin: number; pointsDraw: number;
};

type Match = {
  id: string; leagueId: string | null; organizerId: string | null;
  teamAId: string; teamAName: string; teamBId: string; teamBName: string;
  teamALogoUrl: string | null; teamBLogoUrl: string | null;
  date: string; startTime: string; venue: string; status: string;
  stage: string; group: string; roundName: string;
  scoreA: number; scoreB: number; wicketsA: number; wicketsB: number;
  oversA: string; oversB: string; winnerId: string | null; result: string; liveSummary: string;
};

type Played = { league: League; teamId: string; teamName: string; group: string; matches: Match[]; all: Match[] };

// ── helpers ──────────────────────────────────────────────────────────────────
const MONTHS = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];
const MON = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const DAYS = ["SUN","MON","TUE","WED","THU","FRI","SAT"];

/** Reads "2026-12-12", "12 Dec 2026" and "12/12/2026" the same way on every phone. */
function parseDate(s: string): Date | null {
  const t = (s || "").trim();
  if (!t) return null;
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = t.match(/^(\d{1,2})[\s\-\/]+([A-Za-z]{3,})[\s\-\/,]+(\d{4})$/);
  if (m) {
    const mi = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (mi >= 0) return new Date(Number(m[3]), mi, Number(m[1]));
  }
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  const d = new Date(t);
  return isNaN(d.getTime()) ? null : d;
}
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
/** Whole days from today to the date: 0 = today, 1 = tomorrow, -1 = yesterday. */
function daysFromToday(s: string): number | null {
  const d = parseDate(s);
  if (!d) return null;
  return Math.round((midnight(d).getTime() - midnight(new Date()).getTime()) / 86400000);
}
const shortDate = (s: string) => { const d = parseDate(s); return d ? `${d.getDate()} ${MON[d.getMonth()]}` : s; };
function timeLabel(t: string) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((t || "").trim());
  if (!m) return t || "";
  let h = Number(m[1]);
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m[2]} ${ap}`;
}
const sortKey = (m: Match) => `${m.date ? (parseDate(m.date)?.getTime() ?? 9e15) : 9e15}`.padStart(16, "0") + (m.startTime || "");
const isLive = (m: Match) => m.status === "live";
const isOver = (m: Match) => m.status === "completed" || m.status === "finished" || m.status === "abandoned";
const isKO   = (m: Match) => m.stage === "knockout" || m.stage === "extra";
function winnerOf(m: Match): string | null {
  if (m.status === "abandoned") return null;
  return m.winnerId || (m.scoreA > m.scoreB ? m.teamAId : m.scoreB > m.scoreA ? m.teamBId : null);
}
function scoreText(m: Match, side: "A" | "B") {
  const r = side === "A" ? m.scoreA : m.scoreB;
  const w = side === "A" ? m.wicketsA : m.wicketsB;
  const o = side === "A" ? m.oversA : m.oversB;
  if (!r && !w && !o) return "";
  return `${r}/${w}`;
}
const oversText = (m: Match, side: "A" | "B") => { const o = side === "A" ? m.oversA : m.oversB; return o ? `(${o})` : ""; };
const stageLabel = (m: Match) => m.roundName || (m.group ? `Group ${m.group}` : m.stage === "knockout" ? "Knockout" : "");
const initials = (n: string) => (n || "?").trim().split(/\s+/).map((w) => w[0]).join("").toUpperCase().slice(0, 2);
const ordinal = (n: number) => { const s = ["th","st","nd","rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

function toLeague(id: string, l: any): League {
  return {
    id, name: l.name || "League", city: l.city || "", season: l.season || "", sport: l.sport || "",
    format: l.format || "", status: l.status || "registration_open", logoUrl: l.logoUrl || null,
    teamCount: Number(l.teamCount || 0), maxTeams: Number(l.maxTeams || 0),
    startDate: l.startDate || "", registrationDeadline: l.registrationDeadline || "",
    groups: Number(l.groups || 0), qualifyPerGroup: Number(l.qualifyPerGroup || 2),
    pointsWin: Number(l.pointsWin ?? 2), pointsDraw: Number(l.pointsDraw ?? 1),
  };
}
function toMatch(id: string, m: any): Match {
  return {
    id, leagueId: m.leagueId ?? null, organizerId: m.organizerId ?? null,
    teamAId: m.teamAId || "", teamAName: m.teamAName || "Team A",
    teamBId: m.teamBId || "", teamBName: m.teamBName || "Team B",
    teamALogoUrl: m.teamALogoUrl || m.teamAPhotoUrl || null, teamBLogoUrl: m.teamBLogoUrl || m.teamBPhotoUrl || null,
    date: m.date || "", startTime: m.startTime || "", venue: m.venue || "", status: m.status || "scheduled",
    stage: m.stage || "", group: m.group || "", roundName: m.roundName || "",
    scoreA: Number(m.scoreA || 0), scoreB: Number(m.scoreB || 0),
    wicketsA: Number(m.wicketsA || 0), wicketsB: Number(m.wicketsB || 0),
    oversA: m.oversA ? String(m.oversA) : "", oversB: m.oversB ? String(m.oversB) : "",
    winnerId: m.winnerId || null, result: m.result || "", liveSummary: m.liveSummary || "",
  };
}

/** My team's place in its group (or the whole league) from finished non-knockout games. */
function tablePosition(p: Played): { pos: number; pts: number } | null {
  const pool = p.all.filter((m) => !isKO(m) && isOver(m) && (!p.group || !m.group || m.group === p.group));
  const rows: Record<string, { pts: number; diff: number; played: number }> = {};
  const row = (id: string) => (rows[id] = rows[id] || { pts: 0, diff: 0, played: 0 });
  pool.forEach((m) => {
    const A = row(m.teamAId), B = row(m.teamBId);
    A.played++; B.played++;
    const w = winnerOf(m);
    if (!w) { A.pts += p.league.pointsDraw; B.pts += p.league.pointsDraw; }
    else if (w === m.teamAId) A.pts += p.league.pointsWin;
    else B.pts += p.league.pointsWin;
    A.diff += m.scoreA - m.scoreB; B.diff += m.scoreB - m.scoreA;
  });
  const mine = rows[p.teamId];
  if (!mine || !mine.played) return null;
  const order = Object.entries(rows).sort((a, b) => b[1].pts - a[1].pts || b[1].diff - a[1].diff);
  return { pos: order.findIndex(([id]) => id === p.teamId) + 1, pts: mine.pts };
}

/** W / L / N for my team in a finished match. */
function resultFor(m: Match, teamId: string): "W" | "L" | "N" {
  const w = winnerOf(m);
  if (!w) return "N";
  return w === teamId ? "W" : "L";
}
function marginLine(m: Match, teamId: string) {
  const mineA = m.teamAId === teamId;
  const a = scoreText(m, mineA ? "A" : "B"), b = scoreText(m, mineA ? "B" : "A");
  const score = a && b ? `${a} vs ${b}` : "";
  return [m.result, score].filter(Boolean).join(" · ") || "Result saved";
}

const statusChip = (s: string) =>
  s === "ongoing"   ? { label: "Live",        bg: RED_TINT,   fg: RED } :
  s === "completed" ? { label: "Finished",    bg: FILL,       fg: MUTED } :
                      { label: "Registering", bg: GREEN_TINT, fg: GREEN_DARK };

// =============================================================================
export default function MyGames() {
  const router = useRouter();
  const [tab, setTab]               = useState<Tab>("playing");
  const [uid, setUid]               = useState<string | null>(auth.currentUser?.uid ?? null);
  const [loading, setLoading]       = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [profile, setProfile]       = useState<any>(null);
  const [played, setPlayed]         = useState<Played[]>([]);
  const [hosted, setHosted]         = useState<League[]>([]);
  const [hostedMatches, setHostedMatches] = useState<Match[]>([]);
  const [openCount, setOpenCount]   = useState(0);
  const [showAll, setShowAll]       = useState(false);
  const [sheet, setSheet]           = useState(false);
  const [sport, setSport]           = useState<string>("");
  const pickedTab = useRef(false);

  const load = useCallback(async () => {
    const me = auth.currentUser?.uid ?? null;
    setUid(me);
    if (!me) { setPlayed([]); setHosted([]); setHostedMatches([]); setProfile(null); setLoading(false); return; }

    const jobs: Promise<any>[] = [];

    // Player profile (name, role, stats)
    jobs.push(getDoc(doc(db, "playerProfiles", me))
      .then((s) => setProfile(s.exists() ? s.data() : null))
      .catch((e) => console.warn("my games — profile", e)));

    // Leagues I play in: my teams → their leagues → all matches of each league
    const playedJob = (async () => {
      const ts = await getDocs(query(collection(db, "leagueTeams"), where("playerUids", "array-contains", me)));
      const byLeague = new Map<string, { teamId: string; teamName: string; group: string }>();
      ts.docs.forEach((d) => {
        const t = d.data();
        if (t.leagueId && !byLeague.has(t.leagueId))
          byLeague.set(t.leagueId, { teamId: d.id, teamName: t.name || "My team", group: t.group || "" });
      });
      const out: Played[] = [];
      await Promise.all(Array.from(byLeague.entries()).map(async ([lid, t]) => {
        try {
          const [ls, ms] = await Promise.all([
            getDoc(doc(db, "leagues", lid)),
            getDocs(query(collection(db, "leagueMatches"), where("leagueId", "==", lid))),
          ]);
          if (!ls.exists()) return;
          const all = ms.docs.map((d) => toMatch(d.id, d.data()));
          out.push({
            league: toLeague(lid, ls.data()), teamId: t.teamId, teamName: t.teamName, group: t.group, all,
            matches: all.filter((m) => m.teamAId === t.teamId || m.teamBId === t.teamId).sort((a, b) => sortKey(a).localeCompare(sortKey(b))),
          });
        } catch (e) { console.warn("my games — league", lid, e); }
      }));
      const rank: Record<string, number> = { ongoing: 0, registration_open: 1, completed: 2 };
      out.sort((a, b) => (rank[a.league.status] ?? 9) - (rank[b.league.status] ?? 9) || a.league.name.localeCompare(b.league.name));
      setPlayed(out);
      return out;
    })().catch((e) => { console.warn("my games — played", e); setPlayed([]); return [] as Played[]; });
    jobs.push(playedJob);

    // Leagues I run
    const hostedJob = getDocs(query(collection(db, "leagues"), where("organizerId", "==", me)))
      .then((s) => {
        const rank: Record<string, number> = { ongoing: 0, registration_open: 1, completed: 2 };
        const list = s.docs.map((d) => toLeague(d.id, d.data()))
          .sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || a.name.localeCompare(b.name));
        setHosted(list);
        return list;
      })
      .catch((e) => { console.warn("my games — hosted", e); setHosted([]); return [] as League[]; });
    jobs.push(hostedJob);

    // Every match I organise: league fixtures and quick matches
    jobs.push(getDocs(query(collection(db, "leagueMatches"), where("organizerId", "==", me)))
      .then((s) => setHostedMatches(s.docs.map((d) => toMatch(d.id, d.data()))))
      .catch((e) => { console.warn("my games — hosted matches", e); setHostedMatches([]); }));

    // Open leagues taking teams (for the "find a league" line)
    jobs.push(getDocs(query(collection(db, "leagues"), where("status", "==", "registration_open"), limit(30)))
      .then((s) => setOpenCount(s.docs.filter((d) => d.data().organizerId !== me).length))
      .catch(() => setOpenCount(0)));

    await Promise.all(jobs);

    // First visit: open on Hosting if I only host and don't play.
    if (!pickedTab.current) {
      pickedTab.current = true;
      const [p, h] = await Promise.all([playedJob, hostedJob]);
      if (!p.length && h.length) setTab("hosting");
    }
    setLoading(false);
  }, []);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  // Android back on My Games goes straight to the league Home tab.
  useFocusEffect(useCallback(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      router.navigate("/(playon-pro)" as any);
      return true;
    });
    return () => sub.remove();
  }, [router]));

  const onRefresh = useCallback(async () => { setRefreshing(true); await load(); setRefreshing(false); }, [load]);

  // ── derived: playing ──────────────────────────────────────────────────────
  const myMatches = useMemo(() => {
    const list: { m: Match; p: Played }[] = [];
    played.forEach((p) => p.matches.forEach((m) => list.push({ m, p })));
    return list;
  }, [played]);

  const liveNow = useMemo(() => myMatches.find((x) => isLive(x.m)) || null, [myMatches]);
  const nextUp = useMemo(() => myMatches
    .filter((x) => x.m.status === "scheduled" && (daysFromToday(x.m.date) ?? 0) >= 0)
    .sort((a, b) => sortKey(a.m).localeCompare(sortKey(b.m)))[0] || null, [myMatches]);
  const finished = useMemo(() => myMatches.filter((x) => isOver(x.m))
    .sort((a, b) => sortKey(b.m).localeCompare(sortKey(a.m))), [myMatches]);
  const form = finished.slice(0, 5).map((x) => resultFor(x.m, x.p.teamId));

  // ── derived: stats ────────────────────────────────────────────────────────
  const stats = profile?.stats || {};
  const sports: string[] = Array.isArray(profile?.sports) && profile.sports.length ? profile.sports : ["Cricket"];
  const activeSport = sport || sports[0];
  const totalMatches = Number(stats.matches || 0) || finished.length;
  const wins   = Number(stats.wins || 0)   || finished.filter((x) => resultFor(x.m, x.p.teamId) === "W").length;
  const losses = Number(stats.losses || 0) || finished.filter((x) => resultFor(x.m, x.p.teamId) === "L").length;
  const noRes  = Math.max(0, totalMatches - wins - losses);
  const winRate = totalMatches ? Math.round((wins / totalMatches) * 100) : 0;

  // ── derived: hosting ──────────────────────────────────────────────────────
  const quickMatches = useMemo(() => {
    const rank: Record<string, number> = { live: 0, scheduled: 1 };
    return hostedMatches.filter((m) => !m.leagueId)
      .sort((a, b) => (rank[a.status] ?? 2) - (rank[b.status] ?? 2) ||
        (isOver(a) ? sortKey(b).localeCompare(sortKey(a)) : sortKey(a).localeCompare(sortKey(b))));
  }, [hostedMatches]);

  const openMatch = (m: Match) => m.leagueId
    ? router.push({ pathname: "/(playon-pro)/league-manage", params: { id: m.leagueId } } as any)
    : router.push({ pathname: "/(playon-pro)/manage-match", params: { id: m.id } } as any);
  const manage = (lid: string) => router.push({ pathname: "/(playon-pro)/league-manage", params: { id: lid } } as any);

  type Todo = { key: string; dot: string; title: string; sub: string; act: string; go: () => void };
  const todos = useMemo<Todo[]>(() => {
    const out: Todo[] = [];
    const nameOf = (lid: string | null) => (lid && hosted.find((l) => l.id === lid)?.name) || "Quick match";
    hostedMatches.forEach((m) => {
      if (m.status !== "scheduled") return;
      const d = daysFromToday(m.date);
      if (d === 0) out.push({
        key: `t${m.id}`, dot: RED, title: `${stageLabel(m) || "Match"} starts today${m.startTime ? `, ${timeLabel(m.startTime)}` : ""}`,
        sub: `${m.teamAName} vs ${m.teamBName} · ${nameOf(m.leagueId)}`, act: "Start scoring", go: () => openMatch(m),
      });
      else if (d !== null && d < 0) out.push({
        key: `p${m.id}`, dot: RED, title: `${m.teamAName} vs ${m.teamBName} has no result`,
        sub: `Date passed on ${shortDate(m.date)} · ${nameOf(m.leagueId)}`, act: "Add result", go: () => openMatch(m),
      });
    });
    hosted.forEach((l) => {
      const lm = hostedMatches.filter((m) => m.leagueId === l.id);
      if (l.status === "registration_open") {
        const d = daysFromToday(l.registrationDeadline);
        if (d !== null && d >= 0 && d <= 3 && (!l.maxTeams || l.teamCount < l.maxTeams)) out.push({
          key: `r${l.id}`, dot: AMBER_DOT,
          title: d === 0 ? "Registration closes today" : `Registration closes in ${d} day${d === 1 ? "" : "s"}`,
          sub: `${l.name} · ${l.teamCount}${l.maxTeams ? ` of ${l.maxTeams}` : ""} teams`, act: "Invite teams", go: () => manage(l.id),
        });
      }
      if (l.status !== "completed" && l.status !== "registration_open" && lm.length === 0) out.push({
        key: `f${l.id}`, dot: BLUE, title: "No fixtures yet", sub: l.name, act: "Make fixtures", go: () => manage(l.id),
      });
      if (l.format === "groups_knockout" && l.status !== "completed") {
        const groupGames = lm.filter((m) => !isKO(m));
        if (groupGames.length && groupGames.every(isOver) && !lm.some(isKO)) out.push({
          key: `k${l.id}`, dot: BLUE, title: "Group stage is complete",
          sub: `${l.name} · top ${l.qualifyPerGroup} qualify`, act: "Make knockouts", go: () => manage(l.id),
        });
      }
    });
    return out.slice(0, 6);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hosted, hostedMatches]);

  const shareLeague = (l: League) =>
    Share.share({ message: `Check out ${l.name} on PlayOn${l.city ? ` · ${l.city}` : ""}` }).catch(() => {});
  const shareMatch = (m: Match, lname: string) =>
    Share.share({ message: `${m.teamAName} vs ${m.teamBName} · ${shortDate(m.date)}${m.startTime ? ` ${timeLabel(m.startTime)}` : ""}${m.venue ? ` · ${m.venue}` : ""} · ${lname}` }).catch(() => {});
  const directions = (venue: string) => {
    const q = encodeURIComponent(venue);
    Linking.openURL(Platform.OS === "ios" ? `http://maps.apple.com/?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`).catch(() => {});
  };

  const name = profile?.displayName || auth.currentUser?.displayName || "Player";
  const sub = [profile?.city || "", Array.isArray(profile?.sports) ? (profile.sports[0] || "") : ""].filter(Boolean).join(" · ");
  const firstActiveHosted = hosted.find((l) => l.status !== "completed");

  // ===========================================================================
  return (
    <SafeAreaView style={s.root} edges={["top"]}>
      <StatusBar barStyle="light-content" backgroundColor={HEAD_BG} />

      <ScrollView
        style={{ flex: 1, backgroundColor: PAGE_BG }}
        contentContainerStyle={{ paddingBottom: 110, flexGrow: 1, backgroundColor: PAGE_BG }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={MUTED} />}
      >
        {/* ── Header (scrolls away with the page) ─────────────────────────────────────────────────────── */}
        <View style={s.head}>
          <View style={s.headTop}>
            <Text style={s.title}>My Games</Text>
            <TouchableOpacity style={s.plus} onPress={() => setSheet(true)} accessibilityLabel="Host or start" hitSlop={8}>
              <Ionicons name="add" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>

          {!!uid && (
            <View style={s.me}>
              <View style={s.avatar}><Text style={s.avatarTxt}>{initials(name)}</Text></View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.meName} numberOfLines={1}>{name}</Text>
                {!!sub && <Text style={s.meSub} numberOfLines={1}>{sub}</Text>}
              </View>
            </View>
          )}

          <View style={s.nums}>
            <Num v={String(played.length)} l="Leagues" />
            <Num v={String(totalMatches)} l="Matches" />
            <Num v={totalMatches ? `${winRate}%` : "—"} l="Win rate" color={MINT} />
            <Num v={String(hosted.length)} l="Hosting" />
          </View>

          <View style={s.tabs}>
            {([["playing", "Playing"], ["hosting", "Hosting"], ["stats", "My stats"]] as [Tab, string][]).map(([k, l]) => (
              <TouchableOpacity key={k} onPress={() => setTab(k)} style={[s.tab, tab === k && s.tabOn]}>
                <Text style={[s.tabTxt, tab === k && s.tabTxtOn]}>{l}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {!uid ? (
          <Empty icon="person-circle-outline" text="Sign in to see your leagues, matches and stats." />
        ) : loading ? (
          <View style={s.loading}><ActivityIndicator color={GREEN} /></View>
        ) : tab === "playing" ? (
          // ═══════════════════════════ PLAYING ═══════════════════════════
          <>
            {liveNow && (
              <TouchableOpacity activeOpacity={0.9} style={s.band}
                onPress={() => router.push(`/(playon-pro)/match/${liveNow.m.id}` as any)}>
                <View style={s.rowC}>
                  <View style={[s.chip, { backgroundColor: RED_TINT }]}><Text style={[s.chipTxt, { color: RED }]}>LIVE</Text></View>
                  <Text style={s.kicker} numberOfLines={1}>
                    {[liveNow.p.league.name, stageLabel(liveNow.m)].filter(Boolean).join(" · ")}
                  </Text>
                </View>
                <View style={{ gap: 8, marginTop: 12 }}>
                  {(["A", "B"] as const).map((side) => {
                    const m = liveNow.m;
                    const mine = (side === "A" ? m.teamAId : m.teamBId) === liveNow.p.teamId;
                    return (
                      <View key={side} style={s.rowC}>
                        <Crest name={side === "A" ? m.teamAName : m.teamBName} url={side === "A" ? m.teamALogoUrl : m.teamBLogoUrl} size={28} />
                        <Text style={[s.teamName, !mine && { color: MUTED, fontWeight: "400" }]} numberOfLines={1}>
                          {side === "A" ? m.teamAName : m.teamBName}
                          {mine && <Text style={s.yours}>  · your team</Text>}
                        </Text>
                        <Text style={[s.score, !mine && { color: MUTED, fontWeight: "400" }]}>
                          {scoreText(m, side)} <Text style={s.overs}>{oversText(m, side)}</Text>
                        </Text>
                      </View>
                    );
                  })}
                </View>
                {!!liveNow.m.liveSummary && <Text style={s.chase}>{liveNow.m.liveSummary}</Text>}
                <Text style={s.link}>Open live score →</Text>
              </TouchableOpacity>
            )}

            {nextUp && (
              <>
                {liveNow && <Gap />}
                <View style={s.band}>
                  <Text style={s.secTitle}>Next match</Text>
                  <TouchableOpacity activeOpacity={0.85} style={[s.rowC, { marginTop: 12, gap: 14 }]}
                    onPress={() => router.push(`/(playon-pro)/league-card/${nextUp.p.league.id}` as any)}>
                    <DateBlock date={nextUp.m.date} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.rowTitle} numberOfLines={1}>{nextUp.m.teamAName} vs {nextUp.m.teamBName}</Text>
                      <Text style={s.rowSub} numberOfLines={1}>
                        {[timeLabel(nextUp.m.startTime), nextUp.m.venue].filter(Boolean).join(" · ") || "Time to be announced"}
                      </Text>
                      <Text style={s.rowFaint} numberOfLines={1}>
                        {[nextUp.p.league.name, stageLabel(nextUp.m)].filter(Boolean).join(" · ")}
                      </Text>
                    </View>
                  </TouchableOpacity>
                  <View style={s.btnRow}>
                    {!!nextUp.m.venue && (
                      <TouchableOpacity style={s.outlineBtn} onPress={() => directions(nextUp.m.venue)}>
                        <Text style={s.outlineTxt}>Directions</Text>
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity style={s.outlineBtn} onPress={() => shareMatch(nextUp.m, nextUp.p.league.name)}>
                      <Text style={s.outlineTxt}>Share</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </>
            )}

            {(liveNow || nextUp) && <Gap />}

            {played.length === 0 ? (
              <Empty icon="trophy-outline" text="You're not in a league team yet. When a host adds you by your phone number, your leagues show up here." />
            ) : (
              <View style={s.list}>
                <SecHead title="Leagues I play in" right={String(played.length)} />
                {played.map((p) => {
                  const chip = statusChip(p.league.status);
                  const pos = tablePosition(p);
                  const where = p.league.status === "registration_open"
                    ? (p.league.startDate ? `Starts ${shortDate(p.league.startDate)}` : "Registering")
                    : pos ? `${ordinal(pos.pos)}${p.group ? ` in Group ${p.group}` : ""} · ${pos.pts} pts`
                    : p.league.status === "completed" ? "Finished" : "No result yet";
                  return (
                    <TouchableOpacity key={p.league.id} style={s.row} activeOpacity={0.85}
                      onPress={() => router.push(`/(playon-pro)/league-card/${p.league.id}` as any)}>
                      <Crest name={p.league.name} url={p.league.logoUrl} size={40} tint />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.rowTitle} numberOfLines={1}>{p.league.name}</Text>
                        <Text style={s.rowSub} numberOfLines={1}>{p.teamName} · {where}</Text>
                      </View>
                      <View style={[s.chip, { backgroundColor: chip.bg }]}><Text style={[s.chipTxt, { color: chip.fg }]}>{chip.label}</Text></View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {finished.length > 0 && (
              <>
                <Gap />
                <View style={s.list}>
                  <View style={[s.secHead, { alignItems: "center" }]}>
                    <Text style={[s.secTitle, { flex: 1 }]}>Recent results</Text>
                    <View style={{ flexDirection: "row", gap: 4 }}>
                      {form.map((r, i) => <FormBox key={i} r={r} size={20} />)}
                    </View>
                  </View>
                  {(showAll ? finished : finished.slice(0, 3)).map(({ m, p }) => {
                    const r = resultFor(m, p.teamId);
                    const opp = m.teamAId === p.teamId ? m.teamBName : m.teamAName;
                    return (
                      <TouchableOpacity key={m.id} style={s.row} activeOpacity={0.85}
                        onPress={() => router.push(`/(playon-pro)/match/${m.id}` as any)}>
                        <FormBox r={r} size={24} round />
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.rowTitle} numberOfLines={1}>vs {opp}</Text>
                          <Text style={s.rowSub} numberOfLines={1}>{marginLine(m, p.teamId)}</Text>
                        </View>
                        <Text style={s.date}>{shortDate(m.date)}</Text>
                      </TouchableOpacity>
                    );
                  })}
                  {finished.length > 3 && (
                    <TouchableOpacity style={s.footLink} onPress={() => setShowAll((v) => !v)}>
                      <Text style={s.linkTxt}>{showAll ? "Show less" : `All my matches (${finished.length}) →`}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </>
            )}

            <Gap />
            <TouchableOpacity style={s.band} activeOpacity={0.85} onPress={() => router.push("/(playon-pro)" as any)}>
              <Text style={s.secTitle}>Find a league to join</Text>
              <Text style={[s.rowSub, { marginTop: 4 }]}>
                {openCount ? `${openCount} league${openCount === 1 ? " is" : "s are"} taking teams right now.` : "See leagues near you and the matches being played."}
              </Text>
              <Text style={s.link}>Browse open leagues →</Text>
            </TouchableOpacity>
          </>
        ) : tab === "hosting" ? (
          // ═══════════════════════════ HOSTING ═══════════════════════════
          <>
            <View style={[s.band, s.actions]}>
              <Action icon="trophy-outline" label="Host a league" onPress={() => router.push("/(playon-pro)/create-league" as any)} />
              <Action icon="play-circle-outline" label="Start a match" onPress={() => router.push("/(playon-pro)/host-match" as any)} />
              {firstActiveHosted && (
                <Action icon="person-add-outline" label="Add players" onPress={() => manage(firstActiveHosted.id)} />
              )}
            </View>

            {todos.length > 0 && (
              <>
                <Gap />
                <View style={s.list}>
                  <View style={[s.secHead, { alignItems: "center", gap: 8 }]}>
                    <Text style={s.secTitle}>Needs your attention</Text>
                    <View style={s.countRed}><Text style={s.countRedTxt}>{todos.length}</Text></View>
                  </View>
                  {todos.map((t) => (
                    <View key={t.key} style={s.row}>
                      <View style={[s.dot, { backgroundColor: t.dot }]} />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.rowTitle} numberOfLines={2}>{t.title}</Text>
                        <Text style={s.rowSub} numberOfLines={2}>{t.sub}</Text>
                      </View>
                      <TouchableOpacity style={s.greenBtn} onPress={t.go}><Text style={s.greenBtnTxt}>{t.act}</Text></TouchableOpacity>
                    </View>
                  ))}
                </View>
              </>
            )}

            <Gap />
            {hosted.length === 0 ? (
              <Empty icon="trophy-outline" text="You're not running a league yet. Host one and it'll show up here with its fixtures and table." />
            ) : (
              <View style={s.list}>
                <SecHead title="Leagues I run" right={String(hosted.length)} />
                {hosted.map((l) => {
                  const chip = statusChip(l.status);
                  const lm = hostedMatches.filter((m) => m.leagueId === l.id);
                  const done = lm.filter(isOver).length;
                  const reg = l.status === "registration_open";
                  const progLabel = reg ? "Teams joined" : "Matches played";
                  const num = reg ? l.teamCount : done;
                  const den = reg ? l.maxTeams : lm.length;
                  const pct = den ? Math.min(100, Math.round((num / den) * 100)) : 0;
                  const meta = [l.season, l.teamCount ? `${l.teamCount} teams` : "", l.groups ? `${l.groups} groups` : "", l.city].filter(Boolean).join(" · ");
                  return (
                    <View key={l.id} style={s.hostRow}>
                      <TouchableOpacity style={s.rowC} activeOpacity={0.85} onPress={() => manage(l.id)}>
                        <Crest name={l.name} url={l.logoUrl} size={40} tint />
                        <View style={{ flex: 1, minWidth: 0, marginLeft: 12 }}>
                          <Text style={s.rowTitle} numberOfLines={1}>{l.name}</Text>
                          {!!meta && <Text style={s.rowSub} numberOfLines={1}>{meta}</Text>}
                        </View>
                        <View style={[s.chip, { backgroundColor: chip.bg }]}><Text style={[s.chipTxt, { color: chip.fg }]}>{chip.label}</Text></View>
                      </TouchableOpacity>
                      {den > 0 && (
                        <>
                          <View style={s.progHead}>
                            <Text style={s.progTxt}>{progLabel}</Text>
                            <Text style={s.progTxt}>{num} of {den}</Text>
                          </View>
                          <View style={s.track}><View style={[s.fill, { width: `${pct}%` }]} /></View>
                        </>
                      )}
                      <View style={s.linkRow}>
                        <TouchableOpacity onPress={() => manage(l.id)} hitSlop={8}><Text style={s.linkTxt}>Manage</Text></TouchableOpacity>
                        <TouchableOpacity onPress={() => router.push({ pathname: `/(playon-pro)/league-card/${l.id}`, params: { tab: "fixtures" } } as any)} hitSlop={8}><Text style={s.linkTxt}>Fixtures</Text></TouchableOpacity>
                        <TouchableOpacity onPress={() => router.push({ pathname: `/(playon-pro)/league-card/${l.id}`, params: { tab: "table" } } as any)} hitSlop={8}><Text style={s.linkTxt}>Table</Text></TouchableOpacity>
                        <TouchableOpacity onPress={() => shareLeague(l)} hitSlop={8}><Text style={[s.linkTxt, { color: MUTED }]}>Share</Text></TouchableOpacity>
                      </View>
                    </View>
                  );
                })}
              </View>
            )}

            {quickMatches.length > 0 && (
              <>
                <Gap />
                <View style={s.list}>
                  <SecHead title="Matches I posted" right={`Quick matches · ${quickMatches.length}`} />
                  {quickMatches.map((m) => {
                    const live = isLive(m), over = isOver(m);
                    const subLine = live
                      ? `Live · ${[scoreText(m, "A"), scoreText(m, "B")].filter(Boolean).join(" vs ") || "scoring now"}`
                      : over
                      ? `${shortDate(m.date)} · ${m.result || "Finished"}`
                      : `${daysFromToday(m.date) === 0 ? "Today" : daysFromToday(m.date) === 1 ? "Tomorrow" : shortDate(m.date)}${m.startTime ? ` · ${timeLabel(m.startTime)}` : ""}${m.venue ? ` · ${m.venue}` : ""}`;
                    const act = live ? "Continue scoring" : over ? "View result" : "Start scoring";
                    const color = live ? RED : over ? MUTED : GREEN;
                    return (
                      <TouchableOpacity key={m.id} style={s.row} activeOpacity={0.85} onPress={() => openMatch(m)}>
                        <View style={{ flex: 1, minWidth: 0 }}>
                          <Text style={s.rowTitle} numberOfLines={1}>{m.teamAName} vs {m.teamBName}</Text>
                          <Text style={s.rowSub} numberOfLines={1}>{subLine}</Text>
                        </View>
                        <Text style={[s.actTxt, { color }]}>{act}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
          </>
        ) : (
          // ═══════════════════════════ MY STATS ══════════════════════════
          <>
            {sports.length > 1 && (
              <View style={[s.band, { flexDirection: "row", gap: 8, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: LINE }]}>
                {sports.map((sp) => (
                  <TouchableOpacity key={sp} onPress={() => setSport(sp)} style={[s.pill, activeSport === sp && s.pillOn]}>
                    <Text style={[s.pillTxt, activeSport === sp && s.pillTxtOn]}>{sp}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {!profile && (
              <TouchableOpacity style={[s.band, { borderBottomWidth: 1, borderBottomColor: LINE }]} onPress={() => router.push("/(playon-pro)/profile" as any)}>
                <Text style={s.secTitle}>Make your player profile</Text>
                <Text style={[s.rowSub, { marginTop: 4 }]}>Your runs, wickets and wins get saved to it after every scored match.</Text>
                <Text style={s.link}>Create profile →</Text>
              </TouchableOpacity>
            )}

            <View style={s.band}>
              <Text style={[s.secTitle, { marginBottom: 14 }]}>Overall</Text>
              <View style={s.grid4}>
                <Tile v={totalMatches} l="Matches" />
                <Tile v={wins} l="Won" color={GREEN} />
                <Tile v={losses} l="Lost" color={RED} />
                <Tile v={noRes} l="No result" />
              </View>
              {totalMatches > 0 && (
                <>
                  <View style={s.split}>
                    <View style={{ flex: wins, backgroundColor: GREEN }} />
                    <View style={{ flex: losses, backgroundColor: RED }} />
                    <View style={{ flex: noRes, backgroundColor: "#C9CDD3" }} />
                  </View>
                  <Text style={[s.rowSub, { marginTop: 8 }]}>
                    {winRate}% win rate{played.length ? ` across ${played.length} league${played.length === 1 ? "" : "s"}` : ""}
                  </Text>
                </>
              )}
            </View>

            <Gap />
            {String(activeSport).toLowerCase() === "football" ? (
              <View style={s.band}>
                <Text style={[s.secTitle, { marginBottom: 14 }]}>Attack</Text>
                <View style={s.grid4}>
                  <Tile v={Number(stats.goals || 0)} l="Goals" />
                  <Tile v={Number(stats.assists || 0)} l="Assists" />
                  <Tile v={totalMatches ? (Number(stats.goals || 0) / totalMatches).toFixed(2) : "—"} l="Goals / game" />
                  <Tile v={totalMatches ? (Number(stats.assists || 0) / totalMatches).toFixed(2) : "—"} l="Assists / game" />
                </View>
              </View>
            ) : (
              <>
                <View style={s.band}>
                  <Text style={[s.secTitle, { marginBottom: 14 }]}>Batting</Text>
                  <View style={s.grid4}>
                    <Tile v={Number(stats.runs || 0)} l="Runs" />
                    <Tile v={totalMatches ? (Number(stats.runs || 0) / totalMatches).toFixed(1) : "—"} l="Avg / match" />
                    <Tile v={Number(stats.fifties || 0)} l="Fifties" />
                    <Tile v={Number(stats.hundreds || 0)} l="Hundreds" />
                  </View>
                </View>
                <Gap />
                <View style={s.band}>
                  <Text style={[s.secTitle, { marginBottom: 14 }]}>Bowling</Text>
                  <View style={s.grid4}>
                    <Tile v={Number(stats.wickets || 0)} l="Wickets" />
                    <Tile v={totalMatches ? (Number(stats.wickets || 0) / totalMatches).toFixed(2) : "—"} l="Wkts / match" />
                    <View style={{ flex: 1 }} /><View style={{ flex: 1 }} />
                  </View>
                </View>
              </>
            )}

            {played.some((p) => p.matches.some(isOver)) && (
              <>
                <Gap />
                <View style={s.list}>
                  <SecHead title="By league" />
                  <View style={[s.tRow, { paddingVertical: 8 }]}>
                    <Text style={[s.tHead, { flex: 1 }]}>League</Text>
                    <Text style={[s.tHead, s.tNum]}>M</Text>
                    <Text style={[s.tHead, s.tNum]}>W</Text>
                    <Text style={[s.tHead, s.tNum]}>L</Text>
                    <Text style={[s.tHead, s.tNum]}>Pts</Text>
                  </View>
                  {played.map((p) => {
                    const over = p.matches.filter(isOver);
                    if (!over.length) return null;
                    const w = over.filter((m) => resultFor(m, p.teamId) === "W").length;
                    const l = over.filter((m) => resultFor(m, p.teamId) === "L").length;
                    const pts = tablePosition(p)?.pts ?? 0;
                    return (
                      <TouchableOpacity key={p.league.id} style={s.tRow} onPress={() => router.push(`/(playon-pro)/league-card/${p.league.id}` as any)}>
                        <Text style={[s.tCell, { flex: 1 }]} numberOfLines={1}>{p.league.name}</Text>
                        <Text style={[s.tCell, s.tNum]}>{over.length}</Text>
                        <Text style={[s.tCell, s.tNum, { color: GREEN }]}>{w}</Text>
                        <Text style={[s.tCell, s.tNum, { color: RED }]}>{l}</Text>
                        <Text style={[s.tCell, s.tNum, { fontWeight: "600" }]}>{pts}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>

      {/* ── + sheet ─────────────────────────────────────────────────────── */}
      <Modal visible={sheet} transparent animationType="fade" onRequestClose={() => setSheet(false)}>
        <Pressable style={s.scrim} onPress={() => setSheet(false)}>
          <Pressable style={s.sheet} onPress={() => {}}>
            <Text style={s.sheetTitle}>Host or start</Text>
            <SheetRow icon="trophy-outline" title="Host a league" sub="Teams, fixtures, live scoring and the points table"
              onPress={() => { setSheet(false); router.push("/(playon-pro)/create-league" as any); }} />
            <SheetRow icon="play-circle-outline" title="Start a match" sub="A one-off match with live scoring"
              onPress={() => { setSheet(false); router.push("/(playon-pro)/host-match" as any); }} />
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}

// ── small pieces ─────────────────────────────────────────────────────────────
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const Gap = () => <View style={{ height: 8 }} />;

function Num({ v, l, color }: { v: string; l: string; color?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={[s.numV, color ? { color } : null]}>{v}</Text>
      <Text style={s.numL}>{l}</Text>
    </View>
  );
}
function SecHead({ title, right }: { title: string; right?: string }) {
  return (
    <View style={s.secHead}>
      <Text style={[s.secTitle, { flex: 1 }]}>{title}</Text>
      {!!right && <Text style={s.secRight}>{right}</Text>}
    </View>
  );
}
function Crest({ name, url, size, tint }: { name: string; url: string | null; size: number; tint?: boolean }) {
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (url) return <Image source={{ uri: cldThumb(url, size * 3) }} style={[box, { backgroundColor: FILL }]} />;
  return (
    <View style={[box, { backgroundColor: tint ? GREEN_TINT : "#E7EAEE", alignItems: "center", justifyContent: "center" }]}>
      <Text style={{ fontSize: size > 32 ? 13 : 11, fontWeight: "600", color: tint ? GREEN_DARK : "#4B5563" }}>{initials(name)}</Text>
    </View>
  );
}
function FormBox({ r, size, round }: { r: "W" | "L" | "N"; size: number; round?: boolean }) {
  const bg = r === "W" ? GREEN : r === "L" ? RED : FAINT;
  return (
    <View style={{ width: size, height: size, borderRadius: round ? size / 2 : 4, backgroundColor: bg, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#fff", fontSize: 11, fontWeight: "700" }}>{r}</Text>
    </View>
  );
}
function DateBlock({ date }: { date: string }) {
  const d = parseDate(date);
  return (
    <View style={s.dateBlock}>
      <Text style={s.dateDay}>{d ? DAYS[d.getDay()] : "TBA"}</Text>
      <Text style={s.dateNum}>{d ? d.getDate() : "—"}</Text>
      <Text style={s.dateDay}>{d ? MON[d.getMonth()] : ""}</Text>
    </View>
  );
}
function Tile({ v, l, color }: { v: number | string; l: string; color?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={[s.tileV, color ? { color } : null]}>{v}</Text>
      <Text style={s.tileL}>{l}</Text>
    </View>
  );
}
function Action({ icon, label, onPress }: { icon: any; label: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={s.action} onPress={onPress} activeOpacity={0.85}>
      <Ionicons name={icon} size={22} color={GREEN} />
      <Text style={s.actionTxt}>{label}</Text>
    </TouchableOpacity>
  );
}
function Empty({ icon, text }: { icon: any; text: string }) {
  return (
    <View style={s.empty}>
      <Ionicons name={icon} size={28} color={FAINT} />
      <Text style={s.emptyTxt}>{text}</Text>
    </View>
  );
}
function SheetRow({ icon, title, sub, onPress }: { icon: any; title: string; sub: string; onPress: () => void }) {
  return (
    <TouchableOpacity style={s.sheetRow} onPress={onPress} activeOpacity={0.85}>
      <View style={s.sheetIcon}><Ionicons name={icon} size={20} color={GREEN} /></View>
      <View style={{ flex: 1 }}>
        <Text style={s.rowTitle}>{title}</Text>
        <Text style={s.rowSub}>{sub}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={FAINT} />
    </TouchableOpacity>
  );
}

// ── styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: HEAD_BG },

  head: { backgroundColor: HEAD_BG, paddingHorizontal: 20, paddingTop: 12 },
  headTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  title: { fontSize: 22, fontWeight: "600", color: "#FFFFFF", letterSpacing: -0.3 },
  plus: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: "#1A1F24",
    borderWidth: 1, borderColor: "#2A3138", alignItems: "center", justifyContent: "center",
  },
  me: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 16 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: TAB_LINE, alignItems: "center", justifyContent: "center" },
  avatarTxt: { color: HEAD_BG, fontWeight: "600", fontSize: 15 },
  meName: { color: "#FFFFFF", fontSize: 15, fontWeight: "500" },
  meSub: { color: HEAD_FAINT, fontSize: 12.5, marginTop: 1 },
  nums: { flexDirection: "row", marginTop: 16, paddingVertical: 12, borderTopWidth: 1, borderTopColor: HEAD_LINE },
  numV: { color: "#FFFFFF", fontSize: 19, fontWeight: "500" },
  numL: { color: HEAD_FAINT, fontSize: 11.5, marginTop: 1 },
  tabs: { flexDirection: "row", gap: 26 },
  tab: { paddingVertical: 11, borderBottomWidth: 3, borderBottomColor: "transparent" },
  tabOn: { borderBottomColor: TAB_LINE },
  tabTxt: { color: HEAD_FAINT, fontSize: 14, fontWeight: "500" },
  tabTxtOn: { color: "#FFFFFF", fontWeight: "600" },

  loading: { paddingVertical: 40, alignItems: "center", backgroundColor: PAGE_BG },

  band: { backgroundColor: CARD, paddingHorizontal: 20, paddingVertical: 16 },
  list: { backgroundColor: CARD, paddingTop: 16 },
  secHead: { flexDirection: "row", alignItems: "baseline", paddingHorizontal: 20, paddingBottom: 8 },
  secTitle: { fontSize: 15, fontWeight: "600", color: INK },
  secRight: { fontSize: 12.5, color: MUTED },

  rowC: { flexDirection: "row", alignItems: "center", gap: 8 },
  row: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: LINE,
  },
  rowTitle: { fontSize: 14.5, fontWeight: "500", color: INK },
  rowSub: { fontSize: 12.5, color: MUTED, marginTop: 2 },
  rowFaint: { fontSize: 12, color: FAINT, marginTop: 2 },
  date: { fontSize: 12, color: FAINT },

  kicker: { fontSize: 12.5, color: MUTED, flex: 1 },
  chip: { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 3 },
  chipTxt: { fontSize: 11, fontWeight: "700" },
  teamName: { flex: 1, fontSize: 15, fontWeight: "600", color: INK, marginLeft: 2 },
  yours: { fontSize: 11, color: GREEN, fontWeight: "600" },
  score: { fontSize: 15, fontWeight: "600", color: INK },
  overs: { fontSize: 12, color: MUTED, fontWeight: "400" },
  chase: { fontSize: 12.5, color: AMBER, marginTop: 10 },
  link: { fontSize: 13.5, fontWeight: "600", color: GREEN, marginTop: 12 },
  linkTxt: { fontSize: 13, fontWeight: "600", color: GREEN },
  footLink: { paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: LINE },

  dateBlock: { width: 52, alignItems: "center", borderRightWidth: 1, borderRightColor: LINE, paddingRight: 12 },
  dateDay: { fontSize: 11, color: MUTED },
  dateNum: { fontSize: 22, fontWeight: "600", color: INK },
  btnRow: { flexDirection: "row", gap: 10, marginTop: 14 },
  outlineBtn: { flex: 1, alignItems: "center", paddingVertical: 10, borderWidth: 1, borderColor: BORDER, borderRadius: 10 },
  outlineTxt: { fontSize: 13, fontWeight: "600", color: INK },

  actions: { flexDirection: "row", gap: 10, borderBottomWidth: 1, borderBottomColor: LINE },
  action: {
    flex: 1, alignItems: "center", gap: 6, paddingVertical: 12,
    borderWidth: 1, borderColor: BORDER, borderRadius: 12,
  },
  actionTxt: { fontSize: 12.5, fontWeight: "600", color: INK },
  countRed: { backgroundColor: RED_TINT, borderRadius: 9, paddingHorizontal: 7, paddingVertical: 1 },
  countRedTxt: { fontSize: 11, fontWeight: "700", color: RED },
  dot: { width: 8, height: 8, borderRadius: 4 },
  greenBtn: { backgroundColor: GREEN_TINT, borderRadius: 8, paddingHorizontal: 11, paddingVertical: 7 },
  greenBtnTxt: { fontSize: 12.5, fontWeight: "600", color: GREEN_DARK },

  hostRow: { paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: 1, borderTopColor: LINE },
  progHead: { flexDirection: "row", justifyContent: "space-between", marginTop: 12 },
  progTxt: { fontSize: 12, color: MUTED },
  track: { height: 6, borderRadius: 3, backgroundColor: LINE, marginTop: 6, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: GREEN },
  linkRow: { flexDirection: "row", gap: 18, marginTop: 12 },
  actTxt: { fontSize: 12.5, fontWeight: "600" },

  pill: { height: 34, paddingHorizontal: 14, borderRadius: 17, borderWidth: 1, borderColor: BORDER, justifyContent: "center" },
  pillOn: { backgroundColor: HEAD_BG, borderColor: HEAD_BG },
  pillTxt: { fontSize: 13, fontWeight: "500", color: INK },
  pillTxtOn: { color: "#FFFFFF", fontWeight: "600" },
  grid4: { flexDirection: "row", gap: 8 },
  tileV: { fontSize: 22, fontWeight: "500", color: INK },
  tileL: { fontSize: 12, color: MUTED, marginTop: 1 },
  split: { flexDirection: "row", height: 8, borderRadius: 4, overflow: "hidden", marginTop: 14, backgroundColor: LINE },

  tRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 11, borderTopWidth: 1, borderTopColor: LINE, gap: 8 },
  tHead: { fontSize: 11.5, color: MUTED },
  tCell: { fontSize: 13.5, color: INK },
  tNum: { width: 32, textAlign: "right" },

  empty: {
    alignItems: "center", gap: 9, backgroundColor: CARD,
    paddingHorizontal: 28, paddingVertical: 28,
  },
  emptyTxt: { fontSize: 13, color: MUTED, textAlign: "center", lineHeight: 19 },

  scrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
  sheet: { backgroundColor: CARD, borderTopLeftRadius: 18, borderTopRightRadius: 18, paddingBottom: 30, paddingTop: 18 },
  sheetTitle: { fontSize: 16, fontWeight: "600", color: INK, paddingHorizontal: 20, marginBottom: 6 },
  sheetRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 14 },
  sheetIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: GREEN_TINT, alignItems: "center", justifyContent: "center" },
});
