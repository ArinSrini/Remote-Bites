import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, TextInput, View } from 'react-native';
import Animated, { ZoomIn } from 'react-native-reanimated';
import type { MenuChange } from '@remote-bites/contracts';
import { useSession } from '@remote-bites/client';
import { Button, Icon, T, useTheme } from '@remote-bites/ui';
import { useFlash } from '@/components/flash';
import { Panel, Sheet, useInputStyle } from '@/components/form';
import { useScope } from '@/lib/scope';
import { useMenu, useStudioRefresh } from '@/lib/studio';

const ENTITY = { item: 'Dish', category: 'Section', group: 'Option group' } as const;

/** Review every change in words, then publish them together. */
export default function Review() {
  const { c } = useTheme();
  const { api } = useSession();
  const scope = useScope();
  const flash = useFlash();
  const refresh = useStudioRefresh();
  const qc = useQueryClient();
  const menu = useMenu();
  const input = useInputStyle();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<number | null>(null);

  const changes = menu.data?.changes ?? [];
  const groups = (['added', 'updated', 'removed'] as const).map((kind) => ({ kind, list: changes.filter((ch) => ch.kind === kind) }));

  const publish = async () => {
    setBusy(true);
    try {
      const res = await api.post<{ version: { number: number } }>(scope.path('/studio/menu/publish'), { note: note.trim() || undefined });
      setDone(res.version.number);
      void qc.invalidateQueries({ queryKey: ['board'] });
      flash.show(`v${res.version.number} is live. Diners see it now.`, 'success');
      void refresh();
    } catch (e) {
      flash.error(e);
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <Sheet title="Published">
        <Animated.View entering={ZoomIn.springify().damping(14)} style={{ alignItems: 'center', gap: 14, paddingVertical: 40 }}>
          <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: c.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" size={46} color={c.onAccent} strokeWidth={2.6} />
          </View>
          <T variant="display" tone="display" align="center">
            v{done} is live
          </T>
          <T variant="body" tone="textMuted" align="center" style={{ maxWidth: 380 }}>
            Every diner on campus sees the new menu now. If anything looks off, roll back from History in one tap.
          </T>
          <Button label="Back to menu" onPress={() => router.back()} style={{ alignSelf: 'stretch', marginTop: 10 }} />
        </Animated.View>
      </Sheet>
    );
  }

  return (
    <Sheet
      eyebrow={menu.data?.live ? `Live now: v${menu.data.live.number}` : undefined}
      title={`Publish ${changes.length} ${changes.length === 1 ? 'change' : 'changes'}`}
      footer={<Button label={`Publish as v${(menu.data?.live?.number ?? 0) + 1}`} icon="upload" onPress={() => void publish()} loading={busy} disabled={!changes.length} style={{ flex: 1 }} />}
    >
      {!menu.data ? <ActivityIndicator color={c.accent} /> : null}
      {menu.data && !changes.length ? <T tone="textMuted">Nothing to publish. Your menu matches what diners see.</T> : null}

      {groups.map(({ kind, list }) =>
        list.length ? (
          <Panel key={kind} title={`${kind === 'added' ? 'Adding' : kind === 'updated' ? 'Changing' : 'Removing'} · ${list.length}`}>
            {list.map((ch) => (
              <ChangeRow key={`${ch.entity}-${ch.id}`} change={ch} />
            ))}
          </Panel>
        ) : null,
      )}

      {changes.length ? (
        <View style={{ gap: 6 }}>
          <T variant="smallStrong" tone="textSoft">
            Note for the team (optional)
          </T>
          <TextInput value={note} onChangeText={setNote} placeholder="e.g. Winter menu, new prices from Monday" placeholderTextColor={c.textFaint} maxLength={140} style={input} accessibilityLabel="Publish note" />
        </View>
      ) : null}
    </Sheet>
  );
}

export function ChangeRow({ change }: { change: MenuChange }) {
  const { c } = useTheme();
  const color = change.kind === 'added' ? c.success : change.kind === 'removed' ? c.danger : c.accentText;
  const fields = Object.entries(change.fields).filter(([k]) => !(change.kind === 'added' && k === 'Price'));
  return (
    <View style={{ flexDirection: 'row', gap: 12 }}>
      <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center', marginTop: 1 }}>
        <Icon name={change.kind === 'added' ? 'plus' : change.kind === 'removed' ? 'minus' : 'edit'} size={15} color={color} strokeWidth={2.4} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <T variant="bodyStrong">
          {change.name}
          <T variant="small" tone="textMuted">{`  ${ENTITY[change.entity]}${change.kind === 'added' && change.fields.Price ? ` · ${change.fields.Price[1]}` : ''}`}</T>
        </T>
        {fields.map(([label, [before, after]]) => (
          <View key={label} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <T variant="small" tone="textMuted" style={{ width: 92 }}>
              {label}
            </T>
            <T variant="small" tone="textFaint" style={{ textDecorationLine: 'line-through' }}>
              {before}
            </T>
            <Icon name="chevron" size={13} color={c.textFaint} />
            <T variant="smallStrong">{after}</T>
          </View>
        ))}
      </View>
    </View>
  );
}
