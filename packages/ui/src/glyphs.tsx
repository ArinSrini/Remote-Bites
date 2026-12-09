import type { ReactElement } from 'react';
import Svg, { Circle, G, Path } from 'react-native-svg';
import { useTheme } from './theme';

/**
 * The Remote Bites icon family for categories and tabs.
 *
 * Drawn on a 24 grid in the logo's retro print style: a crisp outline over a
 * solid shape that's knocked a little down and right, like the drop shadow on
 * the wordmark. The shape turns yellow when the icon is active.
 */
export type TabIconName = 'home' | 'meals' | 'snacks' | 'readyNow' | 'mart' | 'prints' | 'orders';

const OFFSET = 1.4;

interface Parts {
  /** Filled shape(s), drawn offset behind the outline. */
  fill: string[];
  /** Outline and details. */
  line: (ink: string, accent: string) => ReactElement;
}

const GLYPHS: Record<TabIconName, Parts> = {
  home: {
    fill: ['M4.5 10.5 12 4.5l7.5 6V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19z'],
    line: () => (
      <>
        <Path d="M4.5 10.5 12 4.5l7.5 6V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19z" />
        <Path d="M10 20.5v-4.5a2 2 0 0 1 4 0v4.5" />
      </>
    ),
  },
  // A bowl of rice with steam: meals, cooked to order.
  meals: {
    fill: ['M3.5 12h17c0 4.7-3.8 8.2-8.5 8.2S3.5 16.7 3.5 12z'],
    line: () => (
      <>
        <Path d="M3.5 12h17c0 4.7-3.8 8.2-8.5 8.2S3.5 16.7 3.5 12z" />
        <Path d="M6.6 12c.7-2.3 2.9-3.9 5.4-3.9s4.7 1.6 5.4 3.9" />
        <Path d="M9.6 6.2c-.7-.8-.7-1.8 0-2.6" />
        <Path d="M14.4 6.2c-.7-.8-.7-1.8 0-2.6" />
      </>
    ),
  },
  // A samosa, crimped down one side.
  snacks: {
    fill: ['M12 4.2c.5 0 .9.3 1.2.7l6.9 12.2c.5.9-.1 2-1.2 2H5.1c-1.1 0-1.7-1.1-1.2-2l6.9-12.2c.3-.4.7-.7 1.2-.7z'],
    line: () => (
      <>
        <Path d="M12 4.2c.5 0 .9.3 1.2.7l6.9 12.2c.5.9-.1 2-1.2 2H5.1c-1.1 0-1.7-1.1-1.2-2l6.9-12.2c.3-.4.7-.7 1.2-.7z" />
        <Path d="M12 4.6 10.6 19" />
        <Path d="M14.4 9.1l1.3-.4" />
        <Path d="M16 12l1.3-.4" />
        <Path d="M17.6 14.9l1.3-.4" />
      </>
    ),
  },
  // A takeaway cup with a bolt: ready now, grab and go.
  readyNow: {
    fill: ['M6.8 8.5h10.4l-1.1 10.6a1.6 1.6 0 0 1-1.6 1.4H9.5a1.6 1.6 0 0 1-1.6-1.4z'],
    line: () => (
      <>
        <Path d="M6.8 8.5h10.4l-1.1 10.6a1.6 1.6 0 0 1-1.6 1.4H9.5a1.6 1.6 0 0 1-1.6-1.4z" />
        <Path d="M5.6 8.5h12.8" />
        <Path d="M7.6 8.5l.7-2.3c.2-.6.7-1 1.3-1h4.8c.6 0 1.1.4 1.3 1l.7 2.3" />
        <Path d="M12.9 10.8l-2.3 3.5h3l-2.3 3.5" />
      </>
    ),
  },
  // A shopping bag carrying the brand spark.
  mart: {
    fill: ['M5.2 8.5h13.6l-.9 10.4a1.8 1.8 0 0 1-1.8 1.6H7.9a1.8 1.8 0 0 1-1.8-1.6z'],
    line: (ink) => (
      <>
        <Path d="M5.2 8.5h13.6l-.9 10.4a1.8 1.8 0 0 1-1.8 1.6H7.9a1.8 1.8 0 0 1-1.8-1.6z" />
        <Path d="M9 8.5V7a3 3 0 0 1 6 0v1.5" />
        <Path d="M12 11.4l.8 1.8 1.8.8-1.8.8-.8 1.8-.8-1.8-1.8-.8 1.8-.8z" fill={ink} strokeWidth={0.6} />
      </>
    ),
  },
  // A printer with a page coming out.
  prints: {
    fill: ['M6 8h12a2 2 0 0 1 2 2v5.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 15.5V10a2 2 0 0 1 2-2z'],
    line: () => (
      <>
        <Path d="M7.5 8V4.8c0-.4.4-.8.8-.8h7.4c.4 0 .8.4.8.8V8" />
        <Path d="M7.5 17H5.5A1.5 1.5 0 0 1 4 15.5V10a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5.5a1.5 1.5 0 0 1-1.5 1.5h-2" />
        <Path d="M7.5 13.5h9v6.2c0 .4-.4.8-.8.8H8.3c-.4 0-.8-.4-.8-.8z" />
        <Path d="M9.6 16.3h4.8" />
        <Path d="M9.6 18.3h3" />
        <Path d="M16.6 10.6h.01" strokeWidth={2.4} />
      </>
    ),
  },
  // A little planet in its orbit: your live orders.
  orders: {
    fill: ['M12 7a5 5 0 1 1 0 10 5 5 0 0 1 0-10z'],
    line: (_ink, accent) => (
      <>
        <G transform="rotate(-20 12 12)">
          <Path d="M2.6 12a9.4 3.3 0 0 1 18.8 0" />
        </G>
        <Circle cx={12} cy={12} r={5} />
        <G transform="rotate(-20 12 12)">
          <Path d="M21.4 12a9.4 3.3 0 0 1-18.8 0" />
        </G>
        <Circle cx={19.4} cy={6.6} r={1.25} fill={accent} stroke="none" />
      </>
    ),
  },
};

export function TabIcon({ name, size = 24, active = false, color }: { name: TabIconName; size?: number; active?: boolean; color?: string }) {
  const { c } = useTheme();
  const ink = color ?? (active ? c.text : c.textMuted);
  const fill = active ? c.accent : c.scheme === 'night' ? 'rgba(220,228,244,0.14)' : 'rgba(10,11,16,0.10)';
  const g = GLYPHS[name];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <G transform={`translate(${OFFSET} ${OFFSET})`}>
        {g.fill.map((d, i) => (
          <Path key={i} d={d} fill={fill} />
        ))}
      </G>
      <G fill="none" stroke={ink} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
        {g.line(ink, c.spark)}
      </G>
    </Svg>
  );
}
