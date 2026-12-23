import { contrast, deriveDarkSeed, formatColor, parseColor, type Oklch } from '../../adminforth/modules/palette';
import { StylesGenerator } from '../../adminforth/modules/styleGenerator';

const PRIMARY = '#1a56db';
const colorsOf = (colors: any) => new StylesGenerator({ colors: { primary: PRIMARY, ...colors } }).colors();
const seed = (color: string) => formatColor(parseColor(color));
const THEMES = ['light', 'dark'] as const;

describe('customization.styles.colors', () => {
  it('fills both themes from one seed', () => {
    const { light, dark } = colorsOf({ primary: '#16537e' });
    expect(light['primary-9']).toBe(seed('#16537e'));
    expect(dark['primary-9']).toBe(formatColor(deriveDarkSeed(parseColor('#16537e'))));
  });

  it('uses an explicit dark seed exactly', () => {
    expect(colorsOf({ primary: '#16537e', dark: { primary: '#E5E5E5' } }).dark['primary-9']).toBe(seed('#E5E5E5'));
  });

  it('keeps the dark default when only the light seed is set', () => {
    expect(colorsOf({ light: { danger: '#b400b8' } }).dark['danger-9']).toBe(seed('#E5484D'));
  });

  it.each([undefined, {}, { colors: {} }, { colors: { light: { primary: '#000' }, dark: { primary: '#fff' } } }])('requires primary, %j', (styles) => {
    expect(() => new StylesGenerator(styles as any)).toThrow('customization.styles.colors.primary is required, see');
  });

  it('lets info follow primary until it is set', () => {
    expect(colorsOf({ primary: '#b400b8' }).light['info-9']).toBe(seed('#b400b8'));
    expect(colorsOf({ dark: { primary: '#E5E5E5' } }).dark['info-9']).toBe(seed('#E5E5E5'));
    expect(colorsOf({ primary: '#b400b8', info: '#0284C7' }).light['info-9']).toBe(seed('#0284C7'));
  });

  it('gives 12 tones of every seed in both themes', () => {
    const colors = colorsOf({});
    for (const theme of THEMES) {
      for (const name of ['primary', 'neutral', 'success', 'warning', 'danger', 'info']) {
        expect(Object.keys(colors[theme]).filter((key) => key.match(`^${name}-\\d+$`))).toHaveLength(12);
      }
    }
  });

  it('writes token overrides as they are', () => {
    const { light, dark } = colorsOf({
      light: { sidebar: { main: '#232323', text: 'white' }, button: 'var(--color-ink)', onButton: 'black' },
    });
    expect([light.sidebar, light['sidebar-text'], light.button, light['on-button']])
      .toEqual(['#232323', 'white', 'var(--color-ink)', 'black']);
    expect(dark.sidebar).toBe('var(--color-page)');
  });

  it('paints the main button with primary', () => {
    const { light } = colorsOf({ primary: '#b400b8' });
    expect([light.button, light['button-hover'], light['on-button']])
      .toEqual(['var(--color-primary)', 'var(--color-primary-10)', 'var(--color-on-primary)']);
  });

  it('writes black text on a light brand color', () => {
    expect(colorsOf({ primary: '#F59E0B' }).light['on-primary']).toBe('black');
    expect(colorsOf({ primary: '#1a56db' }).light['on-primary']).toBe('white');
  });

  it.each([
    [{ light: { buttons: { background: '#000' } } }, 'colors: unknown light.buttonsBackground, see'],
    [{ page: '#000' }, 'colors: unknown page, see'],
    [{ secondary: '#000', accent: '#000' }, 'colors: unknown secondary, accent, see'],
    // a class of the UI, but not a setting
    [{ dark: { surfaceHover: '#000' } }, 'colors: unknown dark.surfaceHover, see'],
    // a v4 config has many of them, one restart per name would be painful
    [{ sidebar: '#000', light: { html: '#000' }, dark: { html: '#000', navbar: 'red' } }, 'colors: unknown sidebar, light.html, dark.html, dark.navbar, see'],
    [{ primary: 'var(--x)' }, 'colors.primary: "var(--x)" is not an opaque CSS color'],
    [{ dark: { danger: 'red2' } }, 'colors.dark.danger: "red2" is not an opaque CSS color'],
    [{ light: { sidebar: 'alias:lightPrimary' } }, 'colors.light.sidebar: "alias:" was removed in v5'],
  ])('rejects %j', (colors, message) => {
    expect(() => new StylesGenerator({ colors: { primary: PRIMARY, ...colors } } as any)).toThrow(message);
  });

  it('writes light into @theme static and dark under its selector', () => {
    const css = new StylesGenerator({ colors: { primary: PRIMARY } }).colorsCss(':host(.dark)');
    expect(css).toMatch(/^@theme static \{[^}]*--color-surface: var\(--color-neutral-1\);/);
    expect(css).toMatch(/:host\(\.dark\) \{[^}]*--color-surface: var\(--color-neutral-2\);/);
  });

  it('references only variables which exist', () => {
    const colors = colorsOf({});
    for (const theme of THEMES) {
      for (const [, name] of Object.values(colors[theme]).join(' ').matchAll(/var\(--color-([\w-]+)\)/g)) {
        expect(colors[theme]).toHaveProperty([name]);
      }
    }
  });

  it('keeps the other styles apart from colors', () => {
    const styles = new StylesGenerator({ colors: { primary: '#000' }, borderRadius: { default: '2px' } }).mergeStyles() as any;
    expect(styles.colors).toBeUndefined();
    expect(styles.borderRadius.default).toBe('2px');
    expect(styles.boxShadow.popover).toBeDefined();
  });
});

describe.each(THEMES)('contrast of the default %s palette', (theme) => {
  const colors = colorsOf({})[theme];
  const OKLCH_RE = /^oklch\(([\d.]+) ([\d.]+) ([\d.]+)\)$/;
  const REFERENCE_RE = /^var\(--color-([\w-]+)\)$/;

  function resolve(token: string): Oklch {
    const value = colors[token];
    const reference = value.match(REFERENCE_RE);
    if (reference) {
      return resolve(reference[1]);
    }
    const oklch = value.match(OKLCH_RE);
    return oklch ? (oklch.slice(1).map(Number) as Oklch) : parseColor(value);
  }

  const texts = ['text', 'text-strong', 'text-secondary', 'text-muted'];
  const surfaces = ['page', 'surface', 'surface-raised', 'surface-active'];
  it.each(texts.flatMap((text) => surfaces.map((surface) => [text, surface])))('%s on %s', (text, surface) => {
    expect(contrast(resolve(text), resolve(surface))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['success', 'warning', 'danger', 'info'])('%s on surface and on its soft background', (status) => {
    expect(contrast(resolve(status), resolve('surface'))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(resolve(status), resolve(`${status}-soft`))).toBeGreaterThanOrEqual(4.5);
  });

  it('primary-text on surface', () => {
    expect(contrast(resolve('primary-text'), resolve('surface'))).toBeGreaterThanOrEqual(4.5);
  });

  it.each([['on-primary', 'primary'], ['on-danger', 'danger-9'], ['on-ink', 'ink'], ['on-button', 'button'], ['on-button', 'button-hover']])('%s on %s', (text, fill) => {
    expect(contrast(resolve(text), resolve(fill))).toBeGreaterThanOrEqual(3);
  });

  it('a destructive bulk action on the ink bar', () => {
    expect(contrast(resolve(theme === 'light' ? 'danger-7' : 'danger-8'), resolve('ink'))).toBeGreaterThanOrEqual(3);
  });
});
