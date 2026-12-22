import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Avatar, Button, Card, Chip, IconButton, ListRow, Rows, Screen, Section, TabHeader, TextLink, Txt } from '@/components/ui';
import { balances, leaveType, notices, notifications, payslips, people, SHIFT, presence, workedMinutes } from '@/data/sample';
import { useClock, useMe, useStore } from '@/data/store';
import { duration, fdate, mins, monthName, today, weekday } from '@/lib/format';
import { colors, tones } from '@/theme';

export default function Home() {
  const me = useMe();
  const { read } = useStore();
  const unread = notifications(me.id).filter(n => !n.read && !read.includes(n.id)).length;
  return (
    <>
      <TabHeader title={`Hi, ${me.name.split(' ')[0]}`} sub={`${weekday(today())}, ${fdate(today())}`} right={<IconButton onNavy icon="bell" label="Notifications" badge={unread} onPress={() => router.push('/notifications')} />} />
      <Screen inTabs>
        <Shift />
        <NeedsYou />
        <Section title="Leave left" action={<TextLink label="Apply" onPress={() => router.push('/leave/new')} />}>
          <Card style={s.balances}>
            {balances.map((b, i) => (
              <View key={b.type} style={[s.balance, i > 0 && s.balanceLine]}>
                <Txt v="figure" color={colors.navy}>{b.left}</Txt>
                <Txt v="small" color={colors.muted}>{leaveType(b.type).name.replace(' Leave', '')}</Txt>
              </View>
            ))}
          </Card>
        </Section>
        {me.isManager && <Team />}
        <Section title="More for you">
          <Rows>
            <ListRow icon="rupee" title={`${monthName(payslips(me.id)[0].period)} payslip`} sub="Ready to view" onPress={() => router.push({ pathname: '/payslips/[period]', params: { period: payslips(me.id)[0].period } })} />
            {me.travels && <ListRow icon="truck" title="Kozhikode centres" sub="Trip in progress. Add your expenses" onPress={() => router.push('/trips')} />}
            <ListRow icon="megaphone" title="Annual day at Kochi HQ" sub="All centres close at 3 pm" onPress={() => router.push('/policies/annual-day')} />
          </Rows>
        </Section>
      </Screen>
    </>
  );
}

