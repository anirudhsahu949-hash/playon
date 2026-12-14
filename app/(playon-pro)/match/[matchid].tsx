import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  Text,
  Image,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  SafeAreaView,
  StatusBar,
  Platform,
  ActivityIndicator,
  Linking,
  Animated,
  RefreshControl,
  useWindowDimensions,
} from "react-native";
import Svg, { G, Rect, Line as SvgLine, Polyline, Circle, Text as SvgText } from "react-native-svg";
import PagerView from "react-native-pager-view";

// ViewPager2 under the hood: it hands a horizontal drag to a scrollable child
// (the over rail, the chip rail) instead of swallowing it, which a nested
// horizontal ScrollView cannot do on Android.
const AnimatedPager = Animated.createAnimatedComponent(PagerView);
import { db } from "../../../firebaseConfig";
import {
  doc, getDoc, onSnapshot, collection, query, where, getDocs, limit,
} from "firebase/firestore";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";

import useMatchViewers from "../../../hooks/useMatchViewers";
import { shareMatch } from "../../../components/match-tools/Shareinvite";

// =============================================================================
// 🏏 MATCH SCREEN — redesign of 13 Dec 2026
//
//   Dark header (same colour as the home screen) + tab strip + score block,
//   then a light page of full-width white bands — no card inside a card.
//   Tabs swipe left/right: Live · Scorecard · Matches · Points Table · Stats
//   · Graphs · Info.
//
//   The "need X runs in Y balls" strip shows on the Live tab only.
//   Team crests use the photo the league host added (match doc first, then
//   the team doc), with the coloured initials as the fallback.
// =============================================================================

// ── Theme ────────────────────────────────────────────────────────────────────
const NAVY       = "#101418";   // same as the home screen header
const NAVY_LINE  = "rgba(255,255,255,.08)";
const ON_NAVY    = "rgba(255,255,255,.88)";
const ON_NAVY_2  = "rgba(255,255,255,.62)";
const ON_NAVY_3  = "rgba(255,255,255,.58)";

const PAGE_BG   = "#F2F3F5";
const CARD      = "#FFFFFF";
const INK       = "#15171C";
const SECONDARY = "#3C4049";
const MUTED     = "#6B7280";
const FAINT     = "#9AA0AA";
const LINE      = "#EDEEF1";
const BORDER    = "#DCDFE4";
const FILL      = "#F7F8F9";
const HEAD_FILL = "#F1F2F4";

const GREEN       = "#16A34A";
const GREEN_DARK  = "#15803D";
const GREEN_TINT  = "#E8F6ED";
const GREEN_BRIGHT = "#2ED47A";
const SCORE_MINT   = "#7EE0C3";   // softer than white, like CREX
const LIVE_RED    = "#E5102E";
const AMBER       = "#B4700B";
const AMBER_BAND  = "#FBF3E4";
const AMBER_INK   = "#9A6B00";
const GOLD        = "#F2CD6B";
const TAB_UNDER   = "#2FD36A";   // home screen tab line
const FOUR_BLUE   = "#1157D4";
const SIX_PURPLE  = "#6B2BD9";
const SLATE       = "#9AA3AD";

const TEAM_COLORS = ["#16A34A", "#1157D4", "#9A3412", "#6B2BD9", "#0F766E", "#B4700B"];
const UNDERLINE_BASE = 100;
// Android draws under a see-through status bar, so the header starts below it.
const NAV_PAD = Platform.OS === "android" ? (StatusBar.currentHeight || 0) : 0;

type TabKey = "live" | "scorecard" | "matches" | "points" | "stats" | "graphs" | "info";
const TAB_KEYS: TabKey[] = ["info", "live", "scorecard", "matches", "stats", "graphs", "points"];
const START_TAB: TabKey = "live";   // always opens on Live
const TAB_LABELS: Record<TabKey, string> = {
  live: "Live",
  scorecard: "Scorecard",
  matches: "Matches",
  points: "Points Table",
  stats: "Stats",
  graphs: "Graphs",
  info: "Info",
};

// Nobody records an official Man of the Match, so we work it out from the
// scoring itself. Kept deliberately simple so the number can be explained
// on screen: a wicket is worth about twenty runs, a six two runs extra.
const IMPACT = { four: 1, six: 2, wicket: 20, maiden: 8 };
const impactOf = (p: PlayerStat) =>
  p.runs + p.fours * IMPACT.four + p.sixes * IMPACT.six + p.wickets * IMPACT.wicket;

const ORANGE = "#C2410C";
const MVP_GOLD = "#A16207";
const PURPLE = "#6B2BD9";

type StatCat = "runs" | "wickets" | "sixes" | "sr" | "econ";
const STAT_CATS: { key: StatCat; label: string }[] = [
  { key: "runs",    label: "Most runs" },
  { key: "wickets", label: "Most wickets" },
  { key: "sixes",   label: "Most sixes" },
  { key: "sr",      label: "Strike rate" },
  { key: "econ",    label: "Economy" },
];

/** round_robin → Round robin */
const pretty = (v: string) =>
  !v ? "" : v.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const money = (n: number) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

const LEAGUE_STATUS: Record<string, { label: string; bg: string; fg: string }> = {
  registration_open: { label: "Registering", bg: GREEN_TINT, fg: GREEN_DARK },
  ongoing:           { label: "Ongoing",     bg: "#FDECEE",  fg: LIVE_RED },
  completed:         { label: "Completed",   bg: "#ECEEF1",  fg: SECONDARY },
};

// ── Small helpers ────────────────────────────────────────────────────────────
const oversStr = (b: number) => `${Math.floor((b || 0) / 6)}.${(b || 0) % 6}`;
const oversDec = (b: number) => (b || 0) / 6;
const fixed2 = (n: number) => (isFinite(n) && n > 0 ? n.toFixed(2) : "–");

function shortCode(name: string) {
  const words = (name || "").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return words.slice(0, 3).map((w) => w[0]).join("").toUpperCase();
  return (words[0] || "?").slice(0, 3).toUpperCase();
}

function fallbackColor(name: string) {
  let h = 0;
  for (let i = 0; i < (name || "").length; i++) h = (h * 31 + name.charCodeAt(i)) % 997;
  return TEAM_COLORS[h % TEAM_COLORS.length];
}

const isLegalBall = (b: any) => {
  const l = String(b?.label ?? "");
  return l !== "Wd" && l !== "Nb" && !l.startsWith("Wd+") && !l.startsWith("Nb+");
};

/** Runs and wickets for each completed (or in-progress) over. */
function perOverRuns(timeline: any[]) {
  const overs: { over: number; runs: number; wickets: number }[] = [];
  let runs = 0, wkts = 0, legal = 0, num = 1;
  for (const b of timeline || []) {
    runs += b.runs || 0;
    if (b.w) wkts += 1;
    if (isLegalBall(b)) legal += 1;
    if (legal === 6) {
      overs.push({ over: num, runs, wickets: wkts });
      num += 1; runs = 0; wkts = 0; legal = 0;
    }
  }
  if (legal > 0 || runs > 0 || wkts > 0) overs.push({ over: num, runs, wickets: wkts });
  return overs;
}

/** Balls of the over currently being bowled, plus that over's number. */
function currentOver(timeline: any[]) {
  const tl = timeline || [];
  let legal = 0, start = tl.length;
  for (let i = tl.length - 1; i >= 0; i--) {
    if (isLegalBall(tl[i])) legal += 1;
    if (legal === 6) { start = i; break; }
    start = i;
  }
  const balls = tl.slice(start);
  const before = tl.slice(0, start).filter(isLegalBall).length;
  return { balls, overNum: Math.floor(before / 6) + 1, runs: balls.reduce((t: number, b: any) => t + (b.runs || 0), 0) };
}

/** "Today" / "Tomorrow" / "Sat, 06 Dec" */
function dateLine(dateStr: string): string {
  if (!dateStr) return "Date TBA";
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const now = new Date();
  const tom = new Date(); tom.setDate(now.getDate() + 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === tom.toDateString()) return "Tomorrow";
  return d.toLocaleDateString("en-IN", { weekday: "short", day: "2-digit", month: "short" });
}

/** Every over of the innings, so the strip can be scrolled back. */
type OverGroup = { overNum: number; balls: any[]; runs: number };
function groupOvers(timeline: any[]): OverGroup[] {
  const out: OverGroup[] = [];
  let legal = 0, num = 1, runs = 0;
  let cur: any[] = [];
  for (const b of timeline || []) {
    cur.push(b);
    runs += b.runs || 0;
    if (isLegalBall(b)) legal += 1;
    if (legal === 6) {
      out.push({ overNum: num, balls: cur, runs });
      num += 1; legal = 0; cur = []; runs = 0;
    }
  }
  if (cur.length) out.push({ overNum: num, balls: cur, runs });
  return out;
}

/** Fall of wickets, derived from the ball timeline. */
function fallOfWickets(timeline: any[]) {
  const out: { wkt: number; runs: number; overs: string; name: string }[] = [];
  let runs = 0, legal = 0, wkt = 0;
  for (const b of timeline || []) {
    runs += b.runs || 0;
    if (isLegalBall(b)) legal += 1;
    if (b.w) {
      wkt += 1;
      out.push({ wkt, runs, overs: oversStr(legal), name: b.outPlayer || b.batsman || b.striker || "" });
    }
  }
  return out;
}

const ballLabel = (b: any) => {
  if (b?.w) return "W";
  const l = String(b?.label ?? "");
  if (l) return l;
  return String(b?.runs ?? 0);
};

function ballStyle(b: any) {
  if (b?.w) return { bg: LIVE_RED, border: LIVE_RED, fg: "#FFFFFF", bold: true as const };
  if (b?.runs === 6) return { bg: SIX_PURPLE, border: SIX_PURPLE, fg: "#FFFFFF", bold: true as const };
  if (b?.runs === 4) return { bg: FOUR_BLUE, border: FOUR_BLUE, fg: "#FFFFFF", bold: true as const };
  const l = String(b?.label ?? "");
  if (l.startsWith("Wd") || l.startsWith("Nb")) {
    return { bg: "#FFFFFF", border: AMBER, fg: AMBER, bold: true as const };
  }
  return { bg: "#FFFFFF", border: BORDER, fg: INK, bold: false as const };
}

/** "16.3" style numbers and a short line for each ball, for the Ball by ball list. */
function describeBalls(timeline: any[]) {
  let legal = 0;
  return (timeline || []).map((b: any) => {
    const num = `${Math.floor(legal / 6)}.${(legal % 6) + 1}`;
    if (isLegalBall(b)) legal += 1;
    const l = String(b?.label ?? "");
    const r = Number(b?.runs || 0);
    let text = "";
    if (b?.w) text = "OUT";
    else if (l.startsWith("Wd")) text = r > 1 ? `Wide, ${r} runs` : "Wide";
    else if (l.startsWith("Nb")) text = r > 1 ? `No ball, ${r} runs` : "No ball";
    else if (l === "B") text = "Bye, 1 run";
    else if (l === "Lb") text = "Leg bye, 1 run";
    else if (r === 6) text = "SIX";
    else if (r === 4) text = "FOUR";
    else if (r === 0) text = "Dot ball";
    else text = `${r} run${r === 1 ? "" : "s"}`;
    return { num, text, ball: b };
  });
}

function countBoundaries(inn: any) {
  let fours = 0, sixes = 0;
  (inn?.battingCard || []).forEach((b: any) => { fours += Number(b.fours || 0); sixes += Number(b.sixes || 0); });
  return { fours, sixes };
}

function extrasOf(inn: any) {
  const ex = inn?.extras || {};
  return (ex.wide || 0) + (ex.noBall || 0) + (ex.bye || 0) + (ex.legBye || 0) + (ex.penalty || 0);
}

/** Toss is stored either as a sentence or as { winner, decision }. */
function tossText(sc: any) {
  const t = sc?.toss;
  if (typeof t === "string") return t;
  if (t?.winner) return `${t.winner} won the toss and chose to ${t.decision || "bat"}`;
  if (t?.wonBy) return `${t.wonBy} won the toss and chose to ${t.elected || t.decision || "bat"}`;
  return "";
}

// ── Crest ────────────────────────────────────────────────────────────────────
function Crest({ name, url, size, radius }: { name: string; url?: string | null; size: number; radius?: number }) {
  const r = radius ?? 8;
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  if (url && !broken) {
    return (
      <Image
        source={{ uri: url }}
        onError={() => setBroken(true)}
        style={{ width: size, height: size, borderRadius: r, backgroundColor: "#E9EBEE" }}
      />
    );
  }
  return (
    <View
      style={{
        width: size, height: size, borderRadius: r, backgroundColor: fallbackColor(name),
        alignItems: "center", justifyContent: "center",
      }}
    >
      <Text style={{ fontSize: size * 0.3, fontWeight: "800", color: "#FFFFFF" }}>{shortCode(name)}</Text>
    </View>
  );
}

