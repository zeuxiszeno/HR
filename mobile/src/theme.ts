// Design tokens, taken from the web app (app/globals.css) and PRD 7.14.
export const colors = {
  navy: '#004282',
  navyDeep: '#0A2852',
  navySoft: '#EDF4FC',
  royal: '#1A6EE8',
  red: '#ED1C24', // badges and critical alerts only, never large fills
  surface: '#FFFFFF',
  surface2: '#F7F9FC',
  bg: '#EEF3FA',
  border: '#E2E8F2',
  borderStrong: '#CBD5E1',
  text: '#111928',
  text2: '#374151',
  muted: '#566378', // darker than the web's --muted so it also passes 4.5:1 on bg
  onNavy: '#FFFFFF',
  onNavyMuted: '#C9DCF1',
} as const;

export type Tone = 'neutral' | 'info' | 'warning' | 'success' | 'danger';

export const tones: Record<Tone, { bg: string; fg: string; solid: string }> = {
  neutral: { bg: '#E1E8F1', fg: '#374151', solid: '#566378' },
  info: { bg: '#EAF2FE', fg: '#1354B8', solid: '#1A6EE8' },
  warning: { bg: '#FEF5E6', fg: '#854D00', solid: '#C97A00' },
  success: { bg: '#E7F6EF', fg: '#0C5E40', solid: '#158058' },
  danger: { bg: '#FDECEC', fg: '#B42318', solid: '#D92D20' },
};

export const font = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  head: 'PlusJakartaSans_700Bold',
  headHeavy: 'PlusJakartaSans_800ExtraBold',
} as const;

export const radius = { control: 12, card: 18, pill: 999 } as const;
