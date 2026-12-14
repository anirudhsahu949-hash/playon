/**
 * app/(owner)/snooker-tables.tsx — the club owner's daily screen, one file.
 *
 * WHAT IT IS
 * A grid: one row per table, one box per half hour of that day.
 *   white/empty = free · blue = booked from the app · red = blocked by the owner
 *   grey = already gone
 *
 * WHAT THE OWNER CAN DO
 *   tap a BOOKED box   → who booked it, when, how much, and a call button
 *   tap FREE boxes     → select as many as you like, then Block them
 *                        (one table at a time, or every table at once)
 *   tap a BLOCKED box  → unblock it
 *
 * WHY BLOCKING MATTERS
 * A club takes walk-ins all day. If Table 2 is busy with someone who walked in,
 * the owner blocks it — and the player's booking screen stops counting that
 * table as free straight away, because it counts each table separately.
 *
 * WHAT IT DOESN'T DO (on purpose)
 * No offline booking, no bill, no timer. The owner sees app bookings and
 * blocks tables — that's it, as decided.
 *
 * Blocks are written to `blockedSlots` with a `tableId`, the same collection
 * the turf Block Slots screen uses. A block with NO tableId (made from the old
 * turf screen) blocks the WHOLE club — utils/snooker.ts already reads it that way.
 */
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity, Modal,
  ActivityIndicator, Alert, StatusBar, RefreshControl, Linking, Dimensions,
} from "react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { auth, db } from "../../firebaseConfig";
import {
  collection, query, where, getDocs, addDoc, deleteDoc, updateDoc,
  doc, serverTimestamp,
} from "firebase/firestore";
import {
  BusyDoc, SnookerTable,
  tablesOf, groupsOf, groupById, openHour, closeHour, stepMinutes,
  fmtShort, fmtTime, rangesOf, dateKeyOf, clubDayOf, nowOnClubDay,
} from "../../utils/snooker";

const { width: SW } = Dimensions.get("window");

// ── Owner app palette (dark, same accents as the owner home screen) ─────────
const BG      = "#0D1117";
const CARD    = "#161B22";
const CARD2   = "#1C2128";
const BORDER  = "#30363D";
const TEXT    = "#E6EDF3";
const SUB     = "#8B949E";
const MUTED   = "#6E7681";
const GREEN   = "#3FB950";
const BLUE    = "#58A6FF";
const RED     = "#F85149";
const ORANGE  = "#FFA500";

const NAME_W = 84;   // the fixed left column
const CELL_W = 56;
const CELL_H = 44;
const DAYS   = 7;

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

type CellState = "free" | "booked" | "blocked" | "past";

type Cell = {
  key: string;          // `${tableId}|${start}`
  tableId: string;
  tableName: string;
  start: number;
  state: CellState;
  doc?: BusyDoc;        // the booking or block sitting on this cell
};

