import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Chip, Empty, Field, Screen, Txt } from '@/components/ui';
import { byId, ticketStates } from '@/data/sample';
import { useStore } from '@/data/store';
import { colors } from '@/theme';

export default function TicketDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { tickets, reply } = useStore();
  const [text, setText] = useState('');
  const t = tickets.find(x => x.id === id);
  if (!t) return <Screen><Empty icon="ticket" title="This ticket is not here" /></Screen>;
  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <Chip {...ticketStates[t.state]} />
        <Txt v="title" accessibilityRole="header">{t.subject}</Txt>
        <Txt v="small" color={colors.muted}>{t.id}, {t.category}</Txt>
      </View>
      <View style={{ gap: 12 }}>
        {t.messages.map((m, i) => {
          const mine = m.from === 'me';
          return (
            <View key={i} style={{ alignSelf: mine ? 'flex-end' : 'flex-start', maxWidth: '86%', gap: 4 }}>
              <View style={{ padding: 14, borderRadius: 16, backgroundColor: mine ? colors.navy : colors.surface, borderWidth: mine ? 0 : 1, borderColor: colors.border }}><Txt color={mine ? '#FFFFFF' : colors.text}>{m.text}</Txt></View>
              <Txt v="small" color={colors.muted} style={{ textAlign: mine ? 'right' : 'left' }}>{mine ? 'You' : byId(m.from)?.name}, {m.when}</Txt>
            </View>
          );
        })}
      </View>
      {t.state !== 'resolved' && (
        <View style={{ gap: 10 }}>
          <Field label="Reply" value={text} onChangeText={setText} multiline />
          <Button label="Send reply" disabled={!text.trim()} onPress={() => { reply(t.id, text.trim()); setText(''); }} />
        </View>
      )}
    </Screen>
  );
}
