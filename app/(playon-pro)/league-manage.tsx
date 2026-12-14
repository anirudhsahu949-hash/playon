import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  View, Text, TextInput, Image, StyleSheet, ScrollView, TouchableOpacity,
  SafeAreaView, StatusBar, Platform, ActivityIndicator, Alert,
  Modal, KeyboardAvoidingView, Share,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import * as Sharing from "expo-sharing";
import ViewShot from "react-native-view-shot";
import { db, auth } from "../../firebaseConfig";
import {
  doc, onSnapshot, collection, query, where, getDocs, limit,
} from "firebase/firestore";
import { getIdToken } from "firebase/auth";
import { pickPhotos, uploadPhoto, cldThumb } from "../../utils/cloudinary";
import DateTimePicker from "../../components/WebSafeDatePicker";

// =============================================================================
// 🎛  LEAGUE CONSOLE  —  app/(playon-pro)/league-manage.tsx
//
// The organiser runs the whole league from here. Tabs:
//
//    Home      next step, today's matches, to-dos, setup checklist, status
//    Teams     teams and their players (linked to player profiles)
//    Groups    split the teams (Groups + Knockout leagues only)
//    Fixtures  make the schedule, edit any match, knockout rounds + bracket
//    Live      score live matches, quick result for matches scored on paper
//    Table     points table, penalty / bonus points, share as image
//
// Server calls (razorpay-backend/server.js):
//   /add-team /update-team /delete-team /set-team-groups /update-league
//   /delete-league /add-match /add-matches /update-match /delete-match
//   /shift-matches
// =============================================================================

const SERVER_URL = "https://bookora-backend-95u4.onrender.com";
const SEARCH_LIMIT = 6;

// ── Theme (same as the match screen, league page and My Games) ──────────────
const HEADER     = "#101418";
const HEADER_2   = "#1A1F24";
const HEADER_LN  = "#2A3138";
const HEAD_MUTED = "#9AA3AD";
const TAB_LINE   = "#2FD36A";

const PAGE_BG   = "#F2F3F5";
const CARD      = "#FFFFFF";
const INK       = "#15171C";
const SECONDARY = "#374151";
const MUTED     = "#6B7280";
const FAINT     = "#9AA0AA";
const LINE      = "#EDEEF1";
const BORDER    = "#DCDFE4";
const FILL      = "#F7F8FA";

const GREEN      = "#16A34A";
const GREEN_DARK = "#15803D";
const GREEN_TINT = "#E8F6ED";
const LIVE_RED   = "#E5102E";
const RED_TINT   = "#FDECEE";
const AMBER      = "#B45309";
const AMBER_TINT = "#FFF7E8";
const BLUE       = "#2563EB";

const TEAM_COLORS = ["#2563EB", "#D97706", "#9333EA", "#DC2626", "#0891B2", "#65A30D", "#DB2777", "#475569"];
const GROUP_LETTERS = ["A", "B", "C", "D", "E", "F"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^\d{1,2}:\d{2}$/;

const FORMAT_LABEL: Record<string, string> = {
  round_robin: "Round robin",
  knockout: "Knockout",
  groups_knockout: "Groups + knockout",
};

type TabKey = "home" | "teams" | "groups" | "fixtures" | "live" | "table";

// ── Helpers ──────────────────────────────────────────────────────────────────
async function getAuthToken(): Promise<string | null> {
  try {
    const u = auth.currentUser;
    return u ? await getIdToken(u) : null;
  } catch { return null; }
}

function shortCode(name: string) {
  const w = (name || "").trim().split(/\s+/).filter(Boolean);
  if (w.length >= 2) return w.slice(0, 2).map((x) => x[0]).join("").toUpperCase();
  return (w[0] || "?").slice(0, 2).toUpperCase();
}

function teamColor(name: string) {
  let h = 0;
  for (let i = 0; i < (name || "").length; i++) h = (h * 31 + name.charCodeAt(i)) % 997;
  return TEAM_COLORS[h % TEAM_COLORS.length];
}

function TeamCrest({ name, url, size }: { name: string; url?: string | null; size: number }) {
  if (url) {
    return (
      <Image
        source={{ uri: cldThumb(url, 160) }}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: FILL }}
      />
    );
  }
  return (
    <View style={{
      width: size, height: size, borderRadius: size / 2,
      backgroundColor: teamColor(name), alignItems: "center", justifyContent: "center",
    }}>
      <Text style={{ fontSize: Math.max(9, size * 0.34), fontWeight: "600", color: "#FFFFFF" }}>
        {shortCode(name)}
      </Text>
    </View>
  );
}

const pad2 = (n: number) => String(n).padStart(2, "0");
/** Today on this phone, as YYYY-MM-DD (never UTC). */
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function toDate(s: string): Date | null {
  if (!DATE_RE.test(s || "")) return null;
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d, 12, 0, 0);
}
function fromDate(d: Date) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
/** YYYY-MM-DD, n days after the given one. */
function addDays(dateStr: string, days: number): string {
  const d = toDate(dateStr);
  if (!d) return "";
  d.setDate(d.getDate() + days);
  return fromDate(d);
}
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function niceDate(s: string, withDay = true) {
  const d = toDate(s);
  if (!d) return s || "No date";
  return `${withDay ? DAYS[d.getDay()] + ", " : ""}${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
function dayLabel(s: string) {
  if (!s) return "No date yet";
  const t = todayStr();
  if (s === t) return `Today · ${niceDate(s)}`;
  if (s === addDays(t, 1)) return `Tomorrow · ${niceDate(s)}`;
  if (s === addDays(t, -1)) return `Yesterday · ${niceDate(s)}`;
  return niceDate(s);
}
/** "16:00" → "4:00 PM" */
function niceTime(t: string) {
  if (!TIME_RE.test(t || "")) return t || "";
  const [h, m] = t.split(":").map(Number);
  return `${((h + 11) % 12) + 1}:${pad2(m)} ${h < 12 ? "AM" : "PM"}`;
}
function addMinutes(t: string, mins: number) {
  if (!TIME_RE.test(t || "")) return t;
  const [h, m] = t.split(":").map(Number);
  const total = (h * 60 + m + mins) % (24 * 60);
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}

/** Round robin pairs for a list of ids. */
function roundRobin<T>(items: T[]): [T, T][] {
  const out: [T, T][] = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) out.push([items[i], items[j]]);
  }
  return out;
}

// ── Server calls ─────────────────────────────────────────────────────────────
async function api(path: string, body: any): Promise<any> {
  const token = await getAuthToken();
  if (!token) throw new Error("Session expired. Please log in again.");
  const res = await fetch(`${SERVER_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  let data: any = {};
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok || data.success === false || data.error) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

const isDone = (m: any) => m.status === "completed" || m.status === "finished";
const isOver = (m: any) => isDone(m) || m.status === "abandoned";
const sortKey = (m: any) => `${m.date || "9999"}${m.startTime || "99:99"}`;

// ── Points table ─────────────────────────────────────────────────────────────
// Win/draw points come from the league (default 2 / 1). NRR uses balls when
// the scorer saved them, else the run difference. pointsAdjust on the team
// (penalty or bonus) is added at the end.
type Row = {
  id: string; name: string; logoUrl: string | null; group: string;
  p: number; w: number; l: number; d: number; nr: number; pts: number; nrr: number;
  rf: number; bf: number; ra: number; ba: number; adj: number; adjNote: string;
};
function computeTable(teams: any[], matches: any[], league: any): Row[] {
  const pw = Number(league?.pointsWin ?? 2), pd = Number(league?.pointsDraw ?? 1);
  const map: Record<string, Row> = {};
  teams.forEach((t) => {
    map[t.id] = { id: t.id, name: t.name, logoUrl: t.logoUrl, group: t.group || "",
      p: 0, w: 0, l: 0, d: 0, nr: 0, pts: 0, nrr: 0, rf: 0, bf: 0, ra: 0, ba: 0,
      adj: Number(t.pointsAdjust || 0), adjNote: t.pointsAdjustNote || "" };
  });
  matches.forEach((m) => {
    if (m.stage === "knockout" || m.stage === "extra") return;
    const A = map[m.teamAId], B = map[m.teamBId];
    if (!A || !B) return;
    if (m.status === "abandoned") {
      A.p++; B.p++; A.nr++; B.nr++; A.pts += pd; B.pts += pd; return;
    }
    if (!isDone(m)) return;
    A.p++; B.p++;
    const sA = Number(m.scoreA || 0), sB = Number(m.scoreB || 0);
    const winner = m.winnerId || (sA > sB ? m.teamAId : sB > sA ? m.teamBId : null);
    if (winner === m.teamAId) { A.w++; B.l++; A.pts += pw; }
    else if (winner === m.teamBId) { B.w++; A.l++; B.pts += pw; }
    else { A.d++; B.d++; A.pts += pd; B.pts += pd; }
    const bA = Number(m.ballsA || 0), bB = Number(m.ballsB || 0);
    if (bA > 0 && bB > 0) {
      A.rf += sA; A.bf += bA; A.ra += sB; A.ba += bB;
      B.rf += sB; B.bf += bB; B.ra += sA; B.ba += bA;
    } else { A.nrr += sA - sB; B.nrr += sB - sA; }
  });
  return Object.values(map).map((r) => ({
    ...r,
    pts: r.pts + r.adj,
    nrr: r.bf > 0 && r.ba > 0 ? (r.rf * 6) / r.bf - (r.ra * 6) / r.ba : r.nrr,
  })).sort((a, b) => b.pts - a.pts || b.nrr - a.nrr || b.w - a.w || a.name.localeCompare(b.name));
}

// ── Knockout ─────────────────────────────────────────────────────────────────
function roundName(teamsInRound: number, round: number) {
  if (teamsInRound <= 2) return "Final";
  if (teamsInRound <= 4) return "Semi-final";
  if (teamsInRound <= 8) return "Quarter-final";
  return `Round ${round}`;
}

/** Pairs a list in order; an odd team out gets a bye to the next round. */
function pairUp(ids: string[]): { pairs: [string, string][]; bye: string | null } {
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < ids.length; i += 2) pairs.push([ids[i], ids[i + 1]]);
  return { pairs, bye: ids.length % 2 ? ids[ids.length - 1] : null };
}

/**
 * Where the knockout stands. Round 1 starts with `entrants`. Each later round
 * is the winners of the one before plus any team that had a bye.
 */
function knockoutState(entrants: string[], matches: any[]) {
  const ko = matches.filter((m) => m.stage === "knockout");
  const rounds = Array.from(new Set(ko.map((m) => Number(m.round || 1)))).sort((a, b) => a - b);
  let field = entrants;
  let undecided: any[] = [];
  for (const r of rounds) {
    const ms = ko.filter((m) => Number(m.round || 1) === r);
    const playing = new Set(ms.flatMap((m) => [m.teamAId, m.teamBId]));
    const byes = field.filter((id) => !playing.has(id));
    undecided = ms.filter((m) => !(isDone(m) && m.winnerId));
    if (undecided.length) return { lastRound: r, field, nextField: null as string[] | null, undecided, champion: null as string | null };
    // keep the bracket order: winners in match order, byes after
    field = [...ms.sort((a, b) => Number(a.slot ?? 0) - Number(b.slot ?? 0)).map((m) => m.winnerId), ...byes];
  }
  const lastRound = rounds.length ? rounds[rounds.length - 1] : 0;
  const champion = lastRound && field.length === 1 ? field[0] : null;
  return { lastRound, field, nextField: champion ? null : field, undecided, champion };
}

/** Everything the Home and Fixtures tabs need to know about the schedule. */
function usePlan(league: any, teams: any[], matches: any[], hasGroups: boolean, groupNames: string[]) {
  return useMemo(() => {
    const format = String(league?.format || "round_robin");
    const isKO = format === "knockout";
    const groupMatches = matches.filter((m) => m.stage !== "knockout" && m.stage !== "extra");
    const existing = new Set(groupMatches.map((m) => [m.teamAId, m.teamBId].sort().join("|")));
    const pairs: { a: any; b: any; group: string }[] = [];
    if (!isKO) {
      if (hasGroups) {
        groupNames.forEach((g) => {
          roundRobin(teams.filter((t) => t.group === g)).forEach(([a, b]) => pairs.push({ a, b, group: g }));
        });
      } else {
        roundRobin(teams).forEach(([a, b]) => pairs.push({ a, b, group: "" }));
      }
    }
    const plannedPairs = pairs.filter((p) => !existing.has([p.a.id, p.b.id].sort().join("|")));
    const ungrouped = hasGroups ? teams.filter((t) => !t.group).length : 0;

    // Who enters the knockout: every team, or the top of each group
    let koEntrants: string[] = [];
    if (isKO) koEntrants = teams.map((t) => t.id);
    else if (hasGroups) {
      const q = Math.max(1, Math.min(4, Number(league?.qualifyPerGroup || 2)));
      const table = computeTable(teams, groupMatches, league);
      const byRank: string[][] = [];
      groupNames.forEach((g) => {
        table.filter((r) => r.group === g).slice(0, q).forEach((r, i) => {
          (byRank[i] = byRank[i] || []).push(r.id);
        });
      });
      // 1st of each group meets a runner-up of another group: A1–B2, B1–A2 …
      if (byRank.length >= 2) {
        const first = byRank[0], second = byRank[1];
        const order: string[] = [];
        first.forEach((id, i) => { order.push(id, second[(i + 1) % second.length]); });
        byRank.slice(2).forEach((rank) => order.push(...rank));
        koEntrants = order.filter(Boolean);
      } else koEntrants = byRank[0] || [];
    }

    const groupStageDone = hasGroups && groupMatches.length > 0 && plannedPairs.length === 0
      && groupMatches.every(isOver);
    const ko = knockoutState(koEntrants, matches);
    const canMakeKO = (isKO && teams.length >= 2) || (hasGroups && groupStageDone && koEntrants.length >= 2);
    const nextKO = canMakeKO && !ko.champion && ko.undecided.length === 0 && ko.nextField && ko.nextField.length >= 2
      ? pairUp(ko.nextField) : null;
    const nextRound = ko.lastRound + 1;
    const nextLabel = nextKO ? roundName(nextKO.pairs.length * 2 + (nextKO.bye ? 1 : 0), nextRound) : "";
    const tiedKO = matches.filter((m) => m.stage === "knockout" && isDone(m) && !m.winnerId);
    return { isKO, groupMatches, plannedPairs, ungrouped, koEntrants, groupStageDone, ko, canMakeKO, nextKO, nextRound, nextLabel, tiedKO };
  }, [league, teams, matches, hasGroups, groupNames]);
}

// ── Player search (name prefix) ──────────────────────────────────
type Suggestion = { uid: string; displayName: string; city: string; sport: string };
type SquadPlayer = { name: string; uid?: string };

async function prefixQuery(field: string, term: string): Promise<any[]> {
  if (!term) return [];
  const end = term.slice(0, -1) + String.fromCharCode(term.charCodeAt(term.length - 1) + 1);
  const snap = await getDocs(query(
    collection(db, "playerProfiles"),
    where(field, ">=", term), where(field, "<", end), limit(SEARCH_LIMIT)
  ));
  return snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
}

async function searchProfiles(raw: string): Promise<Suggestion[]> {
  const term = raw.trim().toLowerCase().replace(/^@/, "");
  if (term.length < 2) return [];
  const byName = await prefixQuery("displayNameLower", term);
  const seen = new Set<string>();
  const merged: Suggestion[] = [];
  for (const p of byName) {
    if (seen.has(p.uid) || p.isPublic === false || p.claimedBy) continue;
    seen.add(p.uid);
    merged.push({
      uid: p.uid,
      displayName: p.displayName || "Unknown",
      city: p.city || "",
      sport: Array.isArray(p.sports) ? (p.sports[0] || "") : (p.sport || ""),
    });
    if (merged.length >= SEARCH_LIMIT) break;
  }
  return merged;
}

// ── Page shell: the dark header and tabs scroll with the content ────────────
const ShellCtx = createContext<{ header: React.ReactNode; tabs: React.ReactNode }>({ header: null, tabs: null });

function Page({ children, scrollRef }: { children: React.ReactNode; scrollRef?: React.RefObject<ScrollView> }) {
  const { header, tabs } = useContext(ShellCtx);
  return (
    <ScrollView
      ref={scrollRef}
      style={{ flex: 1, backgroundColor: PAGE_BG }}
      stickyHeaderIndices={[1]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      automaticallyAdjustKeyboardInsets
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingBottom: 48 }}
    >
      {header}
      {tabs}
      {children}
    </ScrollView>
  );
}

