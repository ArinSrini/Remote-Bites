/* eslint-disable @typescript-eslint/no-require-imports */
import { Image, type ImageStyle } from 'expo-image';
import type { ReactElement } from 'react';
import { Text, View, type StyleProp } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import type { Brand, FoodType } from '@remote-bites/contracts';
import { fonts, useTheme } from './theme';

// ── Remote media ────────────────────────────────────────────────────────────

let mediaBase = '';
/** Apps call this once with the API origin so relative /media/... paths load. */
export function setMediaBase(base: string) {
  mediaBase = base.replace(/\/$/, '');
}
export const mediaSrc = (url: string) => (/^(https?:|data:|blob:|file:)/.test(url) ? url : `${mediaBase}${url}`);

// ── Brands ──────────────────────────────────────────────────────────────────

const brandRegistry = new Map<string, { name: string; wordmarkUrl: string | null }>();
/** Brands an admin added after the app shipped: names and uploaded wordmarks. */
export function registerBrands(list: { slug: string; name: string; wordmarkUrl: string | null }[]) {
  for (const b of list) brandRegistry.set(b.slug, { name: b.name, wordmarkUrl: b.wordmarkUrl });
}
export const brandName = (slug: string) =>
  brandRegistry.get(slug)?.name ?? ({ mega: 'Mega Bites', small: 'Small Bites', insta: 'Insta Bites', mart: 'V-Mart', prints: 'Remote Prints' } as Record<string, string>)[slug] ?? slug;

/** Proprietary wordmarks, in a light and a dark ink. Aspect ratios are fixed by the artwork. */
const WORDMARKS = {
  mega: { night: require('../assets/brand/wm-mega-dark.png'), day: require('../assets/brand/wm-mega.png'), ratio: 9.57 },
  small: { night: require('../assets/brand/wm-small-dark.png'), day: require('../assets/brand/wm-small.png'), ratio: 9.28 },
  insta: { night: require('../assets/brand/wm-insta-dark.png'), day: require('../assets/brand/wm-insta.png'), ratio: 9.57 },
  prints: { night: require('../assets/brand/wm-prints-dark.png'), day: require('../assets/brand/wm-prints.png'), ratio: 6.38 },
} as const;

export function Wordmark({ brand, height = 22 }: { brand: Brand; height?: number }) {
  const { scheme, c } = useTheme();
  if (brand === 'mart') return null;
  const w = WORDMARKS[brand as keyof typeof WORDMARKS];
  if (w) return <Image source={w[scheme]} style={{ height, width: height * w.ratio }} contentFit="contain" accessibilityLabel={brandName(brand)} />;
  const custom = brandRegistry.get(brand);
  if (custom?.wordmarkUrl) {
    return <Image source={{ uri: mediaSrc(custom.wordmarkUrl) }} style={{ height, width: height * 7 }} contentFit="contain" contentPosition="left" accessibilityLabel={custom.name} />;
  }
  // A brand without artwork yet: set its name in the wordmark face so it still feels designed.
  return (
    <Text
      numberOfLines={1}
      accessibilityLabel={brandName(brand)}
      style={{ fontFamily: fonts.wideBlack, fontSize: height * 0.82, lineHeight: height, color: c.display, letterSpacing: -0.4, textTransform: 'lowercase' }}
    >
      {brandName(brand)}
    </Text>
  );
}

const LOGO = {
  night: require('../assets/brand/logo-remote-dark.png'),
  day: require('../assets/brand/logo-remote.png'),
};

export function Logo({ height = 44 }: { height?: number }) {
  const { scheme } = useTheme();
  return <Image source={LOGO[scheme]} style={{ height, width: height * 2.76 }} contentFit="contain" accessibilityLabel="Remote Bites" />;
}

export function Badge({ height = 120 }: { height?: number }) {
  const { scheme } = useTheme();
  const src = scheme === 'night' ? require('../assets/brand/logo-badge-dark.png') : require('../assets/brand/logo-badge.png');
  return <Image source={src} style={{ height, width: height * 1.4 }} contentFit="contain" accessibilityLabel="Remote Bites" />;
}

export const MONOGRAM = require('../assets/brand/logo-r.png');

export function Monogram({ size = 28 }: { size?: number }) {
  return <Image source={MONOGRAM} style={{ height: size, width: size * 1.05 }} contentFit="contain" accessibilityLabel="Remote Bites" />;
}

/** Transparent food cut-outs from the original Figma file. */
const FOOD: Record<string, number> = {
  samosa: require('../assets/food/food-samosa.webp'),
  dosa: require('../assets/food/food-dosa.webp'),
  burger: require('../assets/food/food-burger.webp'),
  pizza: require('../assets/food/food-pizza.webp'),
  coffee: require('../assets/food/food-coffee.webp'),
  sandwich: require('../assets/food/food-sandwich.webp'),
  juice: require('../assets/food/food-juice.webp'),
  shake: require('../assets/food/food-shake.webp'),
  wrap: require('../assets/food/food-wrap.webp'),
  rice: require('../assets/food/food-rice.webp'),
  cake: require('../assets/food/food-cake.webp'),
  // V-Mart packshots: openly licensed photos, backgrounds removed. Sources in assets/food/CREDITS.md.
  'mart:notebook': require('../assets/food/mart-notebook.webp'),
  'mart:pen': require('../assets/food/mart-pen.webp'),
  'mart:noodles': require('../assets/food/mart-noodles.webp'),
  'mart:water': require('../assets/food/mart-water.webp'),
  'mart:toothpaste': require('../assets/food/mart-toothpaste.webp'),
  'mart:detergent': require('../assets/food/mart-detergent.webp'),
};

