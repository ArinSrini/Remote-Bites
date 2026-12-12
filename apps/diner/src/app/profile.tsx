import Constants from 'expo-constants';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert, Linking, Platform, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { usePrefs, useSession } from '@remote-bites/client';
import { Card, Divider, enter, Icon, type IconName, Logo, Screen, T, Tap, Toggle, useTheme, palettes, type Scheme, type ThemePreference, Credit } from '@remote-bites/ui';
import { Header } from '@/components/bits';
import { placeLabel } from '@/lib/campus';
import { ensurePermission } from '@/lib/notify';
import { useCampus, useOrders } from '@/lib/queries';
import { goTab } from '@/lib/nav';
import { formatINR } from '@remote-bites/contracts';

const ROLE: Record<string, string> = { student: 'Student', faculty: 'Faculty', staff: 'Staff', alumni: 'Alumni', guest: 'Guest' };

/** A tiny live render of each theme, so the choice is visual rather than a word. */
function ThemeSwatch({ scheme, label, sub, selected, onPress, split }: { scheme: Scheme; label: string; sub: string; selected: boolean; onPress: () => void; split?: boolean }) {
  const { c } = useTheme();
  const a = palettes[scheme];
  const b = palettes[scheme === 'night' ? 'day' : 'night'];
  const mini = (p: typeof a) => (
    <View style={{ flex: 1, backgroundColor: p.bg, padding: 8, gap: 5 }}>
      <View style={{ width: '70%', height: 7, borderRadius: 4, backgroundColor: p.display }} />
      <View style={{ width: '45%', height: 7, borderRadius: 4, backgroundColor: p.scheme === 'night' ? p.accent : p.accentText }} />
      <View style={{ height: 18, borderRadius: 6, backgroundColor: p.surface, borderWidth: 1, borderColor: p.line, marginTop: 2 }} />
      <View style={{ height: 10, borderRadius: 5, backgroundColor: p.accent, width: '60%' }} />
    </View>
  );
  return (
    <Tap
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={`${label} theme`}
      style={{ flex: 1, gap: 8 }}
    >
      <View style={{ height: 96, borderRadius: 16, overflow: 'hidden', borderWidth: 2, borderColor: selected ? c.accent : c.line, flexDirection: 'row' }}>
        {mini(a)}
        {split ? mini(b) : null}
      </View>
      <View style={{ alignItems: 'center' }}>
        <T variant="smallStrong">{label}</T>
        <T variant="caption" tone="textMuted">
          {sub}
        </T>
      </View>
    </Tap>
  );
}

function Row({ icon, label, value, onPress, right, danger }: { icon: IconName; label: string; value?: string; onPress?: () => void; right?: ReactNode; danger?: boolean }) {
  const { c } = useTheme();
  const body = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 14 }}>
      <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: danger ? c.dangerSoft : c.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={18} color={danger ? c.danger : c.text} />
      </View>
      <View style={{ flex: 1 }}>
        <T variant="bodyStrong" color={danger ? c.danger : undefined}>
          {label}
        </T>
        {value ? (
          <T variant="caption" tone="textMuted">
            {value}
          </T>
        ) : null}
      </View>
      {right ?? (onPress ? <Icon name="chevron" size={18} color={c.textMuted} /> : null)}
    </View>
  );
  return onPress ? (
    <Tap onPress={onPress} depth={0.99} haptics={false}>
      {body}
    </Tap>
  ) : (
    body
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <T variant="label">{title}</T>
      <Card style={{ paddingVertical: 2 }}>{children}</Card>
    </View>
  );
}

