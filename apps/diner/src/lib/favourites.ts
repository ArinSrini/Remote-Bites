import { useQuery } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { MenuItem, StockSnapshot } from '@remote-bites/contracts';
import { usePrefs, useSession } from '@remote-bites/client';
import { haptic } from '@remote-bites/ui';

const MAX = 30;

/** Saved dishes, kept on this device. Newest first. */
export function useFavourites() {
  const { prefs, set } = usePrefs();
  const ids = prefs.favourites ?? [];
  const has = useCallback((id: string) => ids.includes(id), [ids]);
  const toggle = useCallback(
    (id: string) => {
      const on = !ids.includes(id);
      if (on) haptic.success();
      else haptic.tap();
      set('favourites', on ? [id, ...ids].slice(0, MAX) : ids.filter((x) => x !== id));
      return on;
    },
    [ids, set],
  );
  return { ids, has, toggle };
}

export type FavouriteDish = { item: MenuItem; outletName: string; stock: StockSnapshot | null };

/** The saved dishes themselves, fresh from the menu (prices, stock, whether they're still on). */
export function useFavouriteDishes() {
  const { api } = useSession();
  const { ids } = useFavourites();
  return useQuery({
    queryKey: ['favourites', ids.join(',')],
    queryFn: () => api.get<FavouriteDish[]>(`/items?ids=${ids.join(',')}`),
    enabled: ids.length > 0,
    staleTime: 30_000,
  });
}
