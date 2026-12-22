import { useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { ApprovalPath, type Step } from '@/components/path';
import { Button, Chip, Detail, Empty, Rows, Screen, Section, Txt } from '@/components/ui';
import { byId, leaveType, requestStates } from '@/data/sample';
import { useMe, useStore } from '@/data/store';
import { days, fdate, frange, today } from '@/lib/format';

export default function LeaveDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { leaves, withdrawLeave } = useStore();
  const manager = byId(useMe().manager)?.name ?? '';
  const l = leaves.find(x => x.id === id);
  if (!l) return <Screen><Empty icon="plane" title="This request is not here" /></Screen>;

  const waiting = l.state === 'to_approve' || l.state === 'second';
  const steps: Step[] = [{ title: 'You sent the request', note: fdate(l.submitted), state: 'done' }];
  if (l.state !== 'withdrawn') {
    steps.push({ title: manager, note: l.state === 'to_approve' ? 'Waiting for a decision' : l.state === 'refused' ? 'Refused: overlaps with exam week' : 'Approved', state: l.state === 'to_approve' ? 'waiting' : l.state === 'refused' ? 'refused' : 'done' });
    if (l.days >= 2 && l.state !== 'refused') steps.push({ title: 'Meera Nair, HR Head', note: l.state === 'second' ? 'Waiting for a decision' : undefined, state: l.state === 'second' ? 'waiting' : l.state === 'approved' ? 'done' : 'next' });
  }
  return (
    <Screen footer={waiting && l.from > today() ? <Button label="Withdraw request" kind="danger" style={{ flex: 1 }} onPress={() => withdrawLeave(l.id)} /> : undefined}>
      <View style={{ gap: 8 }}>
        <Chip {...requestStates[l.state]} />
        <Txt v="title" accessibilityRole="header">{leaveType(l.type).name}</Txt>
      </View>
      <Rows>
        <Detail label="Dates" value={frange(l.from, l.to)} />
        <Detail label="Length" value={l.unit === 'full' ? days(l.days) : `Half day, ${l.unit === 'first_half' ? 'first' : 'second'} half`} />
        <Detail label="Reason" value={l.reason} />
        {l.document && <Detail label="Document" value={l.document} />}
      </Rows>
      <Section title="Approval"><ApprovalPath steps={steps} /></Section>
    </Screen>
  );
}
