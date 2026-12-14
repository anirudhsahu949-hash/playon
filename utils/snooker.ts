/**
 * utils/snooker.ts — availability + price maths for snooker / pool clubs.
 *
 * NO UI, NO Firestore calls. Pure functions only, so the numbers can be
 * checked on their own. Double-booking is the one bug that would really hurt
 * a club's trust, so this logic lives here instead of inside the screen.
 *
 * THE MODEL
 * A turf is one ground. A club is N tables in price groups:
 *   tableGroups: [{ id:"big", label:"Snooker", count:4, pricePerHour:270 }, …]
 *   tables:      [{ id:"t1", groupId:"big", name:"Table 1" }, …]
 * So "is 7 PM free?" is not yes/no — it's "how many tables of this group are
 * still free at 7 PM". That count is what the player sees.
 *
 * TIME
 * Hours are decimals on the CLUB'S day: 11 = 11 AM, 19.5 = 7:30 PM,
 * 24 = midnight, 25 = 1 AM the next morning. A club open 11 → 25 has its
 * 12:30 AM slot stored under the PREVIOUS date, exactly like a late-night turf.
 *
 * COMPATIBILITY
 * Bookings still store `selectedSlots` as half-hour strings
 * ("7:00 PM - 7:30 PM"), the same shape every existing screen reads, so owner
 * bookings, schedule, settlement and revenue keep working untouched.
 */

export type TableGroup = {
  id: string;
  label: string;
  count: number;
  pricePerHour: number;
};

export type SnookerTable = {
  id: string;
  groupId: string;
  name: string;
};

/** A booking or block, as it comes out of Firestore. */
export type BusyDoc = {
  id?: string;
  status?: string;
  tableId?: string;          // missing on a block = the WHOLE club is blocked
  tableGroupId?: string;
  startTime?: string;        // "7:00 PM"
  durationMinutes?: number;
  selectedSlots?: string[];  // ["7:00 PM - 7:30 PM", …]
  slots?: string[];          // blockedSlots uses this name
  slotTime?: string;
  [k: string]: any;
};

export const DEFAULT_DURATIONS = [30, 60, 90, 120];

// ── Club shape readers (every one survives a half-filled doc) ───────────────

export function groupsOf(club: any): TableGroup[] {
  const raw = Array.isArray(club?.tableGroups) ? club.tableGroups : [];
  return raw
    .map((g: any) => ({
      id:           String(g?.id || "").trim(),
      label:        String(g?.label || "").trim() || "Table",
      count:        Number(g?.count) || 0,
      pricePerHour: Number(g?.pricePerHour) || 0,
    }))
    .filter((g: TableGroup) => g.id && g.count > 0);
}

export function tablesOf(club: any): SnookerTable[] {
  const raw = Array.isArray(club?.tables) ? club.tables : [];
  const clean = raw
    .map((t: any, i: number) => ({
      id:      String(t?.id || `t${i + 1}`),
      groupId: String(t?.groupId || ""),
      name:    String(t?.name || `Table ${i + 1}`),
    }))
    .filter((t: SnookerTable) => !!t.groupId);
  if (clean.length > 0) return clean;

  // Older doc with groups but no tables[] — build them the same way
  // add-snooker.tsx does, so ids stay predictable.
  const out: SnookerTable[] = [];
  let n = 0;
  groupsOf(club).forEach((g) => {
    for (let i = 0; i < g.count; i++) {
      n += 1;
      out.push({ id: `t${n}`, groupId: g.id, name: `Table ${n}` });
    }
  });
  return out;
}

export const tablesInGroup = (club: any, groupId: string): SnookerTable[] =>
  tablesOf(club).filter((t) => t.groupId === groupId);

export const groupById = (club: any, groupId: string): TableGroup | null =>
  groupsOf(club).find((g) => g.id === groupId) || null;

export const openHour  = (club: any): number => Number(club?.openingTime ?? 11);
export const closeHour = (club: any): number => {
  const c = Number(club?.closingTime);
  return !c || c <= 0 ? 24 : c;          // 25 = 1 AM next day
};

