import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { formatINR } from '@remote-bites/contracts';
import { ApiError, usePrefs, useSession } from '@remote-bites/client';
import { Button, Card, Chip, enter, haptic, Icon, MartGlyph, Screen, T, Tap, Toggle, useTheme, Wordmark, Credit } from '@remote-bites/ui';
import { Stepper } from '@/components/bits';
import { useToast } from '@/components/toast';
import { useHome } from '@/lib/queries';
import type { CheckoutResponse } from '@/lib/types';

interface Upload {
  jobId: string;
  fileName: string;
  pages: number;
}

const STEPS = ['Upload a PDF', 'Pick copies and colour', 'Pay and walk over'];

export default function Prints() {
  const { c } = useTheme();
  const { api } = useSession();
  const { prefs } = usePrefs();
  const toast = useToast();
  const home = useHome();
  const shop = home.data?.outlets.find((o) => o.outlet.brand === 'prints')?.outlet;
  const closed = shop ? !shop.isOpen : false;
  const [job, setJob] = useState<Upload | null>(null);
  const [copies, setCopies] = useState(1);
  const [color, setColor] = useState(false);
  const [duplex, setDuplex] = useState(true);
  const [quote, setQuote] = useState<{ totalPaise: number; sides: number; prepSeconds: number } | null>(null);
  const [busy, setBusy] = useState<'upload' | 'pay' | null>(null);

  useEffect(() => {
    if (!job) return;
    api
      .post<{ totalPaise: number; sides: number; prepSeconds: number }>('/prints/quote', { fileName: job.fileName, pages: job.pages, copies, color, duplex })
      .then(setQuote)
      .catch(() => setQuote(null));
  }, [job, copies, color, duplex, api]);

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: 'application/pdf', copyToCacheDirectory: true });
    if (res.canceled || !res.assets[0]) return;
    const asset = res.assets[0];
    setBusy('upload');
    try {
      const form = new FormData();
      if (Platform.OS === 'web' && asset.file) form.append('file', asset.file, asset.name);
      else form.append('file', { uri: asset.uri, name: asset.name, type: 'application/pdf' } as unknown as Blob);
      const up = await api.request<Upload>('/prints/upload', { form });
      setJob(up);
      haptic.success();
    } catch (e) {
      haptic.warn();
      toast({ title: e instanceof ApiError ? e.message : 'Upload failed', tone: 'danger', icon: 'x' });
    } finally {
      setBusy(null);
    }
  };

  const pay = async () => {
    if (!job) return;
    setBusy('pay');
    try {
      const res = await api.post<CheckoutResponse>(`/prints/jobs/${job.jobId}/checkout`, { copies, color, duplex, pickupSlot: null, fromNodeId: prefs.homeNodeId });
      router.push({ pathname: '/pay/[orderId]', params: { orderId: res.order.id, url: res.payment.checkoutUrl } });
      setJob(null);
    } catch (e) {
      toast({ title: e instanceof ApiError ? e.message : 'Could not start payment', tone: 'danger', icon: 'x' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <View style={{ gap: 10 }}>
        <Wordmark brand="prints" height={30} />
        <T variant="display">Print it. Skip the line.</T>
        <T variant="body" tone="textMuted">
          Upload from class, collect it printed at the library counter. B/W ₹2 a side, ₹1.50 double-sided, colour ₹10.
        </T>
        {closed ? (
          <View style={{ gap: 6, alignItems: 'flex-start' }}>
            <Chip label={shop?.statusNote ?? 'Closed now'} tone="danger" icon="clock" />
            <T variant="small" tone="textMuted">
              You can upload now and check the price. Paying opens when the counter does.
            </T>
          </View>
        ) : null}
      </View>

      {!job ? (
        <Animated.View entering={enter(0)} style={{ gap: 14 }}>
          <Tap onPress={pick} disabled={busy === 'upload'} style={{ height: 190, borderRadius: 26, borderWidth: 2, borderStyle: 'dashed', borderColor: c.accentLine, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center', gap: 10 }}>
            <MartGlyph kind="print" size={70} />
            <T variant="h2">{busy === 'upload' ? 'Counting pages…' : 'Choose a PDF'}</T>
            <T variant="small" tone="textMuted">
              Up to 25 MB · lab records, assignments, notes
            </T>
          </Tap>
          <View style={{ gap: 10 }}>
            {STEPS.map((s, i) => (
              <View key={s} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                <View style={{ width: 28, height: 28, borderRadius: 14, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
                  <T variant="smallStrong">{i + 1}</T>
                </View>
                <T variant="body">{s}</T>
              </View>
            ))}
          </View>
        </Animated.View>
      ) : (
        <Animated.View entering={enter(0)} style={{ gap: 14 }}>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Icon name="file" size={28} color={c.accentText} />
            <View style={{ flex: 1 }}>
              <T variant="bodyStrong" numberOfLines={1}>
                {job.fileName}
              </T>
              <T variant="caption" tone="textMuted">
                {job.pages} {job.pages === 1 ? 'page' : 'pages'}
              </T>
            </View>
            <Tap onPress={() => setJob(null)} accessibilityLabel="Remove file">
              <Icon name="x" size={18} color={c.textMuted} />
            </Tap>
          </Card>
          <Card style={{ gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <T variant="bodyStrong">Copies</T>
              <Stepper value={copies} onMinus={() => setCopies((v) => Math.max(1, v - 1))} onPlus={() => setCopies((v) => Math.min(20, v + 1))} />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
              <View>
                <T variant="bodyStrong">Colour</T>
                <T variant="caption" tone="textMuted">
                  ₹10 a side
                </T>
              </View>
              <Toggle value={color} onChange={setColor} label="Colour" />
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', opacity: color ? 0.4 : 1 }}>
              <View>
                <T variant="bodyStrong">Double-sided</T>
                <T variant="caption" tone="textMuted">
                  Saves paper and ₹0.50 a side
                </T>
              </View>
              <Toggle value={duplex && !color} onChange={setDuplex} label="Double-sided" />
            </View>
          </Card>
          {quote ? (
            <Card accent style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <View>
                <T variant="label">{quote.sides} sides · ready in ~{Math.max(1, Math.round(quote.prepSeconds / 60))} min</T>
                <T variant="displaySm">{formatINR(quote.totalPaise)}</T>
              </View>
              <Icon name="print" size={28} color={c.accentText} />
            </Card>
          ) : null}
          <Button
            label={closed ? (shop?.statusNote ?? 'Closed now') : quote ? `Pay ${formatINR(quote.totalPaise)}` : 'Pay'}
            icon={closed ? 'clock' : 'shield'}
            onPress={pay}
            loading={busy === 'pay'}
            disabled={!quote || closed}
          />
        </Animated.View>
      )}
      <Credit />
</Screen>
  );
}
