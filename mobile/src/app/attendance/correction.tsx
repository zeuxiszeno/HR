import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Choices, Detail, Field, Rows, Screen, Txt } from '@/components/ui';
import { byId, pastDay } from '@/data/sample';
import { useMe, useStore } from '@/data/store';
import { fday, isTime, typeTime } from '@/lib/format';

type Kind = 'missed_punch' | 'wrong_punch' | 'field_duty';

export default function Correction() {
  const { date } = useLocalSearchParams<{ date: string }>();
  const { addCorrection, say, leaves } = useStore();
  const manager = byId(useMe().manager)?.name;
  const day = pastDay(date, leaves);
  const lastOut = day.punches.at(-1)?.point === 'out' ? day.punches.at(-1)!.time : '';
  const [kind, setKind] = useState<Kind>('missed_punch');
  const [entry, setEntry] = useState(day.punches[0]?.time ?? '');
  const [exit, setExit] = useState(lastOut);
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const bad = {
    entry: !isTime(entry) ? 'Use HH:MM, such as 09:30' : undefined,
    exit: !isTime(exit) ? 'Use HH:MM, such as 18:00' : isTime(entry) && exit <= entry ? 'Must be after the entry time' : undefined,
    reason: !reason.trim() ? 'Tell your manager what happened' : undefined,
  };
  const send = () => {
    setTried(true);
    if (bad.entry || bad.exit || bad.reason) return;
    addCorrection(date);
    router.back();
    say(`Correction sent to ${manager}`);
  };
  return (
    <Screen footer={<Button label="Send for approval" style={{ flex: 1 }} onPress={send} />}>
      <Rows>
        <Detail label="Day" value={fday(date)} />
        <Detail label="Recorded" value={day.punches.map(p => p.time).join(', ') || 'Nothing'} />
      </Rows>
      <View style={{ gap: 8 }}>
        <Txt v="label">What happened</Txt>
        <Choices label="What happened" value={kind} onChange={setKind} options={[{ key: 'missed_punch', label: 'Missed punch' }, { key: 'wrong_punch', label: 'Wrong punch' }, { key: 'field_duty', label: 'Field duty' }]} />
      </View>
      <Card style={{ gap: 14 }}>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <Field label={kind === 'field_duty' ? 'Left at' : 'Actual entry'} value={entry} onChangeText={t => setEntry(typeTime(t))} keyboardType="number-pad" placeholder="09:30" error={tried ? bad.entry : undefined} style={{ flex: 1 }} />
          <Field label={kind === 'field_duty' ? 'Back at' : 'Actual exit'} value={exit} onChangeText={t => setExit(typeTime(t))} keyboardType="number-pad" placeholder="18:00" error={tried ? bad.exit : undefined} style={{ flex: 1 }} />
        </View>
        <Field label="Reason" value={reason} onChangeText={setReason} multiline error={tried ? bad.reason : undefined} />
      </Card>
    </Screen>
  );
}
