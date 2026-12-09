import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';
import { FOOD_TYPE_LABEL, type FoodType, type ItemBody } from '@remote-bites/contracts';
import { useSession } from '@remote-bites/client';
import { Button, Chip, FoodImage, FoodTypeMark, Icon, Segmented, T, Tap, Toggle, useTheme } from '@remote-bites/ui';
import { useFlash } from '@/components/flash';
import { Choices, Field, Panel, Sheet, Stepper, TimeField, validTime } from '@/components/form';
import { useScope } from '@/lib/scope';
import { type MediaDto, useMenu, useOutletDetail, useStudioRefresh } from '@/lib/studio';
import { pickPhoto, takePhoto, uploadPhoto } from '@/lib/upload';

const ARTWORK = ['dosa', 'burger', 'pizza', 'samosa', 'wrap', 'rice', 'sandwich', 'coffee', 'shake', 'juice', 'cake'];
const TAGS = ['Bestseller', 'New', 'Spicy', 'Jain', 'Healthy', 'Chef’s special'];

interface Form {
  name: string;
  description: string;
  price: string;
  categoryId: string | null;
  foodType: FoodType;
  stockMode: 'batch' | 'made_to_order';
  dailyStock: number;
  prepMinutes: number;
  station: string;
  tags: string[];
  modifierGroupIds: string[];
  mediaId: string | null;
  imageKey: string;
  timed: boolean;
  from: string;
  until: string;
}

