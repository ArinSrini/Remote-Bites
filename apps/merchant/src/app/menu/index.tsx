import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { formatINR, type DraftItem, type MenuDraft } from '@remote-bites/contracts';
import { useSession } from '@remote-bites/client';
import { Button, Chip, FoodImage, FoodTypeMark, Icon, IconButton, layout, T, Tap, Toggle, useTheme } from '@remote-bites/ui';
import { useFlash } from '@/components/flash';
import { Empty, Panel, useInputStyle } from '@/components/form';
import { Shell, useWide } from '@/components/shell';
import { useScope } from '@/lib/scope';
import { useMenu, useStudioRefresh } from '@/lib/studio';

const ALL = '__all';
const LOOSE = '__none';

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
};

/**
 * Menu studio. Everything here edits a draft; diners keep seeing the live
 * version until someone reviews and publishes. Availability is the exception:
 * it flips instantly.
 */
export default function MenuStudio() {
  const { c } = useTheme();
  const { api } = useSession();
  const scope = useScope();
  const flash = useFlash();
  const refresh = useStudioRefresh();
  const menu = useMenu();
  const wide = useWide();
  const [section, setSection] = useState<string>(ALL);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameTo, setRenameTo] = useState('');
  const input = useInputStyle();

  const m = menu.data;
  const pending = m?.changes.length ?? 0;
  const sections = useMemo(() => [...(m?.categories ?? [])].sort((a, b) => a.sort - b.sort), [m]);
  const loose = m?.items.filter((i) => !i.categoryId) ?? [];

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) flash.show(ok, 'success');
    } catch (e) {
      flash.error(e);
    } finally {
      void refresh();
    }
  };

  const addSection = () =>
    newName.trim() &&
    run(async () => {
      const created = await api.post<{ id: string }>(scope.path('/studio/menu/categories'), { name: newName.trim() });
      setNewName('');
      setAdding(false);
      setSection(created.id);
    });

  const moveSection = (id: string, dir: -1 | 1) => {
    const ids = sections.map((s) => s.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void run(() => api.post(scope.path('/studio/menu/categories/reorder'), { ids }));
  };

  const moveItem = (item: DraftItem, dir: -1 | 1, list: DraftItem[]) => {
    const ids = list.map((i) => i.id);
    const i = ids.indexOf(item.id);
    const j = i + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j]!, ids[i]!];
    void run(() => api.post(scope.path('/studio/menu/items/reorder'), { categoryId: item.categoryId, ids }));
  };

  const toggle = (item: DraftItem, on: boolean) =>
    run(() => api.request(`/merchant/items/${item.id}`, { method: 'PATCH', body: { isAvailable: on } }), on ? `${item.name} is back on` : `${item.name} marked sold out`);

  const shown = (m?.items ?? [])
    .filter((i) => (section === ALL ? true : section === LOOSE ? !i.categoryId : i.categoryId === section))
    .sort((a, b) => sectionIndex(m, a.categoryId) - sectionIndex(m, b.categoryId) || a.sort - b.sort);
  const reorderable = section !== ALL;
  const current = sections.find((s) => s.id === section);

  const live = m?.live;
  const subtitle = live
    ? live.publishedBy
      ? `Diners see v${live.number} · published ${ago(live.publishedAt)} by ${live.publishedBy}`
      : `Diners see v${live.number}`
    : 'Loading…';

  const actions = (
    <>
      <Button label="History" kind="secondary" size="md" icon="history" onPress={() => router.push(scope.href('/menu/history'))} />
      <Button label="Options" kind="secondary" size="md" icon="layers" onPress={() => router.push(scope.href('/menu/options'))} />
      <Button
        label={pending ? `Review & publish · ${pending}` : 'Up to date'}
        kind={pending ? 'primary' : 'outline'}
        size="md"
        icon={pending ? 'upload' : 'check'}
        disabled={!pending}
        onPress={() => router.push(scope.href('/menu/review'))}
      />
    </>
  );

  const sectionRail = (
    <View style={{ gap: 6 }}>
      <SectionRow label="All dishes" count={m?.items.length ?? 0} on={section === ALL} onPress={() => setSection(ALL)} />
      {sections.map((s, idx) =>
        renaming === s.id ? (
          <View key={s.id} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <TextInput
              value={renameTo}
              onChangeText={setRenameTo}
              autoFocus
              onSubmitEditing={() => void run(() => api.request(scope.path(`/studio/menu/categories/${s.id}`), { method: 'PUT', body: { name: renameTo.trim(), description: s.description } }), 'Section renamed').then(() => setRenaming(null))}
              style={[input, { flex: 1, minHeight: 44 }]}
              accessibilityLabel="Section name"
            />
            <IconButton name="check" label="Save name" tone="accent" onPress={() => void run(() => api.request(scope.path(`/studio/menu/categories/${s.id}`), { method: 'PUT', body: { name: renameTo.trim(), description: s.description } })).then(() => setRenaming(null))} />
          </View>
        ) : (
          <SectionRow
            key={s.id}
            label={s.name}
            count={s.itemCount}
            status={s.status}
            on={section === s.id}
            onPress={() => setSection(s.id)}
            tools={
              section === s.id ? (
                <View style={{ flexDirection: 'row', gap: 4 }}>
                  <Mini icon="up" label="Move section up" disabled={idx === 0} onPress={() => moveSection(s.id, -1)} />
                  <Mini icon="down" label="Move section down" disabled={idx === sections.length - 1} onPress={() => moveSection(s.id, 1)} />
                  <Mini
                    icon="edit"
                    label="Rename section"
                    onPress={() => {
                      setRenaming(s.id);
                      setRenameTo(s.name);
                    }}
                  />
                </View>
              ) : null
            }
          />
        ),
      )}
      {loose.length ? <SectionRow label="Not in a section" count={loose.length} on={section === LOOSE} onPress={() => setSection(LOOSE)} muted /> : null}
      {adding ? (
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 4 }}>
          <TextInput value={newName} onChangeText={setNewName} autoFocus placeholder="e.g. Breakfast" placeholderTextColor={c.textFaint} onSubmitEditing={() => void addSection()} style={[input, { flex: 1, minHeight: 44 }]} accessibilityLabel="New section name" />
          <IconButton name="check" label="Add section" tone="accent" onPress={() => void addSection()} />
        </View>
      ) : (
        <Tap onPress={() => setAdding(true)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: c.lineStrong, marginTop: 4 }}>
          <Icon name="plus" size={18} color={c.accentText} />
          <T variant="smallStrong" tone="textSoft">
            New section
          </T>
        </Tap>
      )}
    </View>
  );

  return (
    <Shell active="menu" eyebrow="Menu studio" title="Menu" subtitle={subtitle} actions={wide ? actions : undefined}>
      {!wide ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{actions}</View> : null}

      {pending ? (
        <Animated.View layout={layout}>
          <Panel tone="accent" style={{ flexDirection: wide ? 'row' : 'column', alignItems: wide ? 'center' : 'stretch', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 }}>
              <View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="edit" size={19} color={c.accentText} />
              </View>
              <View style={{ flexShrink: 1, gap: 2 }}>
                <T variant="h3">
                  {pending} unpublished {pending === 1 ? 'change' : 'changes'}
                </T>
                <T variant="small" tone="textMuted">
                  Diners still see v{live?.number}. Review the changes, then publish them in one go.
                </T>
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button
                label="Discard"
                kind="ghost"
                size="sm"
                onPress={() => void run(() => api.request(scope.path('/studio/menu/draft'), { method: 'DELETE' }), 'Changes discarded')}
              />
              <Button label="Review & publish" size="sm" icon="upload" onPress={() => router.push(scope.href('/menu/review'))} />
            </View>
          </Panel>
        </Animated.View>
      ) : null}

      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 18, alignItems: 'flex-start' }}>
        <View style={{ width: wide ? 260 : '100%' }}>
          <Panel title="Sections">{sectionRail}</Panel>
        </View>

        <View style={{ flex: 1, width: wide ? undefined : '100%', gap: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            <View style={{ gap: 2, flexShrink: 1 }}>
              <T variant="h2">{section === ALL ? 'All dishes' : section === LOOSE ? 'Not in a section' : (current?.name ?? '')}</T>
              <T variant="small" tone="textMuted">
                {reorderable ? 'Use the arrows to set the order diners see.' : 'Pick a section to reorder its dishes.'}
              </T>
            </View>
            <Button
              label="Add dish"
              icon="plus"
              size="md"
              onPress={() => router.push(scope.href('/menu/item', section !== ALL && section !== LOOSE ? { section } : {}))}
            />
          </View>

          {m && shown.length === 0 ? (
            <Panel>
              <Empty
                icon="menu"
                title={section === ALL ? 'No dishes yet' : 'Nothing in this section'}
                body="Add a dish with a photo, a price and how long it takes. It stays in your draft until you publish."
              />
            </Panel>
          ) : null}

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {shown.map((item, i) => (
              <Animated.View key={item.id} layout={layout} style={{ flexBasis: wide ? 360 : '100%', flexGrow: 1, maxWidth: wide ? 560 : undefined }}>
                <DishCard
                  item={item}
                  section={sections.find((s) => s.id === item.categoryId)?.name ?? null}
                  canToggle={!scope.isAdmin && item.status !== 'new'}
                  onToggle={(on) => void toggle(item, on)}
                  onPress={() => router.push(scope.href('/menu/item', { id: item.id }))}
                  reorder={reorderable ? { up: i > 0 ? () => moveItem(item, -1, shown) : null, down: i < shown.length - 1 ? () => moveItem(item, 1, shown) : null } : null}
                />
              </Animated.View>
            ))}
          </View>
        </View>
      </View>
    </Shell>
  );
}

