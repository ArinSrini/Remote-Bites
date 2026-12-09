import { TabList, Tabs, TabSlot, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { type ComponentRef, forwardRef } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass, haptic, Monogram, T, TabIcon, type TabIconName, useTheme } from '@remote-bites/ui';
import { ACTIVE, useOrders } from '@/lib/queries';

const TABS = [
  { name: 'index', href: '/', label: 'Home', icon: 'home' },
  { name: 'food', href: '/food', label: 'Food', icon: 'meals' },
  { name: 'mart', href: '/mart', label: 'V-Mart', icon: 'mart' },
  { name: 'prints', href: '/prints', label: 'Prints', icon: 'prints' },
  { name: 'orders', href: '/orders', label: 'Orders', icon: 'orders' },
] as const;

/**
 * Floating glass tab bar: content scrolls underneath, the monogram is home.
 *
 * expo-router/ui only registers tabs from TabTriggers that are direct children
 * of TabList, so the routes are declared in a hidden list and the visible bar
 * uses triggers by name (which switch to an existing tab).
 */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs>
      <TabSlot style={{ flex: 1 }} />
      <TabList style={{ display: 'none' }}>
        {TABS.map((t) => (
          <TabTrigger key={t.name} name={t.name} href={t.href} />
        ))}
      </TabList>
      <View pointerEvents="box-none" style={{ position: 'absolute', left: 16, right: 16, bottom: Math.max(insets.bottom, 12) + 4 }}>
        <Glass style={{ flex: 1, height: 68, flexDirection: 'row', alignItems: 'center' }}>
          {TABS.map((t) => (
            <TabTrigger key={t.name} name={t.name} asChild>
              <TabButton icon={t.icon} label={t.label} monogram={t.name === 'index'} live={t.name === 'orders'} />
            </TabTrigger>
          ))}
        </Glass>
      </View>
    </Tabs>
  );
}

type Props = TabTriggerSlotProps & { icon: TabIconName; label: string; monogram?: boolean; live?: boolean };

const TabButton = forwardRef<ComponentRef<typeof Pressable>, Props>(function TabButton({ icon, label, monogram, live, isFocused, onPress, ...rest }, ref) {
  const { c } = useTheme();
  const { data: orders } = useOrders();
  const hasLive = live && (orders ?? []).some((o) => ACTIVE.includes(o.status));
  return (
    <Pressable
      ref={ref}
      {...rest}
      onPress={(e) => {
        haptic.tap();
        onPress?.(e);
      }}
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected: isFocused }}
      hitSlop={4}
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', height: '100%', gap: 3 }}
    >
      {monogram ? (
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: isFocused ? c.powder : c.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Monogram size={27} />
        </View>
      ) : (
        <>
          <TabIcon name={icon} size={24} active={Boolean(isFocused)} />
          <T variant="caption" style={{ fontSize: 10 }} tone={isFocused ? 'text' : 'textMuted'}>
            {label}
          </T>
          {hasLive ? <View style={{ position: 'absolute', top: 12, right: '30%', width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} /> : null}
        </>
      )}
    </Pressable>
  );
});
