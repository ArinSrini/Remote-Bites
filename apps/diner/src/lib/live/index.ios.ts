import { isRunningInExpoGo, requireOptionalNativeModule } from 'expo';
import type { LiveOrderState, LiveOrderSurface } from './types';

/**
 * iOS Live Activity (Lock Screen + Dynamic Island) through expo-widgets.
 * Needs a development build (`npx expo run:ios`); in Expo Go the native module
 * is missing and this quietly does nothing.
 */
type Instance = { update: (p: LiveOrderState) => Promise<void>; end: (policy?: 'default' | 'immediate', p?: LiveOrderState) => Promise<void> };
type Factory = { start: (p: LiveOrderState, url?: string) => Instance; getInstances?: () => Instance[] };

let factory: Factory | null | undefined;
const running = new Map<string, Instance>();

function load(): Factory | null {
  if (factory !== undefined) return factory;
  // Check before requiring: loading expo-widgets without its native half throws
  // at import time, which Expo Go reports as a red error even when caught.
  if (isRunningInExpoGo() || !requireOptionalNativeModule('ExpoWidgets')) {
    factory = null;
    return factory;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    factory = (require('./OrderActivity') as { default: Factory }).default;
  } catch {
    factory = null;
  }
  return factory;
}

export const liveOrder: LiveOrderSurface = {
  async show(orderId, state) {
    const f = load();
    if (!f) return;
    try {
      const existing = running.get(orderId);
      if (existing) await existing.update(state);
      else running.set(orderId, f.start(state, `remotebites://order/${orderId}`));
    } catch {
      /* Live Activities disabled in Settings, or unsupported iOS version */
    }
  },
  async end(orderId, final) {
    const inst = running.get(orderId);
    if (!inst) return;
    running.delete(orderId);
    await inst.end('default', final).catch(() => undefined);
  },
};

export type { LiveOrderState } from './types';
