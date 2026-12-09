import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated from 'react-native-reanimated';
import { clock, type Order, type OrderStatus } from '@remote-bites/contracts';
import { Button, enter, Icon, layout, T, Tap, useTheme } from '@remote-bites/ui';
import { NEXT } from '@/lib/board';

const ROLE: Record<string, string> = { student: 'Student', faculty: 'Faculty', staff: 'Staff', alumni: 'Alumni', guest: 'Guest' };

function elapsed(fromIso: string | null, now: number) {
  if (!fromIso) return '';
  const s = Math.max(0, Math.round((now - new Date(fromIso).getTime()) / 1000));
  return s < 45 ? 'just now' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** One kitchen ticket: what to make, for whom, by when, and the single next tap. */
export function Ticket({ order, onAdvance, onReject, onScan, busy }: { order: Order; onAdvance: (to: OrderStatus) => void; onReject: () => void; onScan: () => void; busy: boolean }) {
  const { c } = useTheme();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const isNew = order.status === 'PLACED';
  const since = elapsed(order.placedAt, now);
  const late = order.eta && new Date(order.eta.readyAt).getTime() < now && order.status !== 'READY';
  const next = NEXT[order.status];
  const arrive = order.eta ? clock(new Date(new Date(order.eta.leaveAt).getTime() + order.eta.walkSeconds * 1000)) : null;

  return (
    <Animated.View entering={enter(0)} layout={layout}>
      <View style={{ padding: 12, borderRadius: 18, backgroundColor: c.surface, borderWidth: isNew ? 1.5 : 1, borderColor: isNew ? c.accent : late ? c.danger : c.line, gap: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
          <T variant="h3">#{order.code.replace('RB-', '')}</T>
          <T variant="smallStrong" color={isNew ? c.accentText : late ? c.danger : c.textMuted} style={{ fontVariant: ['tabular-nums'] }}>
            {since}
          </T>
        </View>
        <View style={{ gap: 2 }}>
          {order.lines.map((l, i) => (
            <View key={i}>
              <T variant="bodyStrong">
                {l.qty} × {l.name}
              </T>
              {l.optionsLabel ? (
                <T variant="caption" tone="textMuted">
                  {l.optionsLabel}
                </T>
              ) : null}
            </View>
          ))}
        </View>
        <View style={{ gap: 1 }}>
          <T variant="caption" tone="textMuted">
            {ROLE[order.dinerRole] ?? order.dinerRole} · {order.dinerName}
          </T>
          <T variant="caption" tone="textSoft">
            {order.pickupSlot ? `Pickup slot ${clock(order.pickupSlot)}` : arrive ? `Arrives ~${arrive}` : 'ASAP'}
            {order.eta ? ` · due ${clock(order.eta.readyAt)}` : ''}
          </T>
        </View>
        {order.status === 'READY' ? (
          <Button label="Scan pass" icon="scan" size="md" onPress={onScan} />
        ) : next ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button label={next.label} size="md" kind={isNew ? 'primary' : 'secondary'} onPress={() => onAdvance(next.to)} loading={busy} style={{ flex: 1, paddingHorizontal: 10 }} />
            {isNew ? (
              <Tap onPress={onReject} accessibilityLabel={`Reject order ${order.code}`} style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: c.dangerSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="x" size={18} color={c.danger} strokeWidth={2.4} />
              </Tap>
            ) : null}
          </View>
        ) : null}
      </View>
    </Animated.View>
  );
}
