import React, { useState, useCallback, useRef, useEffect, useMemo } from "react";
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
  RefreshControl,
  TextInput,
  Linking,
  useWindowDimensions,
  Animated,
  Modal,
  Pressable,
} from "react-native";
import type { NativeScrollEvent, NativeSyntheticEvent } from "react-native";
import { db, auth } from "../../firebaseConfig";
import { collection, query, where, onSnapshot, getDocs, limit, doc, getDoc } from "firebase/firestore";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import TeamAvatar from "../../components/Teamavatar";
import { cldThumb } from "../../utils/cloudinary";
import { getNotifications, subscribeToNotifications } from "../notification/usenotification";

// =============================================================================
// 🏆 PLAYON — LEAGUES HOME  (app/(playon-pro)/index.tsx)
//
// Design: "New Design 3 Part 3 — Home".
//   • Light grey page, white rounded cards (18px)
//   • Tabs: Live / For you / Upcoming / Finished
//   • Live tab groups matches league-wise (collapsible)
//   • Match card: team rows on the left, vertical rule, status column on the
//     right (Live · day+time · "X Won"), status line underneath
//   • Filter chips on Upcoming / Finished, date headers on both
//   • Floating "Fixtures" pill
//
// Live data: onSnapshot, so scores move on their own — no pull-to-refresh.
// Sponsor / ad slots are deliberately NOT here yet — placement is still open.
// =============================================================================

// Flip to true if you want LVW / CHS style short codes instead of full names.
const SHOW_TEAM_CODES = false;

// ── Theme ────────────────────────────────────────────────────────────────────
const PAGE_BG   = "#F2F3F5";
const CARD      = "#FFFFFF";
const INK       = "#15171C";
const SECONDARY = "#3C4049";
const MUTED     = "#6B7280";
const FAINT     = "#9AA0AA";
const LINE      = "#EDEEF1";
const BORDER    = "#DCDFE4";
const FILL      = "#F7F8F9";

const GREEN      = "#16A34A";
const GREEN_DARK = "#15803D";
const GREEN_TINT = "#E8F6ED";
const LIVE       = "#E5102E";
const AMBER      = "#B4700B";

// Header wears the logo: its near-black body and the bright green outline.
const HEAD_BG   = "#101418";
const HEAD_LINE  = "#2FD36A";
const HEAD_FAINT = "rgba(255,255,255,0.58)";

// One name for one-off matches, everywhere on this screen.
const QUICK_LABEL = "Quick Matches";

// Stored format codes → words people read.
const FORMAT_LABEL: Record<string, string> = {
  round_robin: "Round Robin",
  knockout: "Knockout",
  groups_knockout: "Groups + Knockout",
};
const formatLabel = (f: string) => FORMAT_LABEL[f] || f;

// Fallback crest colours, picked deterministically from the team name.
const TEAM_COLORS = ["#16A34A", "#1157D4", "#9A3412", "#6B2BD9", "#0F766E", "#B4700B"];

// ── Types ────────────────────────────────────────────────────────────────────
type Match = {
  id: string;
  leagueId: string | null;
  leagueName: string;
  leagueLogoUrl?: string | null;
  sport: string;
  format: string;
  venue: string;
  date: string;
  startTime: string;
  status: string;                 // live | scheduled | finished | completed
  liveSummary: string;
  organizerId: string | null;
  streamUrl: string | null;       // YouTube / Fancode link, if the host added one

  teamAId: string | null;
  teamBId: string | null;
  teamAName: string;
  teamBName: string;
  teamAIconName?: string | null;
  teamAIconColor?: string | null;
  teamBIconName?: string | null;
  teamBIconColor?: string | null;
  teamALogoUrl?: string | null;
  teamBLogoUrl?: string | null;

  scoreA: number;
  scoreB: number;
  wicketsA: number | null;
  wicketsB: number | null;
  oversA: string;
  oversB: string;
  battingTeam: "A" | "B" | null;
  inningsStarted: { a: boolean; b: boolean };
  target: number | null;
  ballsLeft: number | null;
  result: string;
  playerUids: string[];
};

type League = {
  id: string;
  name: string;
  logoUrl?: string | null;
  sport: string;
  format: string;
  city: string;
  status: string;                 // registration_open | ongoing | completed
  teamCount: number;
  maxTeams: number;
};

type TabKey = "live" | "foryou" | "upcoming" | "finished";

const TAB_KEYS: TabKey[] = ["live", "foryou", "upcoming", "finished"];

// Underline is drawn at this width and scaled per tab, so it can ride the
// native driver (animated `width` cannot).
const UNDERLINE_BASE = 100;

// ── Helpers ──────────────────────────────────────────────────────────────────
function toMatch(d: any): Match {
  const m = d.data();
  const hasA = m.inningsAStarted ?? (Number(m.scoreA ?? 0) > 0 || !!m.oversA);
  const hasB = m.inningsBStarted ?? (Number(m.scoreB ?? 0) > 0 || !!m.oversB);
  return {
    id: d.id,
    leagueId: m.leagueId ?? null,
    leagueName: m.leagueId ? (m.leagueName || "") : QUICK_LABEL,
    leagueLogoUrl: m.leagueLogoUrl ?? null,
    sport: m.sport || "",
    format: m.format || "",
    venue: m.venue || "",
    date: m.date || "",
    startTime: m.startTime || "",
    status: m.status || "",
    liveSummary: m.liveSummary || "",
    organizerId: m.organizerId ?? null,
    streamUrl: m.streamUrl || m.youtubeUrl || null,

    teamAId: m.teamAId ?? null,
    teamBId: m.teamBId ?? null,
    teamAName: m.teamAName || "Team A",
    teamBName: m.teamBName || "Team B",
    teamAIconName: m.teamAIconName ?? null,
    teamAIconColor: m.teamAIconColor ?? null,
    teamBIconName: m.teamBIconName ?? null,
    teamBIconColor: m.teamBIconColor ?? null,
    // League teams carry teamALogoUrl; "Start a match" saves teamAPhotoUrl.
    teamALogoUrl: m.teamALogoUrl || m.teamAPhotoUrl || null,
    teamBLogoUrl: m.teamBLogoUrl || m.teamBPhotoUrl || null,

    scoreA: Number(m.scoreA ?? 0),
    scoreB: Number(m.scoreB ?? 0),
    wicketsA: m.wicketsA === undefined || m.wicketsA === null ? null : Number(m.wicketsA),
    wicketsB: m.wicketsB === undefined || m.wicketsB === null ? null : Number(m.wicketsB),
    oversA: m.oversA || "",
    oversB: m.oversB || "",
    battingTeam: m.battingTeam === "A" || m.battingTeam === "B" ? m.battingTeam : null,
    inningsStarted: { a: !!hasA, b: !!hasB },
    target: m.target == null ? null : Number(m.target),
    ballsLeft: m.ballsLeft == null ? null : Number(m.ballsLeft),
    result: m.result || "",
    playerUids: Array.isArray(m.playerUids) ? m.playerUids : [],
  };
}

const isLive     = (m: Match) => m.status === "live";
const isFinished = (m: Match) => m.status === "finished" || m.status === "completed";

function scoreText(runs: number, wickets: number | null) {
  return wickets === null ? String(runs) : `${runs}/${wickets}`;
}

/** "Chitra Strikers" → "CHS", "LV Warriors" → "LVW", "Titans" → "TIT" */
function shortCode(name: string) {
  const words = (name || "").trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) return words.slice(0, 3).map((w) => w[0]).join("").toUpperCase();
  return (words[0] || "?").slice(0, 3).toUpperCase();
}

function teamLabel(name: string) {
  return SHOW_TEAM_CODES ? shortCode(name) : name;
}

function fallbackColor(name: string) {
  let h = 0;
  for (let i = 0; i < (name || "").length; i++) h = (h * 31 + name.charCodeAt(i)) % 997;
  return TEAM_COLORS[h % TEAM_COLORS.length];
}

