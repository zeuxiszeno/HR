import { router } from 'expo-router';

import { Button, Chip, Empty, ListRow, Rows, Screen, Section } from '@/components/ui';
import { ticketStates, type Ticket } from '@/data/sample';
import { useStore } from '@/data/store';
import { fdate } from '@/lib/format';

export default function Helpdesk() {
  const { tickets } = useStore();
  const open = tickets.filter(t => t.state !== 'resolved');
  const done = tickets.filter(t => t.state === 'resolved');
  const row = (t: Ticket) => <ListRow key={t.id} title={t.subject} sub={`${t.category}, ${fdate(t.created)}`} right={<Chip {...ticketStates[t.state]} />} chevron={false} onPress={() => router.push({ pathname: '/helpdesk/[id]', params: { id: t.id } })} />;
  return (
    <Screen footer={<Button label="Raise a ticket" icon="plus" style={{ flex: 1 }} onPress={() => router.push('/helpdesk/new')} />}>
      <Section title="Open">{open.length ? <Rows>{open.map(row)}</Rows> : <Empty title="No open tickets" />}</Section>
      {done.length > 0 && <Section title="Resolved"><Rows>{done.map(row)}</Rows></Section>}
    </Screen>
  );
}
