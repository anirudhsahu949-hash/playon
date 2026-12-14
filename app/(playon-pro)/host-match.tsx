import React, { useState, useCallback } from "react";
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  StatusBar,
  Platform,
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Modal,
  FlatList,
} from "react-native";
import * as Contacts from "expo-contacts";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { auth, db } from "../../firebaseConfig";
import { getIdToken } from "firebase/auth";
import {
  doc, getDoc, setDoc, updateDoc, collection, query, where, getDocs, limit, serverTimestamp,
} from "firebase/firestore";
import TeamAvatar, { TeamBadgePicker } from "../../components/Teamavatar";
import { pickPhotos, uploadPhoto, cldThumb } from "../../utils/cloudinary";

// =============================================================================
// ⚡ PLAYON — START A MATCH
// One-off match, no league. Walked through in three steps so nobody meets
// every field at once: Team A → Team B → when and where.
//
// Each team carries a photo, a squad and a captain.
// =============================================================================

const SERVER_URL = "https://bookora-backend-95u4.onrender.com";

const GREEN      = "#16A34A";
const GREEN_DARK = "#15803D";
const GREEN_TINT = "#E8F6ED";
const DARK       = "#0B1220";
const PAGE_BG    = "#F0F1F5";
const CARD       = "#FFFFFF";
const GRAY       = "#9AA3B2";
const LINE       = "#E7E9EC";
const AMBER      = "#B4700B";

