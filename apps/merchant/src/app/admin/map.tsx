import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import type { CampusNode } from '@remote-bites/contracts';
import { useSession } from '@remote-bites/client';
import { Button, Chip, Icon, IconButton, T, useTheme } from '@remote-bites/ui';
import { CampusMap } from '@/components/campus-map';
import { useFlash } from '@/components/flash';
import { Choices, Field, Panel, Stepper } from '@/components/form';
import { Shell, useWide } from '@/components/shell';
import { adminKeys, type Places, usePlaces } from '@/lib/admin';

const KINDS: { value: CampusNode['kind']; label: string }[] = [
  { value: 'block', label: 'Academic block' },
  { value: 'hostel', label: 'Hostel' },
  { value: 'food', label: 'Food spot' },
  { value: 'gate', label: 'Gate' },
  { value: 'landmark', label: 'Landmark' },
];

type Mode = { kind: 'idle' } | { kind: 'new'; x: number; y: number } | { kind: 'place'; id: string } | { kind: 'connect'; id: string } | { kind: 'move'; id: string };

/**
 * The campus map is the ETA engine's walking graph. Add buildings, draw
 * paths, set real walking times. Every diner's "leave at" uses this.
 */
export default function MapEditor() {
  const { c } = useTheme();
  const { api } = useSession();
  const qc = useQueryClient();
  const flash = useFlash();
  const wide = useWide();
  const places = usePlaces();
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [form, setForm] = useState<{ label: string; kind: CampusNode['kind']; links: string[] }>({ label: '', kind: 'block', links: [] });
  const [busy, setBusy] = useState(false);
  const data = places.data;

  const run = async (fn: () => Promise<Places>, ok?: string) => {
    setBusy(true);
    try {
      const next = await fn();
      qc.setQueryData(adminKeys.places, next);
      void qc.invalidateQueries({ queryKey: adminKeys.suggest });
      if (ok) flash.show(ok, 'success');
      return next;
    } catch (e) {
      flash.error(e);
      return null;
    } finally {
      setBusy(false);
    }
  };

  const nearest = (x: number, y: number, n = 2, except?: string) =>
    [...(data?.nodes ?? [])]
      .filter((p) => p.id !== except)
      .sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))
      .slice(0, n);

  const selectedId = mode.kind === 'place' || mode.kind === 'connect' || mode.kind === 'move' ? mode.id : null;
  const node = data?.nodes.find((p) => p.id === selectedId) ?? null;
  const paths = useMemo(
    () =>
      node && data
        ? data.edges
            .filter((e) => e.from === node.id || e.to === node.id)
            .map((e) => ({ other: data.nodes.find((p) => p.id === (e.from === node.id ? e.to : e.from))!, seconds: e.walkSeconds }))
            .filter((p) => p.other)
        : [],
    [node, data],
  );

  const onSelect = (id: string) => {
    if (mode.kind === 'connect' && id !== mode.id) {
      const from = mode.id;
      void run(() => api.request<Places>('/admin/paths', { method: 'PUT', body: { a: from, b: id } }), 'Path added. Walking time estimated from the map; adjust it if you know better.').then(() =>
        setMode({ kind: 'place', id: from }),
      );
      return;
    }
    setMode({ kind: 'place', id });
  };

  const onGround = (p: { x: number; y: number }) => {
    if (mode.kind === 'move') {
      const id = mode.id;
      void run(() => api.request<Places>(`/admin/places/${id}`, { method: 'PATCH', body: p }), 'Moved').then(() => setMode({ kind: 'place', id }));
      return;
    }
    setMode({ kind: 'new', ...p });
    setForm({ label: '', kind: 'block', links: nearest(p.x, p.y).map((n) => n.id) });
  };

  const addPlace = async () => {
    if (mode.kind !== 'new' || !form.label.trim()) return flash.show('Name the place first.', 'error');
    if (!form.links.length) return flash.show('Connect it to at least one place so people can walk there.', 'error');
    const next = await run(
      () => api.post<Places>('/admin/places', { label: form.label.trim(), kind: form.kind, x: mode.x, y: mode.y, links: form.links.map((to) => ({ to })) }),
      `${form.label.trim()} is on the map`,
    );
    const created = next?.nodes.find((n) => n.label === form.label.trim());
    if (created) setMode({ kind: 'place', id: created.id });
  };

  const hint =
    mode.kind === 'connect'
      ? `Tap the place to connect ${node?.label ?? ''} to.`
      : mode.kind === 'move'
        ? `Tap where ${node?.label ?? 'it'} should go.`
        : 'Tap a place to edit it, or tap empty ground to add one.';

  return (
    <Shell active="map" eyebrow="Campus admin" title="Campus map" subtitle={`${data?.nodes.length ?? 0} places · ${data?.edges.length ?? 0} walking paths`}>
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 18, alignItems: 'flex-start' }}>
        <View style={{ flex: 1, width: wide ? undefined : '100%', gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Icon name={mode.kind === 'connect' ? 'link' : mode.kind === 'move' ? 'target' : 'info'} size={18} color={mode.kind === 'connect' || mode.kind === 'move' ? c.accentText : c.textMuted} />
            <T variant="small" tone={mode.kind === 'connect' || mode.kind === 'move' ? 'accentText' : 'textMuted'} style={{ flex: 1 }}>
              {hint}
            </T>
            {mode.kind === 'connect' || mode.kind === 'move' ? <Button label="Cancel" kind="ghost" size="sm" onPress={() => setMode({ kind: 'place', id: mode.id })} /> : null}
          </View>
          {data ? (
            <CampusMap
              nodes={data.nodes}
              edges={data.edges}
              selected={selectedId}
              onSelect={onSelect}
              onPressGround={onGround}
              draft={mode.kind === 'new' ? { x: mode.x, y: mode.y } : null}
              highlightEdgesOf={selectedId}
              foodIds={new Set(data.nodes.filter((n) => n.outlets.length).map((n) => n.id))}
              aspect={0.82}
            />
          ) : (
            <ActivityIndicator color={c.accent} />
          )}
        </View>

        <View style={{ width: wide ? 360 : '100%', gap: 14 }}>
          {mode.kind === 'new' ? (
            <Panel title="New place" tone="accent" action={<IconButton name="x" label="Cancel" size={34} onPress={() => setMode({ kind: 'idle' })} />}>
              <Field label="Name" value={form.label} onChangeText={(v) => setForm({ ...form, label: v })} placeholder="e.g. AB4, Sports Complex" autoFocus maxLength={40} />
              <View style={{ gap: 6 }}>
                <T variant="smallStrong" tone="textSoft">
                  What is it
                </T>
                <Choices value={form.kind} onChange={(v) => setForm({ ...form, kind: v })} options={KINDS} />
              </View>
              <View style={{ gap: 6 }}>
                <T variant="smallStrong" tone="textSoft">
                  Walkable from
                </T>
                <Choices
                  multi
                  value={form.links}
                  onChange={(v) => setForm({ ...form, links: form.links.includes(v) ? form.links.filter((x) => x !== v) : [...form.links, v] })}
                  options={nearest(mode.x, mode.y, 5).map((n) => ({ value: n.id, label: n.label }))}
                />
                <T variant="caption" tone="textFaint">
                  Walking times are estimated from the map. Fine-tune them after.
                </T>
              </View>
              <Button label="Add to map" icon="plus" loading={busy} onPress={() => void addPlace()} />
            </Panel>
          ) : node ? (
            <PlacePanel
              key={node.id}
              node={node as Places['nodes'][number]}
              paths={paths}
              busy={busy}
              onClose={() => setMode({ kind: 'idle' })}
              onSave={(patch) => void run(() => api.request<Places>(`/admin/places/${node.id}`, { method: 'PATCH', body: patch }), 'Saved')}
              onConnect={() => setMode({ kind: 'connect', id: node.id })}
              onMove={() => setMode({ kind: 'move', id: node.id })}
              onSetTime={(other, seconds) => void run(() => api.request<Places>('/admin/paths', { method: 'PUT', body: { a: node.id, b: other, walkSeconds: seconds } }))}
              onUnlink={(other) => void run(() => api.request<Places>(`/admin/paths?a=${encodeURIComponent(node.id)}&b=${encodeURIComponent(other)}`, { method: 'DELETE' }), 'Path removed')}
              onDelete={() =>
                void run(() => api.request<Places>(`/admin/places/${node.id}`, { method: 'DELETE' }), `${node.label} removed`).then((r) => r && setMode({ kind: 'idle' }))
              }
            />
          ) : (
            <Panel title="How the map is used">
              {[
                ['walk', 'Diners pick where they are. We time the walk to each counter along these paths.'],
                ['clock', '“Leave at 1:04” = when the food is ready, minus the walk.'],
                ['target', 'Adding a restaurant ranks places by how much a counter there would cut walking.'],
              ].map(([icon, text]) => (
                <View key={icon} style={{ flexDirection: 'row', gap: 12 }}>
                  <Icon name={icon as 'walk'} size={18} color={c.accentText} />
                  <T variant="small" tone="textSoft" style={{ flex: 1 }}>
                    {text}
                  </T>
                </View>
              ))}
            </Panel>
          )}
        </View>
      </View>
    </Shell>
  );
}

