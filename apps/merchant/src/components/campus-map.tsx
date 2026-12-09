import { type ComponentRef, useRef, useState } from 'react';
import { type GestureResponderEvent, Pressable, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, Pattern, Rect, Text as SvgText } from 'react-native-svg';
import type { CampusEdge, CampusNode } from '@remote-bites/contracts';
import { fonts, useTheme } from '@remote-bites/ui';

export interface MapMarker {
  nodeId: string;
  label: string;
}

const PAD = 22;

/**
 * The campus as the ETA engine sees it: places and walkable paths on a
 * 1000×1000 schematic. Tap a place to select it, tap empty ground to drop a
 * new point. Hit-testing is done here so it behaves the same on web and native.
 */
export function CampusMap({
  nodes,
  edges,
  selected,
  onSelect,
  onPressGround,
  draft,
  badges = [],
  highlightEdgesOf,
  aspect = 0.78,
  foodIds,
}: {
  nodes: CampusNode[];
  edges: CampusEdge[];
  selected?: string | null;
  onSelect?: (id: string) => void;
  onPressGround?: (p: { x: number; y: number }) => void;
  draft?: { x: number; y: number } | null;
  badges?: MapMarker[];
  highlightEdgesOf?: string | null;
  aspect?: number;
  /** Places that have a counter, drawn in the accent powder. */
  foodIds?: Set<string>;
}) {
  const { c } = useTheme();
  const ref = useRef<ComponentRef<typeof View>>(null);
  const [w, setW] = useState(0);
  const h = w * aspect;
  const sx = (x: number) => PAD + (x / 1000) * (w - PAD * 2);
  const sy = (y: number) => PAD + (y / 1000) * (h - PAD * 2);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const labelW = (n: CampusNode) => Math.max(48, n.label.length * 6.4 + 18);

  const press = (e: GestureResponderEvent) => {
    const { pageX, pageY } = e.nativeEvent;
    ref.current?.measureInWindow((ox: number, oy: number) => {
      const px = pageX - ox;
      const py = pageY - oy;
      // A place's label is its hit area, plus a little slop for thumbs.
      const hit = nodes.find((n) => Math.abs(px - sx(n.x)) <= labelW(n) / 2 + 6 && Math.abs(py - sy(n.y)) <= 20);
      if (hit) return onSelect?.(hit.id);
      if (!onPressGround) return;
      const x = Math.round(((px - PAD) / (w - PAD * 2)) * 1000);
      const y = Math.round(((py - PAD) / (h - PAD * 2)) * 1000);
      if (x >= 0 && x <= 1000 && y >= 0 && y <= 1000) onPressGround({ x, y });
    });
  };

  return (
    <View
      ref={ref}
      onLayout={(e) => setW(e.nativeEvent.layout.width)}
      style={{ width: '100%', borderRadius: 26, overflow: 'hidden', backgroundColor: c.surface, borderWidth: 1, borderColor: c.line }}
    >
      {w > 0 ? (
        <Pressable onPress={press} accessibilityLabel="Campus map" style={{ width: w, height: h }}>
          <Svg width={w} height={h} pointerEvents="none">
            <Defs>
              <Pattern id="grid" width={28} height={28} patternUnits="userSpaceOnUse">
                <Circle cx={1} cy={1} r={1} fill={c.lineStrong} />
              </Pattern>
            </Defs>
            <Rect x={0} y={0} width={w} height={h} fill="url(#grid)" />
            {edges.map((e, i) => {
              const a = byId.get(e.from);
              const b = byId.get(e.to);
              if (!a || !b) return null;
              const hot = highlightEdgesOf && (e.from === highlightEdgesOf || e.to === highlightEdgesOf);
              const mx = (sx(a.x) + sx(b.x)) / 2;
              const my = (sy(a.y) + sy(b.y)) / 2;
              return (
                <G key={i}>
                  <Line x1={sx(a.x)} y1={sy(a.y)} x2={sx(b.x)} y2={sy(b.y)} stroke={hot ? c.accent : c.lineStrong} strokeWidth={hot ? 5 : 6} strokeLinecap="round" />
                  {hot ? (
                    <>
                      <Rect x={mx - 22} y={my - 10} width={44} height={20} rx={10} fill={c.accent} />
                      <SvgText x={mx} y={my + 4} fontSize={10.5} fontFamily={fonts.bodySemi} fill={c.onAccent} textAnchor="middle">
                        {`${Math.round((e.walkSeconds / 60) * 10) / 10} min`}
                      </SvgText>
                    </>
                  ) : null}
                </G>
              );
            })}
            {draft ? (
              <G>
                <Circle cx={sx(draft.x)} cy={sy(draft.y)} r={18} fill={c.accentSoft} />
                <Circle cx={sx(draft.x)} cy={sy(draft.y)} r={8} fill={c.accent} stroke={c.bg} strokeWidth={2} />
              </G>
            ) : null}
            {nodes.map((n) => {
              const on = n.id === selected;
              const food = foodIds ? foodIds.has(n.id) : n.kind === 'food';
              const lw = labelW(n);
              if (n.kind === 'landmark' && !on) {
                return (
                  <G key={n.id}>
                    <Circle cx={sx(n.x)} cy={sy(n.y)} r={9} fill={c.surface2} stroke={c.lineStrong} />
                    <SvgText x={sx(n.x)} y={sy(n.y) + 24} fontSize={10} fontFamily={fonts.bodyMedium} fill={c.textMuted} textAnchor="middle">
                      {n.label}
                    </SvgText>
                  </G>
                );
              }
              return (
                <G key={n.id}>
                  {on ? <Rect x={sx(n.x) - lw / 2 - 5} y={sy(n.y) - 18} width={lw + 10} height={36} rx={14} fill="none" stroke={c.accent} strokeWidth={2} /> : null}
                  <Rect x={sx(n.x) - lw / 2} y={sy(n.y) - 13} width={lw} height={26} rx={10} fill={on ? c.accent : food ? c.powder : c.surface2} stroke={on ? c.accent : c.lineStrong} />
                  <SvgText x={sx(n.x)} y={sy(n.y) + 4} fontSize={10.5} fontFamily={fonts.bodySemi} fill={on || food ? '#0A0B10' : c.text} textAnchor="middle">
                    {n.label}
                  </SvgText>
                </G>
              );
            })}
            {badges.map((b, i) => {
              const n = byId.get(b.nodeId);
              if (!n) return null;
              const bw = b.label.length * 7.6 + 18;
              const x = sx(n.x);
              const y = sy(n.y) - 30;
              return (
                <G key={b.nodeId}>
                  <Rect x={x - bw / 2} y={y - 10} width={bw} height={20} rx={10} fill={i === 0 ? c.accent : c.raised} stroke={i === 0 ? c.accent : c.accentLine} />
                  <SvgText x={x} y={y + 4} fontSize={10} fontFamily={fonts.wide} fill={i === 0 ? c.onAccent : c.accentText} textAnchor="middle">
                    {b.label}
                  </SvgText>
                </G>
              );
            })}
          </Svg>
        </Pressable>
      ) : (
        <View style={{ height: 300 }} />
      )}
    </View>
  );
}
