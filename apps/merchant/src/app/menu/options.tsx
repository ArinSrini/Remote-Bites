import { useState } from 'react';
import { ActivityIndicator, TextInput, View } from 'react-native';
import { formatINR, type SnapshotGroup } from '@remote-bites/contracts';
import { useSession } from '@remote-bites/client';
import { Button, Icon, IconButton, T, Tap, useTheme } from '@remote-bites/ui';
import { useFlash } from '@/components/flash';
import { Empty, Panel, Sheet, Stepper, useInputStyle } from '@/components/form';
import { useScope } from '@/lib/scope';
import { useMenu, useStudioRefresh } from '@/lib/studio';

type Draft = { id?: string; label: string; min: number; max: number; choices: { id?: string; label: string; price: string }[] };

const blank = (): Draft => ({ label: '', min: 0, max: 1, choices: [{ label: '', price: '' }] });

/** Option groups ("Spice", "Add-ons") are shared: edit once, every dish using it updates. */
export default function Options() {
  const { c } = useTheme();
  const { api } = useSession();
  const scope = useScope();
  const flash = useFlash();
  const refresh = useStudioRefresh();
  const menu = useMenu();
  const input = useInputStyle();
  const [edit, setEdit] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);

  const open = (g?: SnapshotGroup) =>
    setEdit(
      g
        ? { id: g.id, label: g.label, min: g.min, max: g.max, choices: g.choices.map((ch) => ({ id: ch.id, label: ch.label, price: ch.pricePaise ? String(ch.pricePaise / 100) : '' })) }
        : blank(),
    );

  const save = async () => {
    if (!edit) return;
    const choices = edit.choices.filter((ch) => ch.label.trim()).map((ch) => ({ ...(ch.id ? { id: ch.id } : {}), label: ch.label.trim(), pricePaise: Math.round(Number(ch.price || 0) * 100) }));
    if (!edit.label.trim() || !choices.length) {
      flash.show('Name the group and add at least one choice.', 'error');
      return;
    }
    const body = { label: edit.label.trim(), min: Math.min(edit.min, choices.length), max: Math.max(1, Math.min(edit.max, choices.length)), choices };
    setBusy(true);
    try {
      if (edit.id) await api.request(scope.path(`/studio/menu/groups/${edit.id}`), { method: 'PUT', body });
      else await api.post(scope.path('/studio/menu/groups'), body);
      await refresh();
      setEdit(null);
      flash.show('Saved to your draft.', 'success');
    } catch (e) {
      flash.error(e);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    try {
      await api.request(scope.path(`/studio/menu/groups/${id}`), { method: 'DELETE' });
      await refresh();
      setEdit(null);
    } catch (e) {
      flash.error(e);
    } finally {
      setBusy(false);
    }
  };

  const rule = (g: { min: number; max: number }) =>
    g.min === 0 ? (g.max === 1 ? 'Optional · pick one' : `Optional · up to ${g.max}`) : g.min === g.max ? `Required · pick ${g.min}` : `Pick ${g.min}–${g.max}`;

  return (
    <Sheet
      eyebrow="Menu"
      title="Option groups"
      footer={
        edit ? (
          <>
            {edit.id ? <Button label="Delete group" kind="ghost" icon="trash" onPress={() => void remove(edit.id!)} /> : <Button label="Cancel" kind="ghost" onPress={() => setEdit(null)} />}
            <Button label="Save to draft" icon="check" loading={busy} onPress={() => void save()} style={{ flex: 1 }} />
          </>
        ) : (
          <Button label="New option group" icon="plus" onPress={() => open()} style={{ flex: 1 }} />
        )
      }
    >
      {!menu.data ? <ActivityIndicator color={c.accent} /> : null}

      {edit ? (
        <Panel title={edit.id ? 'Edit group' : 'New group'}>
          <TextInput value={edit.label} onChangeText={(v) => setEdit({ ...edit, label: v })} placeholder="e.g. Spice level" placeholderTextColor={c.textFaint} style={input} accessibilityLabel="Group name" autoFocus={!edit.id} />
          <View style={{ flexDirection: 'row', gap: 22, flexWrap: 'wrap' }}>
            <View style={{ gap: 6 }}>
              <T variant="smallStrong" tone="textSoft">
                Diners must pick at least
              </T>
              <Stepper value={edit.min} onChange={(v) => setEdit({ ...edit, min: v, max: Math.max(edit.max, v || 1) })} min={0} max={10} label="minimum" />
            </View>
            <View style={{ gap: 6 }}>
              <T variant="smallStrong" tone="textSoft">
                and at most
              </T>
              <Stepper value={edit.max} onChange={(v) => setEdit({ ...edit, max: v, min: Math.min(edit.min, v) })} min={1} max={10} label="maximum" />
            </View>
          </View>
          <T variant="small" tone="textMuted">
            {rule(edit)}
          </T>
          <View style={{ gap: 8 }}>
            {edit.choices.map((ch, i) => (
              <View key={i} style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                <TextInput
                  value={ch.label}
                  onChangeText={(v) => setEdit({ ...edit, choices: edit.choices.map((x, j) => (j === i ? { ...x, label: v } : x)) })}
                  placeholder={`Choice ${i + 1}`}
                  placeholderTextColor={c.textFaint}
                  style={[input, { flex: 1 }]}
                  accessibilityLabel={`Choice ${i + 1} name`}
                />
                <TextInput
                  value={ch.price}
                  onChangeText={(v) => setEdit({ ...edit, choices: edit.choices.map((x, j) => (j === i ? { ...x, price: v.replace(/[^\d.]/g, '') } : x)) })}
                  placeholder="+₹0"
                  placeholderTextColor={c.textFaint}
                  keyboardType="decimal-pad"
                  style={[input, { width: 96 }]}
                  accessibilityLabel={`Choice ${i + 1} extra price`}
                />
                <IconButton name="x" label={`Remove choice ${i + 1}`} onPress={() => setEdit({ ...edit, choices: edit.choices.filter((_, j) => j !== i) })} />
              </View>
            ))}
            <Tap onPress={() => setEdit({ ...edit, choices: [...edit.choices, { label: '', price: '' }] })} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10 }}>
              <Icon name="plus" size={18} color={c.accentText} />
              <T variant="smallStrong" tone="textSoft">
                Add a choice
              </T>
            </Tap>
          </View>
        </Panel>
      ) : null}

      {menu.data && !menu.data.modifierGroups.length && !edit ? (
        <Empty icon="layers" title="No option groups" body="Make a group like “Spice” or “Add-ons” once, then attach it to any dish." />
      ) : null}

      {!edit
        ? menu.data?.modifierGroups.map((g) => (
            <Tap key={g.id} onPress={() => open(g)} style={{ padding: 16, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, gap: 6 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <T variant="h3" style={{ flex: 1 }}>
                  {g.label}
                </T>
                <T variant="caption" tone="textMuted">
                  {g.usedBy ? `On ${g.usedBy} ${g.usedBy === 1 ? 'dish' : 'dishes'}` : 'Not used yet'}
                </T>
                <Icon name="edit" size={16} color={c.textMuted} />
              </View>
              <T variant="small" tone="textSoft">
                {g.choices.map((ch) => (ch.pricePaise ? `${ch.label} +${formatINR(ch.pricePaise)}` : ch.label)).join(' · ')}
              </T>
              <T variant="caption" tone="textFaint">
                {rule(g)}
              </T>
            </Tap>
          ))
        : null}
    </Sheet>
  );
}