/** Winner text + colour for a finished match. */
function resultFor(m: Match) {
  // The scorer writes the real result ("Kings won by 4 wickets"); use it.
  if (m.result) {
    const aWon = m.scoreA > m.scoreB;
    const tie  = m.scoreA === m.scoreB;
    const name = aWon ? m.teamAName : m.teamBName;
    const color = tie ? SECONDARY : ((aWon ? m.teamAIconColor : m.teamBIconColor) || fallbackColor(name));
    return { who: m.result, by: "", color };
  }
  if (m.scoreA === m.scoreB) {
    return { who: "Match tied", by: "", color: SECONDARY };
  }
  const aWon = m.scoreA > m.scoreB;
  const name = aWon ? m.teamAName : m.teamBName;
  const margin = Math.abs(m.scoreA - m.scoreB);
  const color = (aWon ? m.teamAIconColor : m.teamBIconColor) || fallbackColor(name);
  return {
    who: `${shortCode(name)} Won`,
    by: `by ${margin} run${margin === 1 ? "" : "s"}`,
    color,
  };
}

/** Amber line under a live card: who is batting and what they need. */
function statusLine(m: Match): string {
  if (isLive(m)) {
    const bat = m.battingTeam;
    const batName = bat === "A" ? m.teamAName : bat === "B" ? m.teamBName : "";
    // Chasing: "Kings need 45 runs in 30 balls"
    if (bat && m.target != null) {
      const made = bat === "A" ? m.scoreA : m.scoreB;
      const need = Math.max(0, m.target - made);
      const balls = m.ballsLeft;
      return balls != null
        ? `${batName} need ${need} run${need === 1 ? "" : "s"} in ${balls} ball${balls === 1 ? "" : "s"}`
        : `${batName} need ${need} run${need === 1 ? "" : "s"} to win`;
    }
    // Between innings: the side yet to bat and its target
    if (!bat && m.target != null) {
      const next = m.inningsStarted.a ? m.teamBName : m.teamAName;
      return `Innings break · ${next} need ${m.target} to win`;
    }
    if (bat) return `${batName} batting first`;
    return "";
  }
  return "";
}

function matchDestination(m: Match, myUid: string | null): string {
  const isMine = !!myUid && !!m.organizerId && m.organizerId === myUid;
  if (!isMine) return `/(playon-pro)/match/${m.id}`;
  return m.leagueId
    ? `/(playon-pro)/league-manage?id=${m.leagueId}`
    : `/(playon-pro)/manage-match?id=${m.id}`;
}

const MONTHS_SHORT = ["jan","feb","mar","apr","may","jun","jul","aug","sep","oct","nov","dec"];

/** Reads "2026-12-12", "12 Dec 2026" and "12 December 2026" the same way on every phone. */
function parseDate(dateStr: string): Date | null {
  const t = (dateStr || "").trim();
  if (!t) return null;
  let mt = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (mt) return new Date(Number(mt[1]), Number(mt[2]) - 1, Number(mt[3]));
  mt = t.match(/^(\d{1,2})[\s\-\/]+([A-Za-z]{3,})[\s\-\/,]+(\d{4})$/);
  if (mt) {
    const mi = MONTHS_SHORT.indexOf(mt[2].slice(0, 3).toLowerCase());
    if (mi >= 0) return new Date(Number(mt[3]), mi, Number(mt[1]));
  }
  mt = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (mt) return new Date(Number(mt[3]), Number(mt[2]) - 1, Number(mt[1]));
  const d = new Date(t);
  return isNaN(d.getTime()) ? null : d;
}

/** "Today, 05 December" · "Tomorrow, 06 December" · "Sat, 06 December" */
function dateHeading(dateStr: string): string {
  const d = parseDate(dateStr);
  if (!d) return "Date to be announced";
  const now = new Date();
  const tom = new Date(); tom.setDate(now.getDate() + 1);
  const yes = new Date(); yes.setDate(now.getDate() - 1);
  const dayMonth = d.toLocaleDateString("en-IN", { day: "2-digit", month: "long" });
  if (d.toDateString() === now.toDateString()) return `Today, ${dayMonth}`;
  if (d.toDateString() === tom.toDateString()) return `Tomorrow, ${dayMonth}`;
  if (d.toDateString() === yes.toDateString()) return `Yesterday, ${dayMonth}`;
  return `${d.toLocaleDateString("en-IN", { weekday: "short" })}, ${dayMonth}`;
}

/** "Today · 5:00 pm", "Sat, 14 Dec · 5:00 pm", or just the time if there is no date. */
function whenText(dateStr: string, time: string): string {
  const day = dayWord(dateStr);
  return [day, (time || "").trim()].filter(Boolean).join(" \u00B7 ") || "Time to be announced";
}

/** Short day word for the right-hand column of an upcoming card. */
function dayWord(dateStr: string): string {
  const d = parseDate(dateStr);
  if (!d) return "";
  const now = new Date();
  const tom = new Date(); tom.setDate(now.getDate() + 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === tom.toDateString()) return "Tomorrow";
  return `${d.toLocaleDateString("en-IN", { weekday: "short" })}, ${d.getDate()} ${MONTHS_SHORT[d.getMonth()].replace(/^./, (c) => c.toUpperCase())}`;
}

/** Group a list of matches by calendar day, keeping the given order. */
function groupByDate(list: Match[]) {
  const groups: { key: string; heading: string; items: Match[] }[] = [];
  list.forEach((m) => {
    const d = parseDate(m.date);
    const key = d ? d.toDateString() : m.date || "tba";
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, heading: dateHeading(m.date), items: [] };
      groups.push(g);
    }
    g.items.push(m);
  });
  return groups;
}

/** Group a list of matches by league, keeping the given order. */
function groupByLeague(list: Match[]) {
  const groups: { key: string; name: string; logoUrl: string | null; items: Match[] }[] = [];
  list.forEach((m) => {
    const key = m.leagueId || "quick";
    let g = groups.find((x) => x.key === key);
    if (!g) {
      g = { key, name: m.leagueId ? (m.leagueName || "League") : QUICK_LABEL, logoUrl: m.leagueLogoUrl ?? null, items: [] };
      groups.push(g);
    }
    if (!g.logoUrl && m.leagueLogoUrl) g.logoUrl = m.leagueLogoUrl;
    g.items.push(m);
  });
  return groups;
}

// ── Team crest ───────────────────────────────────────────────────────────────
function TeamCrest({
  url, name, iconName, iconColor, size, dim,
}: {
  url?: string | null;
  name: string;
  iconName?: string | null;
  iconColor?: string | null;
  size: number;
  dim?: boolean;
}) {
  if (url) {
    return (
      <Image
        source={{ uri: url }}
        style={{ width: size, height: size, borderRadius: size / 2, opacity: dim ? 0.55 : 1 }}
      />
    );
  }
  return (
    // collapsable={false}: when dim flips, Android must not move the avatar to
    // another parent (that crashes the new architecture while a screen opens).
    <View collapsable={false} style={{ opacity: dim ? 0.55 : 1 }}>
      <TeamAvatar name={name} iconName={iconName} iconColor={iconColor} size={size} />
    </View>
  );
}

