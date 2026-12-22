import { router } from 'expo-router';
import { useState } from 'react';
import { TextInput, View } from 'react-native';

import { Icon } from '@/components/icon';
import { Chip, Empty, ListRow, Rows, Screen } from '@/components/ui';
import { people, presence } from '@/data/sample';
import { colors, font } from '@/theme';

export default function Directory() {
  const [q, setQ] = useState('');
  const found = people.filter(p => `${p.name} ${p.title} ${p.department} ${p.location}`.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Screen>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: colors.borderStrong, backgroundColor: colors.surface }}>
        <Icon name="search" color={colors.muted} />
        <TextInput accessibilityLabel="Search people" value={q} onChangeText={setQ} placeholder="Name, department or location" placeholderTextColor={colors.muted} autoCorrect={false} style={{ flex: 1, minHeight: 46, fontFamily: font.regular, fontSize: 16, color: colors.text }} />
      </View>
      {found.length ? <Rows>{found.map(p => <ListRow key={p.id} avatar={p.name} title={p.name} sub={p.title} right={<Chip {...presence[p.presence]} />} chevron={false} onPress={() => router.push({ pathname: '/directory/[id]', params: { id: p.id } })} />)}</Rows>
        : <Empty icon="search" title={`Nobody matches "${q.trim()}"`} text="Try a department or a location." />}
    </Screen>
  );
}
