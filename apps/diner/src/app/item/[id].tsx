import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { formatINR, type OptionGroup } from '@remote-bites/contracts';
import { ApiError, useRoom, useSession } from '@remote-bites/client';
import { BottomBar, Button, Chip, enter, FoodImage, haptic, IconButton, Screen, SparkMark, StockPips, T, Tap, useTheme, Wordmark } from '@remote-bites/ui';
import { Header, Stepper, VegDot } from '@/components/bits';
import { useCountdown } from '@/components/cart-pill';
import { useToast } from '@/components/toast';
import { mins } from '@/lib/campus';
import { keys, useCart, useItem } from '@/lib/queries';

function FloatingHero({ imageKey, imageUrl, cutout }: { imageKey: string; imageUrl: string | null; cutout: boolean }) {
  const { c } = useTheme();
  const t = useSharedValue(0);
  useEffect(() => {
    t.value = withRepeat(withTiming(1, { duration: 3000, easing: Easing.inOut(Easing.sin), reduceMotion: ReduceMotion.System }), -1, true);
  }, [t]);
  const float = useAnimatedStyle(() => ({ transform: [{ translateY: -8 * t.value }, { rotate: `${-4 + 3 * t.value}deg` }] }));
  return (
    <View style={{ height: 210, alignItems: 'center', justifyContent: 'center' }}>
      <View style={{ position: 'absolute', width: 300, height: 110, borderRadius: 150, borderWidth: 2, borderColor: c.accentLine, transform: [{ rotate: '-12deg' }] }} />
      <View style={{ position: 'absolute', right: '14%', top: 34 }}>
        <SparkMark size={16} />
      </View>
      <Animated.View style={float}>
        <FoodImage imageKey={imageKey} imageUrl={imageUrl} cutout={cutout} size={imageKey.startsWith('mart:') && !imageUrl ? 140 : 210} />
      </Animated.View>
    </View>
  );
}

function Options({ groups, picked, onToggle }: { groups: OptionGroup[]; picked: string[]; onToggle: (g: OptionGroup, id: string) => void }) {
  const { c } = useTheme();
  return (
    <>
      {groups.map((g) => (
        <View key={g.id} style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <T variant="label">{g.label}</T>
            <T variant="caption" tone="textFaint">
              {g.min > 0 ? 'Required' : g.max > 1 ? `Up to ${g.max}` : 'Optional'}
            </T>
          </View>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            {g.choices.map((ch) => {
              const on = picked.includes(ch.id);
              return (
                <Tap
                  key={ch.id}
                  onPress={() => onToggle(g, ch.id)}
                  accessibilityRole={g.max === 1 ? 'radio' : 'checkbox'}
                  accessibilityState={{ checked: on }}
                  style={{ paddingHorizontal: 14, height: 42, borderRadius: 14, justifyContent: 'center', backgroundColor: on ? c.powder : c.surface, borderWidth: 1, borderColor: on ? c.powder : c.lineStrong }}
                >
                  <T variant="smallStrong" color={on ? c.onPowder : undefined}>
                    {ch.label}
                    {ch.pricePaise ? ` +${formatINR(ch.pricePaise)}` : ''}
                  </T>
                </Tap>
              );
            })}
          </View>
        </View>
      ))}
    </>
  );
}

