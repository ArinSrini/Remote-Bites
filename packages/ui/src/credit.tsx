import { Linking, Platform, View, type StyleProp, type ViewStyle } from 'react-native';
import { T } from './text';
import { Tap } from './motion';

/** The author line shown across both apps. Change it here and it changes everywhere. */
export const AUTHOR = {
  name: 'Arindham Srinivasan',
  url: 'https://arinsrini.github.io/',
  product: 'Remote Bites',
  year: new Date().getFullYear(),
} as const;

/**
 * "Made by Arindham Srinivasan" with a copyright line. The name opens the
 * author's site. `compact` is a single line for tight footers (rails, sign-in).
 */
export function Credit({ compact = false, align = 'center', style }: { compact?: boolean; align?: 'center' | 'flex-start'; style?: StyleProp<ViewStyle> }) {
  const open = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') window.open(AUTHOR.url, '_blank', 'noopener,noreferrer');
    else void Linking.openURL(AUTHOR.url);
  };
  return (
    <View style={[{ alignItems: align, gap: 2, paddingVertical: compact ? 10 : 18 }, style]}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: 'center' }}>
        <T variant="caption" tone="textFaint">
          {compact ? `© ${AUTHOR.year} · ` : ''}Made by{' '}
        </T>
        <Tap onPress={open} haptics={false} accessibilityRole="link" accessibilityLabel={`Made by ${AUTHOR.name}, opens ${AUTHOR.url}`} hitSlop={8}>
          <T variant="caption" tone="accentText" style={{ textDecorationLine: 'underline' }}>
            {AUTHOR.name}
          </T>
        </Tap>
      </View>
      {compact ? null : (
        <T variant="caption" tone="textFaint">
          © {AUTHOR.year} {AUTHOR.product}. All rights reserved.
        </T>
      )}
    </View>
  );
}
