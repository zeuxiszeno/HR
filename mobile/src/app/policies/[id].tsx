import { Stack, useLocalSearchParams } from 'expo-router';

import { Banner, Button, Card, Empty, Screen, Txt } from '@/components/ui';
import { notices } from '@/data/sample';
import { useStore } from '@/data/store';
import { colors } from '@/theme';

export default function Policy() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { acked, acknowledge, say } = useStore();
  const n = notices.find(x => x.id === id);
  if (!n) return <Screen><Empty icon="file" title="This page is not here" /></Screen>;
  const done = acked.includes(n.id);
  return (
    <Screen footer={n.ack && !done ? <Button label="I have read this" style={{ flex: 1 }} onPress={() => { acknowledge(n.id); say(`Acknowledged ${n.title}`); }} /> : undefined}>
      <Stack.Screen options={{ title: n.meta }} />
      <Card style={{ gap: 12 }}>
        <Txt v="title" accessibilityRole="header">{n.title}</Txt>
        <Txt color={colors.text2} style={{ fontSize: 16, lineHeight: 25 }}>{n.body}</Txt>
      </Card>
      {n.ack && done && <Banner tone="success" icon="check">You have acknowledged this policy.</Banner>}
    </Screen>
  );
}
