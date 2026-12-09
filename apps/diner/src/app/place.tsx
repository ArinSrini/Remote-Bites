import { router } from 'expo-router';
import { useWindowDimensions, View } from 'react-native';
import Svg, { Circle, G, Line, Rect, Text as SvgText } from 'react-native-svg';
import { usePrefs, useSession } from '@remote-bites/client';
import { fonts, haptic, Icon, Screen, T, Tap, useTheme } from '@remote-bites/ui';
import { Header } from '@/components/bits';
import { type Campus, originPlaces } from '@/lib/campus';
import { useCampus } from '@/lib/queries';

/** Schematic campus map drawn from the same graph the ETA engine walks. */
function CampusMap({ campus, selected, onPick, width }: { campus: Campus; selected: string | null; onPick: (id: string) => void; width: number }) {
  const { c } = useTheme();
  const h = width * 0.95;
  const sx = (x: number) => 16 + (x / 1000) * (width - 32);
  const sy = (y: number) => 16 + (y / 1000) * (h - 32);
  const byId = new Map(campus.nodes.map((n) => [n.id, n]));
  return (
    <View style={{ borderRadius: 24, overflow: 'hidden', backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }}>
      <Svg width={width} height={h}>
        {campus.edges.map((e, i) => {
          const a = byId.get(e.from);
          const b = byId.get(e.to);
          if (!a || !b) return null;
          return <Line key={i} x1={sx(a.x)} y1={sy(a.y)} x2={sx(b.x)} y2={sy(b.y)} stroke={c.lineStrong} strokeWidth={6} strokeLinecap="round" />;
        })}
        {campus.nodes.map((n) => {
          const on = n.id === selected;
          const food = n.kind === 'food';
          const w = Math.max(46, n.label.length * 6.6 + 16);
          return (
            <G key={n.id}>
              {n.kind === 'landmark' ? (
                <Circle cx={sx(n.x)} cy={sy(n.y)} r={8} fill={c.surface2} stroke={c.lineStrong} />
              ) : (
                <Rect
                  x={sx(n.x) - w / 2}
                  y={sy(n.y) - 13}
                  width={w}
                  height={26}
                  rx={9}
                  fill={on ? c.accent : food ? c.powder : c.surface2}
                  stroke={on ? c.accent : c.lineStrong}
                  onPress={food ? undefined : () => onPick(n.id)}
                />
              )}
              {n.kind !== 'landmark' ? (
                <SvgText x={sx(n.x)} y={sy(n.y) + 4} fontSize={10.5} fontFamily={fonts.bodySemi} fill={on || food ? '#0A0B10' : c.text} textAnchor="middle" onPress={food ? undefined : () => onPick(n.id)}>
                  {n.label.replace(' · AB1', '')}
                </SvgText>
              ) : null}
            </G>
          );
        })}
      </Svg>
    </View>
  );
}

export default function PlacePicker() {
  const { c } = useTheme();
  const { api, setUser } = useSession();
  const { prefs, set } = usePrefs();
  const campus = useCampus();
  const { width } = useWindowDimensions();

  const pick = (id: string) => {
    haptic.tap();
    set('homeNodeId', id);
    api.request('/auth/me', { method: 'PATCH', body: { homeNodeId: id } }).then((u) => setUser(u as never)).catch(() => undefined);
    router.back();
  };

  return (
    <Screen bottomInset={40}>
      <Header title="Where are you?" />
      <View style={{ gap: 6 }}>
        <T variant="display">Your spot</T>
        <T variant="body" tone="textMuted">
          We time your walk from here, so you leave exactly when your food will be ready.
        </T>
      </View>
      {campus.data ? <CampusMap campus={campus.data} selected={prefs.homeNodeId} onPick={pick} width={Math.min(width - 40, 560)} /> : null}
      <View style={{ gap: 8 }}>
        {originPlaces(campus.data).map((n) => {
          const on = n.id === prefs.homeNodeId;
          return (
            <Tap
              key={n.id}
              onPress={() => pick(n.id)}
              accessibilityState={{ selected: on }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: on ? c.accentSoft : c.surface, borderWidth: 1, borderColor: on ? c.accent : c.line }}
            >
              <Icon name={n.kind === 'hostel' ? 'home' : n.kind === 'gate' ? 'map' : 'pin'} size={20} color={on ? c.accentText : c.textMuted} />
              <T variant="bodyStrong" style={{ flex: 1 }}>
                {n.label}
              </T>
              {on ? <Icon name="check" size={20} color={c.accentText} strokeWidth={2.4} /> : null}
            </Tap>
          );
        })}
      </View>
    </Screen>
  );
}
