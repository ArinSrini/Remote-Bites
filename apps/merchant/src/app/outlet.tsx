import { useEffect, useState } from 'react';
import { ActivityIndicator, TextInput, View } from 'react-native';
import { useSession } from '@remote-bites/client';
import { Button, Chip, Icon, IconButton, LiveDot, T, Toggle, useTheme, Wordmark } from '@remote-bites/ui';
import { useFlash } from '@/components/flash';
import { Field, Panel, Stepper, TimeField, useInputStyle, validTime } from '@/components/form';
import { Shell, useWide } from '@/components/shell';
import { useScope } from '@/lib/scope';
import { useOutletDetail, useStudioRefresh } from '@/lib/studio';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
type Day = { open: boolean; opens: string; closes: string; shifts: number };

const isoDay = (offset: number) => {
  const d = new Date(Date.now() + offset * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
};
const prettyDate = (d: string) => new Date(`${d}T00:00:00`).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

/** The counter itself: open or closed, details, hours, holidays and who runs it. */
export default function OutletSettings() {
  const { c } = useTheme();
  const { api, user } = useSession();
  const scope = useScope();
  const flash = useFlash();
  const refresh = useStudioRefresh();
  const detail = useOutletDetail();
  const wide = useWide();
  const input = useInputStyle();
  const d = detail.data;

  const [info, setInfo] = useState<{ name: string; tagline: string; description: string; slotCapacity: number } | null>(null);
  const [stations, setStations] = useState<[string, number][]>([]);
  const [days, setDays] = useState<Day[] | null>(null);
  const [closure, setClosure] = useState({ startsOn: isoDay(0), endsOn: isoDay(0), reason: '' });
  const [invite, setInvite] = useState('');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (!d) return;
    setInfo({ name: d.outlet.name, tagline: d.outlet.tagline, description: d.outlet.description ?? '', slotCapacity: d.outlet.slotCapacity });
    setStations(Object.entries(d.stations));
    setDays(
      DAYS.map((_, wd) => {
        const shifts = d.hours.filter((h) => h.weekday === wd);
        return shifts.length
          ? { open: true, opens: shifts[0]!.opens, closes: shifts[shifts.length - 1]!.closes, shifts: shifts.length }
          : { open: d.hours.length === 0, opens: '08:00', closes: '22:00', shifts: 0 };
      }),
    );
  }, [d]);

  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try {
      await fn();
      flash.show(ok, 'success');
      await refresh();
    } catch (e) {
      flash.error(e);
    } finally {
      setBusy(null);
    }
  };

  if (!d || !info || !days) {
    return (
      <Shell active="outlet" title="Counter">
        <ActivityIndicator color={c.accent} />
      </Shell>
    );
  }

  const saveHours = () => {
    const bad = days.find((x) => x.open && (!validTime(x.opens) || !validTime(x.closes) || x.opens >= x.closes));
    if (bad) return flash.show('Check the times: use HH:MM, and opening before closing.', 'error');
    const hours = days.flatMap((x, weekday) => (x.open ? [{ weekday, opens: x.opens, closes: x.closes }] : []));
    return run('hours', () => api.request(scope.path('/studio/outlet/hours'), { method: 'PUT', body: { hours } }), 'Opening hours saved. Diners see them now.');
  };

  const setDay = (i: number, patch: Partial<Day>) => setDays(days.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const status = d.outlet.isOpen ? (d.outlet.statusNote ?? 'Taking orders') : (d.outlet.statusNote ?? 'Closed');

  return (
    <Shell
      active="outlet"
      eyebrow={<Wordmark brand={d.outlet.brand} height={15} />}
      title={d.outlet.name}
      subtitle={`${d.placeLabel} · menu v${d.publishedVersion ?? 1}`}
    >
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 18, alignItems: 'flex-start' }}>
        <View style={{ flex: 1, gap: 18, width: wide ? undefined : '100%' }}>
          <Panel tone={d.outlet.isOpen ? 'accent' : 'danger'}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
              <LiveDot size={10} color={d.outlet.isOpen ? c.accent : c.danger} />
              <View style={{ flex: 1, gap: 2 }}>
                <T variant="h2">{d.isOpenSwitch ? status : 'Closed for today'}</T>
                <T variant="small" tone="textMuted">
                  {d.isOpenSwitch
                    ? 'Follows your hours below. Switch off to close right now, whatever the hours say.'
                    : 'Diners see the counter as closed until you switch it back on.'}
                </T>
              </View>
              <Toggle
                value={d.isOpenSwitch}
                onChange={(open) => void run('open', () => api.post(scope.path('/studio/outlet/open'), { open }), open ? 'Open again' : 'Closed for now')}
                label="Taking orders"
              />
            </View>
          </Panel>

          <Panel
            title="Opening hours"
            hint="In campus time. Diners see “Opens 7:30” when you're closed."
            action={
              <Button
                label="Same every day"
                kind="ghost"
                size="sm"
                onPress={() => {
                  const ref = days[1]!;
                  setDays(days.map(() => ({ ...ref })));
                }}
              />
            }
          >
            {days.map((x, i) => (
              <View key={DAYS[i]} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', minHeight: 50 }}>
                <T variant="bodyStrong" style={{ width: 100 }}>
                  {DAYS[i]}
                </T>
                <Toggle value={x.open} onChange={(v) => setDay(i, { open: v })} label={`Open on ${DAYS[i]}`} />
                {x.open ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <TimeField value={x.opens} onChange={(v) => setDay(i, { opens: v })} label={`${DAYS[i]} opens`} />
                    <T tone="textMuted">–</T>
                    <TimeField value={x.closes} onChange={(v) => setDay(i, { closes: v })} label={`${DAYS[i]} closes`} />
                    {x.shifts > 1 ? <Chip label={`${x.shifts} shifts → 1`} /> : null}
                  </View>
                ) : (
                  <T variant="small" tone="textFaint">
                    Closed
                  </T>
                )}
              </View>
            ))}
            <Button label="Save hours" icon="clock" size="md" loading={busy === 'hours'} onPress={() => void saveHours()} style={{ alignSelf: 'flex-start' }} />
          </Panel>

          <Panel title="Holidays & closures" hint="Riviera, Pongal, exam week. Diners see “Closed today”.">
            {d.closures.length ? (
              d.closures.map((cl) => (
                <View key={cl.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <Icon name="calendar" size={18} color={c.accentText} />
                  <View style={{ flex: 1 }}>
                    <T variant="bodyStrong">{cl.startsOn === cl.endsOn ? prettyDate(cl.startsOn) : `${prettyDate(cl.startsOn)} – ${prettyDate(cl.endsOn)}`}</T>
                    {cl.reason ? (
                      <T variant="small" tone="textMuted">
                        {cl.reason}
                      </T>
                    ) : null}
                  </View>
                  <IconButton name="trash" label="Remove closure" onPress={() => void run('closure', () => api.request(scope.path(`/studio/outlet/closures/${cl.id}`), { method: 'DELETE' }), 'Closure removed')} />
                </View>
              ))
            ) : (
              <T variant="small" tone="textFaint">
                Nothing planned.
              </T>
            )}
            <View style={{ gap: 10, paddingTop: 6, borderTopWidth: 1, borderTopColor: c.line }}>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {[
                  ['Today', 0],
                  ['Tomorrow', 1],
                ].map(([label, off]) => (
                  <Button key={label} label={String(label)} kind="secondary" size="sm" onPress={() => setClosure({ ...closure, startsOn: isoDay(Number(off)), endsOn: isoDay(Number(off)) })} />
                ))}
              </View>
              <View style={{ flexDirection: 'row', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
                <Field label="From" value={closure.startsOn} onChangeText={(v) => setClosure({ ...closure, startsOn: v })} placeholder="2026-01-14" style={{ width: 150 }} />
                <Field label="To" value={closure.endsOn} onChangeText={(v) => setClosure({ ...closure, endsOn: v })} placeholder="2026-01-16" style={{ width: 150 }} />
                <Field label="Reason" value={closure.reason} onChangeText={(v) => setClosure({ ...closure, reason: v })} placeholder="Pongal" style={{ flex: 1, minWidth: 160 }} />
              </View>
              <Button
                label="Add closure"
                icon="calendar"
                size="md"
                kind="secondary"
                loading={busy === 'closure'}
                style={{ alignSelf: 'flex-start' }}
                onPress={() => void run('closure', () => api.post(scope.path('/studio/outlet/closures'), closure), 'Closure added')}
              />
            </View>
          </Panel>
        </View>

        <View style={{ width: wide ? 400 : '100%', gap: 18 }}>
          <Panel title="Details">
            <Field label="Name" value={info.name} onChangeText={(v) => setInfo({ ...info, name: v })} maxLength={40} />
            <Field label="Tagline" value={info.tagline} onChangeText={(v) => setInfo({ ...info, tagline: v })} placeholder="Dosa · Biryani · Pizza" maxLength={60} />
            <Field label="About" value={info.description} onChangeText={(v) => setInfo({ ...info, description: v })} multiline maxLength={240} />
            <View style={{ gap: 6 }}>
              <T variant="smallStrong" tone="textSoft">
                Kitchen capacity
              </T>
              <Stepper value={info.slotCapacity} onChange={(v) => setInfo({ ...info, slotCapacity: v })} min={1} max={500} step={5} unit="items / 10 min" label="capacity" />
              <T variant="caption" tone="textFaint">
                Pickup slots stop taking orders once this many items are due in the same 10 minutes.
              </T>
            </View>
            <View style={{ gap: 8 }}>
              <T variant="smallStrong" tone="textSoft">
                Stations · how many at once
              </T>
              {stations.map(([name, n], i) => (
                <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <TextInput
                    value={name}
                    onChangeText={(v) => setStations(stations.map((s, j) => (j === i ? [v.toLowerCase().replace(/[^a-z0-9 -]/g, ''), s[1]] : s)))}
                    style={[input, { flex: 1, minHeight: 44 }]}
                    accessibilityLabel={`Station ${i + 1} name`}
                  />
                  <Stepper value={n} onChange={(v) => setStations(stations.map((s, j) => (j === i ? [s[0], v] : s)))} min={1} max={20} label={`${name} capacity`} />
                  {stations.length > 1 ? <IconButton name="x" label={`Remove ${name}`} onPress={() => setStations(stations.filter((_, j) => j !== i))} /> : null}
                </View>
              ))}
              <Button label="Add station" kind="ghost" size="sm" icon="plus" onPress={() => setStations([...stations, ['new station', 1]])} style={{ alignSelf: 'flex-start' }} />
            </View>
            <Button
              label="Save details"
              size="md"
              loading={busy === 'info'}
              onPress={() =>
                void run(
                  'info',
                  () =>
                    api.request(scope.path('/studio/outlet'), {
                      method: 'PATCH',
                      body: { ...info, stations: Object.fromEntries(stations.filter(([k]) => k.trim()).map(([k, v]) => [k.trim(), v])) },
                    }),
                  'Details saved',
                )
              }
            />
          </Panel>

          <Panel title="Staff" hint="Everyone here can run orders, edit the menu and publish.">
            {d.staff.map((s) => (
              <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: c.powder, alignItems: 'center', justifyContent: 'center' }}>
                  <T variant="smallStrong" color={c.onPowder}>
                    {(s.name || s.email)[0]!.toUpperCase()}
                  </T>
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T variant="bodyStrong" numberOfLines={1}>
                    {s.name || s.email.split('@')[0]}
                    {s.id === user?.id ? <T variant="small" tone="textMuted">{'  you'}</T> : null}
                  </T>
                  <T variant="caption" tone="textMuted" numberOfLines={1}>
                    {s.email}
                  </T>
                </View>
                {s.id !== user?.id ? (
                  <IconButton name="trash" label={`Remove ${s.email}`} onPress={() => void run('staff', () => api.request(scope.path(`/studio/staff/${s.id}`), { method: 'DELETE' }), `${s.email} removed and signed out`)} />
                ) : null}
              </View>
            ))}
            <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
              <TextInput
                value={invite}
                onChangeText={setInvite}
                placeholder="name@outlets.remotebites.dev"
                placeholderTextColor={c.textFaint}
                autoCapitalize="none"
                keyboardType="email-address"
                style={[input, { flex: 1 }]}
                accessibilityLabel="Staff email"
              />
              <Button
                label="Add"
                size="md"
                loading={busy === 'staff'}
                disabled={!invite.includes('@')}
                onPress={() =>
                  void run('staff', async () => {
                    await api.post(scope.path('/studio/staff'), { email: invite.trim() });
                    setInvite('');
                  }, 'Added. They can sign in with an email code.')
                }
              />
            </View>
          </Panel>
        </View>
      </View>
    </Shell>
  );
}