function sectionIndex(m: MenuDraft | undefined, id: string | null) {
  if (!id) return 999;
  return m?.categories.find((c) => c.id === id)?.sort ?? 998;
}

function SectionRow({
  label,
  count,
  on,
  onPress,
  status,
  tools,
  muted,
}: {
  label: string;
  count: number;
  on: boolean;
  onPress: () => void;
  status?: 'live' | 'new' | 'changed';
  tools?: React.ReactNode;
  muted?: boolean;
}) {
  const { c } = useTheme();
  return (
    <Tap
      onPress={onPress}
      accessibilityState={{ selected: on }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, paddingHorizontal: 12, borderRadius: 14, backgroundColor: on ? c.raised : 'transparent' }}
    >
      {status && status !== 'live' ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: c.accent }} /> : null}
      <T variant={on ? 'bodyStrong' : 'body'} color={muted ? c.textMuted : on ? c.text : c.textSoft} style={{ flex: 1 }} numberOfLines={1}>
        {label}
      </T>
      {tools}
      <T variant="caption" tone="textFaint">
        {count}
      </T>
    </Tap>
  );
}

function Mini({ icon, label, onPress, disabled }: { icon: 'up' | 'down' | 'edit'; label: string; onPress: () => void; disabled?: boolean }) {
  const { c } = useTheme();
  return (
    <Tap onPress={onPress} disabled={disabled} accessibilityLabel={label} style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface2, opacity: disabled ? 0.35 : 1 }}>
      <Icon name={icon} size={15} />
    </Tap>
  );
}