export function durationOptions(club: any): number[] {
  const raw = Array.isArray(club?.durationOptions) ? club.durationOptions : [];
  const clean = raw.map((m: any) => Number(m)).filter((m: number) => m >= 30 && m <= 480);
  return clean.length > 0 ? clean.sort((a: number, b: number) => a - b) : DEFAULT_DURATIONS;
}

export const stepMinutes = (club: any): number => Number(club?.slotDuration) || 30;

/** ₹ for a block of `minutes` on this group. Rounded to the rupee. */
export function priceFor(group: TableGroup | null, minutes: number): number {
  if (!group) return 0;
  return Math.round((Number(group.pricePerHour) || 0) * (minutes / 60));
}

/** The cheapest hourly rate — what the card's "From ₹X/hr" shows. */
export function fromPrice(club: any): number {
  const n = Number(club?.fromPrice);
  if (n > 0) return n;
  const prices = groupsOf(club).map((g) => g.pricePerHour).filter((p) => p > 0);
  return prices.length ? Math.min(...prices) : 0;
}

// ── Time formatting — MUST match the strings existing screens already parse ──

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** 19.5 → "7:30 PM" · 24 → "12:00 AM" · 25 → "1:00 AM" */
export function fmtTime(v: number): string {
  let x = v;
  while (x >= 24) x -= 24;
  const h = Math.floor(x);
  const m = Math.round((x - h) * 60);
  const suffix = h >= 12 ? "PM" : "AM";
  const hr = h % 12 === 0 ? 12 : h % 12;
  return `${hr}:${pad2(m)} ${suffix}`;
}

/** Short form for chips: 19 → "7 PM", 19.5 → "7:30 PM" */
export function fmtShort(v: number): string {
  let x = v;
  while (x >= 24) x -= 24;
  const h = Math.floor(x);
  const m = Math.round((x - h) * 60);
  const suffix = h >= 12 ? "PM" : "AM";
  const hr = h % 12 === 0 ? 12 : h % 12;
  return m === 0 ? `${hr} ${suffix}` : `${hr}:${pad2(m)} ${suffix}`;
}

/** "7:00 PM" → 19 . Returns null on anything it can't read. */
export function parseTime(s: string): number | null {
  try {
    const parts = String(s).trim().split(" ");
    const [hStr, mStr] = parts[0].split(":");
    let h = Number(hStr);
    const m = Number(mStr || 0);
    if (isNaN(h) || isNaN(m)) return null;
    const period = (parts[1] || "").toUpperCase();
    if (period === "PM" && h !== 12) h += 12;
    if (period === "AM" && h === 12) h = 0;
    return h + m / 60;
  } catch {
    return null;
  }
}

/**
 * The half-hour strings a booking occupies, in the exact format every other
 * screen already reads: ["7:00 PM - 7:30 PM", "7:30 PM - 8:00 PM"].
 */
export function slotStrings(start: number, minutes: number, step = 0.5): string[] {
  const out: string[] = [];
  const end = start + minutes / 60;
  for (let t = start; t < end - 1e-9; t += step) {
    out.push(`${fmtTime(t)} - ${fmtTime(Math.min(t + step, end))}`);
  }
  return out;
}

/** Turns a stored slot string back into hours, lifting late-night past 24. */
function rangeOf(s: string, open: number, late: boolean): { start: number; end: number } | null {
  const parts = String(s).split(" - ");
  if (parts.length < 2) return null;
  let a = parseTime(parts[0]);
  let b = parseTime(parts[1]);
  if (a == null || b == null) return null;
  if (late && a < open) a += 24;
  if (late && b <= open) b += 24;
  if (b <= a) b += 24;
  return { start: a, end: b };
}

/** Every hour range a booking/block covers, on the club's day scale. */
export function rangesOf(doc: BusyDoc, club: any): { start: number; end: number }[] {
  const open = openHour(club);
  const late = closeHour(club) > 24;

  // Preferred: snooker bookings carry startTime + durationMinutes
  const st = doc.startTime ? parseTime(doc.startTime) : null;
  const mins = Number(doc.durationMinutes) || 0;
  if (st != null && mins > 0) {
    let s = st;
    if (late && s < open) s += 24;
    return [{ start: s, end: s + mins / 60 }];
  }

  // Fallback: the half-hour strings (also how blocks are stored)
  const list: string[] =
    Array.isArray(doc.selectedSlots) && doc.selectedSlots.length > 0 ? doc.selectedSlots
    : Array.isArray(doc.slots) && doc.slots.length > 0               ? doc.slots
    : doc.slotTime                                                    ? [doc.slotTime]
    : [];

  return list
    .map((s) => rangeOf(s, open, late))
    .filter(Boolean) as { start: number; end: number }[];
}

