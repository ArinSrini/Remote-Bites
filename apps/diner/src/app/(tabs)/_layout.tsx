import { TabList, Tabs, TabSlot, TabTrigger, type TabTriggerSlotProps } from 'expo-router/ui';
import { type ComponentRef, forwardRef } from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass, haptic, Icon, type IconName, Monogram, T, useTheme } from '@remote-bites/ui';
import { ACTIVE, useOrders } from '@/lib/queries';

/** Floating glass tab bar: content scrolls underneath, the monogram is home. */
export default function TabsLayout() {
  const insets = useSafeAreaInsets();
  return (
    <Tabs>
      <TabSlot style={{ flex: 1 }} />
      <TabList asChild>
        <View style={{ position: 'absolute', left: 16, right: 16, bottom: Math.max(insets.bottom, 12) + 4 }}>
          <Glass style={{ flex: 1, height: 68, flexDirection: 'row', alignItems: 'center' }}>
            <TabTrigger name="index" href="/" asChild>
              <TabButton icon="home" label="Home" monogram />
            </TabTrigger>
            <TabTrigger name="food" href="/food" asChild>
              <TabButton icon="food" label="Food" />
            </TabTrigger>
            <TabTrigger name="mart" href="/mart" asChild>
              <TabButton icon="mart" label="V-Mart" />
            </TabTrigger>
            <TabTrigger name="prints" href="/prints" asChild>
              <TabButton icon="print" label="Prints" />
            </TabTrigger>
            <TabTrigger name="orders" href="/orders" asChild>
              <TabButton icon="orders" label="Orders" live />
            </TabTrigger>
          </Glass>
        </View>
      </TabList>
    </Tabs>
  );
}

type Props = TabTriggerSlotProps & { icon: IconName; label: string; monogram?: boolean; live?: boolean };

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
      style={{ flex: 1, alignItems: 'center', justifyContent: 'center', height: '100%', gap: 3 }}
    >
      {monogram ? (
        <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: isFocused ? c.powder : c.surface2, alignItems: 'center', justifyContent: 'center' }}>
          <Monogram size={27} />
        </View>
      ) : (
        <>
          <Icon name={icon} size={23} color={isFocused ? c.text : c.textMuted} strokeWidth={isFocused ? 2.1 : 1.8} />
          <T variant="caption" style={{ fontSize: 10 }} tone={isFocused ? 'text' : 'textMuted'}>
            {label}
          </T>
          {hasLive ? <View style={{ position: 'absolute', top: 12, right: '30%', width: 8, height: 8, borderRadius: 4, backgroundColor: c.accent }} /> : null}
        </>
      )}
    </Pressable>
  );
});
