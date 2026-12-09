import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useSession } from '@remote-bites/client';
import { Button, Chip, Icon, IconButton, T, Toggle, useTheme, Wordmark } from '@remote-bites/ui';
import { CampusMap } from '@/components/campus-map';
import { useFlash } from '@/components/flash';
import { Choices, Field, Panel, Stepper } from '@/components/form';
import { Shell, useWide } from '@/components/shell';
import { adminKeys, useBrands, useOverview, usePlaces, useSuggest } from '@/lib/admin';

const mins = (s: number) => `${Math.round((s / 60) * 10) / 10} min`;

/** Add a restaurant or change one: brand, where it is on campus, who runs it, whether diners see it. */
export default function Restaurant() {
  const { c } = useTheme();
  const { api } = useSession();
  const qc = useQueryClient();
  const flash = useFlash();
  const wide = useWide();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const overview = useOverview();
  const places = usePlaces();
  const brands = useBrands();
  const suggest = useSuggest();
  const existing = overview.data?.outlets.find((o) => o.id === id) ?? null;
  const isNew = !id;

  const [f, setF] = useState({ name: '', brand: 'small', tagline: '', description: '', nodeId: '', slotCapacity: 40, isActive: true });
  const [emails, setEmails] = useState<string[]>(['']);
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(isNew);

  useEffect(() => {
    if (!existing || loaded) return;
    setF({
      name: existing.name,
      brand: existing.brand,
      tagline: existing.tagline,
      description: existing.description ?? '',
      nodeId: existing.nodeId,
      slotCapacity: existing.slotCapacity,
      isActive: existing.isActive,
    });
    setLoaded(true);
  }, [existing, loaded]);

  const foodIds = useMemo(() => new Set((places.data?.nodes ?? []).filter((n) => n.outlets.length).map((n) => n.id)), [places.data]);
  const suggestions = suggest.data?.suggestions ?? [];
  const chosen = places.data?.nodes.find((n) => n.id === f.nodeId);
  const pick = suggestions.find((s) => s.nodeId === f.nodeId);

  const save = async () => {
    if (!f.name.trim() || !f.nodeId) return flash.show(!f.name.trim() ? 'Name the restaurant.' : 'Pick where it is on the map.', 'error');
    setBusy(true);
    try {
      const body = { name: f.name.trim(), brand: f.brand, tagline: f.tagline.trim(), description: f.description.trim(), nodeId: f.nodeId, slotCapacity: f.slotCapacity };
      if (isNew) {
        const created = await api.post<{ id: string; name: string }>('/admin/outlets', {
          ...body,
          stations: { counter: 2 },
          staffEmails: emails.map((e) => e.trim().toLowerCase()).filter((e) => e.includes('@')),
        });
        flash.show(`${created.name} added. Its Staff can sign in and build the menu.`, 'success');
        router.replace(`/admin/restaurant?id=${created.id}` as never);
      } else {
        await api.request(`/admin/outlets/${id}`, { method: 'PATCH', body: { ...body, isActive: f.isActive } });
        flash.show('Saved', 'success');
      }
      await qc.invalidateQueries({ queryKey: ['admin'] });
      void qc.invalidateQueries({ queryKey: adminKeys.suggest });
    } catch (e) {
      flash.error(e);
    } finally {
      setBusy(false);
    }
  };

  if (!isNew && !existing) {
    return (
      <Shell active="campus" title="Restaurant">
        <ActivityIndicator color={c.accent} />
      </Shell>
    );
  }

  const tools = existing ? (
    <>
      <Button label="Menu" icon="menu" kind="secondary" size="md" onPress={() => router.push(`/menu?outlet=${existing.id}` as never)} />
      <Button label="Hours & staff" icon="store" kind="secondary" size="md" onPress={() => router.push(`/outlet?outlet=${existing.id}` as never)} />
      <Button label="Insights" icon="chart" kind="secondary" size="md" onPress={() => router.push(`/insights?outlet=${existing.id}` as never)} />
    </>
  ) : null;

  return (
    <Shell
      active="campus"
      eyebrow={
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <IconButton name="back" label="All restaurants" size={32} onPress={() => router.replace('/admin')} />
          <T variant="label" tone="textSoft">
            {isNew ? 'New restaurant' : 'Restaurant'}
          </T>
        </View>
      }
      title={f.name.trim() || (isNew ? 'Add a restaurant' : 'Restaurant')}
      subtitle={chosen ? `At ${chosen.label}` : 'Pick a spot on the map'}
      actions={tools}
    >
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 18, alignItems: 'flex-start' }}>
        <View style={{ width: wide ? 420 : '100%', gap: 18 }}>
          <Panel title="Details">
            <Field label="Name" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} placeholder="Juice Bar" maxLength={40} />
            <Field label="Tagline" value={f.tagline} onChangeText={(v) => setF({ ...f, tagline: v })} placeholder="Fresh juice · Smoothies" maxLength={60} />
            <Field label="About" value={f.description} onChangeText={(v) => setF({ ...f, description: v })} multiline maxLength={240} />
            <View style={{ gap: 8 }}>
              <T variant="smallStrong" tone="textSoft">
                Brand
              </T>
              <Choices value={f.brand} onChange={(v) => setF({ ...f, brand: v })} options={(brands.data ?? []).map((b) => ({ value: b.slug, label: b.name }))} />
              <View style={{ height: 22, justifyContent: 'center' }}>{f.brand !== 'mart' ? <Wordmark brand={f.brand} height={18} /> : null}</View>
              <T variant="caption" tone="textFaint">
                Need another family? Add it under Access → Brands.
              </T>
            </View>
            <View style={{ gap: 6 }}>
              <T variant="smallStrong" tone="textSoft">
                Kitchen capacity
              </T>
              <Stepper value={f.slotCapacity} onChange={(v) => setF({ ...f, slotCapacity: v })} min={5} max={500} step={5} unit="items / 10 min" label="capacity" />
            </View>
            {!isNew ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <T variant="bodyStrong">Visible to diners</T>
                  <T variant="small" tone="textMuted">
                    Hide a counter while it's being set up or closed for the term.
                  </T>
                </View>
                <Toggle value={f.isActive} onChange={(v) => setF({ ...f, isActive: v })} label="Visible to diners" />
              </View>
            ) : null}
          </Panel>

          {isNew ? (
            <Panel title="Staff" hint="They sign in to the kitchen app with an email code and can do everything for this counter.">
              {emails.map((e, i) => (
                <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
                  <Field
                    label={i === 0 ? 'Email' : ' '}
                    value={e}
                    onChangeText={(v) => setEmails(emails.map((x, j) => (j === i ? v : x)))}
                    placeholder="juicebar@outlets.remotebites.dev"
                    autoCapitalize="none"
                    keyboardType="email-address"
                    style={{ flex: 1 }}
                  />
                  {emails.length > 1 ? <IconButton name="x" label="Remove" onPress={() => setEmails(emails.filter((_, j) => j !== i))} /> : null}
                </View>
              ))}
              <Button label="Another person" kind="ghost" size="sm" icon="plus" onPress={() => setEmails([...emails, ''])} style={{ alignSelf: 'flex-start' }} />
            </Panel>
          ) : null}

          <Button label={isNew ? 'Add restaurant' : 'Save changes'} icon="check" loading={busy} onPress={() => void save()} />
        </View>

        <View style={{ flex: 1, width: wide ? undefined : '100%', gap: 12 }}>
          <Panel
            title="Where on campus"
            hint="Tap a place. Walking times from here feed every diner's “leave at” time."
            action={<Button label="Edit map" kind="ghost" size="sm" icon="map" onPress={() => router.push('/admin/map')} />}
          >
            {places.data ? (
              <CampusMap
                nodes={places.data.nodes}
                edges={places.data.edges}
                selected={f.nodeId || null}
                onSelect={(nodeId) => setF({ ...f, nodeId })}
                highlightEdgesOf={f.nodeId || null}
                foodIds={foodIds}
                badges={isNew ? suggestions.map((s, i) => ({ nodeId: s.nodeId, label: i === 0 ? 'BEST SPOT' : `#${i + 1}` })) : []}
              />
            ) : (
              <ActivityIndicator color={c.accent} />
            )}
          </Panel>

          {isNew && suggestions.length ? (
            <Panel title="Best spots for new food" hint={suggest.data?.currentAvgSeconds ? `Today the average walk to food from classrooms and hostels is ${mins(suggest.data.currentAvgSeconds)}.` : undefined}>
              {suggestions.map((s, i) => {
                const on = s.nodeId === f.nodeId;
                return (
                  <View key={s.nodeId} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                    <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: i === 0 ? c.accent : c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={i === 0 ? 'target' : 'pin'} size={17} color={i === 0 ? c.onAccent : c.textSoft} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <T variant="bodyStrong">{s.label}</T>
                      <T variant="small" tone="textMuted">
                        {s.savesSeconds > 0 ? `Cuts the average walk by ${mins(s.savesSeconds)}` : 'About the same walk as today'} · near {s.closestTo.join(', ')}
                      </T>
                    </View>
                    {on ? <Chip label="Chosen" tone="accent" icon="check" /> : <Button label="Use" kind="secondary" size="sm" onPress={() => setF({ ...f, nodeId: s.nodeId })} />}
                  </View>
                );
              })}
              {pick ? (
                <T variant="caption" tone="textFaint">
                  With a counter at {pick.label}, the average walk to food becomes {mins(pick.avgWalkSeconds)}.
                </T>
              ) : null}
            </Panel>
          ) : null}
        </View>
      </View>
    </Shell>
  );
}
