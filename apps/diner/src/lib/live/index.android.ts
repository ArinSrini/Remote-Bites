import * as Notifications from 'expo-notifications';
import type { LiveOrderState, LiveOrderSurface } from './types';

/**
 * Android: one ongoing notification per order, updated in place as the kitchen
 * moves (same identifier replaces the previous one). With a development build
 * this can be upgraded to expo-widgets' createCustomNotification.
 */
const CHANNEL = 'live-order';
let channelReady = false;

async function ensureChannel() {
  if (channelReady) return;
  await Notifications.setNotificationChannelAsync(CHANNEL, {
    name: 'Live order',
    importance: Notifications.AndroidImportance.DEFAULT,
    lightColor: '#FFC20E',
    sound: null,
    vibrationPattern: [0],
  });
  channelReady = true;
}

const dots = (step: number) => [0, 1, 2, 3, 4].map((i) => (i < step ? '●' : i === step ? '◉' : '○')).join(' ');

async function post(orderId: string, s: LiveOrderState, ongoing: boolean) {
  await ensureChannel();
  await Notifications.scheduleNotificationAsync({
    identifier: `live-${orderId}`,
    content: {
      title: `${s.status} · ready ${s.readyAt}`,
      body: `${s.outlet} · leave at ${s.leaveAt}   ${dots(s.step)}`,
      sticky: ongoing,
      autoDismiss: !ongoing,
      color: '#FFC20E',
      data: { url: `remotebites://order/${orderId}` },
    },
    trigger: { channelId: CHANNEL },
  });
}

export const liveOrder: LiveOrderSurface = {
  async show(orderId, state) {
    await post(orderId, state, true).catch(() => undefined);
  },
  async end(orderId, final) {
    await post(orderId, final, false).catch(() => undefined);
  },
};

export type { LiveOrderState } from './types';
