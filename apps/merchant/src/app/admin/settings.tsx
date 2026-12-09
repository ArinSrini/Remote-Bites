import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useSession } from '@remote-bites/client';
import { Button, Chip, IconButton, registerBrands, T, useTheme, Wordmark } from '@remote-bites/ui';
import { useFlash } from '@/components/flash';
import { Choices, Field, Panel } from '@/components/form';
import { Shell, useWide } from '@/components/shell';
import { adminKeys, type Rule, useAdminActivity, useBrands, useRules } from '@/lib/admin';
import { pickPhoto, uploadPhoto } from '@/lib/upload';

const ROLES = [
  { value: 'student', label: 'Student' },
  { value: 'faculty', label: 'Faculty' },
  { value: 'staff', label: 'University staff' },
  { value: 'alumni', label: 'Alumni' },
  { value: 'guest', label: 'Guest' },
];

const slugify = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 30);

/** Brand families and who may sign in, by email domain. */
export default function AccessSettings() {
  const { c } = useTheme();
  const { api } = useSession();
  const qc = useQueryClient();
  const flash = useFlash();
  const wide = useWide();
  const brands = useBrands();
  const rules = useRules();
  const activity = useAdminActivity();

  const [brand, setBrand] = useState({ name: '', description: '', wordmarkMediaId: null as string | null, preview: null as string | null });
  const [rule, setRule] = useState({ domain: '', role: 'student' });
  const [busy, setBusy] = useState<string | null>(null);

  const addBrand = async () => {
    const slug = slugify(brand.name);
    if (slug.length < 2) return flash.show('Give the brand a name.', 'error');
    setBusy('brand');
    try {
      const list = await api.post<{ slug: string; name: string; wordmarkUrl: string | null }[]>('/admin/brands', {
        slug,
        name: brand.name.trim(),
        description: brand.description.trim(),
        wordmarkMediaId: brand.wordmarkMediaId,
      });
      registerBrands(list);
      qc.setQueryData(adminKeys.brands, list);
      setBrand({ name: '', description: '', wordmarkMediaId: null, preview: null });
      flash.show('Brand added. Pick it when you add a restaurant.', 'success');
    } catch (e) {
      flash.error(e);
    } finally {
      setBusy(null);
    }
  };

  const uploadWordmark = async () => {
    const asset = await pickPhoto();
    if (!asset) return;
    setBusy('wordmark');
    try {
      const media = await uploadPhoto(api, '/media?purpose=brand&cutout=false', asset);
      setBrand((b) => ({ ...b, wordmarkMediaId: media.id, preview: media.url }));
    } catch (e) {
      flash.error(e);
    } finally {
      setBusy(null);
    }
  };

  const addRule = async () => {
    setBusy('rule');
    try {
      const list = await api.post<Rule[]>('/admin/rules', { domain: rule.domain.trim().replace(/^@/, ''), role: rule.role });
      qc.setQueryData(adminKeys.rules, list);
      setRule({ domain: '', role: rule.role });
      flash.show('Rule added. Anyone with that email domain can sign in now.', 'success');
    } catch (e) {
      flash.error(e);
    } finally {
      setBusy(null);
    }
  };

  const removeRule = async (r: Rule) => {
    try {
      qc.setQueryData(adminKeys.rules, await api.request<Rule[]>(`/admin/rules/${r.id}`, { method: 'DELETE' }));
      flash.show(`@${r.domain} removed. Existing accounts keep working.`, 'success');
    } catch (e) {
      flash.error(e);
    }
  };

  return (
    <Shell active="settings" eyebrow="Campus admin" title="Access & brands">
      <View style={{ flexDirection: wide ? 'row' : 'column', gap: 18, alignItems: 'flex-start' }}>
        <View style={{ flex: 1, width: wide ? undefined : '100%', gap: 18 }}>
          <Panel title="Who can sign in" hint="People prove they belong to campus by getting a code at their college email.">
            {!rules.data ? <ActivityIndicator color={c.accent} /> : null}
            {rules.data?.map((r) => (
              <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ flex: 1 }}>
                  <T variant="bodyStrong">@{r.domain}</T>
                  <T variant="small" tone="textMuted">
                    Signs in as {ROLES.find((x) => x.value === r.role)?.label.toLowerCase() ?? r.role} · {r.users} {r.users === 1 ? 'account' : 'accounts'}
                  </T>
                </View>
                <IconButton name="trash" label={`Remove @${r.domain}`} onPress={() => void removeRule(r)} />
              </View>
            ))}
            <View style={{ gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.line }}>
              <Field label="Email domain" value={rule.domain} onChangeText={(v) => setRule({ ...rule, domain: v.toLowerCase() })} placeholder="vitstudent.ac.in" autoCapitalize="none" prefix="@" />
              <Choices value={rule.role} onChange={(v) => setRule({ ...rule, role: v })} options={ROLES} />
              <Button label="Add rule" size="md" icon="key" loading={busy === 'rule'} disabled={!rule.domain.includes('.')} onPress={() => void addRule()} style={{ alignSelf: 'flex-start' }} />
            </View>
          </Panel>

          <Panel title="Recent activity">
            {(activity.data ?? []).map((a) => (
              <View key={a.id} style={{ flexDirection: 'row', gap: 12 }}>
                <T variant="caption" tone="textFaint" style={{ width: 96 }}>
                  {new Date(a.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                </T>
                <View style={{ flex: 1 }}>
                  <T variant="small">{a.summary}</T>
                  <T variant="caption" tone="textMuted">
                    {[a.outlet, a.actor].filter(Boolean).join(' · ')}
                  </T>
                </View>
              </View>
            ))}
          </Panel>
        </View>

        <View style={{ width: wide ? 420 : '100%', gap: 18 }}>
          <Panel title="Brands" hint="Families diners see on cards: Mega Bites, Small Bites…">
            {brands.data?.map((b) => (
              <View key={b.slug} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40 }}>
                <View style={{ flex: 1, gap: 3 }}>
                  <View style={{ height: 20, justifyContent: 'center' }}>{b.slug === 'mart' ? <T variant="bodyStrong">{b.name}</T> : <Wordmark brand={b.slug} height={16} />}</View>
                  {b.description ? (
                    <T variant="caption" tone="textMuted">
                      {b.description}
                    </T>
                  ) : null}
                </View>
                {b.builtin ? <Chip label="Built in" /> : <Chip label="Custom" tone="powder" />}
              </View>
            ))}
            <View style={{ gap: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: c.line }}>
              <Field label="New brand" value={brand.name} onChangeText={(v) => setBrand({ ...brand, name: v })} placeholder="Juice Bites" maxLength={30} hint={brand.name ? `Code: ${slugify(brand.name)}` : undefined} />
              <Field label="One line about it" value={brand.description} onChangeText={(v) => setBrand({ ...brand, description: v })} placeholder="Fresh juice and smoothies" maxLength={120} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                <Button label={brand.preview ? 'Replace wordmark' : 'Upload wordmark (optional)'} kind="secondary" size="sm" icon="image" loading={busy === 'wordmark'} onPress={() => void uploadWordmark()} />
                {brand.preview ? <Chip label="Wordmark ready" tone="success" icon="check" /> : null}
              </View>
              <T variant="caption" tone="textFaint">
                Without a wordmark the name is set in the brand typeface.
              </T>
              <Button label="Add brand" size="md" icon="plus" loading={busy === 'brand'} onPress={() => void addBrand()} style={{ alignSelf: 'flex-start' }} />
            </View>
          </Panel>
        </View>
      </View>
    </Shell>
  );
}
