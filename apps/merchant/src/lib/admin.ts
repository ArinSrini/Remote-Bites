import { useQuery } from '@tanstack/react-query';
import type { BrandInfo, CampusEdge, CampusNode, Outlet } from '@remote-bites/contracts';
import { useSession } from '@remote-bites/client';

export type AdminOutlet = Outlet & {
  pausedUntil: string | null;
  isActive: boolean;
  place: string;
  staffCount: number;
  itemCount: number;
  hasDraft: boolean;
  liveVersion: number | null;
  ordersToday: number;
  revenueTodayPaise: number;
};

export interface Overview {
  venue: { name: string; city: string; timezone: string };
  totals: { outlets: number; openNow: number; staff: number; ordersToday: number; revenueTodayPaise: number };
  outlets: AdminOutlet[];
}

export type Place = CampusNode & { outlets: { id: string; name: string; brand: string; is_active: boolean }[] };
export interface Places {
  nodes: Place[];
  edges: CampusEdge[];
}

export interface Suggestion {
  nodeId: string;
  label: string;
  avgWalkSeconds: number;
  savesSeconds: number;
  closestTo: string[];
}

export interface Rule {
  id: string;
  domain: string;
  role: string;
  users: number;
}

export const adminKeys = {
  overview: ['admin', 'overview'] as const,
  places: ['admin', 'places'] as const,
  suggest: ['admin', 'suggest'] as const,
  brands: ['brands'] as const,
  rules: ['admin', 'rules'] as const,
  activity: ['admin', 'activity'] as const,
};

export function useOverview() {
  const { api } = useSession();
  return useQuery({ queryKey: adminKeys.overview, queryFn: () => api.get<Overview>('/admin/overview'), refetchInterval: 30_000 });
}

export function usePlaces() {
  const { api } = useSession();
  return useQuery({ queryKey: adminKeys.places, queryFn: () => api.get<Places>('/admin/places') });
}

export function useSuggest() {
  const { api } = useSession();
  return useQuery({
    queryKey: adminKeys.suggest,
    queryFn: () => api.get<{ currentAvgSeconds: number | null; suggestions: Suggestion[] }>('/admin/places/suggest'),
  });
}

export function useBrands() {
  const { api } = useSession();
  return useQuery({ queryKey: adminKeys.brands, queryFn: () => api.get<BrandInfo[]>('/brands'), staleTime: 60_000 });
}

export function useRules() {
  const { api } = useSession();
  return useQuery({ queryKey: adminKeys.rules, queryFn: () => api.get<Rule[]>('/admin/rules') });
}

export function useAdminActivity() {
  const { api } = useSession();
  return useQuery({
    queryKey: adminKeys.activity,
    queryFn: () => api.get<{ id: string; summary: string; at: string; actor: string; actorRole: string | null; outlet: string | null }[]>('/admin/activity'),
  });
}
