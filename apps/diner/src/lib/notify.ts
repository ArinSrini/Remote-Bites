import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

/**
 * Local notifications: "leave now" at readyAt minus walk time, and a nudge when
 * food is ready. Scheduled on the device, so they fire even with no signal.
 */
if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
  });
}

export async function ensurePermission(): Promise<boolean> {
  if (Platform.OS === 'web') return false;
  try {
    const current = await Notifications.getPermissionsAsync();
    if (current.granted) return true;
    const asked = await Notifications.requestPermissionsAsync();
    return asked.granted;
  } catch {
    return false;
  }
}

export async function scheduleLeaveReminder(orderId: string, leaveAtIso: string, outlet: string, walkMinutes: number): Promise<void> {
  if (Platform.OS === 'web') return;
  const id = `leave-${orderId}`;
  await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
  const at = new Date(leaveAtIso);
  if (at.getTime() - Date.now() < 30_000) return;
  if (!(await ensurePermission())) return;
  await Notifications.scheduleNotificationAsync({
    identifier: id,
    content: {
      title: 'Leave now',
      body: `It's a ${walkMinutes} min walk to ${outlet}. Your food will be ready as you arrive.`,
      data: { url: `remotebites://order/${orderId}` },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
  }).catch(() => undefined);
}

export async function cancelLeaveReminder(orderId: string): Promise<void> {
  if (Platform.OS === 'web') return;
  await Notifications.cancelScheduledNotificationAsync(`leave-${orderId}`).catch(() => undefined);
}

export async function notifyNow(title: string, body: string, orderId?: string): Promise<void> {
  if (Platform.OS === 'web') return;
  if (!(await ensurePermission())) return;
  await Notifications.scheduleNotificationAsync({
    content: { title, body, data: orderId ? { url: `remotebites://order/${orderId}` } : {} },
    trigger: null,
  }).catch(() => undefined);
}