/** Check in and out, with the shift drawn as a track (replaces the round button in Figure 8, as the web app did). */
function Shift() {
  const me = useMe();
  const { punches, open, punch } = useStore();
  const now = useClock();
  const start = mins(SHIFT.start), end = mins(SHIFT.end);
  // The track runs from an hour before the shift to an hour after it.
  const at = (m: number) => Math.max(0, Math.min(1, (m - start + 60) / (end - start + 120)));
  const pct = (n: number) => `${n * 100}%` as const;
  const spans = punches.flatMap((p, i) => (p.point === 'in' ? [[mins(p.time), mins(punches[i + 1]?.time ?? now)]] : []));
  const last = punches.at(-1);
  return (
    <Card style={{ gap: 14 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Txt v="small" color={colors.muted}>Worked today</Txt>
          <Txt v="figure" style={{ fontSize: 34, lineHeight: 42 }}>{duration(workedMinutes(punches, now))}</Txt>
        </View>
        <Chip label={open ? `In since ${last?.time}` : last ? `Out at ${last.time}` : 'Not checked in'} tone={open ? 'success' : 'neutral'} icon={open ? 'check' : 'clock'} />
      </View>
      <View accessible accessibilityLabel={`${SHIFT.name}, ${SHIFT.start} to ${SHIFT.end}. The time is ${now}`} style={{ gap: 6 }}>
        <View style={s.track}>
          <View style={s.base} />
          <View style={[s.shift, { left: pct(at(start)), right: pct(1 - at(end)) }]} />
          {spans.map(([a, b]) => <View key={a} style={[s.span, { left: pct(at(a)), width: pct(Math.max(0.01, at(b) - at(a))) }]} />)}
          <View style={[s.now, { left: pct(at(mins(now))) }]} />
        </View>
        <View style={{ height: 18 }}>
          <Txt v="small" color={colors.muted} style={[s.tick, { left: pct(at(start)) }]}>{SHIFT.start}</Txt>
          <Txt v="small" color={colors.muted} style={[s.tick, { right: pct(1 - at(end)) }]}>{SHIFT.end}</Txt>
        </View>
      </View>
      <Button label={open ? 'Check out' : 'Check in'} kind={open ? 'outline' : 'primary'} icon="clock" onPress={punch} />
      <View style={s.place}>
        <Icon name="pin" size={16} color={colors.muted} />
        <Txt v="small" color={colors.muted}>{me.travels ? 'Field staff can check in from anywhere' : `Inside ${me.location}`}</Txt>
      </View>
    </Card>
  );
}

function NeedsYou() {
  const { approvals, acked, documents } = useStore();
  const overdue = approvals.filter(a => a.due < 0).length;
  const toRead = notices.filter(n => n.ack && !acked.includes(n.id));
  const pan = documents.find(d => d.state === 'needed');
  if (!approvals.length && !toRead.length && !pan) return null;
  return (
    <Section title="Needs you">
      <Rows>
        {approvals.length > 0 && <ListRow icon="check" tone={overdue ? 'danger' : 'neutral'} title={`${approvals.length} ${approvals.length === 1 ? 'request' : 'requests'} to approve`} sub={overdue ? `${overdue} overdue` : 'None overdue'} onPress={() => router.push('/(tabs)/approvals')} />}
        {pan && <ListRow icon="upload" tone="danger" title={`Upload your ${pan.name}`} sub="Overdue by 2 days" onPress={() => router.push('/documents')} />}
        {toRead.map(n => <ListRow key={n.id} icon="file" title={`Read ${n.title}`} sub="Needs your acknowledgement" onPress={() => router.push({ pathname: '/policies/[id]', params: { id: n.id } })} />)}
      </Rows>
    </Section>
  );
}

function Team() {
  const team = people.filter(p => p.manager === 'priya');
  return (
    <Section title="Team today" action={<TextLink label="See all" onPress={() => router.push({ pathname: '/(tabs)/attendance', params: { view: 'team' } })} />}>
      <Card style={{ gap: 12 }}>
        {(['in', 'leave', 'out'] as const).map(k => {
          const group = team.filter(p => p.presence === k);
          return (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: tones[presence[k].tone].solid }} />
              <Txt v="strong" style={{ flex: 1 }}>{group.length} {presence[k].label.toLowerCase()}</Txt>
              <View style={{ flexDirection: 'row', gap: 4 }} accessible accessibilityLabel={group.map(p => p.name).join(', ')}>{group.map(p => <Avatar key={p.id} name={p.name} size={32} />)}</View>
            </View>
          );
        })}
      </Card>
    </Section>
  );
}

const s = StyleSheet.create({
  balances: { flexDirection: 'row', paddingHorizontal: 0 },
  balance: { flex: 1, alignItems: 'center' },
  balanceLine: { borderLeftWidth: 1, borderLeftColor: colors.border },
  track: { height: 14, justifyContent: 'center' },
  base: { position: 'absolute', left: 0, right: 0, height: 2, borderRadius: 1, backgroundColor: '#D5E1EF' },
  shift: { position: 'absolute', height: 8, borderRadius: 4, backgroundColor: '#D5E1EF' },
  span: { position: 'absolute', height: 8, borderRadius: 4, backgroundColor: colors.navy },
  now: { position: 'absolute', width: 14, height: 14, marginLeft: -7, borderRadius: 7, borderWidth: 3, borderColor: colors.navy, backgroundColor: '#FFFFFF' },
  tick: { position: 'absolute', fontVariant: ['tabular-nums'] },
  place: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
});
