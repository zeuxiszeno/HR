import type { ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View, type PressableProps, type StyleProp, type TextInputProps, type TextProps, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from './icon';
import { colors, font, radius, tones, type Tone } from '@/theme';
import { initials } from '@/lib/format';

// ---------- text ----------
const type = StyleSheet.create({
  title: { fontFamily: font.headHeavy, fontSize: 24, lineHeight: 30, letterSpacing: -0.3 },
  heading: { fontFamily: font.head, fontSize: 17, lineHeight: 23 },
  body: { fontFamily: font.regular, fontSize: 15, lineHeight: 21 },
  strong: { fontFamily: font.semibold, fontSize: 15, lineHeight: 21 },
  small: { fontFamily: font.regular, fontSize: 13, lineHeight: 18 },
  label: { fontFamily: font.medium, fontSize: 13, lineHeight: 18 },
  figure: { fontFamily: font.headHeavy, fontSize: 26, lineHeight: 32, letterSpacing: -0.4, fontVariant: ['tabular-nums'] },
});
export function Txt({ v = 'body', color = colors.text, style, ...p }: TextProps & { v?: keyof typeof type; color?: string }) {
  return <Text {...p} style={[type[v], { color }, style]} />;
}

// ---------- layout ----------
/** Scrolling screen body. `footer` stays pinned above the home indicator. */
export function Screen({ children, footer, inTabs }: { children: ReactNode; footer?: ReactNode; inTabs?: boolean }) {
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={s.screen}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={[s.body, { paddingBottom: 24 + (footer || inTabs ? 0 : bottom) }]} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {children}
      </ScrollView>
      {footer && <View style={[s.footer, { paddingBottom: 12 + bottom }]}>{footer}</View>}
    </View>
  );
}
/** Navy header used by the five tabs. */
export function TabHeader({ title, sub, right, children }: { title: string; sub?: string; right?: ReactNode; children?: ReactNode }) {
  const { top } = useSafeAreaInsets();
  return (
    <View style={[s.header, { paddingTop: top + 12 }]}>
      <View style={s.headerRow}>
        <View style={{ flex: 1 }}>
          <Txt v="title" color={colors.onNavy} accessibilityRole="header">{title}</Txt>
          {sub && <Txt v="small" color={colors.onNavyMuted}>{sub}</Txt>}
        </View>
        {right}
      </View>
      {children}
    </View>
  );
}
export function Card({ children, style, pad = true }: { children: ReactNode; style?: StyleProp<ViewStyle>; pad?: boolean }) {
  return <View style={[s.card, pad && { padding: 16 }, style]}>{children}</View>;
}
export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: 10 }}>
      <View style={s.sectionHead}>
        <Txt v="heading" accessibilityRole="header" style={{ flex: 1 }}>{title}</Txt>
        {action}
      </View>
      {children}
    </View>
  );
}
export const Between = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => <View style={[s.between, style]}>{children}</View>;
/** Rows inside a card, separated by hairlines. */
export function Rows({ children }: { children: ReactNode[] | ReactNode }) {
  const items = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean) as ReactNode[];
  return <Card pad={false} style={{ overflow: 'hidden' }}>{items.map((c, i) => <View key={i} style={i > 0 && s.rowLine}>{c}</View>)}</Card>;
}