const overlaps = (aS: number, aE: number, bS: number, bE: number) => aS < bE - 1e-9 && bS < aE - 1e-9;

/**
 * Which table ids are busy for the window [start, start+minutes).
 * A block with no tableId means the owner closed the club — every table busy.
 */
export function busyTableIds(
  club: any,
  start: number,
  minutes: number,
  docs: BusyDoc[],
): Set<string> {
  const end = start + minutes / 60;
  const busy = new Set<string>();
  const allIds = tablesOf(club).map((t) => t.id);

  docs.forEach((d) => {
    if (d.status === "cancelled") return;
    if (d.pending === true && !d.tableId) return;        // half-saved form
    const hits = rangesOf(d, club).some((r) => overlaps(start, end, r.start, r.end));
    if (!hits) return;
    if (d.tableId) busy.add(String(d.tableId));
    else allIds.forEach((id) => busy.add(id));           // whole-club block
  });

  return busy;
}

/** How many tables of this group are free for the whole window. */
export function freeCount(
  club: any,
  groupId: string,
  start: number,
  minutes: number,
  docs: BusyDoc[],
): number {
  const busy = busyTableIds(club, start, minutes, docs);
  return tablesInGroup(club, groupId).filter((t) => !busy.has(t.id)).length;
}

/**
 * The table to give this booking — the lowest-numbered free one, so the club
 * fills up in a predictable order. null = nothing free (do not save).
 */
export function assignTable(
  club: any,
  groupId: string,
  start: number,
  minutes: number,
  docs: BusyDoc[],
): SnookerTable | null {
  const busy = busyTableIds(club, start, minutes, docs);
  return tablesInGroup(club, groupId).find((t) => !busy.has(t.id)) || null;
}

export type StartOption = {
  start: number;      // 19.5
  label: string;      // "7:30 PM"
  free: number;       // tables of this group still free
  past: boolean;      // already gone (today only)
};

/**
 * Every start time a player may pick for this group + duration.
 * `nowHour` is only passed for today; leave it undefined for a future date.
 */
export function startOptions(
  club: any,
  groupId: string,
  minutes: number,
  docs: BusyDoc[],
  nowHour?: number,
): StartOption[] {
  const open  = openHour(club);
  const close = closeHour(club);
  const step  = stepMinutes(club) / 60;
  const out: StartOption[] = [];

  for (let t = open; t + minutes / 60 <= close + 1e-9; t += step) {
    // On a late-night club, a real clock time before opening belongs to the
    // tail of the same club-day, so compare on the lifted scale.
    const past = nowHour != null && t < nowHour - 1e-9;
    out.push({
      start: Number(t.toFixed(3)),
      label: fmtShort(t),
      free:  freeCount(club, groupId, t, minutes, docs),
      past,
    });
  }
  return out;
}

/** "now" on the club's day scale (so 12:30 AM reads as 24.5, not 0.5). */
export function nowOnClubDay(club: any, now: Date = new Date()): number {
  const open  = openHour(club);
  const close = closeHour(club);
  let h = now.getHours() + now.getMinutes() / 60;
  if (close > 24 && h < open && h + 24 < close) h += 24;
  return h;
}

/** The date key every existing screen uses: new Date().toDateString(). */
export const dateKeyOf = (d: Date): string => d.toDateString();

/**
 * Which club-day a moment belongs to. At 12:30 AM on a club open till 2 AM,
 * the booking day is still YESTERDAY.
 */
export function clubDayOf(club: any, now: Date = new Date()): Date {
  const d = new Date(now);
  if (closeHour(club) > 24 && now.getHours() + now.getMinutes() / 60 < openHour(club)) {
    d.setDate(d.getDate() - 1);
  }
  d.setHours(0, 0, 0, 0);
  return d;
}
