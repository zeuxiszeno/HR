import { router } from 'expo-router';

import { Chip, ListRow, Rows, Screen, Section } from '@/components/ui';
import { notices, type Notice } from '@/data/sample';
import { useStore } from '@/data/store';

export default function Policies() {
  const { acked } = useStore();
  const row = (n: Notice) => <ListRow key={n.id} icon={n.kind === 'policy' ? 'file' : 'megaphone'} title={n.title} right={!n.ack ? undefined : acked.includes(n.id) ? <Chip label="Read" tone="success" icon="check" /> : <Chip label="To read" tone="warning" />} onPress={() => router.push({ pathname: '/policies/[id]', params: { id: n.id } })} />;
  return (
    <Screen>
      <Section title="News"><Rows>{notices.filter(n => n.kind === 'announcement').map(row)}</Rows></Section>
      <Section title="Policies"><Rows>{notices.filter(n => n.kind === 'policy').map(row)}</Rows></Section>
    </Screen>
  );
}
