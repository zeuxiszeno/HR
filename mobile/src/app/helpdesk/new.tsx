import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Choices, Field, Screen, Txt } from '@/components/ui';
import { ticketCategories } from '@/data/sample';
import { useStore } from '@/data/store';

export default function NewTicket() {
  const params = useLocalSearchParams<{ subject?: string }>();
  const { addTicket, say } = useStore();
  const [category, setCategory] = useState(params.subject ? 'Documents' : 'Payroll');
  const [subject, setSubject] = useState(params.subject ?? '');
  const [text, setText] = useState('');
  const send = () => { addTicket({ subject: subject.trim(), category }, text.trim()); router.back(); say('Ticket sent to HR'); };
  return (
    <Screen footer={<Button label="Send ticket" style={{ flex: 1 }} disabled={!subject.trim() || !text.trim()} onPress={send} />}>
      <View style={{ gap: 8 }}>
        <Txt v="label">What is it about?</Txt>
        <Choices label="Category" value={category} onChange={setCategory} options={ticketCategories.map(c => ({ key: c, label: c }))} />
      </View>
      <Field label="Subject" value={subject} onChangeText={setSubject} />
      <Field label="Details" value={text} onChangeText={setText} multiline />
    </Screen>
  );
}