// ── One team row inside a card ───────────────────────────────────────────────
// Round crest · name · big score with the overs in brackets: 44/0 (4.1)
function TeamRow({
  name, logoUrl, iconName, iconColor,
  score, overs, batting, muted, state,
}: {
  name: string;
  logoUrl?: string | null;
  iconName?: string | null;
  iconColor?: string | null;
  score: string;
  overs: string;
  batting: boolean;
  muted: boolean;
  // name = upcoming (no score column) · score = has batted · yet = live, not batted yet · none = nothing on the right
  state: "name" | "score" | "yet" | "none";
}) {
  return (
    <View style={c.teamRow}>
      <TeamCrest url={logoUrl} name={name} iconName={iconName} iconColor={iconColor} size={34} dim={muted} />

      <Text
        style={[c.teamName, state === "name" && c.teamNameBig, muted && c.teamNameMuted, batting && c.teamNameBatting]}
        numberOfLines={1}
      >
        {state === "name" ? name : teamLabel(name)}
      </Text>

      {state === "score" && (
        <Text style={c.scoreWrap} numberOfLines={1}>
          <Text style={[c.score, muted && c.scoreMuted, batting && c.scoreBatting]}>{score}</Text>
          {!!overs && <Text style={c.overs}>{`  (${overs})`}</Text>}
        </Text>
      )}
      {state === "yet" && <Text style={c.yetToBat}>Yet to bat</Text>}
    </View>
  );
}

// ── Match card ───────────────────────────────────────────────────────────────
function MatchCard({
  m, onPress, showLeagueName, logos,
}: {
  m: Match;
  onPress: () => void;
  showLeagueName: boolean;
  logos?: Record<string, string>;
}) {
  const crestA = m.teamALogoUrl || (m.teamAId ? logos?.[m.teamAId] : null) || null;
  const crestB = m.teamBLogoUrl || (m.teamBId ? logos?.[m.teamBId] : null) || null;
  const live     = isLive(m);
  const finished = isFinished(m);
  const upcoming = !live && !finished;

  const aBatting = live && m.battingTeam === "A";
  const bBatting = live && m.battingTeam === "B";
  const result   = finished ? resultFor(m) : null;
  const aWon     = finished && m.scoreA > m.scoreB;
  const bWon     = finished && m.scoreB > m.scoreA;

  const context = [
    showLeagueName ? (m.leagueName || QUICK_LABEL) : "",
    m.venue,
  ].filter(Boolean).join(", ");

  const line = statusLine(m);

  const stateFor = (started: boolean): "name" | "score" | "yet" | "none" =>
    upcoming ? "name" : started ? "score" : live ? "yet" : "none";

  const rowA = (
    <TeamRow
      key="A"
      name={m.teamAName}
      logoUrl={crestA}
      iconName={m.teamAIconName}
      iconColor={m.teamAIconColor}
      score={scoreText(m.scoreA, m.wicketsA)}
      overs={m.oversA}
      batting={aBatting}
      muted={(live && !aBatting) || (finished && !aWon)}
      state={stateFor(m.inningsStarted.a)}
    />
  );
  const rowB = (
    <TeamRow
      key="B"
      name={m.teamBName}
      logoUrl={crestB}
      iconName={m.teamBIconName}
      iconColor={m.teamBIconColor}
      score={scoreText(m.scoreB, m.wicketsB)}
      overs={m.oversB}
      batting={bBatting}
      muted={(live && !bBatting) || (finished && !bWon)}
      state={stateFor(m.inningsStarted.b)}
    />
  );
  // The batting side always sits on top; at the change of innings they swap.
  // Between innings, the side that has batted stays on top.
  const bOnTop = live && (m.battingTeam === "B" || (!m.battingTeam && m.inningsStarted.b && !m.inningsStarted.a));

  return (
    <TouchableOpacity style={c.card} activeOpacity={0.85} onPress={onPress}>
      {/* Top line — match and ground on the left, state on the right */}
      <View style={c.topRow}>
        <Text style={c.context} numberOfLines={1}>{context}</Text>

        {live && (
          <View style={c.livePill}>
            <View style={c.liveDot} />
            <Text style={c.livePillTxt}>LIVE</Text>
          </View>
        )}
        {upcoming && (
          <View style={c.timePill}>
            <Text style={c.timePillTxt}>{whenText(m.date, m.startTime)}</Text>
          </View>
        )}
        {finished && (
          <View style={c.donePill}>
            <Text style={c.donePillTxt}>RESULT</Text>
          </View>
        )}
      </View>

      {/* Rows stay in the same order and only the layout flips. Swapping the
          children themselves crashed Android when a live score changed while
          the screen was opening. */}
      <View collapsable={false} style={[c.teams, bOnTop && c.teamsFlip]}>
        {rowA}
        {rowB}
      </View>

      {finished && result && (
        <Text style={[c.resultTxt, { color: result.color }]} numberOfLines={2}>
          {result.who}{result.by ? ` ${result.by}` : ""}
        </Text>
      )}

      {live && !!line && (
        <Text style={c.lineAmber} numberOfLines={2}>{line}</Text>
      )}

      {!!m.streamUrl && (
        <View style={c.watchRow}>
          <View style={c.watchIcon}>
            <Ionicons name="play" size={16} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={c.watchTitle}>Watch Live</Text>
            <Text style={c.watchSub}>Streamed on YouTube</Text>
          </View>
          <TouchableOpacity
            style={c.watchBtn}
            activeOpacity={0.85}
            onPress={() => m.streamUrl && Linking.openURL(m.streamUrl).catch(() => {})}
          >
            <Text style={c.watchBtnTxt}>Watch</Text>
          </TouchableOpacity>
        </View>
      )}
    </TouchableOpacity>
  );
}

// ── League group header (Live tab) ───────────────────────────────────────────
function LeagueGroupHeader({
  name, count, logoUrl, open, onToggle,
}: {
  name: string;
  count?: number;
  logoUrl?: string | null;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <TouchableOpacity style={g.wrap} activeOpacity={0.7} onPress={onToggle}>
      {logoUrl ? (
        <Image source={{ uri: cldThumb(logoUrl, 120) }} style={g.logo} />
      ) : (
        <View style={g.badge}>
          <Ionicons name="trophy" size={15} color={GREEN} />
        </View>
      )}
      <Text style={g.name} numberOfLines={1}>{name}</Text>
      {typeof count === "number" && count > 0 && <Text style={g.count}>{count}</Text>}
      <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color={FAINT} />
    </TouchableOpacity>
  );
}

// ── Date heading ─────────────────────────────────────────────────────────────
function DateHeading({ text }: { text: string }) {
  return <Text style={s.dateHeading}>{text}</Text>;
}

// ── Filter chips ─────────────────────────────────────────────────────────────
function FilterChips({
  chips, active, onPick,
}: {
  chips: { key: string; label: string }[];
  active: string;
  onPick: (key: string) => void;
}) {
  if (chips.length <= 1) return null;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={s.chipRow}
    >
      {chips.map((ch) => {
        const on = ch.key === active;
        return (
          <TouchableOpacity
            key={ch.key}
            style={[s.chip, on && s.chipOn]}
            activeOpacity={0.8}
            onPress={() => onPick(ch.key)}
          >
            <View style={[s.chipDot, on && s.chipDotOn]}>
              <Ionicons name="trophy" size={12} color={on ? "#FFFFFF" : MUTED} />
            </View>
            <Text style={[s.chipTxt, on && s.chipTxtOn]} numberOfLines={1}>{ch.label}</Text>
          </TouchableOpacity>
        );
      })}
    </ScrollView>
  );
}

// ── Empty block ──────────────────────────────────────────────────────────────
function Empty({ icon, title, sub }: { icon: any; title: string; sub?: string }) {
  return (
    <View style={s.empty}>
      <View style={s.emptyIcon}>
        <Ionicons name={icon} size={24} color={FAINT} />
      </View>
      <Text style={s.emptyTitle}>{title}</Text>
      {!!sub && <Text style={s.emptySub}>{sub}</Text>}
    </View>
  );
}