// =============================================================================
// SCREEN
// =============================================================================
export default function MatchScreen() {
  const params = useLocalSearchParams();
  const matchId = (params.matchId ?? params.matchid) as string;
  const router = useRouter();
  const { width } = useWindowDimensions();

  const [match, setMatch] = useState<any>(null);
  const [sc, setSc] = useState<any>(null);
  const [leagueName, setLeagueName] = useState("");
  const [loading, setLoading] = useState(true);

  const [tab, setTab] = useState<TabKey>(START_TAB);
  const [tabLayouts, setTabLayouts] = useState<{ x: number; w: number }[]>([]);
  const tabScrollRef = useRef<ScrollView>(null);
  const [tabsContentW, setTabsContentW] = useState(0);
  const pagerRef = useRef<any>(null);
  const pagerPos = useRef(new Animated.Value(TAB_KEYS.indexOf(START_TAB))).current;
  const pagerOff = useRef(new Animated.Value(0)).current;
  // position + offset = where the pager sits, as a float across the tabs
  const progress = useMemo(() => Animated.add(pagerPos, pagerOff), []);

  const [innTab, setInnTab] = useState<"a" | "b">("a");
  const innTabTouched = useRef(false);
  const [points, setPoints] = useState<PointsRow[] | null>(null);
  const [league, setLeague] = useState<any>(null);
  const [teams, setTeams] = useState<any[] | null>(null);
  const [fixtures, setFixtures] = useState<Fixture[] | null>(null);
  const [stats, setStats] = useState<PlayerStat[] | null>(null);
  const [statCat, setStatCat] = useState<StatCat>("runs");
  const [refreshing, setRefreshing] = useState(false);
  const [logos, setLogos] = useState<{ a?: string | null; b?: string | null }>({});

  const viewerCount = useMatchViewers(matchId, !loading);

  // Like CREX: the header floats over the pages and slides up with the
  // finger — the title row goes, tabs + score stay. It is a native-driven
  // transform (no re-layout), so it never stutters. Each page has its own
  // scroll value; on a tab change the new page is put at the same fold.
  const { height: winH } = useWindowDimensions();
  // Android's navigation bar (buttons or gesture line) sits over the app, so
  // the bottom bar and page ends keep clear of it.
  const insets = useSafeAreaInsets();
  const scrollYs = useRef(TAB_KEYS.map(() => new Animated.Value(0))).current;
  const yNow = useRef<number[]>(TAB_KEYS.map(() => 0)).current;
  const pageRefs = useRef<any[]>([]).current;
  const [navH, setNavH] = useState(0);       // title row
  const [headH, setHeadH] = useState(0);     // title row + tabs + score
  const navHRef = useRef(0);
  navHRef.current = navH;
  const onScrollFor = useMemo(
    () => TAB_KEYS.map((_, i) =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollYs[i] } } }], {
        useNativeDriver: true,
        listener: (e: any) => { yNow[i] = e?.nativeEvent?.contentOffset?.y ?? 0; },
      })
    ),
    []
  );
  const syncFold = (from: number, to: number) => {
    const h = navHRef.current;
    if (!h || from === to || from < 0 || to < 0) return;
    const fold = Math.max(0, Math.min(yNow[from], h));   // how far the header is folded now
    const toFold = Math.max(0, Math.min(yNow[to], h));
    if (Math.abs(toFold - fold) < 1) return;             // already matches
    // Header open: bring the new page back to the top. Folded: move the new
    // page just enough that the header stays where it is.
    const y = fold;
    const node: any = pageRefs[to];
    (node?.scrollTo ? node : node?.getNode?.())?.scrollTo({ y, animated: false });
    yNow[to] = y;
    scrollYs[to].setValue(y);
  };

  // ── Match + live scoring ──────────────────────────────────────────────────
  useEffect(() => {
    if (!matchId) { setLoading(false); return; }
    let unsub: (() => void) | undefined;

    (async () => {
      try {
        const mSnap = await getDoc(doc(db, "leagueMatches", matchId));
        if (mSnap.exists()) {
          const mData = { id: mSnap.id, ...mSnap.data() } as any;
          setMatch(mData);
          if (mData.leagueId) {
            try {
              const lg = await getDoc(doc(db, "leagues", mData.leagueId));
              if (lg.exists()) {
                setLeague({ id: lg.id, ...lg.data() });
                setLeagueName(lg.data().name || "");
              }
            } catch { /* silent */ }
          }
        }
      } catch (e) {
        console.error("match load:", e);
      }

      unsub = onSnapshot(
        doc(db, "matchScoring", matchId),
        (snap) => { setSc(snap.exists() ? snap.data() : null); setLoading(false); },
        (err) => { console.error("scoring sub:", err); setLoading(false); }
      );
    })();

    return () => { if (unsub) unsub(); };
  }, [matchId]);

  // Team photo the league host added — used when the match doc has none.
  useEffect(() => {
    if (!match) return;
    const need = ([[match.teamAId, match.teamALogoUrl, "a"], [match.teamBId, match.teamBLogoUrl, "b"]] as const)
      .filter(([id, url]) => !!id && !url);
    if (!need.length) return;
    Promise.all(need.map(([id]) => getDoc(doc(db, "leagueTeams", id as string)).catch(() => null)))
      .then((snaps) => {
        const next: { a?: string | null; b?: string | null } = {};
        snaps.forEach((snap, i) => {
          const url = snap && snap.exists() ? (snap.data() as any).logoUrl : null;
          if (url) next[need[i][2]] = url;
        });
        setLogos(next);
      });
  }, [match?.id]);

  const teamA = match?.teamAName || "Team A";
  const teamB = match?.teamBName || "Team B";

  // ── Points table (loaded the first time that tab is opened) ───────────────
  useEffect(() => {
    if (tab !== "points" || points !== null || !match?.leagueId) return;
    loadPoints(match.leagueId).then(setPoints).catch((e) => {
      console.error("points load:", e);
      setPoints([]);
    });
  }, [tab, points, match?.leagueId]);

  // ── Teams (Info tab) ──────────────────────────────────────────────────────
  useEffect(() => {
    if (tab !== "info" || teams !== null || !match?.leagueId) return;
    getDocs(query(collection(db, "leagueTeams"), where("leagueId", "==", match.leagueId)))
      .then((snap) => setTeams(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .catch((e) => { console.error("teams load:", e); setTeams([]); });
  }, [tab, teams, match?.leagueId]);

  // ── All matches of the league (Matches tab) ──────────────────────────────
  useEffect(() => {
    if (tab !== "matches" || fixtures !== null || !match?.leagueId) return;
    loadFixtures(match.leagueId).then(setFixtures).catch((e) => {
      console.error("fixtures load:", e);
      setFixtures([]);
    });
  }, [tab, fixtures, match?.leagueId]);

  // ── League stats (Stats tab) ──────────────────────────────────────────────
  useEffect(() => {
    if (tab !== "stats" || stats !== null || !match?.leagueId) return;
    loadLeagueStats(match.leagueId).then(setStats).catch((e) => {
      console.error("stats load:", e);
      setStats([]);
    });
  }, [tab, stats, match?.leagueId]);

  // ── Swipe pager ───────────────────────────────────────────────────────────
  const tabIndex = TAB_KEYS.indexOf(tab);
  const tabRef = useRef<TabKey>(tab);
  tabRef.current = tab;

  const goTab = (key: TabKey) => {
    const i = TAB_KEYS.indexOf(key);
    syncFold(TAB_KEYS.indexOf(tabRef.current), i);
    setTab(key);
    const node: any = pagerRef.current;
    (node?.setPage ? node : node?.getNode?.())?.setPage(i);
  };

  const setFromIndex = (i: number) => {
    const key = TAB_KEYS[Math.max(0, Math.min(TAB_KEYS.length - 1, i))];
    if (key && key !== tabRef.current) {
      syncFold(TAB_KEYS.indexOf(tabRef.current), TAB_KEYS.indexOf(key));
      setTab(key);
    }
  };

  // Drives the underline natively; the listener flips the bold label halfway.
  const onPageScroll = useRef(
    Animated.event([{ nativeEvent: { position: pagerPos, offset: pagerOff } }], {
      useNativeDriver: true,
      listener: (e: any) => {
        const { position, offset } = e.nativeEvent;
        setFromIndex(offset > 0.5 ? position + 1 : position);
      },
    })
  ).current;

  // The rail is wider than the screen, so the active tab has to be brought
  // into view — otherwise the last tabs sit off-screen with nothing selected.
  useEffect(() => {
    const l = tabLayouts[tabIndex];
    if (!l || !width || !tabsContentW) return;
    const max = Math.max(0, tabsContentW - width);
    const x = Math.max(0, Math.min(max, l.x + l.w / 2 - width / 2));
    tabScrollRef.current?.scrollTo({ x, y: 0, animated: true });
  }, [tabIndex, tabsContentW, width, tabLayouts.length]);

  // Header slide, driven by the open page's own scroll value.
  const foldTo = Math.max(1, navH);
  const headerY = scrollYs[Math.max(0, tabIndex)].interpolate({
    inputRange: [0, foldTo], outputRange: [0, -navH], extrapolate: "clamp",
  });
  const navOpacity = scrollYs[Math.max(0, tabIndex)].interpolate({
    inputRange: [0, foldTo * 0.7], outputRange: [1, 0], extrapolate: "clamp",
  });
  // Every page starts under the header and is always tall enough to fold it.
  const padTop = { paddingTop: headH + NAV_PAD, minHeight: winH + navH, paddingBottom: 28 + insets.bottom };
  const padTopGap = { paddingTop: headH + NAV_PAD + BAND_GAP, minHeight: winH + navH, paddingBottom: 28 + insets.bottom };

  const measured = width > 0 && TAB_KEYS.every((_, i) => !!tabLayouts[i]);
  const underline = measured
    ? {
        translateX: progress.interpolate({
          inputRange: TAB_KEYS.map((_, i) => i),
          outputRange: TAB_KEYS.map((_, i) => tabLayouts[i].x + tabLayouts[i].w / 2 - UNDERLINE_BASE / 2),
          extrapolate: "clamp" as const,
        }),
        scaleX: progress.interpolate({
          inputRange: TAB_KEYS.map((_, i) => i),
          outputRange: TAB_KEYS.map((_, i) => (tabLayouts[i].w - 22) / UNDERLINE_BASE),
          extrapolate: "clamp" as const,
        }),
      }
    : null;

  // ── Derived scoring ───────────────────────────────────────────────────────
  const inningsFor = (teamName: string) => {
    if (!sc) return null;
    if (sc.battingTeamName === teamName) {
      return {
        teamName,
        battingCard: sc.battingCard || [],
        bowlingCard: sc.bowlingCard || [],
        timeline: sc.timeline || [],
        runs: sc.runs || 0,
        wickets: sc.wickets || 0,
        balls: sc.balls || 0,
        extras: sc.extras || {},
        strikerCardIdx: sc.strikerCardIdx,
        nonStrikerCardIdx: sc.nonStrikerCardIdx,
        live: sc.status !== "completed",
      };
    }
    if (sc.innings1?.teamName === teamName) {
      const i = sc.innings1;
      return {
        teamName,
        battingCard: i.battingCard || [],
        bowlingCard: i.bowlingCard || [],
        timeline: i.timeline || [],
        runs: i.runs || 0,
        wickets: i.wickets || 0,
        balls: i.balls || 0,
        extras: i.extras || {},
        strikerCardIdx: -1,
        nonStrikerCardIdx: -1,
        live: false,
      };
    }
    return null;
  };

  const innA = inningsFor(teamA);
  const innB = inningsFor(teamB);

  // Open the scorecard on the innings being played, unless the user picked one.
  useEffect(() => {
    if (innTabTouched.current || !sc?.battingTeamName) return;
    setInnTab(sc.battingTeamName === teamB ? "b" : "a");
  }, [sc?.battingTeamName, teamB]);

  const battingName = sc?.battingTeamName || teamA;
  const battingIsA = battingName === teamA;
  const battingTeam = battingIsA ? teamA : teamB;
  const battingLogo = battingIsA ? (match?.teamALogoUrl || logos.a || null) : (match?.teamBLogoUrl || logos.b || null);
  const innNow = battingIsA ? innA : innB;

  const completed = sc?.status === "completed" || match?.status === "finished" || match?.status === "completed";
  const live = !completed && (sc?.status === "live" || match?.status === "live");

  const crr = sc && sc.balls > 0 ? (sc.runs * 6) / sc.balls : 0;
  const ballsLeft = sc?.oversLimit ? sc.oversLimit * 6 - sc.balls : 0;
  const chasing = !!sc && sc.innings === 2 && sc.target != null;
  const rrr = chasing && ballsLeft > 0 ? ((sc.target - sc.runs) * 6) / ballsLeft : null;
  const runsNeeded = chasing ? sc.target - sc.runs : 0;

  const over = currentOver(sc?.timeline || []);
  const perOver = useMemo(() => perOverRuns(sc?.timeline || []), [sc?.timeline?.length]);
  const allOvers = useMemo(() => groupOvers(sc?.timeline || []), [sc?.timeline?.length]);

  // Man of the Match comes out of this match's own two innings.
  const matchStats = useMemo(() => collectStats([sc, sc?.innings1]), [sc]);
  const mom = useMemo(() => {
    const best = [...matchStats].sort((a, b) => impactOf(b) - impactOf(a))[0];
    return best && impactOf(best) > 0 ? best : null;
  }, [matchStats]);

  // Charts are redrawn on every ball, so keep the per-over maths memoised.
  const oversA = useMemo(() => perOverRuns(innA?.timeline || []), [innA?.timeline?.length]);
  const oversB = useMemo(() => perOverRuns(innB?.timeline || []), [innB?.timeline?.length]);

  const striker = sc?.battingCard?.[sc?.strikerCardIdx];
  const nonStriker = sc?.battingCard?.[sc?.nonStrikerCardIdx];
  const currentBowler = (() => {
    if (!sc?.bowlingCard?.length) return null;
    if (typeof sc.currentBowlerIdx === "number" && sc.bowlingCard[sc.currentBowlerIdx]) {
      return sc.bowlingCard[sc.currentBowlerIdx];
    }
    return sc.bowlingCard[sc.bowlingCard.length - 1];
  })();

  const streamUrl = match?.streamUrl || match?.youtubeUrl || null;

  // Team photos: the match doc may not carry them, so fall back to the team docs.
  const logoA = match?.teamALogoUrl || logos.a || null;
  const logoB = match?.teamBLogoUrl || logos.b || null;

  // Live-tab numbers, all worked out from the ball timeline.
  const tl: any[] = sc?.timeline || [];
  const partnership = useMemo(() => {
    let runs = 0, balls = 0;
    for (let i = tl.length - 1; i >= 0; i--) {
      if (tl[i]?.w) break;
      runs += tl[i]?.runs || 0;
      if (isLegalBall(tl[i])) balls += 1;
    }
    return { runs, balls };
  }, [tl.length]);
  const lastWkt = useMemo(() => {
    const f = fallOfWickets(tl);
    return f.length ? f[f.length - 1] : null;
  }, [tl.length]);
  const lastOverRuns = allOvers.length >= 2 ? allOvers[allOvers.length - 2].runs : null;
  const bounds = countBoundaries(innNow);
  const projected = sc?.oversLimit && sc?.balls > 0 ? Math.round(crr * sc.oversLimit) : null;
  const recentBalls = useMemo(() => describeBalls(tl).slice(-6).reverse(), [tl.length]);

  // Live score streams in on its own; these three load once, so give them a pull.
  const onRefresh = () => {
    setRefreshing(true);
    if (tab === "matches") setFixtures(null);
    if (tab === "points") setPoints(null);
    if (tab === "stats") setStats(null);
    if (tab === "info") setTeams(null);
    setTimeout(() => setRefreshing(false), 700);
  };
  const refresher = (
    <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={MUTED} progressViewOffset={headH} />
  );

  const onShare = () =>
    shareMatch({
      teamAName: teamA,
      teamBName: teamB,
      scoreA: match?.scoreA,
      scoreB: match?.scoreB,
      leagueName: leagueName || match?.leagueName,
      status: match?.status,
      liveSummary: match?.liveSummary || sc?.summary,
    });

  if (loading) {
    return (
      <SafeAreaView style={[s.root, s.center]}>
        <StatusBar barStyle="light-content" backgroundColor={NAVY} />
        <ActivityIndicator color={GREEN} size="large" />
      </SafeAreaView>
    );
  }

  const title = `${shortCode(teamA)} vs ${shortCode(teamB)}${sc?.matchNumber ? ` · Match ${sc.matchNumber}` : ""}`;
  const subTitle = [leagueName || match?.leagueName, match?.roundName].filter(Boolean).join(" · ");
  const stateTxt = completed ? "Result" : live ? `Over ${over.overNum}` : "Upcoming";
  const showBothInnings = completed && (!!innA || !!innB);
  const firstInn = sc?.innings1;
  const qualify = Math.max(1, Number(league?.qualifyPerGroup || 2));

  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={NAVY} />
      <View style={{ flex: 1 }}>

      {/* ── HEADER — floats over the pages, slides up with the scroll ───── */}
      <Animated.View
        style={[s.headFloat, { transform: [{ translateY: headerY }] }]}
        onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); if (h && h !== headH) setHeadH(h); }}
      >
      <Animated.View
        style={[s.nav, { opacity: navOpacity }]}
        onLayout={(e) => { const h = Math.round(e.nativeEvent.layout.height); if (h && h !== navH) setNavH(h); }}
      >
        <TouchableOpacity onPress={() => router.back()} hitSlop={12} style={s.navBtn} accessibilityLabel="Back">
          <Ionicons name="arrow-back" size={23} color="#FFFFFF" />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.navTitle} numberOfLines={1}>{title}</Text>
          {!!subTitle && <Text style={s.navSub} numberOfLines={1}>{subTitle}</Text>}
        </View>
        {viewerCount > 0 && (
          <View style={s.watchers}>
            <Ionicons name="eye-outline" size={14} color={ON_NAVY} />
            <Text style={s.watchersTxt}>{viewerCount}</Text>
          </View>
        )}
        <TouchableOpacity onPress={onShare} hitSlop={12} style={s.navBtn} accessibilityLabel="Share match">
          <Ionicons name="share-social-outline" size={20} color="#FFFFFF" />
        </TouchableOpacity>
      </Animated.View>

      {/* ── TABS ─────────────────────────────────────────────────────────── */}
      <View style={s.tabsWrap}>
      <ScrollView
        ref={tabScrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.tabs}
        onContentSizeChange={(w) => setTabsContentW(w)}
      >
        {TAB_KEYS.map((k, i) => {
          const on = k === tab;
          return (
            <TouchableOpacity
              key={k}
              style={s.tab}
              activeOpacity={0.8}
              onPress={() => goTab(k)}
              onLayout={(e) => {
                const { x, width: w } = e.nativeEvent.layout;
                setTabLayouts((prev) => {
                  if (prev[i] && prev[i].x === x && prev[i].w === w) return prev;
                  const next = [...prev];
                  next[i] = { x, w };
                  return next;
                });
              }}
            >
              <Text style={[s.tabTxt, on && s.tabTxtOn]}>{TAB_LABELS[k]}</Text>
            </TouchableOpacity>
          );
        })}
        {!!underline && (
          <Animated.View
            style={[
              s.underline,
              { transform: [{ translateX: underline.translateX }, { scaleX: underline.scaleX }] },
            ]}
          />
        )}
      </ScrollView>
      </View>

      {/* ── SCORE BLOCK — same on every tab ─────────────────────────────── */}
      {showBothInnings ? (
        <>
          <View style={s.twoTeam}>
            <Crest name={teamA} url={logoA} size={38} radius={19} />
            <View style={{ flex: 1, marginLeft: 10, minWidth: 0 }}>
              <View style={s.ttCodeRow}>
                <Text style={s.ttCode}>{shortCode(teamA)}</Text>
                {!!innA && !!innB && innA.runs > innB.runs && <Ionicons name="trophy" size={12} color={GOLD} />}
              </View>
              <Text style={[s.ttScore, !!innA && !!innB && innA.runs < innB.runs && s.ttScoreLost]} numberOfLines={1}>
                {innA ? `${innA.runs}-${innA.wickets}` : "–"}
                <Text style={s.ttOvers}>{innA ? `  (${oversStr(innA.balls)})` : ""}</Text>
              </Text>
            </View>

            <Text style={s.vsTxt}>VS</Text>

            <View style={{ flex: 1, marginRight: 10, minWidth: 0, alignItems: "flex-end" }}>
              <View style={s.ttCodeRow}>
                {!!innA && !!innB && innB.runs > innA.runs && <Ionicons name="trophy" size={12} color={GOLD} />}
                <Text style={s.ttCode}>{shortCode(teamB)}</Text>
              </View>
              <Text style={[s.ttScore, !!innA && !!innB && innB.runs < innA.runs && s.ttScoreLost]} numberOfLines={1}>
                <Text style={s.ttOvers}>{innB ? `(${oversStr(innB.balls)})  ` : ""}</Text>
                {innB ? `${innB.runs}-${innB.wickets}` : "–"}
              </Text>
            </View>
            <Crest name={teamB} url={logoB} size={38} radius={19} />
          </View>

          {!!(sc?.result || match?.liveSummary) && (
            <View style={s.ttResult}>
              <Text style={s.ttResultTxt} numberOfLines={2}>{sc?.result || match?.liveSummary}</Text>
            </View>
          )}
        </>
      ) : (
        <View style={s.scoreBlock}>
          <Crest name={battingTeam} url={battingLogo} size={44} radius={22} />
          <View style={{ flex: 1, marginLeft: 14, minWidth: 0 }}>
            <View style={s.scoreTeamRow}>
              <Text style={s.scoreTeam} numberOfLines={1}>{shortCode(battingTeam)}</Text>
              {live && <Text style={s.scoreInnSm}>{sc?.innings === 2 ? "2nd Inn" : "1st Inn"}</Text>}
            </View>
            <View style={s.scoreLine}>
              <Text style={s.scoreBig}>{innNow ? `${innNow.runs}-${innNow.wickets}` : "–"}</Text>
              <Text style={s.scoreOvers}>
                {innNow ? `(${oversStr(innNow.balls)}${sc?.oversLimit ? ` / ${sc.oversLimit}` : ""})` : ""}
              </Text>
            </View>
          </View>
          <View style={s.scoreRule} />
          <View style={s.scoreRight}>
            {live ? (
              <>
                <View style={s.livePill}>
                  <View style={s.livePillDot} />
                  <Text style={s.livePillTxt}>LIVE</Text>
                </View>
                <Text style={s.scoreInn}>Over {over.overNum}</Text>
              </>
            ) : (
              <Text style={s.scoreState}>{stateTxt}</Text>
            )}
          </View>
        </View>
      )}

      </Animated.View>
      {/* Status-bar strip on Android, so the sliding header never shows under it */}
      {NAV_PAD > 0 && <View style={s.statusStrip} />}

      {/* ── PAGER ────────────────────────────────────────────────────────── */}
      <AnimatedPager
        ref={pagerRef}
        style={{ flex: 1 }}
        initialPage={TAB_KEYS.indexOf(START_TAB)}
        onPageScroll={onPageScroll}
        onPageSelected={(e: any) => setFromIndex(e.nativeEvent.position)}
      >
        {/* ══ INFO ══ */}
        <View key="info" style={{ flex: 1 }}>
          <Animated.ScrollView ref={(r: any) => { pageRefs[0] = r; }} showsVerticalScrollIndicator={false} onScroll={onScrollFor[0]} scrollEventThrottle={16} contentContainerStyle={[s.page, padTopGap]} refreshControl={refresher}>
            <MatchInfo match={match} sc={sc} teamA={teamA} teamB={teamB} />
            <Squads match={match} sc={sc} teams={teams} teamA={teamA} teamB={teamB} logoA={logoA} logoB={logoB} />
            {!match?.leagueId ? null : !league ? (
              <View style={{ paddingTop: 20 }}><ActivityIndicator color={GREEN} /></View>
            ) : (
              <InfoTab league={league} teams={teams} />
            )}
          </Animated.ScrollView>
        </View>
        {/* ══ LIVE ══ */}
        <View key="live" style={{ flex: 1 }}>
          <Animated.ScrollView ref={(r: any) => { pageRefs[1] = r; }} showsVerticalScrollIndicator={false} onScroll={onScrollFor[1]} scrollEventThrottle={16} contentContainerStyle={[s.pageTop, padTop, { paddingBottom: 28 }]}>
                {/* CRR / RRR / first-innings score — part of the Live page, so it
                    slides with the swipe instead of blinking in the header */}
                {live && (
                  <View style={s.rateBand}>
                    <Text style={s.rateTxt}>CRR <Text style={s.rateVal}>{fixed2(crr)}</Text></Text>
                    {rrr != null && (
                      <Text style={[s.rateTxt, { marginLeft: 18 }]}>RRR <Text style={s.rateVal}>{fixed2(rrr)}</Text></Text>
                    )}
                    {chasing && (
                      firstInn ? (
                        <Text style={[s.rateTxt, { marginLeft: "auto" }]}>
                {shortCode(firstInn.teamName || "")} <Text style={s.rateVal}>{firstInn.runs}-{firstInn.wickets}</Text> ({oversStr(firstInn.balls)})
                        </Text>
                      ) : (
                        <Text style={[s.rateTxt, { marginLeft: "auto" }]}>Target <Text style={s.rateVal}>{sc.target}</Text></Text>
                      )
                    )}
                  </View>
                )}

                {/* Chase line */}
                {live && chasing && runsNeeded > 0 && (
                  <View style={s.chaseBand}>
                    <Text style={s.chaseTxt}>
                      {shortCode(battingTeam)} need {runsNeeded} run{runsNeeded === 1 ? "" : "s"} in {ballsLeft} ball{ballsLeft === 1 ? "" : "s"}
                    </Text>
                  </View>
                )}

                {!!sc && <View style={{ height: BAND_GAP }} />}
            {!sc ? (
              <Empty icon="time-outline" title="Scoring hasn't started" sub="Jaise hi scorer pehli ball daalega, yahan sab live aane lagega." />
            ) : completed ? (
              <>
                {!!mom && <AwardCard kind="match" player={mom} final />}
                <Performers
                  sides={[
                    { name: teamA, bat: innA, bowlFrom: innB },
                    { name: teamB, bat: innB, bowlFrom: innA },
                  ]}
                />
                <View style={s.block}>
                  <Text style={s.blockHead}>Match summary</Text>
                  {!!tossText(sc) && <Fact label="Toss" value={tossText(sc)} />}
                  <Fact
                    label="Fours · Sixes"
                    value={[[teamA, innA], [teamB, innB]]
                      .map(([n, inn]: any) => `${shortCode(n)} ${countBoundaries(inn).fours} · ${countBoundaries(inn).sixes}`)
                      .join("   ")}
                  />
                  <Fact label="Extras" value={`${shortCode(teamA)} ${extrasOf(innA)}   ${shortCode(teamB)} ${extrasOf(innB)}`} last />
                </View>
              </>
            ) : (
              <>
                {/* Over strip — swipe left to walk back through earlier overs */}
                <OverStrip overs={allOvers} />

                {/* Batters */}
                <View style={s.block}>
                  <View style={s.thead}>
                    <Text style={[s.th, { flex: 1, textAlign: "left" }]}>BATTER</Text>
                    <Text style={[s.th, s.cR]}>R</Text>
                    <Text style={[s.th, s.cB]}>B</Text>
                    <Text style={[s.th, s.c4]}>4s</Text>
                    <Text style={[s.th, s.c4]}>6s</Text>
                    <Text style={[s.th, s.cSR]}>SR</Text>
                  </View>
                  {[striker, nonStriker].filter(Boolean).map((b: any, i: number) => (
                    <View key={i} style={s.trow}>
                      <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 7 }}>
                        <Text style={[s.pname, i === 0 && { fontWeight: "700" }]} numberOfLines={1}>{b.name}</Text>
                        {i === 0 && <View style={s.strikerDot} />}
                      </View>
                      <Text style={[s.tdRuns, s.cR]}>{b.runs ?? 0}</Text>
                      <Text style={[s.td, s.cB]}>{b.balls ?? 0}</Text>
                      <Text style={[s.td, s.c4, (b.fours ?? 0) > 0 && { color: FOUR_BLUE, fontWeight: "700" }]}>{b.fours ?? 0}</Text>
                      <Text style={[s.td, s.c4, (b.sixes ?? 0) > 0 && { color: SIX_PURPLE, fontWeight: "700" }]}>{b.sixes ?? 0}</Text>
                      <Text style={[s.td, s.cSR]}>{b.balls ? ((b.runs * 100) / b.balls).toFixed(1) : "–"}</Text>
                    </View>
                  ))}
                  {!striker && !nonStriker && <Text style={s.blockEmpty}>Batters not set yet</Text>}
                  {(partnership.balls > 0 || !!lastWkt) && (
                    <View style={s.liveFoot}>
                      <Text style={s.liveFootTxt}>
                        Partnership <Text style={s.liveFootVal}>{partnership.runs} ({partnership.balls})</Text>
                      </Text>
                      {!!lastWkt && (
                        <Text style={s.liveFootTxt}>
                          Last wkt <Text style={s.liveFootVal}>{lastWkt.runs}-{lastWkt.wkt}</Text> ({lastWkt.overs} ov)
                        </Text>
                      )}
                    </View>
                  )}
                </View>

                {/* Bowler */}
                {!!currentBowler && (
                  <View style={s.block}>
                    <View style={s.thead}>
                      <Text style={[s.th, { flex: 1, textAlign: "left" }]}>BOWLER</Text>
                      <Text style={[s.th, s.cB]}>O</Text>
                      <Text style={[s.th, s.c4]}>M</Text>
                      <Text style={[s.th, s.cR]}>R</Text>
                      <Text style={[s.th, s.c4]}>W</Text>
                      <Text style={[s.th, s.cSR]}>ECON</Text>
                    </View>
                    <View style={[s.trow, lastOverRuns == null && { borderBottomWidth: 0 }]}>
                      <Text style={[s.pname, { flex: 1, fontWeight: "700" }]} numberOfLines={1}>{currentBowler.name}</Text>
                      <Text style={[s.td, s.cB]}>{oversStr(currentBowler.balls || 0)}</Text>
                      <Text style={[s.td, s.c4]}>{currentBowler.maidens || 0}</Text>
                      <Text style={[s.td, s.cR]}>{currentBowler.runs || 0}</Text>
                      <Text style={[s.tdRuns, s.c4]}>{currentBowler.wickets || 0}</Text>
                      <Text style={[s.td, s.cSR]}>
                        {currentBowler.balls ? fixed2((currentBowler.runs || 0) / oversDec(currentBowler.balls)) : "–"}
                      </Text>
                    </View>
                    {lastOverRuns != null && (
                      <View style={[s.liveFoot, { borderTopWidth: 0, paddingTop: 0 }]}>
                        <Text style={s.liveFootTxt}>Last over <Text style={s.liveFootVal}>{lastOverRuns} run{lastOverRuns === 1 ? "" : "s"}</Text></Text>
                      </View>
                    )}
                  </View>
                )}

                {/* Key numbers */}
                <View style={[s.block, s.keyRow]}>
                  <View style={s.keyCell}>
                    <Text style={s.keyLabel}>{chasing ? "NEED" : "PROJECTED"}</Text>
                    <Text style={s.keyVal}>
                      {chasing ? (runsNeeded > 0 ? runsNeeded : "–") : projected ?? "–"}
                    </Text>
                  </View>
                  <View style={s.keyRule} />
                  <View style={s.keyCell}>
                    <Text style={s.keyLabel}>BOUNDARIES</Text>
                    <Text style={s.keyValSm}>
                      <Text style={{ color: FOUR_BLUE }}>{bounds.fours}×4</Text>{"  "}
                      <Text style={{ color: SIX_PURPLE }}>{bounds.sixes}×6</Text>
                    </Text>
                  </View>
                  <View style={s.keyRule} />
                  <View style={s.keyCell}>
                    <Text style={s.keyLabel}>EXTRAS</Text>
                    <Text style={s.keyVal}>{extrasOf(innNow)}</Text>
                  </View>
                </View>

                {/* Ball by ball */}
                {recentBalls.length > 0 && (
                  <View style={s.block}>
                    <Text style={s.blockHead}>Ball by ball</Text>
                    {recentBalls.map((b, i) => {
                      const st = ballStyle(b.ball);
                      return (
                        <View key={i} style={[s.bbRow, i === recentBalls.length - 1 && { borderBottomWidth: 0 }]}>
                          <Text style={s.bbNum}>{b.num}</Text>
                          <View style={[s.bbBall, { backgroundColor: st.bg, borderColor: st.border }]}>
                            <Text style={[s.ballTxt, { color: st.fg, fontWeight: st.bold ? "700" : "500" }]}>{ballLabel(b.ball)}</Text>
                          </View>
                          <Text style={[s.bbTxt, (b.ball?.w || b.ball?.boundary) && { fontWeight: "700" }]}>{b.text}</Text>
                        </View>
                      );
                    })}
                  </View>
                )}

                {/* Watch live */}
                {!!streamUrl && (
                  <View style={[s.block, s.watchRow]}>
                    <View style={s.watchIcon}><Ionicons name="play" size={16} color="#FFFFFF" /></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.watchTitle}>Watch live</Text>
                      <Text style={s.watchSub}>Streaming on YouTube</Text>
                    </View>
                    <TouchableOpacity
                      style={s.watchBtn}
                      activeOpacity={0.85}
                      onPress={() => Linking.openURL(streamUrl).catch(() => {})}
                    >
                      <Text style={s.watchBtnTxt}>Watch</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </>
            )}
          </Animated.ScrollView>
        </View>

        {/* ══ SCORECARD ══ */}
        <View key="scorecard" style={{ flex: 1 }}>
          <Animated.ScrollView ref={(r: any) => { pageRefs[2] = r; }} showsVerticalScrollIndicator={false} onScroll={onScrollFor[2]} scrollEventThrottle={16} contentContainerStyle={[s.pageTop, padTop]}>
            <View style={s.innSeg}>
              {([["a", teamA, innA], ["b", teamB, innB]] as const).map(([key, name, inn]) => {
                const on = innTab === key;
                const order = firstInn?.teamName === name ? "1st inn" : inn ? "2nd inn" : "";
                return (
                  <TouchableOpacity
                    key={key}
                    style={[s.innSegBtn, on && s.innSegBtnOn]}
                    activeOpacity={0.85}
                    onPress={() => { innTabTouched.current = true; setInnTab(key as "a" | "b"); }}
                  >
                    <Text style={[s.innSegTeam, on && { color: GREEN_DARK }]} numberOfLines={1}>
                      {shortCode(name)}{order ? ` · ${order}` : ""}
                    </Text>
                    <Text style={[s.innSegScore, !on && { color: SECONDARY, fontWeight: "700" }]}>
                      {inn ? `${inn.runs}-${inn.wickets}` : "Yet to bat"}
                      {!!inn && <Text style={s.innSegOv}>  ({oversStr(inn.balls)})</Text>}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <Scorecard inn={innTab === "a" ? innA : innB} />
          </Animated.ScrollView>
        </View>

        {/* ══ MATCHES ══ */}
        <View key="matches" style={{ flex: 1 }}>
          <Animated.ScrollView ref={(r: any) => { pageRefs[3] = r; }} showsVerticalScrollIndicator={false} onScroll={onScrollFor[3]} scrollEventThrottle={16} contentContainerStyle={[s.pageTop, padTop]} refreshControl={refresher}>
            {!match?.leagueId ? (
              <Empty icon="calendar-outline" title="Quick match" sub="This match is not part of a league." />
            ) : fixtures === null ? (
              <View style={{ paddingTop: 40 }}><ActivityIndicator color={GREEN} /></View>
            ) : fixtures.length === 0 ? (
              <Empty icon="calendar-outline" title="No fixtures yet" sub="Fixtures show here once the host adds them." />
            ) : (
              <FixturesTab
                rows={fixtures}
                currentId={matchId}
                teamA={teamA}
                teamB={teamB}
                onOpen={(id) => router.push(`/(playon-pro)/match/${id}` as any)}
              />
            )}
          </Animated.ScrollView>
        </View>

        {/* ══ STATS ══ */}
        <View key="stats" style={{ flex: 1 }}>
          <Animated.ScrollView ref={(r: any) => { pageRefs[4] = r; }} showsVerticalScrollIndicator={false} onScroll={onScrollFor[4]} scrollEventThrottle={16} contentContainerStyle={[s.page, padTopGap]} refreshControl={refresher}>
            {!match?.leagueId ? (
              <Empty icon="podium-outline" title="Quick match" sub="Stats are only for league matches." />
            ) : stats === null ? (
              <View style={{ paddingTop: 40 }}><ActivityIndicator color={GREEN} /></View>
            ) : stats.length === 0 ? (
              <Empty icon="podium-outline" title="No stats yet" sub="Players show here after the first over." />
            ) : (
              <StatsTab rows={stats} cat={statCat} setCat={setStatCat} mom={mom} momFinal={completed} />
            )}
          </Animated.ScrollView>
        </View>

        {/* ══ GRAPHS ══ */}
        <View key="graphs" style={{ flex: 1 }}>
          <Animated.ScrollView ref={(r: any) => { pageRefs[5] = r; }} showsVerticalScrollIndicator={false} onScroll={onScrollFor[5]} scrollEventThrottle={16} contentContainerStyle={[s.page, padTopGap]}>
            {!sc || (oversA.length === 0 && oversB.length === 0) ? (
              <Empty icon="stats-chart-outline" title="Not enough data yet" sub="The chart appears after a few overs." />
            ) : (
              <>
                <ChartCard
                  title="Manhattan"
                  right="Runs per over"
                  teamA={shortCode(teamA)}
                  teamB={shortCode(teamB)}
                >
                  <Manhattan width={width - 8} a={oversA} b={oversB} />
                </ChartCard>

                <ChartCard
                  title="Worm"
                  right={innNow ? `${shortCode(battingTeam)} ${innNow.runs}-${innNow.wickets} · ${oversStr(innNow.balls)} ov` : ""}
                  teamA={shortCode(teamA)}
                  teamB={shortCode(teamB)}
                >
                  <Worm width={width - 8} a={oversA} b={oversB} oversLimit={sc?.oversLimit || 20} />
                </ChartCard>

                <Phases
                  oversLimit={sc?.oversLimit || Math.max(oversA.length, oversB.length)}
                  teamA={shortCode(teamA)}
                  teamB={shortCode(teamB)}
                  a={oversA}
                  b={oversB}
                />

                {live && (
                  <View style={[s.block, s.keyRow]}>
                    <View style={s.keyCell}>
                      <Text style={s.keyLabel}>RUN RATE</Text>
                      <Text style={s.keyValSm}>{shortCode(battingTeam)} {fixed2(crr)}</Text>
                    </View>
                    <View style={s.keyRule} />
                    <View style={[s.keyCell, { flex: 2 }]}>
                      <Text style={s.keyLabel}>NEEDED</Text>
                      <Text style={[s.keyValSm, { color: AMBER }]}>
                        {rrr != null ? `${fixed2(rrr)} from ${oversStr(ballsLeft)} ov` : "—"}
                      </Text>
                    </View>
                  </View>
                )}
              </>
            )}
          </Animated.ScrollView>
        </View>

        {/* ══ POINTS TABLE — full bleed, one band per group ══ */}
        <View key="points" style={{ flex: 1 }}>
          <Animated.ScrollView ref={(r: any) => { pageRefs[6] = r; }} showsVerticalScrollIndicator={false} onScroll={onScrollFor[6]} scrollEventThrottle={16} contentContainerStyle={[s.page, padTopGap]} refreshControl={refresher}>
            {!match?.leagueId ? (
              <Empty icon="trophy-outline" title="Quick match" sub="A points table is only for league matches." />
            ) : points === null ? (
              <View style={{ paddingTop: 40 }}><ActivityIndicator color={GREEN} /></View>
            ) : points.length === 0 ? (
              <Empty icon="trophy-outline" title="No points yet" sub="Points show once the first match is finished." />
            ) : (
              <>
                {Array.from(new Set(points.map((r) => r.group || ""))).map((g) => {
                  const rows = points.filter((r) => (r.group || "") === g);
                  const grouped = points.some((r) => !!r.group);
                  return (
                    <View key={g || "all"} style={s.block}>
                      <View style={s.ptHead}>
                        <Text style={s.ptTitle} numberOfLines={1}>
                          {grouped ? `Group ${g || "–"}` : leagueName || match?.leagueName || "Points Table"}
                        </Text>
                        <Text style={s.ptLeague}>Top {qualify} go through</Text>
                      </View>
                      <View style={s.ptRowHead}>
                        <Text style={[s.ptTh, s.ptRank]}>#</Text>
                        <Text style={[s.ptTh, { flex: 1, textAlign: "left" }]}>TEAM</Text>
                        <Text style={[s.ptTh, s.ptN]}>P</Text>
                        <Text style={[s.ptTh, s.ptN]}>W</Text>
                        <Text style={[s.ptTh, s.ptN]}>L</Text>
                        <Text style={[s.ptTh, s.ptNrr]}>NRR</Text>
                        <Text style={[s.ptTh, s.ptPts]}>PTS</Text>
                      </View>
                      {rows.map((r, i) => {
                        const here = r.name === teamA || r.name === teamB;
                        const cut = i === qualify - 1 && i < rows.length - 1;
                        return (
                          <View
                            key={r.id}
                            style={[
                              s.ptRow,
                              here && { backgroundColor: GREEN_TINT },
                              cut && s.ptCut,
                              i === rows.length - 1 && { borderBottomWidth: 0 },
                            ]}
                          >
                            <Text style={[s.ptTd, s.ptRank, { fontWeight: "700", color: i < qualify ? GREEN_DARK : MUTED }]}>{i + 1}</Text>
                            <View style={s.ptTeam}>
                              <Crest name={r.name} url={r.logoUrl} size={28} radius={8} />
                              <View style={{ flex: 1, minWidth: 0 }}>
                                <Text style={[s.ptName, here && { fontWeight: "700" }]} numberOfLines={1}>{r.name}</Text>
                                {r.form.length > 0 && (
                                  <View style={s.formRow}>
                                    {r.form.map((f, k) => (
                                      <View key={k} style={[s.formChip, { backgroundColor: f === "W" ? GREEN : f === "L" ? "#DC2626" : SLATE }]}>
                                        <Text style={s.formTxt}>{f}</Text>
                                      </View>
                                    ))}
                                  </View>
                                )}
                              </View>
                            </View>
                            <Text style={[s.ptTd, s.ptN]}>{r.played}</Text>
                            <Text style={[s.ptTd, s.ptN]}>{r.won}</Text>
                            <Text style={[s.ptTd, s.ptN]}>{r.lost}</Text>
                            <Text style={[s.ptTd, s.ptNrr, { color: r.nrr >= 0 ? GREEN_DARK : "#9A3412" }]}>
                              {(r.nrr >= 0 ? "+" : "") + r.nrr.toFixed(3)}
                            </Text>
                            <Text style={[s.ptTd, s.ptPts, { fontWeight: "800", color: INK, fontSize: 15 }]}>{r.points}</Text>
                          </View>
                        );
                      })}
                    </View>
                  );
                })}

                <View style={s.ptFoot}>
                  <View style={s.ptLegend}><View style={s.ptFootBar} /><Text style={s.ptFootTxt}>Qualify line</Text></View>
                  <View style={s.ptLegend}><View style={[s.ptSwatch, { backgroundColor: GREEN_TINT }]} /><Text style={s.ptFootTxt}>Teams in this match</Text></View>
                  <View style={s.ptLegend}>
                    <View style={[s.ptSwatch, { backgroundColor: GREEN }]} /><Text style={s.ptFootTxt}>Win</Text>
                    <View style={[s.ptSwatch, { backgroundColor: "#DC2626", marginLeft: 6 }]} /><Text style={s.ptFootTxt}>Loss</Text>
                    <View style={[s.ptSwatch, { backgroundColor: SLATE, marginLeft: 6 }]} /><Text style={s.ptFootTxt}>No result</Text>
                  </View>
                </View>
              </>
            )}
          </Animated.ScrollView>
        </View>

      </AnimatedPager>
      </View>

      {/* Share / Scorecard — fixed at the bottom of the Live tab */}
      {tab === "live" && !!sc && (
        <View style={[s.bottomBar, { paddingBottom: 12 + insets.bottom }]}>
          <TouchableOpacity style={s.primaryBtn} activeOpacity={0.85} onPress={onShare}>
            <Text style={s.primaryBtnTxt}>{completed ? "Share result" : "Share score"}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.ghostBtn} activeOpacity={0.85} onPress={() => goTab("scorecard")}>
            <Text style={s.ghostBtnTxt}>Full scorecard</Text>
          </TouchableOpacity>
        </View>
      )}
    </SafeAreaView>
  );
}

// =============================================================================
// OVER STRIP — every over in one horizontal rail, latest on the right
// =============================================================================
function OverStrip({ overs }: { overs: OverGroup[] }) {
  const ref = useRef<ScrollView>(null);
  const balls = overs.reduce((t, o) => t + o.balls.length, 0);

  // One frame of delay, otherwise the rail is measured before it has laid out
  // and the jump to the latest over lands in the middle of an earlier one.
  const toLatest = (animated: boolean) => {
    requestAnimationFrame(() => ref.current?.scrollToEnd({ animated }));
  };
  useEffect(() => { toLatest(true); }, [balls]);

  if (overs.length === 0) return null;
  return (
    <View style={s.overStrip}>
      <ScrollView
        ref={ref}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.overScroll}
        onLayout={() => toLatest(false)}
        onContentSizeChange={() => toLatest(false)}
      >
        {overs.map((o, idx) => (
          <View key={o.overNum} style={s.overGroup}>
            {idx > 0 && <View style={s.overSep} />}
            <Text style={s.overNum}>Over {o.overNum}</Text>
            {o.balls.map((b: any, i: number) => {
              const st = ballStyle(b);
              return (
                <View key={i} style={[s.ball, { backgroundColor: st.bg, borderColor: st.border }]}>
                  <Text style={[s.ballTxt, { color: st.fg, fontWeight: st.bold ? "700" : "500" }]}>
                    {ballLabel(b)}
                  </Text>
                </View>
              );
            })}
            <Text style={s.overTotal}>= {o.runs}</Text>
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

// =============================================================================
// SCORECARD
// =============================================================================
function Scorecard({ inn }: { inn: any }) {
  if (!inn) {
    return <Empty icon="list-outline" title="This innings hasn't started yet" />;
  }

  const batted = (inn.battingCard || []).filter((b: any) => b.out || (b.balls ?? 0) > 0 || (b.runs ?? 0) > 0);
  const dnb = (inn.battingCard || []).filter((b: any) => !b.out && !(b.balls ?? 0) && !(b.runs ?? 0));
  const ex = inn.extras || {};
  const extraTotal = extrasOf(inn);
  const fow = fallOfWickets(inn.timeline || []);
  const rr = inn.balls > 0 ? fixed2((inn.runs * 6) / inn.balls) : "–";

  // Partnerships, one per wicket, from the ball timeline.
  const parts: { wkt: number; runs: number; balls: number; open: boolean }[] = [];
  let pr = 0, pb = 0;
  (inn.timeline || []).forEach((b: any) => {
    pr += b.runs || 0;
    if (isLegalBall(b)) pb += 1;
    if (b.w) { parts.push({ wkt: parts.length + 1, runs: pr, balls: pb, open: false }); pr = 0; pb = 0; }
  });
  if (pr > 0 || pb > 0) parts.push({ wkt: parts.length + 1, runs: pr, balls: pb, open: !!inn.live });
  const maxPart = Math.max(1, ...parts.map((p) => p.runs));
  const ord = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

  return (
    <>
      {/* Batting */}
      <View style={s.block}>
        <View style={s.thead}>
          <Text style={[s.th, { flex: 1, textAlign: "left" }]}>BATTING</Text>
          <Text style={[s.th, s.cR]}>R</Text>
          <Text style={[s.th, s.cB]}>B</Text>
          <Text style={[s.th, s.c4]}>4s</Text>
          <Text style={[s.th, s.c4]}>6s</Text>
          <Text style={[s.th, s.cSR]}>SR</Text>
        </View>

        {batted.map((b: any, i: number) => (
          <View key={i} style={s.trowTall}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[s.pname, !b.out && { fontWeight: "700" }]} numberOfLines={1}>{b.name}{!b.out && inn.live ? " *" : ""}</Text>
              <Text style={s.dismissal} numberOfLines={1}>
                {b.out ? b.dismissal || "out" : "not out"}
              </Text>
            </View>
            <Text style={[s.tdRuns, s.cR]}>{b.runs ?? 0}</Text>
            <Text style={[s.td, s.cB]}>{b.balls ?? 0}</Text>
            <Text style={[s.td, s.c4, (b.fours ?? 0) > 0 && { color: FOUR_BLUE, fontWeight: "700" }]}>{b.fours ?? 0}</Text>
            <Text style={[s.td, s.c4, (b.sixes ?? 0) > 0 && { color: SIX_PURPLE, fontWeight: "700" }]}>{b.sixes ?? 0}</Text>
            <Text style={[s.td, s.cSR]}>{b.balls ? ((b.runs * 100) / b.balls).toFixed(1) : "–"}</Text>
          </View>
        ))}

        <View style={s.totalRow}>
          <Text style={s.totalLabel}>Extras</Text>
          <Text style={s.totalSub}>
            <Text style={{ fontWeight: "700", color: INK }}>{extraTotal}</Text>
            {extraTotal > 0
              ? `  (${[
                  ex.wide ? `wd ${ex.wide}` : "",
                  ex.noBall ? `nb ${ex.noBall}` : "",
                  ex.bye ? `b ${ex.bye}` : "",
                  ex.legBye ? `lb ${ex.legBye}` : "",
                ].filter(Boolean).join(", ")})`
              : ""}
          </Text>
        </View>
        <View style={s.totalStrip}>
          <Text style={[s.totalLabel, { fontWeight: "800" }]}>Total</Text>
          <Text style={s.totalBig}>
            {inn.runs}-{inn.wickets}
            <Text style={s.totalSub}>  ({oversStr(inn.balls)} ov, RR {rr})</Text>
          </Text>
        </View>
        {dnb.length > 0 && (
          <Text style={s.dnbTxt}>
            <Text style={{ fontWeight: "700", color: INK }}>{inn.live ? "Yet to bat: " : "Did not bat: "}</Text>
            {dnb.map((b: any) => b.name).join(", ")}
          </Text>
        )}
      </View>

      {/* Bowling */}
      {(inn.bowlingCard || []).length > 0 && (
        <View style={s.block}>
          <View style={s.thead}>
            <Text style={[s.th, { flex: 1, textAlign: "left" }]}>BOWLING</Text>
            <Text style={[s.th, s.cB]}>O</Text>
            <Text style={[s.th, s.c4]}>M</Text>
            <Text style={[s.th, s.cR]}>R</Text>
            <Text style={[s.th, s.c4]}>W</Text>
            <Text style={[s.th, s.cSR]}>ECON</Text>
          </View>
          {inn.bowlingCard.map((b: any, i: number) => (
            <View key={i} style={[s.trow, i === inn.bowlingCard.length - 1 && { borderBottomWidth: 0 }]}>
              <Text style={[s.pname, { flex: 1, fontWeight: "600" }]} numberOfLines={1}>{b.name}</Text>
              <Text style={[s.td, s.cB]}>{oversStr(b.balls || 0)}</Text>
              <Text style={[s.td, s.c4]}>{b.maidens || 0}</Text>
              <Text style={[s.td, s.cR]}>{b.runs || 0}</Text>
              <Text style={[s.tdRuns, s.c4]}>{b.wickets || 0}</Text>
              <Text style={[s.td, s.cSR]}>{b.balls ? fixed2((b.runs || 0) / oversDec(b.balls)) : "–"}</Text>
            </View>
          ))}
        </View>
      )}

      {/* Fall of wickets */}
      {fow.length > 0 && (
        <View style={[s.block, { paddingBottom: 14 }]}>
          <Text style={s.blockHead}>Fall of wickets</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.fowWrap}>
            {fow.map((f) => (
              <View key={f.wkt} style={s.fowChip}>
                <Text style={s.fowRuns}>{f.runs}-{f.wkt}</Text>
                <Text style={s.fowOver}>{f.overs} ov</Text>
              </View>
            ))}
          </ScrollView>
        </View>
      )}

      {/* Partnerships */}
      {parts.length > 0 && (
        <View style={[s.block, { paddingBottom: 8 }]}>
          <Text style={s.blockHead}>Partnerships</Text>
          {parts.map((p) => (
            <View key={p.wkt} style={s.partRow}>
              <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                <Text style={s.partLabel}>{ord(p.wkt)} wicket{p.open ? " (batting)" : ""}</Text>
                <Text style={s.partVal}>{p.runs} <Text style={s.partBalls}>({p.balls})</Text></Text>
              </View>
              <View style={s.partTrack}>
                <View style={[s.partBar, { width: `${Math.round((p.runs / maxPart) * 100)}%` }]} />
              </View>
            </View>
          ))}
        </View>
      )}
    </>
  );
}

// =============================================================================
// GRAPHS
// =============================================================================
function ChartCard({
  title, right, teamA, teamB, children,
}: {
  title: string; right: string; teamA: string; teamB: string; children: React.ReactNode;
}) {
  return (
    <View style={s.block}>
      <View style={s.chartHead}>
        <Text style={s.chartTitle}>{title}</Text>
        <Text style={s.chartRight} numberOfLines={1}>{right}</Text>
      </View>
      <View style={s.legend}>
        <Legend color={GREEN} label={teamA} />
        <Legend color={SLATE} label={teamB} />
        <Legend color={LIVE_RED} label="Wicket" dot />
      </View>
      <View style={{ paddingBottom: 6 }}>{children}</View>
    </View>
  );
}

/** Runs and wickets in powerplay, middle and death overs. */
function Phases({
  oversLimit, teamA, teamB, a, b,
}: {
  oversLimit: number; teamA: string; teamB: string; a: OverRow[]; b: OverRow[];
}) {
  const n = Math.max(1, oversLimit || 0);
  if (n < 5) return null;
  const pp = Math.max(1, Math.round(n * 0.3));
  const death = Math.max(1, Math.round(n * 0.25));
  const phases = [
    { label: `Powerplay (1-${pp})`, from: 1, to: pp },
    { label: `Middle (${pp + 1}-${n - death})`, from: pp + 1, to: n - death },
    { label: `Death (${n - death + 1}-${n})`, from: n - death + 1, to: n },
  ].filter((p) => p.to >= p.from);
  const sum = (rows: OverRow[], f: number, t: number) => {
    const inRange = rows.filter((r) => r.over >= f && r.over <= t);
    if (!inRange.length) return "–";
    return `${inRange.reduce((x, r) => x + r.runs, 0)}-${inRange.reduce((x, r) => x + r.wickets, 0)}`;
  };
  return (
    <View style={s.block}>
      <Text style={s.blockHead}>Phases</Text>
      <View style={s.thead}>
        <Text style={[s.th, { flex: 1, textAlign: "left" }]}>PHASE</Text>
        <Text style={[s.th, { width: 80 }]}>{teamA}</Text>
        <Text style={[s.th, { width: 80 }]}>{teamB}</Text>
      </View>
      {phases.map((p, i) => (
        <View key={p.label} style={[s.trow, i === phases.length - 1 && { borderBottomWidth: 0 }]}>
          <Text style={[s.pname, { flex: 1 }]}>{p.label}</Text>
          <Text style={[s.tdRuns, { width: 80 }]}>{sum(a, p.from, p.to)}</Text>
          <Text style={[s.tdRuns, { width: 80 }]}>{sum(b, p.from, p.to)}</Text>
        </View>
      ))}
    </View>
  );
}

function Legend({ color, label, dot }: { color: string; label: string; dot?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      <View style={{ width: dot ? 8 : 10, height: dot ? 8 : 10, borderRadius: dot ? 4 : 2, backgroundColor: color }} />
      <Text style={{ fontSize: 12.5, color: dot ? MUTED : INK }}>{label}</Text>
    </View>
  );
}

type OverRow = { over: number; runs: number; wickets: number };

function Manhattan({ width, a, b }: { width: number; a: OverRow[]; b: OverRow[] }) {
  const H = 176, X0 = 30, X1 = width - 8, YTOP = 8, YBOT = 150;
  const n = Math.max(a.length, b.length, 6);
  const maxRuns = Math.max(4, ...a.map((o) => o.runs), ...b.map((o) => o.runs));
  const top = Math.ceil(maxRuns / 4) * 4;
  const slot = (X1 - X0) / n;
  const y = (v: number) => YBOT - (v * (YBOT - YTOP)) / top;
  const bw = Math.max(3, Math.min(8, slot / 2 - 2));

  const ticks = [0, top / 2, top];

  return (
    <Svg width={width} height={H}>
      {ticks.map((v) => (
        <SvgLine key={v} x1={X0} y1={y(v)} x2={X1} y2={y(v)} stroke={LINE} strokeWidth={1} />
      ))}
      {ticks.map((v) => (
        <SvgText key={`l${v}`} x={24} y={y(v) + 4} textAnchor="end" fontSize={10.5} fill={FAINT}>
          {String(v)}
        </SvgText>
      ))}
      {Array.from({ length: n }).map((_, i) => {
        const cx = X0 + (i + 0.5) * slot;
        const av = a[i]?.runs ?? 0;
        const bv = b[i]?.runs ?? 0;
        return (
          <G key={i}>
            {av > 0 && <Rect x={cx - bw - 1} y={y(av)} width={bw} height={YBOT - y(av)} rx={1.5} fill={GREEN} />}
            {bv > 0 && <Rect x={cx + 1} y={y(bv)} width={bw} height={YBOT - y(bv)} rx={1.5} fill={SLATE} />}
            {(a[i]?.wickets ?? 0) > 0 && <Circle cx={cx - bw / 2 - 1} cy={y(av) - 7} r={3.4} fill={LIVE_RED} />}
            {(b[i]?.wickets ?? 0) > 0 && <Circle cx={cx + bw / 2 + 1} cy={y(bv) - 7} r={3.4} fill={LIVE_RED} />}
          </G>
        );
      })}
      {Array.from(new Set([1, Math.ceil(n / 2), n])).map((o) => (
        <SvgText key={`x${o}`} x={X0 + (o - 0.5) * slot} y={168} textAnchor="middle" fontSize={10.5} fill={FAINT}>
          {String(o)}
        </SvgText>
      ))}
    </Svg>
  );
}

function Worm({
  width, a, b, oversLimit,
}: {
  width: number; a: OverRow[]; b: OverRow[]; oversLimit: number;
}) {
  const H = 176, X0 = 30, X1 = width - 8, YTOP = 8, YBOT = 150;
  const cum = (rows: OverRow[]) => {
    let t = 0;
    return rows.map((r) => ({ over: r.over, total: (t += r.runs), wickets: r.wickets }));
  };
  const ca = cum(a), cb = cum(b);
  const maxRuns = Math.max(20, ...ca.map((p) => p.total), ...cb.map((p) => p.total));
  const top = Math.ceil(maxRuns / 20) * 20;
  const nOvers = Math.max(oversLimit, a.length, b.length, 6);
  const x = (o: number) => X0 + (o * (X1 - X0)) / nOvers;
  const y = (r: number) => YBOT - (r * (YBOT - YTOP)) / top;

  const pts = (rows: { over: number; total: number }[]) =>
    [`${x(0)},${y(0)}`, ...rows.map((p) => `${x(p.over)},${y(p.total)}`)].join(" ");

  const ticks = [0, top / 2, top];
  let run = 0;
  const wkts: { x: number; y: number }[] = [];
  a.forEach((r) => {
    run += r.runs;
    if (r.wickets > 0) wkts.push({ x: x(r.over), y: y(run) });
  });

  return (
    <Svg width={width} height={H}>
      {ticks.map((v) => (
        <SvgLine key={v} x1={X0} y1={y(v)} x2={X1} y2={y(v)} stroke={LINE} strokeWidth={1} />
      ))}
      {ticks.map((v) => (
        <SvgText key={`l${v}`} x={24} y={y(v) + 4} textAnchor="end" fontSize={10.5} fill={FAINT}>
          {String(v)}
        </SvgText>
      ))}
      {cb.length > 0 && (
        <Polyline points={pts(cb)} fill="none" stroke={SLATE} strokeWidth={2.4} strokeDasharray="5,4" strokeLinejoin="round" />
      )}
      {ca.length > 0 && (
        <Polyline points={pts(ca)} fill="none" stroke={GREEN} strokeWidth={2.4} strokeLinejoin="round" />
      )}
      {wkts.map((w, i) => <Circle key={i} cx={w.x} cy={w.y} r={3.4} fill={LIVE_RED} />)}
      {Array.from(new Set([0, Math.round(nOvers / 2), nOvers])).map((o) => (
        <SvgText key={`x${o}`} x={x(o)} y={168} textAnchor="middle" fontSize={10.5} fill={FAINT}>
          {String(o)}
        </SvgText>
      ))}
    </Svg>
  );
}

// =============================================================================
// MATCHES — every fixture of the league, and how many are still to come
// =============================================================================
type Fixture = {
  id: string; status: string; date: string; startTime: string; venue: string;
  aName: string; bName: string; aLogo: string | null; bLogo: string | null;
  aScore: string; bScore: string; aOvers: string; bOvers: string;
  summary: string;
};

async function loadFixtures(leagueId: string): Promise<Fixture[]> {
  const [snap, teamSnap] = await Promise.all([
    getDocs(query(collection(db, "leagueMatches"), where("leagueId", "==", leagueId), limit(80))),
    getDocs(query(collection(db, "leagueTeams"), where("leagueId", "==", leagueId))).catch(() => null),
  ]);
  // Team photos the host added, for matches that don't carry them.
  const teamLogo: Record<string, string> = {};
  teamSnap?.docs.forEach((d) => { const u = (d.data() as any).logoUrl; if (u) teamLogo[d.id] = u; });
  const score = (r: any, w: any) =>
    r === undefined || r === null ? "" : w === undefined || w === null ? String(r) : `${r}-${w}`;

  return snap.docs
    .map((d) => {
      const m = d.data();
      return {
        id: d.id,
        status: m.status || "",
        date: m.date || "",
        startTime: m.startTime || "",
        venue: m.venue || "",
        aName: m.teamAName || "Team A",
        bName: m.teamBName || "Team B",
        aLogo: m.teamALogoUrl || teamLogo[m.teamAId] || null,
        bLogo: m.teamBLogoUrl || teamLogo[m.teamBId] || null,
        aScore: score(m.scoreA, m.wicketsA),
        bScore: score(m.scoreB, m.wicketsB),
        aOvers: m.oversA || "",
        bOvers: m.oversB || "",
        summary: m.liveSummary || "",
      };
    })
    .sort((a, b) => `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`));
}

function FixtureRow({
  f, current, onPress, last,
}: {
  f: Fixture; current: boolean; onPress: () => void; last: boolean;
}) {
  const live = f.status === "live";
  const done = f.status === "finished" || f.status === "completed";
  const aWon = done && !!f.aScore && !!f.bScore && parseInt(f.aScore, 10) > parseInt(f.bScore, 10);
  const bWon = done && !!f.aScore && !!f.bScore && parseInt(f.bScore, 10) > parseInt(f.aScore, 10);

  // Not started: date on the left, teams on the right — a schedule row.
  if (!done && !live) {
    const d = f.date ? new Date(f.date) : null;
    const ok = !!d && !isNaN(d.getTime());
    return (
      <TouchableOpacity
        style={[s.fx, s.fxNext, current && s.fxCurrent, last && { borderBottomWidth: 0 }]}
        activeOpacity={0.85}
        onPress={onPress}
        disabled={current}
      >
        <View style={s.fxDate}>
          <Text style={s.fxDay}>{ok ? d!.toLocaleDateString("en-IN", { weekday: "short" }).toUpperCase() : "TBA"}</Text>
          <Text style={s.fxDateNum}>{ok ? d!.getDate() : "–"}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.fxNextTeams} numberOfLines={2}>{f.aName} vs {f.bName}</Text>
          <Text style={s.fxWhen} numberOfLines={1}>
            {[f.startTime, f.venue].filter(Boolean).join(" · ") || "Time TBA"}
          </Text>
        </View>
        {current && <View style={s.fxTag}><Text style={s.fxTagTxt}>THIS MATCH</Text></View>}
      </TouchableOpacity>
    );
  }

  return (
    <TouchableOpacity
      style={[s.fx, current && s.fxCurrent, last && { borderBottomWidth: 0 }]}
      activeOpacity={0.85}
      onPress={onPress}
      disabled={current}
    >
      <View style={s.fxHead}>
        <Text style={s.fxWhen} numberOfLines={1}>
          {dateLine(f.date)}{f.startTime ? ` · ${f.startTime}` : ""}{f.venue ? ` · ${f.venue}` : ""}
        </Text>
        {current && <View style={[s.fxTag, { marginRight: live ? 8 : 0 }]}><Text style={s.fxTagTxt}>THIS MATCH</Text></View>}
        {live && <View style={s.fxLive}><View style={s.fxDot} /><Text style={s.fxLiveTxt}>LIVE</Text></View>}
      </View>

      {([[f.aName, f.aLogo, f.aScore, f.aOvers, aWon], [f.bName, f.bLogo, f.bScore, f.bOvers, bWon]] as const)
        .map(([name, logo, sc_, ov, won], i) => (
          <View key={i} style={s.fxTeam}>
            <Crest name={name} url={logo} size={26} radius={13} />
            <Text style={[s.fxName, won && { fontWeight: "700" }, done && !won && { color: MUTED }]} numberOfLines={1}>{name}</Text>
            {!!sc_ && <Text style={[s.fxScore, done && !won && { color: MUTED, fontWeight: "600" }]}>{sc_}</Text>}
            <Text style={s.fxOvers}>{ov ? `(${ov})` : ""}</Text>
          </View>
        ))}

      {!!f.summary && <Text style={done ? s.fxResult : s.fxNote} numberOfLines={2}>{f.summary}</Text>}
    </TouchableOpacity>
  );
}

function FixturesTab({
  rows, currentId, onOpen, teamA, teamB,
}: {
  rows: Fixture[]; currentId: string; onOpen: (id: string) => void; teamA: string; teamB: string;
}) {
  const [filter, setFilter] = useState<string>("all");
  const shown = filter === "all" ? rows : rows.filter((f) => f.aName === filter || f.bName === filter);

  const isDone = (f: Fixture) => f.status === "finished" || f.status === "completed";
  const done = shown.filter(isDone).reverse();          // latest result first
  const live = shown.filter((f) => f.status === "live");
  const left = shown.filter((f) => !isDone(f) && f.status !== "live");

  const allDone = rows.filter(isDone).length;
  const allLive = rows.filter((f) => f.status === "live").length;

  const Section = ({ title, list }: { title: string; list: Fixture[] }) =>
    list.length === 0 ? null : (
      <>
        <Text style={s.statHead}>{title} · {list.length}</Text>
        <View style={s.blockList}>
          {list.map((f, i) => (
            <FixtureRow key={f.id} f={f} current={f.id === currentId} last={i === list.length - 1} onPress={() => onOpen(f.id)} />
          ))}
        </View>
      </>
    );

  const chips = [["all", "All"], [teamA, shortCode(teamA)], [teamB, shortCode(teamB)]];

  return (
    <>
      <View style={s.fxSummary}>
        {([["Played", allDone, INK], ["Live", allLive, LIVE_RED], ["Left", rows.length - allDone - allLive, INK]] as const)
          .map(([label, n, color], i) => (
            <React.Fragment key={label}>
              {i > 0 && <View style={s.fxSumRule} />}
              <View style={{ flex: 1, paddingHorizontal: 16 }}>
                <Text style={[s.fxSumNum, { color }]}>{n}</Text>
                <Text style={s.fxSumLabel}>{label}</Text>
              </View>
            </React.Fragment>
          ))}
      </View>
      <View style={s.fxChips}>
        {chips.map(([key, label]) => {
          const on = filter === key;
          return (
            <TouchableOpacity key={key} style={[s.cat, on && s.catOn]} activeOpacity={0.85} onPress={() => setFilter(key)}>
              <Text style={[s.catTxt, on && s.catTxtOn]}>{label}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Section title="Live now" list={live} />
      <Section title="Up next" list={left} />
      <Section title="Results" list={done} />
      {shown.length === 0 && <Text style={s.blockEmpty}>No matches for this team yet</Text>}
    </>
  );
}

// =============================================================================
// STATS — league leaderboards, added up from every match's scoring doc
// =============================================================================
type PlayerStat = {
  name: string;
  innings: number;      // innings batted
  runs: number; balls: number; fours: number; sixes: number;
  outs: number; best: number;
  bowlInnings: number;
  bowlBalls: number; conceded: number; wickets: number;
  bestW: number; bestR: number;
};

/**
 * playerProfiles.stats is never written by the scorer, so the only real
 * numbers live inside each match's scoring doc. We add those up here.
 * Names come from the scorer as free text, so they are matched on a
 * lower-cased, space-collapsed key.
 */
async function loadLeagueStats(leagueId: string): Promise<PlayerStat[]> {
  const matchSnap = await getDocs(query(
    collection(db, "leagueMatches"),
    where("leagueId", "==", leagueId),
    limit(60)
  ));
  if (matchSnap.empty) return [];

  const docs = await Promise.all(
    matchSnap.docs.map((m) => getDoc(doc(db, "matchScoring", m.id)).catch(() => null))
  );

  return collectStats(docs.filter(Boolean).flatMap((d: any) =>
    d.exists() ? [d.data(), d.data().innings1] : []
  ));
}

/** Adds up batting and bowling across any set of innings objects. */
function collectStats(inningsList: any[]): PlayerStat[] {
  const map: Record<string, PlayerStat> = {};
  const get = (raw: string): PlayerStat | null => {
    const name = String(raw || "").trim().replace(/\s+/g, " ");
    if (!name) return null;
    const key = name.toLowerCase();
    if (!map[key]) {
      map[key] = {
        name, innings: 0, runs: 0, balls: 0, fours: 0, sixes: 0, outs: 0, best: 0,
        bowlInnings: 0, bowlBalls: 0, conceded: 0, wickets: 0, bestW: -1, bestR: 0,
      };
    }
    return map[key];
  };

  const addInnings = (inn: any) => {
    if (!inn) return;
    (inn.battingCard || []).forEach((b: any) => {
      const faced = Number(b.balls || 0);
      const runs = Number(b.runs || 0);
      if (!faced && !runs && !b.out) return;      // did not bat
      const p = get(b.name);
      if (!p) return;
      p.innings += 1;
      p.runs += runs;
      p.balls += faced;
      p.fours += Number(b.fours || 0);
      p.sixes += Number(b.sixes || 0);
      if (b.out) p.outs += 1;
      if (runs > p.best) p.best = runs;
    });
    (inn.bowlingCard || []).forEach((b: any) => {
      const balls = Number(b.balls || 0);
      if (!balls) return;
      const p = get(b.name);
      if (!p) return;
      const w = Number(b.wickets || 0), r = Number(b.runs || 0);
      p.bowlInnings += 1;
      p.bowlBalls += balls;
      p.conceded += r;
      p.wickets += w;
      if (w > p.bestW || (w === p.bestW && r < p.bestR)) { p.bestW = w; p.bestR = r; }
    });
  };

  inningsList.forEach(addInnings);
  return Object.values(map);
}

/** Match MVP / Tournament MVP, worked out from the scoring. */
function AwardCard({
  kind, player, final,
}: {
  kind: "match" | "tournament";
  player: PlayerStat;
  final?: boolean;
}) {
  const isMatch = kind === "match";
  const label = isMatch ? (final ? "MVP of the match" : "Match MVP so far") : "Tournament MVP";

  return (
    <View style={s.awardCard}>
      <View style={s.awardBadge}>
        <Text style={s.awardInit}>{shortCode(player.name).slice(0, 2)}</Text>
        <View style={s.awardStar}><Ionicons name="star" size={10} color="#FFFFFF" /></View>
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={s.awardKind}>{label}</Text>
        <Text style={s.awardName} numberOfLines={1}>{player.name}</Text>
        <Text style={s.awardLine} numberOfLines={1}>{mvpLine(player)}</Text>
      </View>
      <View style={s.awardPtsBox}>
        <Text style={s.awardPts}>{impactOf(player)}</Text>
        <Text style={s.awardPtsSub}>pts</Text>
      </View>
    </View>
  );
}

/** Best batter and best bowler of each side, for the finished-match Live tab. */
function Performers({ sides }: { sides: { name: string; bat: any; bowlFrom: any }[] }) {
  const pick = (side: { bat: any; bowlFrom: any }) => {
    const bat = [...(side.bat?.battingCard || [])].sort((x: any, y: any) => (y.runs || 0) - (x.runs || 0))[0];
    const bowl = [...(side.bowlFrom?.bowlingCard || [])]
      .filter((b: any) => (b.balls || 0) > 0)
      .sort((x: any, y: any) => (y.wickets || 0) - (x.wickets || 0) || (x.runs || 0) - (y.runs || 0))[0];
    return { bat, bowl };
  };
  const cols = sides.map((sd) => ({ name: sd.name, ...pick(sd) })).filter((c) => c.bat || c.bowl);
  if (cols.length === 0) return null;

  return (
    <View style={s.block}>
      <Text style={s.blockHead}>Top performers</Text>
      <View style={{ flexDirection: "row" }}>
        {cols.map((c, i) => (
          <View key={c.name} style={[s.perfCol, i > 0 && { borderLeftWidth: 1, borderLeftColor: LINE }]}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View style={[s.perfDot, { backgroundColor: fallbackColor(c.name) }]} />
              <Text style={s.perfTeam} numberOfLines={1}>{c.name}</Text>
            </View>
            {!!c.bat && (
              <>
                <Text style={s.perfLabel}>Best batter</Text>
                <Text style={s.perfName} numberOfLines={1}>{c.bat.name}</Text>
                <Text style={s.perfVal}>{c.bat.runs || 0} <Text style={s.perfSub}>({c.bat.balls || 0})</Text></Text>
              </>
            )}
            {!!c.bowl && (
              <>
                <Text style={s.perfLabel}>Best bowler</Text>
                <Text style={s.perfName} numberOfLines={1}>{c.bowl.name}</Text>
                <Text style={s.perfVal}>{c.bowl.wickets || 0}/{c.bowl.runs || 0} <Text style={s.perfSub}>({oversStr(c.bowl.balls || 0)})</Text></Text>
              </>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

function StatsTab({
  rows, cat, setCat, mom, momFinal,
}: {
  rows: PlayerStat[]; cat: StatCat; setCat: (c: StatCat) => void;
  mom: PlayerStat | null; momFinal: boolean;
}) {
  // The chip rail is wider than the screen, so the picked chip has to be
  // scrolled into view — same fix as the tab rail above.
  const { width } = useWindowDimensions();
  const catScrollRef = useRef<ScrollView>(null);
  const [catLayouts, setCatLayouts] = useState<{ x: number; w: number }[]>([]);
  const [catContentW, setCatContentW] = useState(0);
  const catIndex = STAT_CATS.findIndex((c) => c.key === cat);

  useEffect(() => {
    const l = catLayouts[catIndex];
    if (!l || !width || !catContentW) return;
    const max = Math.max(0, catContentW - width);
    const x = Math.max(0, Math.min(max, l.x + l.w / 2 - width / 2));
    catScrollRef.current?.scrollTo({ x, y: 0, animated: true });
  }, [catIndex, catContentW, width, catLayouts.length]);

  const sr = (p: PlayerStat) => (p.balls > 0 ? (p.runs * 100) / p.balls : 0);
  const econ = (p: PlayerStat) => (p.bowlBalls > 0 ? p.conceded / (p.bowlBalls / 6) : 0);

  const orange = [...rows].sort((a, b) => b.runs - a.runs)[0];
  const purple = [...rows].sort((a, b) => b.wickets - a.wickets || econ(a) - econ(b))[0];

  const list = useMemo(() => {
    const r = [...rows];
    if (cat === "runs")    return r.filter((p) => p.runs > 0).sort((a, b) => b.runs - a.runs);
    if (cat === "wickets") return r.filter((p) => p.wickets > 0).sort((a, b) => b.wickets - a.wickets || econ(a) - econ(b));
    if (cat === "sixes")   return r.filter((p) => p.sixes > 0).sort((a, b) => b.sixes - a.sixes);
    if (cat === "sr")      return r.filter((p) => p.balls >= 20).sort((a, b) => sr(b) - sr(a));
    return r.filter((p) => p.bowlBalls >= 12).sort((a, b) => econ(a) - econ(b));
  }, [rows, cat]);

  // column heads + the three numbers each row shows, per leaderboard
  const spec: Record<StatCat, { heads: [string, string, string]; cells: (p: PlayerStat) => [string, string, string] }> = {
    runs:    { heads: ["Inn", "Runs", "SR"],   cells: (p) => [String(p.innings), String(p.runs), sr(p).toFixed(1)] },
    wickets: { heads: ["Inn", "Wkts", "Econ"], cells: (p) => [String(p.bowlInnings), String(p.wickets), fixed2(econ(p))] },
    sixes:   { heads: ["Inn", "6s", "Runs"],   cells: (p) => [String(p.innings), String(p.sixes), String(p.runs)] },
    sr:      { heads: ["Balls", "Runs", "SR"], cells: (p) => [String(p.balls), String(p.runs), sr(p).toFixed(1)] },
    econ:    { heads: ["Overs", "Runs", "Econ"], cells: (p) => [oversStr(p.bowlBalls), String(p.conceded), fixed2(econ(p))] },
  };
  const { heads, cells } = spec[cat];

  const pot = [...rows].sort((a, b) => impactOf(b) - impactOf(a))[0];

  return (
    <>
      {/* Awards — MVPs and caps in one band, same look for all four */}
      <View style={s.block}>
        <Text style={s.blockHead}>Awards</Text>
        <View style={s.capRow}>
          <CapCard
            first color={MVP_GOLD} title={momFinal ? "Match MVP" : "Match MVP so far"} icon="star"
            name={mom?.name} value={mom ? String(impactOf(mom)) : "–"} unit="pts"
            sub={mom ? mvpLine(mom) : "after the first over"}
          />
          <CapCard
            color={MVP_GOLD} title="Tournament MVP" icon="trophy"
            name={pot && impactOf(pot) > 0 ? pot.name : undefined}
            value={pot && impactOf(pot) > 0 ? String(impactOf(pot)) : "–"} unit="pts"
            sub={pot && impactOf(pot) > 0 ? mvpLine(pot) : "no matches yet"}
          />
        </View>
        <View style={[s.capRow, { borderTopWidth: 1, borderTopColor: LINE }]}>
          <CapCard
            first color={ORANGE} title="Orange Cap" icon="shirt"
            name={orange?.name} value={orange ? String(orange.runs) : "–"} unit="runs"
            sub={orange ? `${orange.innings} inn · SR ${sr(orange).toFixed(1)}` : "most runs"}
          />
          <CapCard
            color={PURPLE} title="Purple Cap" icon="shirt"
            name={purple?.name} value={purple ? String(purple.wickets) : "–"} unit="wkts"
            sub={purple ? `${purple.bowlInnings} inn · Econ ${fixed2(econ(purple))}` : "most wickets"}
          />
        </View>
      </View>

      {/* Category chips + leaderboard, one band */}
      <View style={s.blockList}>
      <ScrollView
        ref={catScrollRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.catRow}
        onContentSizeChange={(w) => setCatContentW(w)}
      >
        {STAT_CATS.map((c, i) => {
          const on = c.key === cat;
          return (
            <TouchableOpacity
              key={c.key}
              style={[s.cat, on && s.catOn]}
              activeOpacity={0.85}
              onPress={() => setCat(c.key)}
              onLayout={(e) => {
                const { x, width: w } = e.nativeEvent.layout;
                setCatLayouts((prev) => {
                  if (prev[i] && prev[i].x === x && prev[i].w === w) return prev;
                  const next = [...prev];
                  next[i] = { x, w };
                  return next;
                });
              }}
            >
              <Text style={[s.catTxt, on && s.catTxtOn]}>{c.label}</Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>

      {/* Leaderboard — same columns as before */}
        <View style={s.thead}>
          <Text style={[s.th, { width: 26, textAlign: "left" }]}>#</Text>
          <Text style={[s.th, { flex: 1, textAlign: "left" }]}>PLAYER</Text>
          <Text style={[s.th, s.cB]}>{heads[0].toUpperCase()}</Text>
          <Text style={[s.th, s.cR]}>{heads[1].toUpperCase()}</Text>
          <Text style={[s.th, s.cSR]}>{heads[2].toUpperCase()}</Text>
        </View>
        {list.length === 0 ? (
          <Text style={s.blockEmpty}>No player in this category yet</Text>
        ) : (
          list.slice(0, 25).map((p, i) => {
            const c = cells(p);
            return (
              <View key={p.name} style={[s.trow, i === Math.min(list.length, 25) - 1 && { borderBottomWidth: 0 }]}>
                <Text style={[s.rank, i < 3 && { color: INK, fontWeight: "700" }]}>{i + 1}</Text>
                <Text style={[s.pname, { flex: 1 }]} numberOfLines={1}>{p.name}</Text>
                <Text style={[s.td, s.cB]}>{c[0]}</Text>
                <Text style={[s.tdRuns, s.cR]}>{c[1]}</Text>
                <Text style={[s.td, s.cSR]}>{c[2]}</Text>
              </View>
            );
          })
        )}
      </View>

      <Text style={s.statNote}>
        Impact = runs + 1 per four + 2 per six + 20 per wicket. The scorer doesn't record official
        awards, so this is worked out from the scoring.
      </Text>
      <Text style={s.statNote}>
        Scorer naam text me likhta hai, to ek hi player do tarah se likha gaya ho to
        do row dikhengi.
      </Text>
    </>
  );
}

function CapCard({
  color, title, icon, name, value, sub, first, unit,
}: {
  color: string; title: string; icon: any; name?: string; value: string; sub: string;
  first?: boolean; unit?: string;
}) {
  return (
    <View style={[s.capCard, first && { borderRightWidth: 1, borderRightColor: LINE }]}>
      <View style={s.capTop}>
        <View style={[s.capIcon, { backgroundColor: color + "1F" }]}>
          <Ionicons name={icon} size={12} color={color} />
        </View>
        <Text style={[s.capTitle, { color }]} numberOfLines={1}>{title}</Text>
      </View>
      <Text style={s.capName} numberOfLines={1}>{name || "—"}</Text>
      <Text style={s.capValue}>
        {value}{!!unit && value !== "–" && <Text style={s.capUnit}> {unit}</Text>}
      </Text>
      <Text style={s.capSub} numberOfLines={1}>{sub}</Text>
    </View>
  );
}

/** "40 (18) · 1/25" — what a player did, for the MVP cells. */
function mvpLine(p: PlayerStat) {
  const bat = p.runs > 0 || p.balls > 0 ? `${p.runs} (${p.balls})` : "";
  const bowl = p.wickets > 0 ? `${p.wickets}/${p.conceded}` : "";
  return [bat, bowl].filter(Boolean).join(" · ") || "—";
}

// =============================================================================
// INFO — everything about the tournament behind this match
// =============================================================================
function Fact({ label, value, last }: { label: string; value: string; last?: boolean }) {
  return (
    <View style={[s.factRow, last && { borderBottomWidth: 0 }]}>
      <Text style={s.factLabel}>{label}</Text>
      <Text style={s.factValue} numberOfLines={2}>{value}</Text>
    </View>
  );
}

/** Date, venue, toss and overs — the match's own details. */
function MatchInfo({
  match, sc, teamA, teamB,
}: {
  match: any; sc: any; teamA: string; teamB: string;
}) {
  const toss = tossText(sc);
  const when = [match?.date ? dateLine(match.date) : "", match?.startTime]
    .filter(Boolean).join(" · ");

  const facts = [
    { label: "Match", value: [`${teamA} vs ${teamB}`, match?.roundName].filter(Boolean).join(" · ") },
    { label: "Date & time", value: when },
    { label: "Venue", value: match?.venue || "" },
    { label: "Toss", value: toss },
    { label: "Overs", value: sc?.oversLimit ? `${sc.oversLimit} overs a side` : (match?.format || "") },
    { label: "Sport", value: pretty(match?.sport || "") },
  ].filter((f) => !!f.value);

  if (facts.length === 0) return null;
  const venue = match?.venue || "";

  return (
    <>
      <Text style={s.statHead}>Match info</Text>
      <View style={s.block}>
        {facts.map((f, i) => (
          <Fact key={f.label} label={f.label} value={f.value} last={!venue && i === facts.length - 1} />
        ))}
        {!!venue && (
          <TouchableOpacity
            style={s.mapBtn}
            activeOpacity={0.8}
            onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(venue)}`).catch(() => {})}
          >
            <Ionicons name="location-outline" size={16} color={GREEN_DARK} />
            <Text style={s.mapBtnTxt}>Open ground in Maps</Text>
          </TouchableOpacity>
        )}
      </View>
    </>
  );
}

/** Playing XI for both sides, side by side — from the squad if there is one,
 *  else from whoever actually batted or bowled. */
function Squads({
  match, sc, teams, teamA, teamB, logoA, logoB,
}: {
  match: any; sc: any; teams: any[] | null; teamA: string; teamB: string;
  logoA?: string | null; logoB?: string | null;
}) {
  const nameOf = (p: any) =>
    typeof p === "string" ? p : (p?.name || p?.displayName || p?.playerName || "");

  const squadFor = (teamId: string | undefined, teamName: string) => {
    const t = teams?.find((x) => x.id === teamId) || teams?.find((x) => x.name === teamName);
    const list: string[] = Array.isArray(t?.players) ? t.players.map(nameOf).filter(Boolean) : [];
    if (list.length) return { players: list, captain: t?.captainName || "" };

    // No squad on record — fall back to the names the scorer actually used.
    const innings = [sc, sc?.innings1].filter(Boolean);
    const inn = innings.find((i: any) => i.teamName === teamName || i.battingTeamName === teamName);
    const batters = (inn?.battingCard || []).map((b: any) => b.name).filter(Boolean);
    const other = innings.find((i: any) => i !== inn);
    const bowlers = (other?.bowlingCard || []).map((b: any) => b.name).filter(Boolean);
    return { players: Array.from(new Set<string>([...batters, ...bowlers])), captain: t?.captainName || "" };
  };

  const sides = [
    { name: teamA, logo: logoA, ...squadFor(match?.teamAId, teamA) },
    { name: teamB, logo: logoB, ...squadFor(match?.teamBId, teamB) },
  ];

  if (sides.every((x) => x.players.length === 0)) return null;

  return (
    <>
      <Text style={s.statHead}>Playing XI</Text>
      <View style={[s.block, { flexDirection: "row" }]}>
        {sides.map((side, k) => (
          <View key={side.name} style={[{ flex: 1, minWidth: 0 }, k === 0 && { borderRightWidth: 1, borderRightColor: LINE }]}>
            <View style={s.squadHead}>
              <Crest name={side.name} url={side.logo} size={26} radius={13} />
              <Text style={s.squadTeam} numberOfLines={1}>{side.name}</Text>
            </View>
            {side.players.length === 0 ? (
              <Text style={s.blockEmpty}>Not added yet</Text>
            ) : side.players.map((n, i) => (
              <View key={`${n}-${i}`} style={s.squadRow}>
                <Text style={s.squadName} numberOfLines={1}>
                  {n}{side.captain && side.captain === n ? <Text style={s.squadTag}>  (C)</Text> : null}
                </Text>
              </View>
            ))}
          </View>
        ))}
      </View>
    </>
  );
}

function InfoTab({ league, teams }: { league: any; teams: any[] | null }) {
  const st = LEAGUE_STATUS[league.status] || LEAGUE_STATUS.registration_open;

  const teamCount = teams ? teams.length : Number(league.teamCount || 0);
  const maxTeams = Number(league.maxTeams || 0);
  const entryFee = Number(league.entryFee || 0);
  const pct = Number(league.prizePoolPercent || 0);
  // Prize pool is stored as a share of the entry fees collected.
  const pool = entryFee > 0 && pct > 0 ? Math.round((entryFee * teamCount * pct) / 100) : 0;

  const dates =
    league.startDate && league.endDate ? `${league.startDate}  →  ${league.endDate}`
    : league.startDate ? `From ${league.startDate}`
    : league.endDate ? `Till ${league.endDate}`
    : "";

  const facts: { label: string; value: string }[] = [
    { label: "Format", value: pretty(league.format) },
    { label: "City", value: league.city || "" },
    { label: "Venue", value: league.venue || "" },
    { label: "Dates", value: dates },
    { label: "Entry fee", value: entryFee > 0 ? `${money(entryFee)} per team` : "" },
    { label: "Registration closes", value: league.registrationDeadline || "" },
  ].filter((f) => !!f.value);

  return (
    <>
      <Text style={s.statHead}>Tournament</Text>

      <View style={s.block}>
        {/* Hero */}
        <View style={s.infoHero}>
          {league.logoUrl ? (
            <Image source={{ uri: league.logoUrl }} style={s.infoLogo} />
          ) : (
            <View style={s.infoBadge}><Ionicons name="trophy" size={19} color={GOLD} /></View>
          )}
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.infoName} numberOfLines={2}>{league.name || "League"}</Text>
            <Text style={s.infoSeason} numberOfLines={1}>
              {[league.season, pretty(league.sport)].filter(Boolean).join(" · ")}
            </Text>
          </View>
          <View style={[s.infoChip, { backgroundColor: st.bg }]}>
            <Text style={[s.infoChipTxt, { color: st.fg }]}>{st.label.toUpperCase()}</Text>
          </View>
        </View>

        {/* Prize pool + teams */}
        <View style={s.infoStats}>
          <View style={s.infoStat}>
            <Text style={s.keyLabel}>PRIZE POOL</Text>
            <Text style={[s.infoStatVal, { color: GREEN_DARK }]}>{pool > 0 ? money(pool) : "—"}</Text>
          </View>
          <View style={s.keyRule} />
          <View style={s.infoStat}>
            <Text style={s.keyLabel}>TEAMS</Text>
            <Text style={s.infoStatVal}>{maxTeams ? `${teamCount}/${maxTeams}` : teamCount || "—"}</Text>
          </View>
        </View>
        {pool > 0 && (
          <Text style={s.prizeSub}>
            {pct}% of entry fees{maxTeams ? ` · grows to ${money(Math.round((entryFee * maxTeams * pct) / 100))} at ${maxTeams} teams` : ""}
          </Text>
        )}

        {/* Facts */}
        {facts.map((f, i) => (
          <Fact key={f.label} label={f.label} value={f.value} last={i === facts.length - 1} />
        ))}
      </View>

      {/* Teams */}
      <View style={s.block}>
        <View style={s.thead}>
          <Text style={[s.th, { flex: 1, textAlign: "left" }]}>TEAMS</Text>
          <Text style={s.th}>{teams ? teams.length : ""}</Text>
        </View>
        {teams === null ? (
          <View style={{ padding: 20 }}><ActivityIndicator color={GREEN} /></View>
        ) : teams.length === 0 ? (
          <Text style={s.blockEmpty}>No teams yet</Text>
        ) : (
          teams.map((t, i) => {
            const squad = Array.isArray(t.players) ? t.players.length
              : Array.isArray(t.playerUids) ? t.playerUids.length : 0;
            return (
              <View key={t.id} style={[s.teamRow, i === teams.length - 1 && { borderBottomWidth: 0 }]}>
                <Crest name={t.name || "Team"} url={t.logoUrl} size={32} radius={16} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={s.teamName} numberOfLines={1}>{t.name || "Team"}</Text>
                  {!!t.captainName && <Text style={s.teamSub} numberOfLines={1}>C: {t.captainName}</Text>}
                </View>
                {squad > 0 && <Text style={s.teamSquad}>{squad} players</Text>}
              </View>
            );
          })
        )}
      </View>

      {/* About */}
      {!!league.description && (
        <View style={[s.block, { padding: 16 }]}>
          <Text style={s.sec}>About</Text>
          <Text style={s.aboutTxt}>{league.description}</Text>
        </View>
      )}
    </>
  );
}

// =============================================================================
// POINTS TABLE DATA
// =============================================================================
type PointsRow = {
  id: string; name: string; logoUrl: string | null; group?: string;
  played: number; won: number; lost: number; drawn: number;
  nrr: number; points: number;
  form: string[];           // last 5 results, oldest first: W / L / N
};

/**
 * True NRR where the overs are recorded — (runs scored / overs faced) minus
 * (runs conceded / overs bowled). Falls back to run difference when a match
 * has no overs on it, which is how the old table always worked.
 */
async function loadPoints(leagueId: string): Promise<PointsRow[]> {
  const [teamSnap, leagueSnap] = await Promise.all([
    getDocs(query(collection(db, "leagueTeams"), where("leagueId", "==", leagueId))),
    getDoc(doc(db, "leagues", leagueId)),
  ]);
  const lg: any = leagueSnap.exists() ? leagueSnap.data() : {};
  const pw = Number(lg.pointsWin ?? 2), pd = Number(lg.pointsDraw ?? 1);

  // forBalls / agBalls: balls faced and bowled, for a true NRR
  const map: Record<string, PointsRow & { group: string; forRuns: number; forBalls: number; agRuns: number; agBalls: number; diff: number }> = {};
  teamSnap.docs.forEach((d) => {
    map[d.id] = {
      id: d.id,
      name: d.data().name || "Team",
      logoUrl: d.data().logoUrl || null,
      group: d.data().group || "",
      played: 0, won: 0, lost: 0, drawn: 0, nrr: 0, points: 0, form: [],
      forRuns: 0, forBalls: 0, agRuns: 0, agBalls: 0, diff: 0,
    };
  });

  const matchSnap = await getDocs(query(
    collection(db, "leagueMatches"),
    where("leagueId", "==", leagueId),
    where("status", "in", ["completed", "finished", "abandoned"])
  ));

  // Results per team in date order, for the Form column.
  const results: Record<string, { at: string; r: string }[]> = {};
  const note = (id: string, at: string, r: string) => { (results[id] = results[id] || []).push({ at, r }); };

  matchSnap.docs.forEach((d) => {
    const m = d.data();
    // Knockout games decide who goes through, not points.
    if (m.stage === "knockout" || m.stage === "extra") return;
    const A = map[m.teamAId || ""], B = map[m.teamBId || ""];
    if (!A || !B) return;
    const at = `${m.date || ""}${m.startTime || ""}`;
    A.played += 1; B.played += 1;
    if (m.status === "abandoned") {
      A.drawn += 1; B.drawn += 1; A.points += pd; B.points += pd;
      note(A.id, at, "N"); note(B.id, at, "N");
      return;
    }

    const sA = Number(m.scoreA || 0), sB = Number(m.scoreB || 0);
    const winner = m.winnerId || (sA > sB ? m.teamAId : sB > sA ? m.teamBId : null);
    if (winner === m.teamAId) { A.won += 1; A.points += pw; B.lost += 1; note(A.id, at, "W"); note(B.id, at, "L"); }
    else if (winner === m.teamBId) { B.won += 1; B.points += pw; A.lost += 1; note(B.id, at, "W"); note(A.id, at, "L"); }
    else { A.drawn += 1; B.drawn += 1; A.points += pd; B.points += pd; note(A.id, at, "N"); note(B.id, at, "N"); }

    const bA = Number(m.ballsA || 0), bB = Number(m.ballsB || 0);
    if (bA > 0 && bB > 0) {
      A.forRuns += sA; A.forBalls += bA; A.agRuns += sB; A.agBalls += bB;
      B.forRuns += sB; B.forBalls += bB; B.agRuns += sA; B.agBalls += bA;
    } else {
      A.diff += sA - sB; B.diff += sB - sA;
    }
  });

  const rows = Object.values(map).map((t) => ({
    id: t.id, name: t.name, logoUrl: t.logoUrl, group: t.group,
    played: t.played, won: t.won, lost: t.lost, drawn: t.drawn, points: t.points,
    form: (results[t.id] || []).sort((x, y) => x.at.localeCompare(y.at)).slice(-5).map((x) => x.r),
    nrr: t.forBalls > 0 && t.agBalls > 0
      ? (t.forRuns * 6) / t.forBalls - (t.agRuns * 6) / t.agBalls
      : t.diff,
  }));

  return rows.sort((a, b) =>
    a.group.localeCompare(b.group) ||
    (b.points !== a.points ? b.points - a.points
    : b.nrr !== a.nrr ? b.nrr - a.nrr
    : a.name.localeCompare(b.name))
  );
}

// ── Empty state ──────────────────────────────────────────────────────────────
function Empty({ icon, title, sub }: { icon: any; title: string; sub?: string }) {
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}><Ionicons name={icon} size={24} color={FAINT} /></View>
      <Text style={s.emptyTitle}>{title}</Text>
      {!!sub && <Text style={s.emptySub}>{sub}</Text>}
    </View>
  );
}

// =============================================================================
// STYLES — full-width white bands on a light grey page, no card inside card
// =============================================================================
const BAND_GAP = 8;

const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: PAGE_BG },
  center: { alignItems: "center", justifyContent: "center" },
  page:    { paddingTop: BAND_GAP, paddingBottom: 28 },
  pageTop: { paddingBottom: 28 },

  // header — CREX-like: medium weights, softer white, room at the sides
  nav: {
    flexDirection: "row", alignItems: "center", gap: 6,
    backgroundColor: NAVY,
    paddingLeft: 8, paddingRight: 12,
    paddingTop: 8,
    paddingBottom: 8,
  },
  headFloat: {
    position: "absolute", top: NAV_PAD, left: 0, right: 0, zIndex: 10, elevation: 10,
    backgroundColor: NAVY,
  },
  statusStrip: {
    position: "absolute", top: 0, left: 0, right: 0, height: NAV_PAD,
    zIndex: 11, elevation: 11, backgroundColor: NAVY,
  },
  navBtn:   { width: 40, height: 40, alignItems: "center", justifyContent: "center" },
  navTitle: { fontSize: 17, fontWeight: "500", color: ON_NAVY },
  navSub:   { fontSize: 12.5, color: ON_NAVY_3, marginTop: 2 },
  watchers: {
    flexDirection: "row", alignItems: "center", gap: 4,
    backgroundColor: "rgba(255,255,255,.08)", borderRadius: 13,
    paddingHorizontal: 9, height: 26,
  },
  watchersTxt: { fontSize: 12, fontWeight: "500", color: ON_NAVY },

  // tabs
  tabsWrap: { backgroundColor: NAVY, borderBottomWidth: 1, borderBottomColor: NAVY_LINE },
  tabs: { flexDirection: "row", paddingHorizontal: 10, position: "relative" },
  tab:  { paddingHorizontal: 14, paddingTop: 10, paddingBottom: 12 },
  // Weight stays the same on the active tab on purpose: bold text is wider,
  // so flipping it re-measured the rail mid-swipe and the labels jittered.
  tabTxt:   { fontSize: 15, fontWeight: "400", color: ON_NAVY_3 },
  tabTxtOn: { color: "#FFFFFF" },
  underline: {
    position: "absolute", left: 0, bottom: 0,
    width: UNDERLINE_BASE, height: 3, borderRadius: 2, backgroundColor: TAB_UNDER,
  },

  // score block
  scoreBlock: {
    backgroundColor: NAVY, flexDirection: "row", alignItems: "center",
    paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16,
  },
  scoreTeamRow: { flexDirection: "row", alignItems: "baseline", gap: 6 },
  scoreTeam:  { fontSize: 15, fontWeight: "500", color: ON_NAVY, flexShrink: 1 },
  scoreInnSm: { fontSize: 12.5, color: ON_NAVY_3 },
  scoreLine:  { flexDirection: "row", alignItems: "baseline", gap: 8, marginTop: 2 },
  scoreBig:   { fontSize: 28, fontWeight: "600", color: SCORE_MINT, letterSpacing: -0.2 },
  scoreOvers: { fontSize: 14, color: ON_NAVY_3 },
  scoreRule:  { width: 1, height: 46, backgroundColor: "rgba(255,255,255,.1)", marginHorizontal: 14, transform: [{ rotate: "12deg" }] },
  scoreRight: { width: 92, alignItems: "center", gap: 6 },
  scoreState: { fontSize: 17, fontWeight: "600", color: GOLD, textAlign: "center" },
  scoreInn:   { fontSize: 13, color: ON_NAVY_2 },
  livePill: {
    flexDirection: "row", alignItems: "center", gap: 5,
    backgroundColor: "rgba(229,16,46,.16)", borderRadius: 5, paddingHorizontal: 8, paddingVertical: 3,
  },
  livePillDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: "#FF4D63" },
  livePillTxt: { fontSize: 11, fontWeight: "700", letterSpacing: 0.8, color: "#FF6B7D" },

  twoTeam: {
    backgroundColor: NAVY, flexDirection: "row", alignItems: "center",
    paddingHorizontal: 20, paddingTop: 16, paddingBottom: 16,
  },
  ttCodeRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  ttCode:    { fontSize: 13.5, fontWeight: "500", color: ON_NAVY },
  ttScore:   { fontSize: 20, fontWeight: "600", color: SCORE_MINT, marginTop: 1 },
  ttScoreLost: { color: ON_NAVY_2 },
  ttOvers:   { fontSize: 12.5, fontWeight: "400", color: ON_NAVY_2 },
  vsTxt:     { fontSize: 11, fontWeight: "700", color: "rgba(255,255,255,.45)", marginHorizontal: 4 },
  ttResult: { backgroundColor: "#1A1F24", paddingHorizontal: 20, paddingVertical: 11 },
  ttResultTxt: { fontSize: 14, fontWeight: "500", color: GOLD, textAlign: "center" },

  rateBand: {
    backgroundColor: "#1A1F24",
    paddingHorizontal: 20, paddingVertical: 10, flexDirection: "row", alignItems: "center",
  },
  rateTxt: { fontSize: 13.5, color: ON_NAVY_2 },
  rateVal: { color: ON_NAVY, fontWeight: "500" },

  chaseBand: { backgroundColor: AMBER_BAND, paddingVertical: 9, paddingHorizontal: 20 },
  chaseTxt:  { fontSize: 14, fontWeight: "500", color: "#8A5A00", textAlign: "center" },

  // over strip — flat band
  overStrip: { backgroundColor: CARD, marginBottom: BAND_GAP, paddingVertical: 14 },
  overScroll: { alignItems: "center", paddingHorizontal: 16 },
  overGroup:  { flexDirection: "row", alignItems: "center", gap: 6 },
  overSep:    { width: 1, height: 24, backgroundColor: LINE, marginHorizontal: 12 },
  overNum:    { fontSize: 12, fontWeight: "700", color: MUTED, marginRight: 4 },
  // minWidth, not width: "Wd+1" / "Nb+4" turn the circle into a pill
  // instead of spilling out of it.
  ball: {
    minWidth: 30, height: 30, borderRadius: 15, borderWidth: 1, paddingHorizontal: 6,
    alignItems: "center", justifyContent: "center",
  },
  ballTxt:   { fontSize: 12, includeFontPadding: false },
  overTotal: { fontSize: 13, fontWeight: "700", color: INK, marginLeft: 4 },

  // generic band / table
  block:     { backgroundColor: CARD, marginBottom: BAND_GAP, overflow: "hidden" },
  blockList: { backgroundColor: CARD, marginBottom: BAND_GAP },
  blockHead: {
    fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase",
    color: MUTED, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8,
  },
  blockEmpty: { fontSize: 13, color: MUTED, padding: 16, textAlign: "center" },
  thead: { flexDirection: "row", alignItems: "center", backgroundColor: FILL, paddingHorizontal: 16, paddingVertical: 9 },
  th:    { fontSize: 11, fontWeight: "700", letterSpacing: 0.4, color: MUTED, textAlign: "right" },
  trow:  { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: LINE },
  trowTall: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: LINE },
  td:    { fontSize: 13.5, color: SECONDARY, textAlign: "right" },
  tdRuns:{ fontSize: 14.5, fontWeight: "700", color: INK, textAlign: "right" },
  pname: { fontSize: 14, fontWeight: "500", color: INK },
  dismissal: { fontSize: 12, color: MUTED, marginTop: 2 },
  strikerDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: GREEN },

  cR:  { width: 38 },
  cB:  { width: 36 },
  c4:  { width: 30 },
  cSR: { width: 50 },

  liveFoot: {
    flexDirection: "row", flexWrap: "wrap", gap: 16,
    paddingHorizontal: 16, paddingVertical: 10, borderTopWidth: 1, borderTopColor: LINE,
  },
  liveFootTxt: { fontSize: 12.5, color: MUTED },
  liveFootVal: { color: INK, fontWeight: "700" },

  keyRow:  { flexDirection: "row", alignItems: "stretch" },
  keyCell: { flex: 1, paddingHorizontal: 16, paddingVertical: 14 },
  keyRule: { width: 1, backgroundColor: LINE },
  keyLabel:{ fontSize: 11, fontWeight: "600", letterSpacing: 0.4, color: MUTED },
  keyVal:  { fontSize: 20, fontWeight: "800", color: INK, marginTop: 4 },
  keyValSm:{ fontSize: 15, fontWeight: "700", color: INK, marginTop: 7 },

  bbRow: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 16, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: LINE,
  },
  bbNum:  { width: 34, fontSize: 12.5, fontWeight: "600", color: MUTED },
  bbBall: { minWidth: 28, height: 28, borderRadius: 14, borderWidth: 1, paddingHorizontal: 5, alignItems: "center", justifyContent: "center" },
  bbTxt:  { flex: 1, fontSize: 13.5, color: INK },

  totalRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    paddingHorizontal: 16, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: LINE,
  },
  totalStrip: {
    flexDirection: "row", alignItems: "baseline", justifyContent: "space-between",
    paddingHorizontal: 16, paddingVertical: 12, backgroundColor: GREEN_TINT,
  },
  totalLabel: { fontSize: 14, fontWeight: "500", color: INK },
  totalSub:   { fontSize: 12.5, fontWeight: "400", color: SECONDARY },
  totalBig:   { fontSize: 17, fontWeight: "800", color: INK },

  sec:    { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", color: MUTED },
  dnbTxt: { fontSize: 13, color: SECONDARY, lineHeight: 20, paddingHorizontal: 16, paddingVertical: 12 },

  fowWrap: { flexDirection: "row", gap: 8, paddingHorizontal: 16 },
  fowChip: { backgroundColor: FILL, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
  fowRuns: { fontSize: 14, fontWeight: "700", color: INK },
  fowOver: { fontSize: 11.5, color: MUTED, marginTop: 2 },

  partRow:   { paddingHorizontal: 16, paddingVertical: 8 },
  partLabel: { fontSize: 13, color: SECONDARY },
  partVal:   { fontSize: 13.5, fontWeight: "700", color: INK },
  partBalls: { fontSize: 12, fontWeight: "400", color: MUTED },
  partTrack: { height: 6, borderRadius: 3, backgroundColor: LINE, marginTop: 6, overflow: "hidden" },
  partBar:   { height: 6, borderRadius: 3, backgroundColor: GREEN },

  // innings switch — full width, underline on the picked side
  innSeg: { flexDirection: "row", backgroundColor: CARD, marginBottom: BAND_GAP, borderBottomWidth: 1, borderBottomColor: LINE },
  innSegBtn:   { flex: 1, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10, borderBottomWidth: 3, borderBottomColor: "transparent" },
  innSegBtnOn: { borderBottomColor: GREEN },
  innSegTeam:  { fontSize: 13, fontWeight: "700", color: MUTED },
  innSegScore: { fontSize: 17, fontWeight: "800", color: INK, marginTop: 2 },
  innSegOv:    { fontSize: 12, fontWeight: "500", color: MUTED },

  // watch live
  watchRow:   { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
  watchIcon:  { width: 40, height: 40, borderRadius: 10, backgroundColor: LIVE_RED, alignItems: "center", justifyContent: "center" },
  watchTitle: { fontSize: 14, fontWeight: "700", color: INK },
  watchSub:   { fontSize: 12.5, color: MUTED, marginTop: 2 },
  watchBtn:   { backgroundColor: INK, borderRadius: 18, paddingHorizontal: 16, height: 36, justifyContent: "center" },
  watchBtnTxt:{ fontSize: 13, fontWeight: "600", color: "#FFFFFF" },

  // bottom bar (Live tab)
  bottomBar: {
    flexDirection: "row", gap: 10, backgroundColor: CARD,
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12,
    borderTopWidth: 1, borderTopColor: LINE,
  },
  primaryBtn: { flex: 1, height: 46, borderRadius: 12, backgroundColor: GREEN, alignItems: "center", justifyContent: "center" },
  primaryBtnTxt: { fontSize: 14, fontWeight: "600", color: "#FFFFFF" },
  ghostBtn:   { flex: 1, height: 46, borderRadius: 12, borderWidth: 1, borderColor: BORDER, backgroundColor: CARD, alignItems: "center", justifyContent: "center" },
  ghostBtnTxt:{ fontSize: 14, fontWeight: "600", color: INK },

  // points table — one band per group
  ptHead:   { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 },
  ptTitle:  { fontSize: 15, fontWeight: "800", color: INK, flex: 1 },
  ptLeague: { fontSize: 12, color: MUTED },
  ptRowHead: { flexDirection: "row", alignItems: "center", backgroundColor: FILL, paddingHorizontal: 16, paddingVertical: 8 },
  ptTh:  { fontSize: 11, fontWeight: "700", color: MUTED, textAlign: "right" },
  ptRow: {
    flexDirection: "row", alignItems: "center", backgroundColor: CARD,
    paddingHorizontal: 16, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: LINE,
  },
  ptCut:  { borderBottomWidth: 2, borderBottomColor: GREEN },
  ptRank: { width: 20, textAlign: "left" },
  ptTeam: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 9 },
  ptName: { fontSize: 13.5, fontWeight: "500", color: INK },
  ptTd:   { fontSize: 13.5, color: SECONDARY, textAlign: "right" },
  ptN:    { width: 24, textAlign: "center" },
  ptNrr:  { width: 56 },
  ptPts:  { width: 36 },
  formRow:  { flexDirection: "row", gap: 3, marginTop: 4 },
  formChip: { width: 15, height: 15, borderRadius: 4, alignItems: "center", justifyContent: "center" },
  formTxt:  { fontSize: 9, fontWeight: "800", color: "#FFFFFF" },
  ptFoot:   { flexDirection: "row", flexWrap: "wrap", gap: 14, paddingHorizontal: 16, paddingTop: 6 },
  ptLegend: { flexDirection: "row", alignItems: "center", gap: 6 },
  ptFootBar:{ width: 18, height: 2, backgroundColor: GREEN },
  ptSwatch: { width: 12, height: 12, borderRadius: 3 },
  ptFootTxt:{ fontSize: 12, color: SECONDARY },

  // matches
  fxSummary: { backgroundColor: CARD, flexDirection: "row", alignItems: "center", paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: LINE },
  fxSumRule:  { width: 1, height: 34, backgroundColor: LINE },
  fxSumNum:   { fontSize: 20, fontWeight: "800", color: INK },
  fxSumLabel: { fontSize: 12, color: MUTED, marginTop: 2 },
  fxChips:    { flexDirection: "row", gap: 8, backgroundColor: CARD, paddingHorizontal: 16, paddingVertical: 10, marginBottom: BAND_GAP },

  fx: {
    backgroundColor: CARD, paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: LINE,
  },
  fxCurrent: { borderLeftWidth: 4, borderLeftColor: GREEN, paddingLeft: 12, backgroundColor: "#F3F8F5" },
  fxNext:   { flexDirection: "row", alignItems: "center", gap: 12 },
  fxDate:   { width: 48, alignItems: "center" },
  fxDay:    { fontSize: 11, fontWeight: "700", color: MUTED },
  fxDateNum:{ fontSize: 19, fontWeight: "800", color: INK },
  fxNextTeams: { fontSize: 14, fontWeight: "600", color: INK },
  fxHead:  { flexDirection: "row", alignItems: "center", marginBottom: 8 },
  fxWhen:  { flex: 1, fontSize: 12, color: MUTED, marginTop: 2 },
  fxTag:   { backgroundColor: GREEN_TINT, borderRadius: 5, paddingHorizontal: 7, paddingVertical: 3 },
  fxTagTxt:{ fontSize: 10, fontWeight: "700", letterSpacing: 0.6, color: GREEN_DARK },
  fxLive:  { flexDirection: "row", alignItems: "center", gap: 5 },
  fxDot:   { width: 7, height: 7, borderRadius: 4, backgroundColor: LIVE_RED },
  fxLiveTxt:{ fontSize: 12, fontWeight: "700", color: LIVE_RED },
  fxTeam:  { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 4 },
  fxName:  { flex: 1, minWidth: 0, fontSize: 14, fontWeight: "500", color: INK },
  fxScore: { fontSize: 14.5, fontWeight: "800", color: INK },
  fxOvers: { width: 52, textAlign: "right", fontSize: 12, color: MUTED },
  fxResult:{ fontSize: 12.5, fontWeight: "600", color: GREEN_DARK, marginTop: 8 },
  fxNote:  { fontSize: 12.5, fontWeight: "600", color: "#7A5300", marginTop: 8 },

  // stats
  statHead: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", color: MUTED, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8 },

  awardCard: {
    backgroundColor: CARD, marginBottom: BAND_GAP,
    paddingHorizontal: 16, paddingVertical: 14, flexDirection: "row", alignItems: "center", gap: 14,
  },
  awardBadge: {
    width: 48, height: 48, borderRadius: 24, backgroundColor: "#FBF3E4",
    borderWidth: 1.5, borderColor: "#EBCB7A", alignItems: "center", justifyContent: "center",
  },
  awardInit: { fontSize: 15, fontWeight: "700", color: MVP_GOLD },
  awardStar: {
    position: "absolute", right: -3, bottom: -3, width: 18, height: 18, borderRadius: 9,
    backgroundColor: MVP_GOLD, borderWidth: 2, borderColor: CARD, alignItems: "center", justifyContent: "center",
  },
  awardKind: { fontSize: 12, fontWeight: "600", color: MVP_GOLD },
  awardName: { fontSize: 16, fontWeight: "600", color: INK, marginTop: 2 },
  awardLine: { fontSize: 13, color: MUTED, marginTop: 2 },
  awardPtsBox: { alignItems: "center", backgroundColor: "#FBF3E4", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 6 },
  awardPts:  { fontSize: 18, fontWeight: "700", color: MVP_GOLD },
  awardPtsSub: { fontSize: 11, color: MVP_GOLD },

  perfCol:   { flex: 1, minWidth: 0, paddingHorizontal: 16, paddingTop: 4, paddingBottom: 14 },
  perfDot:   { width: 8, height: 8, borderRadius: 4 },
  perfTeam:  { flex: 1, fontSize: 12, fontWeight: "700", color: INK, textTransform: "uppercase" },
  perfLabel: { fontSize: 12, color: MUTED, marginTop: 10 },
  perfName:  { fontSize: 14, fontWeight: "600", color: INK },
  perfVal:   { fontSize: 15, fontWeight: "800", color: INK },
  perfSub:   { fontSize: 12, fontWeight: "500", color: MUTED },

  capRow:  { flexDirection: "row" },
  capCard: { flex: 1, minWidth: 0, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14 },
  capTop:  { flexDirection: "row", alignItems: "center", gap: 7 },
  capIcon: { width: 22, height: 22, borderRadius: 11, alignItems: "center", justifyContent: "center" },
  capTitle:{ flex: 1, fontSize: 12, fontWeight: "600" },
  capName: { fontSize: 15, fontWeight: "600", color: INK, marginTop: 10 },
  capValue:{ fontSize: 20, fontWeight: "700", color: INK, marginTop: 2 },
  capUnit: { fontSize: 12, fontWeight: "500", color: MUTED },
  capSub:  { fontSize: 12, color: MUTED, marginTop: 2 },

  catRow: { paddingHorizontal: 16, paddingVertical: 12, gap: 8 },
  cat: {
    borderRadius: 17, borderWidth: 1, borderColor: BORDER, backgroundColor: CARD,
    paddingHorizontal: 14, height: 34, justifyContent: "center",
  },
  catOn:    { backgroundColor: INK, borderColor: INK },
  catTxt:   { fontSize: 13, fontWeight: "500", color: INK },
  catTxtOn: { color: "#FFFFFF", fontWeight: "600" },

  rank: { width: 26, fontSize: 13, color: MUTED },
  statNote: { fontSize: 12, color: MUTED, paddingHorizontal: 16, lineHeight: 18, marginTop: 4 },

  // info
  infoHero: {
    paddingHorizontal: 16, paddingVertical: 14, flexDirection: "row", alignItems: "center", gap: 12,
    borderBottomWidth: 1, borderBottomColor: LINE,
  },
  infoBadge: { width: 44, height: 44, borderRadius: 12, backgroundColor: NAVY, alignItems: "center", justifyContent: "center" },
  infoLogo:  { width: 44, height: 44, borderRadius: 12, backgroundColor: FILL },
  infoName:   { fontSize: 15.5, fontWeight: "800", color: INK },
  infoSeason: { fontSize: 12.5, color: MUTED, marginTop: 2 },
  infoChip:   { borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 },
  infoChipTxt:{ fontSize: 10.5, fontWeight: "700", letterSpacing: 0.4 },
  infoStats:  { flexDirection: "row", alignItems: "stretch", borderBottomWidth: 1, borderBottomColor: LINE },
  infoStat:   { flex: 1, paddingHorizontal: 16, paddingVertical: 12 },
  infoStatVal:{ fontSize: 18, fontWeight: "800", color: INK, marginTop: 3 },
  prizeSub: { fontSize: 12, color: MUTED, paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: LINE },

  factRow: {
    flexDirection: "row", alignItems: "flex-start", gap: 12,
    paddingHorizontal: 16, paddingVertical: 11,
    borderBottomWidth: 1, borderBottomColor: LINE,
  },
  factLabel: { width: 110, fontSize: 13.5, color: MUTED },
  factValue: { flex: 1, fontSize: 14, fontWeight: "600", color: INK },
  mapBtn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6, height: 44 },
  mapBtnTxt: { fontSize: 13.5, fontWeight: "600", color: GREEN_DARK },

  teamRow: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 16, paddingVertical: 10,
    borderBottomWidth: 1, borderBottomColor: LINE,
  },
  teamName:  { fontSize: 14, fontWeight: "600", color: INK },
  teamSub:   { fontSize: 12, color: MUTED, marginTop: 2 },
  teamSquad: { fontSize: 12, color: MUTED },

  aboutTxt: { fontSize: 13.5, color: SECONDARY, marginTop: 6, lineHeight: 20 },

  squadHead: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 16, paddingVertical: 12,
    borderBottomWidth: 1, borderBottomColor: LINE,
  },
  squadTeam: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: "700", color: INK },
  squadRow:  { paddingHorizontal: 16, paddingVertical: 8 },
  squadName: { fontSize: 13.5, color: INK },
  squadTag:  { fontSize: 11, fontWeight: "700", color: GREEN_DARK },

  // charts
  chartHead: { flexDirection: "row", alignItems: "baseline", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  chartTitle: { fontSize: 15, fontWeight: "800", color: INK, flex: 1 },
  chartRight: { fontSize: 12, color: MUTED, flexShrink: 1, marginLeft: 8 },
  legend: { flexDirection: "row", alignItems: "center", gap: 14, paddingHorizontal: 16, paddingBottom: 8 },

  // empty
  empty:     { alignItems: "center", paddingTop: 54, paddingHorizontal: 40, gap: 9 },
  emptyIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: "#E9EBEE", alignItems: "center", justifyContent: "center", marginBottom: 2 },
  emptyTitle:{ fontSize: 15, fontWeight: "600", color: INK, textAlign: "center" },
  emptySub:  { fontSize: 13, color: MUTED, textAlign: "center", lineHeight: 19 },
});
