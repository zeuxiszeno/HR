import { router, type Href } from 'expo-router';
import { Pressable, View } from 'react-native';

import { Icon, type IconName } from '@/components/icon';
import { Avatar, Button, Card, Chip, ListRow, Rows, Screen, Section, TabHeader, Txt } from '@/components/ui';
import { notices } from '@/data/sample';
import { useMe, useStore } from '@/data/store';
import { colors } from '@/theme';

export default function More() {
  const me = useMe();
  const { acked, documents, tickets, signOut } = useStore();
  const toRead = notices.filter(n => n.ack && !acked.includes(n.id)).length;
  const needed = documents.filter(d => d.state === 'needed').length;
  const open = tickets.filter(t => t.state !== 'resolved').length;
  const go = (icon: IconName, title: string, href: Href, note?: string) => <ListRow key={title} icon={icon} title={title} right={note ? <Chip label={note} tone="info" /> : undefined} onPress={() => router.push(href)} />;
  return (
    <>
      <TabHeader title="More" />
      <Screen inTabs>
        <Pressable accessibilityRole="button" accessibilityLabel="My profile" onPress={() => router.push('/profile')}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <Avatar name={me.name} size={54} />
            <View style={{ flex: 1 }}>
              <Txt v="heading">{me.name}</Txt>
              <Txt v="small" color={colors.muted}>{me.title}</Txt>
            </View>
            <Icon name="chev" size={18} color={colors.muted} />
          </Card>
        </Pressable>
        <Section title="Pay and travel">
          <Rows>
            {go('rupee', 'Payslips', '/payslips')}
            {me.travels && go('truck', 'Trips and expenses', '/trips', '1 active')}
          </Rows>
        </Section>
        <Section title="My records">
          <Rows>
            {go('file', 'My documents', '/documents', needed ? `${needed} needed` : undefined)}
            {go('shield', 'Policies and news', '/policies', toRead ? `${toRead} to read` : undefined)}
          </Rows>
        </Section>
        <Section title="People and help">
          <Rows>
            {go('users', 'Directory', '/directory')}
            {go('help', 'Helpdesk', '/helpdesk', open ? `${open} open` : undefined)}
          </Rows>
        </Section>
        <Button label="Sign out" kind="outline" icon="out" onPress={signOut} />
      </Screen>
    </>
  );
}
