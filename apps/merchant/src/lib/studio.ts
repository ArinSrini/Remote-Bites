import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import type { MenuDraft, MenuVersionSummary, MenuChange, MenuSnapshot, Outlet, OutletHours } from '@remote-bites/contracts';
import { useRealtimeEvent, useSession } from '@remote-bites/client';
import { useScope } from './scope';

export interface StaffMember {
  id: string;
  email: string;
  name: string;
  addedAt: string;
  lastSignIn: string | null;
}

export interface OutletDetail {
  outlet: Outlet & { pausedUntil: string | null; isActive: boolean };
  placeLabel: string;
  stations: Record<string, number>;
  hours: OutletHours[];
  closures: { id: string; startsOn: string; endsOn: string; reason: string }[];
  isOpenSwitch: boolean;
  publishedVersion: number | null;
  draftUpdatedAt: string | null;
  staff: StaffMember[];
}

export interface Insights {
  range: 'today' | '7d';
  orders: number;
  revenuePaise: number;
  averagePaise: number;
  cancelled: number;
  bestSellers: { name: string; qty: number; revenuePaise: number }[];
  hourly: number[];
  onTimeRate: number | null;
  measured: number;
  medianLateSeconds: number | null;
  medianPrepSeconds: number | null;
}

export interface ActivityEntry {
  id: string;
  action: string;
  summary: string;
  at: string;
  actor: string;
  actorRole: string | null;
  outlet: string | null;
}

export interface MediaDto {
  id: string;
  status: 'cutout' | 'plain';
  url: string;
  originalUrl: string;
  thumbUrl: string;
  width: number;
  height: number;
  model: string | null;
}

export const studioKeys = {
  menu: (o: string | null) => ['studio', o, 'menu'] as const,
  outlet: (o: string | null) => ['studio', o, 'outlet'] as const,
  versions: (o: string | null) => ['studio', o, 'versions'] as const,
  version: (o: string | null, n: number) => ['studio', o, 'version', n] as const,
  insights: (o: string | null, r: string) => ['studio', o, 'insights', r] as const,
  activity: (o: string | null) => ['studio', o, 'activity'] as const,
};

export function useMenu() {
  const { api } = useSession();
  const s = useScope();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: studioKeys.menu(s.outletId), queryFn: () => api.get<MenuDraft>(s.path('/studio/menu')), enabled: Boolean(s.outletId) });
  // Another tablet published: refresh what's live.
  const onEvent = useCallback(
    (e: { type: string; outletId?: string }) => {
      if (e.type === 'menu.published' && e.outletId === s.outletId) void qc.invalidateQueries({ queryKey: ['studio', s.outletId] });
    },
    [qc, s.outletId],
  );
  useRealtimeEvent(onEvent as never);
  return q;
}

export function useOutletDetail() {
  const { api } = useSession();
  const s = useScope();
  return useQuery({ queryKey: studioKeys.outlet(s.outletId), queryFn: () => api.get<OutletDetail>(s.path('/studio/outlet')), enabled: Boolean(s.outletId) });
}

export function useVersions() {
  const { api } = useSession();
  const s = useScope();
  return useQuery({
    queryKey: studioKeys.versions(s.outletId),
    queryFn: () => api.get<MenuVersionSummary[]>(s.path('/studio/menu/versions')),
    enabled: Boolean(s.outletId),
  });
}

export function useVersion(n: number | null) {
  const { api } = useSession();
  const s = useScope();
  return useQuery({
    queryKey: studioKeys.version(s.outletId, n ?? 0),
    queryFn: () => api.get<{ number: number; snapshot: MenuSnapshot; changes: MenuChange[] }>(s.path(`/studio/menu/versions/${n}`)),
    enabled: Boolean(s.outletId && n),
  });
}

export function useInsights(range: 'today' | '7d') {
  const { api } = useSession();
  const s = useScope();
  return useQuery({
    queryKey: studioKeys.insights(s.outletId, range),
    queryFn: () => api.get<Insights>(s.path(`/studio/insights?range=${range}`)),
    enabled: Boolean(s.outletId),
    refetchInterval: 60_000,
  });
}

export function useActivity() {
  const { api } = useSession();
  const s = useScope();
  return useQuery({ queryKey: studioKeys.activity(s.outletId), queryFn: () => api.get<ActivityEntry[]>(s.path('/studio/activity')), enabled: Boolean(s.outletId) });
}

/** Refresh everything the studio shows for this counter. */
export function useStudioRefresh() {
  const qc = useQueryClient();
  const s = useScope();
  return () => qc.invalidateQueries({ queryKey: ['studio', s.outletId] });
}
