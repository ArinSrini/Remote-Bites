import type { OutletHours } from './domain.js';

/**
 * Opening hours and time-limited items, evaluated in the venue's time zone so a
 * server in UTC and a phone in IST agree on whether the Food Court is open.
 */

export interface Closure {
  id?: string;
  startsOn: string; // YYYY-MM-DD, inclusive
  endsOn: string;
  reason: string;
}

export interface LocalTime {
  /** YYYY-MM-DD */
  date: string;
  /** 0 = Sunday */
  weekday: number;
  /** Minutes since local midnight. */
  minutes: number;
}

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function localTime(at: Date, timeZone: string): LocalTime {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: WEEKDAYS[parts.weekday!] ?? 0,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
  };
}

export const toMinutes = (hhmm: string): number => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};

/** "07:30" -> "7:30", "13:05" -> "1:05 pm"-free 24h-light style used across the apps. */
export const prettyTime = (hhmm: string): string => {
  const [h, m] = hhmm.split(':');
  return `${Number(h)}:${m}`;
};

const addDays = (date: string, days: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

const closureOn = (date: string, closures: Closure[]) => closures.find((c) => c.startsOn <= date && date <= c.endsOn);

export interface OpenState {
  open: boolean;
  /** Short line for cards: "Opens 7:30", "Closes 10:30", "Closed today · Pongal". */
  note: string | null;
}

/**
 * Whether an outlet takes orders right now, from its weekly hours and
 * closures. No hours at all means "open whenever the kitchen is".
 */
export function openState(hours: OutletHours[], closures: Closure[], now: LocalTime): OpenState {
  const closedToday = closureOn(now.date, closures);
  if (closedToday) {
    return { open: false, note: closedToday.reason ? `Closed today · ${closedToday.reason}` : 'Closed today' };
  }
  if (hours.length === 0) return { open: true, note: null };

  const today = hours.filter((h) => h.weekday === now.weekday).sort((a, b) => toMinutes(a.opens) - toMinutes(b.opens));
  const current = today.find((h) => toMinutes(h.opens) <= now.minutes && now.minutes < toMinutes(h.closes));
  if (current) {
    const left = toMinutes(current.closes) - now.minutes;
    return { open: true, note: left <= 60 ? `Closes ${prettyTime(current.closes)}` : null };
  }
  const laterToday = today.find((h) => toMinutes(h.opens) > now.minutes);
  if (laterToday) return { open: false, note: `Opens ${prettyTime(laterToday.opens)}` };

  for (let d = 1; d <= 7; d++) {
    const date = addDays(now.date, d);
    if (closureOn(date, closures)) continue;
    const weekday = (now.weekday + d) % 7;
    const first = hours.filter((h) => h.weekday === weekday).sort((a, b) => toMinutes(a.opens) - toMinutes(b.opens))[0];
    if (first) {
      const when = d === 1 ? 'tomorrow' : DAY_NAMES[weekday];
      return { open: false, note: `Opens ${when} ${prettyTime(first.opens)}` };
    }
  }
  return { open: false, note: 'Closed' };
}

/** Time-limited items ("Breakfast · 7:00–11:00"). Null bounds mean all day. */
export function itemWindow(from: string | null, until: string | null, now: LocalTime): { available: boolean; note: string | null } {
  if (!from && !until) return { available: true, note: null };
  const start = from ? toMinutes(from) : 0;
  const end = until ? toMinutes(until) : 24 * 60;
  const available = start <= now.minutes && now.minutes < end;
  const range = from && until ? `${prettyTime(from)}–${prettyTime(until)}` : from ? `from ${prettyTime(from)}` : `until ${prettyTime(until!)}`;
  if (available) return { available, note: until ? `Until ${prettyTime(until)}` : null };
  return { available, note: now.minutes < start ? `From ${prettyTime(from!)}` : `Served ${range}` };
}