function DishCard({
  item,
  section,
  canToggle,
  onToggle,
  onPress,
  reorder,
}: {
  item: DraftItem;
  section: string | null;
  canToggle: boolean;
  onToggle: (on: boolean) => void;
  onPress: () => void;
  reorder: { up: (() => void) | null; down: (() => void) | null } | null;
}) {
  const { c } = useTheme();
  const meta = [
    section,
    item.stockMode === 'batch' ? `Batches of ${item.dailyStock}` : 'Made to order',
    item.prepSeconds ? `${Math.round(item.prepSeconds / 60)} min` : 'Ready now',
    item.availableFrom || item.availableUntil ? `${item.availableFrom ?? '00:00'}–${item.availableUntil ?? '24:00'}` : null,
  ].filter(Boolean);
  return (
    <Tap
      onPress={onPress}
      accessibilityLabel={`Edit ${item.name}`}
      style={{
        flexDirection: 'row',
        gap: 14,
        padding: 14,
        borderRadius: 22,
        backgroundColor: c.surface,
        borderWidth: 1,
        borderColor: item.status === 'live' ? c.line : c.accentLine,
        opacity: item.isAvailable ? 1 : 0.62,
      }}
    >
      <View style={{ width: 76, height: 76, borderRadius: 20, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <FoodImage imageKey={item.imageKey} imageUrl={item.imageUrl} cutout size={item.imageUrl ? 70 : 62} />
      </View>
      <View style={{ flex: 1, gap: 5, minWidth: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <FoodTypeMark type={item.foodType} />
          <T variant="h3" style={{ flex: 1 }} numberOfLines={1}>
            {item.name}
          </T>
          <T variant="h3" tone="display">
            {formatINR(item.pricePaise)}
          </T>
        </View>
        <T variant="small" tone="textMuted" numberOfLines={1}>
          {meta.join(' · ')}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
          {item.status === 'new' ? <Chip label="New · not live" tone="accent" /> : item.status === 'changed' ? <Chip label="Edited" tone="accent" icon="edit" /> : null}
          {!item.isAvailable ? <Chip label="Sold out" tone="danger" /> : null}
          {item.tags.slice(0, 2).map((t) => (
            <Chip key={t} label={t} />
          ))}
          <View style={{ flex: 1 }} />
          {reorder ? (
            <View style={{ flexDirection: 'row', gap: 4 }}>
              <Mini icon="up" label={`Move ${item.name} up`} disabled={!reorder.up} onPress={() => reorder.up?.()} />
              <Mini icon="down" label={`Move ${item.name} down`} disabled={!reorder.down} onPress={() => reorder.down?.()} />
            </View>
          ) : null}
          {canToggle ? <Toggle value={item.isAvailable} onChange={onToggle} label={`${item.name} available`} /> : null}
        </View>
      </View>
    </Tap>
  );
}