const SPORTS = ["Cricket", "Football", "Basketball", "Badminton", "Volleyball"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Today, already written out — the host only changes the day or month if needed
// instead of typing the whole date and the year every single time.
function todayLabel() {
  const d = new Date();
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

// phone: what the host typed. link: the PlayOn profile that number belongs to.
type LinkState = "idle" | "searching" | "found" | "new";
type Linked = { uid: string; displayName: string; city: string; sport: string; isPlaceholder: boolean };
type Player = { id: string; name: string; phone: string; linkState: LinkState; link: Linked | null };

type Team = {
  name: string;
  photoUrl: string | null;
  iconName: string | null;
  iconColor: string | null;
  players: Player[];
  captainId: string | null;
};

const blankTeam = (): Team => ({
  name: "",
  photoUrl: null,
  iconName: null,
  iconColor: null,
  players: [],
  captainId: null,
});

let seq = 0;
const newPlayer = (name = "", phone = ""): Player => ({
  id: `p${Date.now()}_${seq++}`, name, phone, linkState: "idle", link: null,
});

// ── Phone numbers ────────────────────────────────────────────────────────────
// "+91 98765 43210", "098765-43210", "9876543210" → "9876543210".
function cleanPhone(raw: string): string {
  let d = (raw || "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return d;
}
const isTenDigits = (d: string) => /^[6-9]\d{9}$/.test(d);

// Whose PlayOn profile is this number? The server checks it, so numbers and
// emails never reach this phone. With create=true, a number that has no
// account yet gets a placeholder profile so the player's stats have a home;
// when they sign up with the same number the host is asked to approve it.
async function phoneLookup(d: string, name = "", create = false): Promise<Linked | null> {
  try {
    const user = auth.currentUser;
    if (!user) return null;
    const token = await getIdToken(user);
    const r = await fetch(`${SERVER_URL}/lookup-player-by-phone`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ phone: d, name: name.trim(), createIfMissing: create, from: "quick-match" }),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok || !out?.found) return null;
    return {
      uid: out.uid, displayName: out.displayName || "",
      city: out.city || "", sport: out.sport || "", isPlaceholder: !!out.isPlaceholder,
    };
  } catch (e) {
    console.warn("phone lookup", e);
    return null;
  }
}
const findByPhone = (d: string) => phoneLookup(d);
const createPlaceholder = (name: string, d: string) => phoneLookup(d, name, true);

async function getAuthToken(): Promise<string | null> {
  try {
    const user = auth.currentUser;
    if (!user) return null;
    return await getIdToken(user);
  } catch {
    return null;
  }
}

// Only players who were actually named get sent.
// The phone number is only used to find or make the profile. It is never
// written on the match, because anyone can open a match.
function cleanSquad(t: Team) {
  return t.players
    .filter((p) => p.name.trim() !== "")
    .map((p) => ({
      name: p.name.trim(),
      isCaptain: p.id === t.captainId,
      ...(p.link ? { uid: p.link.uid } : {}),
    }));
}

export default function HostMatch() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [step, setStep] = useState<1 | 2 | 3>(1);

  const [teamA, setTeamA] = useState<Team>(blankTeam());
  const [teamB, setTeamB] = useState<Team>(blankTeam());

  const [sport, setSport]         = useState<string>("Cricket");
  const [date, setDate]           = useState(todayLabel());
  const [startTime, setStartTime] = useState("");
  const [endTime, setEndTime]     = useState("");
  const [venue, setVenue]         = useState("");

  const [uploading, setUploading] = useState<"A" | "B" | null>(null);
  const [saving, setSaving]       = useState(false);

  const which = step === 1 ? "A" : "B";
  const team = step === 1 ? teamA : teamB;
  const setTeam = step === 1 ? setTeamA : setTeamB;

  // ── Photo ────────────────────────────────────────────────────────────────
  const pickTeamPhoto = async () => {
    try {
      const uris = await pickPhotos(1);
      if (!uris.length) return;
      setUploading(which as "A" | "B");
      const url = await uploadPhoto(uris[0], "team-photo");
      setTeam((t) => ({ ...t, photoUrl: url, iconName: null, iconColor: null }));
    } catch (e: any) {
      Alert.alert(
        e?.message === "PERMISSION" ? "Photo permission needed" : "Upload failed",
        e?.message === "PERMISSION"
          ? "Allow PlayOn to use your photos in Settings."
          : (e?.message || "Please try again."),
      );
    } finally {
      setUploading(null);
    }
  };

  // ── Squad ────────────────────────────────────────────────────────────────
  const addPlayer    = () => setTeam((t) => ({ ...t, players: [...t.players, newPlayer()] }));
  const setPlayerName = (id: string, name: string) =>
    setTeam((t) => ({ ...t, players: t.players.map((p) => (p.id === id ? { ...p, name } : p)) }));

  // Every number already used in either team, so one player can't be added twice.
  const usedNumbers = (exceptId?: string) =>
    new Set(
      [...teamA.players, ...teamB.players]
        .filter((p) => p.id !== exceptId)
        .map((p) => cleanPhone(p.phone))
        .filter(isTenDigits)
    );

  // Look the number up as soon as it is complete.
  const lookup = async (teamKey: "A" | "B", id: string, d: string) => {
    const setT = teamKey === "A" ? setTeamA : setTeamB;
    setT((t) => ({ ...t, players: t.players.map((p) => (p.id === id ? { ...p, linkState: "searching", link: null } : p)) }));
    const found = await findByPhone(d);
    setT((t) => ({
      ...t,
      players: t.players.map((p) => {
        if (p.id !== id || cleanPhone(p.phone) !== d) return p;   // number changed meanwhile
        return {
          ...p,
          linkState: found ? "found" : "new",
          link: found,
          // Fill the name from the profile only if the host left it empty.
          name: p.name.trim() ? p.name : (found?.displayName || p.name),
        };
      }),
    }));
  };

  const setPlayerPhone = (id: string, raw: string) => {
    const typed = raw.replace(/[^\d+\s-]/g, "");
    const d = cleanPhone(typed);
    setTeam((t) => ({
      ...t,
      players: t.players.map((p) => (p.id === id ? { ...p, phone: typed, linkState: "idle", link: null } : p)),
    }));
    if (isTenDigits(d)) {
      if (usedNumbers(id).has(d)) {
        Alert.alert("Number already added", "This number is already in one of the teams.");
        return;
      }
      lookup(which as "A" | "B", id, d);
    }
  };

  // ── Contacts ─────────────────────────────────────────────────────────────
  const [contactsOpen, setContactsOpen] = useState(false);

  const openContacts = () => {
    if (Platform.OS === "web") {
      return Alert.alert("Not on web", "Pick from contacts works in the phone app. Type the numbers here instead.");
    }
    // Play Store rule: say why before the system asks.
    Alert.alert(
      "Add players from contacts",
      "PlayOn will read your contacts only to let you pick players and fill in their numbers. Nothing is uploaded except the players you choose.",
      [
        { text: "Not now", style: "cancel" },
        {
          text: "Continue",
          onPress: async () => {
            try {
              const { status } = await Contacts.requestPermissionsAsync();
              if (status !== "granted") {
                return Alert.alert(
                  "No access to contacts",
                  "That's fine. You can still type each player's name and number by hand."
                );
              }
              setContactsOpen(true);
            } catch (e) {
              console.warn("contacts permission", e);
              Alert.alert("Contacts unavailable", "Type each player's name and number by hand instead.");
            }
          },
        },
      ]
    );
  };

  const addFromContacts = (picked: { name: string; phone: string }[]) => {
    setContactsOpen(false);
    const used = usedNumbers();
    const fresh: Player[] = [];
    let skipped = 0;
    picked.forEach((c) => {
      const d = cleanPhone(c.phone);
      if (used.has(d)) { skipped += 1; return; }
      used.add(d);
      fresh.push(newPlayer(c.name, d));
    });
    // Drop empty rows the host never filled, then add the picked players.
    setTeam((t) => ({
      ...t,
      players: [...t.players.filter((p) => p.name.trim() || p.phone.trim()), ...fresh],
    }));
    const key = which as "A" | "B";
    fresh.forEach((p) => lookup(key, p.id, p.phone));
    if (skipped) Alert.alert("Some were skipped", `${skipped} number${skipped === 1 ? " was" : "s were"} already in a team.`);
  };
  const removePlayer = (id: string) =>
    setTeam((t) => ({
      ...t,
      players: t.players.filter((p) => p.id !== id),
      captainId: t.captainId === id ? null : t.captainId,
    }));
  const makeCaptain = (id: string) =>
    setTeam((t) => ({ ...t, captainId: t.captainId === id ? null : id }));

  // ── Steps ────────────────────────────────────────────────────────────────
  const badNumber = (t: Team) =>
    t.players.find((p) => p.phone.trim() && !isTenDigits(cleanPhone(p.phone)));

  const goNext = () => {
    const bad = step !== 3 ? badNumber(team) : null;
    if (bad) {
      return Alert.alert(
        "Check the number",
        `${bad.name.trim() || "A player"}'s number doesn't look right. Use a 10-digit mobile number, or clear it.`
      );
    }
    if (step === 1) {
      if (!teamA.name.trim()) return Alert.alert("Team name needed", "Give the first team a name.");
      return setStep(2);
    }
    if (step === 2) {
      const a = teamA.name.trim().toLowerCase();
      const b = teamB.name.trim().toLowerCase();
      if (!teamB.name.trim()) return Alert.alert("Team name needed", "Give the second team a name.");
      if (a === b) return Alert.alert("Use different names", "A team can't play itself.");
      return setStep(3);
    }
  };

  const goBack = () => {
    if (step === 1) return router.back();
    setStep((s) => (s === 3 ? 2 : 1));
  };

  // ── Create ───────────────────────────────────────────────────────────────
  const handleCreate = useCallback(async () => {
    if (!sport)        return Alert.alert("Pick a sport", "Choose the sport for this match.");
    if (!date.trim())  return Alert.alert("Date needed", "e.g. 30 Aug 2026");

    setSaving(true);
    try {
      const token = await getAuthToken();
      if (!token) {
        setSaving(false);
        return Alert.alert("Not signed in", "Please log in again to host a match.");
      }

      // Every player with a full number needs a profile. Numbers that have no
      // PlayOn account get a placeholder now, so their stats are kept.
      const resolveTeam = async (t: Team): Promise<Team> => {
        const players = await Promise.all(
          t.players.map(async (p) => {
            const d = cleanPhone(p.phone);
            if (!p.name.trim() || !isTenDigits(d) || p.link) return p;
            const found = await createPlaceholder(p.name, d);
            return found ? { ...p, link: found, linkState: "found" as LinkState } : p;
          })
        );
        return { ...t, players };
      };
      const [rA, rB] = await Promise.all([resolveTeam(teamA), resolveTeam(teamB)]);
      setTeamA(rA); setTeamB(rB);

      const squadA = cleanSquad(rA);
      const squadB = cleanSquad(rB);

      const res = await fetch(`${SERVER_URL}/create-quick-match`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          teamAName: teamA.name.trim(),
          teamBName: teamB.name.trim(),
          teamAIconName: teamA.iconName,
          teamAIconColor: teamA.iconColor,
          teamBIconName: teamB.iconName,
          teamBIconColor: teamB.iconColor,
          teamAPhotoUrl: teamA.photoUrl,
          teamBPhotoUrl: teamB.photoUrl,
          teamAPlayers: squadA,
          teamBPlayers: squadB,
          sport,
          date: date.trim(),
          startTime: startTime.trim(),
          endTime: endTime.trim(),
          venue: venue.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Could not create the match.");

      // The server may not know about photos and squads yet, so write them on
      // the match itself as well. Harmless if it already saved them.
      try {
        await updateDoc(doc(db, "leagueMatches", data.matchId), {
          teamAPhotoUrl: teamA.photoUrl ?? null,
          teamBPhotoUrl: teamB.photoUrl ?? null,
          teamAPlayers: squadA,
          teamBPlayers: squadB,
          // Lets "For you" find this match for every linked player.
          playerUids: Array.from(new Set([...squadA, ...squadB].map((p: any) => p.uid).filter(Boolean))),
        });
      } catch (e) {
        console.warn("squad/photo write skipped:", e);
      }

      Alert.alert("Match created ⚡", `${teamA.name.trim()} vs ${teamB.name.trim()}`, [
        {
          text: "Open match",
          onPress: () =>
            router.replace({
              pathname: "/(playon-pro)/manage-match",
              params: { id: data.matchId },
            } as any),
        },
      ]);
    } catch (e: any) {
      Alert.alert("Couldn't create match", e.message || "Something went wrong. Try again.");
    } finally {
      setSaving(false);
    }
  }, [teamA, teamB, sport, date, startTime, endTime, venue, router]);

  const STEP_TITLE = step === 1 ? "Team A" : step === 2 ? "Team B" : "Match details";

  return (
    <SafeAreaView style={s.safe} edges={["top"]}>
      <StatusBar barStyle="dark-content" backgroundColor={PAGE_BG} />

      {/* ── Header — sits flush at the top; SafeAreaView already clears the
           status bar, so nothing is added on top of it ─────────────────── */}
      <View style={s.header}>
        <TouchableOpacity onPress={goBack} style={s.backBtn} hitSlop={10}>
          <Ionicons name="chevron-back" size={22} color={DARK} />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.headerTitle} numberOfLines={1}>Start a match</Text>
          <Text style={s.headerSub} numberOfLines={1}>Step {step} of 3 · {STEP_TITLE}</Text>
        </View>
      </View>

      <ContactPicker
        visible={contactsOpen}
        onClose={() => setContactsOpen(false)}
        onAdd={addFromContacts}
      />

      {/* Step bar */}
      <View style={s.steps}>
        {[1, 2, 3].map((n) => (
          <View key={n} style={[s.stepBar, n <= step && s.stepBarOn]} />
        ))}
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
        >
          {step !== 3 ? (
            <>
              {/* ── Name ─────────────────────────────────────────────── */}
              <Text style={s.label}>Team name *</Text>
              <TextInput
                value={team.name}
                onChangeText={(v) => setTeam((t) => ({ ...t, name: v }))}
                placeholder={step === 1 ? "e.g. Warriors" : "e.g. Strikers"}
                placeholderTextColor={GRAY}
                style={s.input}
                maxLength={40}
              />

              {/* ── Photo ────────────────────────────────────────────── */}
              <Text style={[s.label, { marginTop: 18 }]}>Team photo</Text>
              <View style={s.photoRow}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={pickTeamPhoto}
                  disabled={uploading !== null}
                  style={[s.photoSlot, !team.photoUrl && s.photoSlotEmpty]}
                  accessibilityRole="button"
                  accessibilityLabel={team.photoUrl ? "Change team photo" : "Add team photo"}
                >
                  {uploading === which ? (
                    <ActivityIndicator color={GREEN} />
                  ) : team.photoUrl ? (
                    <>
                      <Image source={{ uri: cldThumb(team.photoUrl, 200) }} style={s.photoImg} />
                      <View style={s.photoBadge}>
                        <Ionicons name="camera" size={12} color="#FFFFFF" />
                      </View>
                    </>
                  ) : (
                    <>
                      <Ionicons name="image-outline" size={24} color={GREEN_DARK} />
                      <View style={s.photoBadge}>
                        <Ionicons name="add" size={14} color="#FFFFFF" />
                      </View>
                    </>
                  )}
                </TouchableOpacity>

                <View style={{ flex: 1, minWidth: 0 }}>
                  <TouchableOpacity onPress={pickTeamPhoto} disabled={uploading !== null}>
                    <Text style={s.photoAction}>
                      {team.photoUrl ? "Change photo" : "Add team photo"}
                    </Text>
                  </TouchableOpacity>
                  <Text style={s.photoHint}>
                    {team.photoUrl
                      ? "This photo shows on the match screen and scorecard."
                      : "Upload your own team photo or crest. Without one, the team initials are used."}
                  </Text>
                  {!!team.photoUrl && (
                    <TouchableOpacity
                      onPress={() => setTeam((t) => ({ ...t, photoUrl: null }))}
                      hitSlop={8}
                    >
                      <Text style={s.photoRemove}>Remove photo</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              {/* Badge picker only matters while there is no photo */}
              {!team.photoUrl && (
                <TeamBadgePicker
                  iconName={team.iconName}
                  iconColor={team.iconColor}
                  onChange={(icon, color) =>
                    setTeam((t) => ({ ...t, iconName: icon, iconColor: color }))
                  }
                  previewName={team.name || (step === 1 ? "Team A" : "Team B")}
                />
              )}

              {/* ── Squad ────────────────────────────────────────────── */}
              <View style={s.squadHead}>
                <Text style={s.label}>
                  Players{team.players.length ? ` (${team.players.length})` : ""}
                </Text>
                {!!team.players.length && (
                  <Text style={s.squadHint}>
                    {team.captainId ? "Captain set" : "Tap the ribbon to set a captain"}
                  </Text>
                )}
              </View>

              {team.players.length === 0 && (
                <Text style={s.emptySquad}>
                  No players yet. Add them now, or leave it and add them later.
                </Text>
              )}

              {team.players.map((p, i) => {
                const isCap = p.id === team.captainId;
                const d = cleanPhone(p.phone);
                return (
                  <View key={p.id} style={s.playerCard}>
                    <View style={s.playerRow}>
                      <Text style={s.playerNo}>{i + 1}</Text>
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <TextInput
                          value={p.name}
                          onChangeText={(v) => setPlayerName(p.id, v)}
                          placeholder={`Player ${i + 1} name`}
                          placeholderTextColor={GRAY}
                          style={s.playerInput}
                          maxLength={40}
                        />
                        <View style={s.phoneRow}>
                          <Ionicons name="call-outline" size={14} color={GRAY} />
                          <TextInput
                            value={p.phone}
                            onChangeText={(v) => setPlayerPhone(p.id, v)}
                            placeholder="Mobile number"
                            placeholderTextColor={GRAY}
                            style={s.phoneInput}
                            keyboardType="phone-pad"
                            maxLength={16}
                          />
                        </View>
                      </View>
                      <TouchableOpacity
                        onPress={() => makeCaptain(p.id)}
                        hitSlop={8}
                        style={[s.capBtn, isCap && s.capBtnOn]}
                        accessibilityRole="button"
                        accessibilityLabel={isCap ? "Captain" : "Set as captain"}
                      >
                        <Ionicons
                          name={isCap ? "ribbon" : "ribbon-outline"}
                          size={17}
                          color={isCap ? "#FFFFFF" : GRAY}
                        />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => removePlayer(p.id)} hitSlop={8}>
                        <Ionicons name="close-circle" size={20} color="#D1D5DB" />
                      </TouchableOpacity>
                    </View>

                    {p.linkState === "searching" && (
                      <Text style={s.linkNote}>Checking PlayOn…</Text>
                    )}
                    {p.linkState === "found" && p.link && (
                      <Text style={[s.linkNote, s.linkFound]}>
                        {p.link.isPlaceholder
                          ? "Already added by a host. Stats go to the same profile."
                          : `On PlayOn${[p.link.city, p.link.sport].filter(Boolean).length ? ` · ${[p.link.city, p.link.sport].filter(Boolean).join(" · ")}` : ""}. Stats go to this profile.`}
                      </Text>
                    )}
                    {p.linkState === "new" && (
                      <Text style={s.linkNote}>
                        Not on PlayOn yet. A profile is kept for this number and handed over when they sign up.
                      </Text>
                    )}
                    {p.linkState === "idle" && !!p.phone.trim() && !isTenDigits(d) && (
                      <Text style={[s.linkNote, s.linkWarn]}>Enter a 10-digit mobile number.</Text>
                    )}
                  </View>
                );
              })}

              <View style={s.addRow}>
                <TouchableOpacity style={[s.addPlayer, { flex: 1 }]} activeOpacity={0.85} onPress={addPlayer}>
                  <Ionicons name="add" size={17} color={GREEN_DARK} />
                  <Text style={s.addPlayerTxt}>Add player</Text>
                </TouchableOpacity>
                {Platform.OS !== "web" && (
                  <TouchableOpacity style={[s.addPlayer, s.addContacts, { flex: 1 }]} activeOpacity={0.85} onPress={openContacts}>
                    <Ionicons name="people-outline" size={17} color={GREEN_DARK} />
                    <Text style={s.addPlayerTxt}>From contacts</Text>
                  </TouchableOpacity>
                )}
              </View>
            </>
          ) : (
            <>
              {/* ── Sport ────────────────────────────────────────────── */}
              <Text style={s.label}>Sport *</Text>
              <View style={s.chipRow}>
                {SPORTS.map((sp) => {
                  const active = sp === sport;
                  return (
                    <TouchableOpacity
                      key={sp}
                      style={[s.chip, active && s.chipActive]}
                      onPress={() => setSport(sp)}
                      activeOpacity={0.8}
                    >
                      <Text style={[s.chipTxt, active && s.chipTxtActive]}>{sp}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              {/* ── Date ─────────────────────────────────────────────── */}
              <Text style={[s.label, { marginTop: 4 }]}>Date *</Text>
              <TextInput
                value={date}
                onChangeText={setDate}
                placeholder="e.g. 30 Aug 2026"
                placeholderTextColor={GRAY}
                style={s.input}
                maxLength={30}
              />
              <View style={s.dateRow}>
                <Text style={s.dateHint}>Today's date is filled in</Text>
                {date.trim() !== todayLabel() && (
                  <TouchableOpacity onPress={() => setDate(todayLabel())} hitSlop={8}>
                    <Text style={s.dateReset}>Reset to today</Text>
                  </TouchableOpacity>
                )}
              </View>

              {/* ── Time ─────────────────────────────────────────────── */}
              <View style={{ flexDirection: "row", gap: 12, marginTop: 14 }}>
                <View style={{ flex: 1 }}>
                  <Text style={s.label}>Start time</Text>
                  <TextInput
                    value={startTime}
                    onChangeText={setStartTime}
                    placeholder="4:00 PM"
                    placeholderTextColor={GRAY}
                    style={s.input}
                    maxLength={12}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={s.label}>End time</Text>
                  <TextInput
                    value={endTime}
                    onChangeText={setEndTime}
                    placeholder="6:00 PM"
                    placeholderTextColor={GRAY}
                    style={s.input}
                    maxLength={12}
                  />
                </View>
              </View>

              {/* ── Venue ────────────────────────────────────────────── */}
              <Text style={[s.label, { marginTop: 14 }]}>Venue (optional)</Text>
              <TextInput
                value={venue}
                onChangeText={setVenue}
                placeholder="e.g. LV Turf, Chitra"
                placeholderTextColor={GRAY}
                style={s.input}
                maxLength={60}
              />

              {/* ── Recap ────────────────────────────────────────────── */}
              <View style={s.recap}>
                <RecapSide team={teamA} fallback="Team A" />
                <Text style={s.recapVs}>VS</Text>
                <RecapSide team={teamB} fallback="Team B" />
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>

      {/* ── Bottom action ──────────────────────────────────────────────── */}
      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 10) + 8 }]}>
        {step === 3 ? (
          <TouchableOpacity
            collapsable={false}
            style={[s.cta, saving && { opacity: 0.7 }]}
            onPress={handleCreate}
            disabled={saving}
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Ionicons name="flash" size={18} color="#fff" />
                <Text style={s.ctaTxt}>Create match</Text>
              </>
            )}
          </TouchableOpacity>
        ) : (
          <TouchableOpacity style={s.cta} onPress={goNext} activeOpacity={0.85}>
            <Text style={s.ctaTxt}>{step === 1 ? "Next — Team B" : "Next — match details"}</Text>
            <Ionicons name="arrow-forward" size={18} color="#fff" />
          </TouchableOpacity>
        )}
      </View>
    </SafeAreaView>
  );
}

// ── One side of the final recap ──────────────────────────────────────────────
function RecapSide({ team, fallback }: { team: Team; fallback: string }) {
  const squad = team.players.filter((p) => p.name.trim() !== "");
  const cap = team.players.find((p) => p.id === team.captainId && p.name.trim() !== "");
  return (
    <View style={s.recapSide}>
      {team.photoUrl ? (
        <Image source={{ uri: cldThumb(team.photoUrl, 160) }} style={s.recapPhoto} />
      ) : (
        <TeamAvatar
          name={team.name || fallback}
          iconName={team.iconName}
          iconColor={team.iconColor}
          size={50}
        />
      )}
      <Text style={s.recapName} numberOfLines={1}>{team.name || fallback}</Text>
      <Text style={s.recapMeta} numberOfLines={1}>
        {squad.length ? `${squad.length} player${squad.length === 1 ? "" : "s"}` : "No players added"}
      </Text>
      {!!cap && <Text style={s.recapCap} numberOfLines={1}>C · {cap.name.trim()}</Text>}
    </View>
  );
}

// ── Styles ───────────────────────────────────────────────────────────────────
const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: PAGE_BG },

  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 10,
    backgroundColor: PAGE_BG,
  },
  backBtn: {
    width: 36, height: 36, borderRadius: 18,
    alignItems: "center", justifyContent: "center",
    backgroundColor: CARD, flexShrink: 0,
  },
  headerTitle: { fontSize: 20, fontWeight: "800", color: DARK },
  headerSub:   { fontSize: 12.5, color: GRAY, marginTop: 1 },

  steps: { flexDirection: "row", gap: 6, paddingHorizontal: 16, paddingBottom: 12 },
  stepBar:   { flex: 1, height: 3, borderRadius: 2, backgroundColor: "#DDE1E6" },
  stepBarOn: { backgroundColor: GREEN },

  label: { fontSize: 13, fontWeight: "700", color: DARK, marginBottom: 7 },

  input: {
    backgroundColor: CARD,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E5E7EB",
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: DARK,
  },

  photoRow: { flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 6 },
  photoSlot: {
    width: 72, height: 72, borderRadius: 36,
    alignItems: "center", justifyContent: "center",
    backgroundColor: CARD, flexShrink: 0,
  },
  photoSlotEmpty: {
    backgroundColor: GREEN_TINT,
    borderWidth: 1.5, borderColor: "#A7E3BF", borderStyle: "dashed",
  },
  photoBadge: {
    position: "absolute", right: -2, bottom: -2,
    width: 24, height: 24, borderRadius: 12, backgroundColor: GREEN,
    borderWidth: 2, borderColor: PAGE_BG,
    alignItems: "center", justifyContent: "center",
  },
  photoImg:    { width: 72, height: 72, borderRadius: 36 },
  photoAction: { fontSize: 14.5, fontWeight: "700", color: GREEN_DARK },
  photoHint:   { fontSize: 12, color: GRAY, marginTop: 3, lineHeight: 17 },
  photoRemove: { fontSize: 12.5, fontWeight: "600", color: "#B91C1C", marginTop: 6 },

  squadHead: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    marginTop: 20,
  },
  squadHint:  { fontSize: 11.5, color: GRAY, marginBottom: 7 },
  emptySquad: { fontSize: 12.5, color: GRAY, lineHeight: 18, marginBottom: 10 },

  playerCard: {
    backgroundColor: CARD, borderRadius: 12,
    borderWidth: 1, borderColor: LINE,
    paddingLeft: 12, paddingRight: 10, paddingVertical: 6,
    marginBottom: 8,
  },
  playerRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  playerNo:    { width: 16, fontSize: 12, fontWeight: "700", color: GRAY },
  playerInput: { minWidth: 0, fontSize: 15, color: DARK, paddingVertical: 6 },
  phoneRow: {
    flexDirection: "row", alignItems: "center", gap: 6,
    borderTopWidth: 1, borderTopColor: "#F1F2F4",
  },
  phoneInput: { flex: 1, minWidth: 0, fontSize: 14, color: DARK, paddingVertical: 6 },
  linkNote:  { fontSize: 11.5, color: GRAY, marginLeft: 24, marginTop: 2, marginBottom: 4, lineHeight: 16 },
  linkFound: { color: GREEN_DARK, fontWeight: "600" },
  linkWarn:  { color: "#B91C1C" },
  addRow: { flexDirection: "row", gap: 8 },
  addContacts: { backgroundColor: CARD },
  capBtn: {
    width: 32, height: 32, borderRadius: 16,
    alignItems: "center", justifyContent: "center",
    backgroundColor: "#F3F4F6", flexShrink: 0,
  },
  capBtnOn: { backgroundColor: GREEN },

  addPlayer: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 6,
    backgroundColor: GREEN_TINT, borderRadius: 12,
    borderWidth: 1, borderColor: "#BBF7D0",
    paddingVertical: 12, marginTop: 2,
  },
  addPlayerTxt: { fontSize: 14, fontWeight: "700", color: GREEN_DARK },

  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 18 },
  chip: {
    paddingHorizontal: 14, paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: CARD,
    borderWidth: 1, borderColor: "#E5E7EB",
  },
  chipActive:    { backgroundColor: GREEN, borderColor: GREEN },
  chipTxt:       { fontSize: 13, fontWeight: "700", color: "#6B7280" },
  chipTxtActive: { color: "#fff" },

  dateRow: {
    flexDirection: "row", alignItems: "center", justifyContent: "space-between",
    marginTop: 6,
  },
  dateHint:  { fontSize: 12, color: AMBER, fontWeight: "600" },
  dateReset: { fontSize: 12.5, fontWeight: "700", color: GREEN_DARK },

  recap: {
    flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between",
    backgroundColor: CARD, borderRadius: 16,
    borderWidth: 1, borderColor: LINE,
    padding: 16, marginTop: 22,
  },
  recapSide:  { flex: 1, alignItems: "center", gap: 6 },
  recapPhoto: { width: 50, height: 50, borderRadius: 25 },
  recapName:  { fontSize: 13.5, fontWeight: "700", color: DARK, textAlign: "center" },
  recapMeta:  { fontSize: 11.5, color: GRAY },
  recapCap:   { fontSize: 11, fontWeight: "700", color: GREEN_DARK },
  recapVs:    { fontSize: 12, fontWeight: "800", color: GRAY, paddingHorizontal: 8, paddingTop: 18 },

  footer: {
    paddingHorizontal: 16, paddingTop: 10,
    backgroundColor: PAGE_BG,
    borderTopWidth: 1, borderTopColor: LINE,
  },
  cta: {
    flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    backgroundColor: GREEN, borderRadius: 14, paddingVertical: 15,
  },
  ctaTxt: { fontSize: 15.5, fontWeight: "800", color: "#fff" },
});