export default function SnookerTablesScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const [clubs,   setClubs]   = useState<any[]>([]);
  const [clubIdx, setClubIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [dayIndex, setDayIndex] = useState(0);
  const [docs,     setDocs]     = useState<BusyDoc[]>([]);
  const [loadingDay, setLoadingDay] = useState(false);

  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy,     setBusy]     = useState(false);

  const [openBooking, setOpenBooking] = useState<BusyDoc | null>(null);

  const club = clubs[clubIdx] || null;

  // ── Load this owner's snooker clubs ───────────────────────────────────────
  const loadClubs = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) { setLoading(false); return; }
    try {
      const snap = await getDocs(query(collection(db, "turfs"), where("ownerId", "==", uid)));
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) }))
        .filter((t: any) => t.venueType === "snooker");
      setClubs(list);
      setClubIdx((i) => (i < list.length ? i : 0));
    } catch (e) {
      console.error("owner snooker clubs error:", e);
      Alert.alert("Error", "Could not load your clubs. Pull down to try again.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { loadClubs(); }, [loadClubs]);

  // ── The days the owner can look at ────────────────────────────────────────
  const days = useMemo(() => {
    if (!club) return [];
    const base = clubDayOf(club);
    return Array.from({ length: DAYS }, (_, i) => {
      const d = new Date(base);
      d.setDate(d.getDate() + i);
      return d;
    });
  }, [club]);

  const date    = days[dayIndex] || null;
  const dateKey = date ? dateKeyOf(date) : "";

  // ── Load that day's bookings + blocks ─────────────────────────────────────
  const loadDay = useCallback(async () => {
    if (!club || !dateKey) return;
    setLoadingDay(true);
    try {
      const [b, bl] = await Promise.all([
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
      setDocs([
        ...b.docs.map((d) => ({ id: d.id, _kind: "booking", ...(d.data() as any) })),
        ...bl.docs.map((d) => ({ id: d.id, _kind: "block", ...(d.data() as any) })),
      ]);
    } catch (e) {
      console.error("owner snooker day error:", e);
      Alert.alert("Couldn't load the day", "Please check your internet and try again.");
      setDocs([]);
    } finally {
      setLoadingDay(false);
    }
  }, [club, dateKey]);

  useEffect(() => { loadDay(); setSelected(new Set()); }, [loadDay]);

  // ── Build the grid ────────────────────────────────────────────────────────
  const tables = useMemo<SnookerTable[]>(() => (club ? tablesOf(club) : []), [club]);

  const times = useMemo<number[]>(() => {
    if (!club) return [];
    const open = openHour(club), close = closeHour(club), step = stepMinutes(club) / 60;
    const out: number[] = [];
    for (let t = open; t < close - 1e-9; t += step) out.push(Number(t.toFixed(3)));
    return out;
  }, [club]);

  const nowHour = useMemo(() => (club ? nowOnClubDay(club) : 0), [club]);
  const isToday = dayIndex === 0;

  const grid = useMemo<Cell[][]>(() => {
    if (!club) return [];
    const step = stepMinutes(club) / 60;

    // Pre-compute every doc's ranges once, and whether it is club-wide.
    const prepared = docs
      .filter((d) => d.status !== "cancelled")
      .filter((d) => !(d.pending === true && !d.tableId))
      .map((d) => ({
        doc: d,
        ranges: rangesOf(d, club),
        tableId: d.tableId ? String(d.tableId) : null,   // null = whole club
        isBlock: (d as any)._kind === "block",
      }));

    return tables.map((tb) =>
      times.map((t) => {
        const end = t + step;
        const hit = prepared.find(
          (p) =>
            (p.tableId === null || p.tableId === tb.id) &&
            p.ranges.some((r) => t < r.end - 1e-9 && r.start < end - 1e-9),
        );

        let state: CellState;
        if (hit)                              state = hit.isBlock ? "blocked" : "booked";
        else if (isToday && t < nowHour)      state = "past";
        else                                  state = "free";

        return {
          key: `${tb.id}|${t}`,
          tableId: tb.id,
          tableName: tb.name,
          start: t,
          state,
          doc: hit?.doc,
        };
      }),
    );
  }, [club, tables, times, docs, isToday, nowHour]);

  const counts = useMemo(() => {
    let booked = 0, blocked = 0, free = 0;
    grid.forEach((row) => row.forEach((c) => {
      if (c.state === "booked")  booked += 1;
      else if (c.state === "blocked") blocked += 1;
      else if (c.state === "free")    free += 1;
    }));
    return { booked, blocked, free };
  }, [grid]);

  const dayBookings = useMemo(
    () => docs
      .filter((d) => (d as any)._kind === "booking" && d.status !== "cancelled")
      .sort((a, b) => {
        const ra = rangesOf(a, club)[0]?.start ?? 0;
        const rb = rangesOf(b, club)[0]?.start ?? 0;
        return ra - rb;
      }),
    [docs, club],
  );

  // ── Tapping a cell ────────────────────────────────────────────────────────
  const onCell = (c: Cell) => {
    if (c.state === "past") return;

    if (c.state === "booked") { setOpenBooking(c.doc || null); return; }

    if (c.state === "blocked") { confirmUnblock(c); return; }

    setSelected((prev) => {
      const next = new Set(prev);
      next.has(c.key) ? next.delete(c.key) : next.add(c.key);
      return next;
    });
  };

  // ── Block the selected cells ──────────────────────────────────────────────
  const blockSelected = async () => {
    if (!club || selected.size === 0) return;
    const uid = auth.currentUser?.uid;
    if (!uid) return;

    // Group the chosen boxes by table, so each table gets one tidy block doc.
    const byTable = new Map<string, { name: string; starts: number[] }>();
    selected.forEach((key) => {
      const [tableId, startStr] = key.split("|");
      const tb = tables.find((x) => x.id === tableId);
      if (!tb) return;
      if (!byTable.has(tableId)) byTable.set(tableId, { name: tb.name, starts: [] });
      byTable.get(tableId)!.starts.push(Number(startStr));
    });

    const step = stepMinutes(club) / 60;
    const lines = [...byTable.entries()].map(([, v]) => {
      const sorted = [...v.starts].sort((a, b) => a - b);
      return `${v.name}: ${sorted.length} × ${Math.round(step * 60)} min`;
    });

    Alert.alert(
      "Block these?",
      `${lines.join("\n")}\n\nPlayers won't be able to book them.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Block",
          style: "destructive",
          onPress: async () => {
            setBusy(true);
            try {
              await Promise.all([...byTable.entries()].map(([tableId, v]) => {
                const slots = [...v.starts]
                  .sort((a, b) => a - b)
                  .map((t) => `${fmtTime(t)} - ${fmtTime(t + step)}`);
                return addDoc(collection(db, "blockedSlots"), {
                  turfId:    club.id,
                  turfName:  club.name || "",
                  ownerId:   uid,
                  date:      dateKey,
                  slots,
                  tableId,
                  tableName: v.name,
                  type:      "block",
                  createdAt: serverTimestamp(),
                });
              }));
              setSelected(new Set());
              await loadDay();
            } catch (e: any) {
              console.error("block error:", e);
              Alert.alert("Couldn't block", e?.message || "Please try again.");
            } finally {
              setBusy(false);
            }
          },
        },
      ],
    );
  };

  // ── Unblock one box ───────────────────────────────────────────────────────
  const confirmUnblock = (c: Cell) => {
    const d = c.doc;
    if (!d?.id || !club) return;
    const step = stepMinutes(club) / 60;
    const label = `${fmtTime(c.start)} - ${fmtTime(c.start + step)}`;
    const slots: string[] = Array.isArray(d.slots) ? d.slots : [];
    const wholeClub = !d.tableId;
    const exact = slots.includes(label);

    const body = wholeClub
      ? "This block covers every table (it was made from the turf Block Slots screen). Removing it frees all of them for this time."
      : exact && slots.length > 1
        ? `${c.tableName} · ${label} will open up again. The rest of this block stays.`
        : `${c.tableName} · this block will be removed and the time will open up again.`;

    Alert.alert("Unblock?", body, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Unblock",
        onPress: async () => {
          setBusy(true);
          try {
            if (exact && slots.length > 1) {
              await updateDoc(doc(db, "blockedSlots", d.id!), {
                slots: slots.filter((s) => s !== label),
              });
            } else {
              await deleteDoc(doc(db, "blockedSlots", d.id!));
            }
            await loadDay();
          } catch (e: any) {
            console.error("unblock error:", e);
            Alert.alert("Couldn't unblock", e?.message || "Please try again.");
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  const callCustomer = (phone?: string) => {
    const p = String(phone || "").replace(/\D/g, "");
    if (!p) return Alert.alert("No number", "This booking has no phone number.");
    Linking.openURL(`tel:${p}`).catch(() => Alert.alert("Couldn't call", `Dial ${p} instead.`));
  };

  // ── Loading / empty ───────────────────────────────────────────────────────
  if (loading) {
    return (
      <SafeAreaView style={s.center}>
        <StatusBar barStyle="light-content" backgroundColor={BG} />
        <ActivityIndicator size="large" color={GREEN} />
        <Text style={s.centerTxt}>Loading your tables…</Text>
      </SafeAreaView>
    );
  }

  if (clubs.length === 0) {
    return (
      <SafeAreaView style={s.center}>
        <StatusBar barStyle="light-content" backgroundColor={BG} />
        <Ionicons name="grid-outline" size={46} color={MUTED} />
        <Text style={s.centerTitle}>No snooker club yet</Text>
        <Text style={s.centerTxt}>
          This screen shows your snooker or pool tables. Ask PlayOn to add your club first.
        </Text>
        <TouchableOpacity style={s.centerBtn} onPress={() => router.back()}>
          <Text style={s.centerBtnTxt}>Go back</Text>
        </TouchableOpacity>
      </SafeAreaView>
    );
  }

  const step = club ? stepMinutes(club) / 60 : 0.5;

  return (
    <View style={s.root}>
      <StatusBar barStyle="light-content" backgroundColor={BG} />

      {/* ══ HEADER ══ */}
      <View style={[s.header, { paddingTop: insets.top + 12 }]}>
        {/* This screen is the club owner's HOME, so a back arrow would drop them
            out of the app. Profile instead — that's where logout lives. */}
        <TouchableOpacity
          style={s.backBtn}
          onPress={() => router.push("/(owner)/profile" as any)}
          accessibilityLabel="Profile"
        >
          <Ionicons name="person-outline" size={19} color={TEXT} />
        </TouchableOpacity>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={s.hTitle} numberOfLines={1}>My Tables</Text>
          <Text style={s.hSub} numberOfLines={1}>{club?.name || ""}</Text>
        </View>
        <TouchableOpacity style={s.backBtn} onPress={loadDay} accessibilityLabel="Refresh">
          {loadingDay
            ? <ActivityIndicator size="small" color={SUB} />
            : <Ionicons name="refresh" size={18} color={SUB} />}
        </TouchableOpacity>
      </View>

      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: insets.bottom + (selected.size > 0 ? 120 : 28) }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => { setRefreshing(true); loadClubs(); loadDay(); }}
            tintColor={SUB}
          />
        }
      >
        {/* ══ CLUB SWITCHER (only when there's more than one) ══ */}
        {clubs.length > 1 && (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.clubRow}>
            {clubs.map((c, i) => {
              const on = i === clubIdx;
              return (
                <TouchableOpacity
                  key={c.id}
                  style={[s.clubChip, on && s.clubChipOn]}
                  onPress={() => { setClubIdx(i); setDayIndex(0); }}
                >
                  <Text style={[s.clubChipTxt, on && s.clubChipTxtOn]} numberOfLines={1}>
                    {c.name || "Club"}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {/* ══ DAYS ══ */}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.dayRow}>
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
                  {i === 0 ? "TODAY" : DOW[d.getDay()].toUpperCase()}
                </Text>
                <Text style={[s.dayNum, on && s.dayTxtOn]}>{d.getDate()}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* ══ COUNTS ══ */}
        <View style={s.countRow}>
          <View style={s.countBox}>
            <Text style={[s.countNum, { color: BLUE }]}>{counts.booked}</Text>
            <Text style={s.countLbl}>BOOKED</Text>
          </View>
          <View style={s.countBox}>
            <Text style={[s.countNum, { color: RED }]}>{counts.blocked}</Text>
            <Text style={s.countLbl}>BLOCKED</Text>
          </View>
          <View style={s.countBox}>
            <Text style={[s.countNum, { color: GREEN }]}>{counts.free}</Text>
            <Text style={s.countLbl}>FREE</Text>
          </View>
        </View>

        {/* ══ LEGEND ══ */}
        <View style={s.legend}>
          <View style={s.legItem}><View style={[s.legDot, { backgroundColor: CARD2, borderColor: BORDER }]} /><Text style={s.legTxt}>Free</Text></View>
          <View style={s.legItem}><View style={[s.legDot, { backgroundColor: "rgba(88,166,255,0.22)", borderColor: BLUE }]} /><Text style={s.legTxt}>Booked</Text></View>
          <View style={s.legItem}><View style={[s.legDot, { backgroundColor: "rgba(248,81,73,0.22)", borderColor: RED }]} /><Text style={s.legTxt}>Blocked</Text></View>
          <View style={s.legItem}><View style={[s.legDot, { backgroundColor: "#15191F", borderColor: "#24292F" }]} /><Text style={s.legTxt}>Over</Text></View>
        </View>

        {/* ══ THE GRID ══ */}
        {tables.length === 0 ? (
          <View style={s.emptyCard}>
            <Text style={s.emptyTxt}>No tables saved for this club yet.</Text>
          </View>
        ) : (
          <View style={s.gridWrap}>
            {/* fixed table-name column */}
            <View style={{ width: NAME_W }}>
              <View style={[s.nameCell, s.headCell]}>
                <Text style={s.headTxt}>Table</Text>
              </View>
              {tables.map((tb) => {
                const g = groupById(club, tb.groupId);
                return (
                  <View key={tb.id} style={s.nameCell}>
                    <Text style={s.nameTxt} numberOfLines={1}>{tb.name}</Text>
                    <Text style={s.nameSub} numberOfLines={1}>
                      {g ? `₹${g.pricePerHour}` : ""}
                    </Text>
                  </View>
                );
              })}
            </View>

            {/* scrolling hours */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View>
                <View style={{ flexDirection: "row" }}>
                  {times.map((t) => (
                    <View key={t} style={[s.cell, s.headCell]}>
                      <Text style={s.headTxt} numberOfLines={1}>{fmtShort(t)}</Text>
                    </View>
                  ))}
                </View>

                {grid.map((row, ri) => (
                  <View key={tables[ri]?.id || ri} style={{ flexDirection: "row" }}>
                    {row.map((c) => {
                      const on = selected.has(c.key);
                      return (
                        <TouchableOpacity
                          key={c.key}
                          style={[
                            s.cell,
                            c.state === "free"    && s.cellFree,
                            c.state === "booked"  && s.cellBooked,
                            c.state === "blocked" && s.cellBlocked,
                            c.state === "past"    && s.cellPast,
                            on && s.cellSelected,
                          ]}
                          onPress={() => onCell(c)}
                          disabled={c.state === "past" || busy}
                          activeOpacity={0.8}
                          accessibilityLabel={`${c.tableName} ${fmtShort(c.start)} ${c.state}`}
                        >
                          {c.state === "booked" && <Ionicons name="person" size={13} color={BLUE} />}
                          {c.state === "blocked" && <Ionicons name="lock-closed" size={12} color={RED} />}
                          {on && <Ionicons name="checkmark" size={14} color="#fff" />}
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        <Text style={s.gridHint}>
          Tap empty boxes to block them · tap a blue box to see who booked it
        </Text>

        {/* ══ BOOKINGS OF THE DAY ══ */}
        <View style={s.listCard}>
          <Text style={s.listTitle}>
            {isToday ? "Today's bookings" : `Bookings · ${date ? `${DOW[date.getDay()]} ${date.getDate()}` : ""}`}
          </Text>

          {loadingDay ? (
            <ActivityIndicator size="small" color={SUB} style={{ marginTop: 14 }} />
          ) : dayBookings.length === 0 ? (
            <Text style={s.listEmpty}>No app bookings for this day yet.</Text>
          ) : (
            dayBookings.map((b) => {
              const r = rangesOf(b, club)[0];
              return (
                <TouchableOpacity
                  key={b.id}
                  style={s.bRow}
                  onPress={() => setOpenBooking(b)}
                  activeOpacity={0.8}
                >
                  <View style={s.bBar} />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.bTime}>
                      {r ? `${fmtShort(r.start)} – ${fmtShort(r.end)}` : b.startTime || "—"}
                      {b.tableName ? ` · ${b.tableName}` : ""}
                    </Text>
                    <Text style={s.bWho} numberOfLines={1}>
                      {b.userName || b.customerName || "Customer"}
                      {b.tableGroupLabel ? ` · ${b.tableGroupLabel}` : ""}
                    </Text>
                  </View>
                  <View style={{ alignItems: "flex-end" }}>
                    <Text style={s.bAmt}>₹{Number(b.totalAmount || 0)}</Text>
                    <Text style={[s.bPay, { color: Number(b.paidAmount || 0) > 0 ? GREEN : ORANGE }]}>
                      {Number(b.paidAmount || 0) > 0 ? "paid" : "collect"}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* ══ BLOCK BAR ══ */}
      {selected.size > 0 && (
        <View style={[s.actionBar, { paddingBottom: insets.bottom + 12 }]}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={s.actionCount}>{selected.size} selected</Text>
            <Text style={s.actionSub}>{Math.round(selected.size * step * 60)} min in total</Text>
          </View>
          <TouchableOpacity style={s.clearBtn} onPress={() => setSelected(new Set())} disabled={busy}>
            <Text style={s.clearTxt}>Clear</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.blockBtn} onPress={blockSelected} disabled={busy} activeOpacity={0.9}>
            {busy
              ? <ActivityIndicator size="small" color="#fff" />
              : <>
                  <Ionicons name="lock-closed" size={15} color="#fff" />
                  <Text style={s.blockTxt}>Block</Text>
                </>}
          </TouchableOpacity>
        </View>
      )}

      {/* ══ BOOKING DETAILS ══ */}
      <Modal visible={!!openBooking} transparent animationType="slide" onRequestClose={() => setOpenBooking(null)}>
        <View style={s.backdrop}>
          <View style={[s.sheet, { paddingBottom: insets.bottom + 16 }]}>
            <View style={s.handle} />
            {openBooking && (() => {
              const b = openBooking;
              const r = rangesOf(b, club)[0];
              const paid = Number(b.paidAmount || 0);
              const total = Number(b.totalAmount || 0);
              const phone = b.userPhone || b.phone || b.customerPhone;
              return (
                <>
                  <View style={s.sheetHead}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={s.sheetTitle} numberOfLines={1}>
                        {b.userName || b.customerName || "Customer"}
                      </Text>
                      <Text style={s.sheetSub}>
                        {b.tableName || "Table"}{b.tableGroupLabel ? ` · ${b.tableGroupLabel}` : ""}
                      </Text>
                    </View>
                    <TouchableOpacity style={s.closeBtn} onPress={() => setOpenBooking(null)}>
                      <Ionicons name="close" size={18} color={SUB} />
                    </TouchableOpacity>
                  </View>

                  <View style={s.detailBox}>
                    <View style={s.dRow}>
                      <Text style={s.dKey}>Time</Text>
                      <Text style={s.dVal}>
                        {r ? `${fmtShort(r.start)} – ${fmtShort(r.end)}` : b.startTime || "—"}
                      </Text>
                    </View>
                    <View style={s.dRow}>
                      <Text style={s.dKey}>How long</Text>
                      <Text style={s.dVal}>
                        {b.durationMinutes ? `${b.durationMinutes} min` : "—"}
                      </Text>
                    </View>
                    <View style={s.dRow}>
                      <Text style={s.dKey}>Amount</Text>
                      <Text style={s.dVal}>₹{total}</Text>
                    </View>
                    <View style={s.dRow}>
                      <Text style={s.dKey}>Payment</Text>
                      <Text style={[s.dVal, { color: paid > 0 ? GREEN : ORANGE }]}>
                        {paid > 0 ? `₹${paid} paid online` : `Collect ₹${total} at the club`}
                      </Text>
                    </View>
                  </View>

                  {!!phone && (
                    <TouchableOpacity style={s.callRow} onPress={() => callCustomer(phone)} activeOpacity={0.85}>
                      <Ionicons name="call-outline" size={18} color={GREEN} />
                      <Text style={s.callTxt}>Call {phone}</Text>
                    </TouchableOpacity>
                  )}
                </>
              );
            })()}
          </View>
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: BG },

  center:      { flex: 1, backgroundColor: BG, alignItems: "center", justifyContent: "center", padding: 32 },
  centerTitle: { fontSize: 17, fontWeight: "800", color: TEXT, marginTop: 12 },
  centerTxt:   { fontSize: 13, color: SUB, marginTop: 8, textAlign: "center", lineHeight: 19 },
  centerBtn:   { marginTop: 20, backgroundColor: CARD2, borderWidth: 1, borderColor: BORDER, paddingHorizontal: 22, paddingVertical: 11, borderRadius: 11 },
  centerBtnTxt:{ fontSize: 13.5, fontWeight: "800", color: TEXT },

  header:  { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingBottom: 12, backgroundColor: BG },
  backBtn: { width: 34, height: 34, borderRadius: 17, backgroundColor: CARD2, alignItems: "center", justifyContent: "center" },
  hTitle:  { fontSize: 17, fontWeight: "900", color: TEXT, letterSpacing: -0.3 },
  hSub:    { fontSize: 11.5, color: SUB, fontWeight: "600", marginTop: 2 },

  clubRow:      { paddingHorizontal: 16, gap: 8, paddingBottom: 10 },
  clubChip:     { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 99, backgroundColor: CARD2, borderWidth: 1, borderColor: BORDER, maxWidth: 190 },
  clubChipOn:   { backgroundColor: "rgba(63,185,80,0.16)", borderColor: GREEN },
  clubChipTxt:  { fontSize: 12.5, fontWeight: "700", color: SUB },
  clubChipTxtOn:{ color: GREEN },

  dayRow:   { paddingHorizontal: 16, gap: 8 },
  dayChip:  { width: 60, alignItems: "center", paddingVertical: 9, borderRadius: 12, backgroundColor: CARD, borderWidth: 1, borderColor: BORDER },
  dayChipOn:{ backgroundColor: GREEN, borderColor: GREEN },
  dayDow:   { fontSize: 9.5, fontWeight: "800", color: MUTED, letterSpacing: 0.3 },
  dayNum:   { fontSize: 15, fontWeight: "900", color: TEXT, marginTop: 2 },
  dayTxtOn: { color: "#06220D" },

  countRow: { flexDirection: "row", gap: 10, paddingHorizontal: 16, marginTop: 14 },
  countBox: { flex: 1, backgroundColor: CARD, borderWidth: 1, borderColor: BORDER, borderRadius: 12, paddingVertical: 11, alignItems: "center" },
  countNum: { fontSize: 19, fontWeight: "900" },
  countLbl: { fontSize: 9.5, fontWeight: "800", color: MUTED, marginTop: 2, letterSpacing: 0.4 },

  legend:  { flexDirection: "row", flexWrap: "wrap", gap: 14, paddingHorizontal: 16, marginTop: 14 },
  legItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  legDot:  { width: 13, height: 13, borderRadius: 3.5, borderWidth: 1 },
  legTxt:  { fontSize: 11, fontWeight: "700", color: SUB },

  gridWrap: { flexDirection: "row", marginTop: 14, marginHorizontal: 12, backgroundColor: CARD, borderWidth: 1, borderColor: BORDER, borderRadius: 12, overflow: "hidden" },

  headCell: { backgroundColor: "#11161C", borderBottomWidth: 1, borderBottomColor: BORDER },
  headTxt:  { fontSize: 9.5, fontWeight: "800", color: MUTED },

  nameCell: { width: NAME_W, height: CELL_H, alignItems: "center", justifyContent: "center", borderRightWidth: 1, borderRightColor: BORDER, borderBottomWidth: 1, borderBottomColor: "#22272E" },
  nameTxt:  { fontSize: 11.5, fontWeight: "800", color: TEXT },
  nameSub:  { fontSize: 9.5, fontWeight: "700", color: MUTED, marginTop: 1 },

  cell:         { width: CELL_W, height: CELL_H, alignItems: "center", justifyContent: "center", borderRightWidth: 1, borderRightColor: "#22272E", borderBottomWidth: 1, borderBottomColor: "#22272E" },
  cellFree:     { backgroundColor: CARD2 },
  cellBooked:   { backgroundColor: "rgba(88,166,255,0.18)" },
  cellBlocked:  { backgroundColor: "rgba(248,81,73,0.18)" },
  cellPast:     { backgroundColor: "#15191F" },
  cellSelected: { backgroundColor: GREEN },

  gridHint: { fontSize: 11, color: MUTED, fontWeight: "600", textAlign: "center", marginTop: 10, paddingHorizontal: 24, lineHeight: 16 },

  emptyCard: { marginHorizontal: 16, marginTop: 14, backgroundColor: CARD, borderWidth: 1, borderColor: BORDER, borderRadius: 12, padding: 20, alignItems: "center" },
  emptyTxt:  { fontSize: 12.5, color: SUB, fontWeight: "600", textAlign: "center" },

  listCard:  { marginHorizontal: 16, marginTop: 18, backgroundColor: CARD, borderWidth: 1, borderColor: BORDER, borderRadius: 14, padding: 14 },
  listTitle: { fontSize: 14.5, fontWeight: "900", color: TEXT },
  listEmpty: { fontSize: 12.5, color: MUTED, fontWeight: "600", marginTop: 12 },

  bRow:  { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: "#22272E" },
  bBar:  { width: 3, height: 32, borderRadius: 99, backgroundColor: BLUE },
  bTime: { fontSize: 12.5, fontWeight: "800", color: TEXT },
  bWho:  { fontSize: 11, fontWeight: "600", color: SUB, marginTop: 2 },
  bAmt:  { fontSize: 13, fontWeight: "900", color: TEXT },
  bPay:  { fontSize: 9.5, fontWeight: "800", marginTop: 2, letterSpacing: 0.3 },

  actionBar:   { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: CARD, borderTopWidth: 1, borderTopColor: BORDER, paddingHorizontal: 16, paddingTop: 12, flexDirection: "row", alignItems: "center", gap: 10 },
  actionCount: { fontSize: 14.5, fontWeight: "900", color: TEXT },
  actionSub:   { fontSize: 11, fontWeight: "600", color: SUB, marginTop: 1 },
  clearBtn:    { paddingHorizontal: 14, paddingVertical: 12, borderRadius: 10, backgroundColor: CARD2, borderWidth: 1, borderColor: BORDER },
  clearTxt:    { fontSize: 12.5, fontWeight: "800", color: SUB },
  blockBtn:    { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 20, paddingVertical: 13, borderRadius: 10, backgroundColor: RED },
  blockTxt:    { fontSize: 13.5, fontWeight: "800", color: "#fff" },

  backdrop:  { flex: 1, backgroundColor: "rgba(0,0,0,0.6)", justifyContent: "flex-end" },
  sheet:     { backgroundColor: CARD, borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 18, paddingTop: 10, borderTopWidth: 1, borderColor: BORDER },
  handle:    { width: 40, height: 4, borderRadius: 2, backgroundColor: BORDER, alignSelf: "center", marginBottom: 14 },
  sheetHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  sheetTitle:{ fontSize: 17.5, fontWeight: "900", color: TEXT, letterSpacing: -0.3 },
  sheetSub:  { fontSize: 12, color: SUB, fontWeight: "600", marginTop: 2 },
  closeBtn:  { width: 32, height: 32, borderRadius: 16, backgroundColor: CARD2, alignItems: "center", justifyContent: "center" },

  detailBox: { backgroundColor: CARD2, borderRadius: 12, padding: 14, marginTop: 16, gap: 11 },
  dRow:      { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
  dKey:      { fontSize: 12, fontWeight: "700", color: MUTED },
  dVal:      { flex: 1, textAlign: "right", fontSize: 13, fontWeight: "800", color: TEXT },

  callRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 14, paddingVertical: 14, borderRadius: 12, borderWidth: 1.5, borderColor: GREEN },
  callTxt: { fontSize: 14, fontWeight: "800", color: GREEN },
});