export function hasFoodImage(key: string): boolean {
  return key in FOOD;
}

/**
 * A dish picture. Uploaded photos win over bundled artwork. Cut-outs float like
 * the bundled food; photos the model couldn't cut out sit on a rounded card.
 */
export function FoodImage({
  imageKey,
  imageUrl,
  cutout = true,
  size,
  style,
}: {
  imageKey: string;
  imageUrl?: string | null;
  cutout?: boolean;
  size: number;
  style?: StyleProp<ImageStyle>;
}) {
  if (imageUrl) {
    return (
      <Image
        source={{ uri: mediaSrc(imageUrl) }}
        style={[{ width: size, height: size }, !cutout && { borderRadius: size * 0.2 }, style]}
        contentFit={cutout ? 'contain' : 'cover'}
        transition={180}
        cachePolicy="memory-disk"
      />
    );
  }
  // Bundled photo first; packaged goods without one fall back to a drawn glyph.
  if (imageKey.startsWith('mart:') && !FOOD[imageKey]) return <MartGlyph kind={imageKey.slice(5)} size={size * 0.7} />;
  if (imageKey === 'print') return <MartGlyph kind="print" size={size} />;
  const src = FOOD[imageKey];
  if (!src) return null;
  return <Image source={src} style={[{ width: size, height: size }, style]} contentFit="contain" transition={180} />;
}

/** Packaged goods have no photos; they get a crisp drawn glyph in brand colours instead. */
export function MartGlyph({ kind, size }: { kind: string; size: number }) {
  const { c } = useTheme();
  const ink = c.scheme === 'night' ? '#DCE4F4' : '#0B2A6B';
  const fill = c.accent;
  const glyphs: Record<string, ReactElement> = {
    notebook: (
      <>
        <Rect x={16} y={10} width={32} height={44} rx={4} fill={fill} stroke={ink} strokeWidth={2.5} />
        <Path d="M22 10v44M28 22h14M28 30h14M28 38h10" stroke={ink} strokeWidth={2.5} strokeLinecap="round" />
      </>
    ),
    pen: (
      <>
        <Path d="M20 48l22-30 6 4-22 30-8 3z" fill={fill} stroke={ink} strokeWidth={2.5} strokeLinejoin="round" />
        <Path d="M38 23l6 4" stroke={ink} strokeWidth={2.5} />
      </>
    ),
    noodles: (
      <>
        <Path d="M12 30h40a20 20 0 0 1-40 0z" fill={fill} stroke={ink} strokeWidth={2.5} />
        <Path d="M22 30c0-6 4-6 4-12M30 30c0-6 4-6 4-12M38 30c0-6 4-6 4-12" stroke={ink} strokeWidth={2.5} strokeLinecap="round" fill="none" />
      </>
    ),
    water: (
      <>
        <Path d="M26 8h12v6l4 6v34a3 3 0 0 1-3 3H25a3 3 0 0 1-3-3V20l4-6z" fill={c.powder} stroke={ink} strokeWidth={2.5} strokeLinejoin="round" />
        <Path d="M22 34h20v10H22z" fill={fill} stroke={ink} strokeWidth={2.5} />
      </>
    ),
    toothpaste: (
      <>
        <Path d="M10 26h34l8 6-8 6H10z" fill={fill} stroke={ink} strokeWidth={2.5} strokeLinejoin="round" />
        <Path d="M52 30h4v4h-4" stroke={ink} strokeWidth={2.5} fill="none" />
      </>
    ),
    detergent: (
      <>
        <Rect x={18} y={14} width={28} height={38} rx={5} fill={fill} stroke={ink} strokeWidth={2.5} />
        <Path d="M24 26c4-4 12-4 16 0M24 34c4 4 12 4 16 0" stroke={ink} strokeWidth={2.5} strokeLinecap="round" fill="none" />
      </>
    ),
    print: (
      <>
        <Path d="M20 26V12h24v14" fill={c.powder} stroke={ink} strokeWidth={2.5} strokeLinejoin="round" />
        <Rect x={12} y={26} width={40} height={18} rx={4} fill={fill} stroke={ink} strokeWidth={2.5} />
        <Path d="M20 38h24v14H20z" fill="#FFFFFF" stroke={ink} strokeWidth={2.5} strokeLinejoin="round" />
      </>
    ),
  };
  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      {glyphs[kind] ?? glyphs.notebook}
    </Svg>
  );
}

const FOOD_TYPE = {
  veg: { color: '#2E9E5B', label: 'Vegetarian' },
  egg: { color: '#D99A1E', label: 'Contains egg' },
  non_veg: { color: '#A8432B', label: 'Non-vegetarian' },
} as const;

/** The square food-type mark Indian menus use: dot for veg, triangle for non-veg, egg for egg. */
export function FoodTypeMark({ type, size = 14 }: { type: FoodType; size?: number }) {
  const t = FOOD_TYPE[type];
  return (
    <View accessibilityLabel={t.label} style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 14 14">
        <Rect x={0.75} y={0.75} width={12.5} height={12.5} rx={2.5} fill="none" stroke={t.color} strokeWidth={1.5} />
        {type === 'veg' && <Circle cx={7} cy={7} r={3.2} fill={t.color} />}
        {type === 'non_veg' && <Path d="M7 3.4l3.6 6.4H3.4z" fill={t.color} />}
        {type === 'egg' && <Path d="M7 3.2c1.9 0 3.2 2.5 3.2 4.3 0 1.9-1.4 3.2-3.2 3.2S3.8 9.4 3.8 7.5C3.8 5.7 5.1 3.2 7 3.2z" fill={t.color} />}
      </Svg>
    </View>
  );
}