export default function ItemScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { c } = useTheme();
  const { api } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useItem(id);
  const cart = useCart();
  useRoom({ outletId: q.data?.outlet.id });

  const [picked, setPicked] = useState<string[]>([]);
  const [qty, setQty] = useState(1);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState<number | null>(null);

  useEffect(() => {
    if (!q.data) return;
    // Preselect the first choice of each required single-choice group.
    setPicked((p) => (p.length ? p : q.data!.item.options.filter((g) => g.min === 1 && g.max === 1).map((g) => g.choices[0]!.id)));
  }, [q.data]);

  const mineLines = useMemo(() => (cart.data?.cart.lines ?? []).filter((l) => l.itemId === id), [cart.data, id]);
  const mine = mineLines.reduce((s, l) => s + l.qty, 0);
  const holdLeft = useCountdown(mineLines[0]?.expiresAt);

  if (!q.data) return <Screen>{<Header />}</Screen>;
  const { item, outlet, stock } = q.data;
  const extra = item.options.flatMap((g) => g.choices).filter((ch) => picked.includes(ch.id)).reduce((s, ch) => s + ch.pricePaise, 0);
  const unit = item.pricePaise + extra;
  const free = stock?.free ?? Infinity;
  const soldOut = !item.isAvailable || free === 0;

  const toggle = (g: OptionGroup, choiceId: string) => {
    haptic.tap();
    setPicked((p) => {
      const inGroup = g.choices.map((x) => x.id);
      if (g.max === 1) return [...p.filter((x) => !inGroup.includes(x)), choiceId];
      if (p.includes(choiceId)) return p.filter((x) => x !== choiceId);
      if (p.filter((x) => inGroup.includes(x)).length >= g.max) return p;
      return [...p, choiceId];
    });
  };

  const add = async () => {
    setBusy(true);
    try {
      await api.post('/cart/items', { itemId: item.id, qty, optionIds: picked });
      haptic.add();
      await qc.invalidateQueries({ queryKey: keys.cart });
      setQty(1);
    } catch (e) {
      haptic.warn();
      if (e instanceof ApiError && e.code === 'cart_other_outlet') {
        toast({ title: 'Your cart is from another counter', body: 'Tap to review it, or clear it to order here.', tone: 'danger', icon: 'x', onPress: () => router.push('/cart') });
      } else {
        toast({ title: e instanceof ApiError ? e.message : 'Could not add that', tone: 'danger', icon: 'x' });
      }
    } finally {
      setBusy(false);
    }
  };

  const release = async () => {
    const last = mineLines[mineLines.length - 1];
    if (!last) return;
    await api.post('/cart/items/remove', { itemId: item.id, holdId: last.holdId, qty: 1 }).catch(() => undefined);
    haptic.tap();
    void qc.invalidateQueries({ queryKey: keys.cart });
  };

  const notify = async () => {
    try {
      const res = await api.post<{ position: number }>('/waitlist', { itemId: item.id });
      setWaiting(res.position);
      haptic.success();
    } catch (e) {
      toast({ title: e instanceof ApiError ? e.message : 'Could not join the waitlist', tone: 'danger' });
    }
  };

  return (
    <View style={{ flex: 1 }}>
      <Screen bottomInset={170}>
        <Header
          title={outlet.brand !== 'mart' ? <Wordmark brand={outlet.brand} height={18} /> : outlet.name}
          right={<IconButton name="heart" label="Save to favourites" onPress={() => haptic.tap()} />}
        />
        <FloatingHero imageKey={item.imageKey} imageUrl={item.imageUrl} cutout={item.imageCutout} />

        <Animated.View entering={enter(0)} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
          <View style={{ flex: 1, gap: 4 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <VegDot item={item} />
              <T variant="title">{item.name}</T>
            </View>
            <T variant="small" tone="textMuted">
              {item.description}
            </T>
            <T variant="caption" tone="textFaint">
              {outlet.name}
              {item.stockMode === 'made_to_order' && item.prepSeconds > 0 ? ` · cooked fresh · ~${mins(item.prepSeconds)} min` : item.prepSeconds === 0 ? ' · ready now' : ' · from this batch'}
            </T>
            {item.tags.length || item.windowNote ? (
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                {item.windowNote ? <Chip label={item.windowNote} icon="clock" tone={item.availableNow ? 'neutral' : 'danger'} /> : null}
                {item.tags.map((t) => (
                  <Chip key={t} label={t} tone={t === 'Bestseller' ? 'accent' : 'neutral'} icon={t === 'Bestseller' ? 'flame' : undefined} />
                ))}
              </View>
            ) : null}
          </View>
          <T variant="displaySm" tone="accentText">
            {formatINR(unit)}
          </T>
        </Animated.View>

        {stock ? (
          <Animated.View entering={enter(1)}>
            <StockPips stock={stock} mine={mine} />
          </Animated.View>
        ) : null}

        <Animated.View entering={enter(2)} style={{ gap: 18 }}>
          <Options groups={item.options} picked={picked} onToggle={toggle} />
        </Animated.View>
      </Screen>

      <BottomBar>
        {(!outlet.isOpen || !item.availableNow) && mine === 0 ? (
          <>
            <Button kind="outline" label={!outlet.isOpen ? `${outlet.name} · ${outlet.statusNote ?? 'Closed'}` : `${item.windowNote ?? 'Not served right now'}`} icon="clock" disabled />
            <T variant="caption" tone="textMuted" align="center">
              {!outlet.isOpen ? 'You can order as soon as the counter opens.' : `${item.name} is only on at certain times.`}
            </T>
          </>
        ) : soldOut && mine === 0 ? (
          <>
            <Button
              kind="outline"
              label={waiting ? `You're #${waiting} in line. We'll ping you` : 'Notify me when one frees up'}
              icon="bell"
              onPress={notify}
              disabled={!!waiting || !item.isAvailable}
            />
            <T variant="caption" tone="textMuted" align="center">
              {item.isAvailable
                ? (stock?.held ?? 0) > 0
                  ? `All ${stock?.total} are sold or in someone's cart. Holds expire, so one may free up.`
                  : 'This batch is sold out. The kitchen can add more.'
                : 'Off the menu for now.'}
            </T>
          </>
        ) : mine > 0 ? (
          <>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <Stepper value={mine} onMinus={release} onPlus={add} plusDisabled={busy || free === 0} size="lg" />
              <Button label={`View cart · ${formatINR(cart.data?.cart.subtotalPaise ?? 0)}`} onPress={() => router.push('/cart')} style={{ flex: 1 }} />
            </View>
            <T variant="caption" tone="textMuted" align="center">
              {holdLeft ? `Held for you for ${holdLeft}. Nobody else can take it until then.` : 'In your cart. Cooked fresh when you pay.'}
            </T>
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center' }}>
              <Stepper value={qty} onMinus={() => setQty((v) => Math.max(1, v - 1))} onPlus={() => setQty((v) => Math.min(10, Math.min(v + 1, free)))} size="lg" />
              <Button label={`${stock ? 'Hold & add' : 'Add'} · ${formatINR(unit * qty)}`} onPress={add} loading={busy} style={{ flex: 1 }} />
            </View>
            <T variant="caption" tone="textMuted" align="center">
              {stock ? 'Adding reserves it from this batch for 8 minutes.' : 'Made to order. The kitchen starts when you pay.'}
            </T>
          </>
        )}
      </BottomBar>
    </View>
  );
}