// =============================================================================
// SCREEN
// =============================================================================
export default function LeagueManage() {
  const { id, tab: tabParam } = useLocalSearchParams<{ id: string; tab?: string }>();
  const router = useRouter();

  const [league, setLeague]   = useState<any>(null);
  const [teams, setTeams]     = useState<any[]>([]);
  const [matches, setMatches] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab]         = useState<TabKey>(
    (["home", "teams", "groups", "fixtures", "live", "table"].includes(String(tabParam)) ? tabParam : "home") as TabKey
  );
  // A match another tab asked to open (e.g. Home → "Set ground")
  const [focusMatch, setFocusMatch] = useState<string | null>(null);
  const [openTeamForm, setOpenTeamForm] = useState(0);
  const [openAddMatch, setOpenAddMatch] = useState(0);

  // ── Live data ─────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!id) return;
    let l = false, t = false, m = false;
    const check = () => { if (l && t && m) setLoading(false); };

    const unsubL = onSnapshot(doc(db, "leagues", id),
      (snap) => { if (snap.exists()) setLeague({ id: snap.id, ...snap.data() }); l = true; check(); },
      (e) => { console.error("league listener", e); l = true; check(); });

    const unsubT = onSnapshot(query(collection(db, "leagueTeams"), where("leagueId", "==", id)),
      (snap) => {
        setTeams(snap.docs.map((d) => {
          const t2 = d.data();
          return {
            id: d.id,
            name: t2.name || "",
            captainName: t2.captainName || "",
            group: t2.group || "",
            logoUrl: t2.logoUrl || null,
            players: Array.isArray(t2.players) ? t2.players : [],
            pointsAdjust: Number(t2.pointsAdjust || 0),
            pointsAdjustNote: t2.pointsAdjustNote || "",
          };
        }).sort((a, b) => a.name.localeCompare(b.name)));
        t = true; check();
      },
      (e) => { console.error("teams listener", e); t = true; check(); });

    const unsubM = onSnapshot(query(collection(db, "leagueMatches"), where("leagueId", "==", id)),
      (snap) => {
        setMatches(snap.docs.map((d) => {
          const m2 = d.data();
          return {
            id: d.id,
            teamAId: m2.teamAId || "", teamBId: m2.teamBId || "",
            teamAName: m2.teamAName || "Team A", teamBName: m2.teamBName || "Team B",
            teamALogoUrl: m2.teamALogoUrl || null, teamBLogoUrl: m2.teamBLogoUrl || null,
            date: m2.date || "", startTime: m2.startTime || "", venue: m2.venue || "",
            status: m2.status || "scheduled",
            scoreA: m2.scoreA, scoreB: m2.scoreB,
            wicketsA: m2.wicketsA, wicketsB: m2.wicketsB,
            oversA: m2.oversA || "", oversB: m2.oversB || "",
            battingTeam: m2.battingTeam || "",
            liveSummary: m2.liveSummary || "",
            result: m2.result || "",
            group: m2.group || "",
            stage: m2.stage || "", round: m2.round || null, roundName: m2.roundName || "", slot: m2.slot ?? null,
            winnerId: m2.winnerId || null,
            ballsA: m2.ballsA || 0, ballsB: m2.ballsB || 0,
            quickResult: !!m2.quickResult,
          };
        }).sort((a, b) =>
          (a.stage === "knockout" ? 1 : 0) - (b.stage === "knockout" ? 1 : 0) ||
          Number(a.round || 0) - Number(b.round || 0) ||
          sortKey(a).localeCompare(sortKey(b))
        ));
        m = true; check();
      },
      (e) => { console.error("matches listener", e); m = true; check(); });

    return () => { unsubL(); unsubT(); unsubM(); };
  }, [id]);

  const hasGroups = league?.format === "groups_knockout";
  const groupCount = Math.max(2, Math.min(6, Number(league?.groups || 2)));
  const groupNames = useMemo(() => GROUP_LETTERS.slice(0, groupCount), [groupCount]);
  const cricket = String(league?.sport || "cricket").toLowerCase() === "cricket";
  const plan = usePlan(league, teams, matches, hasGroups, groupNames);

  const played  = matches.filter(isOver).length;
  const liveNow = matches.filter((m) => m.status === "live").length;

  const go = (t: TabKey, matchId?: string) => {
    setFocusMatch(matchId || null);
    setTab(t);
  };

  const setStatus = async (status: string) => {
    try { await api("/update-league", { leagueId: id, status }); }
    catch (e: any) { Alert.alert("Couldn't change the status", e.message); }
  };

  const openScore = (m: any) => {
    if (cricket) router.push(`/(playon-pro)/score/${m.id}` as any);
    else router.push({ pathname: "/(playon-pro)/manage-match", params: { id: m.id } } as any);
  };
  const viewMatch = (mid: string) => router.push(`/(playon-pro)/match/${mid}` as any);
  const editLeague = () => router.push({ pathname: "/(playon-pro)/create-league", params: { id } } as any);

  const shareLeague = async () => {
    if (!league) return;
    const bits = [
      `${league.name}${league.season ? ` · ${league.season}` : ""}`,
      [league.sport, FORMAT_LABEL[league.format] || league.format, league.city].filter(Boolean).join(" · "),
      league.startDate ? `Starts ${niceDate(league.startDate)}` : "",
      "Follow the fixtures, live scores and points table on the PlayOn app.",
    ].filter(Boolean);
    try { await Share.share({ message: bits.join("\n") }); } catch { /* closed */ }
  };

  const confirmDelete = () => {
    Alert.alert(
      "Delete this league?",
      "All teams, fixtures and scorecards of this league are deleted. This can't be undone.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: async () => {
          try {
            await api("/delete-league", { leagueId: id });
            router.replace("/(playon-pro)/my-games" as any);
          } catch (e: any) { Alert.alert("Couldn't delete", e.message); }
        } },
      ]
    );
  };

  const openMenu = () => {
    Alert.alert(league?.name || "League", "What do you want to do?", [
      { text: "Edit details", onPress: editLeague },
      { text: "Open league page", onPress: () => router.push(`/(playon-pro)/league-card/${id}` as any) },
      { text: "Delete league", style: "destructive", onPress: confirmDelete },
      { text: "Cancel", style: "cancel" },
    ]);
  };

  if (loading) {
    return (
      <SafeAreaView style={[s.root, s.center]}>
        <StatusBar barStyle="light-content" backgroundColor={HEADER} />
        <ActivityIndicator color={GREEN} size="large" />
      </SafeAreaView>
    );
  }

  if (!league) {
    return (
      <SafeAreaView style={[s.root, s.center, { backgroundColor: PAGE_BG }]}>
        <Text style={{ color: MUTED }}>League not found.</Text>
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 12, padding: 10 }}>
          <Text style={{ color: GREEN_DARK, fontWeight: "600" }}>Go back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const status = String(league.status || "registration_open");
  const chip =
    status === "ongoing"   ? { label: "Ongoing",     bg: "#3A1A1F", fg: "#FF7A87" } :
    status === "completed" ? { label: "Completed",   bg: "#2A3138", fg: "#C9D1D9" } :
                             { label: "Registering", bg: "#16332A", fg: "#7EE0C3" };
  const pct = matches.length ? Math.round((played / matches.length) * 100) : 0;

  const tabs: { key: TabKey; label: string }[] = [
    { key: "home", label: "Home" },
    { key: "teams", label: "Teams" },
    ...(hasGroups ? [{ key: "groups" as TabKey, label: "Groups" }] : []),
    { key: "fixtures", label: "Fixtures" },
    { key: "live", label: "Live" },
    { key: "table", label: "Table" },
  ];

  const header = (
    <View style={s.header} key="header">
      <View style={s.headRow}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={12} style={s.backBtn} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.headTitle} numberOfLines={1}>{league.name}</Text>
          <Text style={s.headSub} numberOfLines={1}>
            {[league.season, league.sport, FORMAT_LABEL[league.format] || league.format].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <TouchableOpacity onPress={shareLeague} style={s.headBtn} accessibilityLabel="Share league">
          <Ionicons name="share-social-outline" size={17} color="#FFFFFF" />
        </TouchableOpacity>
        <TouchableOpacity onPress={openMenu} style={s.headBtn} accessibilityLabel="More options">
          <Ionicons name="ellipsis-vertical" size={17} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
      <View style={s.headMeta}>
        <View style={[s.headChip, { backgroundColor: chip.bg }]}>
          <Text style={[s.headChipTxt, { color: chip.fg }]}>{chip.label}</Text>
        </View>
        <Text style={s.headMetaTxt} numberOfLines={1}>
          {teams.length} team{teams.length === 1 ? "" : "s"} · {matches.length ? `${played} of ${matches.length} matches played` : "no fixtures yet"}
        </Text>
      </View>
      <View style={s.progTrack}><View style={[s.progFill, { width: `${pct}%` }]} /></View>
    </View>
  );

  const tabBar = (
    <View style={s.tabBar} key="tabs">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.tabRow}>
        {tabs.map((t) => {
          const on = t.key === tab;
          return (
            <TouchableOpacity key={t.key} onPress={() => go(t.key)} style={[s.tab, on && s.tabOn]} activeOpacity={0.8}>
              <Text style={[s.tabTxt, on && s.tabTxtOn]}>{t.label}</Text>
              {t.key === "live" && liveNow > 0 && <View style={s.liveDot} />}
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );

  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={HEADER} />
      <ShellCtx.Provider value={{ header, tabs: tabBar }}>
        {tab === "home" && (
          <HomeTab
            league={league} teams={teams} matches={matches} plan={plan} hasGroups={hasGroups}
            cricket={cricket} go={go} onStatus={setStatus} onScore={openScore}
            onAddTeam={() => { setOpenTeamForm((n) => n + 1); go("teams"); }}
            onAddMatch={() => { setOpenAddMatch((n) => n + 1); go("fixtures"); }}
            onShare={shareLeague} onEdit={editLeague} onDelete={confirmDelete}
          />
        )}
        {tab === "teams" && (
          <TeamsTab leagueId={id} teams={teams} hasGroups={hasGroups} cricket={cricket}
            openForm={openTeamForm} onShare={shareLeague} />
        )}
        {tab === "groups" && (
          <GroupsTab leagueId={id} league={league} teams={teams} matches={matches} groupNames={groupNames} />
        )}
        {tab === "fixtures" && (
          <FixturesTab
            leagueId={id} league={league} teams={teams} matches={matches} plan={plan}
            hasGroups={hasGroups} groupNames={groupNames} focusMatch={focusMatch}
            openAdd={openAddMatch} onStatus={setStatus}
          />
        )}
        {tab === "live" && (
          <LiveTab
            league={league} matches={matches} cricket={cricket} focusMatch={focusMatch}
            onStatus={setStatus} onScore={openScore} onViewMatch={viewMatch}
          />
        )}
        {tab === "table" && (
          <TableTab league={league} teams={teams} matches={matches} hasGroups={hasGroups}
            groupNames={groupNames} onRules={editLeague} />
        )}
      </ShellCtx.Provider>
    </SafeAreaView>
  );
}

// =============================================================================
// HOME
// =============================================================================
type Todo = { key: string; color: string; title: string; sub: string; action: string; onPress: () => void };

function HomeTab({
  league, teams, matches, plan, hasGroups, cricket, go, onStatus, onScore,
  onAddTeam, onAddMatch, onShare, onEdit, onDelete,
}: {
  league: any; teams: any[]; matches: any[]; plan: ReturnType<typeof usePlan>; hasGroups: boolean; cricket: boolean;
  go: (t: TabKey, matchId?: string) => void; onStatus: (s: string) => void; onScore: (m: any) => void;
  onAddTeam: () => void; onAddMatch: () => void; onShare: () => void; onEdit: () => void; onDelete: () => void;
}) {
  const today = todayStr();
  const live = matches.filter((m) => m.status === "live");
  const todays = matches.filter((m) => m.date === today && m.status === "scheduled");
  const overdue = matches.filter((m) => m.status === "scheduled" && m.date && m.date < today);
  const noDate = matches.filter((m) => m.status === "scheduled" && !m.date);
  const soonNoGround = matches.filter((m) => m.status === "scheduled" && !m.venue && m.date && m.date >= today && m.date <= addDays(today, 2));
  const totalPlayers = teams.reduce((n, t) => n + t.players.length, 0);
  const linked = teams.reduce((n, t) => n + t.players.filter((p: any) => p.uid).length, 0);
  const shortTeams = cricket ? teams.filter((t) => t.players.length < 11) : [];
  const status = String(league.status || "registration_open");
  const allOver = matches.length > 0 && matches.every(isOver);

  // ── One clear next step ───────────────────────────────────────────────────
  let next: { color: string; label: string; title: string; sub: string; btn: string; icon: any; onPress: () => void } | null = null;
  if (teams.length < 2) {
    next = { color: GREEN, label: "Next step", title: "Add your teams", sub: "Add at least 2 teams. Groups and fixtures open after that.", btn: "Add team", icon: "add", onPress: onAddTeam };
  } else if (hasGroups && plan.ungrouped > 0) {
    next = { color: GREEN, label: "Next step", title: `Put ${plan.ungrouped} team${plan.ungrouped === 1 ? "" : "s"} in a group`, sub: "Teams without a group get no fixtures.", btn: "Open groups", icon: "grid-outline", onPress: () => go("groups") };
  } else if (plan.plannedPairs.length > 0) {
    next = { color: GREEN, label: "Next step", title: `Make ${plan.plannedPairs.length} ${hasGroups ? "group" : "league"} match${plan.plannedPairs.length === 1 ? "" : "es"}`, sub: "Pick the first date and time once. Every match gets its own slot, and you can change any of them later.", btn: "Make fixtures", icon: "calendar-outline", onPress: () => go("fixtures") };
  } else if (live.length) {
    next = { color: LIVE_RED, label: "Live now", title: `${live[0].teamAName} vs ${live[0].teamBName}`, sub: live[0].liveSummary || "Match in progress", btn: cricket ? "Continue scoring" : "Update score", icon: "play", onPress: () => onScore(live[0]) };
  } else if (plan.tiedKO.length) {
    next = { color: AMBER, label: "Needs a decision", title: "A knockout match was tied", sub: "Pick who goes through (super over or toss).", btn: "Pick winner", icon: "git-branch-outline", onPress: () => go("fixtures", plan.tiedKO[0].id) };
  } else if (plan.nextKO) {
    next = { color: GREEN, label: "Next step", title: `Make the ${plan.nextLabel.toLowerCase()}${plan.nextKO.pairs.length > 1 ? "s" : ""}`, sub: plan.ko.lastRound ? "The last round is finished." : (hasGroups ? `Group stage is over. Top ${league.qualifyPerGroup || 2} of each group go through.` : "Every team is in. Make round 1."), btn: `Make ${plan.nextLabel.toLowerCase()}${plan.nextKO.pairs.length > 1 ? "s" : ""}`, icon: "git-branch-outline", onPress: () => go("fixtures") };
  } else if (todays.length) {
    next = { color: GREEN, label: "Today", title: `${todays[0].teamAName} vs ${todays[0].teamBName}`, sub: [niceTime(todays[0].startTime), todays[0].venue].filter(Boolean).join(" · ") || "Today", btn: cricket ? "Start scoring" : "Enter score", icon: "play", onPress: () => onScore(todays[0]) };
  } else if (overdue.length) {
    next = { color: LIVE_RED, label: "Needs a result", title: `${overdue[0].teamAName} vs ${overdue[0].teamBName}`, sub: `Date passed on ${niceDate(overdue[0].date, false)} and it has no score.`, btn: "Add result", icon: "create-outline", onPress: () => go("live", overdue[0].id) };
  } else if (allOver && status !== "completed" && (plan.ko.champion || !(plan.isKO || hasGroups))) {
    next = { color: GREEN, label: "All done", title: "Every match is finished", sub: "Mark the league completed to lock the table.", btn: "Mark completed", icon: "trophy-outline", onPress: () => onStatus("completed") };
  }

  // ── To-dos ────────────────────────────────────────────────────────────────
  const todos: Todo[] = [];
  overdue.slice(0, 3).forEach((m) => todos.push({ key: `o${m.id}`, color: LIVE_RED, title: `${m.teamAName} vs ${m.teamBName}`, sub: `No result · date passed on ${niceDate(m.date, false)}`, action: "Add result", onPress: () => go("live", m.id) }));
  if (overdue.length > 3) todos.push({ key: "omore", color: LIVE_RED, title: `${overdue.length - 3} more matches have no result`, sub: "Their date has passed", action: "Open", onPress: () => go("live") });
  plan.tiedKO.forEach((m) => todos.push({ key: `t${m.id}`, color: AMBER, title: `${m.roundName || "Knockout"} was tied`, sub: `${m.teamAName} vs ${m.teamBName} · pick who goes through`, action: "Pick", onPress: () => go("fixtures", m.id) }));
  soonNoGround.forEach((m) => todos.push({ key: `g${m.id}`, color: AMBER, title: `${m.teamAName} vs ${m.teamBName} has no ground`, sub: `${dayLabel(m.date)}${m.startTime ? `, ${niceTime(m.startTime)}` : ""}`, action: "Set ground", onPress: () => go("fixtures", m.id) }));
  if (noDate.length) todos.push({ key: "nodate", color: AMBER, title: `${noDate.length} match${noDate.length === 1 ? " has" : "es have"} no date`, sub: "Players can't plan for them", action: "Set dates", onPress: () => go("fixtures") });
  if (hasGroups && plan.ungrouped) todos.push({ key: "grp", color: BLUE, title: `${plan.ungrouped} team${plan.ungrouped === 1 ? " is" : "s are"} not in a group`, sub: "They get no fixtures", action: "Fix", onPress: () => go("groups") });
  shortTeams.slice(0, 2).forEach((t) => todos.push({ key: `s${t.id}`, color: BLUE, title: `${t.name} has ${t.players.length} player${t.players.length === 1 ? "" : "s"}`, sub: "A cricket side needs 11", action: "Add players", onPress: () => go("teams") }));
  if (totalPlayers > linked) todos.push({ key: "link", color: BLUE, title: `${totalPlayers - linked} player${totalPlayers - linked === 1 ? " is" : "s are"} not linked`, sub: "Add their phone number or pick their profile so stats count", action: "Link", onPress: () => go("teams") });

  // ── Setup checklist ───────────────────────────────────────────────────────
  const rules = league.rules || {};
  const steps = [
    { title: "Details and rules", sub: [rules.overs ? `${rules.overs} overs` : "", rules.ballType, league.venue].filter(Boolean).join(" · ") || "Name, dates, ground, rules", done: !!league.name && !!league.startDate, act: "Edit", onPress: onEdit },
    { title: "Teams", sub: `${teams.length}${league.maxTeams ? ` of ${league.maxTeams}` : ""} teams · ${linked} of ${totalPlayers} players linked`, done: teams.length >= 2, act: teams.length >= 2 ? "View" : "Add", onPress: () => go("teams") },
    ...(hasGroups ? [{ title: "Groups", sub: plan.ungrouped ? `${plan.ungrouped} team${plan.ungrouped === 1 ? "" : "s"} not placed` : `${league.groups || 2} groups · every team placed`, done: teams.length >= 2 && plan.ungrouped === 0, act: "View", onPress: () => go("groups") }] : []),
    ...(!plan.isKO ? [{ title: hasGroups ? "Group fixtures" : "Fixtures", sub: plan.plannedPairs.length ? `${plan.plannedPairs.length} still to make` : `${plan.groupMatches.length} matches made`, done: plan.groupMatches.length > 0 && plan.plannedPairs.length === 0, act: plan.plannedPairs.length ? "Make" : "View", onPress: () => go("fixtures") }] : []),
    ...((plan.isKO || hasGroups) ? [{ title: "Knockouts", sub: plan.ko.champion ? "Champion decided" : plan.ko.lastRound ? `Round ${plan.ko.lastRound} made` : "Made after the group stage", done: !!plan.ko.champion, act: plan.nextKO ? "Make" : "View", onPress: () => go("fixtures") }] : []),
    { title: "Finish the league", sub: status === "completed" ? "Completed · table locked" : "After the last match", done: status === "completed", act: "", onPress: () => {} },
  ];
  const doneCount = steps.filter((x) => x.done).length;
  const nextIdx = steps.findIndex((x) => !x.done);

  const quick = [
    { icon: "people-outline", label: "Add team", onPress: onAddTeam },
    { icon: "calendar-outline", label: "Add match", onPress: onAddMatch },
    { icon: "share-social-outline", label: "Share", onPress: onShare },
    { icon: "create-outline", label: "Edit details", onPress: onEdit },
  ];

  const statuses = [
    { key: "registration_open", label: "Registering" },
    { key: "ongoing", label: "Ongoing" },
    { key: "completed", label: "Completed" },
  ];
  const pickStatus = (k: string) => {
    if (k === status) return;
    if (k === "completed") {
      return Alert.alert("Mark the league completed?", "The table is locked as final. You can reopen it later.", [
        { text: "Cancel", style: "cancel" },
        { text: "Mark completed", onPress: () => onStatus(k) },
      ]);
    }
    onStatus(k);
  };

  return (
    <Page>
      {!!next && (
        <View style={[s.band, s.bandRule]}>
          <View style={s.nsLabelRow}>
            <View style={[s.dot8, { backgroundColor: next.color }]} />
            <Text style={[s.nsLabel, { color: next.color }]}>{next.label}</Text>
          </View>
          <Text style={s.nsTitle}>{next.title}</Text>
          <Text style={s.nsSub}>{next.sub}</Text>
          <Btn label={next.btn} icon={next.icon} kind={next.color === LIVE_RED ? "live" : "primary"} onPress={next.onPress} style={{ marginTop: 12 }} />
        </View>
      )}

      <View style={[s.band, s.quickGrid]}>
        {quick.map((q) => (
          <TouchableOpacity key={q.label} style={s.quickBtn} activeOpacity={0.8} onPress={q.onPress}>
            <Ionicons name={q.icon as any} size={21} color={GREEN} />
            <Text style={s.quickTxt} numberOfLines={1}>{q.label}</Text>
          </TouchableOpacity>
        ))}
      </View>

      {(live.length > 0 || todays.length > 0) && (
        <>
          <Gap />
          <View style={s.bandList}>
            <SectionHead title="Today" right={`${niceDate(today)} · ${live.length + todays.length} match${live.length + todays.length === 1 ? "" : "es"}`} />
            {live.map((m) => (
              <View key={m.id} style={s.rowPad}>
                <View style={s.rowMeta}>
                  <StatusPill status="live" />
                  <Text style={s.metaTxt} numberOfLines={1}>{[m.roundName || (m.group ? `Group ${m.group}` : ""), m.venue].filter(Boolean).join(" · ")}</Text>
                </View>
                <ScoreLine name={m.teamAName} logo={m.teamALogoUrl} score={m.scoreA} wkts={m.wicketsA} overs={m.oversA} />
                <ScoreLine name={m.teamBName} logo={m.teamBLogoUrl} score={m.scoreB} wkts={m.wicketsB} overs={m.oversB} />
                <Btn label={cricket ? "Continue scoring" : "Update score"} icon="play" kind="live" onPress={() => onScore(m)} style={{ marginTop: 12 }} />
              </View>
            ))}
            {todays.map((m) => (
              <View key={m.id} style={s.timeRow}>
                <Text style={s.timeCol}>{niceTime(m.startTime) || "--"}</Text>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>{m.teamAName} vs {m.teamBName}</Text>
                  <Text style={s.rowSub} numberOfLines={1}>{[m.roundName || (m.group ? `Group ${m.group}` : ""), m.venue || "Ground not set"].filter(Boolean).join(" · ")}</Text>
                </View>
                <SmallAction label="Start" onPress={() => onScore(m)} />
              </View>
            ))}
          </View>
        </>
      )}

      {todos.length > 0 && (
        <>
          <Gap />
          <View style={s.bandList}>
            <View style={s.headInline}>
              <Text style={s.sectionTitle}>Needs your attention</Text>
              <View style={[s.countPill, { backgroundColor: RED_TINT }]}><Text style={[s.countPillTxt, { color: LIVE_RED }]}>{todos.length}</Text></View>
            </View>
            {todos.map((t) => (
              <View key={t.key} style={s.todoRow}>
                <View style={[s.dot8, { backgroundColor: t.color }]} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.rowTitle} numberOfLines={1}>{t.title}</Text>
                  <Text style={s.rowSub} numberOfLines={1}>{t.sub}</Text>
                </View>
                <SmallAction label={t.action} onPress={t.onPress} />
              </View>
            ))}
          </View>
        </>
      )}

      <Gap />
      <View style={s.bandList}>
        <SectionHead title="League setup" right={`${doneCount} of ${steps.length} done`} />
        <View style={{ paddingHorizontal: 20, paddingBottom: 12 }}>
          <View style={s.barTrack}><View style={[s.barFill, { width: `${Math.round((doneCount / steps.length) * 100)}%` }]} /></View>
        </View>
        {steps.map((st, i) => (
          <TouchableOpacity key={st.title} style={s.stepRow} activeOpacity={st.act ? 0.8 : 1} onPress={st.onPress}>
            {st.done ? (
              <View style={s.stepDone}><Ionicons name="checkmark" size={15} color="#FFFFFF" /></View>
            ) : (
              <View style={[s.stepTodo, i === nextIdx && { borderColor: GREEN }]}>
                <Text style={[s.stepNum, i === nextIdx && { color: GREEN }]}>{i + 1}</Text>
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.rowTitle}>{st.title}</Text>
              <Text style={s.rowSub} numberOfLines={1}>{st.sub}</Text>
            </View>
            {!!st.act && <Text style={[s.linkTxt, st.done && { color: MUTED }]}>{st.act}</Text>}
          </TouchableOpacity>
        ))}
      </View>

      <Gap />
      <View style={s.band}>
        <Text style={[s.sectionTitle, { marginBottom: 10 }]}>League status</Text>
        <Segment options={statuses.map((x) => ({ key: x.key, label: x.label }))} value={status} onChange={pickStatus} />
        <Text style={s.helpTxt}>Players see this on the league page. Set Completed after the final to lock the table.</Text>
      </View>

      <Gap />
      <View style={s.band}>
        <TouchableOpacity onPress={onDelete} hitSlop={8}>
          <Text style={{ color: LIVE_RED, fontSize: 14, fontWeight: "600" }}>Delete league</Text>
        </TouchableOpacity>
        <Text style={s.rowSub}>Removes all teams, fixtures and scores.</Text>
      </View>
    </Page>
  );
}

function ScoreLine({ name, logo, score, wkts, overs }: { name: string; logo?: string | null; score?: number; wkts?: number; overs?: string }) {
  const has = score !== undefined && score !== null;
  return (
    <View style={s.scoreLine}>
      <TeamCrest name={name} url={logo} size={28} />
      <Text style={[s.scoreName, !has && { color: MUTED }]} numberOfLines={1}>{name}</Text>
      {has ? (
        <Text style={s.scoreVal}>
          {score}{wkts !== undefined && wkts !== null ? `/${wkts}` : ""}
          {!!overs && <Text style={s.scoreOv}>  ({overs})</Text>}
        </Text>
      ) : <Text style={s.rowSub}>Yet to bat</Text>}
    </View>
  );
}

// =============================================================================
// TEAMS
// =============================================================================
function TeamsTab({
  leagueId, teams, hasGroups, cricket, openForm, onShare,
}: {
  leagueId: string; teams: any[]; hasGroups: boolean; cricket: boolean; openForm: number; onShare: () => void;
}) {
  const [search, setSearch] = useState("");
  const [openTeam, setOpenTeam] = useState<string | null>(null);
  const [sheet, setSheet] = useState<{ team: any | null } | null>(null);

  useEffect(() => { if (openForm) setSheet({ team: null }); }, [openForm]);

  const totalPlayers = teams.reduce((n, t) => n + t.players.length, 0);
  const linked = teams.reduce((n, t) => n + t.players.filter((p: any) => p.uid).length, 0);
  const term = search.trim().toLowerCase();
  const list = term
    ? teams.filter((t) => t.name.toLowerCase().includes(term) || t.players.some((p: any) => String(p.name || "").toLowerCase().includes(term)))
    : teams;
  const shortTeams = cricket ? teams.filter((t) => t.players.length < 11) : [];

  const removeTeam = (t: any) => {
    Alert.alert(
      `Delete ${t.name}?`,
      "Its fixtures that haven't been played are deleted too. A team that has already played can't be deleted.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: async () => {
          try { await api("/delete-team", { teamId: t.id }); setOpenTeam(null); }
          catch (e: any) { Alert.alert("Couldn't delete", e.message); }
        } },
      ]
    );
  };

  return (
    <Page>
      <View style={s.band}>
        <View style={s.searchBox}>
          <Ionicons name="search" size={18} color={MUTED} />
          <TextInput
            style={s.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder="Search a team or player"
            placeholderTextColor={FAINT}
          />
          {!!search && (
            <TouchableOpacity onPress={() => setSearch("")} hitSlop={10}><Ionicons name="close-circle" size={18} color={FAINT} /></TouchableOpacity>
          )}
        </View>
        <View style={s.numRow}>
          <Num n={teams.length} label="Teams" />
          <Num n={totalPlayers} label="Players" />
          <Num n={totalPlayers ? `${Math.round((linked / totalPlayers) * 100)}%` : "–"} label="Linked" green />
        </View>
        <View style={s.btnRow}>
          <Btn label="Add team" icon="add" onPress={() => setSheet({ team: null })} style={{ flex: 1 }} />
          <Btn label="Share" icon="share-social-outline" kind="ghost" onPress={onShare} style={{ flex: 1 }} />
        </View>
      </View>

      {shortTeams.length > 0 && (
        <NoteBar tone="amber" text={shortTeams.length === 1
          ? `${shortTeams[0].name} has ${shortTeams[0].players.length} player${shortTeams[0].players.length === 1 ? "" : "s"}. A cricket side needs 11.`
          : `${shortTeams.length} teams have fewer than 11 players.`} />
      )}
      {totalPlayers > linked && (
        <NoteBar tone="blue" text={`${totalPlayers - linked} players are names only. Add their phone number or pick their profile so their runs and wickets count on their profile.`} />
      )}

      <Gap />
      <View style={s.bandList}>
        <SectionHead title={term ? `Results · ${list.length}` : "All teams"} right={term ? "" : "A to Z"} />
        {teams.length === 0 ? (
          <Empty icon="people-outline" title="No teams yet" sub="Add the first team. Groups and fixtures open after that." />
        ) : list.length === 0 ? (
          <Text style={s.emptyLine}>No team or player matches “{search}”.</Text>
        ) : list.map((t) => {
          const open = openTeam === t.id;
          const l = t.players.filter((p: any) => p.uid).length;
          const short = cricket && t.players.length < 11;
          return (
            <View key={t.id} style={[s.teamWrap, open && { backgroundColor: "#FAFBFC" }]}>
              <TouchableOpacity style={s.teamRow} activeOpacity={0.85} onPress={() => setOpenTeam(open ? null : t.id)}>
                <TeamCrest name={t.name} url={t.logoUrl} size={38} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.teamName} numberOfLines={1}>{t.name}</Text>
                  <Text style={s.rowSub} numberOfLines={1}>
                    {[t.captainName ? `C: ${t.captainName}` : "", `${t.players.length} players`, hasGroups ? (t.group ? `Group ${t.group}` : "No group") : ""].filter(Boolean).join(" · ")}
                    {short ? <Text style={{ color: AMBER }}> · needs 11</Text> : null}
                  </Text>
                </View>
                <View style={{ alignItems: "flex-end" }}>
                  <Text style={[s.linkCount, l === t.players.length && t.players.length > 0 && { color: GREEN_DARK }]}>{l}/{t.players.length}</Text>
                  <Text style={s.tinyMuted}>linked</Text>
                </View>
                <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={FAINT} />
              </TouchableOpacity>

              {open && (
                <View style={{ marginTop: 6 }}>
                  {t.players.length === 0 ? (
                    <Text style={s.emptyLineSm}>No players in this team yet.</Text>
                  ) : t.players.map((p: any, i: number) => (
                    <View key={`${p.name}-${i}`} style={s.playerRow}>
                      <View style={s.avatar}><Text style={s.avatarTxt}>{shortCode(p.name)}</Text></View>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.playerName} numberOfLines={1}>
                          {p.name}{t.captainName && t.captainName === p.name ? <Text style={s.capTag}>  C</Text> : null}
                        </Text>
                        <Text style={s.tinyMuted} numberOfLines={1}>{p.uid ? "PlayOn player" : "Name only"}</Text>
                      </View>
                      {p.uid
                        ? <View style={[s.pill, { backgroundColor: GREEN_TINT }]}><Text style={[s.pillTxt, { color: GREEN_DARK }]}>Linked</Text></View>
                        : <View style={[s.pill, { backgroundColor: AMBER_TINT }]}><Text style={[s.pillTxt, { color: AMBER }]}>Not linked</Text></View>}
                    </View>
                  ))}
                  <View style={[s.btnRow, { marginTop: 12 }]}>
                    <Btn label="Edit team" icon="create-outline" kind="ghost" onPress={() => setSheet({ team: t })} style={{ flex: 1 }} />
                    <Btn label="Delete" kind="ghostDanger" onPress={() => removeTeam(t)} style={{ flex: 0.6 }} />
                  </View>
                </View>
              )}
            </View>
          );
        })}
      </View>

      {!!sheet && (
        <TeamSheet
          leagueId={leagueId}
          team={sheet.team}
          onClose={() => setSheet(null)}
          onSavedAnother={() => setSheet({ team: null })}
        />
      )}
    </Page>
  );
}