function PlacePanel({
  node,
  paths,
  busy,
  onClose,
  onSave,
  onConnect,
  onMove,
  onSetTime,
  onUnlink,
  onDelete,
}: {
  node: Places['nodes'][number];
  paths: { other: CampusNode; seconds: number }[];
  busy: boolean;
  onClose: () => void;
  onSave: (p: { label: string; kind: CampusNode['kind'] }) => void;
  onConnect: () => void;
  onMove: () => void;
  onSetTime: (other: string, seconds: number) => void;
  onUnlink: (other: string) => void;
  onDelete: () => void;
}) {
  const { c } = useTheme();
  const [label, setLabel] = useState(node.label);
  const [kind, setKind] = useState(node.kind);
  const [confirm, setConfirm] = useState(false);
  const dirty = label.trim() !== node.label || kind !== node.kind;
  return (
    <>
      <Panel title="Place" action={<IconButton name="x" label="Close" size={34} onPress={onClose} />}>
        <Field label="Name" value={label} onChangeText={setLabel} maxLength={40} />
        <Choices value={kind} onChange={setKind} options={KINDS} />
        {node.outlets.length ? (
          <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
            {node.outlets.map((o) => (
              <Chip key={o.id} label={o.name} icon="store" tone="powder" />
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          {dirty ? <Button label="Save" size="sm" loading={busy} onPress={() => onSave({ label: label.trim(), kind })} /> : null}
          <Button label="Move" kind="secondary" size="sm" icon="target" onPress={onMove} />
        </View>
      </Panel>
      <Panel title={`Walking paths · ${paths.length}`} action={<Button label="Connect" kind="ghost" size="sm" icon="link" onPress={onConnect} />}>
        {paths.length ? (
          paths.map((p) => (
            <View key={p.other.id} style={{ gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Icon name="walk" size={16} color={c.textMuted} />
                <T variant="bodyStrong" style={{ flex: 1 }} numberOfLines={1}>
                  {p.other.label}
                </T>
                <IconButton name="x" label={`Remove path to ${p.other.label}`} size={30} onPress={() => onUnlink(p.other.id)} />
              </View>
              <Stepper value={Math.round((p.seconds / 60) * 2) / 2} onChange={(m) => onSetTime(p.other.id, Math.round(m * 60))} min={0.5} max={30} step={0.5} unit="min walk" label={`walk to ${p.other.label}`} />
            </View>
          ))
        ) : (
          <T variant="small" tone="danger">
            Not connected. Nobody can walk here yet.
          </T>
        )}
      </Panel>
      {!node.outlets.length ? (
        confirm ? (
          <Panel tone="danger">
            <T variant="bodyStrong">Remove {node.label} and its paths?</T>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button label="Keep" kind="ghost" size="sm" onPress={() => setConfirm(false)} />
              <Button label="Remove place" kind="danger" size="sm" icon="trash" loading={busy} onPress={onDelete} />
            </View>
          </Panel>
        ) : (
          <Button label="Remove place" kind="ghost" icon="trash" onPress={() => setConfirm(true)} style={{ alignSelf: 'flex-start' }} />
        )
      ) : null}
    </>
  );
}
