import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, StatusBar, Platform,
  ActivityIndicator, RefreshControl, Image, Linking, Share,
} from "react-native";
import { db, auth } from "../../../firebaseConfig";
import {
  doc, getDoc, onSnapshot, collection, query, where, getDocs,
} from "firebase/firestore";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

// =============================================================================
// LEAGUE DETAIL PAGE  (app/(playon-pro)/league-card/[id].tsx)
//
// Opens when a league card is tapped. Dark header like the match screen,
// then five tabs: Overview (opens here), Fixtures, Table, Teams, Stats.
// Full-width white bands, no card inside a card.
//
// Everything shown comes from:
//   leagues/{id}            name, dates, format, prizes, rules, organiser
//   leagueTeams             teams, squads, groups, logos
//   leagueMatches           fixtures, live scores, results (live updates)
//   matchScoring/{matchId}  batting / bowling cards for the Stats tab
// =============================================================================

// ── Theme (same as the match screen) ────────────────────────────────────────
const HEADER_BG = "#101418";
const HEADER_LINE = "#1F272E";
const HEADER_SUB = "#A9B4BE";
const HEADER_DIM = "#8A96A1";
const MINT = "#7EE0C3";
const TAB_UNDER = "#2FD36A";

const PAGE_BG = "#F2F3F5";
const CARD = "#FFFFFF";
const INK = "#15171C";
const SECONDARY = "#3C4049";
const MUTED = "#6B7280";
const FAINT = "#9AA0AA";
const LINE = "#EDEEF1";
const BORDER = "#D5D9DE";
const FILL = "#F7F8F9";

const GREEN = "#16A34A";
const GREEN_DARK = "#15803D";
const GREEN_TINT = "#E8F6ED";
const MY_TINT = "#F3FBF6";
const LIVE_RED = "#DC2626";
const AMBER = "#B4700B";
const AMBER_TINT = "#FFF6E0";
const ORANGE = "#C2410C";
const PURPLE = "#6B2BD9";
const LOSS = "#DC2626";

const TEAM_COLORS = ["#16A34A", "#1157D4", "#9A3412", "#6B2BD9", "#0F766E", "#B4700B", "#475569", "#0E1C2E"];

const FORMAT_LABEL: Record<string, string> = {
  round_robin: "Round Robin", knockout: "Knockout", groups_knockout: "Groups + KO",
};
const FORMAT_LONG: Record<string, string> = {
  round_robin: "Round robin", knockout: "Knockout", groups_knockout: "Groups + Knockout",
};
const STATUS_TAG: Record<string, { label: string; bg: string; fg: string }> = {
  registration_open: { label: "REGISTERING", bg: MINT, fg: HEADER_BG },
  ongoing: { label: "ONGOING", bg: TAB_UNDER, fg: HEADER_BG },
  completed: { label: "COMPLETED", bg: "#3A444D", fg: "#FFFFFF" },
};

// Same simple MVP rule as the match screen: a wicket is worth about 20 runs.
const IMPACT = { four: 1, six: 2, wicket: 20 };

type TabKey = "overview" | "fixtures" | "table" | "teams" | "stats";
const TABS: { key: TabKey; label: string }[] = [
  { key: "overview", label: "Overview" },
  { key: "fixtures", label: "Fixtures" },
  { key: "table", label: "Table" },
  { key: "teams", label: "Teams" },
  { key: "stats", label: "Stats" },
];

// ── Types ────────────────────────────────────────────────────────────────────
type League = {
  name: string; season?: string; sport: string; format: string; city: string;
  venue: string; startDate: string; endDate?: string; registrationDeadline?: string;
  status: string; hostType: string; entryFee: number; teamCount: number; maxTeams: number;
  prizePoolPercent?: number; description: string; organizerId: string; organizerName?: string;
  organizerPhone?: string; logoUrl?: string; pointsWin?: number; pointsDraw?: number;
  groups?: number; qualifyPerGroup?: number;
  rules?: { overs?: number | null; ballType?: string; squadSize?: number | null; tieRule?: string; reportingTime?: string; other?: string };
  prizes?: { winner?: number; runnerUp?: number; mvp?: number };
};

type Player = { name: string; uid?: string; playonId?: string };
type Team = {
  id: string; name: string; captainName: string; logoUrl: string | null;
  players: Player[]; group: string; color: string;
  pointsAdjust?: number; pointsAdjustNote?: string;
};
type Match = {
  id: string; teamAId: string; teamAName: string; teamBId: string; teamBName: string;
  date: string; startTime: string; venue: string; status: string; stage: string;
  group: string; round: number; roundName: string;
  scoreA: number; scoreB: number; wicketsA: number; wicketsB: number;
  oversA: string; oversB: string; ballsA: number; ballsB: number;
  startedA: boolean; startedB: boolean;
  winnerId: string | null; summary: string;
};
type Row = {
  id: string; name: string; logoUrl: string | null; color: string; group: string;
  adj?: number; adjNote?: string;
  played: number; won: number; lost: number; drawn: number; points: number;
  nrr: number; form: string[];
};
type PlayerStat = {
  name: string; innings: number; runs: number; balls: number; fours: number; sixes: number;
  bowlBalls: number; conceded: number; wickets: number;
};

// ── Helpers ──────────────────────────────────────────────────────────────────
const isDone = (m: Match) => m.status === "completed" || m.status === "finished";
const isOver = (m: Match) => isDone(m) || m.status === "abandoned";
const money = (n: number) => `₹${Math.round(Number(n || 0)).toLocaleString("en-IN")}`;
const oversStr = (b: number) => `${Math.floor((b || 0) / 6)}.${(b || 0) % 6}`;

function shortCode(name: string) {
  const w = (name || "?").trim().split(/\s+/).filter(Boolean);
  if (w.length === 1) return w[0].slice(0, 2).toUpperCase();
  return (w[0][0] + w[1][0]).toUpperCase();
}
function colorFor(name: string) {
  let h = 0;
  for (const c of name || "") h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TEAM_COLORS[h % TEAM_COLORS.length];
}
/** "2026-12-20" → local Date (date-only strings would otherwise parse as UTC). */
function parseDay(d: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || "");
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
function sameDay(a: Date, b: Date) { return a.toDateString() === b.toDateString(); }
function dayLabel(d: string, withYear = false) {
  const dt = parseDay(d);
  if (!dt) return d || "Date TBD";
  return dt.toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", ...(withYear ? { year: "numeric" } : {}) });
}
function shortDay(d: string) {
  const dt = parseDay(d);
  if (!dt) return d || "";
  return dt.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}
function relDay(d: string) {
  const dt = parseDay(d);
  if (!dt) return "Date TBD";
  const now = new Date();
  const tom = new Date(); tom.setDate(now.getDate() + 1);
  if (sameDay(dt, now)) return "Today";
  if (sameDay(dt, tom)) return "Tomorrow";
  return shortDay(d);
}
function timeLabel(t: string) {
  const m = /^(\d{1,2}):(\d{2})$/.exec((t || "").trim());
  if (!m) return t || "";
  let h = Number(m[1]);
  const ap = h >= 12 ? "PM" : "AM";
  h = h % 12 || 12;
  return `${h}:${m[2]} ${ap}`;
}
const sortKey = (m: Match) => `${m.date || "9999"}${m.startTime || ""}`;
function scoreText(m: Match, side: "A" | "B") {
  const started = side === "A" ? m.startedA : m.startedB;
  const runs = side === "A" ? m.scoreA : m.scoreB;
  const wk = side === "A" ? m.wicketsA : m.wicketsB;
  const ov = side === "A" ? m.oversA : m.oversB;
  if (!started && !runs) return "";
  return `${runs}/${wk}${ov ? ` (${ov})` : ""}`;
}
function stageLabel(m: Match) {
  if (m.roundName) return m.roundName;
  if (m.group) return `Group ${m.group}`;
  if (m.stage === "knockout") return "Knockout";
  return "League";
}
function winnerOf(m: Match): string | null {
  if (m.status === "abandoned") return null;
  return m.winnerId || (m.scoreA > m.scoreB ? m.teamAId : m.scoreB > m.scoreA ? m.teamBId : null);
}
const impactOf = (p: PlayerStat) => p.runs + p.fours * IMPACT.four + p.sixes * IMPACT.six + p.wickets * IMPACT.wicket;

