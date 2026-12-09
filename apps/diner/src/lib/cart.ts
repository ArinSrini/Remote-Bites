import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { Alert, Platform } from 'react-native';
import { ApiError, useSession } from '@remote-bites/client';
import { haptic } from '@remote-bites/ui';
import { useToast } from '@/components/toast';
import { keys, useCart } from './queries';
import type { CartResponse } from './types';

/**
 * One place for adding to and taking from the cart, so the menu row, the item
 * page, V-Mart and the cart screen all behave the same way. The server's reply
 * is written straight into the cache, so counts change the moment it answers.
 */
export function useCartOps() {
  const { api } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const cart = useCart();
  const [busy, setBusy] = useState<Record<string, boolean>>({});

  const lines = cart.data?.cart.lines ?? [];
  const counts = useMemo(() => {
    const m: Record<string, number> = {};
    for (const l of lines) m[l.itemId] = (m[l.itemId] ?? 0) + l.qty;
    return m;
  }, [lines]);

  const settle = useCallback(
    (res: CartResponse) => {
      qc.setQueryData<CartResponse>(keys.cart, { cart: res.cart });
      void qc.invalidateQueries({ queryKey: ['quote'] });
    },
    [qc],
  );

  const mark = (id: string, on: boolean) => setBusy((b) => ({ ...b, [id]: on }));

  const clearThenAdd = useCallback(
    async (itemId: string, qty: number, optionIds: string[]) => {
      await api.request('/cart', { method: 'DELETE' });
      settle(await api.post<CartResponse>('/cart/items', { itemId, qty, optionIds }));
      haptic.add();
    },
    [api, settle],
  );

  const add = useCallback(
    async (item: { id: string; name: string }, qty = 1, optionIds: string[] = []): Promise<boolean> => {
      if (busy[item.id]) return false;
      mark(item.id, true);
      try {
        settle(await api.post<CartResponse>('/cart/items', { itemId: item.id, qty, optionIds }));
        haptic.add();
        return true;
      } catch (e) {
        haptic.warn();
        if (e instanceof ApiError && e.code === 'cart_other_outlet') {
          if (Platform.OS === 'web') {
            toast({ title: 'Your cart is from another counter', body: 'Tap to review it, or clear it to order here.', tone: 'danger', icon: 'x', onPress: () => router.push('/cart') });
          } else {
            Alert.alert('Start a new cart?', `Your cart has food from another counter. One order goes to one counter, so clear it to add ${item.name}.`, [
              { text: 'Keep my cart', style: 'cancel' },
              { text: 'Clear and add', style: 'destructive', onPress: () => void clearThenAdd(item.id, qty, optionIds).catch(() => undefined) },
            ]);
          }
        } else {
          toast({ title: e instanceof ApiError ? e.message : 'Could not add that', tone: 'danger', icon: 'x' });
        }
        void qc.invalidateQueries({ queryKey: keys.cart });
        return false;
      } finally {
        mark(item.id, false);
      }
    },
    [api, busy, clearThenAdd, qc, settle, toast],
  );

  /** Takes one away, from the most recent line of that dish (or the given hold). */
  const removeOne = useCallback(
    async (itemId: string, holdId?: string | null) => {
      if (busy[itemId]) return;
      const target = holdId ?? [...lines].reverse().find((l) => l.itemId === itemId)?.holdId;
      if (!target) return;
      mark(itemId, true);
      try {
        settle(await api.post<CartResponse>('/cart/items/remove', { itemId, holdId: target, qty: 1 }));
        haptic.tap();
      } catch (e) {
        haptic.warn();
        toast({ title: e instanceof ApiError ? e.message : 'Could not update', tone: 'danger', icon: 'x' });
        void qc.invalidateQueries({ queryKey: keys.cart });
      } finally {
        mark(itemId, false);
      }
    },
    [api, busy, lines, qc, settle, toast],
  );

  return { cart, lines, counts, busy, add, removeOne };
}
