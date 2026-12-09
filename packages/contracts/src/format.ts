/** Formatting helpers shared by both apps. */

export function formatINR(paise: number): string {
  const rupees = paise / 100;
  return `₹${Number.isInteger(rupees) ? rupees.toLocaleString('en-IN') : rupees.toFixed(2)}`;
}

/** "1:10" style clock in the venue's local time (12-hour, no am/pm, as people say it at lunch). */
export function clock(iso: string | Date, timeZone = 'Asia/Kolkata'): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const parts = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone })
    .formatToParts(d);
  const h = parts.find((p) => p.type === 'hour')?.value ?? '';
  const m = parts.find((p) => p.type === 'minute')?.value ?? '';
  return `${h}:${m}`;
}

export function minutesUntil(iso: string, nowMs: number = Date.now()): number {
  return Math.max(0, Math.round((new Date(iso).getTime() - nowMs) / 60000));
}

export const SLOT_MINUTES = 10;

/** Floor a time to the start of its 10-minute pickup slot. */
export function slotStartOf(date: Date): Date {
  const d = new Date(date);
  d.setSeconds(0, 0);
  d.setMinutes(d.getMinutes() - (d.getMinutes() % SLOT_MINUTES));
  return d;
}
