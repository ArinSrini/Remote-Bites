import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { useColorScheme } from 'react-native';

/**
 * Two themes, one identity.
 *
 * Night Orbit: near-black ink, powder-blue display type, the logo's yellow orbit
 * line and cobalt spark as the only accents.
 * Daylight: the same system on warm off-white paper. Display type turns to ink,
 * yellow stays a fill (never thin text on white), and the spark deepens.
 */
export type Scheme = 'night' | 'day';
export type ThemePreference = 'system' | Scheme;

const night = {
  scheme: 'night' as Scheme,
  bg: '#0A0B10',
  surface: '#14161F',
  surface2: '#1B1E2A',
  raised: '#1E2130',
  line: 'rgba(255,255,255,0.08)',
  lineStrong: 'rgba(255,255,255,0.14)',
  text: '#F2F4FA',
  textSoft: '#C9CEDC',
  textMuted: '#9097AD',
  textFaint: '#6B7186',
  display: '#DCE4F4',
  accent: '#FFC20E',
  accentText: '#FFC20E',
  accentSoft: 'rgba(255,194,14,0.14)',
  accentLine: 'rgba(255,194,14,0.32)',
  onAccent: '#0A0B10',
  powder: '#DCE4F4',
  onPowder: '#0A0B10',
  spark: '#1C7BE0',
  danger: '#FF8A7A',
  dangerSoft: 'rgba(255,138,122,0.12)',
  success: '#6BD49A',
  pipFree: '#DCE4F4',
  pipHeld: '#FFC20E',
  pipSold: '#2A2E3D',
  glass: 'rgba(20,22,31,0.72)',
  blurTint: 'dark' as 'dark' | 'light',
  statusBar: 'light' as 'light' | 'dark',
  ticket: '#DCE4F4',
  onTicket: '#0A0B10',
  ticketMuted: '#3A4256',
  scrim: 'rgba(5,6,10,0.66)',
  qrBg: '#FFFFFF',
};

export type Palette = typeof night;

const day: Palette = {
  scheme: 'day',
  bg: '#F5F3EE',
  surface: '#FFFFFF',
  surface2: '#EFECE5',
  raised: '#E7E3D9',
  line: 'rgba(10,11,16,0.08)',
  lineStrong: 'rgba(10,11,16,0.16)',
  text: '#0B0D14',
  textSoft: '#2E3445',
  textMuted: '#585E70',
  textFaint: '#7D8293',
  display: '#0B0D14',
  accent: '#FFC20E',
  accentText: '#8A5F00',
  accentSoft: 'rgba(255,194,14,0.22)',
  accentLine: 'rgba(170,120,0,0.35)',
  onAccent: '#0A0B10',
  powder: '#DCE4F4',
  onPowder: '#0A0B10',
  spark: '#1565C0',
  danger: '#B93A28',
  dangerSoft: 'rgba(185,58,40,0.10)',
  success: '#1E7A4A',
  pipFree: '#1B2A55',
  pipHeld: '#E0A800',
  pipSold: '#DAD6CC',
  glass: 'rgba(255,255,255,0.78)',
  blurTint: 'light',
  statusBar: 'dark',
  ticket: '#0B0D14',
  onTicket: '#F5F3EE',
  ticketMuted: '#A9AEBD',
  scrim: 'rgba(20,18,12,0.40)',
  qrBg: '#FFFFFF',
};

export const palettes: Record<Scheme, Palette> = { night, day };

export const radius = { xs: 10, sm: 14, md: 18, lg: 22, xl: 28, pill: 999 };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 };

/** Font family names, registered by the app with `fontAssets`. */
export const fonts = {
  display: 'Shrikhand',
  wide: 'ArchivoExpanded-ExtraBold',
  wideBlack: 'ArchivoExpanded-Black',
  wideSemi: 'ArchivoExpanded-SemiBold',
  body: 'InstrumentSans-Regular',
  bodyMedium: 'InstrumentSans-Medium',
  bodySemi: 'InstrumentSans-SemiBold',
  bodyBold: 'InstrumentSans-Bold',
};

/* eslint-disable @typescript-eslint/no-require-imports */
export const fontAssets = {
  [fonts.display]: require('@expo-google-fonts/shrikhand/400Regular/Shrikhand_400Regular.ttf'),
  [fonts.wide]: require('../assets/fonts/ArchivoExpanded-ExtraBold.ttf'),
  [fonts.wideBlack]: require('../assets/fonts/ArchivoExpanded-Black.ttf'),
  [fonts.wideSemi]: require('../assets/fonts/ArchivoExpanded-SemiBold.ttf'),
  [fonts.body]: require('@expo-google-fonts/instrument-sans/400Regular/InstrumentSans_400Regular.ttf'),
  [fonts.bodyMedium]: require('@expo-google-fonts/instrument-sans/500Medium/InstrumentSans_500Medium.ttf'),
  [fonts.bodySemi]: require('@expo-google-fonts/instrument-sans/600SemiBold/InstrumentSans_600SemiBold.ttf'),
  [fonts.bodyBold]: require('@expo-google-fonts/instrument-sans/700Bold/InstrumentSans_700Bold.ttf'),
};

interface ThemeValue {
  c: Palette;
  scheme: Scheme;
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
}

const ThemeContext = createContext<ThemeValue>({ c: night, scheme: 'night', preference: 'system', setPreference: () => undefined });

export function ThemeProvider({
  preference,
  onPreferenceChange,
  children,
}: {
  preference: ThemePreference;
  onPreferenceChange: (p: ThemePreference) => void;
  children: ReactNode;
}) {
  const system = useColorScheme();
  const scheme: Scheme = preference === 'system' ? (system === 'light' ? 'day' : 'night') : preference;
  const value = useMemo(
    () => ({ c: palettes[scheme], scheme, preference, setPreference: onPreferenceChange }),
    [scheme, preference, onPreferenceChange],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export const useTheme = () => useContext(ThemeContext);
