import { clampChroma, converter, wcagContrast } from 'culori';

// Tones of the palette. The math is in OKLCH, where equal lightness looks equally light for every hue.

export type Oklch = [lightness: number, chroma: number, hue: number];
export type Theme = 'light' | 'dark';

const WHITE: Oklch = [1, 0, 0];

const NEUTRAL_LIGHTNESS: Record<Theme, number[]> = {
  light: [1, .985, .967, .944, .92, .871, .712, .524, .442, .37, .312, .21],
  dark: [.16, .197, .21, .232, .274, .351, .442, .531, .712, .871, .967, 1],
};

// steps 1-8 of a colored scale: soft backgrounds, then borders. Step 9 is the seed, 10-12 are computed from it
const COLOR_LIGHTNESS: Record<Theme, number[]> = {
  light: [.99, .978, .957, .935, .915, .895, .83, .75],
  dark: [.19, .237, .27, .3, .33, .37, .43, .52],
};
const COLOR_CHROMA_FACTOR: Record<Theme, number[]> = {
  light: [.06, .12, .2, .28, .36, .45, .6, .8],
  dark: [.15, .24, .32, .38, .44, .5, .6, .75],
};

const HOVER_LIGHTNESS_SHIFT = .06;
// text of any hue is readable on a surface and on a soft background up to this lightness in light and from this one in dark
const LIGHT_TEXT_MAX_LIGHTNESS = .52;
const DARK_TEXT_MIN_LIGHTNESS = .75;
// a saturated color lifted to that lightness turns neon, #1a56db with this limit gives #82ACFF
const DARK_TEXT_MAX_CHROMA = .13;

const WHITE_TEXT_MIN_CONTRAST = 3;

const toOklch = converter('oklch');
const toCulori = ([l, c, h]: Oklch) => ({ mode: 'oklch' as const, l, c, h });

export function parseColor(color: string): Oklch {
  const parsed = toOklch(color);
  if (!parsed || (parsed.alpha ?? 1) < 1) {
    throw new Error(`"${color}" is not an opaque CSS color`);
  }
  return [parsed.l, parsed.c, parsed.h ?? 0]; // grays have no hue
}

// browsers clip a color outside sRGB in their own ways and may shift the hue, so it loses chroma here instead
function fitSrgb(color: Oklch): Oklch {
  const { l, c, h } = toOklch(clampChroma(toCulori(color), 'oklch'));
  return [l, c, h ?? 0];
}

export function formatColor([lightness, chroma, hue]: Oklch): string {
  return `oklch(${Number(lightness.toFixed(3))} ${Number(chroma.toFixed(3))} ${Number(hue.toFixed(1))})`;
}

// WCAG contrast ratio, 1 to 21
export const contrast = (a: Oklch, b: Oklch): number => wcagContrast(toCulori(a), toCulori(b));

export function onColor(fill: Oklch): 'white' | 'black' {
  return contrast(WHITE, fill) >= WHITE_TEXT_MIN_CONTRAST ? 'white' : 'black';
}

// a seed made for a light page is too dark for a near-black one
export function deriveDarkSeed([lightness, chroma, hue]: Oklch): Oklch {
  return lightness >= DARK_TEXT_MIN_LIGHTNESS
    ? [lightness, chroma, hue]
    : fitSrgb([DARK_TEXT_MIN_LIGHTNESS, Math.min(chroma, DARK_TEXT_MAX_CHROMA), hue]);
}

export function coloredTones(seed: Oklch, theme: Theme): Oklch[] {
  const [lightness, chroma, hue] = seed;
  const isLight = theme === 'light';
  return [
    ...COLOR_LIGHTNESS[theme].map((l, i) => fitSrgb([l, chroma * COLOR_CHROMA_FACTOR[theme][i], hue])),
    seed,
    fitSrgb([Math.max(0, lightness - HOVER_LIGHTNESS_SHIFT), chroma, hue]),
    isLight ? fitSrgb([Math.min(lightness, LIGHT_TEXT_MAX_LIGHTNESS), chroma, hue]) : deriveDarkSeed(seed),
    fitSrgb(isLight ? [.32, chroma * .6, hue] : [.93, chroma * .35, hue]),
  ];
}

// the lightness of a gray seed says nothing useful, only its tint counts; the tint fades towards white and,
// faster, towards black, where the same chroma looks stronger
export function neutralTones([, chroma, hue]: Oklch, theme: Theme): Oklch[] {
  return NEUTRAL_LIGHTNESS[theme].map((l) => fitSrgb([l, chroma * 4 * l * (1 - l) * Math.min(1, l / .35), hue]));
}
