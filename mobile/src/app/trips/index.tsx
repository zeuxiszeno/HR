import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Between, Button, Card, Chip, ListRow, Meter, Rows, Screen, Section, Txt } from '@/components/ui';
import { trips } from '@/data/sample';
import { useStore } from '@/data/store';
import { fdate, frange, inr } from '@/lib/format';
import { colors, tones } from '@/theme';

export default function Trips() {
  const { expenses } = useStore();
  const [now, ...later] = trips;
  const mine = expenses.filter(e => e.trip === now.id);
  const spent = mine.reduce((n, e) => n + e.amount, 0);
  const left = now.advance - spent;
  return (
    <Screen footer={<Button label="Add expense" icon="plus" style={{ flex: 1 }} onPress={() => router.push('/trips/expense')} />}>
      <Card style={{ gap: 14 }}>
        <Between>
          <View style={{ flex: 1 }}><Txt v="heading" accessibilityRole="header">{now.name}</Txt><Txt v="small" color={colors.muted}>{frange(now.from, now.to)}</Txt></View>
          <Chip {...now.state} />
        </Between>
        <View>
          <Txt v="small" color={colors.muted}>{left >= 0 ? 'Left in trip wallet' : 'G-TEC owes you'}</Txt>
          <Txt v="figure" color={colors.navy} style={{ fontSize: 34, lineHeight: 42 }}>{inr(Math.abs(left))}</Txt>
        </View>
        <Meter value={spent / now.advance} label={`Spent ${inr(spent)} of ${inr(now.advance)}`} />
        <View style={s.sums}>
          <Txt v="small" color={colors.text2}>Spent {inr(spent)}</Txt>
          <Txt v="small" color={colors.text2}>Advance {inr(now.advance)}</Txt>
        </View>
      </Card>
      <Section title="Expenses">
        <Rows>{mine.map(e => <ListRow key={e.id} title={e.name} sub={`${e.kind}, ${fdate(e.date)}`} right={<View style={{ alignItems: 'flex-end' }}><Txt v="strong" style={{ fontVariant: ['tabular-nums'] }}>{inr(e.amount)}</Txt>{!e.receipt && <Txt v="small" color={tones.warning.fg}>No receipt</Txt>}</View>} />)}</Rows>
      </Section>
      <Section title="Next trips"><Rows>{later.map(t => <ListRow key={t.id} icon="truck" title={t.name} sub={`${frange(t.from, t.to)}. ${t.purpose}`} right={<Chip {...t.state} />} />)}</Rows></Section>
    </Screen>
  );
}
const s = StyleSheet.create({ sums: { flexDirection: 'row', justifyContent: 'space-between' } });
