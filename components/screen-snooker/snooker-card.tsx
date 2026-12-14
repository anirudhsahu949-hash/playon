/**
 * components/screen-snooker/snooker-card.tsx
 *
 * Cards for venueType === "snooker" (snooker / pool clubs).
 * Two exports, same file:
 *
 *   SnookerCardHorizontal — 258px wide, for the home screen's horizontal row
 *                           (same size/feel as TrendCard)
 *   SnookerCardGrid       — full width, for Explore's vertical list
 *                           (same shape as the home FullCard)
 *
 * Why its own card: a club has no single ₹/hr and no Night/Day price. It has
 * table GROUPS (4 snooker at ₹270, 2 pool at ₹170), so the card shows
 * "From ₹170/hr" plus the table count instead.
 *
 * NOTE: there is deliberately no "4 tables free now" badge yet — that needs
 * live booking data, which arrives with utils/snooker.ts (Step 4). Showing a
 * made-up number would be worse than showing none.
 */
import { View, Text, StyleSheet, TouchableOpacity, Image } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { DEFAULT_TURF_IMAGE } from "../../utils/turfDisplay";

const BRAND = "#0B1220";
const GREEN = "#15803D";

type Coords = { lat: number; lng: number } | null;

type TableGroup = { id: string; label: string; count: number; pricePerHour: number };

