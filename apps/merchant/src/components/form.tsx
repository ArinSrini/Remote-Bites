import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, TextInput, type TextInputProps, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { haptic, Icon, type IconName, IconButton, T, Tap, useTheme } from '@remote-bites/ui';

/** A titled block on a surface. */
export function Panel({
  title,
  hint,
  action,
  children,
  style,
  tone,
}: {
  title?: string;
  hint?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  tone?: 'accent' | 'danger';
}) {
  const { c } = useTheme();
  return (
    <View
      style={[
        {
          padding: 18,
          borderRadius: 24,
          backgroundColor: c.surface,
          borderWidth: 1,
          borderColor: tone === 'accent' ? c.accentLine : tone === 'danger' ? c.danger : c.line,
          gap: 14,
        },
        style,
      ]}
    >
      {title || action ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <View style={{ gap: 3, flexShrink: 1 }}>
            {title ? <T variant="label">{title}</T> : null}
            {hint ? (typeof hint === 'string' ? <T variant="small" tone="textMuted">{hint}</T> : hint) : null}
          </View>
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function useInputStyle() {
  const { c } = useTheme();
  return {
    minHeight: 50,
    minWidth: 0,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: c.surface2,
    borderWidth: 1,
    borderColor: c.line,
    color: c.text,
    fontFamily: 'InstrumentSans-Medium',
    fontSize: 16,
  } as const;
}

export function Field({
  label,
  hint,
  error,
  prefix,
  style,
  ...input
}: TextInputProps & { label: string; hint?: string; error?: string | null; prefix?: string }) {
  const { c } = useTheme();
  const base = useInputStyle();
  return (
    <View style={[{ gap: 6 }, style as StyleProp<ViewStyle>]}>
      <T variant="smallStrong" tone="textSoft">
        {label}
      </T>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {prefix ? (
          <T variant="h3" tone="textMuted" style={{ position: 'absolute', left: 14, zIndex: 1 }}>
            {prefix}
          </T>
        ) : null}
        <TextInput
          placeholderTextColor={c.textFaint}
          accessibilityLabel={label}
          {...input}
          style={[base, { flex: 1, borderColor: error ? c.danger : c.line }, prefix ? { paddingLeft: 32 } : null, input.multiline ? { minHeight: 84, textAlignVertical: 'top' } : null]}
        />
      </View>
      {error ? (
        <T variant="caption" tone="danger">
          {error}
        </T>
      ) : hint ? (
        <T variant="caption" tone="textFaint">
          {hint}
        </T>
      ) : null}
    </View>
  );
}

/** Pick one (or several) from a short list. */
export function Choices<V extends string>({
  options,
  value,
  onChange,
  multi,
}: {
  options: { value: V; label: string; icon?: IconName; render?: ReactNode }[];
  value: V | V[] | null;
  onChange: (v: V) => void;
  multi?: boolean;
}) {
  const { c } = useTheme();
  const isOn = (v: V) => (Array.isArray(value) ? value.includes(v) : value === v);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
      {options.map((o) => {
        const on = isOn(o.value);
        return (
          <Tap
            key={o.value}
            onPress={() => {
              haptic.tap();
              onChange(o.value);
            }}
            accessibilityRole={multi ? 'checkbox' : 'radio'}
            accessibilityState={multi ? { checked: on } : { selected: on }}
            accessibilityLabel={o.label}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 7,
              height: 40,
              paddingHorizontal: 14,
              borderRadius: 20,
              backgroundColor: on ? c.accentSoft : c.surface2,
              borderWidth: 1,
              borderColor: on ? c.accent : c.line,
            }}
          >
            {o.render ?? (o.icon ? <Icon name={o.icon} size={16} color={on ? c.accentText : c.textMuted} /> : null)}
            <T variant="smallStrong" color={on ? c.text : c.textSoft}>
              {o.label}
            </T>
            {multi && on ? <Icon name="check" size={14} color={c.accentText} strokeWidth={2.6} /> : null}
          </Tap>
        );
      })}
    </View>
  );
}

