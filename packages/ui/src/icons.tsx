import Svg, { Circle, Path } from 'react-native-svg';
import { useTheme } from './theme';

/** One stroke-icon set, drawn on a 24px grid with round caps, so every icon has the same weight. */
const P: Record<string, string[]> = {
  home: ['M4.5 10.5 12 4.5l7.5 6V19a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 19z', 'M10 20.5v-4.5a2 2 0 0 1 4 0v4.5'],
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
  menu: ['M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z', 'M9 9h6', 'M9 13h6', 'M5 17a3 3 0 0 1 3-3h11'],
  store: ['M4 10l1.5-5h13L20 10', 'M4 10a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0', 'M5 11v9h14v-9', 'M10 20v-5h4v5'],
  chart: ['M5 20V11', 'M10 20V5', 'M15 20v-7', 'M20 20V9', 'M3 20h18'],
  edit: ['M4 20h4l11-11-4-4L4 16z', 'M13.5 6.5l4 4'],
  trash: ['M5 7h14', 'M10 7V4h4v3', 'M7 7l1 13h8l1-13', 'M10 11v6', 'M14 11v6'],
  image: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M15.5 9.5v.01'],
  history: ['M4 12a8 8 0 1 0 2.3-5.7', 'M4 4v4h4', 'M12 8v4l3 2'],
  up: ['M6 15l6-6 6 6'],
  eye: ['M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z', 'M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z'],
  eyeOff: ['M3 3l18 18', 'M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.8', 'M6.6 6.6C3.7 8.4 2 12 2 12s3.6 7 10 7c1.8 0 3.4-.5 4.7-1.3'],
  calendar: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v5', 'M16 3v5'],
  clock: ['M12 7v5l3 2', 'M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
  layers: ['M12 4l9 5-9 5-9-5z', 'M3 14l9 5 9-5'],
  team: ['M3 19c1-3 3.3-4.5 6-4.5s5 1.5 6 4.5', 'M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11z', 'M16 5a3 3 0 0 1 0 6', 'M18 14.6c1.5.6 2.5 2 3 4.4'],
  key: ['M14.5 9.5a4.5 4.5 0 1 1-1.3-3.2', 'M13 11l8 8', 'M18 16l2-2', 'M16 14l2-2'],
  target: ['M12 3.5a8.5 8.5 0 1 1 0 17 8.5 8.5 0 0 1 0-17z', 'M12 8a4 4 0 1 1 0 8 4 4 0 0 1 0-8z', 'M12 11.6v.8'],
};

export type IconName = keyof typeof P;

export function Icon({ name, size = 22, color, strokeWidth = 1.8, fill = 'none' }: { name: IconName; size?: number; color?: string; strokeWidth?: number; fill?: string }) {
  const { c } = useTheme();
  const stroke = color ?? c.text;
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke={stroke} strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round">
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
