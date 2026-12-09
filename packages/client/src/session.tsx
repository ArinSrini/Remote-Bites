import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Role, UserProfile } from '@remote-bites/contracts';
import { type Api, createApi, resolveApiUrl } from './api';
import { storage } from './storage';

interface Tokens {
  accessToken: string;
  refreshToken: string;
  accessExpiresAt: string;
}

type Status = 'loading' | 'signedOut' | 'signedIn';

interface SessionValue {
  status: Status;
  user: UserProfile | null;
  accessToken: string | null;
  api: Api;
  requestCode: (email: string, inviteCode?: string) => Promise<{ role: Role; devCode?: string }>;
  verifyCode: (email: string, code: string, name?: string) => Promise<UserProfile>;
  signOut: () => Promise<void>;
  setUser: (u: UserProfile) => void;
}

const SessionContext = createContext<SessionValue | null>(null);
const KEY = 'rb.session.v1';
const VENUE = process.env.EXPO_PUBLIC_VENUE ?? 'vit-chennai';

/** Holds the signed-in user and tokens, persisted in the keychain, refreshed transparently. */
export function SessionProvider({ children, allowRoles }: { children: ReactNode; allowRoles?: Role[] }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [tokens, setTokens] = useState<Tokens | null>(null);
  const tokensRef = useRef<Tokens | null>(null);
  const refreshing = useRef<Promise<boolean> | null>(null);

  const save = useCallback(async (u: UserProfile | null, t: Tokens | null) => {
    tokensRef.current = t;
    setTokens(t);
    setUser(u);
    setStatus(u && t ? 'signedIn' : 'signedOut');
    if (u && t) await storage.set(KEY, JSON.stringify({ user: u, tokens: t }));
    else await storage.del(KEY);
  }, []);

  const api = useMemo(
    () =>
      createApi(resolveApiUrl(), {
        token: () => tokensRef.current?.accessToken ?? null,
        refresh: () => {
          if (!refreshing.current) {
            refreshing.current = (async () => {
              const current = tokensRef.current;
              if (!current) return false;
              try {
                const res = await fetch(`${resolveApiUrl()}/auth/refresh`, {
                  method: 'POST',
                  headers: { 'content-type': 'application/json' },
                  body: JSON.stringify({ refreshToken: current.refreshToken }),
                });
                if (!res.ok) throw new Error('refresh failed');
                const json = (await res.json()) as { user: UserProfile; tokens: Tokens };
                await save(json.user, json.tokens);
                return true;
              } catch {
                await save(null, null);
                return false;
              } finally {
                refreshing.current = null;
              }
            })();
          }
          return refreshing.current;
        },
      }),
    [save],
  );

  useEffect(() => {
    void (async () => {
      const raw = await storage.get(KEY);
      if (!raw) return setStatus('signedOut');
      try {
        const parsed = JSON.parse(raw) as { user: UserProfile; tokens: Tokens };
        if (allowRoles && !allowRoles.includes(parsed.user.role)) return save(null, null);
        tokensRef.current = parsed.tokens;
        setTokens(parsed.tokens);
        setUser(parsed.user);
        setStatus('signedIn');
        // Refresh the profile in the background; a dead session signs out.
        api.get<UserProfile>('/auth/me').then((u) => save(u, tokensRef.current)).catch(() => undefined);
      } catch {
        setStatus('signedOut');
      }
    })();
  }, [api, save, allowRoles]);

  const value = useMemo<SessionValue>(
    () => ({
      status,
      user,
      accessToken: tokens?.accessToken ?? null,
      api,
      requestCode: (email, inviteCode) =>
        api.request('/auth/otp/request', { body: { email, inviteCode: inviteCode || undefined, venueSlug: VENUE }, auth: false }),
      verifyCode: async (email, code, name) => {
        const res = await api.request<{ user: UserProfile; tokens: Tokens }>('/auth/otp/verify', {
          body: { email, code, name, venueSlug: VENUE },
          auth: false,
        });
        if (allowRoles && !allowRoles.includes(res.user.role)) {
          throw Object.assign(new Error(res.user.role === 'merchant' ? 'This is a kitchen account. Use the Remote Bites Merchant app.' : 'This app is for kitchen staff. Use the Remote Bites app to order.'), {
            code: 'wrong_app',
          });
        }
        await save(res.user, res.tokens);
        return res.user;
      },
      signOut: async () => {
        const t = tokensRef.current;
        if (t) await api.request('/auth/sign-out', { body: { refreshToken: t.refreshToken }, auth: false }).catch(() => undefined);
        await save(null, null);
      },
      setUser: (u) => void save(u, tokensRef.current),
    }),
    [status, user, tokens, api, save, allowRoles],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession outside SessionProvider');
  return ctx;
}