// ── Search overlay ───────────────────────────────────────────────────────────
function SearchOverlay({
  visible, onClose, all, router, myUid,
}: {
  visible: boolean;
  onClose: () => void;
  all: Match[];
  router: ReturnType<typeof useRouter>;
  myUid: string | null;
}) {
  const [q, setQ] = useState("");
  const inputRef = useRef<TextInput>(null);

  useEffect(() => {
    if (visible) {
      setQ("");
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [visible]);

  const results = useMemo(() => {
    const t = q.toLowerCase().trim();
    if (!t) return [];
    return all.filter(
      (m) =>
        m.teamAName.toLowerCase().includes(t) ||
        m.teamBName.toLowerCase().includes(t) ||
        m.leagueName.toLowerCase().includes(t) ||
        m.sport.toLowerCase().includes(t)
    );
  }, [q, all]);

  if (!visible) return null;

  return (
    <View style={so.wrap}>
      <View style={so.header}>
        <TouchableOpacity onPress={onClose} style={so.back} hitSlop={8}>
          <Ionicons name="arrow-back" size={20} color={INK} />
        </TouchableOpacity>
        <View style={so.input}>
          <Ionicons name="search-outline" size={17} color={MUTED} />
          <TextInput
            ref={inputRef}
            value={q}
            onChangeText={setQ}
            placeholder="Teams, leagues, sports"
            placeholderTextColor={FAINT}
            style={so.field}
            returnKeyType="search"
          />
          {!!q && (
            <TouchableOpacity onPress={() => setQ("")} hitSlop={8}>
              <Ionicons name="close-circle" size={17} color={FAINT} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 12, paddingTop: 12 }}>
        {!q.trim() && <Text style={so.hint}>Search by team, league or sport</Text>}
        {!!q.trim() && results.length === 0 && <Text style={so.hint}>No matches found</Text>}
        {results.map((m) => (
          <MatchCard
            key={m.id}
            m={m}
            showLeagueName
            onPress={() => { onClose(); router.push(matchDestination(m, myUid) as any); }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

// =============================================================================
// SCREEN
// =============================================================================
export default function LeagueHome() {
  const router = useRouter();
  const myUid = auth.currentUser?.uid || null;

  const [tab, setTab] = useState<TabKey>("live");
  const { width } = useWindowDimensions();
  const pagerRef = useRef<any>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const [tabLayouts, setTabLayouts] = useState<{ x: number; w: number }[]>([]);

  // Vertical scroll drives the top row out of the way; search + tabs stay.
  const scrollY = useRef(new Animated.Value(0)).current;
  // Some Androids report 0 here while still drawing under the status bar,
  // so never let the strip collapse to nothing.
  const STATUS_H = Platform.OS === "android" ? Math.max(StatusBar.currentHeight ?? 0, 24) : 0;
  const [topRowH, setTopRowH] = useState(0);
  const [topBlockH, setTopBlockH] = useState(0);
  const onPageScroll = Animated.event(
    [{ nativeEvent: { contentOffset: { y: scrollY } } }],
    { useNativeDriver: true },
  );
  const topShift = scrollY.interpolate({
    inputRange: [0, Math.max(topRowH, 1)],
    outputRange: [0, -Math.max(topRowH, 1)],
    extrapolate: "clamp",
  });

  const [live, setLive]         = useState<Match[]>([]);
  const [upcoming, setUpcoming] = useState<Match[]>([]);
  const [finished, setFinished] = useState<Match[]>([]);
  const [leagues, setLeagues]   = useState<League[]>([]);
  const [teamLogos, setTeamLogos] = useState<Record<string, string>>({});
  const [myTeamIds, setMyTeamIds]     = useState<string[]>([]);
  const [myLeagueIds, setMyLeagueIds] = useState<string[]>([]);

  const [loading, setLoading]       = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [hostOpen, setHostOpen] = useState(false);

  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>({});
  const [upChip, setUpChip]   = useState("all");
  const [finChip, setFinChip] = useState("all");

  // ── Live subscriptions — scores update on their own ───────────────────────
  useEffect(() => {
    const col = collection(db, "leagueMatches");
    let done = 0;
    const settle = () => { done += 1; if (done >= 3) setLoading(false); };

    const subs = [
      onSnapshot(
        query(col, where("status", "==", "live"), limit(30)),
        (snap) => { setLive(snap.docs.map(toMatch)); settle(); },
        (e) => { console.error("live sub", e); settle(); }
      ),
      onSnapshot(
        query(col, where("status", "==", "scheduled"), limit(40)),
        (snap) => {
          const list = snap.docs.map(toMatch).sort((a, b) =>
            `${a.date}${a.startTime}`.localeCompare(`${b.date}${b.startTime}`)
          );
          setUpcoming(list); settle();
        },
        (e) => { console.error("upcoming sub", e); settle(); }
      ),
      onSnapshot(
        query(col, where("status", "in", ["finished", "completed"]), limit(40)),
        (snap) => {
          const list = snap.docs.map(toMatch).sort((a, b) =>
            `${b.date}${b.startTime}`.localeCompare(`${a.date}${a.startTime}`)
          );
          setFinished(list); settle();
        },
        (e) => { console.error("finished sub", e); settle(); }
      ),
    ];

    return () => subs.forEach((u) => u());
  }, []);

  // ── Leagues list + the teams this player belongs to ───────────────────────
  // My profile ids: my own, plus placeholders from before I signed up.
  const [myIds, setMyIds] = useState<string[]>([]);
  useEffect(() => {
    if (!myUid) { setMyIds([]); return; }
    getDoc(doc(db, "playerProfiles", myUid))
      .then((p) => {
        const merged = p.exists() && Array.isArray((p.data() as any).mergedProfileIds) ? (p.data() as any).mergedProfileIds : [];
        setMyIds([myUid, ...merged]);
      })
      .catch(() => setMyIds([myUid]));
  }, [myUid]);

  // Unread notifications — drives the red dot on the bell.
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    try { setUnread(getNotifications().filter((n: any) => !n.read).length); } catch {}
    const unsub = subscribeToNotifications((list: any[]) =>
      setUnread(list.filter((n) => !n.read).length)
    );
    return unsub;
  }, []);

  const loadSideData = useCallback(async () => {
    try {
      const lSnap = await getDocs(query(collection(db, "leagues"), limit(12)));
      setLeagues(
        lSnap.docs.map((d) => {
          const l = d.data();
          return {
            id: d.id,
            name: l.name || "League",
            logoUrl: l.logoUrl ?? null,
            sport: l.sport || "",
            format: l.format || "",
            city: l.city || "",
            status: l.status || "registration_open",
            teamCount: Number(l.teamCount || 0),
            maxTeams: Number(l.maxTeams || 0),
          };
        })
      );
      // Team crests live on leagueTeams. Fixtures made before a logo was added
      // have no copy on the match doc, so look them up and use them as backup.
      const ids = lSnap.docs.map((d) => d.id).slice(0, 10);
      if (ids.length) {
        const tSnapAll = await getDocs(
          query(collection(db, "leagueTeams"), where("leagueId", "in", ids))
        );
        const map: Record<string, string> = {};
        tSnapAll.docs.forEach((d) => {
          const url = (d.data() as any)?.logoUrl;
          if (url) map[d.id] = url;
        });
        setTeamLogos(map);
      }
    } catch (e) {
      console.error("leagues load", e);
    }

    if (!myUid) return;
    try {
      const tSnap = await getDocs(
        query(collection(db, "leagueTeams"), where("playerUids", "array-contains", myUid))
      );
      setMyTeamIds(tSnap.docs.map((d) => d.id));
      setMyLeagueIds(
        Array.from(new Set(tSnap.docs.map((d) => d.data().leagueId).filter(Boolean)))
      );
    } catch (e) {
      console.error("my teams load", e);
    }
  }, [myUid]);

  useEffect(() => { loadSideData(); }, [loadSideData]);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadSideData();
    setRefreshing(false);
  };

  const open = (m: Match) => router.push(matchDestination(m, myUid) as any);

  // ── Derived ───────────────────────────────────────────────────────────────
  const all = useMemo(() => [...live, ...upcoming, ...finished], [live, upcoming, finished]);

  const mine = useMemo(() => {
    if (!myUid) return [];
    return all.filter(
      (m) =>
        (m.organizerId && m.organizerId === myUid) ||
        (m.teamAId && myTeamIds.includes(m.teamAId)) ||
        (m.teamBId && myTeamIds.includes(m.teamBId)) ||
        (m.leagueId && myLeagueIds.includes(m.leagueId)) ||
        m.playerUids.some((id) => myIds.includes(id))
    );
  }, [all, myUid, myTeamIds, myLeagueIds, myIds]);

  const chipsFor = (list: Match[]) => {
    const seen = new Map<string, string>();
    list.forEach((m) => {
      if (m.leagueId && m.leagueName) seen.set(m.leagueId, m.leagueName);
    });
    return [{ key: "all", label: "All" }, ...Array.from(seen, ([key, label]) => ({ key, label }))];
  };

  const upChips  = useMemo(() => chipsFor(upcoming), [upcoming]);
  const finChips = useMemo(() => chipsFor(finished), [finished]);

  const upList  = useMemo(
    () => (upChip === "all" ? upcoming : upcoming.filter((m) => m.leagueId === upChip)),
    [upcoming, upChip]
  );
  const finList = useMemo(
    () => (finChip === "all" ? finished : finished.filter((m) => m.leagueId === finChip)),
    [finished, finChip]
  );

  // league id → logo, so the heading can show it even if the match doc has none
  const leagueLogos = useMemo(() => {
    const map: Record<string, string> = {};
    leagues.forEach((l) => { if (l.logoUrl) map[l.id] = l.logoUrl; });
    return map;
  }, [leagues]);

  const liveGroups = useMemo(() => groupByLeague(live), [live]);
  // Same league heading on the other tabs — CREX groups by series, we group by league.
  const mineGroups = useMemo(() => groupByLeague(mine), [mine]);
  const upGroups   = useMemo(() => groupByLeague(upList), [upList]);
  const finGroups  = useMemo(() => groupByLeague(finList), [finList]);

  const TABS: { key: TabKey; label: string; count?: number }[] = [
    { key: "live",     label: "Live", count: live.length },
    { key: "foryou",   label: "For you" },
    // The old floating "Fixtures" pill only opened this tab and covered the bottom card.
    { key: "upcoming", label: "Upcoming" },
    { key: "finished", label: "Finished" },
  ];

  // ── Swipe pager ───────────────────────────────────────────────────────────
  // Tab bar and horizontal swipe drive the same index.
  const tabIndex = TAB_KEYS.indexOf(tab);

  // Animated.ScrollView exposes scrollTo directly on new RN, via getNode() on old.
  const scrollToIndex = (i: number, animated: boolean) => {
    const node: any = pagerRef.current;
    const scroller = node?.scrollTo ? node : node?.getNode?.();
    scroller?.scrollTo({ x: i * width, y: 0, animated });
  };

  const goTab = (key: TabKey) => {
    setTab(key);
    scrollToIndex(TAB_KEYS.indexOf(key), true);
  };

  // Kept in refs so the Animated.event below is created once and never
  // re-attached — re-attaching mid-gesture is what made the bar stutter.
  const tabRef = useRef<TabKey>(tab);
  tabRef.current = tab;
  const widthRef = useRef(width);
  widthRef.current = width;

  const settleTo = (x: number) => {
    const w = widthRef.current;
    if (!w) return;
    const i = Math.max(0, Math.min(TAB_KEYS.length - 1, Math.round(x / w)));
    const key = TAB_KEYS[i];
    if (key && key !== tabRef.current) setTab(key);
  };

  // scrollX drives the underline natively; the listener only flips the label
  // weight once the swipe crosses halfway.
  const onPagerScroll = useRef(
    Animated.event([{ nativeEvent: { contentOffset: { x: scrollX } } }], {
      useNativeDriver: true,
      listener: (e: NativeSyntheticEvent<NativeScrollEvent>) =>
        settleTo(e.nativeEvent.contentOffset.x),
    })
  ).current;

  const onPagerSettle = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    settleTo(e.nativeEvent.contentOffset.x);

  const measured = width > 0 && TAB_KEYS.every((_, i) => !!tabLayouts[i]);
  const underline = measured
    ? {
        translateX: scrollX.interpolate({
          inputRange: TAB_KEYS.map((_, i) => i * width),
          outputRange: TAB_KEYS.map((_, i) => tabLayouts[i].x + tabLayouts[i].w / 2 - UNDERLINE_BASE / 2),
          extrapolate: "clamp" as const,
        }),
        scaleX: scrollX.interpolate({
          inputRange: TAB_KEYS.map((_, i) => i * width),
          outputRange: TAB_KEYS.map((_, i) => tabLayouts[i].w / UNDERLINE_BASE),
          extrapolate: "clamp" as const,
        }),
      }
    : null;

  // Keep the page aligned if the window resizes (rotation, split screen).
  useEffect(() => {
    scrollToIndex(tabIndex, false);
  }, [width]);

  if (loading) {
    return (
      <SafeAreaView style={s.root}>
        <StatusBar barStyle="dark-content" backgroundColor="#FFFFFF" />
        <View style={s.center}><ActivityIndicator color={GREEN} size="large" /></View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={HEAD_BG} />

      <HostSheet
        visible={hostOpen}
        onClose={() => setHostOpen(false)}
        onPick={(where) => {
          setHostOpen(false);
          router.push(where as any);
        }}
      />

      <SearchOverlay
        visible={searchOpen}
        onClose={() => setSearchOpen(false)}
        all={all}
        router={router}
        myUid={myUid}
      />

      {/* ── HEADER ───────────────────────────────────────────────────────── */}
      {/* Opaque strip over the status bar — the row slides away behind it. */}
      <View style={[s.statusPad, { height: STATUS_H }]} />

      <Animated.View
        // The header stays put: sliding it away left the PlayOn name and Host button stuck off-screen.
        style={[s.topBlock, { top: STATUS_H }]}
        onLayout={(e) => setTopBlockH(e.nativeEvent.layout.height)}
      >
      <View style={s.header} onLayout={(e) => setTopRowH(e.nativeEvent.layout.height)}>
        {/* Logo + name on the left — says you are on the league side, not bookings */}
        <Image
          source={require("../../assets/images/playon-icon-v17.png")}
          style={s.logoMark}
          resizeMode="contain"
        />
        <Text style={s.wordmark} numberOfLines={1}>PlayOn Scorer</Text>

        {/* Host — the one place a new organiser can find it */}
        <TouchableOpacity
          style={s.hostTopBtn}
          activeOpacity={0.85}
          onPress={() => setHostOpen(true)}
        >
          <Ionicons name="add" size={17} color="#FFFFFF" />
          <Text style={s.hostTopBtnTxt}>Host</Text>
        </TouchableOpacity>

        {/* Notifications — profile already lives in the bottom bar */}
        <TouchableOpacity
          style={s.bellBtn}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={unread ? `Notifications, ${unread} new` : "Notifications"}
          onPress={() => router.push("/notification/user-notification" as any)}
        >
          <Ionicons name="notifications-outline" size={21} color="#FFFFFF" />
          {unread > 0 && <View style={s.bellDot} />}
        </TouchableOpacity>
      </View>

      {/* ── SEARCH — own row, full width ─────────────────────────────────── */}
      <View style={s.searchRow}>
        <TouchableOpacity style={s.searchPill} activeOpacity={0.8} onPress={() => setSearchOpen(true)}>
          <Ionicons name="search-outline" size={18} color={HEAD_FAINT} />
          <Text style={s.searchTxt}>Search leagues, teams, players</Text>
        </TouchableOpacity>
      </View>

      {/* ── TABS ─────────────────────────────────────────────────────────── */}
      <View style={s.tabs}>
        {TABS.map((t, i) => {
          const on = t.key === tab;
          return (
            <TouchableOpacity
              key={t.key}
              style={s.tab}
              activeOpacity={0.8}
              onPress={() => goTab(t.key)}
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
              <Text style={[s.tabTxt, on && s.tabTxtOn]}>
                {t.label}{t.count ? ` (${t.count})` : ""}
              </Text>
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
      </View>
      </Animated.View>

      {/* ── CONTENT — tab bar और swipe, दोनों एक ही index चलाते हैं ──────── */}
      <Animated.ScrollView
        ref={pagerRef}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={onPagerScroll}
        onMomentumScrollEnd={onPagerSettle}
        keyboardShouldPersistTaps="handled"
        style={{ flex: 1 }}
      >
        {/* ══ LIVE ══ */}
        <View style={{ width }}>
          <Animated.ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[s.page, { paddingTop: STATUS_H + topBlockH }]}
            onScroll={onPageScroll}
            scrollEventThrottle={16}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={MUTED}
                progressViewOffset={STATUS_H + topBlockH}
              />
            }
          >
            {live.length === 0 ? (
              <Text style={s.noLive}>No match is live right now. Scores show here as soon as one starts.</Text>
            ) : (
              liveGroups.map((grp) => {
                const open_ = !closedGroups[grp.key];
                return (
                  <View key={grp.key}>
                    <LeagueGroupHeader
                      name={grp.name}
                      count={grp.items.length}
                      logoUrl={grp.logoUrl || leagueLogos[grp.key] || null}
                      open={open_}
                      onToggle={() => setClosedGroups((p) => ({ ...p, [grp.key]: !p[grp.key] }))}
                    />
                    {open_ && (
                      <View style={s.list}>
                        {grp.items.map((m) => (
                          <MatchCard key={m.id} m={m} showLeagueName={false} logos={teamLogos} onPress={() => open(m)} />
                        ))}
                      </View>
                    )}
                  </View>
                );
              })
            )}

            {/* Leagues directory */}
            {leagues.length > 0 && (
              <>
                <View style={s.sectionHead}>
                  <Text style={s.sectionTitle}>Leagues</Text>
                  <Text style={s.sectionCount}>{leagues.length}</Text>
                </View>
                <View style={s.leagueCard}>
                  {leagues.map((l, i) => (
                    <TouchableOpacity
                      key={l.id}
                      style={[s.leagueRow, i < leagues.length - 1 && s.leagueRowLine]}
                      activeOpacity={0.8}
                      onPress={() => router.push(`/(playon-pro)/league-card/${l.id}` as any)}
                    >
                      {l.logoUrl ? (
                        <Image source={{ uri: cldThumb(l.logoUrl, 120) }} style={s.leagueLogo} />
                      ) : (
                        <View style={s.leagueBadge}>
                          <Ionicons name="trophy" size={16} color={GREEN} />
                        </View>
                      )}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={s.leagueName} numberOfLines={1}>{l.name}</Text>
                        <Text style={s.leagueMeta} numberOfLines={1}>
                          {[l.city, l.format ? formatLabel(l.format) : l.sport,
                            l.teamCount ? `${l.teamCount}${l.maxTeams ? `/${l.maxTeams}` : ""} teams` : ""]
                            .filter(Boolean).join(" · ")}
                        </Text>
                      </View>
                      {l.status === "ongoing" ? (
                        // "Ongoing", not "LIVE": a league can be running with no match live right now.
                        <View style={s.tagOngoing}><Text style={s.tagOngoingTxt}>ONGOING</Text></View>
                      ) : l.status === "registration_open" ? (
                        <View style={s.tagOpen}><Text style={s.tagOpenTxt}>OPEN</Text></View>
                      ) : (
                        <Ionicons name="chevron-forward" size={18} color={FAINT} />
                      )}
                    </TouchableOpacity>
                  ))}
                </View>
              </>
            )}

          </Animated.ScrollView>
        </View>

        {/* ══ FOR YOU ══ */}
        <View style={{ width }}>
          <Animated.ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[s.page, { paddingTop: STATUS_H + topBlockH }]}
            onScroll={onPageScroll}
            scrollEventThrottle={16}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={MUTED}
                progressViewOffset={STATUS_H + topBlockH}
              />
            }
          >
            {mine.length === 0 ? (
              <Empty
                icon="person-outline"
                title="Abhi yahan kuch nahi"
                sub="Jab koi league owner aapko apni team me jodega, aapke match yahan aayenge."
              />
            ) : (
              mineGroups.map((grp) => {
                const gkey  = `you:${grp.key}`;
                const open_ = !closedGroups[gkey];
                return (
                  <View key={gkey}>
                    <LeagueGroupHeader
                      name={grp.name}
                      count={grp.items.length}
                      logoUrl={grp.logoUrl || leagueLogos[grp.key] || null}
                      open={open_}
                      onToggle={() => setClosedGroups((p) => ({ ...p, [gkey]: !p[gkey] }))}
                    />
                    {open_ && (
                      <View style={s.list}>
                        {grp.items.map((m) => (
                          <MatchCard key={m.id} m={m} showLeagueName={false} logos={teamLogos} onPress={() => open(m)} />
                        ))}
                      </View>
                    )}
                  </View>
                );
              })
            )}
          </Animated.ScrollView>
        </View>

        {/* ══ UPCOMING ══ */}
        <View style={{ width }}>
          <Animated.ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[s.page, { paddingTop: STATUS_H + topBlockH }]}
            onScroll={onPageScroll}
            scrollEventThrottle={16}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={MUTED}
                progressViewOffset={STATUS_H + topBlockH}
              />
            }
          >
            <FilterChips chips={upChips} active={upChip} onPick={setUpChip} />
            {upList.length === 0 ? (
              <Empty icon="calendar-outline" title="Nothing scheduled yet" />
            ) : (
              upGroups.map((grp) => {
                const gkey  = `up:${grp.key}`;
                const open_ = !closedGroups[gkey];
                return (
                  <View key={gkey}>
                    <LeagueGroupHeader
                      name={grp.name}
                      count={grp.items.length}
                      logoUrl={grp.logoUrl || leagueLogos[grp.key] || null}
                      open={open_}
                      onToggle={() => setClosedGroups((p) => ({ ...p, [gkey]: !p[gkey] }))}
                    />
                    {open_ && groupByDate(grp.items).map((d) => (
                      <View key={d.key}>
                        <DateHeading text={d.heading} />
                        <View style={s.list}>
                          {d.items.map((m) => (
                            <MatchCard key={m.id} m={m} showLeagueName={false} logos={teamLogos} onPress={() => open(m)} />
                          ))}
                        </View>
                      </View>
                    ))}
                  </View>
                );
              })
            )}
          </Animated.ScrollView>
        </View>

        {/* ══ FINISHED ══ */}
        <View style={{ width }}>
          <Animated.ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[s.page, { paddingTop: STATUS_H + topBlockH }]}
            onScroll={onPageScroll}
            scrollEventThrottle={16}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={MUTED}
                progressViewOffset={STATUS_H + topBlockH}
              />
            }
          >
            <FilterChips chips={finChips} active={finChip} onPick={setFinChip} />
            {finList.length === 0 ? (
              <Empty icon="checkmark-circle-outline" title="No results yet" />
            ) : (
              finGroups.map((grp) => {
                const gkey  = `fin:${grp.key}`;
                const open_ = !closedGroups[gkey];
                return (
                  <View key={gkey}>
                    <LeagueGroupHeader
                      name={grp.name}
                      count={grp.items.length}
                      logoUrl={grp.logoUrl || leagueLogos[grp.key] || null}
                      open={open_}
                      onToggle={() => setClosedGroups((p) => ({ ...p, [gkey]: !p[gkey] }))}
                    />
                    {open_ && groupByDate(grp.items).map((d) => (
                      <View key={d.key}>
                        <DateHeading text={d.heading} />
                        <View style={s.list}>
                          {d.items.map((m) => (
                            <MatchCard key={m.id} m={m} showLeagueName={false} logos={teamLogos} onPress={() => open(m)} />
                          ))}
                        </View>
                      </View>
                    ))}
                  </View>
                );
              })
            )}
          </Animated.ScrollView>
        </View>
      </Animated.ScrollView>

      {/* Sponsor / ad slot goes here once we decide the placement. */}
    </SafeAreaView>
  );
}

// ── Screen styles ────────────────────────────────────────────────────────────
// ── HostSheet — two choices, nothing else ─────────────────────────
// Host used to drop people straight into the whole Create-league form. Two
// plain options first, then the form, so nobody meets every field at once.
function HostSheet({
  visible, onClose, onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (where: string) => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={hs.backdrop} onPress={onClose} />
      <View style={hs.sheet}>
        <View style={hs.grip} />
        <Text style={hs.title}>What do you want to host?</Text>

        <TouchableOpacity
          style={hs.row}
          activeOpacity={0.85}
          onPress={() => onPick("/(playon-pro)/create-league")}
        >
          <View style={hs.icon}>
            <Ionicons name="trophy" size={20} color={GREEN_DARK} />
          </View>
          <View style={hs.rowTxt}>
            <Text style={hs.rowTitle}>Host my own league</Text>
            <Text style={hs.rowSub}>Teams, fixtures, points table — poora tournament.</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={FAINT} />
        </TouchableOpacity>

        <TouchableOpacity
          style={hs.row}
          activeOpacity={0.85}
          onPress={() => onPick("/(playon-pro)/host-match")}
        >
          <View style={hs.icon}>
            <Ionicons name="flash" size={20} color={GREEN_DARK} />
          </View>
          <View style={hs.rowTxt}>
            <Text style={hs.rowTitle}>Start a match</Text>
            <Text style={hs.rowSub}>Do team, live score, turant winner. League ki zaroorat nahi.</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={FAINT} />
        </TouchableOpacity>

        <TouchableOpacity style={hs.cancel} activeOpacity={0.8} onPress={onClose}>
          <Text style={hs.cancelTxt}>Cancel</Text>
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const hs = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(16,20,24,0.55)" },
  sheet: {
    backgroundColor: CARD,
    borderTopLeftRadius: 22, borderTopRightRadius: 22,
    paddingHorizontal: 14, paddingTop: 10, paddingBottom: 26,
  },
  grip: {
    width: 40, height: 4, borderRadius: 2, backgroundColor: BORDER,
    alignSelf: "center", marginBottom: 14,
  },
  title: {
    fontSize: 17, fontWeight: "800", color: INK,
    paddingHorizontal: 4, marginBottom: 12,
  },
  row: {
    flexDirection: "row", alignItems: "center", gap: 12,
    backgroundColor: FILL, borderRadius: 14,
    borderWidth: 1, borderColor: LINE,
    padding: 14, marginBottom: 10,
  },
  icon: {
    width: 42, height: 42, borderRadius: 21, backgroundColor: GREEN_TINT,
    alignItems: "center", justifyContent: "center", flexShrink: 0,
  },
  rowTxt:   { flex: 1, minWidth: 0 },
  rowTitle: { fontSize: 15.5, fontWeight: "700", color: INK },
  rowSub:   { fontSize: 12.5, color: MUTED, marginTop: 3, lineHeight: 17 },
  cancel:   { alignItems: "center", paddingVertical: 13, marginTop: 2 },
  cancelTxt:{ fontSize: 15, fontWeight: "600", color: MUTED },
});

const s = StyleSheet.create({
  root:   { flex: 1, backgroundColor: PAGE_BG },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },

  header: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingHorizontal: 14,
    paddingTop: Platform.OS === "android" ? 10 : 8,
    paddingBottom: 12,
    backgroundColor: HEAD_BG,
  },
  logoWrap: { flexDirection: "row", alignItems: "center", gap: 6, flex: 1, minWidth: 0 },
  logoMark: { width: 38, height: 38, borderRadius: 9 },
  wordmark: {
    flex: 1, minWidth: 0,
    fontSize: 19, fontWeight: "800", color: "#FFFFFF", letterSpacing: -0.4,
  },

  hostTopBtn: {
    flexDirection: "row", alignItems: "center", gap: 3,
    height: 36, borderRadius: 18, backgroundColor: GREEN,
    paddingLeft: 9, paddingRight: 13, flexShrink: 0,
  },
  hostTopBtnTxt: { fontSize: 14, fontWeight: "700", color: "#FFFFFF" },

  bellBtn: {
    width: 38, height: 38, borderRadius: 19, flexShrink: 0,
    backgroundColor: "rgba(255,255,255,0.10)",
    alignItems: "center", justifyContent: "center",
  },
  bellDot: {
    position: "absolute", top: 8, right: 9,
    width: 9, height: 9, borderRadius: 4.5,
    backgroundColor: LIVE, borderWidth: 1.5, borderColor: HEAD_BG,
  },

  statusPad: {
    position: "absolute", top: 0, left: 0, right: 0, zIndex: 11,
    backgroundColor: HEAD_BG,
  },
  topBlock: {
    position: "absolute", left: 0, right: 0, zIndex: 10,
    backgroundColor: HEAD_BG,
  },
  searchRow: {
    backgroundColor: HEAD_BG, paddingHorizontal: 14, paddingBottom: 6,
  },
  searchPill: {
    flexDirection: "row", alignItems: "center", gap: 8,
    height: 40, borderRadius: 20,
    borderWidth: 1, borderColor: "rgba(255,255,255,0.16)",
    backgroundColor: "rgba(255,255,255,0.08)",
    paddingHorizontal: 14,
  },
  searchTxt: { fontSize: 14, fontWeight: "500", color: HEAD_FAINT },

  tabs: {
    flexDirection: "row", backgroundColor: HEAD_BG,
    borderBottomWidth: 2, borderBottomColor: HEAD_LINE,
    paddingHorizontal: 8,
  },
  tab:   { paddingHorizontal: 12, paddingTop: 9, paddingBottom: 12 },
  underline: {
    position: "absolute", left: 0, bottom: 0,
    width: UNDERLINE_BASE, height: 3, backgroundColor: HEAD_LINE,
  },
  tabTxt:   { fontSize: 15, fontWeight: "500", color: HEAD_FAINT },
  tabTxtOn: { fontWeight: "800", color: "#FFFFFF" },

  chipRow: { paddingHorizontal: 12, paddingTop: 14, paddingBottom: 2, gap: 10 },
  chip: {
    flexDirection: "row", alignItems: "center", gap: 8,
    borderWidth: 1, borderColor: BORDER, borderRadius: 15,
    backgroundColor: CARD, paddingLeft: 8, paddingRight: 14, paddingVertical: 7,
    maxWidth: 220,
  },
  chipOn:  { borderColor: GREEN, backgroundColor: GREEN_TINT },
  chipDot: {
    width: 26, height: 26, borderRadius: 13, backgroundColor: FILL,
    alignItems: "center", justifyContent: "center",
  },
  chipDotOn: { backgroundColor: GREEN },
  chipTxt:   { fontSize: 14.5, fontWeight: "600", color: INK, flexShrink: 1 },
  chipTxtOn: { color: GREEN_DARK },

  dateHeading: {
    fontSize: 17, fontWeight: "700", color: INK,
    paddingHorizontal: 16, paddingTop: 18, paddingBottom: 12,
  },

  page: { paddingBottom: 24 },
  list: { paddingHorizontal: 12, gap: 10 },

  sectionHead: {
    flexDirection: "row", alignItems: "center", gap: 8,
    paddingHorizontal: 16, paddingTop: 14, paddingBottom: 8,
  },
  sectionTitle: { fontSize: 16, fontWeight: "700", color: INK, flex: 1 },
  sectionCount: { fontSize: 13, fontWeight: "600", color: FAINT },

  leagueCard: {
    backgroundColor: CARD, borderRadius: 18, marginHorizontal: 12, overflow: "hidden",
  },
  leagueRow: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 14, paddingVertical: 13,
  },
  leagueRowLine: { borderBottomWidth: 1, borderBottomColor: LINE },
  leagueBadge: {
    width: 40, height: 40, borderRadius: 20, backgroundColor: GREEN_TINT,
    alignItems: "center", justifyContent: "center",
  },
  leagueName: { fontSize: 14.5, fontWeight: "700", color: INK },
  leagueMeta: { fontSize: 12, color: MUTED, marginTop: 2 },
  tagLive:    { backgroundColor: LIVE, borderRadius: 4, paddingHorizontal: 7, paddingVertical: 3 },
  tagLiveTxt: { fontSize: 9, fontWeight: "800", color: "#FFFFFF", letterSpacing: 0.8 },
  tagOngoing:    { backgroundColor: FILL, borderWidth: 1, borderColor: BORDER, borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2 },
  tagOngoingTxt: { fontSize: 9, fontWeight: "800", color: SECONDARY, letterSpacing: 0.8 },
  leagueLogo: { width: 40, height: 40, borderRadius: 20, backgroundColor: FILL, borderWidth: 1, borderColor: LINE },
  noLive: { fontSize: 13, color: MUTED, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 2, lineHeight: 18 },
  tagOpen:    { backgroundColor: GREEN_TINT, borderWidth: 1, borderColor: "#CBE8D7", borderRadius: 4, paddingHorizontal: 7, paddingVertical: 2 },
  tagOpenTxt: { fontSize: 9, fontWeight: "800", color: GREEN_DARK, letterSpacing: 0.8 },


  empty: { alignItems: "center", paddingTop: 32, paddingHorizontal: 40, gap: 9 },
  emptyIcon: {
    width: 56, height: 56, borderRadius: 28, backgroundColor: "#E9EBEE",
    alignItems: "center", justifyContent: "center", marginBottom: 2,
  },
  emptyTitle: { fontSize: 15.5, fontWeight: "700", color: INK, textAlign: "center" },
  emptySub:   { fontSize: 13, color: MUTED, textAlign: "center", lineHeight: 19 },

  fab: {
    position: "absolute", right: 14, bottom: 22,
    flexDirection: "row", alignItems: "center", gap: 8,
    backgroundColor: CARD, borderWidth: 1, borderColor: "#E1E4E8",
    borderRadius: 24, paddingHorizontal: 16, paddingVertical: 11,
    shadowColor: "#15171C", shadowOpacity: 0.14, shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 }, elevation: 4,
  },
  fabCount: {
    minWidth: 22, height: 22, borderRadius: 6, backgroundColor: GREEN,
    alignItems: "center", justifyContent: "center", paddingHorizontal: 5,
  },
  fabCountTxt: { fontSize: 10.5, fontWeight: "800", color: "#FFFFFF" },
  fabTxt: { fontSize: 15, fontWeight: "600", color: INK },
});

