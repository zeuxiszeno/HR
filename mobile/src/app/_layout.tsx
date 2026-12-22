import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans/700Bold';
import { PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans/800ExtraBold';
import { useFonts } from 'expo-font';
import { router, Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Pressable } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { Toast } from '@/components/overlays';
import { Txt } from '@/components/ui';
import { StoreProvider, useStore } from '@/data/store';
import { colors, font } from '@/theme';

SplashScreen.preventAutoHideAsync();
export const unstable_settings = { anchor: '(tabs)' };

export default function RootLayout() {
  const [loaded, error] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold });
  const ready = loaded || !!error;
  useEffect(() => { if (ready) SplashScreen.hideAsync(); }, [ready]);
  if (!ready) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StoreProvider>
        <Screens />
        <Toast />
      </StoreProvider>
    </GestureHandlerRootView>
  );
}

const Cancel = () => <Pressable accessibilityRole="button" hitSlop={12} onPress={() => router.back()} style={{ paddingHorizontal: 8, minHeight: 44, justifyContent: 'center' }}><Txt color="#FFFFFF">Cancel</Txt></Pressable>;

function Screens() {
  const { account } = useStore();
  const form = (title: string) => ({ title, presentation: 'modal' as const, headerLeft: Cancel });
  return (
    <>
      <StatusBar style={account ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerStyle: { backgroundColor: colors.navy }, headerTintColor: '#FFFFFF', headerTitleStyle: { fontFamily: font.head, fontSize: 17 }, headerTitleAlign: 'center', headerBackButtonDisplayMode: 'minimal', headerShadowVisible: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Protected guard={!!account}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Home' }} />
          <Stack.Screen name="notifications" options={{ title: 'Notifications' }} />
          <Stack.Screen name="attendance/correction" options={form('Request correction')} />
          <Stack.Screen name="leave/new" options={form('Apply for leave')} />
          <Stack.Screen name="leave/[id]" options={{ title: 'Leave request' }} />
          <Stack.Screen name="approvals/[id]" options={{ title: 'Request' }} />
          <Stack.Screen name="payslips/index" options={{ title: 'Payslips' }} />
          <Stack.Screen name="payslips/[period]" options={{ title: 'Payslip' }} />
          <Stack.Screen name="profile" options={{ title: 'My profile' }} />
          <Stack.Screen name="documents" options={{ title: 'My documents' }} />
          <Stack.Screen name="policies/index" options={{ title: 'Policies and news' }} />
          <Stack.Screen name="policies/[id]" options={{ title: '' }} />
          <Stack.Screen name="directory/index" options={{ title: 'Directory' }} />
          <Stack.Screen name="directory/[id]" options={{ title: 'Colleague' }} />
          <Stack.Screen name="helpdesk/index" options={{ title: 'Helpdesk' }} />
          <Stack.Screen name="helpdesk/new" options={form('Raise a ticket')} />
          <Stack.Screen name="helpdesk/[id]" options={{ title: 'Ticket' }} />
          <Stack.Screen name="trips/index" options={{ title: 'Trips and expenses' }} />
          <Stack.Screen name="trips/expense" options={form('Add expense')} />
        </Stack.Protected>
        <Stack.Protected guard={!account}>
          <Stack.Screen name="sign-in" options={{ headerShown: false, title: 'Sign in' }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}
