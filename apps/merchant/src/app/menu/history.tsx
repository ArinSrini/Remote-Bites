import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { clock } from '@remote-bites/contracts';
import { useSession } from '@remote-bites/client';
import { Button, Chip, Icon, T, Tap, useTheme } from '@remote-bites/ui';
import { useFlash } from '@/components/flash';
import { Sheet } from '@/components/form';
import { useScope } from '@/lib/scope';
import { useStudioRefresh, useVersion, useVersions } from '@/lib/studio';
import { ChangeRow } from './review';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' });

/** Every menu ever published. Rolling back publishes an old one again, as a new version. */
export default function History() {
  const { c } = useTheme();
  const { api } = useSession();
  const scope = useScope();
  const flash = useFlash();
  const refresh = useStudioRefresh();
  const versions = useVersions();
  const [open, setOpen] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const detail = useVersion(open);

  const rollback = async (n: number) => {
    setBusy(true);
    try {
      const res = await api.post<{ version: { number: number } }>(scope.path(`/studio/menu/versions/${n}/rollback`));
      flash.show(`Back to v${n}'s menu, live now as v${res.version.number}.`, 'success');
      setConfirm(null);
      setOpen(null);
      await refresh();
    } catch (e) {
      flash.error(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet eyebrow="Menu" title="Version history">
      {!versions.data ? <ActivityIndicator color={c.accent} /> : null}
      <View style={{ gap: 0 }}>
        {versions.data?.map((v, i) => {
          const expanded = open === v.number;
          const last = i === versions.data!.length - 1;
          return (
            <View key={v.number} style={{ flexDirection: 'row', gap: 14 }}>
              <View style={{ alignItems: 'center', width: 20 }}>
                <View style={{ width: 14, height: 14, borderRadius: 7, marginTop: 20, backgroundColor: v.isLive ? c.accent : c.surface2, borderWidth: 2, borderColor: v.isLive ? c.accent : c.lineStrong }} />
                {!last ? <View style={{ flex: 1, width: 2, backgroundColor: c.line }} /> : null}
              </View>
              <View style={{ flex: 1, paddingBottom: 12 }}>
                <Tap
                  onPress={() => setOpen(expanded ? null : v.number)}
                  accessibilityState={{ expanded }}
                  style={{ padding: 16, borderRadius: 20, backgroundColor: c.surface, borderWidth: 1, borderColor: v.isLive ? c.accentLine : c.line, gap: 6 }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                    <T variant="h2">v{v.number}</T>
                    {v.isLive ? <Chip label="Live" tone="accent" /> : null}
                    <View style={{ flex: 1 }} />
                    <T variant="small" tone="textMuted">
                      {day(v.publishedAt)} · {clock(v.publishedAt)}
                    </T>
                    <Icon name={expanded ? 'up' : 'down'} size={16} color={c.textMuted} />
                  </View>
                  <T variant="body" tone="textSoft">
                    {v.note || `${v.changeCount} ${v.changeCount === 1 ? 'change' : 'changes'}`}
                  </T>
                  {v.publishedBy ? (
                    <T variant="caption" tone="textFaint">
                      by {v.publishedBy}
                    </T>
                  ) : null}
                </Tap>
                {expanded ? (
                  <View style={{ padding: 16, gap: 12 }}>
                    {!detail.data ? <ActivityIndicator color={c.accent} /> : null}
                    {detail.data?.changes.length === 0 ? <T tone="textMuted">The menu as it was first put on Remote Bites.</T> : null}
                    {detail.data?.changes.map((ch) => (
                      <ChangeRow key={`${ch.entity}-${ch.id}`} change={ch} />
                    ))}
                    {detail.data && !v.isLive ? (
                      confirm === v.number ? (
                        <View style={{ gap: 10, padding: 14, borderRadius: 16, backgroundColor: c.dangerSoft }}>
                          <T variant="bodyStrong">Put v{v.number}'s menu back?</T>
                          <T variant="small" tone="textMuted">
                            Diners see it immediately. It's saved as a new version, so you can undo this too. Any unpublished draft is discarded.
                          </T>
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <Button label="Cancel" kind="ghost" size="sm" onPress={() => setConfirm(null)} />
                            <Button label={`Roll back to v${v.number}`} kind="danger" size="sm" icon="history" loading={busy} onPress={() => void rollback(v.number)} />
                          </View>
                        </View>
                      ) : (
                        <Button label={`Roll back to v${v.number}`} kind="outline" size="sm" icon="history" onPress={() => setConfirm(v.number)} style={{ alignSelf: 'flex-start' }} />
                      )
                    ) : null}
                  </View>
                ) : null}
              </View>
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}