/** Add / edit a team in a bottom sheet. */
function TeamSheet({
  leagueId, team, onClose, onSavedAnother,
}: {
  leagueId: string; team: any | null; onClose: () => void; onSavedAnother: () => void;
}) {
  const [name, setName]         = useState(team?.name || "");
  const [captain, setCaptain]   = useState(team?.captainName || "");
  const [logoUrl, setLogoUrl]   = useState(team?.logoUrl || "");
  const [players, setPlayers]   = useState<SquadPlayer[]>(
    (team?.players || []).map((p: any) => ({ name: p.name, ...(p.uid ? { uid: p.uid } : {}) }))
  );
  const [find, setFind]         = useState("");
  const [found, setFound]       = useState<Suggestion[]>([]);
  const [searching, setSearching] = useState(false);
  const [paste, setPaste]       = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving]     = useState(false);
  const seq = useRef(0);

  const onFind = (text: string) => {
    setFind(text);
    const n = ++seq.current;
    if (text.trim().length < 2) { setFound([]); setSearching(false); return; }
    setSearching(true);
    searchProfiles(text)
      .then((r) => { if (n === seq.current) setFound(r); })
      .catch(() => { if (n === seq.current) setFound([]); })
      .finally(() => { if (n === seq.current) setSearching(false); });
  };

  const addLinked = (sg: Suggestion) => {
    if (players.some((p) => p.uid === sg.uid)) return Alert.alert("Already added", `${sg.displayName} is in this team.`);
    setPlayers((prev) => [...prev, { name: sg.displayName, uid: sg.uid }]);
    setFind(""); setFound([]);
  };
  const addName = () => {
    const n = find.trim().replace(/^@/, "");
    if (!n) return;
    setPlayers((prev) => [...prev, { name: n }]);
    setFind(""); setFound([]);
  };
  const addPasted = () => {
    const names = (paste || "").split(/\n|,/).map((x) => x.replace(/^\s*\d+[.)-]?\s*/, "").trim()).filter(Boolean);
    if (!names.length) return setPaste(null);
    setPlayers((prev) => [...prev, ...names.slice(0, 40 - prev.length).map((n) => ({ name: n.slice(0, 40) }))]);
    setPaste(null);
  };

  const pickLogo = async () => {
    try {
      const uris = await pickPhotos(1);
      if (!uris.length) return;
      setUploading(true);
      setLogoUrl(await uploadPhoto(uris[0], "league-team"));
    } catch (e: any) {
      Alert.alert(
        e?.message === "PERMISSION" ? "Photo permission needed" : "Upload failed",
        e?.message === "PERMISSION" ? "Allow PlayOn to use your photos in Settings." : (e?.message || "Please try again.")
      );
    } finally { setUploading(false); }
  };

  const save = async (another: boolean) => {
    if (!name.trim()) return Alert.alert("Team name", "Enter a team name.");
    const uids = players.map((p) => p.uid).filter(Boolean);
    if (new Set(uids).size !== uids.length) return Alert.alert("Same player twice", "A player is linked twice in this team.");
    setSaving(true);
    try {
      const body = { name: name.trim(), captainName: captain.trim(), logoUrl: logoUrl.trim(), players };
      if (team) await api("/update-team", { teamId: team.id, ...body });
      else await api("/add-team", { leagueId, ...body });
      if (another && !team) onSavedAnother(); else onClose();
    } catch (e: any) {
      Alert.alert("Couldn't save", e.message || "Something went wrong.");
    } finally { setSaving(false); }
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={s.sheetBackdrop}>
        <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={s.sheet}>
          <View style={s.grabber} />
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>{team ? "Edit team" : "Add team"}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={12} accessibilityLabel="Close"><Ionicons name="close" size={24} color={MUTED} /></TouchableOpacity>
          </View>

          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
            <View style={s.logoRow}>
              <TouchableOpacity onPress={pickLogo} disabled={uploading} activeOpacity={0.85}>
                {uploading ? (
                  <View style={s.logoBox}><ActivityIndicator color={GREEN} /></View>
                ) : logoUrl ? (
                  <Image source={{ uri: cldThumb(logoUrl, 200) }} style={s.logoImg} />
                ) : (
                  <View style={s.logoBox}><Ionicons name="camera-outline" size={22} color={MUTED} /></View>
                )}
              </TouchableOpacity>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text style={s.rowTitle}>Team logo</Text>
                <Text style={s.rowSub}>Shows on live score, fixtures and table</Text>
                {!!logoUrl && (
                  <TouchableOpacity onPress={() => setLogoUrl("")} hitSlop={8}><Text style={[s.linkTxt, { color: MUTED, marginTop: 4 }]}>Remove logo</Text></TouchableOpacity>
                )}
              </View>
            </View>

            <Field label="Team name" value={name} onChangeText={setName} placeholder="e.g. Palasia XI" />

            <View style={s.squadHead}>
              <Text style={s.fieldLabel}>Players · {players.length}</Text>
              <Text style={s.tinyMuted}>Tap C to make captain</Text>
            </View>
            <View style={[s.searchBox, s.searchBoxLine]}>
              <Ionicons name="search" size={18} color={MUTED} />
              <TextInput
                style={s.searchInput}
                value={find}
                onChangeText={onFind}
                placeholder="Name or @playonid"
                placeholderTextColor={FAINT}
                autoCapitalize="words"
                returnKeyType="done"
                onSubmitEditing={addName}
              />
              {searching && <ActivityIndicator size="small" color={GREEN} />}
            </View>
            {find.trim().length >= 2 && (
              <View style={s.drop}>
                {found.map((sg) => (
                  <TouchableOpacity key={sg.uid} style={s.dropRow} activeOpacity={0.8} onPress={() => addLinked(sg)}>
                    <View style={[s.avatar, { backgroundColor: GREEN_TINT }]}><Text style={[s.avatarTxt, { color: GREEN_DARK }]}>{shortCode(sg.displayName)}</Text></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.playerName} numberOfLines={1}>{sg.displayName}</Text>
                      <Text style={s.tinyMuted} numberOfLines={1}>{[sg.city, sg.sport].filter(Boolean).join(" · ")}</Text>
                    </View>
                    <Text style={s.linkTxt}>Add</Text>
                  </TouchableOpacity>
                ))}
                <TouchableOpacity style={s.dropRow} activeOpacity={0.8} onPress={addName}>
                  <View style={s.avatar}><Ionicons name="add" size={16} color={MUTED} /></View>
                  <Text style={[s.playerName, { flex: 1 }]} numberOfLines={1}>Add “{find.trim()}” as a name only</Text>
                </TouchableOpacity>
              </View>
            )}

            {paste === null ? (
              <TouchableOpacity onPress={() => setPaste("")} style={{ paddingVertical: 10 }} hitSlop={6}>
                <Text style={s.linkTxt}>Paste a list of names</Text>
              </TouchableOpacity>
            ) : (
              <View style={{ marginTop: 10 }}>
                <TextInput
                  style={[s.input, { height: 110, textAlignVertical: "top", paddingTop: 10 }]}
                  value={paste}
                  onChangeText={setPaste}
                  multiline
                  placeholder={"One name a line, e.g.\nRohit Kumar\nAman Joshi"}
                  placeholderTextColor={FAINT}
                />
                <View style={[s.btnRow, { marginTop: 8 }]}>
                  <Btn label="Add names" small onPress={addPasted} style={{ flex: 1 }} />
                  <Btn label="Cancel" small kind="ghost" onPress={() => setPaste(null)} style={{ flex: 1 }} />
                </View>
              </View>
            )}

            {players.map((p, i) => {
              const isCap = !!captain && captain === p.name;
              return (
                <View key={`${p.name}-${i}`} style={s.playerRow}>
                  <TouchableOpacity
                    style={[s.capBtn, isCap && s.capBtnOn]}
                    onPress={() => setCaptain(isCap ? "" : p.name)}
                    accessibilityLabel={`Make ${p.name} captain`}
                  >
                    <Text style={[s.capBtnTxt, isCap && { color: "#FFFFFF" }]}>C</Text>
                  </TouchableOpacity>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.playerName} numberOfLines={1}>{p.name}</Text>
                    <Text style={s.tinyMuted} numberOfLines={1}>{p.uid ? "PlayOn player" : "Name only"}</Text>
                  </View>
                  {p.uid
                    ? <View style={[s.pill, { backgroundColor: GREEN_TINT }]}><Text style={[s.pillTxt, { color: GREEN_DARK }]}>Linked</Text></View>
                    : <View style={[s.pill, { backgroundColor: AMBER_TINT }]}><Text style={[s.pillTxt, { color: AMBER }]}>Name only</Text></View>}
                  <TouchableOpacity
                    onPress={() => { setPlayers((prev) => prev.filter((_, idx) => idx !== i)); if (isCap) setCaptain(""); }}
                    hitSlop={10} style={{ paddingLeft: 8 }} accessibilityLabel={`Remove ${p.name}`}
                  >
                    <Ionicons name="close" size={18} color={FAINT} />
                  </TouchableOpacity>
                </View>
              );
            })}
            {players.length === 0 && <Text style={s.emptyLineSm}>No players yet. Search above to add.</Text>}
          </ScrollView>

          <View style={s.sheetFoot}>
            {!team && <Btn label="Save & add another" kind="ghost" busy={saving} onPress={() => save(true)} style={{ flex: 1 }} />}
            <Btn label={team ? "Save changes" : "Save team"} busy={saving} onPress={() => save(false)} style={{ flex: 1 }} />
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
}