/** Points table from the matches already loaded. Knockout games give no points. */
function buildTable(teams: Team[], matches: Match[], pw: number, pd: number): Row[] {
  const map: Record<string, Row & { fr: number; fb: number; ar: number; ab: number; diff: number }> = {};
  teams.forEach((t) => {
    map[t.id] = {
      id: t.id, name: t.name, logoUrl: t.logoUrl, color: t.color, group: t.group,
      played: 0, won: 0, lost: 0, drawn: 0, points: 0, nrr: 0, form: [],
      fr: 0, fb: 0, ar: 0, ab: 0, diff: 0,
    };
  });
  const results: Record<string, { at: string; r: string }[]> = {};
  const note = (id: string, at: string, r: string) => { (results[id] = results[id] || []).push({ at, r }); };

  matches.forEach((m) => {
    if (m.stage === "knockout" || m.stage === "extra" || !isOver(m)) return;
    const A = map[m.teamAId], B = map[m.teamBId];
    if (!A || !B) return;
    const at = sortKey(m);
    A.played++; B.played++;
    const w = winnerOf(m);
    if (!w) {
      A.drawn++; B.drawn++; A.points += pd; B.points += pd;
      note(A.id, at, "N"); note(B.id, at, "N");
    } else if (w === m.teamAId) {
      A.won++; A.points += pw; B.lost++; note(A.id, at, "W"); note(B.id, at, "L");
    } else {
      B.won++; B.points += pw; A.lost++; note(B.id, at, "W"); note(A.id, at, "L");
    }
    if (m.status === "abandoned") return;
    if (m.ballsA > 0 && m.ballsB > 0) {
      A.fr += m.scoreA; A.fb += m.ballsA; A.ar += m.scoreB; A.ab += m.ballsB;
      B.fr += m.scoreB; B.fb += m.ballsB; B.ar += m.scoreA; B.ab += m.ballsA;
    } else {
      A.diff += m.scoreA - m.scoreB; B.diff += m.scoreB - m.scoreA;
    }
  });

  const adjOf = (id: string) => teams.find((x) => x.id === id);
  return Object.values(map).map((t) => ({
    id: t.id, name: t.name, logoUrl: t.logoUrl, color: t.color, group: t.group,
    played: t.played, won: t.won, lost: t.lost, drawn: t.drawn,
    // penalty or bonus set by the organiser
    points: t.points + Number(adjOf(t.id)?.pointsAdjust || 0),
    adj: Number(adjOf(t.id)?.pointsAdjust || 0), adjNote: adjOf(t.id)?.pointsAdjustNote || "",
    form: (results[t.id] || []).sort((x, y) => x.at.localeCompare(y.at)).slice(-5).map((x) => x.r),
    nrr: t.fb > 0 && t.ab > 0 ? (t.fr * 6) / t.fb - (t.ar * 6) / t.ab : t.diff,
  })).sort((a, b) =>
    a.group.localeCompare(b.group) || b.points - a.points || b.nrr - a.nrr || a.name.localeCompare(b.name));
}

/** Adds up batting and bowling from every scored innings in the league. */
function collectStats(inningsList: any[]): PlayerStat[] {
  const map: Record<string, PlayerStat> = {};
  const get = (raw: string) => {
    const name = String(raw || "").trim().replace(/\s+/g, " ");
    if (!name) return null;
    const key = name.toLowerCase();
    if (!map[key]) map[key] = { name, innings: 0, runs: 0, balls: 0, fours: 0, sixes: 0, bowlBalls: 0, conceded: 0, wickets: 0 };
    return map[key];
  };
  inningsList.forEach((inn) => {
    if (!inn) return;
    (inn.battingCard || []).forEach((b: any) => {
      const faced = Number(b.balls || 0), runs = Number(b.runs || 0);
      if (!faced && !runs && !b.out) return;
      const p = get(b.name); if (!p) return;
      p.innings++; p.runs += runs; p.balls += faced;
      p.fours += Number(b.fours || 0); p.sixes += Number(b.sixes || 0);
    });
    (inn.bowlingCard || []).forEach((b: any) => {
      const balls = Number(b.balls || 0); if (!balls) return;
      const p = get(b.name); if (!p) return;
      p.bowlBalls += balls; p.conceded += Number(b.runs || 0); p.wickets += Number(b.wickets || 0);
    });
  });
  return Object.values(map);
}

