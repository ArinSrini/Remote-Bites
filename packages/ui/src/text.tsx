import type { ReactNode } from 'react';
import { Text, type TextProps, type TextStyle } from 'react-native';
import { fonts, type Palette, useTheme } from './theme';

/**
 * Type scale. Size, weight, leading and tracking move together: large display
 * type is tight, small labels open up, body sits near zero tracking.
 */
const variants = {
  hero: { fontFamily: fonts.display, fontSize: 44, lineHeight: 46, letterSpacing: -0.3 },
  display: { fontFamily: fonts.display, fontSize: 34, lineHeight: 38, letterSpacing: -0.2 },
  displaySm: { fontFamily: fonts.display, fontSize: 24, lineHeight: 28 },
  title: { fontFamily: fonts.bodyBold, fontSize: 24, lineHeight: 28, letterSpacing: -0.3 },
  h2: { fontFamily: fonts.bodyBold, fontSize: 18, lineHeight: 23, letterSpacing: -0.15 },
  h3: { fontFamily: fonts.bodySemi, fontSize: 16, lineHeight: 21 },
  body: { fontFamily: fonts.body, fontSize: 15, lineHeight: 21 },
  bodyStrong: { fontFamily: fonts.bodySemi, fontSize: 15, lineHeight: 21 },
  small: { fontFamily: fonts.bodyMedium, fontSize: 13, lineHeight: 18 },
  smallStrong: { fontFamily: fonts.bodySemi, fontSize: 13, lineHeight: 18 },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 12, lineHeight: 16 },
  /** Wide uppercase label, echoing the BITES wordmark. */
  label: { fontFamily: fonts.wide, fontSize: 10, lineHeight: 14, letterSpacing: 0.9, textTransform: 'uppercase' },
  labelLg: { fontFamily: fonts.wide, fontSize: 12, lineHeight: 16, letterSpacing: 1, textTransform: 'uppercase' },
  code: { fontFamily: fonts.wideBlack, fontSize: 34, lineHeight: 40, letterSpacing: 5 },
  number: { fontFamily: fonts.wideBlack, fontSize: 22, lineHeight: 26, letterSpacing: -0.5 },
} satisfies Record<string, TextStyle>;

export type TextVariant = keyof typeof variants;
type Tone = keyof Pick<Palette, 'text' | 'textSoft' | 'textMuted' | 'textFaint' | 'display' | 'accentText' | 'danger' | 'success' | 'onAccent' | 'onPowder' | 'onTicket' | 'ticketMuted' | 'spark'>;

export interface TProps extends TextProps {
  variant?: TextVariant;
  tone?: Tone;
  color?: string;
  align?: TextStyle['textAlign'];
  children?: ReactNode;
}

export function T({ variant = 'body', tone, color, align, style, ...rest }: TProps) {
  const { c } = useTheme();
  const defaultTone: Tone = variant === 'hero' || variant === 'display' || variant === 'displaySm' ? 'display' : variant === 'label' ? 'textMuted' : 'text';
  return (
    <Text
      maxFontSizeMultiplier={1.6}
      style={[variants[variant], { color: color ?? c[tone ?? defaultTone], textAlign: align }, variant === 'number' || variant === 'code' ? { fontVariant: ['tabular-nums'] } : null, style]}
      {...rest}
    />
  );
}
