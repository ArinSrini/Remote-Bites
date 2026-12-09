import { useQueryClient } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Platform, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Order } from '@remote-bites/contracts';
import { ApiError, useSession } from '@remote-bites/client';
import { Button, FoodImage, haptic, Icon, IconButton, T, useTheme } from '@remote-bites/ui';
import { BOARD } from '@/lib/board';

/**
 * Counter hand-off. Scan the diner's rotating QR (verified server-side against
 * the order's secret), or type the order number and 4-digit code.
 */
export default function Scan() {
  const { c } = useTheme();
  const { api } = useSession();
  const qc = useQueryClient();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [result, setResult] = useState<{ ok: boolean; title: string; body: string; order?: Order } | null>(null);
  const [orderCode, setOrderCode] = useState('');
  const [pin, setPin] = useState('');
  const locked = useRef(false);
  const [backIn, setBackIn] = useState<number | null>(null);

  // After a hand-off, return to the board on its own unless they choose to scan the next one.
  useEffect(() => {
    if (backIn === null) return;
    if (backIn <= 0) {
      if (router.canGoBack()) router.back();
      else router.replace('/');
      return;
    }
    const t = setTimeout(() => setBackIn((s) => (s === null ? null : s - 1)), 1000);
    return () => clearTimeout(t);
  }, [backIn]);

  const scanNext = () => {
    setBackIn(null);
    setResult(null);
    locked.current = false;
  };

  const verify = async (body: { token: string } | { orderCode: string; pickupCode: string }) => {
    if (locked.current) return;
    locked.current = true;
    try {
      const order = await api.post<Order>('/merchant/pickup/verify', body);
      haptic.success();
      setResult({ ok: true, title: `Handed over #${order.code.replace('RB-', '')}`, body: `${order.lines.map((l) => `${l.qty}× ${l.name}`).join(', ')} · ${order.dinerName}`, order });
      setOrderCode('');
      setPin('');
      setBackIn(3);
      void qc.invalidateQueries({ queryKey: BOARD });
    } catch (e) {
      haptic.warn();
      setResult({ ok: false, title: 'Not valid', body: e instanceof ApiError ? e.message : 'Try again.' });
      setTimeout(() => (locked.current = false), 1500);
    }
  };

  const field = { height: 54, borderRadius: 14, paddingHorizontal: 14, backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, color: c.text, fontFamily: 'InstrumentSans-SemiBold', fontSize: 18 } as const;

  return (
    <View style={{ flex: 1, backgroundColor: c.bg, paddingTop: insets.top + 12, paddingHorizontal: 20, gap: 16 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <T variant="display">Scan pass</T>
        <IconButton name="x" label="Close" onPress={() => router.back()} />
      </View>

      <View style={{ height: 300, borderRadius: 26, overflow: 'hidden', backgroundColor: c.surface, borderWidth: 1, borderColor: c.line, alignItems: 'center', justifyContent: 'center' }}>
        {permission?.granted ? (
          <CameraView
            style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }}
            facing={Platform.OS === 'web' ? 'front' : 'back'}
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => void verify({ token: data })}
          />
        ) : (
          <View style={{ alignItems: 'center', gap: 12, padding: 20 }}>
            <Icon name="scan" size={40} color={c.accentText} />
            <T variant="body" tone="textMuted" align="center">
              Point the camera at the diner's pass. Codes rotate every 30 seconds, so screenshots don't work.
            </T>
            <Button label="Allow camera" size="md" onPress={requestPermission} />
          </View>
        )}
        <View pointerEvents="none" style={{ width: 200, height: 200, borderRadius: 26, borderWidth: 3, borderColor: c.accent }} />
      </View>

      {result ? (
        <View style={{ gap: 10, padding: 16, borderRadius: 20, backgroundColor: result.ok ? c.accent : c.dangerSoft, borderWidth: 1, borderColor: result.ok ? c.accent : c.danger }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            {result.ok && result.order?.lines[0] ? (
              <FoodImage imageKey={result.order.lines[0].imageKey} imageUrl={result.order.lines[0].imageUrl} size={52} />
            ) : (
              <Icon name={result.ok ? 'check' : 'x'} size={28} color={result.ok ? c.onAccent : c.danger} />
            )}
            <View style={{ flex: 1 }}>
              <T variant="h2" color={result.ok ? c.onAccent : c.danger}>
                {result.title}
              </T>
              <T variant="small" color={result.ok ? c.onAccent : c.textSoft}>
                {result.body}
              </T>
            </View>
            {result.ok ? <Icon name="check" size={30} color={c.onAccent} strokeWidth={2.6} /> : null}
          </View>
          {result.ok ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Button label="Scan next" size="sm" kind="secondary" icon="scan" onPress={scanNext} style={{ flex: 1 }} />
              <Button label={`Back to orders${backIn ? ` · ${backIn}` : ''}`} size="sm" kind="secondary" onPress={() => setBackIn(0)} style={{ flex: 1 }} />
            </View>
          ) : null}
        </View>
      ) : null}

      <View style={{ gap: 8 }}>
        <T variant="label">No camera? Order number and code</T>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <TextInput value={orderCode} onChangeText={setOrderCode} placeholder="2417" placeholderTextColor={c.textFaint} keyboardType="number-pad" style={[field, { flex: 1 }]} accessibilityLabel="Order number" />
          <TextInput value={pin} onChangeText={(v) => setPin(v.replace(/\D/g, '').slice(0, 4))} placeholder="4-digit" placeholderTextColor={c.textFaint} keyboardType="number-pad" maxLength={4} style={[field, { flex: 1, letterSpacing: 4 }]} accessibilityLabel="Pickup code" />
        </View>
        <Button label="Verify and hand over" onPress={() => verify({ orderCode, pickupCode: pin })} disabled={!orderCode || pin.length !== 4} />
      </View>
    </View>
  );
}
