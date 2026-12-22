import { Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icon, type IconName } from '@/components/icon';
import { useStore } from '@/data/store';
import { colors, font } from '@/theme';

const tab = (title: string, icon: IconName, badge?: number) => ({
  title, tabBarBadge: badge || undefined,
  tabBarIcon: ({ color, focused }: { color: ColorValue; focused: boolean }) => <Icon name={icon} size={24} color={color as string} strokeWidth={focused ? 2.3 : 1.8} />,
});

// The five tabs from PRD 7.13.
export default function TabLayout() {
  const { approvals } = useStore();
  const { bottom } = useSafeAreaInsets();
  return (
    <Tabs screenOptions={{ headerShown: false, tabBarActiveTintColor: colors.navy, tabBarInactiveTintColor: colors.muted, tabBarLabelStyle: { fontFamily: font.medium, fontSize: 11, lineHeight: 15 }, tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border, height: 60 + bottom, paddingTop: 5, paddingBottom: bottom + 4 }, tabBarBadgeStyle: { backgroundColor: colors.red, color: '#FFFFFF', fontFamily: font.semibold, fontSize: 11 } }}>
      <Tabs.Screen name="index" options={tab('Home', 'home')} />
      <Tabs.Screen name="attendance" options={tab('Attendance', 'clock')} />
      <Tabs.Screen name="leave" options={tab('Leave', 'plane')} />
      <Tabs.Screen name="approvals" options={tab('Approvals', 'check', approvals.length)} />
      <Tabs.Screen name="more" options={tab('More', 'menu')} />
    </Tabs>
  );
}
