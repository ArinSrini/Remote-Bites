import { router, usePathname } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '@remote-bites/client';
import { Credit, Icon, type IconName, Monogram, T, Tap, useTheme } from '@remote-bites/ui';
import { useScope } from '@/lib/scope';

interface NavItem {
  key: string;
  label: string;
  icon: IconName;
  route: string;
  scoped?: boolean;
}

const STAFF: NavItem[] = [
  { key: 'orders', label: 'Orders', icon: 'orders', route: '/' },
  { key: 'menu', label: 'Menu', icon: 'menu', route: '/menu', scoped: true },
  { key: 'outlet', label: 'Counter', icon: 'store', route: '/outlet', scoped: true },
  { key: 'insights', label: 'Insights', icon: 'chart', route: '/insights', scoped: true },
];

const ADMIN: NavItem[] = [
  { key: 'campus', label: 'Campus', icon: 'layers', route: '/admin' },
  { key: 'map', label: 'Map', icon: 'map', route: '/admin/map' },
  { key: 'settings', label: 'Access', icon: 'key', route: '/admin/settings' },
];

/** Inside a restaurant, an admin gets that restaurant's own tools. */
const ADMIN_OUTLET: NavItem[] = STAFF.filter((i) => i.scoped);

export const useWide = () => useWindowDimensions().width >= 900;

/**
 * Back-office frame: a labelled rail on tablets, a bottom bar on phones, and a
 * header with a title, a line of context and actions.
 */
export function Shell({
  active,
  title,
  eyebrow,
  subtitle,
  actions,
  children,
  scroll = true,
  maxWidth,
}: {
  active: string;
  title: string;
  eyebrow?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
  maxWidth?: number;
}) {
  const { c, setPreference } = useTheme();
  const night = c.scheme === 'night';
  const { signOut } = useSession();
  const scope = useScope();
  const insets = useSafeAreaInsets();
  const wide = useWide();
  const pathname = usePathname();

  const inOutlet = scope.isAdmin && Boolean(scope.outletId) && ['menu', 'outlet', 'insights'].includes(active);
  const items = scope.isAdmin ? ADMIN : STAFF;
  const go = (item: NavItem) => {
    const target = item.scoped ? scope.href(item.route) : (item.route as never);
    if (pathname === item.route && !item.scoped) return;
    router.replace(target);
  };

  const rail = (
    <View style={{ width: 92, borderRightWidth: 1, borderRightColor: c.line, alignItems: 'center', paddingTop: insets.top + 18, paddingBottom: insets.bottom + 16, gap: 6 }}>
      <View style={{ width: 52, height: 52, borderRadius: 17, backgroundColor: c.powder, alignItems: 'center', justifyContent: 'center', marginBottom: 14 }}>
        <Monogram size={30} />
      </View>
      {items.map((item) => (
        <RailItem key={item.key} item={item} on={item.key === active} onPress={() => go(item)} />
      ))}
      {inOutlet ? (
        <>
          <View style={{ width: 40, height: 1, backgroundColor: c.line, marginVertical: 8 }} />
          {ADMIN_OUTLET.map((item) => (
            <RailItem key={item.key} item={item} on={item.key === active} onPress={() => go(item)} />
          ))}
        </>
      ) : null}
      {!scope.isAdmin ? <RailItem item={{ key: 'scan', label: 'Scan', icon: 'scan', route: '/scan' }} on={false} onPress={() => router.push('/scan')} /> : null}
      <View style={{ flex: 1 }} />
      <RailItem
        item={{ key: 'theme', label: night ? 'Daylight' : 'Night', icon: night ? 'sun' : 'moon', route: '' }}
        on={false}
        onPress={() => setPreference(night ? 'day' : 'night')}
      />
      <RailItem item={{ key: 'out', label: 'Sign out', icon: 'logout', route: '' }} on={false} onPress={() => void signOut()} />
    </View>
  );

  const phoneItems = inOutlet ? [ADMIN[0]!, ...ADMIN_OUTLET] : items;
  const bottom = (
    <View
      style={{
        flexDirection: 'row',
        borderTopWidth: 1,
        borderTopColor: c.line,
        backgroundColor: c.surface,
        paddingBottom: insets.bottom + 6,
        paddingTop: 8,
        paddingHorizontal: 8,
      }}
    >
      {phoneItems.map((item) => {
        const on = item.key === active;
        return (
          <Tap key={item.key} onPress={() => go(item)} accessibilityLabel={item.label} accessibilityState={{ selected: on }} style={{ flex: 1, alignItems: 'center', gap: 3, paddingVertical: 4 }}>
            <View style={{ width: 44, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : 'transparent' }}>
              <Icon name={item.icon} size={19} color={on ? c.onAccent : c.textMuted} strokeWidth={on ? 2.1 : 1.8} />
            </View>
            <T variant="caption" color={on ? c.text : c.textMuted}>
              {item.label}
            </T>
          </Tap>
        );
      })}
      <Tap onPress={() => void signOut()} accessibilityLabel="Sign out" style={{ width: 48, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="logout" size={19} color={c.textMuted} />
      </Tap>
    </View>
  );

  const header = (
    <View style={{ flexDirection: 'row', alignItems: wide ? 'flex-end' : 'flex-start', justifyContent: 'space-between', gap: 14, flexWrap: 'wrap' }}>
      <View style={{ gap: 6, flexShrink: 1, minWidth: 220 }}>
        {eyebrow ? (typeof eyebrow === 'string' ? <T variant="label" tone="textSoft">{eyebrow}</T> : eyebrow) : null}
        <T variant={wide ? 'display' : 'title'} tone={wide ? 'display' : undefined}>
          {title}
        </T>
        {subtitle ? (typeof subtitle === 'string' ? <T variant="small" tone="textMuted">{subtitle}</T> : subtitle) : null}
      </View>
      {actions ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>{actions}</View> : null}
    </View>
  );

  const pad = wide ? 28 : 16;
  const inner = (
    <View style={{ gap: 20, width: '100%', maxWidth: maxWidth ?? undefined, alignSelf: 'center' }}>
      {header}
      {children}
      <Credit />
    </View>
  );

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: c.bg }}>
      {wide ? rail : null}
      <View style={{ flex: 1 }}>
        {scroll ? (
          <ScrollView
            contentContainerStyle={{ paddingTop: insets.top + (wide ? 26 : 14), paddingHorizontal: pad, paddingBottom: (wide ? insets.bottom : 0) + 48 }}
            keyboardShouldPersistTaps="handled"
          >
            {inner}
          </ScrollView>
        ) : (
          <View style={{ flex: 1, paddingTop: insets.top + (wide ? 26 : 14), paddingHorizontal: pad }}>{inner}</View>
        )}
        {!wide ? bottom : null}
      </View>
    </View>
  );
}

function RailItem({ item, on, onPress }: { item: NavItem; on: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Tap onPress={onPress} accessibilityLabel={item.label} accessibilityState={{ selected: on }} style={{ alignItems: 'center', gap: 4, paddingVertical: 4, width: 80 }}>
      <View style={{ width: 52, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? c.accent : 'transparent' }}>
        <Icon name={item.icon} size={21} color={on ? c.onAccent : c.textSoft} strokeWidth={on ? 2.1 : 1.8} />
      </View>
      <T variant="caption" color={on ? c.text : c.textMuted}>
        {item.label}
      </T>
    </Tap>
  );
}
