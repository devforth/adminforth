import type { AdminForthStyles, ColorSeed } from '../types/Back.js';
import {
  coloredTones,
  deriveDarkSeed,
  formatColor,
  neutralTones,
  onColor,
  parseColor,
  type Oklch,
  type Theme,
} from './palette.js';
import { CONFIGURABLE_TOKENS, DEFAULT_SEEDS, ON_FILL_TOKENS, TOKENS, styles } from './styles.js';

const UPPERCASE_RE = /[A-Z]/g;
const REMOVED_ALIAS_PREFIX = 'alias:';
const COLORS_PATH = 'customization.styles.colors';
const COLORS_DOCS_URL = 'https://adminforth.dev/docs/tutorial/Customization/branding/';

const THEMES: Theme[] = ['light', 'dark'];
const COLOR_SEEDS = ['primary', ...Object.keys(DEFAULT_SEEDS), 'info'] as ColorSeed[]; // info takes primary, so it goes last

const isSeed = (name: string): name is ColorSeed => (COLOR_SEEDS as string[]).includes(name);
const tokenName = (key: string) => key.replace(UPPERCASE_RE, (letter) => `-${letter.toLowerCase()}`);

export function deepMerge(target, source) {
  if (typeof target !== 'object' || target === null) {
      return source;
  }

  for (let key in source) {
      if (source.hasOwnProperty(key)) {
          if (Array.isArray(source[key])) {
              target[key] = source[key];
          } else if (typeof source[key] === 'object' && source[key] !== null) {
              if (!target[key]) {
                  target[key] = {};
              }
              deepMerge(target[key], source[key]);
          } else {
              target[key] = source[key];
          }
      }
  }

  return target;
}

function toCamelCase(str) {
  return str.replace(/[-_](.)/g, (_, char) => char.toUpperCase());
}

export function transformObject(obj, parentKey = '', result = {}) {
  for (const key in obj) {
      if (obj.hasOwnProperty(key)) {
          const camelCaseKey = toCamelCase(parentKey ? `${parentKey}_${key}` : key);
          if (typeof obj[key] === 'object' && !Array.isArray(obj[key])) {
              transformObject(obj[key], camelCaseKey, result);
          } else {
              result[camelCaseKey] = obj[key];
          }
      }
  }
  //remove 'Default' from keys
  for (const key in result) {
    if (key.endsWith('Main')) {
      const newKey = key.replace(/Main$/, '');
      result[newKey] = result[key];
      delete result[key];
    }
  }

  return result;
}

function parseSeed(path: string, color: string): Oklch {
  try {
    return parseColor(color);
  } catch (error) {
    throw new Error(`${path}: ${error.message}`);
  }
}

const declarations = (colors: Record<string, string>) =>
  Object.entries(colors).map(([name, value]) => `  --color-${name}: ${value};\n`).join('');

export class StylesGenerator {
  private readonly seeds: Record<Theme, Record<ColorSeed, Oklch>>;
  private readonly overrides: Record<Theme, Record<string, string>>;

  constructor(private readonly styleConfig: AdminForthStyles) {
    const { light = {}, dark = {}, ...shared }: Partial<AdminForthStyles['colors']> = styleConfig?.colors ?? {};
    const byTheme: Record<Theme, Record<string, string>> = { light: transformObject(light), dark: transformObject(dark) };
    const unknown = [
      ...Object.keys(shared).filter((name) => !isSeed(name)),
      ...THEMES.flatMap((theme) => Object.keys(byTheme[theme]).filter((key) => !isSeed(key) && !CONFIGURABLE_TOKENS.includes(tokenName(key))).map((key) => `${theme}.${key}`)),
    ];
    if (unknown.length) {
      throw new Error(`${COLORS_PATH}: unknown ${unknown.join(', ')}, see ${COLORS_DOCS_URL}`);
    }
    if (!shared.primary) {
      throw new Error(`${COLORS_PATH}.primary is required, see ${COLORS_DOCS_URL}`);
    }
    this.overrides = { light: this.tokenOverrides('light', byTheme.light), dark: this.tokenOverrides('dark', byTheme.dark) };
    this.seeds = { light: this.resolveSeeds('light', shared, byTheme.light), dark: this.resolveSeeds('dark', shared, byTheme.dark) };
  }

  private tokenOverrides(theme: Theme, themeConfig: Record<string, string>): Record<string, string> {
    const overrides: Record<string, string> = {};
    for (const [key, value] of Object.entries(themeConfig)) {
      if (isSeed(key)) {
        continue;
      }
      if (value.startsWith(REMOVED_ALIAS_PREFIX)) {
        throw new Error(`${COLORS_PATH}.${theme}.${key}: "alias:" was removed in v5, use var(--color-<name>), see ${COLORS_DOCS_URL}`);
      }
      overrides[tokenName(key)] = value;
    }
    return overrides;
  }

  private resolveSeeds(theme: Theme, shared: Partial<Record<ColorSeed, string>>, themeConfig: Record<string, string>) {
    const seeds = {} as Record<ColorSeed, Oklch>;
    for (const name of COLOR_SEEDS) {
      if (themeConfig[name]) {
        seeds[name] = parseSeed(`${COLORS_PATH}.${theme}.${name}`, themeConfig[name]);
      } else if (shared[name]) {
        const seed = parseSeed(`${COLORS_PATH}.${name}`, shared[name]);
        seeds[name] = theme === 'dark' ? deriveDarkSeed(seed) : seed;
      } else if (name === 'info') {
        seeds.info = seeds.primary;
      } else {
        const [light, dark] = DEFAULT_SEEDS[name];
        seeds[name] = theme === 'light' ? parseColor(light) : dark ? parseColor(dark) : deriveDarkSeed(parseColor(light));
      }
    }
    return seeds;
  }

  private themeColors(theme: Theme): Record<string, string> {
    const colors: Record<string, string> = {};
    for (const name of COLOR_SEEDS) {
      const tones = (name === 'neutral' ? neutralTones : coloredTones)(this.seeds[theme][name], theme);
      tones.forEach((color, i) => {
        colors[`${name}-${i + 1}`] = formatColor(color);
      });
    }
    for (const [name, values] of Object.entries(TOKENS)) {
      colors[name] = values[THEMES.indexOf(theme)];
    }
    for (const [name, fill] of Object.entries(ON_FILL_TOKENS)) {
      colors[name] = onColor(this.seeds[theme][fill]);
    }
    return { ...colors, ...this.overrides[theme] };
  }

  // names of Tailwind colors (`primary-9`, `surface`) and their CSS values
  colors(): Record<Theme, Record<string, string>> {
    return { light: this.themeColors('light'), dark: this.themeColors('dark') };
  }

  // `static` keeps variables which no class uses, custom components read them with var()
  colorsCss(darkSelector = '.dark'): string {
    const { light, dark } = this.colors();
    return `@theme static {\n${declarations(light)}}\n${darkSelector} {\n${declarations(dark)}}\n`;
  }

  // everything except colors, in the shape of the Tailwind theme
  mergeStyles() {
    const { colors, ...rest } = this.styleConfig;
    const plain = Object.fromEntries(Object.entries(rest).map(([key, value]) => [key, transformObject(value)]));
    return deepMerge(styles(), plain);
  }
}
