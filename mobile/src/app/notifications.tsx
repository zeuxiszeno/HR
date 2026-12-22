import { router, type Href } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Button, IconTile, Rows, Screen, Section, Txt } from '@/components/ui';
import { notifications } from '@/data/sample';
import { useMe, useStore } from '@/data/store';
import { colors } from '@/theme';

export default function Notifications() {
  const { read, markRead } = useStore();
  const list = notifications(useMe().id).map(n => ({ ...n, read: n.read || read.includes(n.id) }));
  const unread = list.filter(n => !n.read).map(n => n.id);
  return (
    <Screen>
      {(['Today', 'Earlier'] as const).map(g => (
        <Section key={g} title={g}>
          <Rows>
            {list.filter(n => n.group === g).map(n => (
              <Pressable key={n.id} accessibilityRole="button" accessibilityLabel={`${n.read ? '' : 'New. '}${n.title}. ${n.body}. ${n.when}`} onPress={() => { markRead([n.id]); router.push(n.href as Href); }}
                style={{ flexDirection: 'row', gap: 12, padding: 16, backgroundColor: n.read ? colors.surface : colors.navySoft }}>
                <IconTile icon={n.icon} />
                <View style={{ flex: 1 }}>
                  <Txt v={n.read ? 'body' : 'strong'}>{n.title}</Txt>
                  <Txt v="small" color={colors.muted}>{n.body}</Txt>
                  <Txt v="small" color={colors.muted}>{n.when}</Txt>
                </View>
                {!n.read && <View style={{ width: 10, height: 10, borderRadius: 5, marginTop: 6, backgroundColor: colors.red }} />}
              </Pressable>
            ))}
          </Rows>
        </Section>
      ))}
      {unread.length > 0 && <Button label="Mark all as read" kind="outline" onPress={() => markRead(unread)} />}
    </Screen>
  );
}