// ── helpers (kept local so this file drops in with no other changes) ─────────
function haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function fmtDist(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`;
  if (km < 10) return `${km.toFixed(1)} km`;
  return `${Math.round(km)} km`;
}

function fmtHour(h: number): string {
  const x = ((h % 24) + 24) % 24;
  if (x === 0) return "12 AM";
  if (x === 12) return "12 PM";
  return x < 12 ? `${x} AM` : `${x - 12} PM`;
}

const img = (item: any): string =>
  (Array.isArray(item?.images) && item.images.length > 0 ? item.images[0] : item?.image) || DEFAULT_TURF_IMAGE;

const groupsOf = (item: any): TableGroup[] =>
  Array.isArray(item?.tableGroups) ? item.tableGroups.filter((g: any) => Number(g?.count) > 0) : [];

const tableCount = (item: any): number => {
  const n = Number(item?.tableCount);
  if (n > 0) return n;
  return groupsOf(item).reduce((sum, g) => sum + (Number(g.count) || 0), 0);
};

const fromPrice = (item: any): number => {
  const n = Number(item?.fromPrice);
  if (n > 0) return n;
  const prices = groupsOf(item).map((g) => Number(g.pricePerHour) || 0).filter((p) => p > 0);
  return prices.length ? Math.min(...prices) : 0;
};

const distOf = (item: any, coords: Coords): number | null =>
  coords && item?.latitude != null && item?.longitude != null
    ? haversine(coords.lat, coords.lng, item.latitude, item.longitude)
    : null;

/** Small white circle + dot — reads as a cue ball, no emoji needed. */
function BallIcon({ size = 11, color = "#fff" }: { size?: number; color?: string }) {
  return (
    <View
      style={{
        width: size, height: size, borderRadius: size / 2,
        borderWidth: 1.6, borderColor: color,
        alignItems: "center", justifyContent: "center",
      }}
    >
      <View style={{ width: size / 3, height: size / 3, borderRadius: size / 6, backgroundColor: color }} />
    </View>
  );
}

// ═════════════════════════════════════════════════════════════════════════════
// SnookerCardHorizontal — home screen row
// ═════════════════════════════════════════════════════════════════════════════
export function SnookerCardHorizontal({
  item, userCoords, onPress,
}: {
  item: any;
  userCoords: Coords;
  onPress: () => void;
}) {
  const dist   = distOf(item, userCoords);
  const groups = groupsOf(item);
  const count  = tableCount(item);
  const from   = fromPrice(item);
  const close  = Number(item?.closingTime);

  return (
    <TouchableOpacity style={h.card} onPress={onPress} activeOpacity={0.9}>
      <View style={h.imgWrap}>
        <Image source={{ uri: img(item) }} style={h.img} resizeMode="cover" />

        <View style={h.tag}>
          <BallIcon size={11} />
          <Text style={h.tagTxt} numberOfLines={1}>Snooker &amp; Pool</Text>
        </View>

        {dist != null && (
          <View style={h.dist}><Text style={h.distTxt}>{fmtDist(dist)}</Text></View>
        )}
      </View>

      <View style={h.body}>
        <Text numberOfLines={1} style={h.name}>{item?.name || "Snooker Club"}</Text>
        <Text numberOfLines={1} style={h.area}>{item?.location || "—"}</Text>

        <View style={h.footer}>
          <View style={{ flex: 1, minWidth: 0 }}>
            {from > 0 ? (
              <Text style={h.price}>From ₹{from}<Text style={h.priceUnit}>/hr</Text></Text>
            ) : (
              <Text style={[h.price, { fontSize: 13 }]}>Price on call</Text>
            )}
            <Text style={h.meta} numberOfLines={1}>
              {count > 0 ? `${count} table${count === 1 ? "" : "s"}` : "Tables"}
              {groups.length > 1 ? ` · ${groups.length} types` : ""}
              {close > 0 ? ` · till ${fmtHour(close)}` : ""}
            </Text>
          </View>
          <View style={h.bookBtn}><Text style={h.bookTxt}>Book</Text></View>
        </View>
      </View>
    </TouchableOpacity>
  );
}

const h = StyleSheet.create({
  card:    { width: 258, backgroundColor: "#fff", borderRadius: 16, overflow: "hidden", shadowColor: "#000", shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.07, shadowRadius: 8, elevation: 3 },
  imgWrap: { width: "100%", height: 128, position: "relative", backgroundColor: "#E5E7EB" },
  img:     { width: "100%", height: "100%" },
  tag:     { position: "absolute", top: 8, left: 8, maxWidth: 170, flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: "rgba(11,18,32,0.78)", paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99 },
  tagTxt:  { fontSize: 11, fontWeight: "800", color: "#fff", flexShrink: 1 },
  dist:    { position: "absolute", bottom: 8, right: 8, backgroundColor: BRAND, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12 },
  distTxt: { fontSize: 10, fontWeight: "700", color: "#fff" },

  body:      { paddingHorizontal: 12, paddingTop: 10, paddingBottom: 12, gap: 4 },
  name:      { fontSize: 16, fontWeight: "800", color: BRAND },
  area:      { fontSize: 12, color: "#4B5563" },
  footer:    { flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, borderTopColor: "#F1F3F5", paddingTop: 8, marginTop: 4 },
  price:     { fontSize: 15, fontWeight: "900", color: BRAND },
  priceUnit: { fontSize: 11, fontWeight: "600", color: "#4B5563" },
  meta:      { fontSize: 11, fontWeight: "700", color: GREEN, marginTop: 1 },
  bookBtn:   { height: 32, justifyContent: "center", backgroundColor: GREEN, paddingHorizontal: 14, borderRadius: 10 },
  bookTxt:   { fontSize: 12, fontWeight: "800", color: "#fff" },
});

// ═════════════════════════════════════════════════════════════════════════════
// SnookerCardGrid — Explore's vertical list (same shape as the home FullCard)
// ═════════════════════════════════════════════════════════════════════════════
export function SnookerCardGrid({
  item, userCoords, onPress,
}: {
  item: any;
  userCoords: Coords;
  onPress: () => void;
}) {
  const dist   = distOf(item, userCoords);
  const groups = groupsOf(item);
  const count  = tableCount(item);
  const close  = Number(item?.closingTime);

  // The two headline tiers: dearest first (usually snooker), then the next one.
  const sorted = [...groups].sort((a, b) => (Number(b.pricePerHour) || 0) - (Number(a.pricePerHour) || 0));
  const main   = sorted[0];
  const second = sorted[1];

  return (
    <TouchableOpacity style={g.card} onPress={onPress} activeOpacity={0.92}>
      <View style={g.imgWrap}>
        <Image source={{ uri: img(item) }} style={g.img} resizeMode="cover" />

        <View style={g.topOverlay}>
          <View style={g.tag}>
            <BallIcon size={11} />
            <Text style={g.tagTxt}>Snooker &amp; Pool</Text>
          </View>
          <Text numberOfLines={1} style={g.name}>{item?.name || "Snooker Club"}</Text>
        </View>

        <View style={g.bottomOverlay}>
          <View style={g.locBadge}>
            <Ionicons name="location-outline" size={13} color="#fff" />
            <Text numberOfLines={1} style={g.locTxt}>{item?.location || "—"}</Text>
          </View>
        </View>

        {dist != null && (
          <View style={g.distBadge}>
            <Ionicons name="location" size={11} color="#fff" />
            <Text style={g.distTxt}>{fmtDist(dist)}</Text>
          </View>
        )}
      </View>

      <View style={g.bottom}>
        {main && (
          <View style={{ marginRight: 10 }}>
            <Text style={g.label} numberOfLines={1}>{main.label}</Text>
            <Text style={g.priceMain}>₹{Number(main.pricePerHour)}/hr</Text>
          </View>
        )}

        {second && (
          <View style={{ marginRight: 6 }}>
            <Text style={g.label} numberOfLines={1}>{second.label}</Text>
            <Text style={g.priceSecond}>₹{Number(second.pricePerHour)}/hr</Text>
          </View>
        )}

        <View style={g.divider} />

        <View style={{ flex: 1, minWidth: 0, marginRight: 8 }}>
          <View style={g.tableRow}>
            <Ionicons name="grid-outline" size={14} color={GREEN} />
            <Text style={g.tableTxt}>{count > 0 ? `${count} tables` : "Tables"}</Text>
          </View>
          {close > 0 && <Text style={g.hours}>till {fmtHour(close)}</Text>}
        </View>

        <View style={g.bookBtn}>
          <Text style={g.bookTxt}>Book Now</Text>
          <Ionicons name="arrow-forward" size={12} color="#fff" />
        </View>
      </View>
    </TouchableOpacity>
  );
}

const g = StyleSheet.create({
  card:    { backgroundColor: "#fff", borderRadius: 18, marginBottom: 14, overflow: "hidden", shadowColor: "#000", shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.07, shadowRadius: 6, elevation: 3 },
  imgWrap: { width: "100%", height: 180, position: "relative", backgroundColor: "#E5E7EB" },
  img:     { width: "100%", height: "100%" },

  topOverlay: { position: "absolute", top: 12, left: 14, right: 90 },
  tag:        { flexDirection: "row", alignItems: "center", gap: 5, alignSelf: "flex-start", backgroundColor: "rgba(11,18,32,0.72)", paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99 },
  tagTxt:     { fontSize: 11, fontWeight: "700", color: "#fff" },
  name:       { fontSize: 19, fontWeight: "900", color: "#fff", letterSpacing: -0.3, marginTop: 7 },

  bottomOverlay: { position: "absolute", bottom: 8, left: 8, right: 100 },
  locBadge:      { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", backgroundColor: "rgba(0,0,0,0.55)", paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: "rgba(255,255,255,0.12)" },
  locTxt:        { fontSize: 12, color: "#fff", fontWeight: "700", maxWidth: 180 },

  distBadge: { position: "absolute", bottom: 10, right: 12, flexDirection: "row", alignItems: "center", gap: 3, backgroundColor: "rgba(11,18,32,0.75)", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 99 },
  distTxt:   { fontSize: 11, fontWeight: "700", color: "#fff" },

  bottom:      { flexDirection: "row", alignItems: "center", backgroundColor: "#fff", paddingHorizontal: 12, paddingVertical: 12 },
  label:       { fontSize: 10, color: "#9CA3AF", fontWeight: "500", textTransform: "uppercase", letterSpacing: 0.4 },
  priceMain:   { fontSize: 15, fontWeight: "900", color: BRAND, marginTop: 1 },
  priceSecond: { fontSize: 13, fontWeight: "600", color: "#6B7280", marginTop: 1 },
  divider:     { width: 1, height: 30, backgroundColor: "#E5E7EB", marginRight: 8 },

  tableRow: { flexDirection: "row", alignItems: "center", gap: 5 },
  tableTxt: { fontSize: 12, fontWeight: "800", color: BRAND },
  hours:    { fontSize: 9.5, color: "#374151", fontWeight: "600", marginTop: 3 },

  bookBtn: { flexShrink: 0, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#178c42", paddingHorizontal: 14, paddingVertical: 9, borderRadius: 10 },
  bookTxt: { fontSize: 12, fontWeight: "800", color: "#fff" },
});
