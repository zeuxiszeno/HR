import { router } from 'expo-router';
import { View } from 'react-native';

import { Between, Button, Card, Chip, Empty, ListRow, Meter, Rows, Screen, Section, TabHeader, Txt } from '@/components/ui';
import { balances, holidays, leaveType, requestStates, type LeaveRequest } from '@/data/sample';
import { useStore } from '@/data/store';
import { days, fdate, frange, today, weekday } from '@/lib/format';
import { colors, tones } from '@/theme';

export default function Leave() {
  const { leaves, available } = useStore();
  const upcoming = leaves.filter(l => l.to >= today() && l.state !== 'withdrawn' && l.state !== 'refused');
  const past = leaves.filter(l => !upcoming.includes(l));
  const row = (l: LeaveRequest) => (
    <ListRow key={l.id} title={leaveType(l.type).name} sub={`${frange(l.from, l.to)}, ${l.unit === 'full' ? days(l.days) : l.unit === 'first_half' ? 'first half' : 'second half'}`}
      right={<Chip {...requestStates[l.state]} />} chevron={false} onPress={() => router.push({ pathname: '/leave/[id]', params: { id: l.id } })} />
  );
  return (
    <>
      <TabHeader title="Leave" />
      <Screen inTabs>
        <Card style={{ gap: 16 }}>
          {balances.map(b => {
            const pending = available(b.type)?.pending ?? 0;
            return (
              <View key={b.type} style={{ gap: 6 }}>
                <Between>
                  <Txt v="strong">{leaveType(b.type).name}</Txt>
                  <Txt color={colors.muted}><Txt v="heading" color={colors.navy}>{b.left}</Txt> of {b.of} left</Txt>
                </Between>
                <Meter value={b.left / b.of} label={`${leaveType(b.type).name}, ${b.left} of ${b.of} days left`} />
                {pending > 0 && <Txt v="small" color={tones.warning.fg}>{days(pending)} waiting for approval</Txt>}
              </View>
            );
          })}
          <Button label="Apply for leave" icon="plus" onPress={() => router.push('/leave/new')} />
        </Card>
        <Section title="Coming up">{upcoming.length ? <Rows>{upcoming.map(row)}</Rows> : <Empty icon="plane" title="No leave planned" />}</Section>
        <Section title="Holidays">
          <Rows>{holidays.filter(h => h.date >= today()).slice(0, 3).map(h => <ListRow key={h.date} icon="calendar" title={h.name} sub={`${weekday(h.date)}, ${fdate(h.date, true)}`} />)}</Rows>
        </Section>
        {past.length > 0 && <Section title="Past requests"><Rows>{past.map(row)}</Rows></Section>}
      </Screen>
    </>
  );
}