// =============================================================================
// Contact picker — search, tick many, add them all at once.
// Only names and numbers are read, and only after the host agreed above.
// =============================================================================
type PickRow = { key: string; name: string; phone: string };

function ContactPicker({
  visible, onClose, onAdd,
}: {
  visible: boolean;
  onClose: () => void;
  onAdd: (picked: { name: string; phone: string }[]) => void;
}) {
  const insets = useSafeAreaInsets();
  const [rows, setRows]       = useState<PickRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [q, setQ]             = useState("");
  const [picked, setPicked]   = useState<Record<string, boolean>>({});

  React.useEffect(() => {
    if (!visible) return;
    setQ(""); setPicked({});
    let alive = true;
    (async () => {
      setLoading(true);
      try {
        const { data } = await Contacts.getContactsAsync({
          fields: [Contacts.Fields.PhoneNumbers],
          sort: Contacts.SortTypes.FirstName,
        });
        const seen = new Set<string>();
        const out: PickRow[] = [];
        (data || []).forEach((c: any) => {
          (c.phoneNumbers || []).forEach((n: any) => {
            const d = cleanPhone(n.number || n.digits || "");
            if (!isTenDigits(d) || seen.has(d)) return;   // mobile numbers only, once each
            seen.add(d);
            out.push({ key: d, name: (c.name || "").trim() || d, phone: d });
          });
        });
        if (alive) setRows(out);
      } catch (e) {
        console.warn("read contacts", e);
        if (alive) setRows([]);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => { alive = false; };
  }, [visible]);

  const list = React.useMemo(() => {
    const t = q.trim().toLowerCase();
    const digits = t.replace(/\D/g, "");
    if (!t) return rows;
    return rows.filter((r) => r.name.toLowerCase().includes(t) || (!!digits && r.phone.includes(digits)));
  }, [rows, q]);

  const count = Object.values(picked).filter(Boolean).length;
  const toggle = (k: string) => setPicked((p) => ({ ...p, [k]: !p[k] }));
  const confirm = () => onAdd(rows.filter((r) => picked[r.key]).map((r) => ({ name: r.name, phone: r.phone })));

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[cp.root, { paddingTop: insets.top }]}>
        <View style={cp.header}>
          <TouchableOpacity onPress={onClose} hitSlop={10} style={cp.back}>
            <Ionicons name="close" size={22} color={DARK} />
          </TouchableOpacity>
          <Text style={cp.title}>Pick players</Text>
        </View>

        <View style={cp.search}>
          <Ionicons name="search-outline" size={17} color={GRAY} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search name or number"
            placeholderTextColor={GRAY}
            style={cp.searchInput}
            autoCorrect={false}
          />
          {!!q && (
            <TouchableOpacity onPress={() => setQ("")} hitSlop={8}>
              <Ionicons name="close-circle" size={17} color={GRAY} />
            </TouchableOpacity>
          )}
        </View>

        {loading ? (
          <View style={cp.center}><ActivityIndicator color={GREEN} /></View>
        ) : (
          <FlatList
            data={list}
            keyExtractor={(r) => r.key}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={30}
            ListEmptyComponent={
              <Text style={cp.empty}>{rows.length ? "No contact matches that search." : "No mobile numbers found in your contacts."}</Text>
            }
            renderItem={({ item }) => {
              const on = !!picked[item.key];
              return (
                <TouchableOpacity style={cp.row} activeOpacity={0.7} onPress={() => toggle(item.key)}>
                  <View style={[cp.box, on && cp.boxOn]}>
                    {on && <Ionicons name="checkmark" size={15} color="#FFFFFF" />}
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={cp.name} numberOfLines={1}>{item.name}</Text>
                    <Text style={cp.phone}>{item.phone.slice(0, 5)} {item.phone.slice(5)}</Text>
                  </View>
                </TouchableOpacity>
              );
            }}
          />
        )}

        <View style={[cp.footer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          <TouchableOpacity
            collapsable={false}
            style={[cp.addBtn, count === 0 && { opacity: 0.45 }]}
            disabled={count === 0}
            activeOpacity={0.85}
            onPress={confirm}
          >
            <Text style={cp.addBtnTxt}>
              {count === 0 ? "Select players" : `Add ${count} player${count === 1 ? "" : "s"}`}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const cp = StyleSheet.create({
  root:   { flex: 1, backgroundColor: CARD },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  back:   { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center", backgroundColor: PAGE_BG },
  title:  { fontSize: 17, fontWeight: "800", color: DARK },
  search: {
    flexDirection: "row", alignItems: "center", gap: 8,
    marginHorizontal: 14, marginBottom: 6, paddingHorizontal: 12,
    height: 42, borderRadius: 21, backgroundColor: PAGE_BG,
  },
  searchInput: { flex: 1, fontSize: 14.5, color: DARK, padding: 0 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  empty:  { textAlign: "center", color: GRAY, fontSize: 13, paddingVertical: 40, paddingHorizontal: 30 },
  row: {
    flexDirection: "row", alignItems: "center", gap: 12,
    paddingHorizontal: 16, paddingVertical: 11,
    borderBottomWidth: 1, borderBottomColor: "#F1F2F4",
  },
  box: {
    width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: "#C9CED6",
    alignItems: "center", justifyContent: "center",
  },
  boxOn:  { backgroundColor: GREEN, borderColor: GREEN },
  name:   { fontSize: 15, fontWeight: "600", color: DARK },
  phone:  { fontSize: 12.5, color: GRAY, marginTop: 2 },
  footer: { paddingHorizontal: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: LINE, backgroundColor: CARD },
  addBtn: { height: 50, borderRadius: 14, backgroundColor: GREEN, alignItems: "center", justifyContent: "center" },
  addBtnTxt: { fontSize: 15.5, fontWeight: "800", color: "#FFFFFF" },
});