// ---------- controls ----------
type ButtonProps = Omit<PressableProps, 'children' | 'style'> & { label: string; kind?: 'primary' | 'outline' | 'success' | 'danger'; icon?: IconName; small?: boolean; style?: StyleProp<ViewStyle> };
export function Button({ label, kind = 'primary', icon, small, style, disabled, ...p }: ButtonProps) {
  const look = {
    primary: { bg: colors.navy, fg: '#FFFFFF', line: colors.navy },
    success: { bg: tones.success.solid, fg: '#FFFFFF', line: tones.success.solid },
    outline: { bg: colors.surface, fg: colors.navy, line: colors.borderStrong },
    danger: { bg: colors.surface, fg: tones.danger.fg, line: '#F0B8B3' },
  }[kind];
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled }} disabled={disabled} {...p}
      style={({ pressed }) => [s.button, small && s.buttonSmall, { backgroundColor: look.bg, borderColor: look.line, opacity: disabled ? 0.45 : pressed ? 0.8 : 1 }, style]}>
      {icon && <Icon name={icon} size={18} color={look.fg} />}
      <Txt v="strong" color={look.fg} numberOfLines={1}>{label}</Txt>
    </Pressable>
  );
}
export function IconButton({ icon, label, badge, onNavy, ...p }: Omit<PressableProps, 'children' | 'style'> & { icon: IconName; label: string; badge?: number; onNavy?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={badge ? `${label}, ${badge} new` : label} {...p}
      style={({ pressed }) => [s.iconButton, { backgroundColor: onNavy ? 'rgba(255,255,255,0.14)' : colors.surface2, opacity: pressed ? 0.7 : 1 }]}>
      <Icon name={icon} size={22} color={onNavy ? '#FFFFFF' : colors.navy} />
      {!!badge && <View style={s.badge}><Text style={s.badgeText}>{badge}</Text></View>}
    </Pressable>
  );
}
export function TextLink({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable accessibilityRole="link" onPress={onPress} hitSlop={12}><Txt v="strong" color={colors.navy} style={{ fontSize: 14 }}>{label}</Txt></Pressable>;
}
export function Chip({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  return (
    <View style={[s.chip, { backgroundColor: tones[tone].bg }]}>
      {icon && <Icon name={icon} size={13} color={tones[tone].fg} strokeWidth={2.2} />}
      <Txt v="label" color={tones[tone].fg} style={{ fontSize: 12.5 }}>{label}</Txt>
    </View>
  );
}
/** A row of choices where one is selected: filters, half-day, category. */
export function Choices<K extends string>({ options, value, onChange, label, scroll }: { options: { key: K; label: string }[]; value: K; onChange: (k: K) => void; label: string; scroll?: boolean }) {
  const row = (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={[s.choices, scroll && { flexWrap: 'nowrap' }]}>
      {options.map(o => {
        const on = o.key === value;
        return (
          <Pressable key={o.key} accessibilityRole="radio" accessibilityState={{ checked: on }} aria-checked={on} onPress={() => onChange(o.key)}
            style={[s.choice, on && { backgroundColor: colors.navy, borderColor: colors.navy }]}>
            <Txt v="label" color={on ? '#FFFFFF' : colors.text2} style={{ fontSize: 14 }}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
  return scroll ? <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -16 }} contentContainerStyle={{ paddingHorizontal: 16 }}>{row}</ScrollView> : row;
}
/** Two or three equal views of the same tab, on the navy header. */
export function Segments<K extends string>({ options, value, onChange }: { options: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <View accessibilityRole="tablist" style={s.segments}>
      {options.map(o => {
        const on = o.key === value;
        return (
          <Pressable key={o.key} accessibilityRole="tab" accessibilityState={{ selected: on }} aria-selected={on} onPress={() => onChange(o.key)} style={[s.segment, on && { backgroundColor: '#FFFFFF' }]}>
            <Txt v="strong" color={on ? colors.navy : '#FFFFFF'} style={{ fontSize: 14 }}>{o.label}</Txt>
          </Pressable>
        );
      })}
    </View>
  );
}
export function Field({ label, error, help, multiline, style, ...p }: TextInputProps & { label: string; error?: string; help?: string }) {
  return (
    <View style={[{ gap: 6 }, style as StyleProp<ViewStyle>]}>
      <Txt v="label" color={colors.text2}>{label}</Txt>
      <TextInput accessibilityLabel={label} placeholderTextColor={colors.muted} multiline={multiline} {...p}
        style={[s.input, multiline && { minHeight: 92, paddingTop: 12, textAlignVertical: 'top' }, !!error && { borderColor: tones.danger.solid }]} />
      {error ? <Txt v="small" color={tones.danger.fg} accessibilityLiveRegion="polite">{error}</Txt> : help ? <Txt v="small" color={colors.muted}>{help}</Txt> : null}
    </View>
  );
}

// ---------- display ----------
export function Avatar({ name, size = 40 }: { name: string; size?: number }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#D8E7F8', alignItems: 'center', justifyContent: 'center' }} accessible={false}>
      <Text style={{ fontFamily: font.head, fontSize: size * 0.36, color: colors.navy }}>{initials(name)}</Text>
    </View>
  );
}
export function IconTile({ icon, tone = 'neutral' }: { icon: IconName; tone?: Tone }) {
  return <View style={[s.tile, { backgroundColor: tone === 'neutral' ? colors.navySoft : tones[tone].bg }]}><Icon name={icon} size={20} color={tone === 'neutral' ? colors.navy : tones[tone].fg} /></View>;
}
export function ListRow({ icon, tone, avatar, title, sub, right, onPress, chevron = !!onPress }: { icon?: IconName; tone?: Tone; avatar?: string; title: string; sub?: string; right?: ReactNode; onPress?: () => void; chevron?: boolean }) {
  const inner = (
    <>
      {icon && <IconTile icon={icon} tone={tone} />}
      {avatar && <Avatar name={avatar} />}
      <View style={{ flex: 1, gap: 1 }}>
        <Txt v="strong">{title}</Txt>
        {!!sub && <Txt v="small" color={colors.muted}>{sub}</Txt>}
      </View>
      {right && <View style={{ justifyContent: 'center' }}>{right}</View>}
      {chevron && <Icon name="chev" size={18} color={colors.muted} />}
    </>
  );
  return onPress
    ? <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.row, pressed && { backgroundColor: colors.surface2 }]}>{inner}</Pressable>
    : <View style={s.row}>{inner}</View>;
}
export function Detail({ label, value, before }: { label: string; value: string; before?: string }) {
  return (
    <View style={s.detail}>
      <Txt v="body" color={colors.muted} style={{ width: 116 }}>{label}</Txt>
      <View style={{ flex: 1 }}>
        {before && <Txt v="small" color={colors.muted} style={{ textDecorationLine: 'line-through' }} accessibilityLabel={`Was ${before}`}>{before}</Txt>}
        <Txt v="strong">{value}</Txt>
      </View>
    </View>
  );
}
export function Banner({ tone = 'info', icon = 'info', children }: { tone?: Tone; icon?: IconName; children: ReactNode }) {
  return (
    <View style={[s.banner, { backgroundColor: tones[tone].bg }]} accessibilityLiveRegion="polite">
      <Icon name={icon} size={20} color={tones[tone].fg} />
      <View style={{ flex: 1 }}>{typeof children === 'string' ? <Txt v="body" color={tones[tone].fg}>{children}</Txt> : children}</View>
    </View>
  );
}
export function Meter({ value, color = colors.navy, label }: { value: number; color?: string; label: string }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }} style={s.meter}>
      <View style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%`, height: '100%', borderRadius: 4, backgroundColor: color }} />
    </View>
  );
}
export function Empty({ icon = 'check', title, text, children }: { icon?: IconName; title: string; text?: string; children?: ReactNode }) {
  return (
    <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 32 }}>
      <IconTile icon={icon} />
      <Txt v="heading" style={{ textAlign: 'center' }}>{title}</Txt>
      {text && <Txt color={colors.muted} style={{ textAlign: 'center' }}>{text}</Txt>}
      {children}
    </Card>
  );
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  body: { padding: 16, gap: 20, width: '100%', maxWidth: 640, alignSelf: 'center' },
  footer: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, paddingTop: 12, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
  header: { backgroundColor: colors.navy, paddingHorizontal: 16, paddingBottom: 16, gap: 14 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowLine: { borderTopWidth: 1, borderTopColor: colors.border },
  button: { minHeight: 50, paddingHorizontal: 18, borderRadius: radius.control, borderWidth: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  buttonSmall: { minHeight: 44, paddingHorizontal: 14 },
  iconButton: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: 1, right: 0, minWidth: 18, height: 18, borderRadius: 9, paddingHorizontal: 4, backgroundColor: colors.red, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontFamily: font.semibold, fontSize: 11, color: '#FFFFFF' },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 8 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  segments: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: radius.control, padding: 3 },
  segment: { flex: 1, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.borderStrong, borderRadius: radius.control, backgroundColor: colors.surface, paddingHorizontal: 14, fontFamily: font.regular, fontSize: 16, color: colors.text },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12, minHeight: 60 },
  detail: { flexDirection: 'row', gap: 12, paddingHorizontal: 16, paddingVertical: 11 },
  banner: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: radius.control },
  meter: { height: 7, borderRadius: 4, backgroundColor: '#DFE7F1', overflow: 'hidden' },
});