// =============================================================================
// GROUPS
// =============================================================================
function GroupsTab({
  leagueId, league, teams, matches, groupNames,
}: {
  leagueId: string; league: any; teams: any[]; matches: any[]; groupNames: string[];
}) {
  const [busy, setBusy] = useState(false);
  const q = Math.max(1, Math.min(4, Number(league?.qualifyPerGroup || 2)));
  const unassigned = teams.filter((t) => !t.group || !groupNames.includes(t.group));
  const koTeams = q * groupNames.length;

  const saveGroups = async (map: Record<string, string>) => {
    try { await api("/set-team-groups", { leagueId, groups: map }); }
    catch (e: any) { Alert.alert("Couldn't save the group", e.message); }
  };

  const moveTeam = (t: any, g: string) => {
    if (t.group === g) return;
    const hasFixtures = matches.some((m) => m.stage !== "knockout" && m.stage !== "extra" && (m.teamAId === t.id || m.teamBId === t.id));
    if (!hasFixtures) return saveGroups({ [t.id]: g });
    Alert.alert(
      `Move ${t.name} to Group ${g}?`,
      "Its old group matches stay as they are. Delete the ones you don't want in Fixtures, then make the new ones.",
      [{ text: "Cancel", style: "cancel" }, { text: "Move", onPress: () => saveGroups({ [t.id]: g }) }]
    );
  };

  // Snake order keeps the groups even: A B C C B A …  — one server call.
  const split = async (shuffle: boolean) => {
    const hasFixtures = matches.some((m) => m.stage === "group");
    const run = async () => {
      setBusy(true);
      try {
        const list = shuffle ? [...teams].sort(() => Math.random() - 0.5) : teams;
        const n = groupNames.length;
        const map: Record<string, string> = {};
        list.forEach((t, i) => {
          const round = Math.floor(i / n), pos = i % n;
          map[t.id] = groupNames[round % 2 === 0 ? pos : n - 1 - pos];
        });
        await saveGroups(map);
      } finally { setBusy(false); }
    };
    if (hasFixtures) {
      Alert.alert("Group fixtures already exist", "Re-splitting moves teams but keeps the old matches. Continue?", [
        { text: "Cancel", style: "cancel" }, { text: "Continue", onPress: run },
      ]);
    } else run();
  };

  const setSetting = async (key: "groups" | "qualifyPerGroup", val: number) => {
    try { await api("/update-league", { leagueId, [key]: val }); }
    catch (e: any) { Alert.alert("Couldn't save", e.message); }
  };

  const groupFixtures = (g: string) => matches.filter((m) => m.stage === "group" && m.group === g).length;

  return (
    <Page>
      <View style={s.band}>
        <Text style={s.sectionTitle}>Group settings</Text>
        <Stepper label="Number of groups" value={groupNames.length} min={2} max={6} onChange={(v) => setSetting("groups", v)} />
        <Stepper label="Teams that go through from each" value={q} min={1} max={4} onChange={(v) => setSetting("qualifyPerGroup", v)} />
        <Text style={s.helpTxt}>
          {koTeams >= 2 ? `So the knockout has ${koTeams} teams${koTeams === 4 ? ": 2 semi-finals and a final" : koTeams === 2 ? ": straight to the final" : ""}.` : ""}
        </Text>
        <View style={[s.btnRow, { marginTop: 14 }]}>
          <Btn label="Split evenly" icon="people-outline" busy={busy} onPress={() => split(false)} style={{ flex: 1 }} disabled={teams.length < 2} />
          <Btn label="Shuffle" icon="shuffle" kind="ghost" onPress={() => split(true)} style={{ flex: 1 }} disabled={busy || teams.length < 2} />
        </View>
      </View>

      {teams.length === 0 ? (
        <>
          <Gap />
          <View style={s.bandList}><Empty icon="grid-outline" title="Add teams first" sub="You need at least 2 teams to make groups." /></View>
        </>
      ) : unassigned.length === 0 ? (
        <NoteBar tone="green" text={`All ${teams.length} teams are in a group. Group fixtures can be made.`} />
      ) : (
        <NoteBar tone="amber" text={`${unassigned.length} team${unassigned.length === 1 ? " is" : "s are"} not in a group, so ${unassigned.length === 1 ? "it gets" : "they get"} no fixtures.`} />
      )}

      {unassigned.length > 0 && (
        <>
          <Gap />
          <View style={s.bandList}>
            <SectionHead title="Not in a group" right={`${unassigned.length}`} />
            {unassigned.map((t) => <GroupRow key={t.id} team={t} groupNames={groupNames} onPick={(g) => moveTeam(t, g)} />)}
          </View>
        </>
      )}

      {groupNames.map((g) => {
        const list = teams.filter((t) => t.group === g);
        const fx = groupFixtures(g);
        return (
          <View key={g}>
            <Gap />
            <View style={s.bandList}>
              <SectionHead title={`Group ${g}`} right={`${list.length} team${list.length === 1 ? "" : "s"}${fx ? ` · ${fx} matches` : ""}`} />
              {list.length === 0
                ? <Text style={s.emptyLine}>No team yet</Text>
                : list.map((t) => <GroupRow key={t.id} team={t} groupNames={groupNames} onPick={(gr) => moveTeam(t, gr)} />)}
            </View>
          </View>
        );
      })}
    </Page>
  );
}

