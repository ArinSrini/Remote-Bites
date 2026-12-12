import { router } from 'expo-router';
import { useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Badge, Button, Credit, enter, T, useTheme } from '@remote-bites/ui';
import { StatusBar } from 'expo-status-bar';
import { OrbitHero } from '@/components/orbit-hero';

export default function Welcome() {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // The hero takes whatever room is left between the logo and the copy, and never overflows it.
  const [room, setRoom] = useState(0);
  const heroWidth = Math.min(width - 32, 440, room / 0.98);
  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 20 }}>
      <StatusBar style={c.statusBar} />
      <Animated.View entering={enter(0)} style={{ alignItems: 'center' }}>
        <Badge height={86} />
      </Animated.View>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} onLayout={(e) => setRoom(e.nativeEvent.layout.height)}>
        {room > 0 ? (
          <Animated.View entering={enter(1)}>
            <OrbitHero width={heroWidth} />
          </Animated.View>
        ) : null}
      </View>
      <View style={{ paddingHorizontal: 24, gap: 18, maxWidth: 560, width: '100%', alignSelf: 'center' }}>
        <Animated.View entering={enter(2)} style={{ gap: 8 }}>
          <T variant="label">VIT Chennai · lunch, sorted</T>
          <T variant="hero">
            Eat at 1:10.{'\n'}
            <T variant="hero" tone="accentText">
              Skip the queue.
            </T>
          </T>
          <T variant="body" tone="textMuted">
            Order from class, walk over when it's ready, show your pass. No line, no waiting at the counter.
          </T>
        </Animated.View>
        <Animated.View entering={enter(3)} style={{ gap: 6 }}>
          <Button label="Continue with college email" icon="mail" onPress={() => router.push('/sign-in')} />
          <Button label="I have a guest invite" kind="ghost" onPress={() => router.push({ pathname: '/sign-in', params: { guest: '1' } })} />
        </Animated.View>
        <Credit compact />
      </View>
    </View>
  );
}
