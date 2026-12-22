import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { RemarksSheet } from '@/components/overlays';
import { ApprovalPath } from '@/components/path';
import { Avatar, Button, Chip, Detail, Empty, Rows, Screen, Section, Txt } from '@/components/ui';
import { byId, dueLabel } from '@/data/sample';
import { useMe, useStore } from '@/data/store';
import { fdate } from '@/lib/format';
import { colors } from '@/theme';

export default function ApprovalDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const me = useMe();
  const { approvals, decide } = useStore();
  const [ask, setAsk] = useState<'refuse' | 'info' | null>(null);
  const a = approvals.find(x => x.id === id);
  if (!a) return <Screen><Empty title="This request has been decided" /></Screen>;
  const who = byId(a.person)!;
  const done = (d: 'approve' | 'refuse' | 'info') => { router.back(); decide(a, d); };
  return (
    <Screen footer={<><Button label="Approve" kind="success" style={{ flex: 1 }} onPress={() => done('approve')} /><Button label="Refuse" kind="danger" style={{ flex: 1 }} onPress={() => setAsk('refuse')} /></>}>
      <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <Avatar name={who.name} size={52} />
        <View style={{ flex: 1 }}>
          <Txt v="heading" accessibilityRole="header">{who.name}</Txt>
          <Txt v="small" color={colors.muted}>{who.title}</Txt>
        </View>
        <Chip {...dueLabel(a.due)} />
      </View>
      <Section title={a.summary}>
        <Rows>
          {a.lines.map(l => <Detail key={l.label} {...l} />)}
          <Detail label="Reason" value={a.reason} />
        </Rows>
      </Section>
      <Section title="Approval">
        <ApprovalPath steps={[{ title: `${who.name} sent the request`, note: fdate(a.submitted), state: 'done' }, { title: `You, ${me.title}`, note: 'Waiting for your decision', state: 'waiting' }, ...(a.next ? [{ title: a.next, state: 'next' as const }] : [])]} />
      </Section>
      <Button label="Ask for more information" kind="outline" onPress={() => setAsk('info')} />
      {ask && <RemarksSheet danger={ask === 'refuse'} title={ask === 'refuse' ? 'Refuse this request?' : 'Ask for more information'} label={ask === 'refuse' ? 'Reason' : 'What do you need?'} action={ask === 'refuse' ? 'Refuse' : 'Send'} onClose={() => setAsk(null)} onSubmit={() => { setAsk(null); done(ask); }} />}
    </Screen>
  );
}
