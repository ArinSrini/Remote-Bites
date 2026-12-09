import { type Href, router } from 'expo-router';

/**
 * Leave whatever stack of screens we're in and land on a tab, so Back never
 * walks someone through a cart they already paid for or a pass they used.
 */
export function goTab(href: Href) {
  if (router.canDismiss()) router.dismissAll();
  router.navigate(href);
}

export const goHome = () => goTab('/');

/** Open an order on top of Home, with nothing stale between them. */
export function openOrderFresh(orderId: string) {
  if (router.canDismiss()) router.dismissAll();
  router.push(`/order/${orderId}`);
}
