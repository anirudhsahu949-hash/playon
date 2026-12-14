import React, { useEffect, useState } from "react";
import {
  View, Text, TextInput, StyleSheet, ScrollView, TouchableOpacity,
  SafeAreaView, StatusBar, Platform, ActivityIndicator, Alert, Image,
} from "react-native";
import { auth, db } from "../../firebaseConfig";
import { doc, getDoc, getDocs, query, collection, where, limit } from "firebase/firestore";
import { pickPhotos, uploadPhoto, cldThumb } from "../../utils/cloudinary";
import { getIdToken } from "firebase/auth";
import { useRouter, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

// =============================================================================
// 🏆 CREATE LEAGUE  —  first link in the host chain
//
//   hostType "managed" → host adds the teams himself, no sign-up, no fee
//   hostType "open"    → teams register and pay through the app
//
//   New in this version: a Groups format. Ten teams split into two groups is
//   how most local leagues actually run, and the fixture generator in
//   league-manage needs to know the split up front.
//
//   The payload sent to /create-league is unchanged apart from `groups` and
//   `groupNames`.
// =============================================================================

const SERVER_URL = "https://bookora-backend-95u4.onrender.com";

// ── Theme (New Design 3) ─────────────────────────────────────────────────────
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

const SPORTS = ["Cricket", "Football", "Badminton", "Basketball", "Pickleball", "Volleyball"];

const FORMATS: { key: string; label: string; hint: string; icon: any }[] = [
  { key: "round_robin",     label: "Round robin",      hint: "Everyone plays everyone",      icon: "repeat-outline" },
  { key: "knockout",        label: "Knockout",         hint: "Single elimination bracket",   icon: "git-branch-outline" },
  { key: "groups_knockout", label: "Groups + Knockout", hint: "Group stage, then the bracket", icon: "grid-outline" },
];

const GROUP_LETTERS = ["A", "B", "C", "D", "E", "F"];
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

async function getAuthToken(): Promise<string | null> {
  try {
    const user = auth.currentUser;
    if (!user) return null;
    return await getIdToken(user);
  } catch {
    return null;
  }
}

const money = (n: number) => `₹${Number(n || 0).toLocaleString("en-IN")}`;

// =============================================================================
export default function CreateLeague() {
  const router = useRouter();
  const params = useLocalSearchParams<{ hostType?: string; id?: string }>();
  // With ?id= this screen edits an existing league instead of creating one.
  const editId = typeof params.id === "string" && params.id ? params.id : null;
  const [loadingEdit, setLoadingEdit] = useState(!!editId);
  const [hasFixtures, setHasFixtures] = useState(false);

  const [callerRole, setCallerRole] = useState<string | null>(null);
  const canHostOpen = true;

  useEffect(() => {
    (async () => {
      try {
        const u = auth.currentUser;
        if (!u) return;
        const snap = await getDoc(doc(db, "users", u.uid));
        setCallerRole(snap.exists() ? (snap.data().role || "user") : "user");
      } catch {
        setCallerRole("user");
      }
    })();
  }, []);

  // Parked for launch: every league is self-managed. The "Open for
  // registration" path (entry fee, prize pool, deadline) still sits below
  // behind isOpen, ready to switch back on.
  const hostType: "managed" | "open" = "managed";

  const [name, setName] = useState("");
  const [season, setSeason] = useState("");
  const [sport, setSport] = useState("Cricket");
  const [format, setFormat] = useState("round_robin");
  const [groups, setGroups] = useState(2);
  const [city, setCity] = useState("");
  const [venue, setVenue] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [regDeadline, setRegDeadline] = useState("");
  const [entryFee, setEntryFee] = useState("");
  const [maxTeams, setMaxTeams] = useState("");
  const [prizePool, setPrizePool] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [qualify, setQualify]       = useState("2");
  const [pointsWin, setPointsWin]   = useState("2");
  const [pointsDraw, setPointsDraw] = useState("1");
  // Match rules, prize split and contact, shown on the league page
  const [overs, setOvers]             = useState("");
  const [ballType, setBallType]       = useState("");
  const [squadSize, setSquadSize]     = useState("");
  const [tieRule, setTieRule]         = useState("");
  const [reporting, setReporting]     = useState("");
  const [otherRules, setOtherRules]   = useState("");
  const [prizeWinner, setPrizeWinner] = useState("");
  const [prizeRunner, setPrizeRunner] = useState("");
  const [prizeMvp, setPrizeMvp]       = useState("");
  const [orgPhone, setOrgPhone]       = useState("");

  // ── Edit mode: fill the form from the league ─────────────────────────────
  useEffect(() => {
    if (!editId) return;
    (async () => {
      try {
        const snap = await getDoc(doc(db, "leagues", editId));
        if (!snap.exists()) { Alert.alert("Not found", "This league no longer exists."); router.back(); return; }
        const l: any = snap.data();
        setName(l.name || ""); setSeason(l.season || ""); setSport(l.sport || "Cricket");
        setFormat(l.format || "round_robin"); setGroups(Number(l.groups || 2));
        setCity(l.city || ""); setVenue(l.venue || ""); setStartDate(l.startDate || ""); setEndDate(l.endDate || "");
        setDescription(l.description || ""); setLogoUrl(l.logoUrl || "");
        setQualify(String(l.qualifyPerGroup || 2));
        setPointsWin(String(l.pointsWin ?? 2)); setPointsDraw(String(l.pointsDraw ?? 1));
        const r = l.rules || {};
        setOvers(r.overs ? String(r.overs) : ""); setBallType(r.ballType || "");
        setSquadSize(r.squadSize ? String(r.squadSize) : ""); setTieRule(r.tieRule || "");
        setReporting(r.reportingTime || ""); setOtherRules(r.other || "");
        const pz = l.prizes || {};
        setPrizeWinner(pz.winner ? String(pz.winner) : ""); setPrizeRunner(pz.runnerUp ? String(pz.runnerUp) : "");
        setPrizeMvp(pz.mvp ? String(pz.mvp) : ""); setOrgPhone(l.organizerPhone || "");
        const fx = await getDocs(query(collection(db, "leagueMatches"), where("leagueId", "==", editId), limit(1)));
        setHasFixtures(!fx.empty);
      } catch (e) {
        console.error("load league for edit", e);
      } finally {
        setLoadingEdit(false);
      }
    })();
  }, [editId]);

  // League logo — upload from the phone (Cloudinary) or paste a link
  const [logoUrl, setLogoUrl]     = useState("");
  const [linkMode, setLinkMode]   = useState(false);
  const [uploading, setUploading] = useState(false);

  const pickLogo = async () => {
    try {
      const uris = await pickPhotos(1);
      if (!uris.length) return;
      setUploading(true);
      const url = await uploadPhoto(uris[0], "league-logo");
      setLogoUrl(url);
      setLinkMode(false);
    } catch (e: any) {
      Alert.alert(
        e?.message === "PERMISSION" ? "Photo permission needed" : "Upload failed",
        e?.message === "PERMISSION"
          ? "Allow PlayOn to use your photos in Settings."
          : (e?.message || "Please try again."),
      );
    } finally {
      setUploading(false);
    }
  };

  const isOpen = hostType === "open";
  const hasGroups = format === "groups_knockout";

  // Live preview of the split, so "10 teams, 2 groups" is obvious before saving
  const teamsNum = Number(maxTeams);
  const splitHint =
    hasGroups && teamsNum >= 2
      ? `${teamsNum} teams · ${groups} groups · about ${Math.floor(teamsNum / groups)} per group`
      : hasGroups
      ? `${groups} groups · ${GROUP_LETTERS.slice(0, groups).map((g) => `Group ${g}`).join(", ")}`
      : "";

  const poolPreview =
    isOpen && Number(entryFee) > 0 && Number(prizePool) > 0 && teamsNum >= 2
      ? money(Math.round((Number(entryFee) * teamsNum * Number(prizePool)) / 100))
      : "";

  const handleCreate = async () => {
    if (!name.trim()) return Alert.alert("Missing name", "Enter a league name.");
    if (!sport) return Alert.alert("Missing sport", "Pick a sport.");
    if (!city.trim()) return Alert.alert("Missing city", "Enter the city.");

    if (hasGroups && (groups < 2 || groups > 6))
      return Alert.alert("Groups", "Pick between 2 and 6 groups.");

    if (isOpen) {
      if (!canHostOpen)
        return Alert.alert("Not available yet", "Paid registration leagues aren't open to self-serve accounts yet.");
      const fee = Number(entryFee);
      if (entryFee.trim() === "" || isNaN(fee) || fee < 0)
        return Alert.alert("Entry fee", "Enter a valid entry fee (0 or more).");
      if (isNaN(teamsNum) || teamsNum < 2)
        return Alert.alert("Max teams", "Max teams must be at least 2.");
      if (regDeadline && !DATE_RE.test(regDeadline))
        return Alert.alert("Registration deadline", "Use the format YYYY-MM-DD.");
    }
    if (startDate && !DATE_RE.test(startDate))
      return Alert.alert("Start date", "Use the format YYYY-MM-DD.");
    if (endDate && !DATE_RE.test(endDate))
      return Alert.alert("End date", "Use the format YYYY-MM-DD.");
    if (startDate && endDate && DATE_RE.test(startDate) && DATE_RE.test(endDate) && endDate < startDate)
      return Alert.alert("End date", "End date can't be before the start date.");
    const pw = Number(pointsWin), pd = Number(pointsDraw), qf = Number(qualify);
    if (!Number.isInteger(pw) || pw < 1 || pw > 10) return Alert.alert("Points", "Points for a win must be 1 to 10.");
    if (!Number.isInteger(pd) || pd < 0 || pd > 10) return Alert.alert("Points", "Points for a draw must be 0 to 10.");
    if (hasGroups && (!Number.isInteger(qf) || qf < 1 || qf > 4)) return Alert.alert("Knockout", "Teams going through must be 1 to 4 per group.");

    const phoneDigits = orgPhone.replace(/[^\d+]/g, "");
    if (phoneDigits && !/^\+?\d{10,13}$/.test(phoneDigits))
      return Alert.alert("Organiser phone", "Enter a 10 digit mobile number.");
    if (overs && !(Number.isInteger(Number(overs)) && Number(overs) >= 1 && Number(overs) <= 50))
      return Alert.alert("Overs", "Overs must be 1 to 50.");
    const infoFields = {
      rules: {
        overs: overs ? Number(overs) : null, ballType: ballType.trim(),
        squadSize: squadSize ? Number(squadSize) : null, tieRule: tieRule.trim(),
        reportingTime: reporting.trim(), other: otherRules.trim(),
      },
      prizes: { winner: Number(prizeWinner || 0), runnerUp: Number(prizeRunner || 0), mvp: Number(prizeMvp || 0) },
      organizerPhone: phoneDigits,
    };

    if (editId) {
      setSaving(true);
      try {
        const token = await getAuthToken();
        if (!token) throw new Error("Please log in again.");
        const res = await fetch(`${SERVER_URL}/update-league`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            leagueId: editId,
            name: name.trim(), season: season.trim(), sport, city: city.trim(), venue: venue.trim(),
            startDate: startDate.trim(), endDate: endDate.trim(), description: description.trim(),
            logoUrl: logoUrl.trim(),
            ...(hasFixtures ? {} : { format }),
            ...(hasGroups ? { groups, qualifyPerGroup: qf } : {}),
            pointsWin: pw, pointsDraw: pd,
            ...infoFields,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error(data.error || "Could not save the league.");
        Alert.alert("Saved", "League details updated.");
        router.back();
      } catch (e: any) {
        Alert.alert("Couldn't save", e.message || "Something went wrong.");
      } finally {
        setSaving(false);
      }
      return;
    }

    setSaving(true);
    try {
      const token = await getAuthToken();
      if (!token) {
        setSaving(false);
        return Alert.alert("Session expired", "Please log in again.");
      }

      const res = await fetch(`${SERVER_URL}/create-league`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          hostType,
          name: name.trim(),
          season: season.trim(),
          sport,
          format,
          groups: hasGroups ? groups : 0,
          groupNames: hasGroups ? GROUP_LETTERS.slice(0, groups).map((g) => `Group ${g}`) : [],
          city: city.trim(),
          venue: venue.trim(),
          startDate: startDate.trim(),
          endDate: endDate.trim(),
          registrationDeadline: isOpen ? regDeadline.trim() : "",
          entryFee: isOpen ? Number(entryFee) : 0,
          maxTeams: isOpen ? teamsNum : 0,
          prizePoolPercent: isOpen ? Number(prizePool || 0) : 0,
          description: description.trim(),
          logoUrl: logoUrl.trim(),
          pointsWin: Number(pointsWin), pointsDraw: Number(pointsDraw),
          ...infoFields,
          ...(hasGroups ? { qualifyPerGroup: Number(qualify) } : {}),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Failed to create league.");

      Alert.alert(
        "League created",
        isOpen ? "It's now open for team registrations." : "Now add your teams to get started."
      );
      router.replace({ pathname: "/(playon-pro)/league-manage", params: { id: data.leagueId } } as any);
    } catch (e: any) {
      Alert.alert("Error", e.message || "Something went wrong.");
    } finally {
      setSaving(false);
    }
  };

  if (loadingEdit) {
    return (
      <SafeAreaView style={[s.root, { alignItems: "center", justifyContent: "center" }]}>
        <ActivityIndicator color={GREEN} size="large" />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle="dark-content" backgroundColor={CARD} />

      <View style={s.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={12} style={s.backBtn}>
          <Ionicons name="arrow-back" size={22} color={INK} />
        </TouchableOpacity>
        <Text style={s.headerTitle}>{editId ? "Edit league" : "Create league"}</Text>
      </View>

      <ScrollView
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingTop: 14, paddingBottom: 120 }}
      >
        {/* ── How teams get in ─────────────────────────────────────────── */}
        {/* ── Basics ───────────────────────────────────────────────────── */}
        <Section title="League" />
        <View style={s.block}>
          {/* Logo — shows on the league card, fixtures and the match header */}
          <View style={s.logoWrap}>
            <TouchableOpacity activeOpacity={0.85} onPress={pickLogo} disabled={uploading}>
              {uploading ? (
                <View style={s.logoBox}><ActivityIndicator color={GREEN} /></View>
              ) : logoUrl ? (
                <Image source={{ uri: cldThumb(logoUrl, 200) }} style={s.logoImg} />
              ) : (
                <View style={s.logoBox}>
                  <Ionicons name="image-outline" size={22} color={FAINT} />
                </View>
              )}
            </TouchableOpacity>

            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.logoTitle}>League logo</Text>
              <Text style={s.logoSub}>League card aur match header — sab jagah yahi dikhega.</Text>
              <View style={s.logoBtns}>
                <TouchableOpacity style={s.logoBtn} activeOpacity={0.85} onPress={pickLogo} disabled={uploading}>
                  <Ionicons name="cloud-upload-outline" size={15} color={GREEN_DARK} />
                  <Text style={s.logoBtnTxt}>Upload</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[s.logoBtn, linkMode && s.logoBtnOn]}
                  activeOpacity={0.85}
                  onPress={() => setLinkMode((v) => !v)}
                >
                  <Ionicons name="link-outline" size={15} color={GREEN_DARK} />
                  <Text style={s.logoBtnTxt}>Use a link</Text>
                </TouchableOpacity>
                {!!logoUrl && (
                  <TouchableOpacity style={s.logoClear} activeOpacity={0.85} onPress={() => setLogoUrl("")}>
                    <Ionicons name="close" size={15} color={MUTED} />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>

          {linkMode && (
            <Field
              label="Image link"
              value={logoUrl}
              onChangeText={setLogoUrl}
              placeholder="https://..."
            />
          )}

          <Field
            label="League name *"
            value={name}
            onChangeText={setName}
            placeholder="e.g. Amravati Premier League"
          />
          <Field
            label="Season"
            value={season}
            onChangeText={setSeason}
            placeholder="e.g. 2026 · Season 3"
          />
          <View style={[s.fieldWrap, { borderBottomWidth: 0 }]}>
            <Text style={s.label}>Sport *</Text>
            <View style={s.chipWrap}>
              {SPORTS.map((sp) => {
                const on = sport === sp;
                return (
                  <TouchableOpacity
                    key={sp}
                    style={[s.chip, on && s.chipOn]}
                    activeOpacity={0.85}
                    onPress={() => setSport(sp)}
                  >
                    <Text style={[s.chipTxt, on && s.chipTxtOn]}>{sp}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        </View>

        {/* ── Format ───────────────────────────────────────────────────── */}
        <Section title="Format" />
        <View style={s.block}>
          {FORMATS.map((f, i) => {
            const on = format === f.key;
            return (
              <TouchableOpacity
                key={f.key}
                style={[s.fmtRow, i === FORMATS.length - 1 && !hasGroups && { borderBottomWidth: 0 }]}
                activeOpacity={0.85}
                onPress={() => { if (!(editId && hasFixtures)) setFormat(f.key); }}
              >
                <View style={[s.fmtIcon, on && { backgroundColor: GREEN_TINT }]}>
                  <Ionicons name={f.icon} size={17} color={on ? GREEN : FAINT} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={[s.fmtLabel, on && { color: GREEN_DARK }]}>{f.label}</Text>
                  <Text style={s.fmtHint}>{f.hint}</Text>
                </View>
                <View style={[s.radio, on && s.radioOn]}>
                  {on && <View style={s.radioDot} />}
                </View>
              </TouchableOpacity>
            );
          })}

          {hasGroups && (
            <View style={s.groupBox}>
              <View style={s.groupTop}>
                <Text style={s.label}>Number of groups</Text>
                <View style={s.stepper}>
                  <TouchableOpacity
                    style={s.stepBtn}
                    activeOpacity={0.8}
                    onPress={() => setGroups((g) => Math.max(2, g - 1))}
                  >
                    <Ionicons name="remove" size={18} color={groups <= 2 ? FAINT : INK} />
                  </TouchableOpacity>
                  <Text style={s.stepVal}>{groups}</Text>
                  <TouchableOpacity
                    style={s.stepBtn}
                    activeOpacity={0.8}
                    onPress={() => setGroups((g) => Math.min(6, g + 1))}
                  >
                    <Ionicons name="add" size={18} color={groups >= 6 ? FAINT : INK} />
                  </TouchableOpacity>
                </View>
              </View>
              <View style={s.groupPills}>
                {GROUP_LETTERS.slice(0, groups).map((g) => (
                  <View key={g} style={s.groupPill}>
                    <Text style={s.groupPillTxt}>Group {g}</Text>
                  </View>
                ))}
              </View>
              {!!splitHint && <Text style={s.hint}>{splitHint}</Text>}
              <Field label="Teams going through from each group" value={qualify} onChangeText={setQualify} placeholder="2" keyboardType="number-pad" last />
            </View>
          )}
          {editId && hasFixtures && (
            <Text style={s.hint}>The format can't change once fixtures exist. Delete the fixtures first to change it.</Text>
          )}
        </View>

        {/* ── Points ───────────────────────────────────────────────────── */}
        <Section title="Points" />
        <View style={s.block}>
          <Field label="Points for a win" value={pointsWin} onChangeText={setPointsWin} placeholder="2" keyboardType="number-pad" />
          <Field label="Points for a draw or no result" value={pointsDraw} onChangeText={setPointsDraw} placeholder="1" keyboardType="number-pad" last />
        </View>

        {/* ── Where and when ───────────────────────────────────────────── */}
        <Section title="Where and when" />
        <View style={s.block}>
          <Field label="City *" value={city} onChangeText={setCity} placeholder="e.g. Amravati" />
          <Field label="Ground / venue" value={venue} onChangeText={setVenue} placeholder="Optional" />
          <Field
            label="Start date"
            value={startDate}
            onChangeText={setStartDate}
            placeholder="YYYY-MM-DD"
            keyboardType="numbers-and-punctuation"
          />
          <Field
            label="End date"
            value={endDate}
            onChangeText={setEndDate}
            placeholder="YYYY-MM-DD"
            keyboardType="numbers-and-punctuation"
            last
          />
        </View>

        {/* ── Registration and prize ───────────────────────────────────── */}
        {isOpen && (
          <>
            <Section title="Registration and prize" />
            <View style={s.block}>
              <Field
                label="Entry fee per team (₹) *"
                value={entryFee}
                onChangeText={setEntryFee}
                placeholder="e.g. 1500"
                keyboardType="number-pad"
              />
              <Field
                label="Max teams *"
                value={maxTeams}
                onChangeText={setMaxTeams}
                placeholder="e.g. 16"
                keyboardType="number-pad"
              />
              <Field
                label="Prize pool (% of fees)"
                value={prizePool}
                onChangeText={setPrizePool}
                placeholder="e.g. 60"
                keyboardType="number-pad"
              />
              <Field
                label="Registration closes"
                value={regDeadline}
                onChangeText={setRegDeadline}
                placeholder="YYYY-MM-DD"
                keyboardType="numbers-and-punctuation"
                last
              />
            </View>
            {!!poolPreview && (
              <View style={s.poolCard}>
                <Text style={s.poolLabel}>Prize pool at full strength</Text>
                <Text style={s.poolBig}>{poolPreview}</Text>
                <Text style={s.poolSub}>
                  {prizePool}% of {money(Number(entryFee))} × {teamsNum} teams
                </Text>
              </View>
            )}
          </>
        )}

        {/* ── Match rules ──────────────────────────────────────────────── */}
        <Section title="Match rules" />
        <View style={s.block}>
          {sport === "Cricket" && (
            <Field label="Overs per innings" value={overs} onChangeText={setOvers} placeholder="e.g. 8" keyboardType="number-pad" />
          )}
          <Field label="Ball" value={ballType} onChangeText={setBallType} placeholder="e.g. Tennis, Leather" />
          <Field label="Players per squad" value={squadSize} onChangeText={setSquadSize} placeholder="e.g. 15" keyboardType="number-pad" />
          <Field label="If it's a tie in knockout" value={tieRule} onChangeText={setTieRule} placeholder="e.g. Super over" />
          <Field label="Reporting time" value={reporting} onChangeText={setReporting} placeholder="e.g. 30 min before" />
          <View style={[s.fieldWrap, { borderBottomWidth: 0 }]}>
            <Text style={s.label}>Other rules</Text>
            <TextInput
              style={[s.input, s.textArea]}
              value={otherRules}
              onChangeText={setOtherRules}
              placeholder="Anything else teams must follow"
              placeholderTextColor={FAINT}
              multiline
              textAlignVertical="top"
            />
          </View>
        </View>

        {/* ── Prizes ───────────────────────────────────────────────────── */}
        <Section title="Prizes (₹, optional)" />
        <View style={s.block}>
          <Field label="Winner" value={prizeWinner} onChangeText={setPrizeWinner} placeholder="e.g. 5000" keyboardType="number-pad" />
          <Field label="Runner-up" value={prizeRunner} onChangeText={setPrizeRunner} placeholder="e.g. 2500" keyboardType="number-pad" />
          <Field label="Tournament MVP" value={prizeMvp} onChangeText={setPrizeMvp} placeholder="e.g. 1000" keyboardType="number-pad" last />
        </View>

        {/* ── Contact ──────────────────────────────────────────────────── */}
        <Section title="Organiser contact" />
        <View style={s.block}>
          <Field label="Phone (shown on the league page)" value={orgPhone} onChangeText={setOrgPhone} placeholder="10 digit mobile" keyboardType="phone-pad" last />
        </View>

        {/* ── About ────────────────────────────────────────────────────── */}
        <Section title="About" />
        <View style={s.block}>
          <View style={[s.fieldWrap, { borderBottomWidth: 0 }]}>
            <Text style={s.label}>Description</Text>
            <TextInput
              style={[s.input, s.textArea]}
              value={description}
              onChangeText={setDescription}
              placeholder="A few lines about the league."
              placeholderTextColor={FAINT}
              multiline
              textAlignVertical="top"
            />
          </View>
        </View>

        <Text style={s.foot}>
          {editId ? "Teams and fixtures are managed on the league screen." : "You add teams and players on the next screen."}
        </Text>
      </ScrollView>

      {/* ── Sticky action ──────────────────────────────────────────────── */}
      <View style={s.footer}>
        <TouchableOpacity
          collapsable={false}
          style={[s.cta, saving && { opacity: 0.6 }]}
          activeOpacity={0.85}
          onPress={handleCreate}
          disabled={saving}
        >
          {saving
            ? <ActivityIndicator color="#FFFFFF" />
            : <Text style={s.ctaTxt}>{editId ? "Save changes" : "Create league"}</Text>}
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}

// ── Pieces ───────────────────────────────────────────────────────────────────
function Section({ title }: { title: string }) {
  return <Text style={s.section}>{title}</Text>;
}

function Field({
  label, value, onChangeText, placeholder, keyboardType, last,
}: {
  label: string;
  value: string;
  onChangeText: (t: string) => void;
  placeholder?: string;
  keyboardType?: any;
  last?: boolean;
}) {
  return (
    <View style={[s.fieldWrap, last && { borderBottomWidth: 0 }]}>
      <Text style={s.label}>{label}</Text>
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

function TypeRow({
  active, onPress, icon, title, sub, last,
}: {
  active: boolean; onPress: () => void; icon: any; title: string; sub: string; last?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[s.typeRow, last && { borderBottomWidth: 0 }]}
      activeOpacity={0.85}
      onPress={onPress}
    >
      <View style={[s.fmtIcon, active && { backgroundColor: GREEN_TINT }]}>
        <Ionicons name={icon} size={18} color={active ? GREEN : FAINT} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[s.typeTitle, active && { color: GREEN_DARK }]}>{title}</Text>
        <Text style={s.typeSub}>{sub}</Text>
      </View>
      <View style={[s.radio, active && s.radioOn]}>{active && <View style={s.radioDot} />}</View>
    </TouchableOpacity>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: PAGE_BG },

  // League logo picker
  logoWrap: {
    flexDirection: "row", alignItems: "center", gap: 13,
    paddingHorizontal: 14, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: LINE,
  },
  logoBox: {
    width: 62, height: 62, borderRadius: 31, backgroundColor: FILL,
    borderWidth: 1, borderColor: BORDER, borderStyle: "dashed",
    alignItems: "center", justifyContent: "center",
  },
  logoImg:   { width: 62, height: 62, borderRadius: 31, backgroundColor: FILL },
  logoTitle: { fontSize: 13.5, fontWeight: "700", color: INK },
  logoSub:   { fontSize: 11.5, color: MUTED, marginTop: 2, lineHeight: 16 },
  logoBtns:  { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 9 },
  logoBtn: {
    flexDirection: "row", alignItems: "center", gap: 5,
    borderWidth: 1, borderColor: "#CBE8D7", borderRadius: 16,
    backgroundColor: GREEN_TINT, paddingHorizontal: 11, paddingVertical: 6,
  },
  logoBtnOn:  { borderColor: GREEN },
  logoBtnTxt: { fontSize: 12, fontWeight: "600", color: GREEN_DARK },
  logoClear: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: FILL,
    alignItems: "center", justifyContent: "center",
  },

  header: {
    flexDirection: "row", alignItems: "center", gap: 10,
    backgroundColor: CARD,
    paddingHorizontal: 12,
    paddingTop: Platform.OS === "android" ? (StatusBar.currentHeight || 0) + 8 : 4,
    paddingBottom: 12,
    borderBottomWidth: 1, borderBottomColor: LINE,
  },
  backBtn: { width: 32, height: 32, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontSize: 16, fontWeight: "700", color: INK },

  section: {
    fontSize: 11, fontWeight: "600", letterSpacing: 0.8, textTransform: "uppercase",
    color: FAINT, paddingHorizontal: 16, paddingBottom: 8, paddingTop: 6,
  },
  block: {
    backgroundColor: CARD, borderRadius: 18, marginHorizontal: 12, marginBottom: 16,
    overflow: "hidden",
  },
  hair: { height: 1, backgroundColor: LINE },

  fieldWrap: {
    paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12,
    borderBottomWidth: 1, borderBottomColor: LINE,
  },
  label: { fontSize: 11.5, fontWeight: "600", color: MUTED, marginBottom: 6 },
  input: {
    fontSize: 15, color: INK, padding: 0,
    minHeight: 24,
  },
  textArea: { minHeight: 86, lineHeight: 21, paddingTop: 2 },
  hint: { fontSize: 12, color: MUTED, marginTop: 9, lineHeight: 18 },

  chipWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
  chip: {
    borderWidth: 1, borderColor: BORDER, borderRadius: 16,
    backgroundColor: CARD, paddingHorizontal: 13, paddingVertical: 7,
  },
  chipOn:    { backgroundColor: GREEN, borderColor: GREEN },
  chipTxt:   { fontSize: 13, fontWeight: "600", color: SECONDARY },
  chipTxtOn: { color: "#FFFFFF" },

  typeRow: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 14, paddingVertical: 14,
  },
  typeTitle: { fontSize: 14.5, fontWeight: "700", color: INK },
  typeSub:   { fontSize: 12, color: MUTED, marginTop: 3, lineHeight: 17 },

  fmtRow: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 14, paddingVertical: 13,
    borderBottomWidth: 1, borderBottomColor: LINE,
  },
  fmtIcon: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: FILL,
    alignItems: "center", justifyContent: "center",
  },
  fmtLabel: { fontSize: 14.5, fontWeight: "600", color: INK },
  fmtHint:  { fontSize: 12, color: MUTED, marginTop: 2 },

  radio: {
    width: 21, height: 21, borderRadius: 11, borderWidth: 2, borderColor: BORDER,
    alignItems: "center", justifyContent: "center",
  },
  radioOn:  { borderColor: GREEN },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: GREEN },

  groupBox: { backgroundColor: FILL, paddingHorizontal: 14, paddingVertical: 14 },
  groupTop: { flexDirection: "row", alignItems: "center" },
  stepper: {
    marginLeft: "auto", flexDirection: "row", alignItems: "center",
    backgroundColor: CARD, borderWidth: 1, borderColor: BORDER, borderRadius: 10,
  },
  stepBtn: { width: 38, height: 34, alignItems: "center", justifyContent: "center" },
  stepVal: { width: 30, textAlign: "center", fontSize: 15, fontWeight: "700", color: INK },
  groupPills: { flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 11 },
  groupPill: {
    backgroundColor: CARD, borderWidth: 1, borderColor: BORDER, borderRadius: 7,
    paddingHorizontal: 10, paddingVertical: 5,
  },
  groupPillTxt: { fontSize: 12, fontWeight: "600", color: INK },

  poolCard: {
    backgroundColor: "#15171C", borderRadius: 18, marginHorizontal: 12, marginBottom: 16,
    padding: 16,
  },
  poolLabel: { fontSize: 10.5, fontWeight: "700", letterSpacing: 0.8, color: "#2ED47A" },
  poolBig:   { fontSize: 26, fontWeight: "700", color: "#FFFFFF", marginTop: 6 },
  poolSub:   { fontSize: 12, color: "rgba(255,255,255,.6)", marginTop: 4 },

  foot: { fontSize: 12, color: FAINT, paddingHorizontal: 16, lineHeight: 18 },

  footer: {
    backgroundColor: CARD, borderTopWidth: 1, borderTopColor: LINE,
    paddingHorizontal: 12, paddingTop: 10,
    paddingBottom: Platform.OS === "android" ? 14 : 24,
  },
  cta: {
    height: 50, borderRadius: 12, backgroundColor: GREEN,
    alignItems: "center", justifyContent: "center",
  },
  ctaTxt: { fontSize: 15, fontWeight: "700", color: "#FFFFFF" },
});
