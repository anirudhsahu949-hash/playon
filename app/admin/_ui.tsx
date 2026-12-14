// app/admin/_ui.tsx
// ─────────────────────────────────────────────────────────────────────────────
// Reusable admin UI pieces. "_" prefix => expo-router ise route nahi banata.
// Naye ya redesign hone wale screens me inhe use karo — tab har screen ka
// header, card, pill, empty state, search bar bilkul ek jaisa dikhega.
//
//   import { AdminHeader, Card, SectionTitle, StatusPill, EmptyState,
//            SearchField, PrimaryButton, FieldLabel } from "./_ui";
// ─────────────────────────────────────────────────────────────────────────────

import React from "react";
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  type ViewStyle,
  type TextStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { DrawerActions } from "@react-navigation/native";
import { useNavigation } from "expo-router";

import { T, STATUS_TONE, toneFor, type StatusTone } from "./_theme";

// ─── Header ──────────────────────────────────────────────────────────────────
export function AdminHeader({
  title,
  subtitle,
  /** "menu" = drawer kholo (top-level screens), "back" = wapas jao */
  left = "menu",
  right,
}: {
  title: string;
  subtitle?: string;
  left?: "menu" | "back" | "none";
  right?: React.ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const navigation = useNavigation();

  return (
    <View style={[u.header, { paddingTop: insets.top + 12 }]}>
      <StatusBar barStyle="light-content" backgroundColor={T.color.chrome} />

      {left !== "none" && (
        <TouchableOpacity
          style={u.headerBtn}
          hitSlop={6}
          onPress={() =>
            left === "menu"
              ? navigation.dispatch(DrawerActions.openDrawer())
              : router.back()
          }
        >
          <Ionicons
            name={left === "menu" ? "menu" : "chevron-back"}
            size={left === "menu" ? 23 : 25}
            color={T.color.onDark}
          />
        </TouchableOpacity>
      )}

      <View style={{ flex: 1 }}>
        <Text style={u.headerTitle} numberOfLines={1}>{title}</Text>
        {!!subtitle && (
          <Text style={u.headerSub} numberOfLines={1}>{subtitle}</Text>
        )}
      </View>

      {right ?? null}
    </View>
  );
}

/** Header ke right side ka icon button. */
export function HeaderAction({
  icon,
  onPress,
  badge,
}: {
  icon: string;
  onPress: () => void;
  badge?: number;
}) {
  return (
    <TouchableOpacity style={u.headerBtn} onPress={onPress} hitSlop={6}>
      <Ionicons name={icon as any} size={21} color={T.color.onDark} />
      {!!badge && badge > 0 && (
        <View style={u.badge}>
          <Text style={u.badgeText}>{badge > 9 ? "9+" : badge}</Text>
        </View>
      )}
    </TouchableOpacity>
  );
}

// ─── Card ────────────────────────────────────────────────────────────────────
export function Card({
  children,
  style,
  padded = true,
}: {
  children: React.ReactNode;
  style?: ViewStyle | ViewStyle[];
  padded?: boolean;
}) {
  return <View style={[u.card, padded && u.cardPad, style]}>{children}</View>;
}

// ─── Section title ───────────────────────────────────────────────────────────
export function SectionTitle({
  title,
  actionLabel,
  onAction,
  style,
}: {
  title: string;
  actionLabel?: string;
  onAction?: () => void;
  style?: ViewStyle;
}) {
  return (
    <View style={[u.sectionRow, style]}>
      <Text style={u.sectionTitle}>{title}</Text>
      {!!actionLabel && (
        <TouchableOpacity onPress={onAction}>
          <Text style={u.sectionLink}>{actionLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ─── Status pill ─────────────────────────────────────────────────────────────
export function StatusPill({
  label,
  tone,
  status,
}: {
  label: string;
  /** tone do, ya raw status string do aur tone khud nikal jayega */
  tone?: StatusTone;
  status?: string;
}) {
  const t = STATUS_TONE[tone ?? toneFor(status)];
  return (
    <View style={[u.pill, { backgroundColor: t.bg }]}>
      <Text style={[u.pillText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

// ─── Empty state ─────────────────────────────────────────────────────────────
export function EmptyState({
  icon = "folder-open-outline",
  title,
  hint,
  actionLabel,
  onAction,
}: {
  icon?: string;
  title: string;
  hint?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={u.empty}>
      <View style={u.emptyIcon}>
        <Ionicons name={icon as any} size={26} color={T.color.textFaint} />
      </View>
      <Text style={u.emptyTitle}>{title}</Text>
      {!!hint && <Text style={u.emptyHint}>{hint}</Text>}
      {!!actionLabel && (
        <TouchableOpacity style={u.emptyBtn} onPress={onAction}>
          <Text style={u.emptyBtnText}>{actionLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// ─── Search field ────────────────────────────────────────────────────────────
export function SearchField({
  value,
  onChangeText,
  placeholder = "Search",
  onSubmit,
  style,
}: {
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  onSubmit?: () => void;
  style?: ViewStyle;
}) {
  return (
    <View style={[u.search, style]}>
      <Ionicons name="search" size={17} color={T.color.textFaint} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={T.color.textFaint}
        style={u.searchInput}
        autoCorrect={false}
        returnKeyType="search"
        onSubmitEditing={onSubmit}
      />
      {value.length > 0 && (
        <TouchableOpacity onPress={() => onChangeText("")} hitSlop={8}>
          <Ionicons name="close-circle" size={18} color={T.color.borderStrong} />
        </TouchableOpacity>
      )}
    </View>
  );
}

// ─── Buttons ─────────────────────────────────────────────────────────────────
export function PrimaryButton({
  label,
  onPress,
  icon,
  loading,
  disabled,
  tone = "brand",
  style,
}: {
  label: string;
  onPress: () => void;
  icon?: string;
  loading?: boolean;
  disabled?: boolean;
  tone?: "brand" | "danger" | "neutral";
  style?: ViewStyle;
}) {
  const bg =
    tone === "danger" ? T.color.danger : tone === "neutral" ? T.color.textSoft : T.color.brand;
  const off = disabled || loading;
  return (
    <TouchableOpacity
      style={[u.btn, { backgroundColor: bg }, off && u.btnOff, style]}
      onPress={onPress}
      disabled={off}
      activeOpacity={0.85}
    >
      {loading ? (
        <ActivityIndicator size="small" color="#FFFFFF" />
      ) : (
        <>
          {!!icon && <Ionicons name={icon as any} size={18} color="#FFFFFF" />}
          <Text style={u.btnText}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export function GhostButton({
  label,
  onPress,
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  icon?: string;
  style?: ViewStyle;
}) {
  return (
    <TouchableOpacity style={[u.ghost, style]} onPress={onPress} activeOpacity={0.75}>
      {!!icon && <Ionicons name={icon as any} size={17} color={T.color.textSoft} />}
      <Text style={u.ghostText}>{label}</Text>
    </TouchableOpacity>
  );
}

// ─── Form label ──────────────────────────────────────────────────────────────
export function FieldLabel({ children, style }: { children: React.ReactNode; style?: TextStyle }) {
  return <Text style={[u.fieldLabel, style]}>{children}</Text>;
}

// ─── Styles ──────────────────────────────────────────────────────────────────
const u = StyleSheet.create({
  header: {
    backgroundColor: T.color.chrome,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingBottom: 16,
    gap: 6,
  },
  headerBtn: { width: 38, height: 38, justifyContent: "center", alignItems: "center" },
  headerTitle: { color: T.color.onDark, fontSize: 17, fontWeight: "800" },
  headerSub: { color: T.color.onDarkMuted, fontSize: 11.5, fontWeight: "600", marginTop: 1 },
  badge: {
    position: "absolute",
    top: 3,
    right: 3,
    backgroundColor: T.color.danger,
    borderRadius: T.radius.xs,
    minWidth: 16,
    height: 16,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 3,
  },
  badgeText: { color: "#FFFFFF", fontSize: 9, fontWeight: "800" },

  card: {
    backgroundColor: T.color.card,
    borderRadius: T.radius.lg,
    ...T.shadow.card,
  },
  cardPad: { padding: T.space.lg },

  sectionRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: T.space.md,
  },
  sectionTitle: { ...T.type.h2, color: T.color.text },
  sectionLink: { fontSize: 13, fontWeight: "700", color: T.color.info },

  pill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: T.radius.xs },
  pillText: { fontSize: 10.5, fontWeight: "800" },

  empty: { alignItems: "center", paddingVertical: 36, paddingHorizontal: 28 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: T.radius.lg,
    backgroundColor: T.color.divider,
    justifyContent: "center",
    alignItems: "center",
    marginBottom: 12,
  },
  emptyTitle: { fontSize: 14.5, fontWeight: "700", color: T.color.textSoft, textAlign: "center" },
  emptyHint: {
    fontSize: 12.5,
    fontWeight: "500",
    color: T.color.textFaint,
    textAlign: "center",
    marginTop: 5,
    lineHeight: 17,
  },
  emptyBtn: {
    marginTop: 14,
    backgroundColor: T.color.brand,
    paddingHorizontal: 18,
    paddingVertical: 10,
    borderRadius: T.radius.sm,
  },
  emptyBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },

  search: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    backgroundColor: T.color.card,
    borderRadius: T.radius.md,
    paddingHorizontal: 13,
    height: 46,
    borderWidth: 1,
    borderColor: T.color.border,
  },
  searchInput: { flex: 1, fontSize: 13.5, color: T.color.text, fontWeight: "500", padding: 0 },

  btn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    height: 48,
    borderRadius: T.radius.md,
    paddingHorizontal: 18,
  },
  btnOff: { opacity: 0.55 },
  btnText: { color: "#FFFFFF", fontSize: 14.5, fontWeight: "800" },

  ghost: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    height: 44,
    borderRadius: T.radius.md,
    paddingHorizontal: 16,
    backgroundColor: T.color.divider,
    borderWidth: 1,
    borderColor: T.color.border,
  },
  ghostText: { color: T.color.textSoft, fontSize: 13.5, fontWeight: "700" },

  fieldLabel: {
    ...T.type.caption,
    color: T.color.textMuted,
    marginBottom: 6,
  },
});

export { T };