/** − 12 + with a unit. Long-press free typing isn't worth it on a greasy tablet. */
export function Stepper({
  value,
  onChange,
  min = 0,
  max = 9999,
  step = 1,
  unit,
  label,
}: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  label: string;
}) {
  const { c } = useTheme();
  const set = (v: number) => {
    const next = Math.max(min, Math.min(max, v));
    if (next !== value) {
      haptic.tap();
      onChange(next);
    }
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', backgroundColor: c.surface2, borderRadius: 24, padding: 4, borderWidth: 1, borderColor: c.line }}>
      <Tap onPress={() => set(value - step)} disabled={value <= min} accessibilityLabel={`Less ${label}`} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, opacity: value <= min ? 0.4 : 1 }}>
        <Icon name="minus" size={18} />
      </Tap>
      <View style={{ minWidth: 64, alignItems: 'center' }} accessibilityLabel={`${label}: ${value} ${unit ?? ''}`}>
        <T variant="h3">
          {value}
          {unit ? <T variant="small" tone="textMuted">{` ${unit}`}</T> : null}
        </T>
      </View>
      <Tap onPress={() => set(value + step)} disabled={value >= max} accessibilityLabel={`More ${label}`} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: c.surface, opacity: value >= max ? 0.4 : 1 }}>
        <Icon name="plus" size={18} />
      </Tap>
    </View>
  );
}

/** HH:MM entry that only ever holds a valid time. */
export function TimeField({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const base = useInputStyle();
  const { c } = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={(t) => {
        const d = t.replace(/\D/g, '').slice(0, 4);
        onChange(d.length > 2 ? `${d.slice(0, 2)}:${d.slice(2)}` : d);
      }}
      placeholder="07:30"
      placeholderTextColor={c.textFaint}
      keyboardType="number-pad"
      maxLength={5}
      accessibilityLabel={label}
      style={[base, { width: 92, textAlign: 'center', fontVariant: ['tabular-nums'] }]}
    />
  );
}

export const validTime = (t: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);

/**
 * A modal route laid out like a sheet: title bar with close, scrolling body,
 * pinned footer. Centered and capped on tablets.
 */
export function Sheet({ title, eyebrow, children, footer, width = 720 }: { title: string; eyebrow?: string; children: ReactNode; footer?: ReactNode; width?: number }) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ flex: 1, width: '100%', maxWidth: width, alignSelf: 'center' }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: insets.top + 14, paddingHorizontal: 20, paddingBottom: 10 }}>
          <View style={{ flex: 1, gap: 2 }}>
            {eyebrow ? <T variant="label" tone="textSoft">{eyebrow}</T> : null}
            <T variant="title">{title}</T>
          </View>
          <IconButton name="x" label="Close" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
        </View>
        <ScrollView contentContainerStyle={{ padding: 20, gap: 18, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        {footer ? (
          <View style={{ flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 12, paddingBottom: insets.bottom + 16, borderTopWidth: 1, borderTopColor: c.line, backgroundColor: c.bg }}>
            {footer}
          </View>
        ) : null}
      </View>
    </KeyboardAvoidingView>
  );
}

/** Number tile for dashboards. */
export function Stat({ label, value, note, accent }: { label: string; value: string; note?: string; accent?: boolean }) {
  const { c } = useTheme();
  return (
    <View style={{ flexGrow: 1, flexBasis: 150, padding: 16, borderRadius: 20, backgroundColor: accent ? c.accent : c.surface, borderWidth: 1, borderColor: accent ? c.accent : c.line, gap: 6 }}>
      <T variant="label" color={accent ? c.onAccent : undefined}>
        {label}
      </T>
      <T variant="number" color={accent ? c.onAccent : c.display}>
        {value}
      </T>
      {note ? (
        <T variant="caption" color={accent ? c.onAccent : c.textMuted}>
          {note}
        </T>
      ) : null}
    </View>
  );
}

export function Empty({ icon, title, body, action }: { icon: IconName; title: string; body: string; action?: ReactNode }) {
  const { c } = useTheme();
  return (
    <View style={{ alignItems: 'center', gap: 10, paddingVertical: 36, paddingHorizontal: 20 }}>
      <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: c.surface2, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={26} color={c.accentText} />
      </View>
      <T variant="h2" align="center">
        {title}
      </T>
      <T variant="body" tone="textMuted" align="center" style={{ maxWidth: 380 }}>
        {body}
      </T>
      {action}
    </View>
  );
}
