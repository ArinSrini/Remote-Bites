import type { LiveOrderSurface } from './types';

/**
 * Web and anything without a native surface: nothing on the lock screen.
 * Platform files (index.ios.ts, index.android.ts) replace this at build time.
 */
export const liveOrder: LiveOrderSurface = {
  show: async () => undefined,
  end: async () => undefined,
};

export type { LiveOrderState } from './types';
