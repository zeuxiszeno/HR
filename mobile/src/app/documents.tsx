import { useState } from 'react';

import { Sheet } from '@/components/overlays';
import { Button, Chip, ListRow, Rows, Screen, Section } from '@/components/ui';
import type { Doc } from '@/data/sample';
import { useStore } from '@/data/store';

export default function Documents() {
  const { documents, uploadDocument, say } = useStore();
  const [adding, setAdding] = useState<Doc | null>(null);
  const needed = documents.filter(d => d.state === 'needed');
  const send = () => { uploadDocument(adding!.id); say(`${adding!.name} sent to HR for checking`); setAdding(null); };
  return (
    <Screen>
      {needed.length > 0 && (
        <Section title="HR needs these">
          <Rows>{needed.map(d => <ListRow key={d.id} icon="upload" tone="danger" title={d.name} sub={d.note} right={<Button small label="Add" onPress={() => setAdding(d)} accessibilityLabel={`Add ${d.name}`} />} />)}</Rows>
        </Section>
      )}
      <Section title="On file">
        <Rows>{documents.filter(d => d.state !== 'needed').map(d => <ListRow key={d.id} icon="file" title={d.name} sub={d.category} right={d.state === 'verified' ? <Chip label="Verified" tone="success" icon="check" /> : <Chip label="With HR" tone="info" icon="clock" />} />)}</Rows>
      </Section>
      {adding && (
        <Sheet title={`Add ${adding.name}`} onClose={() => setAdding(null)}>
          <Button label="Take a photo" icon="camera" onPress={send} />
          <Button label="Choose a file" icon="clip" kind="outline" onPress={send} />
        </Sheet>
      )}
    </Screen>
  );
}
