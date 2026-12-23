import {
  coloredTones,
  contrast,
  deriveDarkSeed,
  formatColor,
  neutralTones,
  onColor,
  parseColor,
  type Oklch,
} from '../../adminforth/modules/palette';

const WHITE = parseColor('#ffffff');
const channels = (color: Oklch) => color.map((v) => Number(v.toFixed(3)));

describe('palette', () => {
  it('converts known colors', () => {
    expect(channels(parseColor('#1a56db')).slice(0, 2)).toEqual([0.505, 0.212]);
    expect(parseColor('#1a56db')[2]).toBeCloseTo(262.9, 1);
    expect(parseColor('#fff')[0]).toBeCloseTo(1, 3);
    expect(parseColor('rgb(130 172 255)')).toEqual(parseColor('#82ACFF'));
    expect(parseColor('rgb(130, 172, 255)')).toEqual(parseColor('#82ACFF'));
    expect(parseColor('white')).toEqual(WHITE);
    expect(channels(parseColor('oklch(0.505 0.212 262.9)'))).toEqual([0.505, 0.212, 262.9]);
    expect(channels(parseColor('hsl(0 100% 50%)'))).toEqual(channels(parseColor('red')));
    expect(formatColor(parseColor('#1a56db'))).toBe('oklch(0.505 0.212 262.9)');
  });

  it.each(['var(--x)', '#12', '#12345z', 'blurple', '', 'rgb(0 0 0 / 0.5)', 'transparent'])('rejects "%s"', (color) => {
    expect(() => parseColor(color)).toThrow(`"${color}" is not an opaque CSS color`);
  });

  it('keeps the seed at step 9', () => {
    for (const theme of ['light', 'dark'] as const) {
      const tones = coloredTones(parseColor('#16537e'), theme);
      expect(tones).toHaveLength(12);
      expect(tones[8]).toEqual(parseColor('#16537e'));
    }
  });

  it('derives the default dark primary from the light one', () => {
    const [l, c, h] = deriveDarkSeed(parseColor('#1a56db'));
    const [l2, c2, h2] = parseColor('#82ACFF');
    expect(Math.abs(l - l2)).toBeLessThan(0.01);
    expect(Math.abs(c - c2)).toBeLessThan(0.01);
    expect(Math.abs(h - h2)).toBeLessThan(1);
  });

  it('does not wash out a muted brand color in the dark theme', () => {
    expect(deriveDarkSeed(parseColor('#16537e'))[1]).toBeCloseTo(parseColor('#16537e')[1], 3);
  });

  it('keeps text readable for any seed', () => {
    for (const hex of ['#FFD700', '#00FF88', '#0000AA', '#E5E5E5', '#000000', '#D92D20']) {
      const light = coloredTones(parseColor(hex), 'light');
      expect(contrast(light[10], WHITE)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(light[10], light[1])).toBeGreaterThanOrEqual(4.5);
      const dark = coloredTones(deriveDarkSeed(parseColor(hex)), 'dark');
      expect(contrast(dark[10], dark[1])).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('gives finite tones for grays', () => {
    for (const hex of ['#000000', '#E5E5E5', '#ffffff']) {
      const tones = [...coloredTones(parseColor(hex), 'light'), ...neutralTones(parseColor(hex), 'dark')];
      expect(tones.flat().every(Number.isFinite)).toBe(true);
    }
  });

  it('keeps dark surfaces as gray as the original ones', () => {
    const tones = neutralTones(parseColor('#71717A'), 'dark');
    for (const [step, original] of [[1, '#0D0D0F'], [2, '#151517'], [4, '#1D1D20'], [6, '#3A3A41']] as const) {
      expect(Math.abs(tones[step - 1][1] - parseColor(original)[1])).toBeLessThan(0.002);
    }
  });

  it('orders neutral tones from the page to the text in both themes', () => {
    const lightness = (theme: 'light' | 'dark') => neutralTones(parseColor('#71717A'), theme).map(([l]) => l);
    expect(lightness('light')).toEqual([...lightness('light')].sort((a, b) => b - a));
    expect(lightness('dark')).toEqual([...lightness('dark')].sort((a, b) => a - b));
  });

  it('picks the text color of a fill', () => {
    expect(onColor(parseColor('#FFD700'))).toBe('black');
    expect(onColor(parseColor('#82ACFF'))).toBe('black');
    expect(onColor(parseColor('#E5484D'))).toBe('white');
    expect(onColor(parseColor('#1a56db'))).toBe('white');
  });
});
