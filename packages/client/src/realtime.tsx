import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { type RealtimeEvent, SOCKET_EVENT } from '@remote-bites/contracts';
import { useSession } from './session';

type Listener = (e: RealtimeEvent) => void;

interface RealtimeValue {
  connected: boolean;
  listen: (fn: Listener) => () => void;
  join: (room: { outletId?: string; orderId?: string }) => () => void;
}

const RealtimeContext = createContext<RealtimeValue | null>(null);

/**
 * One socket per app session. Screens declare the rooms they care about with
 * useRoom(); rooms are re-joined automatically after a reconnect.
 */
export function RealtimeProvider({ children }: { children: ReactNode }) {
  const { accessToken, api } = useSession();
  const socket = useRef<Socket | null>(null);
  const listeners = useRef(new Set<Listener>());
  const rooms = useRef(new Map<string, { outletId?: string; orderId?: string; count: number }>());
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!accessToken) return;
    const s = io(api.baseUrl, { path: '/realtime', auth: { token: accessToken }, transports: ['websocket'], reconnectionDelayMax: 4000 });
    socket.current = s;
    s.on('connect', () => {
      setConnected(true);
      for (const r of rooms.current.values()) s.emit('subscribe', { outletId: r.outletId, orderId: r.orderId });
    });
    s.on('disconnect', () => setConnected(false));
    s.on(SOCKET_EVENT, (e: RealtimeEvent) => {
      for (const fn of listeners.current) fn(e);
    });
    return () => {
      s.close();
      socket.current = null;
      setConnected(false);
    };
  }, [accessToken, api.baseUrl]);

  const value: RealtimeValue = {
    connected,
    listen: (fn) => {
      listeners.current.add(fn);
      return () => listeners.current.delete(fn);
    },
    join: (room) => {
      const key = `${room.outletId ?? ''}|${room.orderId ?? ''}`;
      const existing = rooms.current.get(key);
      if (existing) existing.count++;
      else {
        rooms.current.set(key, { ...room, count: 1 });
        socket.current?.emit('subscribe', room);
      }
      return () => {
        const r = rooms.current.get(key);
        if (!r) return;
        r.count--;
        if (r.count <= 0) {
          rooms.current.delete(key);
          socket.current?.emit('unsubscribe', room);
        }
      };
    },
  };

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

export function useRealtime(): RealtimeValue {
  const ctx = useContext(RealtimeContext);
  if (!ctx) throw new Error('useRealtime outside RealtimeProvider');
  return ctx;
}

/** Subscribe to realtime events while the calling screen is mounted. */
export function useRealtimeEvent(fn: Listener): void {
  const { listen } = useRealtime();
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => listen((e) => ref.current(e)), [listen]);
}

export function useRoom(room: { outletId?: string | null; orderId?: string | null }): void {
  const { join } = useRealtime();
  const { outletId, orderId } = room;
  useEffect(() => {
    if (!outletId && !orderId) return;
    return join({ outletId: outletId ?? undefined, orderId: orderId ?? undefined });
  }, [join, outletId, orderId]);
}