/** Add or edit a dish. Saves to the draft; nothing reaches diners until a publish. */
export default function ItemEditor() {
  const { c } = useTheme();
  const { api } = useSession();
  const scope = useScope();
  const flash = useFlash();
  const refresh = useStudioRefresh();
  const params = useLocalSearchParams<{ id?: string; section?: string }>();
  const menu = useMenu();
  const outlet = useOutletDetail();
  const existing = menu.data?.items.find((i) => i.id === params.id) ?? null;
  const isNew = !params.id;

  const [f, setF] = useState<Form | null>(null);
  const [photo, setPhoto] = useState<{ url: string; cutout: boolean } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (f || !menu.data) return;
    if (existing) {
      setF({
        name: existing.name,
        description: existing.description,
        price: String(existing.pricePaise / 100),
        categoryId: existing.categoryId,
        foodType: existing.foodType,
        stockMode: existing.stockMode,
        dailyStock: existing.dailyStock || 10,
        prepMinutes: Math.round(existing.prepSeconds / 60),
        station: existing.station,
        tags: existing.tags,
        modifierGroupIds: existing.modifierGroupIds,
        mediaId: existing.mediaId,
        imageKey: existing.imageKey,
        timed: Boolean(existing.availableFrom || existing.availableUntil),
        from: existing.availableFrom ?? '07:00',
        until: existing.availableUntil ?? '11:00',
      });
      if (existing.imageUrl) setPhoto({ url: existing.imageUrl, cutout: true });
    } else if (!params.id) {
      setF({
        name: '',
        description: '',
        price: '',
        categoryId: typeof params.section === 'string' ? params.section : (menu.data.categories[0]?.id ?? null),
        foodType: 'veg',
        stockMode: 'made_to_order',
        dailyStock: 10,
        prepMinutes: 5,
        station: 'counter',
        tags: [],
        modifierGroupIds: [],
        mediaId: null,
        imageKey: '',
        timed: false,
        from: '07:00',
        until: '11:00',
      });
    }
  }, [menu.data, existing, f, params.id, params.section]);

  const stations = useMemo(() => {
    const list = Object.keys(outlet.data?.stations ?? { counter: 1 });
    if (f?.station && !list.includes(f.station)) list.push(f.station);
    return list;
  }, [outlet.data, f?.station]);

  if (!f) {
    return (
      <Sheet title={isNew ? 'New dish' : 'Edit dish'}>
        {menu.isFetched && !isNew && !existing ? <T tone="textMuted">This dish is no longer in the draft.</T> : <ActivityIndicator color={c.accent} />}
      </Sheet>
    );
  }

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((prev) => (prev ? { ...prev, [k]: v } : prev));
  const toggleIn = (k: 'tags' | 'modifierGroupIds', v: string) => set(k, f[k].includes(v) ? f[k].filter((x) => x !== v) : [...f[k], v]);

  const upload = async (from: 'library' | 'camera') => {
    const asset = from === 'camera' ? await takePhoto() : await pickPhoto();
    if (!asset) return;
    setUploading(true);
    setPhoto({ url: asset.uri, cutout: false });
    try {
      const media = await uploadPhoto(api, scope.path('/media?purpose=dish'), asset);
      onUploaded(media);
    } catch (e) {
      flash.error(e, 'Could not upload that photo.');
      setPhoto(existing?.imageUrl ? { url: existing.imageUrl, cutout: true } : null);
    } finally {
      setUploading(false);
    }
  };

  const onUploaded = (media: MediaDto) => {
    set('mediaId', media.id);
    setPhoto({ url: media.url, cutout: media.status === 'cutout' });
    flash.show(media.status === 'cutout' ? 'Background removed. Looks good on the menu.' : 'We kept your photo as is. It shows on a card.', 'success');
  };

  const validate = (): ItemBody | null => {
    const e: Record<string, string> = {};
    const rupees = Number(f.price.replace(/[^\d.]/g, ''));
    if (!f.name.trim()) e.name = 'Give the dish a name.';
    if (!f.price.trim() || Number.isNaN(rupees)) e.price = 'Add a price.';
    if (f.timed && (!validTime(f.from) || !validTime(f.until) || f.from >= f.until)) e.window = 'Use times like 07:00 and 11:00, with the first earlier.';
    setErrors(e);
    if (Object.keys(e).length) return null;
    return {
      name: f.name.trim(),
      description: f.description.trim(),
      pricePaise: Math.round(rupees * 100),
      categoryId: f.categoryId,
      foodType: f.foodType,
      stockMode: f.stockMode,
      dailyStock: f.stockMode === 'batch' ? f.dailyStock : 0,
      prepSeconds: f.prepMinutes * 60,
      station: f.station,
      tags: f.tags,
      mediaId: f.mediaId,
      imageKey: f.imageKey,
      modifierGroupIds: f.modifierGroupIds,
      availableFrom: f.timed ? f.from : null,
      availableUntil: f.timed ? f.until : null,
    };
  };

  const save = async () => {
    const body = validate();
    if (!body) return;
    setSaving(true);
    try {
      if (isNew) await api.post(scope.path('/studio/menu/items'), body);
      else await api.request(scope.path(`/studio/menu/items/${params.id}`), { method: 'PUT', body });
      await refresh();
      flash.show(`${body.name} saved to your draft. Publish to show it to diners.`, 'success');
      router.back();
    } catch (e) {
      flash.error(e);
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    setSaving(true);
    try {
      await api.request(scope.path(`/studio/menu/items/${params.id}`), { method: 'DELETE' });
      await refresh();
      flash.show(`${f.name} will leave the menu when you publish.`, 'success');
      router.back();
    } catch (e) {
      flash.error(e);
    } finally {
      setSaving(false);
    }
  };

  const groups = menu.data?.modifierGroups ?? [];
  const sections = [...(menu.data?.categories ?? [])].sort((a, b) => a.sort - b.sort);

  return (
    <Sheet
      eyebrow={existing?.status === 'new' ? 'Not published yet' : existing ? 'Editing · saves to your draft' : 'Menu · draft'}
      title={f.name.trim() || (isNew ? 'New dish' : 'Edit dish')}
      footer={
        <>
          {!isNew ? (
            confirmDelete ? (
              <Button label="Remove from menu" kind="danger" icon="trash" onPress={() => void remove()} loading={saving} style={{ flex: 1 }} />
            ) : (
              <Button label="Remove" kind="ghost" icon="trash" onPress={() => setConfirmDelete(true)} />
            )
          ) : null}
          <Button label={isNew ? 'Add to draft' : 'Save to draft'} icon="check" onPress={() => void save()} loading={saving} disabled={uploading} style={{ flex: 1 }} />
        </>
      }
    >
      <Panel title="Photo" hint="Upload any photo. We remove the background so it floats on the menu like the others.">
        <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <View style={{ width: 168, height: 168, borderRadius: 32, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
            {photo ? (
              <FoodImage imageKey="" imageUrl={photo.url} cutout={photo.cutout} size={photo.cutout ? 156 : 168} />
            ) : f.imageKey ? (
              <FoodImage imageKey={f.imageKey} size={140} />
            ) : (
              <Icon name="image" size={40} color={c.textFaint} />
            )}
            {uploading ? (
              <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: c.scrim, alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <ActivityIndicator color={c.accent} />
                <T variant="caption" color="#fff">
                  Removing background…
                </T>
              </View>
            ) : null}
          </View>
          <View style={{ flex: 1, minWidth: 200, gap: 10 }}>
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              <Button label={photo || f.mediaId ? 'Replace photo' : 'Upload photo'} icon="upload" size="md" kind="secondary" onPress={() => void upload('library')} disabled={uploading} />
              {Platform.OS !== 'web' ? <Button label="Take photo" icon="image" size="md" kind="secondary" onPress={() => void upload('camera')} disabled={uploading} /> : null}
            </View>
            {photo && !uploading && f.mediaId ? (
              <Chip label={photo.cutout ? 'Background removed' : 'Shown on a card'} tone={photo.cutout ? 'success' : 'powder'} icon={photo.cutout ? 'sparkle' : 'image'} />
            ) : null}
            {f.mediaId ? (
              <Tap
                onPress={() => {
                  set('mediaId', null);
                  setPhoto(null);
                }}
              >
                <T variant="small" tone="textMuted">
                  Use drawn artwork instead
                </T>
              </Tap>
            ) : (
              <View style={{ gap: 6 }}>
                <T variant="caption" tone="textFaint">
                  Or pick artwork
                </T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {ARTWORK.map((k) => (
                    <Tap
                      key={k}
                      onPress={() => set('imageKey', k)}
                      accessibilityLabel={`Artwork ${k}`}
                      accessibilityState={{ selected: f.imageKey === k }}
                      style={{ width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: f.imageKey === k ? c.accentSoft : c.surface2, borderWidth: 1, borderColor: f.imageKey === k ? c.accent : 'transparent' }}
                    >
                      <FoodImage imageKey={k} size={34} />
                    </Tap>
                  ))}
                </View>
              </View>
            )}
          </View>
        </View>
      </Panel>

      <Panel title="Basics">
        <Field label="Name" value={f.name} onChangeText={(v) => set('name', v)} placeholder="Masala Dosa" error={errors.name} maxLength={60} />
        <Field label="Description" value={f.description} onChangeText={(v) => set('description', v)} placeholder="What's in it, what it comes with" multiline maxLength={240} />
        <View style={{ flexDirection: 'row', gap: 14, flexWrap: 'wrap' }}>
          <Field label="Price" prefix="₹" value={f.price} onChangeText={(v) => set('price', v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" placeholder="60" error={errors.price} style={{ width: 160 }} />
          <View style={{ gap: 6, flex: 1, minWidth: 240 }}>
            <T variant="smallStrong" tone="textSoft">
              Type
            </T>
            <Choices
              value={f.foodType}
              onChange={(v) => set('foodType', v)}
              options={(['veg', 'egg', 'non_veg'] as const).map((t) => ({ value: t, label: FOOD_TYPE_LABEL[t], render: <FoodTypeMark type={t} /> }))}
            />
          </View>
        </View>
        <View style={{ gap: 6 }}>
          <T variant="smallStrong" tone="textSoft">
            Section
          </T>
          <Choices
            value={f.categoryId ?? '__none'}
            onChange={(v) => set('categoryId', v === '__none' ? null : v)}
            options={[...sections.map((s) => ({ value: s.id, label: s.name })), { value: '__none', label: 'No section' }]}
          />
        </View>
      </Panel>

      <Panel title="Kitchen" hint="Prep time and station feed the ready-time every diner sees.">
        <View style={{ gap: 6 }}>
          <T variant="smallStrong" tone="textSoft">
            How it's made
          </T>
          <Segmented
            value={f.stockMode}
            onChange={(v) => set('stockMode', v)}
            options={[
              { value: 'made_to_order', label: 'Made to order', icon: 'flame' },
              { value: 'batch', label: 'In batches', icon: 'layers' },
            ]}
          />
        </View>
        {f.stockMode === 'batch' ? (
          <View style={{ gap: 6 }}>
            <T variant="smallStrong" tone="textSoft">
              Batch size each morning
            </T>
            <Stepper value={f.dailyStock} onChange={(v) => set('dailyStock', v)} min={0} max={500} unit="pcs" label="batch size" />
            <T variant="caption" tone="textFaint">
              The first batch opens with this many. Top up during the day from Orders → Live stock.
            </T>
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 24, flexWrap: 'wrap' }}>
          <View style={{ gap: 6 }}>
            <T variant="smallStrong" tone="textSoft">
              Prep time
            </T>
            <Stepper value={f.prepMinutes} onChange={(v) => set('prepMinutes', v)} min={0} max={90} unit="min" label="prep time" />
          </View>
          <View style={{ gap: 6, flex: 1, minWidth: 220 }}>
            <T variant="smallStrong" tone="textSoft">
              Station
            </T>
            <Choices value={f.station} onChange={(v) => set('station', v)} options={stations.map((s) => ({ value: s, label: s[0]!.toUpperCase() + s.slice(1) }))} />
          </View>
        </View>
      </Panel>

      <Panel
        title="Options"
        hint={groups.length ? 'Choices diners make, like spice level or add-ons.' : 'No option groups yet.'}
        action={<Button label="Manage" kind="ghost" size="sm" onPress={() => router.push(scope.href('/menu/options'))} />}
      >
        {groups.length ? (
          <Choices
            multi
            value={f.modifierGroupIds}
            onChange={(v) => toggleIn('modifierGroupIds', v)}
            options={groups.map((g) => ({ value: g.id, label: `${g.label} · ${g.choices.length}` }))}
          />
        ) : null}
      </Panel>

      <Panel title="When it's served">
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flexShrink: 1, gap: 2 }}>
            <T variant="bodyStrong">Only at certain times</T>
            <T variant="small" tone="textMuted">
              Breakfast dosa, evening chaat. Diners see “From 7:00” outside the window.
            </T>
          </View>
          <Toggle value={f.timed} onChange={(v) => set('timed', v)} label="Only at certain times" />
        </View>
        {f.timed ? (
          <View style={{ gap: 6 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <TimeField value={f.from} onChange={(v) => set('from', v)} label="Served from" />
              <T tone="textMuted">to</T>
              <TimeField value={f.until} onChange={(v) => set('until', v)} label="Served until" />
            </View>
            {errors.window ? (
              <T variant="caption" tone="danger">
                {errors.window}
              </T>
            ) : null}
          </View>
        ) : null}
      </Panel>

      <Panel title="Tags" hint="Shown on the dish and searchable.">
        <Choices multi value={f.tags} onChange={(v) => toggleIn('tags', v)} options={TAGS.map((t) => ({ value: t, label: t }))} />
      </Panel>
    </Sheet>
  );
}