export default function Profile() {
  const { c, preference, setPreference } = useTheme();
  const { user, signOut } = useSession();
  const { prefs, set } = usePrefs();
  const campus = useCampus();
  const orders = useOrders();
  const done = (orders.data ?? []).filter((o) => o.status === 'COLLECTED');
  const spent = done.reduce((s, o) => s + o.totalPaise, 0);
  const choose = (p: ThemePreference) => setPreference(p);

  const confirmSignOut = () => {
    if (Platform.OS === 'web') return void signOut();
    Alert.alert('Sign out?', 'Your cart holds will expire on their own.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);
  };

  return (
    <Screen bottomInset={40}>
      <Header title="Profile & settings" />

      <Animated.View entering={enter(0)}>
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16 }}>
          <View style={{ width: 58, height: 58, borderRadius: 29, backgroundColor: c.powder, borderWidth: 2, borderColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <T variant="labelLg" color={c.onPowder} style={{ fontSize: 16 }}>
              {(user?.name ?? '?').split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase()}
            </T>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <T variant="h2">{user?.name}</T>
            <T variant="small" tone="textMuted" numberOfLines={1}>
              {user?.email}
            </T>
            <View style={{ flexDirection: 'row', marginTop: 4 }}>
              <View style={{ paddingHorizontal: 10, paddingVertical: 3, borderRadius: 10, backgroundColor: c.accent }}>
                <T variant="caption" color={c.onAccent} style={{ fontSize: 11 }}>
                  {ROLE[user?.role ?? ''] ?? user?.role} · {campus.data?.venue.name ?? 'VIT Chennai'}
                </T>
              </View>
            </View>
          </View>
        </Card>
      </Animated.View>

      <Animated.View entering={enter(1)} style={{ flexDirection: 'row', gap: 10 }}>
        {[
          { k: 'Orders', v: String(done.length) },
          { k: 'Spent', v: formatINR(spent) },
          { k: 'Queue skipped', v: `${done.length * 18}m` },
        ].map((s) => (
          <View key={s.k} style={{ flex: 1, padding: 14, borderRadius: 18, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 2 }}>
            <T variant="number">{s.v}</T>
            <T variant="caption" tone="textMuted">
              {s.k}
            </T>
          </View>
        ))}
      </Animated.View>

      <Animated.View entering={enter(2)} style={{ gap: 8 }}>
        <T variant="label">Appearance</T>
        <Card style={{ gap: 14 }}>
          <View style={{ flexDirection: 'row', gap: 12 }} accessibilityRole="radiogroup">
            <ThemeSwatch scheme="night" label="Night Orbit" sub="Dark" selected={preference === 'night'} onPress={() => choose('night')} />
            <ThemeSwatch scheme="day" label="Daylight" sub="Light" selected={preference === 'day'} onPress={() => choose('day')} />
            <ThemeSwatch scheme="night" label="Automatic" sub="Follow phone" selected={preference === 'system'} onPress={() => choose('system')} split />
          </View>
        </Card>
      </Animated.View>

      <Section title="Your campus">
        <Row icon="pin" label="Usual spot" value={`${placeLabel(campus.data, prefs.homeNodeId)} · used for walk times`} onPress={() => router.push('/place')} />
        <Divider />
        <Row icon="leaf" label="Veg only" value="Hide non-veg dishes everywhere" right={<Toggle value={prefs.vegOnly} onChange={(v) => set('vegOnly', v)} label="Veg only" />} />
      </Section>

      <Section title="Notifications">
        <Row
          icon="walk"
          label="Leave-now reminders"
          value="Ping me when it's time to walk over"
          right={
            <Toggle
              value={prefs.leaveReminders}
              onChange={(v) => {
                set('leaveReminders', v);
                if (v) void ensurePermission();
              }}
              label="Leave-now reminders"
            />
          }
        />
        <Divider />
        <Row icon="bell" label="Kitchen updates" value="Accepted, cooking, packed" right={<Toggle value={prefs.stepUpdates} onChange={(v) => set('stepUpdates', v)} label="Kitchen updates" />} />
        <Divider />
        <Row icon="phone" label="Live Activity" value={Platform.OS === 'ios' ? 'Lock screen and Dynamic Island while food cooks' : 'Ongoing notification while food cooks'} />
      </Section>

      <Section title="Orders & payments">
        <Row icon="receipt" label="Order history" value={`${(orders.data ?? []).length} ${(orders.data ?? []).length === 1 ? 'order' : 'orders'}`} onPress={() => goTab('/orders')} />
        <Divider />
        <Row icon="shield" label="Payments" value="UPI, cards and wallets via Razorpay" />
        <Divider />
        <Row icon="refresh" label="Refunds" value="Automatic if a kitchen can't make your order" />
      </Section>

      <Section title="Help">
        <Row icon="help" label="Help & support" value="Something wrong with an order?" onPress={() => void Linking.openURL('mailto:help@remotebites.app?subject=Order%20help')} />
        <Divider />
        <Row icon="logout" label="Sign out" onPress={confirmSignOut} danger />
      </Section>

      <View style={{ alignItems: 'center', gap: 6, paddingTop: 8 }}>
        <Logo height={30} />
        <T variant="caption" tone="textFaint">
          Version {Constants.expoConfig?.version ?? '1.0.0'}
        </T>
        <Credit />
      </View>
    </Screen>
  );
}
