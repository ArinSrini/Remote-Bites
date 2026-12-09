import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { formatINR } from '@remote-bites/contracts';
import { Segmented, T, useTheme } from '@remote-bites/ui';
import { Empty, Panel, Stat } from '@/components/form';
import { Shell, useWide } from '@/components/shell';
import { useActivity, useInsights } from '@/lib/studio';

const mins = (s: number | null) => (s == null ? '—' : `${Math.max(0, Math.round(s / 60))} min`);
const hourLabel = (h: number) => (h === 0 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`);

/** What sold, when the rush hits, and whether the ready-times we promise hold up. */
export default function InsightsScreen() {
  const { c } = useTheme();
  const wide = useWide();
  const [range, setRange] = useState<'today' | '7d'>('today');
  const q = useInsights(range);
  const activity = useActivity();
  const d = q.data;

  const peak = d ? Math.max(1, ...d.hourly) : 1;
  const firstHour = d ? Math.max(0, Math.min(7, d.hourly.findIndex((n) => n > 0) === -1 ? 7 : d.hourly.findIndex((n) => n > 0))) : 7;
  const hours = d ? d.hourly.map((n, h) => ({ h, n })).slice(firstHour) : [];
  const bestMax = d?.bestSellers[0]?.qty ?? 1;

  return (
    <Shell
      active="insights"
      eyebrow="Insights"
      title={range === 'today' ? 'Today' : 'Last 7 days'}
      actions={
        <View style={{ width: 260 }}>
          <Segmented value={range} onChange={setRange} options={[{ value: 'today', label: 'Today' }, { value: '7d', label: '7 days' }]} />
        </View>
      }
    >
      {!d ? <ActivityIndicator color={c.accent} /> : null}
      {d ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <Stat label="Sales" value={formatINR(d.revenuePaise)} note={`${d.orders} orders`} accent />
            <Stat label="Average order" value={d.orders ? formatINR(d.averagePaise) : '—'} />
            <Stat
              label="Ready on time"
              value={d.onTimeRate == null ? '—' : `${Math.round(d.onTimeRate * 100)}%`}
              note={d.measured ? `of ${d.measured} with a promised time` : 'No finished orders yet'}
            />
            <Stat label="Typical wait" value={mins(d.medianPrepSeconds)} note={d.cancelled ? `${d.cancelled} cancelled or refunded` : 'Order to ready'} />
          </View>

          <View style={{ flexDirection: wide ? 'row' : 'column', gap: 18, alignItems: 'flex-start' }}>
            <Panel title="Rush hours" hint="Orders by the hour they were placed." style={{ flex: 1, width: wide ? undefined : '100%' }}>
              {d.orders ? (
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 180 }}>
                  {hours.map(({ h, n }) => (
                    <View key={h} style={{ flex: 1, alignItems: 'center', gap: 6 }} accessibilityLabel={`${hourLabel(h)}: ${n} orders`}>
                      {n ? (
                        <T variant="caption" tone="textMuted">
                          {n}
                        </T>
                      ) : null}
                      <View style={{ width: '100%', maxWidth: 26, height: Math.max(3, (n / peak) * 130), borderRadius: 6, backgroundColor: n === peak ? c.accent : n ? c.powder : c.surface2 }} />
                      <T variant="caption" tone="textFaint" style={{ fontSize: 10 }}>
                        {h % 3 === 0 ? hourLabel(h) : ' '}
                      </T>
                    </View>
                  ))}
                </View>
              ) : (
                <Empty icon="chart" title="No orders yet" body="The chart fills in as orders come through." />
              )}
            </Panel>

            <Panel title="Best sellers" style={{ width: wide ? 380 : '100%' }}>
              {d.bestSellers.length ? (
                d.bestSellers.map((b, i) => (
                  <View key={b.name} style={{ gap: 6 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                      <T variant="number" tone={i === 0 ? 'accentText' : 'textFaint'} style={{ fontSize: 16, width: 22 }}>
                        {i + 1}
                      </T>
                      <T variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                        {b.name}
                      </T>
                      <T variant="small" tone="textMuted">
                        {b.qty} · {formatINR(b.revenuePaise)}
                      </T>
                    </View>
                    <View style={{ height: 6, borderRadius: 3, backgroundColor: c.surface2, marginLeft: 30 }}>
                      <View style={{ width: `${(b.qty / bestMax) * 100}%`, height: '100%', borderRadius: 3, backgroundColor: i === 0 ? c.accent : c.powder }} />
                    </View>
                  </View>
                ))
              ) : (
                <T variant="small" tone="textFaint">
                  Nothing sold in this period yet.
                </T>
              )}
            </Panel>
          </View>

          <Panel title="Recent changes" hint="Menu publishes, hours and staff, newest first.">
            {(activity.data ?? []).slice(0, 8).map((a) => (
              <View key={a.id} style={{ flexDirection: 'row', gap: 12, alignItems: 'baseline' }}>
                <T variant="caption" tone="textFaint" style={{ width: 92 }}>
                  {new Date(a.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </T>
                <T variant="small" style={{ flex: 1 }}>
                  {a.summary}
                  <T variant="small" tone="textMuted">{` · ${a.actor}`}</T>
                </T>
              </View>
            ))}
            {activity.data && !activity.data.length ? (
              <T variant="small" tone="textFaint">
                No changes yet.
              </T>
            ) : null}
          </Panel>
        </>
      ) : null}
    </Shell>
  );
}