// =============================================================================
export default function LeagueDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const uid = auth.currentUser?.uid || null;

  const [tab, setTab] = useState<TabKey>("overview");
  const [league, setLeague] = useState<League | null>(null);
  const [missing, setMissing] = useState(false);
  const [teams, setTeams] = useState<Team[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [stats, setStats] = useState<PlayerStat[] | null>(null);
  const [orgName, setOrgName] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [reload, setReload] = useState(0);

  // League doc and fixtures stay live, so scores move without a refresh.
  useEffect(() => {
    if (!id) return;
    const offLeague = onSnapshot(doc(db, "leagues", id), (snap) => {
      if (!snap.exists()) { setMissing(true); return; }
      setLeague(snap.data() as League);
    }, () => setMissing(true));
    const offMatches = onSnapshot(
      query(collection(db, "leagueMatches"), where("leagueId", "==", id)),
      (snap) => {
        setMatches(snap.docs.map((d) => {
          const m: any = d.data();
          return {
            id: d.id,
            teamAId: m.teamAId || "", teamAName: m.teamAName || "TBD",
            teamBId: m.teamBId || "", teamBName: m.teamBName || "TBD",
            date: m.date || "", startTime: m.startTime || "", venue: m.venue || "",
            status: m.status || "scheduled", stage: m.stage || "", group: m.group || "",
            round: Number(m.round || 0), roundName: m.roundName || "",
            scoreA: Number(m.scoreA || 0), scoreB: Number(m.scoreB || 0),
            wicketsA: Number(m.wicketsA || 0), wicketsB: Number(m.wicketsB || 0),
            oversA: m.oversA || "", oversB: m.oversB || "",
            ballsA: Number(m.ballsA || 0), ballsB: Number(m.ballsB || 0),
            startedA: !!m.inningsAStarted, startedB: !!m.inningsBStarted,
            winnerId: m.winnerId || null,
            summary: m.result || m.liveSummary || "",
          } as Match;
        }));
      },
      () => {},
    );
    return () => { offLeague(); offMatches(); };
  }, [id]);

  // Teams change rarely: load on open and on pull-to-refresh.
  useEffect(() => {
    if (!id) return;
    getDocs(query(collection(db, "leagueTeams"), where("leagueId", "==", id)))
      .then((snap) => setTeams(snap.docs.map((d) => {
        const t: any = d.data();
        const name = t.name || "Team";
        return {
          id: d.id, name, captainName: t.captainName || "", logoUrl: t.logoUrl || null,
          players: Array.isArray(t.players) ? t.players : [], group: t.group || "",
          color: t.iconColor || colorFor(name),
          pointsAdjust: Number(t.pointsAdjust || 0), pointsAdjustNote: t.pointsAdjustNote || "",
        };
      })))
      .catch((e) => console.error("league teams", e))
      .finally(() => setRefreshing(false));
  }, [id, reload]);

  // Player numbers come from each scored match's batting and bowling cards.
  const scoredIds = useMemo(
    () => matches.filter((m) => m.status === "live" || isDone(m)).map((m) => m.id).sort().join(","),
    [matches],
  );
  useEffect(() => {
    if (!scoredIds) { setStats([]); return; }
    let alive = true;
    Promise.all(scoredIds.split(",").map((mid) => getDoc(doc(db, "matchScoring", mid)).catch(() => null)))
      .then((docs) => {
        if (!alive) return;
        setStats(collectStats(docs.flatMap((d: any) => (d && d.exists() ? [d.data(), d.data().innings1] : []))));
      });
    return () => { alive = false; };
  }, [scoredIds, reload]);

  // Organiser name: stored on the league; older leagues fall back to the user doc.
  useEffect(() => {
    if (!league) return;
    if (league.organizerName) { setOrgName(league.organizerName); return; }
    if (!league.organizerId) return;
    getDoc(doc(db, "users", league.organizerId))
      .then((s) => { const u: any = s.exists() ? s.data() : {}; setOrgName(u.name || u.fullName || u.displayName || ""); })
      .catch(() => {});
  }, [league?.organizerId, league?.organizerName]);

  const onRefresh = () => { setRefreshing(true); setReload((n) => n + 1); };

  // ── Derived ───────────────────────────────────────────────────────────────
  const myTeam = useMemo(
    () => (uid ? teams.find((t) => t.players.some((p) => p.uid === uid)) || null : null),
    [teams, uid],
  );
  const teamById = useMemo(() => {
    const m: Record<string, Team> = {};
    teams.forEach((t) => { m[t.id] = t; });
    return m;
  }, [teams]);
  const table = useMemo(
    () => buildTable(teams, matches, Number(league?.pointsWin ?? 2), Number(league?.pointsDraw ?? 1)),
    [teams, matches, league?.pointsWin, league?.pointsDraw],
  );

  if (missing) {
    return (
      <View style={[s.root, s.center]}>
        <Ionicons name="trophy-outline" size={40} color="#D1D5DB" />
        <Text style={s.emptyTitle}>League not found</Text>
        <TouchableOpacity onPress={() => router.back()} style={{ marginTop: 14, padding: 10 }}>
          <Text style={{ color: GREEN, fontWeight: "600" }}>Go back</Text>
        </TouchableOpacity>
      </View>
    );
  }
  if (!league) {
    return (
      <View style={[s.root, s.center]}>
        <ActivityIndicator color={GREEN} size="large" />
      </View>
    );
  }

  const isOrganiser = !!uid && uid === league.organizerId;
  const live = matches.filter((m) => m.status === "live").sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
  const openMatch = (mid: string) => router.push(`/(playon-pro)/match/${mid}` as any);

  const onShare = () => {
    const when = league.startDate ? ` · starts ${dayLabel(league.startDate)}` : "";
    Share.share({ message: `${league.name}${league.season ? ` (${league.season})` : ""} on PlayOn${when}. Follow fixtures, live scores and the table in the PlayOn app.` }).catch(() => {});
  };

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={HEADER_BG} />
      <View style={{ height: Platform.OS === "android" ? Math.max(insets.top, StatusBar.currentHeight || 0) : insets.top, backgroundColor: HEADER_BG }} />

      <ScrollView
        stickyHeaderIndices={[1]}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 110 + insets.bottom }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={GREEN} colors={[GREEN]} />}
      >
        <Header
          league={league}
          teamsCount={teams.length || league.teamCount || 0}
          isOrganiser={isOrganiser}
          onBack={() => router.back()}
          onShare={onShare}
          onManage={() => router.push({ pathname: "/(playon-pro)/league-manage", params: { id } } as any)}
        />

        <View style={s.tabBar}>
          {TABS.map((t) => {
            const on = t.key === tab;
            return (
              <TouchableOpacity key={t.key} style={s.tabBtn} onPress={() => setTab(t.key)} activeOpacity={0.8}>
                <Text style={[s.tabTxt, on && s.tabTxtOn]}>{t.label}</Text>
                <View style={[s.tabLine, on && { backgroundColor: TAB_UNDER }]} />
              </TouchableOpacity>
            );
          })}
        </View>

        <View>
          {tab === "overview" && (
            <OverviewTab
              league={league} teams={teams} matches={matches} table={table} myTeam={myTeam}
              teamById={teamById} stats={stats} orgName={orgName} live={live}
              openMatch={openMatch} goTab={setTab}
            />
          )}
          {tab === "fixtures" && (
            <FixturesTab matches={matches} teams={teams} teamById={teamById} myTeam={myTeam} openMatch={openMatch} />
          )}
          {tab === "table" && <TableTab league={league} table={table} matches={matches} myTeam={myTeam} />}
          {tab === "teams" && (
            <TeamsTab teams={teams} table={table} myTeam={myTeam}
              openPlayer={(pid) => router.push(`/(playon-pro)/player/${pid}` as any)} />
          )}
          {tab === "stats" && <StatsTab stats={stats} matches={matches} />}
        </View>
      </ScrollView>

      {/* ── Fixed bottom bar ── */}
      <View style={[s.footer, { paddingBottom: 12 + insets.bottom }]}>
        <TouchableOpacity style={s.footGhost} onPress={onShare} activeOpacity={0.85}>
          <Ionicons name="share-social-outline" size={17} color={INK} />
          <Text style={s.footGhostTxt}>Share</Text>
        </TouchableOpacity>
        {live.length > 0 ? (
          <TouchableOpacity style={s.footMain} onPress={() => openMatch(live[0].id)} activeOpacity={0.85}>
            <View style={s.liveDotWhite} />
            <Text style={s.footMainTxt}>Watch live match</Text>
          </TouchableOpacity>
        ) : isOrganiser ? (
          <TouchableOpacity style={s.footMain} activeOpacity={0.85}
            onPress={() => router.push({ pathname: "/(playon-pro)/league-manage", params: { id } } as any)}>
            <Text style={s.footMainTxt}>Manage league</Text>
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={s.footMain} onPress={() => setTab("fixtures")} activeOpacity={0.85}>
            <Text style={s.footMainTxt}>See fixtures</Text>
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
}

// =============================================================================
// HEADER
// =============================================================================
function Header({
  league, teamsCount, isOrganiser, onBack, onShare, onManage,
}: {
  league: League; teamsCount: number; isOrganiser: boolean;
  onBack: () => void; onShare: () => void; onManage: () => void;
}) {
  const tag = STATUS_TAG[league.status] || STATUS_TAG.ongoing;
  const meta = [league.sport, FORMAT_LABEL[league.format] || league.format, teamsCount ? `${teamsCount} teams` : ""]
    .filter(Boolean).join(" · ");
  const dates = league.startDate
    ? league.endDate ? `${shortDay(league.startDate)} – ${shortDay(league.endDate)}` : `From ${shortDay(league.startDate)}`
    : "";
  const place = [league.venue, league.city].filter(Boolean).join(", ");

  return (
    <View style={s.header}>
      <View style={s.headTop}>
        <TouchableOpacity onPress={onBack} style={s.iconBtn} accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          {isOrganiser && (
            <TouchableOpacity onPress={onManage} style={s.manageBtn} accessibilityLabel="Manage league">
              <Ionicons name="settings-outline" size={14} color="#FFFFFF" />
              <Text style={s.manageTxt}>Manage</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={onShare} style={s.iconBtn} accessibilityLabel="Share league">
            <Ionicons name="share-social-outline" size={21} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
      </View>

      <View style={s.headMain}>
        {league.logoUrl ? (
          <Image source={{ uri: league.logoUrl }} style={s.headLogo} />
        ) : (
          <View style={[s.headLogo, s.headLogoBlank]}>
            <Text style={s.headLogoTxt}>{shortCode(league.name).slice(0, 3)}</Text>
          </View>
        )}
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={[s.statusTag, { backgroundColor: tag.bg }]}>
              <Text style={[s.statusTagTxt, { color: tag.fg }]}>{tag.label}</Text>
            </View>
            {!!league.season && <Text style={s.headSeason} numberOfLines={1}>{league.season}</Text>}
          </View>
          <Text style={s.headName} numberOfLines={2}>{league.name}</Text>
          {!!meta && <Text style={s.headMeta} numberOfLines={1}>{meta}</Text>}
        </View>
      </View>

      {(!!dates || !!place) && (
        <View style={s.headFacts}>
          {!!dates && (
            <View style={s.headFact}>
              <Ionicons name="calendar-outline" size={14} color={MINT} />
              <Text style={s.headFactTxt}>{dates}</Text>
            </View>
          )}
          {!!place && (
            <View style={[s.headFact, { flexShrink: 1 }]}>
              <Ionicons name="location-outline" size={14} color={MINT} />
              <Text style={s.headFactTxt} numberOfLines={1}>{place}</Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}

// =============================================================================
// SHARED PIECES
// =============================================================================
function Crest({ name, url, color, size, radius }: { name: string; url?: string | null; color?: string; size: number; radius?: number }) {
  const r = radius ?? Math.round(size / 4);
  if (url) return <Image source={{ uri: url }} style={{ width: size, height: size, borderRadius: r, backgroundColor: FILL }} />;
  return (
    <View style={{ width: size, height: size, borderRadius: r, backgroundColor: color || colorFor(name), alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: "#FFFFFF", fontSize: Math.max(9, Math.round(size * 0.34)), fontWeight: "700" }}>{shortCode(name)}</Text>
    </View>
  );
}

function BandHead({ title, link, onLink }: { title: string; link?: string; onLink?: () => void }) {
  return (
    <View style={s.bandHead}>
      <Text style={s.bandTitle}>{title}</Text>
      {!!link && (
        <TouchableOpacity onPress={onLink} hitSlop={10}>
          <Text style={s.bandLink}>{link}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

function Empty({ icon, title, sub }: { icon: any; title: string; sub?: string }) {
  return (
    <View style={[s.band, { alignItems: "center", paddingVertical: 40 }]}>
      <Ionicons name={icon} size={34} color="#C5CAD1" />
      <Text style={s.emptyTitle}>{title}</Text>
      {!!sub && <Text style={s.emptySub}>{sub}</Text>}
    </View>
  );
}

/** One fixture as a full-width row. */
function MatchRow({
  m, teamById, myTeamId, onPress, first,
}: {
  m: Match; teamById: Record<string, Team>; myTeamId: string | null; onPress: () => void; first?: boolean;
}) {
  const A = teamById[m.teamAId], B = teamById[m.teamBId];
  const mine = !!myTeamId && (m.teamAId === myTeamId || m.teamBId === myTeamId);
  const w = isDone(m) ? winnerOf(m) : null;
  const isLive = m.status === "live";
  const tag = isLive ? "● LIVE" : stageLabel(m);
  const meta = [isLive ? stageLabel(m) : "", m.venue].filter(Boolean).join(" · ");

  let r1 = "", r2 = "", rc = INK;
  if (isLive) { r1 = "Live"; r2 = "Watch"; rc = LIVE_RED; }
  else if (m.status === "abandoned") { r1 = "No result"; r2 = shortDay(m.date); rc = MUTED; }
  else if (isDone(m)) {
    if (mine && w) { const won = w === myTeamId; r1 = won ? "W" : "L"; rc = won ? GREEN : LOSS; r2 = "Your team"; }
    else { r1 = "Result"; r2 = "Scorecard"; }
  } else { r1 = timeLabel(m.startTime) || "TBD"; r2 = relDay(m.date); }

  const side = (sideKey: "A" | "B") => {
    const teamId = sideKey === "A" ? m.teamAId : m.teamBId;
    const t = sideKey === "A" ? A : B;
    const name = sideKey === "A" ? m.teamAName : m.teamBName;
    const sc = scoreText(m, sideKey);
    const strong = w === teamId;
    return (
      <View style={s.mrTeam}>
        <Crest name={name} url={t?.logoUrl} color={t?.color} size={26} radius={7} />
        <Text style={[s.mrName, strong && { fontWeight: "600" }]} numberOfLines={1}>{name}</Text>
        {!!sc && <Text style={[s.mrScore, w && !strong && { color: MUTED }]}>{sc}</Text>}
      </View>
    );
  };

  return (
    <TouchableOpacity
      style={[s.mr, mine && { backgroundColor: MY_TINT }, first && { borderTopWidth: 0 }]}
      onPress={onPress} activeOpacity={0.8}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.mrMeta} numberOfLines={1}>
          <Text style={{ color: isLive ? LIVE_RED : MUTED, fontWeight: "600" }}>{tag}</Text>
          {meta ? `  ${meta}` : ""}
        </Text>
        {side("A")}
        {side("B")}
        {!!m.summary && (isLive || isDone(m)) && (
          <Text style={[s.mrNote, isLive && { color: AMBER }]} numberOfLines={2}>{m.summary}</Text>
        )}
      </View>
      <View style={s.mrRight}>
        <Text style={[s.mrR1, { color: rc }]}>{r1}</Text>
        {!!r2 && <Text style={s.mrR2}>{r2}</Text>}
      </View>
    </TouchableOpacity>
  );
}

// =============================================================================
// OVERVIEW
// =============================================================================
function OverviewTab({
  league, teams, matches, table, myTeam, teamById, stats, orgName, live, openMatch, goTab,
}: {
  league: League; teams: Team[]; matches: Match[]; table: Row[]; myTeam: Team | null;
  teamById: Record<string, Team>; stats: PlayerStat[] | null; orgName: string; live: Match[];
  openMatch: (id: string) => void; goTab: (t: TabKey) => void;
}) {
  const upcoming = matches.filter((m) => !isOver(m) && m.status !== "live")
    .sort((a, b) => sortKey(a).localeCompare(sortKey(b)));

  // Your team: position in its group and its next game
  let myLine = "";
  let myNext: Match | undefined;
  if (myTeam) {
    const row = table.find((r) => r.id === myTeam.id);
    const pool = table.filter((r) => r.group === myTeam.group);
    const pos = pool.findIndex((r) => r.id === myTeam.id) + 1;
    myNext = [...live, ...upcoming].find((m) => m.teamAId === myTeam.id || m.teamBId === myTeam.id);
    const bits: string[] = [];
    if (row && row.played > 0 && pos > 0) bits.push(`${ordinal(pos)}${myTeam.group ? " in group" : ""}`);
    if (row) bits.push(`${row.won}W ${row.lost}L${row.drawn ? ` ${row.drawn}NR` : ""}`);
    if (myNext) {
      const opp = myNext.teamAId === myTeam.id ? myNext.teamBName : myNext.teamAName;
      bits.push(myNext.status === "live" ? `Live now vs ${opp}` : `Next vs ${opp}, ${relDay(myNext.date)}${myNext.startTime ? ` ${timeLabel(myNext.startTime)}` : ""}`);
    }
    myLine = bits.join(" · ");
  }

  const spotlight = live[0] || upcoming[0];

  // League details: only what the league actually has
  const pw = Number(league.pointsWin ?? 2), pd = Number(league.pointsDraw ?? 1);
  const facts: { k: string; v: string }[] = [];
  if (league.startDate) facts.push({ k: "Starts", v: dayLabel(league.startDate, true) });
  if (league.endDate) facts.push({ k: "Ends", v: dayLabel(league.endDate, true) });
  if (league.format) facts.push({ k: "Format", v: FORMAT_LONG[league.format] || league.format });
  if (league.format === "groups_knockout" && league.groups)
    facts.push({ k: "Groups", v: `${league.groups} · top ${league.qualifyPerGroup || 2} qualify` });
  const tc = teams.length || league.teamCount || 0;
  facts.push({ k: "Teams", v: league.maxTeams > 0 ? `${tc} of ${league.maxTeams} joined` : `${tc} teams` });
  facts.push({ k: "League type", v: league.hostType === "open" ? "Open entry" : "Invite only" });
  if (league.city) facts.push({ k: "City", v: league.city });
  if (league.format !== "knockout") facts.push({ k: "Points", v: `Win ${pw} · Tie/NR ${pd}` });

  // Season progress
  const total = matches.length;
  const played = matches.filter(isOver).length;
  const stages = buildStages(matches);

  // Prize & entry
  const pz = league.prizes || {};
  const prizeRows = [
    { k: "Winner", v: Number(pz.winner || 0) },
    { k: "Runner-up", v: Number(pz.runnerUp || 0) },
    { k: "MVP", v: Number(pz.mvp || 0) },
  ].filter((p) => p.v > 0);
  const fee = Number(league.entryFee || 0);
  const pct = Number(league.prizePoolPercent || 0);
  const poolTeams = league.maxTeams > 0 ? league.maxTeams : tc;
  const pool = fee > 0 && pct > 0 && poolTeams > 0 ? Math.round((fee * poolTeams * pct) / 100) : 0;
  const prizeTotal = prizeRows.reduce((a, p) => a + p.v, 0);
  const showPrize = prizeRows.length > 0 || fee > 0;

  // Top performers
  const sorted = (key: (p: PlayerStat) => number) => [...(stats || [])].sort((a, b) => key(b) - key(a))[0];
  const topRuns = sorted((p) => p.runs);
  const topWk = sorted((p) => p.wickets);
  const topMvp = sorted(impactOf);
  const tops = [
    topRuns && topRuns.runs > 0 ? { tag: "MOST RUNS", c: ORANGE, p: topRuns, val: `${topRuns.runs} runs` } : null,
    topWk && topWk.wickets > 0 ? { tag: "MOST WKTS", c: PURPLE, p: topWk, val: `${topWk.wickets} wickets` } : null,
    topMvp && impactOf(topMvp) > 0 ? { tag: "MVP", c: AMBER, p: topMvp, val: `${impactOf(topMvp)} pts` } : null,
  ].filter(Boolean) as { tag: string; c: string; p: PlayerStat; val: string }[];

  // Rules
  const r = league.rules || {};
  const rules = [
    r.overs ? { k: "Overs per innings", v: String(r.overs) } : null,
    r.ballType ? { k: "Ball", v: r.ballType } : null,
    r.squadSize ? { k: "Players per squad", v: String(r.squadSize) } : null,
    r.tieRule ? { k: "Tie in knockout", v: r.tieRule } : null,
    r.reportingTime ? { k: "Reporting time", v: r.reportingTime } : null,
  ].filter(Boolean) as { k: string; v: string }[];

  const phone = league.organizerPhone || "";
  const orgLabel = orgName || "League organiser";

  return (
    <View>
      {myTeam && (
        <TouchableOpacity style={s.myBand} activeOpacity={0.85}
          onPress={() => (myNext ? openMatch(myNext.id) : goTab("teams"))}>
          <Crest name={myTeam.name} url={myTeam.logoUrl} color={myTeam.color} size={40} radius={10} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.myKicker}>YOUR TEAM{myTeam.group ? ` · GROUP ${myTeam.group}` : ""}</Text>
            <Text style={s.myName} numberOfLines={1}>{myTeam.name}</Text>
            {!!myLine && <Text style={s.myLine} numberOfLines={2}>{myLine}</Text>}
          </View>
          <Ionicons name="chevron-forward" size={18} color={GREEN_DARK} />
        </TouchableOpacity>
      )}

      {spotlight && (
        <View style={[s.band, s.gap]}>
          <BandHead title={spotlight.status === "live" ? "Live now" : "Next match"} link="All fixtures" onLink={() => goTab("fixtures")} />
          <MatchRow m={spotlight} teamById={teamById} myTeamId={myTeam?.id || null} onPress={() => openMatch(spotlight.id)} first />
        </View>
      )}

      <View style={[s.band, s.gap, s.pad]}>
        <Text style={s.bandTitle}>League details</Text>
        <View style={s.factGrid}>
          {facts.map((f) => (
            <View key={f.k} style={s.factCell}>
              <Text style={s.factK}>{f.k}</Text>
              <Text style={s.factV}>{f.v}</Text>
            </View>
          ))}
        </View>
        {!!league.registrationDeadline && (
          <Text style={s.smallNote}>
            {league.status === "registration_open" ? "Registration closes on " : "Registration closed on "}
            {dayLabel(league.registrationDeadline)}
          </Text>
        )}
      </View>

      <View style={[s.band, s.gap, s.pad]}>
        <View style={s.rowBetween}>
          <Text style={s.bandTitle}>Season progress</Text>
          <Text style={s.mutedSm}>{total ? `${played} of ${total} matches played` : "Fixtures not out yet"}</Text>
        </View>
        <View style={s.progTrack}>
          <View style={[s.progFill, { width: `${total ? Math.round((played / total) * 100) : 0}%` }]} />
        </View>
        {stages.length > 1 && (
          <View style={{ flexDirection: "row", marginTop: 14 }}>
            {stages.map((st) => (
              <View key={st.name} style={s.stage}>
                <View style={[s.stageDot,
                  st.state === "done" && { backgroundColor: GREEN, borderColor: GREEN },
                  st.state === "now" && { borderColor: GREEN }]} />
                <Text style={[s.stageName, st.state === "now" && { fontWeight: "600" }, st.state === "next" && { color: MUTED }]} numberOfLines={1}>{st.name}</Text>
                {!!st.when && <Text style={s.stageWhen}>{st.when}</Text>}
              </View>
            ))}
          </View>
        )}
      </View>

      {showPrize && (
        <View style={[s.band, s.gap, s.pad]}>
          <Text style={s.bandTitle}>Prize & entry</Text>
          <View style={s.prizeTop}>
            <View style={s.prizeIcon}><Ionicons name="trophy-outline" size={24} color={AMBER} /></View>
            <View style={{ flex: 1 }}>
              <Text style={s.prizeBig}>{money(prizeTotal || pool)}</Text>
              <Text style={s.mutedSm}>{prizeTotal ? "Total prize money" : pool ? `Prize pool · ${pct}% of entry fees` : "Prize money"}</Text>
            </View>
            {fee > 0 && (
              <View style={{ alignItems: "flex-end" }}>
                <Text style={s.prizeFee}>{money(fee)}</Text>
                <Text style={s.mutedSm}>per team</Text>
              </View>
            )}
          </View>
          {prizeRows.length > 0 && (
            <View style={s.prizeRow}>
              {prizeRows.map((p) => (
                <View key={p.k} style={s.prizeCell}>
                  <Text style={s.factK}>{p.k}</Text>
                  <Text style={s.prizeVal}>{money(p.v)}</Text>
                </View>
              ))}
            </View>
          )}
        </View>
      )}

      {tops.length > 0 && (
        <View style={[s.band, s.gap, s.pad]}>
          <View style={s.rowBetween}>
            <Text style={s.bandTitle}>Top performers</Text>
            <TouchableOpacity onPress={() => goTab("stats")} hitSlop={10}><Text style={s.bandLink}>Stats</Text></TouchableOpacity>
          </View>
          <View style={s.topRow}>
            {tops.map((t) => (
              <View key={t.tag} style={s.topCell}>
                <View style={[s.topAvatar, { backgroundColor: t.c }]}>
                  <Text style={s.topIni}>{shortCode(t.p.name)}</Text>
                </View>
                <Text style={[s.topTag, { color: t.c }]}>{t.tag}</Text>
                <Text style={s.topName} numberOfLines={1}>{t.p.name}</Text>
                <Text style={s.mutedSm}>{t.val}</Text>
              </View>
            ))}
          </View>
        </View>
      )}

      {(rules.length > 0 || !!r.other) && (
        <View style={[s.band, s.gap, s.pad]}>
          <Text style={s.bandTitle}>Rules</Text>
          {rules.map((x, i) => (
            <View key={x.k} style={[s.kvRow, i === rules.length - 1 && !r.other && { borderBottomWidth: 0 }]}>
              <Text style={s.kvK}>{x.k}</Text>
              <Text style={s.kvV}>{x.v}</Text>
            </View>
          ))}
          {!!r.other && <Text style={[s.body, { marginTop: 10 }]}>{r.other}</Text>}
        </View>
      )}

      {!!league.description && (
        <View style={[s.band, s.gap, s.pad]}>
          <Text style={s.bandTitle}>About</Text>
          <Text style={[s.body, { marginTop: 8 }]}>{league.description}</Text>
        </View>
      )}

      <View style={[s.band, s.gap, s.pad]}>
        <Text style={s.bandTitle}>Organiser</Text>
        <View style={s.orgRow}>
          <View style={s.orgAvatar}><Text style={s.orgIni}>{shortCode(orgLabel)}</Text></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.orgName} numberOfLines={1}>{orgLabel}</Text>
            <Text style={s.mutedSm}>League organiser</Text>
          </View>
          {!!phone && (
            <TouchableOpacity style={s.pillBtn} onPress={() => Linking.openURL(`tel:${phone}`).catch(() => {})} activeOpacity={0.85}>
              <Ionicons name="call-outline" size={15} color={INK} />
              <Text style={s.pillTxt}>Call</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {!!(league.venue || league.city) && (
        <View style={[s.band, s.gap, s.pad]}>
          <Text style={s.bandTitle}>Venue</Text>
          <View style={s.orgRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.orgName} numberOfLines={2}>{league.venue || league.city}</Text>
              {!!league.venue && !!league.city && <Text style={s.mutedSm}>{league.city}</Text>}
            </View>
            <TouchableOpacity
              style={[s.pillBtn, { backgroundColor: GREEN_TINT, borderColor: GREEN_TINT }]}
              activeOpacity={0.85}
              onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([league.venue, league.city].filter(Boolean).join(", "))}`).catch(() => {})}
            >
              <Ionicons name="navigate-outline" size={15} color={GREEN_DARK} />
              <Text style={[s.pillTxt, { color: GREEN_DARK }]}>Directions</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
}

function ordinal(n: number) {
  const v = n % 100;
  const suf = v >= 11 && v <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th";
  return `${n}${suf}`;
}

/** Group stage, then each knockout round, with its first date and state. */
function buildStages(matches: Match[]) {
  if (matches.length === 0) return [];
  const buckets: { name: string; order: number; ms: Match[] }[] = [];
  const add = (name: string, order: number, m: Match) => {
    let b = buckets.find((x) => x.name === name);
    if (!b) { b = { name, order, ms: [] }; buckets.push(b); }
    b.ms.push(m);
  };
  matches.forEach((m) => {
    if (m.stage === "knockout") add(m.roundName || `Round ${m.round || 1}`, 100 + (m.round || 1), m);
    else if (m.stage === "extra") return;
    else add(m.group || m.stage === "group" ? "Groups" : "League", 0, m);
  });
  buckets.sort((a, b) => a.order - b.order);
  let seenNow = false;
  return buckets.map((b) => {
    const done = b.ms.every(isOver);
    let state: "done" | "now" | "next" = done ? "done" : "next";
    if (!done && !seenNow) { state = "now"; seenNow = true; }
    const dates = b.ms.map((m) => m.date).filter(Boolean).sort();
    const when = dates.length
      ? dates[0] === dates[dates.length - 1] ? shortDay(dates[0]) : `${shortDay(dates[0])} – ${shortDay(dates[dates.length - 1])}`
      : "";
    return { name: b.name, state, when };
  });
}

// =============================================================================
// FIXTURES
// =============================================================================
function FixturesTab({
  matches, teams, teamById, myTeam, openMatch,
}: {
  matches: Match[]; teams: Team[]; teamById: Record<string, Team>; myTeam: Team | null; openMatch: (id: string) => void;
}) {
  const [filter, setFilter] = useState("all");
  const groups = Array.from(new Set(teams.map((t) => t.group).filter(Boolean))).sort();
  const hasKO = matches.some((m) => m.stage === "knockout");
  const chips = [
    { k: "all", t: "All" },
    ...(myTeam ? [{ k: "mine", t: "My team" }] : []),
    ...groups.map((g) => ({ k: `g:${g}`, t: `Group ${g}` })),
    ...(hasKO ? [{ k: "ko", t: "Knockout" }] : []),
  ];

  const shown = matches.filter((m) => {
    if (filter === "mine") return !!myTeam && (m.teamAId === myTeam.id || m.teamBId === myTeam.id);
    if (filter === "ko") return m.stage === "knockout";
    if (filter.startsWith("g:")) {
      const g = filter.slice(2);
      return m.group === g || (m.stage !== "knockout" && (teamById[m.teamAId]?.group === g || teamById[m.teamBId]?.group === g));
    }
    return true;
  });

  // Live first, then upcoming by date, then results newest first.
  const sections: { title: string; ms: Match[] }[] = [];
  const liveMs = shown.filter((m) => m.status === "live");
  if (liveMs.length) sections.push({ title: "Live now", ms: liveMs });
  const byDay = (list: Match[], desc: boolean, suffix: string) => {
    const days: Record<string, Match[]> = {};
    list.forEach((m) => { (days[m.date || ""] = days[m.date || ""] || []).push(m); });
    Object.keys(days).sort((a, b) => (desc ? b.localeCompare(a) : (a || "9999").localeCompare(b || "9999"))).forEach((d) => {
      const rel = relDay(d);
      const title = d ? `${rel === "Today" || rel === "Tomorrow" ? `${rel} · ` : ""}${dayLabel(d)}${suffix}` : `Date TBD${suffix}`;
      sections.push({ title, ms: days[d].sort((a, b) => sortKey(a).localeCompare(sortKey(b))) });
    });
  };
  byDay(shown.filter((m) => !isOver(m) && m.status !== "live"), false, "");
  byDay(shown.filter(isOver), true, " · Results");

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipBar} contentContainerStyle={s.chipRow}>
        {chips.map((c) => {
          const on = c.k === filter;
          return (
            <TouchableOpacity key={c.k} onPress={() => setFilter(c.k)} activeOpacity={0.85}
              style={[s.chip, on && { backgroundColor: HEADER_BG, borderColor: HEADER_BG }]}>
              <Text style={[s.chipTxt, on && { color: "#FFFFFF" }]}>{c.t}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
      {sections.length === 0 ? (
        <Empty icon="calendar-outline" title="No fixtures yet" sub="Matches show here once the organiser schedules them." />
      ) : sections.map((sec) => (
        <View key={sec.title}>
          <Text style={[s.dayHead, sec.title === "Live now" && { color: LIVE_RED }]}>{sec.title}</Text>
          <View style={s.band}>
            {sec.ms.map((m, i) => (
              <MatchRow key={m.id} m={m} teamById={teamById} myTeamId={myTeam?.id || null} onPress={() => openMatch(m.id)} first={i === 0} />
            ))}
          </View>
        </View>
      ))}
    </View>
  );
}

// =============================================================================
// TABLE
// =============================================================================
function TableTab({ league, table, matches, myTeam }: { league: League; table: Row[]; matches: Match[]; myTeam: Team | null }) {
  const isKO = league.format === "knockout";
  const groupKeys = Array.from(new Set(table.map((r) => r.group)));
  const qualify = league.format === "groups_knockout" ? Number(league.qualifyPerGroup || 2) : 0;
  const ko = matches.filter((m) => m.stage === "knockout");
  const rounds = Array.from(new Set(ko.map((m) => m.round || 1))).sort((a, b) => a - b);

  return (
    <View>
      {!isKO && table.length === 0 && (
        <Empty icon="podium-outline" title="No table yet" sub="The table fills in as teams are added and matches finish." />
      )}
      {!isKO && groupKeys.map((g) => {
        const rows = table.filter((r) => r.group === g);
        return (
          <View key={g || "all"} style={[s.band, s.gap]}>
            <View style={s.bandHead}>
              <Text style={s.bandTitle}>{g ? `Group ${g}` : "Points table"}</Text>
              {qualify > 0 && <Text style={s.mutedSm}>Top {qualify} go through</Text>}
            </View>
            <View style={s.thead}>
              <Text style={[s.th, { width: 20, textAlign: "left" }]}>#</Text>
              <Text style={[s.th, { flex: 1, textAlign: "left" }]}>TEAM</Text>
              <Text style={[s.th, { width: 24 }]}>P</Text>
              <Text style={[s.th, { width: 24 }]}>W</Text>
              <Text style={[s.th, { width: 24 }]}>L</Text>
              <Text style={[s.th, { width: 54, textAlign: "right" }]}>NRR</Text>
              <Text style={[s.th, { width: 36, textAlign: "right" }]}>PTS</Text>
            </View>
            {rows.map((r, i) => {
              const mine = myTeam?.id === r.id;
              const cut = qualify > 0 && i === qualify - 1 && rows.length > qualify;
              return (
                <View key={r.id} style={[s.tr, mine && { backgroundColor: GREEN_TINT },
                  cut ? { borderBottomWidth: 2, borderBottomColor: GREEN, borderStyle: "dashed" } : null]}>
                  <Text style={[s.td, { width: 20, textAlign: "left", fontWeight: "600", color: qualify > 0 && i < qualify ? GREEN_DARK : MUTED }]}>{i + 1}</Text>
                  <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 9 }}>
                    <Crest name={r.name} url={r.logoUrl} color={r.color} size={28} radius={8} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={[s.trName, mine && { fontWeight: "600" }]} numberOfLines={1}>{r.name}</Text>
                      {r.form.length > 0 && (
                        <View style={{ flexDirection: "row", gap: 3, marginTop: 4 }}>
                          {r.form.map((f, j) => (
                            <View key={j} style={[s.formBox, { backgroundColor: f === "W" ? GREEN : f === "L" ? LOSS : FAINT }]}>
                              <Text style={s.formTxt}>{f}</Text>
                            </View>
                          ))}
                        </View>
                      )}
                    </View>
                  </View>
                  <Text style={[s.td, { width: 24 }]}>{r.played}</Text>
                  <Text style={[s.td, { width: 24 }]}>{r.won}</Text>
                  <Text style={[s.td, { width: 24 }]}>{r.lost}</Text>
                  <Text style={[s.td, { width: 54, textAlign: "right", fontSize: 12.5, color: r.played === 0 ? MUTED : r.nrr < 0 ? "#9A3412" : GREEN_DARK }]}>
                    {r.played === 0 ? "–" : `${r.nrr >= 0 ? "+" : ""}${r.nrr.toFixed(3)}`}
                  </Text>
                  <Text style={[s.td, { width: 36, textAlign: "right", fontSize: 15, fontWeight: "600" }]}>{r.points}</Text>
                </View>
              );
            })}
          </View>
        );
      })}

      {rounds.length > 0 && (
        <View style={[s.band, s.gap, s.pad]}>
          <Text style={s.bandTitle}>Knockout path</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, marginTop: 12 }}>
            {rounds.map((rd, ri) => {
              const ms = ko.filter((m) => (m.round || 1) === rd).sort((a, b) => sortKey(a).localeCompare(sortKey(b)));
              const last = ri === rounds.length - 1;
              return (
                <View key={rd} style={{ width: 150, gap: 8, justifyContent: "center" }}>
                  {ms.map((m) => {
                    const w = isDone(m) ? winnerOf(m) : null;
                    return (
                      <View key={m.id} style={[s.koBox, last && { backgroundColor: HEADER_BG }]}>
                        <Text style={[s.koLabel, last && { color: MINT }]} numberOfLines={1}>
                          {m.roundName || `Round ${rd}`}{m.date ? ` · ${shortDay(m.date)}` : ""}
                        </Text>
                        <Text style={[s.koTeam, last && { color: "#FFFFFF" }, w === m.teamAId && { fontWeight: "700" }]} numberOfLines={1}>{m.teamAName}</Text>
                        <Text style={[s.koTeam, last && { color: "#FFFFFF" }, w === m.teamBId && { fontWeight: "700" }]} numberOfLines={1}>{m.teamBName}</Text>
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </ScrollView>
        </View>
      )}

      {!isKO && table.length > 0 && (
        <View style={s.legend}>
          {qualify > 0 && (
            <View style={s.legendItem}><View style={{ width: 18, borderTopWidth: 2, borderColor: GREEN, borderStyle: "dashed" }} /><Text style={s.legendTxt}>Qualify line</Text></View>
          )}
          {myTeam && (
            <View style={s.legendItem}><View style={{ width: 12, height: 12, borderRadius: 3, backgroundColor: GREEN_TINT, borderWidth: 1, borderColor: "#BFE3CB" }} /><Text style={s.legendTxt}>Your team</Text></View>
          )}
          <Text style={s.legendTxt}>Win {Number(league.pointsWin ?? 2)} pts · Tie/NR {Number(league.pointsDraw ?? 1)} pt</Text>
          {table.filter((r: any) => r.adj).map((r: any) => (
            <Text key={`adj${r.id}`} style={s.legendTxt}>{r.name}: {r.adj > 0 ? "+" : ""}{r.adj} pts{r.adjNote ? ` (${r.adjNote})` : ""}</Text>
          ))}
        </View>
      )}
    </View>
  );
}

// =============================================================================
// TEAMS
// =============================================================================
function TeamsTab({
  teams, table, myTeam, openPlayer,
}: {
  teams: Team[]; table: Row[]; myTeam: Team | null; openPlayer: (uid: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (teams.length === 0) return <Empty icon="people-outline" title="No teams yet" sub="Teams show here once the organiser adds them." />;

  const rowOf = (id: string) => table.find((r) => r.id === id);
  const others = teams.filter((t) => t.id !== myTeam?.id);
  const groups = Array.from(new Set(others.map((t) => t.group))).sort();

  const Squad = ({ t }: { t: Team }) => (
    <View style={s.squad}>
      {t.players.length === 0 ? (
        <Text style={s.mutedSm}>Squad not added yet</Text>
      ) : t.players.map((p, i) => {
        const linked = !!p.uid;
        const cap = !!t.captainName && p.name.trim().toLowerCase() === t.captainName.trim().toLowerCase();
        return (
          <TouchableOpacity key={`${p.name}-${i}`} style={s.pChip} disabled={!linked}
            onPress={() => p.uid && openPlayer(p.uid)} activeOpacity={0.8}>
            <View style={[s.pDot, { backgroundColor: linked ? GREEN : FAINT }]}>
              <Text style={s.pIni}>{shortCode(p.name)}</Text>
            </View>
            <Text style={s.pName} numberOfLines={1}>{p.name}{cap ? " (C)" : ""}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );

  return (
    <View>
      {myTeam && (
        <View style={[s.band, s.pad]}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Crest name={myTeam.name} url={myTeam.logoUrl} color={myTeam.color} size={48} radius={12} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.myKicker}>YOUR TEAM{myTeam.group ? ` · GROUP ${myTeam.group}` : ""}</Text>
              <Text style={[s.myName, { fontSize: 16 }]} numberOfLines={1}>{myTeam.name}</Text>
              <Text style={s.mutedSm}>{myTeam.captainName ? `Captain ${myTeam.captainName} · ` : ""}{myTeam.players.length} players</Text>
            </View>
          </View>
          <Squad t={myTeam} />
          <Text style={[s.smallNote, { paddingBottom: 0 }]}>Green = PlayOn profile linked. Tap to open the profile.</Text>
        </View>
      )}
      {groups.map((g) => (
        <View key={g || "all"}>
          <Text style={s.dayHead}>{g ? `Group ${g}` : myTeam ? "Other teams" : "All teams"}</Text>
          <View style={s.band}>
            {others.filter((t) => t.group === g).map((t, i) => {
              const r = rowOf(t.id);
              const isOpen = open === t.id;
              return (
                <View key={t.id} style={[i > 0 && { borderTopWidth: 1, borderTopColor: LINE }]}>
                  <TouchableOpacity style={s.teamRow} onPress={() => setOpen(isOpen ? null : t.id)} activeOpacity={0.8}>
                    <Crest name={t.name} url={t.logoUrl} color={t.color} size={40} radius={10} />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.orgName} numberOfLines={1}>{t.name}</Text>
                      <Text style={s.mutedSm} numberOfLines={1}>{t.captainName ? `C: ${t.captainName} · ` : ""}{t.players.length} players</Text>
                    </View>
                    {r && r.played > 0 && (
                      <View style={{ alignItems: "flex-end" }}>
                        <Text style={s.teamRec}>{r.won}W {r.lost}L</Text>
                        <Text style={s.mutedXs}>{r.points} pts</Text>
                      </View>
                    )}
                    <Ionicons name={isOpen ? "chevron-up" : "chevron-down"} size={16} color={FAINT} />
                  </TouchableOpacity>
                  {isOpen && <View style={{ paddingHorizontal: 20, paddingBottom: 14 }}><Squad t={t} /></View>}
                </View>
              );
            })}
          </View>
        </View>
      ))}
    </View>
  );
}

// =============================================================================
// STATS
// =============================================================================
function StatsTab({ stats, matches }: { stats: PlayerStat[] | null; matches: Match[] }) {
  if (stats === null) return <View style={[s.band, { paddingVertical: 40 }]}><ActivityIndicator color={GREEN} /></View>;
  if (stats.length === 0) return <Empty icon="stats-chart-outline" title="No stats yet" sub="Player numbers show here once matches are scored." />;

  const played = matches.filter(isDone).length;
  const totals = stats.reduce((a, p) => ({ runs: a.runs + p.runs, sixes: a.sixes + p.sixes, wk: a.wk + p.wickets }), { runs: 0, sixes: 0, wk: 0 });
  const nums = [
    { k: "Matches", v: String(played) },
    { k: "Runs", v: totals.runs.toLocaleString("en-IN") },
    { k: "Sixes", v: String(totals.sixes) },
    { k: "Wickets", v: String(totals.wk) },
  ];

  const top = (key: (p: PlayerStat) => number, n = 5) =>
    stats.filter((p) => key(p) > 0).sort((a, b) => key(b) - key(a)).slice(0, n);
  const boards = [
    {
      title: "Most runs", c: ORANGE, cols: ["Inn", "SR", "Runs"],
      rows: top((p) => p.runs).map((p) => [String(p.innings), p.balls ? ((p.runs * 100) / p.balls).toFixed(1) : "–", String(p.runs)]),
      names: top((p) => p.runs).map((p) => p.name),
    },
    {
      title: "Most wickets", c: PURPLE, cols: ["Ov", "Econ", "Wkts"],
      rows: top((p) => p.wickets).map((p) => [oversStr(p.bowlBalls), p.bowlBalls ? ((p.conceded * 6) / p.bowlBalls).toFixed(1) : "–", String(p.wickets)]),
      names: top((p) => p.wickets).map((p) => p.name),
    },
    {
      title: "MVP race", c: AMBER, cols: ["Runs", "Wkts", "Pts"],
      rows: top(impactOf).map((p) => [String(p.runs), String(p.wickets), String(impactOf(p))]),
      names: top(impactOf).map((p) => p.name),
    },
  ].filter((b) => b.rows.length > 0);

  return (
    <View>
      <View style={[s.band, s.pad]}>
        <Text style={s.bandTitle}>Season so far</Text>
        <View style={{ flexDirection: "row", marginTop: 12 }}>
          {nums.map((n) => (
            <View key={n.k} style={{ flex: 1 }}>
              <Text style={s.numBig}>{n.v}</Text>
              <Text style={s.mutedXs}>{n.k}</Text>
            </View>
          ))}
        </View>
      </View>
      {boards.map((b) => (
        <View key={b.title} style={[s.band, s.gap]}>
          <View style={[s.bandHead, { justifyContent: "flex-start", gap: 8 }]}>
            <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: b.c }} />
            <Text style={s.bandTitle}>{b.title}</Text>
          </View>
          <View style={s.thead}>
            <Text style={[s.th, { flex: 1, textAlign: "left" }]}>PLAYER</Text>
            {b.cols.map((c) => <Text key={c} style={[s.th, { width: 50, textAlign: "right" }]}>{c.toUpperCase()}</Text>)}
          </View>
          {b.rows.map((row, i) => (
            <View key={b.names[i]} style={s.tr}>
              <Text style={[s.td, { width: 20, textAlign: "left", color: MUTED }]}>{i + 1}</Text>
              <Text style={[s.trName, { flex: 1 }]} numberOfLines={1}>{b.names[i]}</Text>
              {row.map((v, j) => (
                <Text key={j} style={[s.td, { width: 50, textAlign: "right" }, j === row.length - 1 && { fontWeight: "600" }]}>{v}</Text>
              ))}
            </View>
          ))}
        </View>
      ))}
      <Text style={[s.smallNote, { paddingHorizontal: 20 }]}>
        Numbers come from scored matches. MVP points: runs + 1 per four + 2 per six + 20 per wicket.
      </Text>
    </View>
  );
}

// =============================================================================
// STYLES
// =============================================================================
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: PAGE_BG },
  center: { alignItems: "center", justifyContent: "center" },

  // Header
  header: { backgroundColor: HEADER_BG, paddingBottom: 2 },
  headTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingTop: 4 },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  manageBtn: {
    flexDirection: "row", alignItems: "center", gap: 6, height: 32, paddingHorizontal: 12,
    borderRadius: 16, borderWidth: 1, borderColor: "#34404A", marginRight: 4,
  },
  manageTxt: { color: "#FFFFFF", fontSize: 12.5, fontWeight: "500" },
  headMain: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingTop: 2, paddingBottom: 14 },
  headLogo: { width: 60, height: 60, borderRadius: 14, backgroundColor: "#1E2A33" },
  headLogoBlank: { borderWidth: 1, borderColor: "#2C3842", alignItems: "center", justifyContent: "center" },
  headLogoTxt: { color: MINT, fontSize: 17, fontWeight: "600" },
  statusTag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 4 },
  statusTagTxt: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.3 },
  headSeason: { color: HEADER_SUB, fontSize: 12, flexShrink: 1 },
  headName: { color: "#FFFFFF", fontSize: 20, fontWeight: "600", lineHeight: 25, marginTop: 5 },
  headMeta: { color: HEADER_SUB, fontSize: 13, marginTop: 3 },
  headFacts: { flexDirection: "row", gap: 18, paddingHorizontal: 20, paddingBottom: 14 },
  headFact: { flexDirection: "row", alignItems: "center", gap: 6 },
  headFactTxt: { color: "#C9D2DA", fontSize: 12.5 },

  // Tabs (sticky)
  tabBar: { flexDirection: "row", backgroundColor: HEADER_BG, borderTopWidth: 1, borderTopColor: HEADER_LINE, paddingHorizontal: 6 },
  tabBtn: { flex: 1, alignItems: "center", paddingTop: 13 },
  tabTxt: { color: HEADER_DIM, fontSize: 13.5, fontWeight: "500" },
  tabTxtOn: { color: "#FFFFFF", fontWeight: "600" },
  tabLine: { height: 3, alignSelf: "stretch", marginTop: 10, marginHorizontal: 6, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: "transparent" },

  // Bands
  band: { backgroundColor: CARD },
  gap: { marginTop: 8 },
  pad: { paddingHorizontal: 20, paddingTop: 14, paddingBottom: 16 },
  bandHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingTop: 14, paddingBottom: 10 },
  bandTitle: { fontSize: 15, fontWeight: "600", color: INK },
  bandLink: { fontSize: 12.5, fontWeight: "500", color: GREEN },
  rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  mutedSm: { fontSize: 12.5, color: MUTED },
  mutedXs: { fontSize: 11.5, color: MUTED, marginTop: 2 },
  smallNote: { fontSize: 12, color: MUTED, paddingTop: 10, paddingBottom: 4 },
  body: { fontSize: 13.5, lineHeight: 21, color: SECONDARY },
  dayHead: { fontSize: 12.5, fontWeight: "600", color: MUTED, paddingHorizontal: 20, paddingTop: 14, paddingBottom: 6 },
  emptyTitle: { fontSize: 15, fontWeight: "600", color: INK, marginTop: 10 },
  emptySub: { fontSize: 13, color: MUTED, marginTop: 4, textAlign: "center", paddingHorizontal: 30 },

  // Your team band
  myBand: { flexDirection: "row", alignItems: "center", gap: 12, backgroundColor: GREEN_TINT, paddingHorizontal: 20, paddingVertical: 14 },
  myKicker: { fontSize: 11.5, fontWeight: "600", color: GREEN_DARK },
  myName: { fontSize: 15, fontWeight: "600", color: INK, marginTop: 2 },
  myLine: { fontSize: 12.5, color: SECONDARY, marginTop: 2 },

  // Match row
  mr: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 20, paddingVertical: 12, borderTopWidth: 1, borderTopColor: LINE, backgroundColor: CARD },
  mrMeta: { fontSize: 11.5, color: MUTED },
  mrTeam: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  mrName: { flex: 1, fontSize: 14, fontWeight: "500", color: INK },
  mrScore: { fontSize: 14, fontWeight: "600", color: INK },
  mrNote: { fontSize: 12, color: MUTED, marginTop: 8 },
  mrRight: { width: 72, borderLeftWidth: 1, borderLeftColor: LINE, paddingLeft: 12, alignItems: "center" },
  mrR1: { fontSize: 13, fontWeight: "600" },
  mrR2: { fontSize: 11.5, color: MUTED, marginTop: 2 },

  // Facts
  factGrid: { flexDirection: "row", flexWrap: "wrap", marginTop: 6 },
  factCell: { width: "50%", paddingVertical: 10, paddingRight: 12, borderBottomWidth: 1, borderBottomColor: LINE },
  factK: { fontSize: 11.5, color: MUTED },
  factV: { fontSize: 14, fontWeight: "500", color: INK, marginTop: 3 },

  // Progress
  progTrack: { height: 6, borderRadius: 3, backgroundColor: LINE, marginTop: 12, overflow: "hidden" },
  progFill: { height: 6, borderRadius: 3, backgroundColor: GREEN },
  stage: { flex: 1, alignItems: "center", gap: 6 },
  stageDot: { width: 12, height: 12, borderRadius: 6, borderWidth: 2, borderColor: BORDER, backgroundColor: CARD },
  stageName: { fontSize: 12, fontWeight: "500", color: INK },
  stageWhen: { fontSize: 11, color: MUTED },

  // Prize
  prizeTop: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 12 },
  prizeIcon: { width: 48, height: 48, borderRadius: 12, backgroundColor: AMBER_TINT, alignItems: "center", justifyContent: "center" },
  prizeBig: { fontSize: 24, fontWeight: "600", color: INK },
  prizeFee: { fontSize: 15, fontWeight: "600", color: INK },
  prizeRow: { flexDirection: "row", gap: 8, marginTop: 14 },
  prizeCell: { flex: 1, backgroundColor: FILL, paddingHorizontal: 12, paddingVertical: 10 },
  prizeVal: { fontSize: 14, fontWeight: "600", color: INK, marginTop: 2 },

  // Top performers
  topRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  topCell: { flex: 1, backgroundColor: FILL, paddingVertical: 12, paddingHorizontal: 8, alignItems: "center" },
  topAvatar: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center" },
  topIni: { color: "#FFFFFF", fontSize: 14, fontWeight: "600" },
  topTag: { fontSize: 10.5, fontWeight: "700", marginTop: 8 },
  topName: { fontSize: 13, fontWeight: "600", color: INK, marginTop: 2 },

  // Rules
  kvRow: { flexDirection: "row", paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: LINE },
  kvK: { flex: 1, fontSize: 13.5, color: MUTED },
  kvV: { fontSize: 13.5, fontWeight: "500", color: INK, maxWidth: "55%", textAlign: "right" },

  // Organiser / venue
  orgRow: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 12 },
  orgAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: HEADER_BG, alignItems: "center", justifyContent: "center" },
  orgIni: { color: MINT, fontSize: 14, fontWeight: "600" },
  orgName: { fontSize: 14, fontWeight: "600", color: INK },
  pillBtn: {
    flexDirection: "row", alignItems: "center", gap: 6, height: 44, paddingHorizontal: 14,
    borderRadius: 22, borderWidth: 1, borderColor: BORDER,
  },
  pillTxt: { fontSize: 13, fontWeight: "600", color: INK },

  // Fixtures chips
  chipBar: { backgroundColor: CARD, flexGrow: 0 },
  chipRow: { gap: 8, paddingHorizontal: 16, paddingVertical: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18, borderWidth: 1, borderColor: BORDER, backgroundColor: CARD },
  chipTxt: { fontSize: 13, fontWeight: "500", color: SECONDARY },

  // Tables
  thead: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 8, backgroundColor: FILL },
  th: { fontSize: 11, fontWeight: "600", color: MUTED, textAlign: "center" },
  tr: { flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: LINE },
  td: { fontSize: 13.5, color: INK, textAlign: "center" },
  trName: { fontSize: 13.5, fontWeight: "500", color: INK },
  formBox: { width: 15, height: 15, borderRadius: 4, alignItems: "center", justifyContent: "center" },
  formTxt: { color: "#FFFFFF", fontSize: 9, fontWeight: "700" },
  koBox: { backgroundColor: FILL, paddingHorizontal: 12, paddingVertical: 10 },
  koLabel: { fontSize: 11, color: MUTED },
  koTeam: { fontSize: 13, fontWeight: "500", color: INK, marginTop: 3 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 16, paddingHorizontal: 20, paddingVertical: 14 },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  legendTxt: { fontSize: 12, color: SECONDARY },

  // Teams
  squad: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 14 },
  pChip: { flexDirection: "row", alignItems: "center", gap: 6, paddingLeft: 4, paddingRight: 10, paddingVertical: 4, borderRadius: 16, backgroundColor: PAGE_BG, maxWidth: "100%" },
  pDot: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  pIni: { color: "#FFFFFF", fontSize: 9, fontWeight: "700" },
  pName: { fontSize: 12.5, color: INK, flexShrink: 1 },
  teamRow: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 20, paddingVertical: 12 },
  teamRec: { fontSize: 13, fontWeight: "600", color: INK },

  // Stats
  numBig: { fontSize: 20, fontWeight: "600", color: INK },

  // Footer
  footer: {
    position: "absolute", left: 0, right: 0, bottom: 0, flexDirection: "row", gap: 10,
    backgroundColor: CARD, borderTopWidth: 1, borderTopColor: "#E4E6EA", paddingHorizontal: 20, paddingTop: 12,
  },
  footGhost: {
    flex: 1, height: 48, borderRadius: 10, borderWidth: 1, borderColor: BORDER,
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
  },
  footGhostTxt: { fontSize: 14, fontWeight: "600", color: INK },
  footMain: { flex: 2, height: 48, borderRadius: 10, backgroundColor: GREEN, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  footMainTxt: { fontSize: 14, fontWeight: "600", color: "#FFFFFF" },
  liveDotWhite: { width: 8, height: 8, borderRadius: 4, backgroundColor: "#FFFFFF" },
});