function GroupRow({ team, groupNames, onPick }: { team: any; groupNames: string[]; onPick: (g: string) => void }) {
  return (
    <View style={s.groupRow}>
      <TeamCrest name={team.name} url={team.logoUrl} size={32} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.rowTitle} numberOfLines={1}>{team.name}</Text>
        <Text style={s.tinyMuted}>{team.players.length} players</Text>
      </View>
      <View style={s.grpSwitch}>
        {groupNames.map((g) => {
          const on = team.group === g;
          return (
            <TouchableOpacity key={g} style={[s.grpBtn, on && s.grpBtnOn]} onPress={() => onPick(g)} accessibilityLabel={`Move to group ${g}`}>
              <Text style={[s.grpBtnTxt, on && { color: "#FFFFFF" }]}>{g}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </View>
  );
}

// =============================================================================
// FIXTURES
// =============================================================================
function FixturesTab({
  leagueId, league, teams, matches, plan, hasGroups, groupNames, focusMatch, openAdd, onStatus,
}: {
  leagueId: string; league: any; teams: any[]; matches: any[]; plan: ReturnType<typeof usePlan>;
  hasGroups: boolean; groupNames: string[]; focusMatch: string | null; openAdd: number; onStatus: (s: string) => void;
}) {
  const { isKO, groupMatches, plannedPairs, ko, nextKO, nextRound, nextLabel } = plan;
  const hasKOView = isKO || hasGroups;
  const focusIsKO = !!focusMatch && matches.find((m) => m.id === focusMatch)?.stage === "knockout";
  const [view, setView] = useState<"league" | "ko">(isKO || focusIsKO || (hasGroups && plan.groupStageDone) ? "ko" : "league");

  // Schedule settings used by "Make fixtures" and "Make round"
  const [showGen, setShowGen]     = useState(false);
  const [firstDate, setFirstDate] = useState(league?.startDate && DATE_RE.test(league.startDate) && league.startDate >= todayStr() ? league.startDate : todayStr());
  const [gap, setGap]             = useState(1);
  const [perDay, setPerDay]       = useState(1);
  const [time, setTime]           = useState("16:00");
  const [slotMins, setSlotMins]   = useState(120);
  const [venue, setVenue]         = useState(league?.venue || "");
  const [busy, setBusy]           = useState(false);

  const [showAdd, setShowAdd] = useState(false);
  const [aId, setAId]         = useState("");
  const [bId, setBId]         = useState("");
  const [mDate, setMDate]     = useState("");
  const [mTime, setMTime]     = useState("");
  const [mVenue, setMVenue]   = useState("");
  const [mLabel, setMLabel]   = useState("");
  const [saving, setSaving]   = useState(false);

  const [filter, setFilter]   = useState("all");
  const [swaps, setSwaps]     = useState<[string, string][] | null>(null);

  useEffect(() => { if (openAdd) setShowAdd(true); }, [openAdd]);
  useEffect(() => { setSwaps(null); }, [nextKO?.pairs.map((p) => p.join("-")).join("|")]);

  const teamName = (tid: string) => teams.find((t) => t.id === tid)?.name || "Team";
  const pairs = swaps || nextKO?.pairs || [];

  const slots = (n: number) => Array.from({ length: n }, (_, i) => {
    const day = Math.floor(i / Math.max(1, perDay));
    return {
      date: firstDate ? addDays(firstDate, day * Math.max(1, gap)) : "",
      startTime: addMinutes(time, (i % Math.max(1, perDay)) * slotMins),
    };
  });
  const schedSummary = `From ${niceDate(firstDate, false)} · ${perDay} match${perDay === 1 ? "" : "es"} a day${gap > 1 ? `, every ${gap} days` : ""}`;
  const timesSummary = Array.from({ length: perDay }, (_, i) => niceTime(addMinutes(time, i * slotMins))).join(", ");

  const generate = async () => {
    if (plannedPairs.length === 0) return Alert.alert("Nothing to add", "Every fixture is already made.");
    setBusy(true);
    try {
      const sl = slots(plannedPairs.length);
      await api("/add-matches", {
        leagueId,
        matches: plannedPairs.map((p, i) => ({
          teamAId: p.a.id, teamBId: p.b.id, date: sl[i].date, startTime: sl[i].startTime, venue: venue.trim(),
          stage: hasGroups ? "group" : "league", group: p.group,
        })),
      });
      setShowGen(false);
      Alert.alert("Fixtures ready", `${plannedPairs.length} matches added.`);
    } catch (e: any) {
      Alert.alert("Couldn't add fixtures", e.message);
    } finally { setBusy(false); }
  };

  const makeKnockoutRound = async () => {
    if (!nextKO) return;
    setBusy(true);
    try {
      const sl = slots(pairs.length);
      await api("/add-matches", {
        leagueId,
        matches: pairs.map(([a, b], i) => ({
          teamAId: a, teamBId: b, date: sl[i].date, startTime: sl[i].startTime, venue: venue.trim(),
          stage: "knockout", round: nextRound,
          roundName: pairs.length > 1 && nextLabel !== `Round ${nextRound}` ? `${nextLabel} ${i + 1}` : nextLabel,
          slot: i,
        })),
      });
      Alert.alert(
        `${nextLabel} ready`,
        nextKO.bye ? `${teamName(nextKO.bye)} gets a bye to the next round.` : `${pairs.length} match${pairs.length === 1 ? "" : "es"} added.`
      );
    } catch (e: any) {
      Alert.alert("Couldn't make the round", e.message);
    } finally { setBusy(false); }
  };

  const swapPair = (i: number) => {
    if (pairs.length < 2) return;
    const j = (i + 1) % pairs.length;
    const next = pairs.map((p) => [...p] as [string, string]);
    const tmp = next[i][1]; next[i][1] = next[j][1]; next[j][1] = tmp;
    setSwaps(next);
  };

  const addOne = async () => {
    if (!aId || !bId) return Alert.alert("Pick teams", "Choose both teams.");
    if (aId === bId) return Alert.alert("Same team", "Pick two different teams.");
    setSaving(true);
    try {
      const grp = hasGroups ? (teams.find((t) => t.id === aId)?.group || "") : "";
      await api("/add-match", {
        leagueId, teamAId: aId, teamBId: bId,
        date: mDate, startTime: mTime, endTime: "", venue: mVenue.trim(),
        ...(mLabel.trim()
          ? { stage: "extra", roundName: mLabel.trim() }
          : { stage: hasGroups ? "group" : "league", group: grp }),
      });
      setAId(""); setBId(""); setMDate(""); setMTime(""); setMVenue(""); setMLabel(""); setShowAdd(false);
    } catch (e: any) {
      Alert.alert("Couldn't add the match", e.message);
    } finally { setSaving(false); }
  };

  const rainDelay = () => {
    const from = todayStr();
    const n = matches.filter((m) => m.status === "scheduled" && DATE_RE.test(m.date) && m.date >= from).length;
    if (!n) return Alert.alert("Nothing to move", "No upcoming match has a date.");
    Alert.alert(
      "Move upcoming matches?",
      `All ${n} upcoming match${n === 1 ? "" : "es"} from today move to a later date. Times and grounds stay the same.`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "1 day later", onPress: () => shift(from, 1) },
        { text: "2 days later", onPress: () => shift(from, 2) },
      ]
    );
  };
  const shift = async (from: string, days: number) => {
    try {
      const r = await api("/shift-matches", { leagueId, fromDate: from, days });
      Alert.alert("Done", `${r.moved ?? 0} match${r.moved === 1 ? "" : "es"} moved by ${days} day${days === 1 ? "" : "s"}.`);
    } catch (e: any) { Alert.alert("Couldn't move matches", e.message); }
  };

  // ── League / group stage list ─────────────────────────────────────────────
  const today = todayStr();
  const chips = [
    { key: "all", label: `All ${groupMatches.length + matches.filter((m) => m.stage === "extra").length}` },
    ...(hasGroups ? groupNames.map((g) => ({ key: `g${g}`, label: `Group ${g}` })) : []),
    { key: "up", label: "Upcoming" },
    { key: "done", label: "Done" },
    { key: "fix", label: "No date / ground" },
  ];
  const leagueList = [...groupMatches, ...matches.filter((m) => m.stage === "extra")].filter((m) =>
    filter === "all" ? true :
    filter === "up" ? m.status === "scheduled" || m.status === "live" :
    filter === "done" ? isOver(m) :
    filter === "fix" ? m.status === "scheduled" && (!m.date || !m.venue) :
    filter.startsWith("g") ? m.group === filter.slice(1) : true
  ).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const byDay: { day: string; list: any[] }[] = [];
  leagueList.forEach((m) => {
    const last = byDay[byDay.length - 1];
    if (last && last.day === m.date) last.list.push(m); else byDay.push({ day: m.date, list: [m] });
  });

  const koMatches = matches.filter((m) => m.stage === "knockout");
  const koRounds = Array.from(new Set(koMatches.map((m) => Number(m.round || 1)))).sort((a, b) => a - b);
  // A 3rd-place match fits once a round of exactly 2 matches (the semis) is decided.
  const semis = koRounds.map((r) => koMatches.filter((m) => Number(m.round || 1) === r)).find((ms) => ms.length === 2 && ms.every((m) => isDone(m) && m.winnerId));
  const has3rd = matches.some((m) => m.stage === "extra" && /3rd|third/i.test(m.roundName || ""));
  const add3rd = async () => {
    if (!semis) return;
    const losers = semis.map((m) => (m.winnerId === m.teamAId ? m.teamBId : m.teamAId));
    try {
      const sl = slots(1);
      await api("/add-matches", { leagueId, matches: [{ teamAId: losers[0], teamBId: losers[1], date: sl[0].date, startTime: sl[0].startTime, venue: venue.trim(), stage: "extra", roundName: "3rd place" }] });
    } catch (e: any) { Alert.alert("Couldn't add it", e.message); }
  };

  const schedule = (
    <View style={[s.band, { paddingTop: 4 }]}>
      <TouchableOpacity style={s.schedBox} activeOpacity={0.85} onPress={() => setShowGen((v) => !v)}>
        <Ionicons name="calendar-outline" size={20} color={GREEN} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.rowTitle} numberOfLines={1}>{schedSummary}</Text>
          <Text style={s.rowSub} numberOfLines={1}>{[timesSummary, venue || "Ground not set"].join(" · ")}</Text>
        </View>
        <Text style={s.linkTxt}>{showGen ? "Done" : "Change"}</Text>
      </TouchableOpacity>
      {showGen && (
        <View style={{ marginTop: 6 }}>
          <View style={s.btnRow}>
            <PickerField label="First match date" mode="date" value={firstDate} onChange={setFirstDate} style={{ flex: 1.3 }} />
            <PickerField label="First start time" mode="time" value={time} onChange={setTime} style={{ flex: 1 }} />
          </View>
          <Stepper label="Matches a day" value={perDay} min={1} max={6} onChange={setPerDay} />
          {perDay > 1 && <Stepper label="Gap between matches" value={slotMins} min={30} max={300} step={15} unit="min" onChange={setSlotMins} />}
          <Stepper label="Days between match days" value={gap} min={1} max={14} onChange={setGap} />
          <Field label="Ground" value={venue} onChangeText={setVenue} placeholder="Optional" />
          <Text style={s.helpTxt}>Used when you make fixtures or a knockout round. You can change any match later.</Text>
        </View>
      )}
    </View>
  );

  return (
    <Page>
      {hasKOView && !isKO && (
        <View style={s.band}>
          <Segment
            options={[{ key: "league", label: `${hasGroups ? "Group stage" : "League"} · ${groupMatches.length}` }, { key: "ko", label: `Knockouts${koMatches.length ? ` · ${koMatches.length}` : ""}` }]}
            value={view}
            onChange={(k) => setView(k as any)}
          />
        </View>
      )}

      {(view === "league" && !isKO) ? (
        <>
          {teams.length < 2 && <NoteBar tone="amber" text="Add at least 2 teams to make fixtures." />}
          {plan.ungrouped > 0 && <NoteBar tone="amber" text={`${plan.ungrouped} team${plan.ungrouped === 1 ? " is" : "s are"} not in a group yet, so they get no fixtures.`} />}
          {teams.length >= 2 && schedule}
          {teams.length >= 2 && (
            <View style={[s.band, s.bandRule, { paddingTop: 0 }]}>
              {plannedPairs.length > 0 ? (
                <Btn label={`Make ${plannedPairs.length} ${hasGroups ? "group" : "league"} match${plannedPairs.length === 1 ? "" : "es"}`} icon="sparkles-outline" busy={busy} onPress={generate} />
              ) : groupMatches.length > 0 ? (
                <View style={s.okLine}><Ionicons name="checkmark-circle" size={17} color={GREEN_DARK} /><Text style={s.okLineTxt}>All {groupMatches.length} {hasGroups ? "group" : "league"} matches are made</Text></View>
              ) : null}
            </View>
          )}

          {(groupMatches.length > 0 || matches.some((m) => m.stage === "extra")) && (
            <View style={s.chipBand}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingHorizontal: 20 }}>
                {chips.map((c) => (
                  <TouchableOpacity key={c.key} onPress={() => setFilter(c.key)} style={[s.chip, filter === c.key && s.chipOn]}>
                    <Text style={[s.chipTxt, filter === c.key && s.chipTxtOn]}>{c.label}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          {matches.length === 0 && teams.length >= 2 ? (
            <>
              <Gap />
              <View style={s.bandList}><Empty icon="calendar-outline" title="No fixtures yet" sub="Set the dates above and make every match in one tap." /></View>
            </>
          ) : byDay.length === 0 && groupMatches.length > 0 ? (
            <>
              <Gap />
              <View style={s.bandList}><Text style={s.emptyLine}>No match here.</Text></View>
            </>
          ) : byDay.map((d) => (
            <View key={d.day || "none"}>
              <Gap />
              <View style={s.bandList}>
                <SectionHead title={dayLabel(d.day)} right={d.day && d.day < today && d.list.every(isOver) ? "Done" : `${d.list.length} match${d.list.length === 1 ? "" : "es"}`} />
                {d.list.map((m) => <FixtureRow key={m.id} m={m} startOpen={focusMatch === m.id} />)}
              </View>
            </View>
          ))}

          {teams.length >= 2 && (
            <>
              <Gap />
              <View style={[s.band, { gap: 8 }]}>
                {showAdd ? (
                  <AddMatchForm
                    teams={teams} aId={aId} bId={bId} setAId={setAId} setBId={setBId}
                    mDate={mDate} setMDate={setMDate} mTime={mTime} setMTime={setMTime}
                    mVenue={mVenue} setMVenue={setMVenue} mLabel={mLabel} setMLabel={setMLabel}
                    saving={saving} onSave={addOne} onClose={() => setShowAdd(false)}
                  />
                ) : (
                  <Btn label="Add one match" icon="add" kind="ghost" onPress={() => setShowAdd(true)} />
                )}
                {matches.some((m) => m.status === "scheduled") && (
                  <Btn label="Rain delay: move upcoming matches" icon="rainy-outline" kind="ghost" onPress={rainDelay} />
                )}
              </View>
            </>
          )}
        </>
      ) : (
        <>
          {/* ── Knockouts ─────────────────────────────────────────────────── */}
          {hasGroups && !plan.groupStageDone && (
            <NoteBar tone="blue" text={`Knockouts open once every group match is finished. Top ${league?.qualifyPerGroup || 2} of each group go through.`} />
          )}
          {isKO && teams.length < 2 && <NoteBar tone="amber" text="Add at least 2 teams to make the bracket." />}

          {!!nextKO && (
            <>
              <View style={[s.band, s.bandRule]}>
                <View style={s.nsLabelRow}>
                  <View style={[s.dot8, { backgroundColor: GREEN }]} />
                  <Text style={[s.nsLabel, { color: GREEN }]}>Ready to make</Text>
                </View>
                <Text style={s.nsTitle}>{nextLabel}{pairs.length > 1 ? `s: ${pairs.length} matches` : ""}</Text>
                <Text style={s.nsSub}>
                  {ko.lastRound ? "Winners of the last round go through." : hasGroups ? "Group winners meet runners-up of another group." : "Teams are paired in order."}
                  {pairs.length > 1 ? " Tap Swap to change the pairs." : ""}
                  {nextKO.bye ? ` ${teamName(nextKO.bye)} gets a bye.` : ""}
                </Text>
              </View>
              <View style={s.bandList}>
                {pairs.map(([a, b], i) => (
                  <View key={`${a}-${b}`} style={s.todoRow}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.rowTitle} numberOfLines={1}>{teamName(a)} <Text style={{ color: MUTED, fontWeight: "400" }}>vs</Text> {teamName(b)}</Text>
                      <Text style={s.rowSub} numberOfLines={1}>{pairs.length > 1 ? `${nextLabel} ${i + 1} · ` : ""}{niceDate(slots(pairs.length)[i].date)}, {niceTime(slots(pairs.length)[i].startTime)}</Text>
                    </View>
                    {pairs.length > 1 && <SmallAction label="Swap" ghost onPress={() => swapPair(i)} />}
                  </View>
                ))}
              </View>
              {schedule}
              <View style={[s.band, { paddingTop: 0 }]}>
                <Btn label={`Make ${nextLabel.toLowerCase()}${pairs.length > 1 ? "s" : ""}`} icon="git-branch-outline" busy={busy} onPress={makeKnockoutRound} />
              </View>
            </>
          )}

          {plan.canMakeKO && ko.undecided.length > 0 && koMatches.length > 0 && (
            <NoteBar tone="amber" text={`Finish ${ko.undecided.length} match${ko.undecided.length === 1 ? "" : "es"} of this round to make the next one.`} />
          )}

          {!!ko.champion && (
            <View style={[s.band, s.bandRule, { alignItems: "center" }]}>
              <Ionicons name="trophy" size={30} color="#C99A2E" />
              <Text style={[s.nsTitle, { textAlign: "center" }]}>{teamName(ko.champion)} won the league</Text>
              {league?.status !== "completed" && (
                <Btn label="Mark league completed" onPress={() => onStatus("completed")} style={{ marginTop: 12, alignSelf: "stretch" }} />
              )}
            </View>
          )}

          {koRounds.length > 0 && (
            <>
              <Gap />
              <View style={s.bandList}>
                <SectionHead title="Bracket" right={`${koMatches.length} match${koMatches.length === 1 ? "" : "es"}`} />
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.bracket}>
                  {koRounds.map((r) => {
                    const list = koMatches.filter((m) => Number(m.round || 1) === r).sort((a, b) => Number(a.slot ?? 0) - Number(b.slot ?? 0));
                    const label = (list[0]?.roundName || `Round ${r}`).replace(/\s\d+$/, "");
                    return (
                      <View key={r} style={s.bracketCol}>
                        <Text style={s.bracketHead}>{label.toUpperCase()}</Text>
                        {list.map((m) => <BracketMatch key={m.id} m={m} />)}
                      </View>
                    );
                  })}
                  {!ko.champion && ko.lastRound > 0 && (() => {
                    const last = koMatches.filter((m) => Number(m.round || 1) === ko.lastRound).length;
                    const cols: { label: string; n: number }[] = [];
                    let n = Math.ceil(last / 2);
                    while (last > 1 && n >= 1) {
                      cols.push({ label: roundName(n * 2, ko.lastRound + cols.length + 1), n });
                      if (n === 1) break;
                      n = Math.ceil(n / 2);
                    }
                    return cols.map((c) => (
                      <View key={c.label} style={s.bracketCol}>
                        <Text style={s.bracketHead}>{c.label.toUpperCase()}</Text>
                        {Array.from({ length: c.n }, (_, i) => (
                          <View key={i} style={s.bMatch}>
                            <Text style={s.bTbd}>To be decided</Text>
                            <View style={s.bRule} />
                            <Text style={s.bTbd}>To be decided</Text>
                          </View>
                        ))}
                      </View>
                    ));
                  })()}
                </ScrollView>
              </View>
              <View style={s.bandList}>
                {koRounds.flatMap((r) => koMatches.filter((m) => Number(m.round || 1) === r)).map((m) => (
                  <FixtureRow key={m.id} m={m} startOpen={focusMatch === m.id} />
                ))}
              </View>
            </>
          )}

          {!!semis && !has3rd && (
            <>
              <Gap />
              <View style={[s.band, s.todoRowFlat]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.rowTitle}>Add a 3rd-place match</Text>
                  <Text style={s.rowSub}>Losers of the two semi-finals play</Text>
                </View>
                <SmallAction label="Add" onPress={add3rd} />
              </View>
            </>
          )}

          {matches.filter((m) => m.stage === "extra").length > 0 && isKO && (
            <>
              <Gap />
              <View style={s.bandList}>
                <SectionHead title="Other matches" right="" />
                {matches.filter((m) => m.stage === "extra").map((m) => <FixtureRow key={m.id} m={m} startOpen={focusMatch === m.id} />)}
              </View>
            </>
          )}

          <Gap />
          <View style={s.band}>
            <Text style={s.helpTxt}>If a knockout match is tied, pick who goes through (super over or toss) on the match row.</Text>
          </View>
        </>
      )}
    </Page>
  );
}

function BracketMatch({ m }: { m: any }) {
  const done = isDone(m);
  const side = (name: string, logo: string | null, score: any, wk: any, tid: string) => {
    const win = done && m.winnerId === tid;
    return (
      <View style={s.bSide}>
        <TeamCrest name={name} url={logo} size={20} />
        <Text style={[s.bName, win && { fontWeight: "700" }, done && !win && { color: MUTED }]} numberOfLines={1}>{name}</Text>
        {score !== undefined && score !== null && <Text style={s.bScore}>{score}{wk !== undefined && wk !== null ? `/${wk}` : ""}</Text>}
      </View>
    );
  };
  return (
    <View style={s.bMatch}>
      {side(m.teamAName, m.teamALogoUrl, m.scoreA, m.wicketsA, m.teamAId)}
      <View style={s.bRule} />
      {side(m.teamBName, m.teamBLogoUrl, m.scoreB, m.wicketsB, m.teamBId)}
      {m.status === "live" && <View style={s.bLive}><Text style={s.bLiveTxt}>LIVE</Text></View>}
    </View>
  );
}

/** One fixture: tap to edit date, time and ground; no result; delete; tie-break. */
function FixtureRow({ m, startOpen }: { m: any; startOpen?: boolean }) {
  const [open, setOpen]   = useState(!!startOpen);
  const [eDate, setEDate] = useState(m.date || "");
  const [eTime, setETime] = useState(m.startTime || "");
  const [eVenue, setEVenue] = useState(m.venue || "");
  const [busy, setBusy]   = useState(false);
  const tiedKO = m.stage === "knockout" && isDone(m) && !m.winnerId;
  const label = m.roundName || (m.group ? `Group ${m.group}` : "");

  useEffect(() => { if (open) { setEDate(m.date || ""); setETime(m.startTime || ""); setEVenue(m.venue || ""); } }, [open]);

  const save = async () => {
    setBusy(true);
    try {
      await api("/update-match", { matchId: m.id, date: eDate, startTime: eTime, venue: eVenue.trim() });
      setOpen(false);
    } catch (e: any) { Alert.alert("Couldn't save", e.message); }
    finally { setBusy(false); }
  };
  const setAbandoned = (on: boolean) => {
    Alert.alert(
      on ? "Mark as no result?" : "Put the match back?",
      on ? "Both teams get the no-result points." : "It goes back to the schedule.",
      [
        { text: "Cancel", style: "cancel" },
        { text: on ? "No result" : "Restore", onPress: async () => {
          try { await api("/update-match", { matchId: m.id, status: on ? "abandoned" : "scheduled" }); setOpen(false); }
          catch (e: any) { Alert.alert("Couldn't change it", e.message); }
        } },
      ]
    );
  };
  const remove = () => {
    const played = m.status === "live" || isDone(m);
    Alert.alert(
      "Delete this match?",
      played ? "It already has a score. The score is deleted too." : "It is removed from the schedule.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Delete", style: "destructive", onPress: async () => {
          try { await api("/delete-match", { matchId: m.id, force: played }); }
          catch (e: any) { Alert.alert("Couldn't delete", e.message); }
        } },
      ]
    );
  };
  const pickWinner = (winnerId: string) => {
    Alert.alert("Tie-break winner", `${winnerId === m.teamAId ? m.teamAName : m.teamBName} goes through?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Confirm", onPress: async () => {
        try { await api("/update-match", { matchId: m.id, winnerId }); }
        catch (e: any) { Alert.alert("Couldn't save", e.message); }
      } },
    ]);
  };

  const right = m.status === "live" ? <StatusPill status="live" />
    : m.status === "abandoned" ? <StatusPill status="abandoned" />
    : isDone(m) ? <Text style={s.fxResult} numberOfLines={2}>{m.result || "Finished"}</Text>
    : <Text style={[s.fxResult, !m.venue && { color: AMBER }]} numberOfLines={2}>{m.venue || "Ground not set"}</Text>;

  const winA = isDone(m) && m.winnerId === m.teamAId;
  const winB = isDone(m) && m.winnerId === m.teamBId;

  return (
    <View style={[s.fxWrap, open && { backgroundColor: "#FAFBFC" }]}>
      <TouchableOpacity style={s.fxRow} activeOpacity={0.8} onPress={() => setOpen((v) => !v)}>
        <View style={s.fxTimeCol}>
          <Text style={s.fxTime}>{m.startTime ? niceTime(m.startTime).replace(/ (AM|PM)$/, "") : "--"}</Text>
          <Text style={s.fxAmPm}>{m.startTime ? niceTime(m.startTime).slice(-2) : ""}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={s.fxTeam}>
            <TeamCrest name={m.teamAName} url={m.teamALogoUrl} size={22} />
            <Text style={[s.fxTeamTxt, winA && { fontWeight: "700" }]} numberOfLines={1}>{m.teamAName}</Text>
          </View>
          <View style={[s.fxTeam, { marginTop: 6 }]}>
            <TeamCrest name={m.teamBName} url={m.teamBLogoUrl} size={22} />
            <Text style={[s.fxTeamTxt, winB && { fontWeight: "700" }]} numberOfLines={1}>{m.teamBName}</Text>
          </View>
          {!!label && <Text style={s.fxLabel}>{label}</Text>}
        </View>
        <View style={{ width: 96, alignItems: "flex-end" }}>{right}</View>
        <Ionicons name={open ? "chevron-up" : "ellipsis-vertical"} size={16} color={FAINT} style={{ marginLeft: 4 }} />
      </TouchableOpacity>

      {tiedKO && (
        <View style={s.tieBox}>
          <Text style={s.tieTxt}>Tied. Who goes through (super over or toss)?</Text>
          <View style={s.btnRow}>
            <Btn label={m.teamAName} small kind="ghost" onPress={() => pickWinner(m.teamAId)} style={{ flex: 1 }} />
            <Btn label={m.teamBName} small kind="ghost" onPress={() => pickWinner(m.teamBId)} style={{ flex: 1 }} />
          </View>
        </View>
      )}

      {open && (
        <View style={{ marginTop: 12 }}>
          {m.status === "scheduled" && (
            <>
              <View style={s.btnRow}>
                <PickerField label="Date" mode="date" value={eDate} onChange={setEDate} style={{ flex: 1.3 }} />
                <PickerField label="Time" mode="time" value={eTime} onChange={setETime} style={{ flex: 1 }} />
              </View>
              <Field label="Ground" value={eVenue} onChangeText={setEVenue} placeholder="Choose a ground" />
            </>
          )}
          <View style={[s.btnRow, { marginTop: 4 }]}>
            {m.status === "scheduled" && <Btn label="Save" small busy={busy} onPress={save} style={{ flex: 1 }} />}
            {m.status === "abandoned"
              ? <Btn label="Restore" small kind="ghost" onPress={() => setAbandoned(false)} style={{ flex: 1 }} />
              : m.status === "scheduled" && <Btn label="No result" small kind="ghostAmber" onPress={() => setAbandoned(true)} style={{ flex: 1 }} />}
            <Btn label="Delete" small kind="ghostDanger" onPress={remove} style={{ flex: 1 }} />
          </View>
        </View>
      )}
    </View>
  );
}

function AddMatchForm(p: {
  teams: any[]; aId: string; bId: string; setAId: (v: string) => void; setBId: (v: string) => void;
  mDate: string; setMDate: (v: string) => void; mTime: string; setMTime: (v: string) => void;
  mVenue: string; setMVenue: (v: string) => void; mLabel: string; setMLabel: (v: string) => void;
  saving: boolean; onSave: () => void; onClose: () => void;
}) {
  return (
    <View>
      <View style={s.formHead}>
        <Text style={s.sectionTitle}>New match</Text>
        <TouchableOpacity onPress={p.onClose} hitSlop={10}><Ionicons name="close" size={22} color={MUTED} /></TouchableOpacity>
      </View>
      <TeamPicker label="Team A" teams={p.teams} value={p.aId} onPick={p.setAId} />
      <TeamPicker label="Team B" teams={p.teams} value={p.bId} onPick={p.setBId} />
      <View style={s.btnRow}>
        <PickerField label="Date" mode="date" value={p.mDate} onChange={p.setMDate} style={{ flex: 1.3 }} />
        <PickerField label="Time" mode="time" value={p.mTime} onChange={p.setMTime} style={{ flex: 1 }} />
      </View>
      <Field label="Ground" value={p.mVenue} onChangeText={p.setMVenue} placeholder="Optional" />
      <Field label="Label (optional)" value={p.mLabel} onChangeText={p.setMLabel} placeholder="e.g. Eliminator, Friendly" />
      <Btn label="Save match" busy={p.saving} onPress={p.onSave} style={{ marginTop: 4 }} />
    </View>
  );
}

function TeamPicker({ label, teams, value, onPick }: { label: string; teams: any[]; value: string; onPick: (id: string) => void }) {
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>{label}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {teams.map((t) => {
          const on = value === t.id;
          return (
            <TouchableOpacity key={t.id} style={[s.chip, on && s.chipOn]} activeOpacity={0.85} onPress={() => onPick(t.id)}>
              <Text style={[s.chipTxt, on && s.chipTxtOn]} numberOfLines={1}>{t.name}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

// =============================================================================
// LIVE
// =============================================================================
function LiveTab({
  league, matches, cricket, focusMatch, onStatus, onScore, onViewMatch,
}: {
  league: any; matches: any[]; cricket: boolean; focusMatch: string | null;
  onStatus: (status: string) => void; onScore: (m: any) => void; onViewMatch: (id: string) => void;
}) {
  const today = todayStr();
  const [openQR, setOpenQR] = useState<string | null>(focusMatch);
  const [showAll, setShowAll] = useState(false);
  const live     = matches.filter((m) => m.status === "live");
  const waiting  = matches.filter((m) => m.status === "scheduled" && m.date && m.date < today);
  const upcoming = matches.filter((m) => m.status === "scheduled" && !(m.date && m.date < today)).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const done     = matches.filter(isOver).sort((a, b) => sortKey(b).localeCompare(sortKey(a)));
  const shownDone = showAll ? done : done.slice(0, 5);

  return (
    <Page>
      {league.status === "completed" && (
        <View style={[s.band, s.bandRule]}>
          <Text style={s.rowTitle}>This league is completed</Text>
          <Text style={s.rowSub}>Reopen it to keep scoring.</Text>
          <Btn label="Reopen the league" icon="refresh" kind="ghost" onPress={() => onStatus("ongoing")} style={{ marginTop: 10 }} />
        </View>
      )}

      {live.map((m) => (
        <View key={m.id}>
          <View style={s.band}>
            <View style={s.rowMeta}>
              <StatusPill status="live" />
              <Text style={s.metaTxt} numberOfLines={1}>{[m.roundName || (m.group ? `Group ${m.group}` : ""), m.venue].filter(Boolean).join(" · ")}</Text>
            </View>
            <View style={s.liveTeam}>
              <TeamCrest name={m.teamAName} url={m.teamALogoUrl} size={40} />
              <Text style={s.liveName} numberOfLines={1}>{m.teamAName}</Text>
              <Text style={s.liveScore}>{m.scoreA ?? "–"}{m.wicketsA !== undefined && m.wicketsA !== null ? `/${m.wicketsA}` : ""}</Text>
            </View>
            {!!m.oversA && <Text style={s.liveOv}>{m.oversA} overs</Text>}
            <View style={s.liveTeam}>
              <TeamCrest name={m.teamBName} url={m.teamBLogoUrl} size={40} />
              <Text style={s.liveName} numberOfLines={1}>{m.teamBName}</Text>
              <Text style={s.liveScore}>{m.scoreB ?? "–"}{m.wicketsB !== undefined && m.wicketsB !== null ? `/${m.wicketsB}` : ""}</Text>
            </View>
            {!!m.oversB && <Text style={s.liveOv}>{m.oversB} overs</Text>}
            {!!m.liveSummary && <Text style={[s.rowSub, { marginTop: 10 }]}>{m.liveSummary}</Text>}
            <View style={[s.btnRow, { marginTop: 12 }]}>
              <Btn label={cricket ? "Continue scoring" : "Update score"} icon="play" kind="live" onPress={() => onScore(m)} style={{ flex: 2 }} />
              <Btn label="View" kind="ghost" onPress={() => onViewMatch(m.id)} style={{ flex: 1 }} />
            </View>
          </View>
          <Gap />
        </View>
      ))}

      {live.length === 0 && (
        <View style={[s.band, s.bandRule]}>
          <Text style={s.rowTitle}>No match is live right now</Text>
          <Text style={s.rowSub}>{cricket ? "Start scoring a match below. The table and player stats update when it finishes." : "Enter the score of a match below. The table updates on its own."}</Text>
        </View>
      )}

      {waiting.length > 0 && (
        <>
          <Gap />
          <View style={s.bandList}>
            <View style={s.headInline}>
              <Text style={s.sectionTitle}>Waiting for result</Text>
              <View style={[s.countPill, { backgroundColor: RED_TINT }]}><Text style={[s.countPillTxt, { color: LIVE_RED }]}>{waiting.length}</Text></View>
            </View>
            {waiting.map((m) => (
              <View key={m.id} style={s.rowPad}>
                <Text style={s.rowTitle} numberOfLines={2}>{m.teamAName} vs {m.teamBName}</Text>
                <Text style={s.rowSub}>{niceDate(m.date)} · not scored in the app</Text>
                {openQR === m.id && cricket ? (
                  <QuickResult m={m} onDone={() => setOpenQR(null)} />
                ) : (
                  <View style={[s.btnRow, { marginTop: 10 }]}>
                    {cricket && <Btn label="Quick result" small onPress={() => setOpenQR(m.id)} style={{ flex: 1 }} />}
                    <Btn label={cricket ? "Score ball by ball" : "Enter score"} small kind="ghost" onPress={() => onScore(m)} style={{ flex: 1 }} />
                  </View>
                )}
              </View>
            ))}
          </View>
        </>
      )}

      <Gap />
      <View style={s.bandList}>
        <SectionHead title="Up next" right={upcoming.length ? `${upcoming.length}` : ""} />
        {upcoming.length === 0 ? (
          <Text style={s.emptyLine}>No matches left to play.</Text>
        ) : upcoming.slice(0, 8).map((m) => (
          <View key={m.id} style={s.timeRow}>
            <View style={{ width: 62 }}>
              <Text style={s.timeColSm}>{m.date === today ? "Today" : m.date ? niceDate(m.date, false) : "No date"}</Text>
              <Text style={s.tinyMuted}>{niceTime(m.startTime)}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.rowTitle} numberOfLines={1}>{m.teamAName} vs {m.teamBName}</Text>
              <Text style={s.rowSub} numberOfLines={1}>{[m.roundName || (m.group ? `Group ${m.group}` : ""), m.venue].filter(Boolean).join(" · ") || "Scheduled"}</Text>
            </View>
            <SmallAction label="Start" onPress={() => onScore(m)} />
          </View>
        ))}
      </View>

      {done.length > 0 && (
        <>
          <Gap />
          <View style={s.bandList}>
            <SectionHead title="Finished" right={`${done.length}`} />
            {shownDone.map((m) => (
              <View key={m.id}>
                <TouchableOpacity style={s.todoRow} activeOpacity={0.8} onPress={() => onViewMatch(m.id)}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>{m.teamAName} vs {m.teamBName}</Text>
                    <Text style={s.rowSub} numberOfLines={1}>{[m.date ? niceDate(m.date, false) : "", m.result || (m.status === "abandoned" ? "No result" : "Finished")].filter(Boolean).join(" · ")}</Text>
                  </View>
                  {m.status !== "abandoned" && (
                    <SmallAction label="Edit" ghost onPress={() => (m.quickResult && cricket ? setOpenQR(openQR === m.id ? null : m.id) : onScore(m))} />
                  )}
                </TouchableOpacity>
                {openQR === m.id && m.quickResult && (
                  <View style={{ paddingHorizontal: 20, paddingBottom: 14 }}><QuickResult m={m} onDone={() => setOpenQR(null)} /></View>
                )}
              </View>
            ))}
            {done.length > 5 && (
              <TouchableOpacity style={s.moreRow} onPress={() => setShowAll((v) => !v)}>
                <Text style={s.linkTxt}>{showAll ? "Show less" : `See all ${done.length}`}</Text>
              </TouchableOpacity>
            )}
          </View>
        </>
      )}
    </Page>
  );
}

/** Team totals for a match scored on paper (cricket). */
function QuickResult({ m, onDone }: { m: any; onDone: () => void }) {
  const [first, setFirst] = useState<string>(m.battingTeam || m.teamAId);
  const [rA, setRA] = useState(m.scoreA !== undefined && m.scoreA !== null ? String(m.scoreA) : "");
  const [wA, setWA] = useState(m.wicketsA !== undefined && m.wicketsA !== null ? String(m.wicketsA) : "");
  const [oA, setOA] = useState(m.oversA || "");
  const [rB, setRB] = useState(m.scoreB !== undefined && m.scoreB !== null ? String(m.scoreB) : "");
  const [wB, setWB] = useState(m.wicketsB !== undefined && m.wicketsB !== null ? String(m.wicketsB) : "");
  const [oB, setOB] = useState(m.oversB || "");
  const [busy, setBusy] = useState(false);

  const n = (v: string) => (v.trim() === "" ? NaN : Number(v));
  const ok = [rA, wA, rB, wB].every((v) => Number.isFinite(n(v))) && /^\d{1,3}(\.[0-5])?$/.test(oA.trim()) && /^\d{1,3}(\.[0-5])?$/.test(oB.trim());
  let preview = "";
  if (ok) {
    const aFirst = first === m.teamAId;
    const [fS, cS, cW] = aFirst ? [n(rA), n(rB), n(wB)] : [n(rB), n(rA), n(wA)];
    const fN = aFirst ? m.teamAName : m.teamBName, cN = aFirst ? m.teamBName : m.teamAName;
    preview = fS > cS ? `${fN} won by ${fS - cS} run${fS - cS === 1 ? "" : "s"}`
      : cS > fS ? `${cN} won by ${Math.max(0, 10 - cW)} wicket${10 - cW === 1 ? "" : "s"}` : "Match tied";
  }

  const save = async () => {
    if (!ok) return Alert.alert("Check the score", "Fill runs, wickets and overs for both teams. Overs like 19.4.");
    setBusy(true);
    try {
      await api("/update-match", {
        matchId: m.id,
        quickResult: { battedFirst: first, scoreA: n(rA), wicketsA: n(wA), oversA: oA.trim(), scoreB: n(rB), wicketsB: n(wB), oversB: oB.trim() },
      });
      onDone();
    } catch (e: any) { Alert.alert("Couldn't save", e.message); }
    finally { setBusy(false); }
  };
  const noResult = () => {
    Alert.alert("Mark as no result?", "Both teams get the no-result points.", [
      { text: "Cancel", style: "cancel" },
      { text: "No result", onPress: async () => {
        try { await api("/update-match", { matchId: m.id, status: "abandoned" }); onDone(); }
        catch (e: any) { Alert.alert("Couldn't change it", e.message); }
      } },
    ]);
  };

  const line = (name: string, r: string, setR: any, w: string, setW: any, o: string, setO: any) => (
    <View style={s.qrLine}>
      <Text style={s.qrName} numberOfLines={2}>{name}</Text>
      <QRBox label="Runs" value={r} onChange={setR} />
      <QRBox label="Wkts" value={w} onChange={setW} />
      <QRBox label="Overs" value={o} onChange={setO} decimal />
    </View>
  );

  return (
    <View style={{ marginTop: 12 }}>
      <Text style={s.fieldLabel}>Batted first</Text>
      <Segment
        options={[{ key: m.teamAId, label: m.teamAName }, { key: m.teamBId, label: m.teamBName }]}
        value={first}
        onChange={setFirst}
      />
      {line(m.teamAName, rA, setRA, wA, setWA, oA, setOA)}
      {line(m.teamBName, rB, setRB, wB, setWB, oB, setOB)}
      {!!preview && <Text style={s.qrPreview}>{preview}</Text>}
      <View style={[s.btnRow, { marginTop: 12 }]}>
        <Btn label="Save result" busy={busy} onPress={save} style={{ flex: 2 }} />
        {m.status === "scheduled" && <Btn label="No result" kind="ghostAmber" onPress={noResult} style={{ flex: 1 }} />}
        <Btn label="Cancel" kind="ghost" onPress={onDone} style={{ flex: 1 }} />
      </View>
      <Text style={s.helpTxt}>For a match scored on paper. The table updates; player stats are not counted.</Text>
    </View>
  );
}

function QRBox({ label, value, onChange, decimal }: { label: string; value: string; onChange: (v: string) => void; decimal?: boolean }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.qrLabel}>{label}</Text>
      <TextInput
        style={s.qrInput}
        value={value}
        onChangeText={(t) => onChange(t.replace(decimal ? /[^\d.]/g : /\D/g, ""))}
        keyboardType={decimal ? "decimal-pad" : "number-pad"}
        maxLength={decimal ? 5 : 3}
      />
    </View>
  );
}

// =============================================================================
// TABLE
// =============================================================================
function TableTab({ league, teams, matches, hasGroups, groupNames, onRules }: {
  league: any; teams: any[]; matches: any[]; hasGroups: boolean; groupNames: string[]; onRules: () => void;
}) {
  const rows = computeTable(teams, matches, league);
  const q = Number(league?.qualifyPerGroup || 2);
  const sections = hasGroups
    ? groupNames.map((g) => ({ key: g, title: `Group ${g}`, rows: rows.filter((r) => r.group === g) }))
    : [{ key: "all", title: "Points table", rows }];
  const shotRef = useRef<any>(null);
  const [sharing, setSharing] = useState(false);
  const [adjOpen, setAdjOpen] = useState(false);
  const adjusted = rows.filter((r) => r.adj);
  const liveCount = matches.filter((m) => m.status === "live").length;

  const share = async () => {
    try {
      setSharing(true);
      await new Promise((r) => setTimeout(r, 250));
      const uri = await shotRef.current?.capture?.();
      if (!uri) throw new Error("capture failed");
      await Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: "Share points table" });
    } catch {
      Alert.alert("Could not share", "Please try again.");
    } finally { setSharing(false); }
  };

  return (
    <Page>
      <View style={[s.band, s.todoRowFlat, s.bandRule]}>
        <Text style={[s.rowSub, { flex: 1, marginTop: 0 }]}>
          Win {league?.pointsWin ?? 2} pts · No result {league?.pointsDraw ?? 1} pt{hasGroups ? ` · Top ${q} go through` : ""}{liveCount ? " · live match not counted yet" : ""}
        </Text>
        <TouchableOpacity onPress={onRules} hitSlop={8}><Text style={s.linkTxt}>Rules</Text></TouchableOpacity>
      </View>

      <ViewShot ref={shotRef} options={{ format: "png", quality: 1 }} style={{ backgroundColor: PAGE_BG }}>
        {sharing && (
          <View style={[s.band, { paddingBottom: 6 }]}>
            <Text style={s.sectionTitle}>{league?.name}</Text>
            <Text style={s.rowSub}>Points table · {niceDate(todayStr())} · PlayOn</Text>
          </View>
        )}
        {sections.map((sec, si) => (
          <View key={sec.key}>
            {si > 0 && <Gap />}
            <View style={s.bandList}>
              <SectionHead title={sec.title} right={hasGroups ? `Top ${q} go through` : ""} />
              <View style={s.tblHead}>
                <Text style={[s.tblTeam, s.tblHeadTxt, { paddingLeft: 22 }]}>TEAM</Text>
                {["P", "W", "L", "NR"].map((h) => <Text key={h} style={[s.tblCell, s.tblHeadTxt]}>{h}</Text>)}
                <Text style={[s.tblCell, s.tblWide, s.tblHeadTxt]}>NRR</Text>
                <Text style={[s.tblCell, s.tblHeadTxt, s.tblPtsCol]}>PTS</Text>
              </View>
              {sec.rows.length === 0 ? (
                <Text style={s.emptyLine}>No teams here yet.</Text>
              ) : sec.rows.map((r, i) => {
                const through = hasGroups && i < q && r.p > 0;
                return (
                  <View key={r.id} style={[s.tblRow, through && { backgroundColor: "#F4FBF6" }]}>
                    <View style={[s.tblTeam, { flexDirection: "row", alignItems: "center", gap: 8 }]}>
                      <Text style={[s.tblPos, through && { color: GREEN_DARK }]}>{i + 1}</Text>
                      <TeamCrest name={r.name} url={r.logoUrl} size={24} />
                      <Text style={s.tblName} numberOfLines={1}>{r.name}{r.adj ? " *" : ""}</Text>
                    </View>
                    <Text style={s.tblCell}>{r.p}</Text>
                    <Text style={s.tblCell}>{r.w}</Text>
                    <Text style={s.tblCell}>{r.l}</Text>
                    <Text style={s.tblCell}>{r.d + r.nr}</Text>
                    <Text style={[s.tblCell, s.tblWide]}>{`${r.nrr >= 0 ? "+" : ""}${r.nrr.toFixed(2)}`}</Text>
                    <Text style={[s.tblCell, s.tblPtsCol, s.tblPts]}>{r.pts}</Text>
                  </View>
                );
              })}
            </View>
          </View>
        ))}
        {adjusted.length > 0 && (
          <View style={[s.band, { paddingTop: 10 }]}>
            {adjusted.map((r) => (
              <Text key={r.id} style={s.rowSub}>* {r.name}: {r.adj > 0 ? "+" : ""}{r.adj} pts{r.adjNote ? ` (${r.adjNote})` : ""}</Text>
            ))}
          </View>
        )}
      </ViewShot>

      {hasGroups && (
        <>
          <Gap />
          <View style={[s.band, s.todoRowFlat]}>
            <View style={[s.legendBox]} />
            <Text style={[s.rowSub, { marginTop: 0, flex: 1 }]}>Green rows are going through to the knockouts</Text>
          </View>
        </>
      )}

      <Gap />
      <View style={[s.band, { gap: 8 }]}>
        {adjOpen ? (
          <AdjustPoints teams={teams} onClose={() => setAdjOpen(false)} />
        ) : (
          <Btn label="Adjust points (penalty or bonus)" icon="create-outline" kind="ghost" onPress={() => setAdjOpen(true)} disabled={!teams.length} />
        )}
        <Btn label="Share table as image" icon="share-social-outline" kind="ghost" busy={sharing} onPress={share} disabled={!teams.length} />
      </View>
    </Page>
  );
}

function AdjustPoints({ teams, onClose }: { teams: any[]; onClose: () => void }) {
  const [tid, setTid] = useState(teams[0]?.id || "");
  const team = teams.find((t) => t.id === tid);
  const [val, setVal] = useState(Number(team?.pointsAdjust || 0));
  const [note, setNote] = useState(team?.pointsAdjustNote || "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setVal(Number(team?.pointsAdjust || 0)); setNote(team?.pointsAdjustNote || ""); }, [tid]);

  const save = async () => {
    if (!tid) return;
    if (val !== 0 && !note.trim()) return Alert.alert("Add a reason", "Players see the reason under the table, e.g. Slow over rate.");
    setBusy(true);
    try {
      await api("/update-team", { teamId: tid, pointsAdjust: val, pointsAdjustNote: val ? note.trim() : "" });
      onClose();
    } catch (e: any) { Alert.alert("Couldn't save", e.message); }
    finally { setBusy(false); }
  };

  return (
    <View>
      <View style={s.formHead}>
        <Text style={s.sectionTitle}>Adjust points</Text>
        <TouchableOpacity onPress={onClose} hitSlop={10}><Ionicons name="close" size={22} color={MUTED} /></TouchableOpacity>
      </View>
      <TeamPicker label="Team" teams={teams} value={tid} onPick={setTid} />
      <Stepper label="Points to add or take away" value={val} min={-50} max={50} signed onChange={setVal} />
      <Field label="Reason" value={note} onChangeText={setNote} placeholder="e.g. Slow over rate, walkover" />
      <Btn label={val === 0 ? "Remove adjustment" : "Save"} busy={busy} onPress={save} style={{ marginTop: 4 }} />
    </View>
  );
}

// =============================================================================
// SHARED BITS
// =============================================================================
function Gap() { return <View style={{ height: 8 }} />; }

function SectionHead({ title, right }: { title: string; right?: string }) {
  return (
    <View style={s.sectionHead}>
      <Text style={s.sectionTitle} numberOfLines={1}>{title}</Text>
      {!!right && <Text style={s.sectionRight} numberOfLines={1}>{right}</Text>}
    </View>
  );
}

type BtnKind = "primary" | "live" | "ghost" | "ghostDanger" | "ghostAmber";
function Btn({ label, icon, onPress, kind = "primary", busy, small, style, disabled }: {
  label: string; icon?: any; onPress: () => void; kind?: BtnKind; busy?: boolean; small?: boolean; style?: any; disabled?: boolean;
}) {
  const solid = kind === "primary" || kind === "live";
  const bg = kind === "primary" ? GREEN : kind === "live" ? LIVE_RED : CARD;
  const fg = solid ? "#FFFFFF" : kind === "ghostDanger" ? LIVE_RED : kind === "ghostAmber" ? AMBER : INK;
  return (
    <TouchableOpacity
      collapsable={false}
      style={[s.btn, small && s.btnSm, { backgroundColor: bg }, !solid && s.btnGhost, (busy || disabled) && { opacity: 0.55 }, style]}
      activeOpacity={0.85}
      onPress={onPress}
      disabled={busy || disabled}
    >
      {busy ? <ActivityIndicator color={fg} /> : (
        <>
          {!!icon && <Ionicons name={icon} size={small ? 15 : 17} color={fg} />}
          <Text style={[s.btnTxt, small && { fontSize: 13 }, { color: fg }]} numberOfLines={1}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

function SmallAction({ label, onPress, ghost }: { label: string; onPress: () => void; ghost?: boolean }) {
  return (
    <TouchableOpacity onPress={onPress} style={[s.smallAct, ghost && s.smallActGhost]} activeOpacity={0.85}>
      <Text style={[s.smallActTxt, ghost && { color: SECONDARY }]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

function Segment({ options, value, onChange }: { options: { key: string; label: string }[]; value: string; onChange: (k: string) => void }) {
  return (
    <View style={s.seg}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <TouchableOpacity key={o.key} style={[s.segBtn, on && s.segBtnOn]} activeOpacity={0.85} onPress={() => onChange(o.key)}>
            <Text style={[s.segTxt, on && s.segTxtOn]} numberOfLines={1}>{o.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

function Stepper({ label, value, min, max, step = 1, unit, signed, onChange }: {
  label: string; value: number; min: number; max: number; step?: number; unit?: string; signed?: boolean; onChange: (v: number) => void;
}) {
  const shown = `${signed && value > 0 ? "+" : ""}${value}${unit ? ` ${unit}` : ""}`;
  return (
    <View style={s.stepperRow}>
      <Text style={[s.rowTitle, { flex: 1, fontWeight: "400" }]}>{label}</Text>
      <TouchableOpacity style={s.stepBtn} onPress={() => onChange(Math.max(min, value - step))} disabled={value <= min} accessibilityLabel={`Less ${label}`}>
        <Ionicons name="remove" size={18} color={value <= min ? FAINT : INK} />
      </TouchableOpacity>
      <Text style={s.stepVal}>{shown}</Text>
      <TouchableOpacity style={s.stepBtn} onPress={() => onChange(Math.min(max, value + step))} disabled={value >= max} accessibilityLabel={`More ${label}`}>
        <Ionicons name="add" size={18} color={value >= max ? FAINT : INK} />
      </TouchableOpacity>
    </View>
  );
}

function Num({ n, label, green }: { n: number | string; label: string; green?: boolean }) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text style={[s.numVal, green && { color: GREEN_DARK }]}>{n}</Text>
      <Text style={s.numLabel}>{label}</Text>
    </View>
  );
}

function StatusPill({ status }: { status: string }) {
  const cfg =
    status === "live"                               ? { label: "LIVE",      bg: LIVE_RED,   fg: "#FFFFFF" } :
    status === "finished" || status === "completed" ? { label: "DONE",      bg: "#ECEEF1",  fg: SECONDARY } :
    status === "abandoned"                          ? { label: "NO RESULT", bg: AMBER_TINT, fg: AMBER } :
                                                      { label: "SCHEDULED", bg: GREEN_TINT, fg: GREEN_DARK };
  return (
    <View style={[s.pill, { backgroundColor: cfg.bg }]}>
      <Text style={[s.pillTxt, { color: cfg.fg }]}>{cfg.label}</Text>
    </View>
  );
}

function NoteBar({ tone, text }: { tone: "amber" | "green" | "blue"; text: string }) {
  const c = tone === "amber" ? { bg: AMBER_TINT, fg: "#8A5300", icon: "warning-outline" }
    : tone === "green" ? { bg: GREEN_TINT, fg: GREEN_DARK, icon: "checkmark-circle-outline" }
    : { bg: "#EEF4FF", fg: "#1D4ED8", icon: "information-circle-outline" };
  return (
    <View style={[s.noteBar, { backgroundColor: c.bg }]}>
      <Ionicons name={c.icon as any} size={18} color={c.fg} />
      <Text style={[s.noteTxt, { color: c.fg }]}>{text}</Text>
    </View>
  );
}

function Field({ label, value, onChangeText, placeholder, keyboardType }: {
  label: string; value: string; onChangeText: (t: string) => void; placeholder?: string; keyboardType?: any;
}) {
  return (
    <View style={s.fieldWrap}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TextInput
        style={s.input}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={FAINT}
        keyboardType={keyboardType}
      />
    </View>
  );
}

/** Date or time box that opens the phone's picker. Stores YYYY-MM-DD / HH:MM. */
function PickerField({ label, mode, value, onChange, style }: {
  label: string; mode: "date" | "time"; value: string; onChange: (v: string) => void; style?: any;
}) {
  const [show, setShow] = useState(false);
  // The web picker only does dates: type the time there.
  if (mode === "time" && Platform.OS === "web") {
    return (
      <View style={[s.fieldWrap, style]}>
        <Text style={s.fieldLabel}>{label}</Text>
        <TextInput style={s.input} value={value} onChangeText={onChange} placeholder="16:00" placeholderTextColor={FAINT} />
      </View>
    );
  }
  const current = (() => {
    if (mode === "date") return toDate(value) || new Date();
    const d = new Date();
    if (TIME_RE.test(value)) { const [h, m] = value.split(":").map(Number); d.setHours(h, m, 0, 0); }
    else d.setHours(16, 0, 0, 0);
    return d;
  })();
  const shown = mode === "date" ? (value ? niceDate(value) : "Pick a date") : (value ? niceTime(value) : "Pick a time");
  return (
    <View style={[s.fieldWrap, style]}>
      <Text style={s.fieldLabel}>{label}</Text>
      <TouchableOpacity style={s.pickBox} activeOpacity={0.85} onPress={() => setShow(true)}>
        <Text style={[s.pickTxt, !value && { color: FAINT }]} numberOfLines={1}>{shown}</Text>
        <Ionicons name={mode === "date" ? "calendar-outline" : "time-outline"} size={16} color={MUTED} />
      </TouchableOpacity>
      {show && (
        <DateTimePicker
          value={current}
          mode={mode}
          onChange={(e: any, d?: Date) => {
            setShow(false);
            if (e?.type !== "set" || !d) return;
            onChange(mode === "date" ? fromDate(d) : `${pad2(d.getHours())}:${pad2(d.getMinutes())}`);
          }}
        />
      )}
    </View>
  );
}

function Empty({ icon, title, sub }: { icon: any; title: string; sub?: string }) {
  return (
    <View style={s.empty}>
      <Ionicons name={icon} size={30} color={FAINT} />
      <Text style={s.emptyTitle}>{title}</Text>
      {!!sub && <Text style={s.emptySub}>{sub}</Text>}
    </View>
  );
}

// =============================================================================
// STYLES
// =============================================================================
const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: HEADER },
  center: { alignItems: "center", justifyContent: "center" },

  // Header
  header:     { backgroundColor: HEADER, paddingHorizontal: 20, paddingTop: Platform.OS === "android" ? (StatusBar.currentHeight || 0) + 10 : 10, paddingBottom: 12 },
  headRow:    { flexDirection: "row", alignItems: "center", gap: 10 },
  backBtn:    { width: 32, height: 40, marginLeft: -8, alignItems: "center", justifyContent: "center" },
  headTitle:  { color: "#FFFFFF", fontSize: 17, fontWeight: "600" },
  headSub:    { color: HEAD_MUTED, fontSize: 12.5, marginTop: 1 },
  headBtn:    { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: HEADER_LN, backgroundColor: HEADER_2, alignItems: "center", justifyContent: "center" },
  headMeta:   { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12 },
  headChip:   { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6 },
  headChipTxt:{ fontSize: 11.5, fontWeight: "600" },
  headMetaTxt:{ color: HEAD_MUTED, fontSize: 12.5, flex: 1 },
  progTrack:  { height: 4, borderRadius: 2, backgroundColor: "#222930", marginTop: 10, overflow: "hidden" },
  progFill:   { height: 4, borderRadius: 2, backgroundColor: TAB_LINE },

  // Tabs (sticky)
  tabBar: { backgroundColor: HEADER, borderBottomWidth: 1, borderBottomColor: "#1C2228" },
  tabRow: { paddingHorizontal: 20, gap: 22 },
  tab:    { paddingVertical: 12, borderBottomWidth: 3, borderBottomColor: "transparent", flexDirection: "row", alignItems: "center" },
  tabOn:  { borderBottomColor: TAB_LINE },
  tabTxt: { color: HEAD_MUTED, fontSize: 14, fontWeight: "500" },
  tabTxtOn: { color: "#FFFFFF", fontWeight: "600" },
  liveDot:{ width: 6, height: 6, borderRadius: 3, backgroundColor: "#FF4D5E", marginLeft: 5 },

  // Bands
  band:     { backgroundColor: CARD, paddingHorizontal: 20, paddingVertical: 16 },
  bandList: { backgroundColor: CARD, paddingTop: 14, paddingBottom: 4 },
  bandRule: { borderBottomWidth: 1, borderBottomColor: LINE },
  sectionHead:  { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", paddingHorizontal: 20, paddingBottom: 8, gap: 10 },
  sectionTitle: { fontSize: 15, fontWeight: "600", color: INK },
  sectionRight: { fontSize: 12.5, color: MUTED, flexShrink: 1 },
  headInline:   { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 20, paddingBottom: 8 },
  countPill:    { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 9 },
  countPillTxt: { fontSize: 11, fontWeight: "700" },
  helpTxt:      { fontSize: 12.5, color: MUTED, marginTop: 8, lineHeight: 18 },

  // Next step
  nsLabelRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  nsLabel:    { fontSize: 12, fontWeight: "600" },
  nsTitle:    { fontSize: 16, fontWeight: "600", color: INK, marginTop: 6 },
  nsSub:      { fontSize: 13, color: MUTED, marginTop: 3, lineHeight: 19 },
  dot8:       { width: 8, height: 8, borderRadius: 4 },

  // Quick actions
  quickGrid: { flexDirection: "row", gap: 8 },
  quickBtn:  { flex: 1, alignItems: "center", gap: 6, paddingVertical: 12, borderWidth: 1, borderColor: BORDER, borderRadius: 12 },
  quickTxt:  { fontSize: 12, fontWeight: "600", color: INK },

  // Rows
  rowPad:   { paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: LINE },
  rowMeta:  { flexDirection: "row", alignItems: "center", gap: 8 },
  metaTxt:  { fontSize: 12, color: MUTED, flex: 1 },
  rowTitle: { fontSize: 14, fontWeight: "500", color: INK },
  rowSub:   { fontSize: 12.5, color: MUTED, marginTop: 2 },
  timeRow:  { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: LINE },
  timeCol:  { width: 62, fontSize: 13, fontWeight: "600", color: INK },
  timeColSm:{ fontSize: 13, fontWeight: "600", color: INK },
  todoRow:  { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: LINE },
  todoRowFlat: { flexDirection: "row", alignItems: "center", gap: 12 },
  moreRow:  { paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: LINE },
  linkTxt:  { fontSize: 13, fontWeight: "600", color: GREEN },
  tinyMuted:{ fontSize: 11.5, color: MUTED },
  smallAct: { paddingHorizontal: 11, paddingVertical: 8, borderRadius: 8, backgroundColor: GREEN_TINT },
  smallActGhost: { backgroundColor: CARD, borderWidth: 1, borderColor: BORDER },
  smallActTxt:   { fontSize: 12.5, fontWeight: "600", color: GREEN_DARK },

  scoreLine: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10 },
  scoreName: { flex: 1, fontSize: 14, fontWeight: "500", color: INK },
  scoreVal:  { fontSize: 15, fontWeight: "600", color: INK },
  scoreOv:   { fontSize: 12, fontWeight: "400", color: MUTED },

  // Setup
  barTrack: { height: 6, borderRadius: 3, backgroundColor: LINE, overflow: "hidden" },
  barFill:  { height: 6, borderRadius: 3, backgroundColor: GREEN },
  stepRow:  { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 11, borderTopWidth: 1, borderTopColor: LINE },
  stepDone: { width: 26, height: 26, borderRadius: 13, backgroundColor: GREEN, alignItems: "center", justifyContent: "center" },
  stepTodo: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: BORDER, alignItems: "center", justifyContent: "center" },
  stepNum:  { fontSize: 12, fontWeight: "700", color: MUTED },

  // Segment
  seg:      { flexDirection: "row", backgroundColor: PAGE_BG, borderRadius: 10, padding: 3 },
  segBtn:   { flex: 1, height: 38, borderRadius: 8, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  segBtnOn: { backgroundColor: CARD, shadowColor: "#000", shadowOpacity: 0.08, shadowRadius: 2, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segTxt:   { fontSize: 13, fontWeight: "600", color: MUTED },
  segTxtOn: { color: INK },

  // Buttons
  btn:      { height: 46, borderRadius: 10, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 14 },
  btnSm:    { height: 40 },
  btnGhost: { borderWidth: 1, borderColor: BORDER },
  btnTxt:   { fontSize: 14, fontWeight: "600" },
  btnRow:   { flexDirection: "row", gap: 8 },

  // Teams
  searchBox:    { flexDirection: "row", alignItems: "center", gap: 8, height: 46, paddingHorizontal: 12, borderRadius: 10, backgroundColor: PAGE_BG },
  searchBoxLine:{ backgroundColor: CARD, borderWidth: 1.5, borderColor: GREEN },
  searchInput:  { flex: 1, fontSize: 16, color: INK, paddingVertical: 0 },
  numRow:   { flexDirection: "row", marginTop: 14, marginBottom: 14 },
  numVal:   { fontSize: 19, fontWeight: "600", color: INK },
  numLabel: { fontSize: 11.5, color: MUTED, marginTop: 1 },
  teamWrap: { paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: LINE },
  teamRow:  { flexDirection: "row", alignItems: "center", gap: 12 },
  teamName: { fontSize: 14.5, fontWeight: "500", color: INK },
  linkCount:{ fontSize: 12, fontWeight: "600", color: MUTED },
  playerRow:{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 9, borderTopWidth: 1, borderTopColor: LINE },
  avatar:   { width: 30, height: 30, borderRadius: 15, backgroundColor: "#EEF0F3", alignItems: "center", justifyContent: "center" },
  avatarTxt:{ fontSize: 11, fontWeight: "600", color: "#4B5563" },
  playerName: { fontSize: 13.5, fontWeight: "500", color: INK },
  capTag:   { fontSize: 11, fontWeight: "700", color: GREEN_DARK },
  pill:     { paddingHorizontal: 7, paddingVertical: 3, borderRadius: 6 },
  pillTxt:  { fontSize: 11, fontWeight: "700" },
  emptyLine:  { fontSize: 13, color: MUTED, paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: 1, borderTopColor: LINE },
  emptyLineSm:{ fontSize: 13, color: MUTED, paddingVertical: 10 },

  // Team sheet
  sheetBackdrop: { flex: 1, backgroundColor: "rgba(16,20,24,0.55)", justifyContent: "flex-end" },
  sheet:      { backgroundColor: CARD, borderTopLeftRadius: 18, borderTopRightRadius: 18, maxHeight: "92%", paddingHorizontal: 20, paddingTop: 10 },
  grabber:    { width: 40, height: 4, borderRadius: 2, backgroundColor: BORDER, alignSelf: "center", marginBottom: 10 },
  sheetHead:  { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  sheetTitle: { fontSize: 18, fontWeight: "600", color: INK },
  sheetFoot:  { flexDirection: "row", gap: 10, paddingVertical: 12, paddingBottom: Platform.OS === "ios" ? 28 : 14, borderTopWidth: 1, borderTopColor: LINE, marginHorizontal: -20, paddingHorizontal: 20 },
  logoRow:    { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 6 },
  logoBox:    { width: 60, height: 60, borderRadius: 30, borderWidth: 1.5, borderStyle: "dashed", borderColor: "#B8BEC6", alignItems: "center", justifyContent: "center" },
  logoImg:    { width: 60, height: 60, borderRadius: 30, backgroundColor: FILL },
  squadHead:  { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", marginTop: 16, marginBottom: 6 },
  drop:       { borderWidth: 1, borderColor: BORDER, borderRadius: 10, marginTop: 6 },
  dropRow:    { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: LINE },
  capBtn:     { width: 30, height: 30, borderRadius: 15, borderWidth: 1, borderColor: BORDER, alignItems: "center", justifyContent: "center" },
  capBtnOn:   { backgroundColor: GREEN, borderColor: GREEN },
  capBtnTxt:  { fontSize: 12, fontWeight: "700", color: MUTED },

  // Groups
  stepperRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: LINE, marginTop: 4 },
  stepBtn:    { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: BORDER, alignItems: "center", justifyContent: "center" },
  stepVal:    { minWidth: 34, textAlign: "center", fontSize: 15, fontWeight: "600", color: INK },
  groupRow:   { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 10, borderTopWidth: 1, borderTopColor: LINE },
  grpSwitch:  { flexDirection: "row", backgroundColor: PAGE_BG, borderRadius: 9, padding: 2 },
  grpBtn:     { minWidth: 34, height: 34, borderRadius: 7, alignItems: "center", justifyContent: "center" },
  grpBtnOn:   { backgroundColor: GREEN },
  grpBtnTxt:  { fontSize: 13, fontWeight: "700", color: MUTED },

  // Fixtures
  schedBox:  { flexDirection: "row", alignItems: "center", gap: 12, padding: 12, borderRadius: 10, backgroundColor: FILL, marginTop: 8 },
  okLine:    { flexDirection: "row", alignItems: "center", gap: 8, paddingTop: 12 },
  okLineTxt: { fontSize: 13, color: GREEN_DARK, fontWeight: "500" },
  chipBand:  { backgroundColor: CARD, paddingVertical: 12, borderTopWidth: 1, borderTopColor: LINE },
  chip:      { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 16, borderWidth: 1, borderColor: BORDER, backgroundColor: CARD },
  chipOn:    { backgroundColor: INK, borderColor: INK },
  chipTxt:   { fontSize: 12.5, fontWeight: "600", color: SECONDARY },
  chipTxtOn: { color: "#FFFFFF" },
  fxWrap:    { paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: LINE },
  fxRow:     { flexDirection: "row", alignItems: "center", gap: 12 },
  fxTimeCol: { width: 44 },
  fxTime:    { fontSize: 13.5, fontWeight: "600", color: INK },
  fxAmPm:    { fontSize: 11.5, color: MUTED, fontWeight: "500" },
  fxTeam:    { flexDirection: "row", alignItems: "center", gap: 8 },
  fxTeamTxt: { fontSize: 13.5, fontWeight: "500", color: INK, flex: 1 },
  fxLabel:   { fontSize: 11.5, color: MUTED, marginTop: 6 },
  fxResult:  { fontSize: 12, color: MUTED, textAlign: "right" },
  tieBox:    { marginTop: 10, padding: 12, borderRadius: 10, backgroundColor: AMBER_TINT, gap: 8 },
  tieTxt:    { fontSize: 13, color: "#8A5300", fontWeight: "500" },
  formHead:  { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 4 },
  bracket:   { paddingHorizontal: 20, paddingBottom: 14, gap: 14 },
  bracketCol:{ width: 190, gap: 12, justifyContent: "center" },
  bracketHead: { fontSize: 11.5, fontWeight: "600", color: MUTED },
  bMatch:    { borderWidth: 1, borderColor: BORDER, borderRadius: 10, backgroundColor: CARD },
  bSide:     { flexDirection: "row", alignItems: "center", gap: 8, height: 40, paddingHorizontal: 10 },
  bName:     { flex: 1, fontSize: 13, fontWeight: "500", color: INK },
  bScore:    { fontSize: 12.5, color: INK },
  bRule:     { height: 1, backgroundColor: LINE },
  bTbd:      { height: 40, lineHeight: 40, paddingHorizontal: 10, fontSize: 13, color: FAINT },
  bLive:     { position: "absolute", top: -8, right: 8, backgroundColor: LIVE_RED, borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1 },
  bLiveTxt:  { color: "#FFFFFF", fontSize: 9.5, fontWeight: "700" },

  // Live
  liveTeam:  { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14 },
  liveName:  { flex: 1, fontSize: 15, fontWeight: "600", color: INK },
  liveScore: { fontSize: 24, fontWeight: "600", color: INK },
  liveOv:    { textAlign: "right", fontSize: 12.5, color: MUTED, marginTop: 2 },
  qrLine:    { flexDirection: "row", alignItems: "flex-end", gap: 8, marginTop: 10 },
  qrName:    { width: 76, fontSize: 13, fontWeight: "500", color: INK, paddingBottom: 12 },
  qrLabel:   { fontSize: 11.5, color: MUTED, marginBottom: 4 },
  qrInput:   { height: 44, borderWidth: 1, borderColor: BORDER, borderRadius: 9, textAlign: "center", fontSize: 16, fontWeight: "600", color: INK },
  qrPreview: { fontSize: 13, fontWeight: "600", color: GREEN_DARK, marginTop: 12 },

  // Table
  tblHead:   { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 8, borderTopWidth: 1, borderTopColor: LINE },
  tblHeadTxt:{ fontSize: 11, fontWeight: "600", color: MUTED },
  tblRow:    { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 10, borderTopWidth: 1, borderTopColor: LINE },
  tblTeam:   { flex: 1, minWidth: 0 },
  tblPos:    { width: 14, fontSize: 12, fontWeight: "600", color: MUTED },
  tblName:   { flex: 1, fontSize: 13, fontWeight: "500", color: INK },
  tblCell:   { width: 26, textAlign: "center", fontSize: 13, color: INK },
  tblWide:   { width: 50 },
  tblPtsCol: { width: 32 },
  tblPts:    { fontWeight: "700" },
  legendBox: { width: 14, height: 14, borderRadius: 3, backgroundColor: "#DDF3E4" },

  // Notes, fields, empty
  noteBar:   { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 20, paddingVertical: 12 },
  noteTxt:   { flex: 1, fontSize: 13, lineHeight: 18 },
  fieldWrap: { marginTop: 12 },
  fieldLabel:{ fontSize: 12.5, fontWeight: "600", color: SECONDARY, marginBottom: 6 },
  input:     { height: 46, borderWidth: 1, borderColor: BORDER, borderRadius: 10, paddingHorizontal: 12, fontSize: 16, color: INK, backgroundColor: CARD },
  pickBox:   { height: 46, borderWidth: 1, borderColor: BORDER, borderRadius: 10, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6, backgroundColor: CARD },
  pickTxt:   { fontSize: 15, color: INK, flex: 1 },
  empty:     { alignItems: "center", paddingVertical: 28, paddingHorizontal: 24, borderTopWidth: 1, borderTopColor: LINE },
  emptyTitle:{ fontSize: 15, fontWeight: "600", color: INK, marginTop: 8 },
  emptySub:  { fontSize: 13, color: MUTED, marginTop: 4, textAlign: "center" },
});
