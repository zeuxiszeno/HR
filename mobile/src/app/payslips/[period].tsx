import { Stack, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { Between, Button, Card, Empty, Rows, Screen, Section, Txt } from '@/components/ui';
import { payslips, total } from '@/data/sample';
import { useMe, useStore } from '@/data/store';
import { fdate, inr, monthName } from '@/lib/format';
import { colors } from '@/theme';

export default function Payslip() {
  const { period } = useLocalSearchParams<{ period: string }>();
  const { say } = useStore();
  const p = payslips(useMe().id).find(x => x.period === period);
  if (!p) return <Screen><Empty icon="rupee" title="No payslip for this month" /></Screen>;
  const gross = total(p.earnings), cut = total(p.deductions);
  const lines = (items: [string, number][], label: string, sum: number) => (
    <Rows>
      {items.map(([name, n]) => <View key={name} style={{ paddingHorizontal: 16, paddingVertical: 12 }}><Between><Txt color={colors.text2}>{name}</Txt><Txt style={{ fontVariant: ['tabular-nums'] }}>{inr(n)}</Txt></Between></View>)}
      <View style={{ paddingHorizontal: 16, paddingVertical: 12, backgroundColor: colors.surface2 }}><Between><Txt v="strong">{label}</Txt><Txt v="strong" style={{ fontVariant: ['tabular-nums'] }}>{inr(sum)}</Txt></Between></View>
    </Rows>
  );
  return (
    <Screen footer={<Button label="Download PDF" icon="download" style={{ flex: 1 }} onPress={() => say('Downloads start working once the app is connected')} />}>
      <Stack.Screen options={{ title: monthName(p.period) }} />
      <Card style={{ gap: 2 }}>
        <Txt color={colors.muted}>Take-home pay</Txt>
        <Txt v="figure" color={colors.navy} style={{ fontSize: 34, lineHeight: 42 }}>{inr(gross - cut)}</Txt>
        <Txt v="small" color={colors.muted}>Paid {fdate(p.paidOn, true)} for {p.daysPaid} days</Txt>
      </Card>
      <Section title="Earnings">{lines(p.earnings, 'Total earnings', gross)}</Section>
      <Section title="Deductions">{lines(p.deductions, 'Total deductions', cut)}</Section>
    </Screen>
  );
}
