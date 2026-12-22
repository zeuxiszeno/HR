import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Month } from '@/components/month';
import { Between, Button, Card, Chip, ListRow, Rows, Screen, Section, Segments, TabHeader, Txt } from '@/components/ui';
import { dayStatus, pastDay, people, presence, workedMinutes, type Day, type DayStatus } from '@/data/sample';
import { useClock, useMe, useStore } from '@/data/store';
import { addDays, duration, fday, today } from '@/lib/format';
import { colors, tones } from '@/theme';

export default function Attendance() {
  const me = useMe();
  const params = useLocalSearchParams<{ view?: string }>();
  const [view, setView] = useState<'mine' | 'team'>('mine');
  useEffect(() => { if (params.view === 'team') { setView('team'); router.setParams({ view: undefined }); } }, [params.view]);
  return (
    <>
      <TabHeader title="Attendance">{me.isManager && <Segments value={view} onChange={setView} options={[{ key: 'mine', label: 'Mine' }, { key: 'team', label: 'My team' }]} />}</TabHeader>
      {view === 'team' && me.isManager ? <Team /> : <Mine />}
    </>
  );
}

function Mine() {
  const { punches, open, leaves, corrections } = useStore();
  const now = useClock();
  const [picked, setPicked] = useState(today());
  const [month, setMonth] = useState(today().slice(0, 7));
  const dayOf = (d: string): Day => (d === today() ? { date: d, status: 'present', punches } : pastDay(d, leaves));
  const day = dayOf(picked);
  const isToday = picked === today();

  const counts: Partial<Record<DayStatus, number>> = {};
  for (let d = `${month}-01`; d.startsWith(month) && d < today(); d = addDays(d, 1)) { const k = pastDay(d, leaves).status; counts[k] = (counts[k] ?? 0) + 1; }
  const summary = (['present', 'late', 'leave', 'exception'] as const).map(k => ({ k, n: counts[k] ?? 0 }));
  const status = isToday ? (open ? { label: 'In now', tone: 'success' as const } : punches.length ? { label: 'Checked out', tone: 'neutral' as const } : { label: 'Not checked in', tone: 'neutral' as const }) : dayStatus[day.status];
  const works = !['off', 'holiday', 'leave'].includes(day.status);

  return (
    <Screen inTabs>
      <Card style={{ gap: 12 }}>
        <Month month={month} onMonth={setMonth} maxMonth={today().slice(0, 7)} from={picked} onDay={setPicked} disabled={d => d > today()}
          muted={d => ['off', 'holiday'].includes(pastDay(d, leaves).status)}
          mark={d => {
            if (d >= today()) return undefined;
            const k = pastDay(d, leaves).status;
            return k === 'off' || k === 'holiday' ? undefined : { color: tones[dayStatus[k].tone].solid, label: dayStatus[k].label, hollow: k === 'exception' || k === 'late' };
          }} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 18, rowGap: 6, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12 }}>
          {summary.map(({ k, n }) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={[{ width: 9, height: 9, borderRadius: 5 }, k === 'exception' || k === 'late' ? { borderWidth: 2, borderColor: tones[dayStatus[k].tone].solid } : { backgroundColor: tones[dayStatus[k].tone].solid }]} />
              <Txt v="small" color={colors.text2}>{n} {dayStatus[k].label.toLowerCase()}</Txt>
            </View>
          ))}
        </View>
      </Card>

      <Section title={isToday ? 'Today' : fday(picked)} action={<Chip {...status} />}>
        {day.punches.length > 0 ? (
          <Rows>
            <View style={{ padding: 16 }}><Between><Txt color={colors.muted}>On premises</Txt><Txt v="heading">{duration(workedMinutes(day.punches, isToday ? now : undefined))}</Txt></Between></View>
            {day.punches.map(p => <ListRow key={p.time + p.point} icon={p.point === 'in' ? 'plus' : 'out'} title={p.point === 'in' ? 'Entry' : 'Exit'} sub={p.source} right={<Txt v="strong" style={{ fontVariant: ['tabular-nums'] }}>{p.time}</Txt>} />)}
          </Rows>
        ) : (
          <Card><Txt color={colors.muted}>{day.note ?? (isToday ? 'Your entries appear here after you check in.' : 'No entries on this day.')}</Txt></Card>
        )}
        {day.punches.length > 0 && day.note && <Txt color={tones.danger.fg}>{day.note}</Txt>}
        {works && !isToday && (corrections.includes(picked)
          ? <Chip label="Correction sent to your manager" tone="info" icon="clock" />
          : <Button label="Request correction" kind={day.status === 'exception' ? 'primary' : 'outline'} onPress={() => router.push({ pathname: '/attendance/correction', params: { date: picked } })} />)}
      </Section>
    </Screen>
  );
}

function Team() {
  const team = people.filter(p => p.manager === 'priya');
  return (
    <Screen inTabs>
      {(['out', 'leave', 'in'] as const).map(k => {
        const group = team.filter(p => p.presence === k);
        return group.length > 0 && (
          <Section key={k} title={`${presence[k].label} (${group.length})`}>
            <Rows>{group.map(p => <ListRow key={p.id} avatar={p.name} title={p.name} sub={p.title} right={p.since ? <Txt v="strong" style={{ fontVariant: ['tabular-nums'] }}>{p.since}</Txt> : undefined} onPress={() => router.push({ pathname: '/directory/[id]', params: { id: p.id } })} />)}</Rows>
          </Section>
        );
      })}
    </Screen>
  );
}
