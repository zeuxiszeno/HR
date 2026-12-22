import { Image } from 'expo-image';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon } from '@/components/icon';
import { Button, Field, ListRow, Rows, Screen, Txt } from '@/components/ui';
import { accounts, byId } from '@/data/sample';
import { useStore } from '@/data/store';
import { colors } from '@/theme';

export default function SignIn() {
  const { signIn } = useStore();
  const { top } = useSafeAreaInsets();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: 6, paddingTop: top + 28 }}>
        <Image source={require('../../assets/logo.png')} style={{ width: 84, height: 88 }} contentFit="contain" accessibilityLabel="G-TEC Education" />
        <Txt v="title" accessibilityRole="header" style={{ marginTop: 10 }}>G-TEC HRMS</Txt>
        <Txt color={colors.muted}>Sign in with your work account</Txt>
      </View>
      <View style={{ gap: 14 }}>
        <Field label="Work email" value={email} onChangeText={setEmail} placeholder="name@gteceducation.com" autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
        <View>
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry={!show} autoCapitalize="none" autoComplete="current-password" />
          <Pressable accessibilityRole="button" accessibilityLabel={show ? 'Hide password' : 'Show password'} onPress={() => setShow(!show)} style={{ position: 'absolute', right: 2, bottom: 2, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={show ? 'eyeOff' : 'eye'} color={colors.muted} />
          </Pressable>
        </View>
        <Button label="Sign in" disabled={!email.trim() || !password} onPress={() => signIn('rahul')} />
      </View>
      <View style={{ gap: 10 }}>
        <Txt v="label" color={colors.muted}>Preview with sample data as</Txt>
        <Rows>{accounts.map(a => <ListRow key={a.id} avatar={byId(a.id)!.name} title={byId(a.id)!.name} sub={`${a.label}. ${a.shows}`} onPress={() => signIn(a.id)} />)}</Rows>
      </View>
    </Screen>
  );
}
