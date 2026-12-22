import { View } from 'react-native';

import { Icon } from './icon';
import { Card, Txt } from './ui';
import { colors, tones } from '@/theme';

export type Step = { title: string; note?: string; state: 'done' | 'waiting' | 'next' | 'refused' };
/** Who has decided and who is next. */
export function ApprovalPath({ steps }: { steps: Step[] }) {
  return (
    <Card>
      {steps.map((x, i) => {
        const c = { done: tones.success.solid, waiting: tones.warning.solid, refused: tones.danger.solid, next: colors.borderStrong }[x.state];
        return (
          <View key={x.title} style={{ flexDirection: 'row', gap: 12 }}>
            <View style={{ alignItems: 'center' }}>
              <View style={{ width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: c, backgroundColor: x.state === 'done' || x.state === 'refused' ? c : colors.surface, alignItems: 'center', justifyContent: 'center' }}>
                {x.state !== 'next' && <Icon name={x.state === 'done' ? 'check' : x.state === 'refused' ? 'x' : 'clock'} size={14} color={x.state === 'waiting' ? c : '#FFFFFF'} strokeWidth={2.4} />}
              </View>
              {i < steps.length - 1 && <View style={{ width: 2, flex: 1, minHeight: 18, backgroundColor: colors.border }} />}
            </View>
            <View style={{ flex: 1, paddingBottom: i < steps.length - 1 ? 14 : 0 }}>
              <Txt v="strong" color={x.state === 'next' ? colors.muted : colors.text}>{x.title}</Txt>
              {x.note && <Txt v="small" color={colors.muted}>{x.note}</Txt>}
            </View>
          </View>
        );
      })}
    </Card>
  );
}
