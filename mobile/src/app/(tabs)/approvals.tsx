import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Swipeable, { SwipeDirection, type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

import { Icon } from '@/components/icon';
import { RemarksSheet } from '@/components/overlays';
import { Avatar, Button, Card, Chip, Choices, Empty, ListRow, Rows, Screen, Segments, TabHeader, Txt } from '@/components/ui';
import { byId, dueLabel, leaveType, requestStates, type Approval, type ApprovalKind } from '@/data/sample';
import { useMe, useStore } from '@/data/store';
import { fday, frange } from '@/lib/format';
import { colors, radius, tones } from '@/theme';

export default function Approvals() {
  const me = useMe();
  const { approvals } = useStore();
  const [view, setView] = useState<'inbox' | 'mine'>('inbox');
  return (
    <>
      <TabHeader title="Approvals">{me.isManager && <Segments value={view} onChange={setView} options={[{ key: 'inbox', label: `To approve (${approvals.length})` }, { key: 'mine', label: 'My requests' }]} />}</TabHeader>
      {me.isManager && view === 'inbox' ? <Inbox /> : <MyRequests />}
    </>
  );
}

function Inbox() {
  const { approvals, decide } = useStore();
  const [kind, setKind] = useState<ApprovalKind | 'All'>('All');
  const [refusing, setRefusing] = useState<Approval | null>(null);
  const kinds = [...new Set(approvals.map(a => a.kind))];
  const active = kind !== 'All' && !kinds.includes(kind) ? 'All' : kind;
  const rows = approvals.filter(a => active === 'All' || a.kind === active).sort((a, b) => a.due - b.due);
  if (!approvals.length) return <Screen inTabs><Empty title="You're all caught up" text="New requests from your team appear here." /></Screen>;
  return (
    <Screen inTabs>
      <Choices scroll label="Filter by type" value={active} onChange={setKind} options={(['All', ...kinds] as const).map(k => ({ key: k, label: k }))} />
      <View style={{ gap: 12 }}>
        {rows.map(a => <Request key={a.id} a={a} onApprove={() => decide(a, 'approve')} onRefuse={() => setRefusing(a)} />)}
        <Txt v="small" color={colors.muted} style={{ textAlign: 'center' }}>Swipe right to approve, left to refuse</Txt>
      </View>
      {refusing && <RemarksSheet danger title={`Refuse ${byId(refusing.person)?.name}'s request?`} label="Reason" action="Refuse" onClose={() => setRefusing(null)} onSubmit={() => { decide(refusing, 'refuse'); setRefusing(null); }} />}
    </Screen>
  );
}

function Request({ a, onApprove, onRefuse }: { a: Approval; onApprove: () => void; onRefuse: () => void }) {
  const who = byId(a.person)!;
  const swipe = useRef<SwipeableMethods>(null);
  const swiping = useRef(false); // so letting go of a swipe does not also open the request
  const behind = (approve: boolean) => (
    <View style={[s.behind, { backgroundColor: approve ? tones.success.solid : tones.danger.bg, alignItems: approve ? 'flex-start' : 'flex-end' }]}>
      <Icon name={approve ? 'check' : 'x'} size={26} color={approve ? '#FFFFFF' : tones.danger.fg} strokeWidth={2.4} />
    </View>
  );
  return (
    <Swipeable ref={swipe} friction={1.6} leftThreshold={90} rightThreshold={90} containerStyle={{ borderRadius: radius.card }} renderLeftActions={() => behind(true)} renderRightActions={() => behind(false)}
      onSwipeableOpenStartDrag={() => { swiping.current = true; setTimeout(() => { swiping.current = false; }, 1000); }}
      onSwipeableOpen={side => { swipe.current?.close(); if (side === SwipeDirection.RIGHT) onApprove(); else onRefuse(); }}>
      <Card style={{ gap: 14 }}>
        <Pressable accessibilityRole="button" accessibilityHint="Opens the request" onPress={() => { if (!swiping.current) router.push({ pathname: '/approvals/[id]', params: { id: a.id } }); }} style={{ flexDirection: 'row', gap: 12 }}>
          <Avatar name={who.name} />
          <View style={{ flex: 1 }}>
            <Txt v="strong">{who.name}</Txt>
            <Txt color={colors.text2}>{a.summary}</Txt>
            <Txt v="small" color={colors.muted}>{a.lines[0].label === 'Dates' || a.lines[0].label === 'Date' ? a.lines[0].value : a.reason}</Txt>
          </View>
          <Chip {...dueLabel(a.due)} />
        </Pressable>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Button small label="Approve" kind="success" style={{ flex: 1 }} onPress={onApprove} accessibilityLabel={`Approve ${who.name}, ${a.summary}`} />
          <Button small label="Refuse" kind="danger" style={{ flex: 1 }} onPress={onRefuse} accessibilityLabel={`Refuse ${who.name}, ${a.summary}`} />
        </View>
      </Card>
    </Swipeable>
  );
}

function MyRequests() {
  const { leaves, corrections } = useStore();
  return (
    <Screen inTabs>
      <Rows>
        {corrections.map(d => <ListRow key={d} title="Attendance correction" sub={fday(d)} right={<Chip {...requestStates.to_approve} />} />)}
        {leaves.map(l => <ListRow key={l.id} title={leaveType(l.type).name} sub={frange(l.from, l.to)} right={<Chip {...requestStates[l.state]} />} chevron={false} onPress={() => router.push({ pathname: '/leave/[id]', params: { id: l.id } })} />)}
      </Rows>
    </Screen>
  );
}
const s = StyleSheet.create({ behind: { width: 140, margin: 2, borderRadius: radius.card, justifyContent: 'center', paddingHorizontal: 28 } });
