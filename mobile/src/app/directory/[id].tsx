import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { View } from 'react-native';

import { Avatar, Button, Chip, Detail, Empty, ListRow, Rows, Screen, Section, Txt } from '@/components/ui';
import { byId, people, presence } from '@/data/sample';
import { colors } from '@/theme';

export default function Colleague() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const p = byId(id);
  if (!p) return <Screen><Empty icon="user" title="This person is not in the directory" /></Screen>;
  const manager = byId(p.manager);
  const reports = people.filter(x => x.manager === p.id);
  const open = (x: string) => router.push({ pathname: '/directory/[id]', params: { id: x } });
  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: 6 }}>
        <Avatar name={p.name} size={80} />
        <Txt v="title" accessibilityRole="header">{p.name}</Txt>
        <Txt color={colors.muted}>{p.title}</Txt>
        <View style={{ alignSelf: 'center' }}><Chip {...presence[p.presence]} /></View>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button label="Call" icon="phone" style={{ flex: 1 }} onPress={() => Linking.openURL(`tel:${p.phone.replace(/ /g, '')}`)} />
        <Button label="Email" icon="mail" kind="outline" style={{ flex: 1 }} onPress={() => Linking.openURL(`mailto:${p.email}`)} />
      </View>
      <Rows>
        <Detail label="Department" value={p.department} />
        <Detail label="Location" value={p.location} />
        <Detail label="Mobile" value={p.phone} />
        <Detail label="Email" value={p.email} />
      </Rows>
      {manager && <Section title="Reports to"><Rows><ListRow avatar={manager.name} title={manager.name} sub={manager.title} onPress={() => open(manager.id)} /></Rows></Section>}
      {reports.length > 0 && <Section title="Team"><Rows>{reports.map(r => <ListRow key={r.id} avatar={r.name} title={r.name} sub={r.title} onPress={() => open(r.id)} />)}</Rows></Section>}
    </Screen>
  );
}
