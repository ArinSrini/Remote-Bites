import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from 'react';
import { storage } from './storage';

export type ThemePref = 'system' | 'night' | 'day';

export interface Prefs {
  theme: ThemePref;
  /** "Leave now" reminder at readyAt minus walk time. */
  leaveReminders: boolean;
  /** Push for every kitchen step, not only "ready". */
  stepUpdates: boolean;
  /** Where the diner usually orders from; drives walk-time estimates. */
  homeNodeId: string | null;
  vegOnly: boolean;
  /** Saved dishes (ids, newest first). Kept on the device. */
  favourites: string[];
}

const DEFAULTS: Prefs = { theme: 'system', leaveReminders: true, stepUpdates: true, homeNodeId: null, vegOnly: false, favourites: [] };
const KEY = 'rb.prefs.v1';

interface PrefsValue {
  prefs: Prefs;
  ready: boolean;
  set: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void;
}

const PrefsContext = createContext<PrefsValue | null>(null);

/** Device-local preferences: theme, reminders, usual spot. */
export function PrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<Prefs>(DEFAULTS);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    void storage.get(KEY).then((raw) => {
      if (raw) {
        try {
          setPrefs({ ...DEFAULTS, ...(JSON.parse(raw) as Partial<Prefs>) });
        } catch {
          /* corrupted: keep defaults */
        }
      }
      setReady(true);
    });
  }, []);

  const set = useCallback(<K extends keyof Prefs>(key: K, value: Prefs[K]) => {
    setPrefs((p) => {
      const next = { ...p, [key]: value };
      void storage.set(KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  return <PrefsContext.Provider value={{ prefs, ready, set }}>{children}</PrefsContext.Provider>;
}

export function usePrefs(): PrefsValue {
  const ctx = useContext(PrefsContext);
  if (!ctx) throw new Error('usePrefs outside PrefsProvider');
  return ctx;
}
