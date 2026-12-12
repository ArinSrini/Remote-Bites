import { router, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, TextInput, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { ApiError, useSession } from '@remote-bites/client';
import { Button, Chip, enter, haptic, IconButton, Screen, T, Tap, useTheme, Credit } from '@remote-bites/ui';

const ROLE_COPY: Record<string, string> = {
  student: 'Student',
  faculty: 'Faculty',
  staff: 'Staff',
  alumni: 'Alumni',
  guest: 'Guest',
};

export default function SignIn() {
  const { c } = useTheme();
  const { requestCode, verifyCode } = useSession();
  const params = useLocalSearchParams<{ guest?: string }>();
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [email, setEmail] = useState('');
  const [invite, setInvite] = useState('');
  const [showInvite, setShowInvite] = useState(params.guest === '1');
  const [code, setCode] = useState('');
  const [role, setRole] = useState<string | null>(null);
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resendIn, setResendIn] = useState(0);
  const codeInput = useRef<ComponentRef<typeof TextInput>>(null);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const send = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await requestCode(email.trim().toLowerCase(), showInvite ? invite.trim() : undefined);
      setRole(res.role);
      setDevCode(res.devCode ?? null);
      setStep('code');
      setResendIn(30);
      setTimeout(() => codeInput.current?.focus(), 250);
    } catch (e) {
      haptic.warn();
      setError(e instanceof ApiError ? e.message : 'Could not send a code.');
      if (e instanceof ApiError && e.code === 'domain_not_allowed') setShowInvite(true);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (value = code) => {
    if (value.length !== 6) return;
    setError(null);
    setBusy(true);
    try {
      await verifyCode(email.trim().toLowerCase(), value);
      haptic.success();
      router.replace('/');
    } catch (e) {
      haptic.warn();
      setError(e instanceof Error ? e.message : 'That code did not work.');
      setCode('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Screen bottomInset={40}>
        <IconButton name="back" label="Back" onPress={() => (step === 'code' ? setStep('email') : router.back())} />

        {step === 'email' ? (
          <Animated.View entering={enter(0)} style={{ gap: 22 }}>
            <View style={{ gap: 8 }}>
              <T variant="label">Step 1 of 2</T>
              <T variant="display">Your college email</T>
              <T variant="body" tone="textMuted">
                Students use @vitstudent.ac.in, faculty and staff @vit.ac.in. We'll send a 6-digit code.
              </T>
            </View>
            <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@vitstudent.ac.in" keyboardType="email-address" autoFocus onSubmitEditing={send} />
            {showInvite ? (
              <Field label="Guest invite code" value={invite} onChangeText={setInvite} placeholder="VITC-GUEST" autoCapitalize="characters" />
            ) : (
              <Tap onPress={() => setShowInvite(true)} haptics={false}>
                <T variant="smallStrong" tone="accentText">
                  Not on a college email? Use an invite code
                </T>
              </Tap>
            )}
            {error ? (
              <T variant="small" tone="danger" accessibilityRole="alert">
                {error}
              </T>
            ) : null}
            <Button label="Send code" onPress={send} loading={busy} disabled={!email.includes('@')} />
          </Animated.View>
        ) : (
          <Animated.View entering={enter(0)} style={{ gap: 22 }}>
            <View style={{ gap: 8 }}>
              <T variant="label">Step 2 of 2</T>
              <T variant="display">Check your inbox</T>
              <T variant="body" tone="textMuted">
                Code sent to {email}.
              </T>
              {role ? (
                <View style={{ flexDirection: 'row' }}>
                  <Chip label={`Signing in as ${ROLE_COPY[role] ?? role}`} tone="powder" icon="check" />
                </View>
              ) : null}
            </View>

            <Tap onPress={() => codeInput.current?.focus()} haptics={false} accessibilityLabel="Enter the 6-digit code">
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {Array.from({ length: 6 }, (_, i) => {
                  const filled = code[i];
                  const active = i === code.length;
                  return (
                    <View
                      key={i}
                      style={{
                        flex: 1,
                        height: 60,
                        borderRadius: 16,
                        backgroundColor: c.surface,
                        borderWidth: active ? 2 : 1,
                        borderColor: active ? c.accent : c.line,
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <T variant="number">{filled ?? ''}</T>
                    </View>
                  );
                })}
              </View>
            </Tap>
            <TextInput
              ref={codeInput}
              value={code}
              onChangeText={(v) => {
                const digits = v.replace(/\D/g, '').slice(0, 6);
                setCode(digits);
                if (digits.length === 6) void verify(digits);
              }}
              keyboardType="number-pad"
              textContentType="oneTimeCode"
              autoComplete="one-time-code"
              maxLength={6}
              style={{ position: 'absolute', opacity: 0, height: 1, width: 1 }}
              accessibilityLabel="Sign-in code"
            />

            {devCode ? (
              <Tap onPress={() => { setCode(devCode); void verify(devCode); }} style={{ alignSelf: 'flex-start' }}>
                <Chip label={`Dev mode: tap to use ${devCode}`} tone="accent" icon="bolt" />
              </Tap>
            ) : null}
            {error ? (
              <T variant="small" tone="danger" accessibilityRole="alert">
                {error}
              </T>
            ) : null}
            <Button label="Verify" onPress={() => verify()} loading={busy} disabled={code.length !== 6} />
            <Button label={resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'} kind="ghost" disabled={resendIn > 0} onPress={send} />
          </Animated.View>
        )}
        <Credit />
</Screen>
    </KeyboardAvoidingView>
  );
}

function Field(props: React.ComponentProps<typeof TextInput> & { label: string }) {
  const { c } = useTheme();
  const [focus, setFocus] = useState(false);
  const { label, ...input } = props;
  return (
    <View style={{ gap: 8 }}>
      <T variant="label">{label}</T>
      <TextInput
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={c.textFaint}
        onFocus={() => setFocus(true)}
        onBlur={() => setFocus(false)}
        style={{
          height: 56,
          borderRadius: 16,
          paddingHorizontal: 16,
          backgroundColor: c.surface,
          borderWidth: focus ? 2 : 1,
          borderColor: focus ? c.accent : c.line,
          color: c.text,
          fontFamily: 'InstrumentSans-Medium',
          fontSize: 16,
        }}
        accessibilityLabel={label}
        {...input}
      />
    </View>
  );
}
