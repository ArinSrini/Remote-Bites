import { router } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { formatINR } from '@remote-bites/contracts';
import { Button, Chip, Icon, LiveDot, T, Tap, useTheme, Wordmark } from '@remote-bites/ui';
import { Panel, Stat } from '@/components/form';
import { Shell, useWide } from '@/components/shell';
import { type AdminOutlet, useAdminActivity, useOverview } from '@/lib/admin';

const when = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

/** The whole campus at a glance: every counter, who runs it, how it's doing today. */
export default function AdminHome() {
  const { c } = useTheme();
  const wide = useWide();
  const overview = useOverview();
  const activity = useAdminActivity();
  const o = overview.data;

  return (
    <Shell
      active="campus"
      eyebrow="Campus admin"
      title={o?.venue.name ?? 'Campus'}
      subtitle={o ? `${o.venue.city} · ${o.totals.outlets} counters, ${o.totals.openNow} open now` : undefined}
      actions={<Button label="Add restaurant" icon="plus" size="md" onPress={() => router.push('/admin/restaurant')} />}
    >
      {!o ? <ActivityIndicator color={c.accent} /> : null}
      {o ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            <Stat label="Sales today" value={formatINR(o.totals.revenueTodayPaise)} note={`${o.totals.ordersToday} orders`} accent />
            <Stat label="Open now" value={`${o.totals.openNow}/${o.totals.outlets}`} note="counters taking orders" />
            <Stat label="Staff" value={String(o.totals.staff)} note="people with kitchen access" />
          </View>

          <View style={{ flexDirection: wide ? 'row' : 'column', gap: 18, alignItems: 'flex-start' }}>
            <View style={{ flex: 1, width: wide ? undefined : '100%', gap: 12 }}>
              <T variant="label">Restaurants</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                {o.outlets.map((x) => (
                  <View key={x.id} style={{ flexBasis: wide ? 320 : '100%', flexGrow: 1 }}>
                    <OutletCard o={x} />
                  </View>
                ))}
              </View>
            </View>

            <Panel title="Activity" style={{ width: wide ? 340 : '100%' }} action={<Icon name="history" size={18} color={c.textMuted} />}>
              {(activity.data ?? []).slice(0, 12).map((a) => (
                <View key={a.id} style={{ gap: 2 }}>
                  <T variant="small">{a.summary}</T>
                  <T variant="caption" tone="textFaint">
                    {[a.outlet, `${a.actor}${a.actorRole ? ` (${a.actorRole})` : ''}`, when(a.at)].filter(Boolean).join(' · ')}
                  </T>
                </View>
              ))}
              {activity.data && !activity.data.length ? (
                <T variant="small" tone="textFaint">
                  Changes by Staff and admins show up here.
                </T>
              ) : null}
            </Panel>
          </View>
        </>
      ) : null}
    </Shell>
  );
}

function OutletCard({ o }: { o: AdminOutlet }) {
  const { c } = useTheme();
  return (
    <Tap
      onPress={() => router.push(`/admin/restaurant?id=${o.id}` as never)}
      accessibilityLabel={`Open ${o.name}`}
      style={{ padding: 18, borderRadius: 24, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 12, opacity: o.isActive ? 1 : 0.6 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <View style={{ height: 18, justifyContent: 'center', flexShrink: 1 }}>{o.brand === 'mart' ? <T variant="label">V-Mart</T> : <Wordmark brand={o.brand} height={14} />}</View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <LiveDot size={7} color={!o.isActive ? c.textFaint : o.isOpen ? c.accent : c.danger} />
          <T variant="caption" tone="textMuted">
            {!o.isActive ? 'Hidden' : o.isOpen ? (o.statusNote ?? 'Open') : (o.statusNote ?? 'Closed')}
          </T>
        </View>
      </View>
      <View style={{ gap: 3 }}>
        <T variant="h2">{o.name}</T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Icon name="pin" size={14} color={c.textMuted} />
          <T variant="small" tone="textMuted">
            {o.place}
          </T>
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: 18 }}>
        <Metric label="Today" value={formatINR(o.revenueTodayPaise)} />
        <Metric label="Orders" value={String(o.ordersToday)} />
        <Metric label="Dishes" value={String(o.itemCount)} />
        <Metric label="Staff" value={String(o.staffCount)} />
      </View>
      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
        <Chip label={`Menu v${o.liveVersion ?? 1}`} icon="menu" />
        {o.hasDraft ? <Chip label="Unpublished changes" tone="accent" icon="edit" /> : null}
        {o.staffCount === 0 ? <Chip label="No staff yet" tone="danger" /> : null}
      </View>
    </Tap>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ gap: 2 }}>
      <T variant="caption" tone="textFaint">
        {label}
      </T>
      <T variant="bodyStrong">{value}</T>
    </View>
  );
}
