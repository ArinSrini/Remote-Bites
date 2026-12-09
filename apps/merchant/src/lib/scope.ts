import { useLocalSearchParams } from 'expo-router';
import { useSession } from '@remote-bites/client';

/**
 * Which counter a back-office screen is about. Staff always work on their own.
 * Admins open any counter, carried in the URL as ?outlet=<id>.
 */
export function useScope() {
  const { user } = useSession();
  const params = useLocalSearchParams<{ outlet?: string }>();
  const isAdmin = user?.role === 'admin';
  const outletId = isAdmin ? (typeof params.outlet === 'string' ? params.outlet : null) : (user?.outletId ?? null);
  const query = isAdmin && outletId ? `outlet=${outletId}` : '';
  /** API path with the scope attached. */
  const path = (p: string) => (query ? `${p}${p.includes('?') ? '&' : '?'}${query}` : p);
  /** App route with the scope attached, so admins stay on the same counter. */
  const href = (route: string, extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ ...(isAdmin && outletId ? { outlet: outletId } : {}), ...extra }).toString();
    return (q ? `${route}?${q}` : route) as never;
  };
  return { isAdmin, outletId, path, href };
}
