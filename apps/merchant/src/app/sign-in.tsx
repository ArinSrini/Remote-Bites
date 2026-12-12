import { type ComponentRef, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, TextInput, View } from 'react-native';
import { ApiError, useSession } from '@remote-bites/client';
import { Badge, Button, Chip, Credit, haptic, Screen, T, Tap, useTheme } from '@remote-bites/ui';

const DEMO = [...['gymkhana', 'foodcourt', 'insta', 'vmart', 'prints'].map((k) => `${k}@outlets.remotebites.dev`), 'admin@remotebites.dev'];

/** Kitchen sign-in for Staff and campus admins. The same email-code flow as diners. */
export default function SignIn() {
  const { c } = useTheme();
  const { requestCode, verifyCode } = useSession();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const codeRef = useRef<ComponentRef<typeof TextInput>>(null);

  const send = async (target = email) => {
    setBusy(true);
    setError(null);
    try {
      const res = await requestCode(target.trim().toLowerCase());
      setDevCode(res.devCode ?? null);
      setSent(true);
      setTimeout(() => codeRef.current?.focus(), 200);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not send a code.');
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    setBusy(true);
    setError(null);
    try {
      await verifyCode(email.trim().toLowerCase(), value);
      haptic.success();
    } catch (e) {
      haptic.warn();
      setError(e instanceof Error ? e.message : 'That code did not work.');
    } finally {
      setBusy(false);
    }
  };

  const input = {
    height: 56,
    borderRadius: 16,
    paddingHorizontal: 16,
    backgroundColor: c.surface,
    borderWidth: 1,
    borderColor: c.line,
    color: c.text,
    fontFamily: 'InstrumentSans-Medium',
    fontSize: 16,
  } as const;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen bottomInset={40} style={{ maxWidth: 520, width: '100%', alignSelf: 'center' }}>
        <View style={{ alignItems: 'center', paddingVertical: 16 }}>
          <Badge height={96} />
        </View>
        <View style={{ gap: 8 }}>
          <T variant="label">Kitchen</T>
          <T variant="display">Run the counter</T>
          <T variant="body" tone="textMuted">
            Staff: orders, stock, your menu and hours. Admins: every restaurant on campus. Sign in with your work email.
          </T>
        </View>
        <TextInput value={email} onChangeText={setEmail} placeholder="you@outlets.remotebites.dev" placeholderTextColor={c.textFaint} autoCapitalize="none" keyboardType="email-address" style={input} accessibilityLabel="Counter email" />
        {!sent ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {DEMO.map((d) => (
              <Tap key={d} onPress={() => setEmail(d)}>
                <Chip label={d.startsWith('admin@') ? 'campus admin' : d.split('@')[0]!} icon={d.startsWith('admin@') ? 'key' : undefined} tone={d.startsWith('admin@') ? 'powder' : 'neutral'} />
              </Tap>
            ))}
          </View>
        ) : null}
        {sent ? (
          <TextInput
            ref={codeRef}
            value={code}
            onChangeText={(v) => {
              const d = v.replace(/\D/g, '').slice(0, 6);
              setCode(d);
              if (d.length === 6) void verify(d);
            }}
            placeholder="6-digit code"
            placeholderTextColor={c.textFaint}
            keyboardType="number-pad"
            maxLength={6}
            style={[input, { letterSpacing: 6, fontSize: 22 }]}
            accessibilityLabel="Sign-in code"
          />
        ) : null}
        {devCode ? (
          <Tap onPress={() => { setCode(devCode); void verify(devCode); }} style={{ alignSelf: 'flex-start' }}>
            <Chip label={`Dev mode: tap to use ${devCode}`} tone="accent" icon="bolt" />
          </Tap>
        ) : null}
        {error ? (
          <T variant="small" tone="danger">
            {error}
          </T>
        ) : null}
        <Button label={sent ? 'Verify' : 'Send code'} onPress={() => (sent ? verify() : send())} loading={busy} disabled={sent ? code.length !== 6 : !email.includes('@')} />
        <Credit />
</Screen>
    </KeyboardAvoidingView>
  );
}