// ── League group header styles ───────────────────────────────────────────────
const g = StyleSheet.create({
  wrap: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8,
  },
  badge: {
    width: 32, height: 32, borderRadius: 16, backgroundColor: GREEN_TINT,
    alignItems: "center", justifyContent: "center",
  },
  logo: {
    width: 32, height: 32, borderRadius: 16, backgroundColor: FILL,
    borderWidth: 1, borderColor: LINE,
  },
  name:  { flex: 1, minWidth: 0, fontSize: 15.5, fontWeight: "800", color: INK, letterSpacing: -0.2 },
  count: {
    fontSize: 11, fontWeight: "800", color: SECONDARY, overflow: "hidden",
    backgroundColor: FILL, borderRadius: 10,
    paddingHorizontal: 8, paddingVertical: 3,
  },
});

// ── Card styles ──────────────────────────────────────────────────────────────
const c = StyleSheet.create({
  card: {
    backgroundColor: CARD, borderRadius: 16,
    paddingHorizontal: 14, paddingTop: 12, paddingBottom: 13,
    borderWidth: 1, borderColor: LINE,
  },

  topRow:  { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 12 },
  context: { flex: 1, minWidth: 0, fontSize: 12, color: MUTED },

  livePill: {
    flexDirection: "row", alignItems: "center", gap: 5,
    backgroundColor: "#FDECEE", borderRadius: 11,
    paddingHorizontal: 8, paddingVertical: 4,
  },
  liveDot:     { width: 6, height: 6, borderRadius: 3, backgroundColor: LIVE },
  livePillTxt: { fontSize: 10, fontWeight: "800", color: LIVE, letterSpacing: 0.6 },

  timePill:    { backgroundColor: FILL, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 4 },
  timePillTxt: { fontSize: 11.5, fontWeight: "700", color: SECONDARY },

  donePill:    { backgroundColor: FILL, borderRadius: 11, paddingHorizontal: 9, paddingVertical: 4 },
  donePillTxt: { fontSize: 10, fontWeight: "800", color: FAINT, letterSpacing: 0.6 },

  teams:    { gap: 12 },
  teamsFlip: { flexDirection: "column-reverse" },
  teamRow:  { flexDirection: "row", alignItems: "center", gap: 10 },
  teamName: { flex: 1, minWidth: 0, fontSize: 14.5, fontWeight: "600", color: SECONDARY },
  teamNameBig:     { fontSize: 15.5, color: INK },
  teamNameBatting: { fontWeight: "700", color: INK },
  teamNameMuted:   { color: MUTED },

  // On strike. A dot cannot be mistaken for punctuation the way a small
  // ball glyph beside the score could.
  strikeDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: AMBER },

  scoreWrap:    { flexShrink: 0, textAlign: "right" },
  score:        { fontSize: 18, fontWeight: "800", color: INK },
  scoreBatting: { color: GREEN_DARK },
  scoreMuted:   { fontWeight: "700", color: MUTED },
  overs:        { fontSize: 12.5, fontWeight: "500", color: FAINT },
  oversMuted:   { color: FAINT },
  yetToBat:     { fontSize: 12.5, color: FAINT },

  resultTxt: { fontSize: 13.5, fontWeight: "700", marginTop: 12 },

  lineAmber:   { fontSize: 12.5, fontWeight: "600", color: AMBER, marginTop: 11, lineHeight: 17 },
  lineNeutral: { fontSize: 12.5, fontWeight: "500", color: MUTED, marginTop: 11, lineHeight: 17 },

  watchRow: {
    flexDirection: "row", alignItems: "center", gap: 10,
    marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: LINE,
  },
  watchIcon: {
    width: 34, height: 34, borderRadius: 17, backgroundColor: LIVE,
    alignItems: "center", justifyContent: "center",
  },
  watchTitle: { fontSize: 13.5, fontWeight: "700", color: INK },
  watchSub:   { fontSize: 11.5, color: MUTED, marginTop: 1 },
  watchBtn: {
    backgroundColor: INK, borderRadius: 16,
    paddingHorizontal: 15, paddingVertical: 8,
  },
  watchBtnTxt: { fontSize: 12.5, fontWeight: "700", color: "#FFFFFF" },
});

// ── Search overlay styles ────────────────────────────────────────────────────
const so = StyleSheet.create({
  wrap: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: PAGE_BG, zIndex: 100,
  },
  header: {
    flexDirection: "row", alignItems: "center", gap: 10,
    paddingHorizontal: 14,
    paddingTop: Platform.OS === "android" ? (StatusBar.currentHeight ?? 0) + 10 : 8,
    paddingBottom: 12,
    backgroundColor: CARD,
    borderBottomWidth: 1, borderBottomColor: "#E7E9EC",
  },
  back: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: FILL,
    alignItems: "center", justifyContent: "center",
  },
  input: {
    flex: 1, flexDirection: "row", alignItems: "center", gap: 8,
    height: 40, borderRadius: 20,
    borderWidth: 1, borderColor: BORDER, backgroundColor: CARD,
    paddingHorizontal: 14,
  },
  field: { flex: 1, fontSize: 14.5, fontWeight: "500", color: INK, padding: 0 },
  hint:  { fontSize: 13, color: MUTED, textAlign: "center", paddingVertical: 40 },
});
