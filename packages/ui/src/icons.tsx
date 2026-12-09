import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme } from './theme';

/** One stroke-icon set, drawn on a 24px grid with round caps, so every icon has the same weight. */
const P: Record<string, string[]> = {
  home: ['M4 11h16a8 8 0 0 1-16 0z', 'M8 7c0-2 2-2 2-4', 'M13 7c0-2 2-2 2-4'],
  food: ['M4 11h16a8 8 0 0 1-16 0z'],
  snack: ['M12 3l8 16H4z'],
  bolt: ['M13 2L4 14h7l-1 8 9-12h-7z'],
  mart: ['M5 8h14l-1 12H6z', 'M9 8V6a3 3 0 0 1 6 0v2'],
  print: ['M7 9V3h10v6', 'M6 17H4v-8h16v8h-2', 'M7 14h10v7H7z'],
  orders: ['M12 8v4l3 2'],
  search: ['M20 20l-4-4'],
  back: ['M15 6l-6 6 6 6'],
  chevron: ['M9 6l6 6-6 6'],
  down: ['M6 9l6 6 6-6'],
  heart: ['M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z'],
  walk: ['M9 20l2-6 3 3v5', 'M7 12l3-4 4 1 2 3'],
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  check: ['M5 12.5l4.5 4.5L19 7'],
  bell: ['M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z', 'M10 21h4'],
  moon: ['M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z'],
  sun: ['M12 2v2', 'M12 20v2', 'M4.9 4.9l1.4 1.4', 'M17.7 17.7l1.4 1.4', 'M2 12h2', 'M20 12h2', 'M4.9 19.1l1.4-1.4', 'M17.7 6.3l1.4-1.4'],
  phone: ['M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1z', 'M11 18h2'],
  logout: ['M15 4h4v16h-4', 'M10 8l-4 4 4 4', 'M6 12h10'],
  help: ['M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14', 'M12 17.5v.5'],
  info: ['M12 11v6', 'M12 7.5v.5'],
  qr: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h2v2h-2z', 'M18 18h2v2h-2z', 'M14 18h2'],
  scan: ['M4 8V5a1 1 0 0 1 1-1h3', 'M16 4h3a1 1 0 0 1 1 1v3', 'M20 16v3a1 1 0 0 1-1 1h-3', 'M8 20H5a1 1 0 0 1-1-1v-3', 'M4 12h16'],
  pin: ['M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z'],
  receipt: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6', 'M9 12h6'],
  upload: ['M12 16V4', 'M7 9l5-5 5 5', 'M4 16v4h16v-4'],
  file: ['M7 3h7l5 5v13H7z', 'M14 3v5h5'],
  pause: ['M9 6v12', 'M15 6v12'],
  refresh: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 5v6h-6'],
  flame: ['M12 21c-4 0-6-2.7-6-6 0-4 3-6 4-9 1 2 2 3 3 3 0-2 1-4 2-5 1 3 3 5 3 10 0 4-2.5 7-6 7z'],
  user: ['M4 20c1.5-3.5 4.5-5 8-5s6.5 1.5 8 5'],
  mail: ['M4 6h16v12H4z', 'M4 7l8 6 8-6'],
  leaf: ['M5 19c0-8 5-13 14-14-1 9-6 14-14 14z', 'M5 19l7-7'],
  ticket: ['M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z', 'M14 7v10'],
  map: ['M9 4L3 6v14l6-2 6 2 6-2V4l-6 2z', 'M9 4v14', 'M15 6v14'],
  shield: ['M12 3l7 3v5c0 5-3 8.5-7 10-4-1.5-7-5-7-10V6z'],
  sparkle: [],
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 22, color, strokeWidth = 1.8 }: { name: IconName; size?: number; color?: string; strokeWidth?: number }) {
  const { c } = useTheme();
  const stroke = color ?? c.text;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
      {name === 'orders' || name === 'help' || name === 'info' ? <Circle cx={12} cy={12} r={8.5} /> : null}
      {name === 'search' ? <Circle cx={11} cy={11} r={7} /> : null}
      {name === 'user' ? <Circle cx={12} cy={8} r={4} /> : null}
      {name === 'pin' ? <Circle cx={12} cy={10} r={2.2} /> : null}
      {name === 'walk' ? <Circle cx={13} cy={4} r={2} /> : null}
      {name === 'sun' ? <Circle cx={12} cy={12} r={4} /> : null}
      {name === 'sparkle' ? <Spark4 color={stroke} /> : null}
      {(P[name] ?? []).map((d, i) => (
        <Path key={i} d={d} />
      ))}
    </Svg>
  );
}

function Spark4({ color }: { color: string }) {
  return <Path d="M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4z" fill={color} stroke="none" />;
}

/** The cobalt four-point spark from the logo. */
export function SparkMark({ size = 14, color }: { size?: number; color?: string }) {
  const { c } = useTheme();
  return (
    <Svg width={size} height={size} viewBox="-8 -8 16 16">
      <Path d="M0,-8 L2.4,-2.4 L8,0 L2.4,2.4 L0,8 L-2.4,2.4 L-8,0 L-2.4,-2.4 Z" fill={color ?? c.spark} />
    </Svg>
  );
}
