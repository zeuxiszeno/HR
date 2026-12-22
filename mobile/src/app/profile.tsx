import { router } from 'expo-router';
import { View } from 'react-native';

import { Avatar, Button, Detail, Rows, Screen, Section, Txt } from '@/components/ui';
import { byId } from '@/data/sample';
import { useMe } from '@/data/store';
import { colors } from '@/theme';

export default function Profile() {
  const me = useMe();
  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Avatar name={me.name} size={80} />
        <Txt v="title" accessibilityRole="header">{me.name}</Txt>
        <Txt color={colors.muted}>{me.title}</Txt>
      </View>
      <Section title="Work">
        <Rows>
          <Detail label="Department" value={me.department} />
          <Detail label="Location" value={me.location} />
          <Detail label="Manager" value={byId(me.manager)?.name ?? 'None'} />
          <Detail label="Work email" value={me.email} />
        </Rows>
      </Section>
      <Section title="Personal">
        <Rows>
          <Detail label="Mobile" value={me.phone} />
          <Detail label="Address" value="MG Road, Kochi, Kerala" />
          <Detail label="Emergency" value="Family member, +91 94460 30970" />
        </Rows>
      </Section>
      <Section title="Bank">
        <Rows>
          <Detail label="Bank" value="Federal Bank" />
          <Detail label="Account" value="Ends in 9190" />
        </Rows>
      </Section>
      <Button label="Ask HR to change a detail" kind="outline" onPress={() => router.push({ pathname: '/helpdesk/new', params: { subject: 'Change my profile details' } })} />
    </Screen>
  );
}
