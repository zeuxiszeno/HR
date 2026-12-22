import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from './icon';
import { Txt } from './ui';
import { colors, font } from '@/theme';
import { addDays, fdate, iso, monthName, pad, parse, shiftMonth, weekday } from '@/lib/format';

export type DayMark = { color: string; label: string; hollow?: boolean };
type Props = {
  month: string; onMonth: (m: string) => void;
  from?: string; to?: string; onDay: (d: string) => void;
  mark?: (d: string) => DayMark | undefined;
  muted?: (d: string) => boolean; disabled?: (d: string) => boolean; maxMonth?: string;
};

/** Month grid, Monday first. Used to read attendance and to pick leave dates. */
export function Month({ month, onMonth, from, to = from, onDay, mark, muted, disabled, maxMonth }: Props) {
  const first = `${month}-01`;
  const count = new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
  const lead = (parse(first).getDay() + 6) % 7;
  const cells = Array.from({ length: Math.ceil((lead + count) / 7) * 7 }, (_, i) => (i >= lead && i < lead + count ? `${month}-${pad(i - lead + 1)}` : null));
  const now = iso(new Date());
  const last = !!maxMonth && month >= maxMonth;
  const nav = (n: -1 | 1, off = false) => (
    <Pressable accessibilityRole="button" accessibilityLabel={n < 0 ? 'Previous month' : 'Next month'} accessibilityState={{ disabled: off }} disabled={off} onPress={() => onMonth(shiftMonth(month, n))} style={[s.nav, off && { opacity: 0.3 }]}>
      <Icon name={n < 0 ? 'left' : 'chev'} color={colors.navy} />
    </Pressable>
  );
  return (
    <View>
      <View style={s.head}>{nav(-1)}<Txt v="strong" accessibilityLiveRegion="polite">{monthName(month)}</Txt>{nav(1, last)}</View>
      <View style={s.week}>{Array.from({ length: 7 }, (_, i) => <Txt key={i} v="label" color={colors.muted} style={s.dow}>{weekday(addDays('2026-11-16', i)).slice(0, 2)}</Txt>)}</View>
      {Array.from({ length: cells.length / 7 }, (_, w) => (
        <View key={w} style={s.week}>
          {cells.slice(w * 7, w * 7 + 7).map((d, i) => {
            if (!d) return <View key={i} style={s.cell} />;
            const m = mark?.(d);
            const edge = d === from || d === to;
            const inside = !!from && !!to && d > from && d < to;
            const off = disabled?.(d);
            return (
              <Pressable key={i} accessibilityRole="button" accessibilityState={{ selected: edge || inside, disabled: off }} disabled={off} onPress={() => onDay(d)}
                accessibilityLabel={`${weekday(d)} ${fdate(d)}${m ? `, ${m.label}` : ''}`} style={[s.cell, inside && { backgroundColor: '#D8E7F8' }]}>
                <View style={[s.day, d === now && s.today, edge && { backgroundColor: colors.navy, borderColor: colors.navy }]}>
                  <Txt style={{ fontFamily: edge || d === now ? font.semibold : font.regular, fontVariant: ['tabular-nums'], opacity: off ? 0.4 : 1 }} color={edge ? '#FFFFFF' : muted?.(d) ? colors.muted : colors.text}>{+d.slice(8)}</Txt>
                </View>
                <View style={[s.dot, m && (m.hollow ? { borderWidth: 1.5, borderColor: m.color } : { backgroundColor: m.color })]} />
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}
const s = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  nav: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  week: { flexDirection: 'row' },
  dow: { flex: 1, textAlign: 'center', paddingVertical: 4 },
  cell: { flex: 1, height: 48, alignItems: 'center', justifyContent: 'center', gap: 2 },
  day: { width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  today: { borderColor: colors.navy },
  dot: { width: 7, height: 7, borderRadius: 4 },
});
