import { useQueryClient } from '@tanstack/react-query';
import { Redirect, router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { clock, type MenuItem, type OrderStatus } from '@remote-bites/contracts';
import { ApiError, useRealtime, useSession } from '@remote-bites/client';
import { Button, haptic, Icon, IconButton, LiveDot, Segmented, T, Tap, useTheme, Wordmark } from '@remote-bites/ui';
import { SlotStrip, StockPanel } from '@/components/panels';
import { Shell, useWide } from '@/components/shell';
import { Ticket } from '@/components/ticket';
import { BOARD, COLUMNS, useBoard } from '@/lib/board';

export default function Index() {
  const { user } = useSession();
  // Admins don't run a counter; they land on the campus view.
  if (user?.role === 'admin') return <Redirect href="/admin" />;
  return <BoardScreen />;
}

function BoardScreen() {
  const { c } = useTheme();
  const { api } = useSession();
  const { connected } = useRealtime();
  const qc = useQueryClient();
  const board = useBoard();
  const wide = useWide();
  const [tab, setTab] = useState<'queue' | 'stock'>('queue');
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const seen = useRef(new Set<string>());

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);

  // New ticket: a firm haptic and a banner, so a busy kitchen notices.
  useEffect(() => {
    const orders = board.data?.orders ?? [];
    const fresh = orders.filter((o) => o.status === 'PLACED' && !seen.current.has(o.id));
    if (seen.current.size > 0 && fresh.length) {
      haptic.add();
      setFlash(`New order #${fresh[0]!.code.replace('RB-', '')} · ${fresh[0]!.lines.map((l) => `${l.qty}× ${l.name}`).join(', ')}`);
      setTimeout(() => setFlash(null), 4000);
    }
    for (const o of orders) seen.current.add(o.id);
  }, [board.data?.orders]);

  const advance = async (id: string, to: OrderStatus) => {
    setBusy(id);
    try {
      await api.post(`/merchant/orders/${id}/advance`, { to });
      haptic.tap();
    } catch (e) {
      haptic.warn();
      setFlash(e instanceof ApiError ? e.message : 'Could not update that ticket');
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: BOARD });
    }
  };

  const restock = async (item: MenuItem, add: number) => {
    await api.post('/merchant/stock/restock', { itemId: item.id, add }).catch(() => undefined);
    haptic.success();
    void qc.invalidateQueries({ queryKey: BOARD });
  };
  const toggle = async (item: MenuItem, on: boolean) => {
    await api.request(`/merchant/items/${item.id}`, { method: 'PATCH', body: { isAvailable: on } }).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: BOARD });
  };
  const pause = async () => {
    const paused = Boolean(board.data?.outlet.pausedUntil);
    await api.post('/merchant/pause', { minutes: paused ? 0 : 10 }).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: BOARD });
  };

  const b = board.data;
  const orders = b?.orders ?? [];
  const paused = Boolean(b?.outlet.pausedUntil);

  const columns = COLUMNS.map((col) => (
    <View key={col.key} style={wide ? { flex: 1, minWidth: 0, gap: 10 } : { gap: 10 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T variant="label" tone="textSoft">
          {col.title}
        </T>
        <View style={{ minWidth: 24, height: 24, borderRadius: 12, backgroundColor: c.raised, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}>
          <T variant="caption">{orders.filter((o) => col.statuses.includes(o.status)).length}</T>
        </View>
      </View>
      {orders
        .filter((o) => col.statuses.includes(o.status))
        .map((o) => (
          <Ticket key={o.id} order={o} busy={busy === o.id} onAdvance={(to) => advance(o.id, to)} onReject={() => advance(o.id, 'REJECTED')} onScan={() => router.push('/scan')} />
        ))}
    </View>
  ));

  return (
    <Shell
      active="orders"
      eyebrow={b && b.outlet.brand !== 'mart' ? <Wordmark brand={b.outlet.brand} height={15} /> : 'Kitchen'}
      title={b?.outlet.name ?? 'Kitchen'}
      subtitle={`${orders.length} live · ${orders.filter((o) => o.status === 'PLACED').length} waiting to be accepted`}
      actions={
        <>
          <T variant="displaySm" tone="display">
            {clock(new Date(now))}
          </T>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: paused ? c.danger : c.accentLine }}>
            <LiveDot size={7} color={paused ? c.danger : connected ? c.accent : c.textFaint} />
            <T variant="smallStrong">{paused ? `Paused till ${clock(b!.outlet.pausedUntil!)}` : connected ? 'Taking orders' : 'Reconnecting'}</T>
          </View>
          <Button label={paused ? 'Resume' : 'Pause 10 min'} kind="secondary" size="sm" onPress={pause} />
          {!wide ? <IconButton name="scan" label="Scan a pass" onPress={() => router.push('/scan')} /> : null}
        </>
      }
    >
          {flash ? (
            <Tap onPress={() => setFlash(null)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: 16, backgroundColor: c.accent }}>
              <Icon name="bell" size={20} color={c.onAccent} />
              <T variant="bodyStrong" color={c.onAccent} style={{ flex: 1 }}>
                {flash}
              </T>
            </Tap>
          ) : null}

          {b ? <SlotStrip slots={b.slots} count={wide ? 6 : 3} /> : null}

          {!wide ? (
            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                { value: 'queue', label: `Queue · ${orders.length}`, icon: 'orders' },
                { value: 'stock', label: 'Stock', icon: 'mart' },
              ]}
            />
          ) : null}

          {wide ? (
            <View style={{ flexDirection: 'row', gap: 16, alignItems: 'flex-start' }}>
              <View style={{ flex: 1, flexDirection: 'row', gap: 12 }}>{columns}</View>
              <View style={{ width: 280 }}>{b ? <StockPanel items={b.items} stock={b.stock} onRestock={restock} onToggle={toggle} /> : null}</View>
            </View>
          ) : tab === 'queue' ? (
            <View style={{ gap: 18 }}>{columns}</View>
          ) : b ? (
            <StockPanel items={b.items} stock={b.stock} onRestock={restock} onToggle={toggle} />
          ) : null}

          {b && orders.length === 0 ? (
            <View style={{ alignItems: 'center', paddingVertical: 30, gap: 6 }}>
              <T variant="h2">All caught up</T>
              <T variant="body" tone="textMuted">
                New orders appear here the moment they're paid.
              </T>
            </View>
          ) : null}
    </Shell>
  );
}
