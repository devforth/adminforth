import type { ColorSeed } from '../types/Back.js';

type ByTheme<T> = [light: T, dark: T];

// a missing dark seed is derived from the light one. `primary` has no default, every app sets it, `info` takes the resolved primary
export const DEFAULT_SEEDS: Record<Exclude<ColorSeed, 'primary' | 'info'>, [light: string, dark?: string]> = {
  neutral: ['#71717A', '#71717A'], // tint of every gray: pages, surfaces, borders, text
  success: ['#067647', '#6EE7A8'],
  warning: ['#B54708', '#FBC86A'],
  danger: ['#D92D20', '#E5484D'],
};

const STATUSES = ['success', 'warning', 'danger', 'info'] as const;

const tone = (color: string, step: number) => `var(--color-${color}-${step})`;
const token = (name: string) => `var(--color-${name})`;
const neutral = (light: number, dark = light): ByTheme<string> => [tone('neutral', light), tone('neutral', dark)];
const same = (value: string): ByTheme<string> => [value, value];

// Colors by their role in the UI. A name is a Tailwind color in both themes: `bg-surface`, `text-text-muted`.
// Custom components and plugins use them as classes, so the names are a public contract.
export const TOKENS: Record<string, ByTheme<string>> = {
  page: neutral(2, 1),
  surface: neutral(1, 2), // tables, forms, cards, inputs
  'surface-raised': neutral(1, 4), // menus, toasts, calendars
  'surface-hover': neutral(3, 4), // `surface-hover/50` is a quieter fill: hovered and even rows, footers of dialogs
  'surface-active': neutral(4, 5), // picked items, hovered items of a raised surface, skeletons, tracks

  text: neutral(12, 11),
  'text-strong': neutral(12), // hovered and active items
  'text-secondary': neutral(10), // tables, menus
  'text-muted': neutral(8, 9), // hints, icons
  'text-faint': neutral(7, 8), // placeholders, empty values
  icon: neutral(7, 9), // close buttons

  border: neutral(5),
  'border-control': neutral(6), // inputs, secondary buttons
  'border-control-hover': neutral(7),

  // near-black in light, near-white in dark: tooltips, the current page, the selected day, bulk actions
  ink: neutral(12, 11),
  'on-ink': neutral(1, 3),

  // the main button of a screen
  button: same(token('primary')),
  'button-hover': same(tone('primary', 10)),
  'on-button': same(token('on-primary')),

  sidebar: same(token('page')),
  'sidebar-text': neutral(10), // borders, icons and hovers of the sidebar are opacities of it
  'sidebar-text-strong': [
    `color-mix(in srgb, ${token('sidebar-text')} 80%, black)`,
    `color-mix(in srgb, ${token('sidebar-text')} 20%, white)`,
  ],

  primary: same(tone('primary', 9)),
  'primary-text': same(tone('primary', 11)), // links and other text, readable for a light brand color too
  'primary-soft': [
    `color-mix(in oklab, ${token('primary')} 5%, transparent)`,
    `color-mix(in oklab, ${token('primary')} 20%, transparent)`,
  ],
  ring: [
    `color-mix(in oklab, ${token('primary')} 26%, transparent)`,
    `color-mix(in oklab, ${token('primary')} 45%, transparent)`,
  ],

  // `success` is text and icons, `success-soft` a background, an edge is the tone 6: `border-success-6`
  ...Object.fromEntries(STATUSES.flatMap((status) => [
    [status, same(tone(status, 11))],
    [`${status}-soft`, same(tone(status, 2))],
  ])),

  scrim: ['rgb(24 24 27 / 0.32)', 'rgb(0 0 0 / 0.6)'], // page dimming behind dialogs, modals and drawers
};

// what an app may set in `customization.styles.colors.light` and `.dark` besides the seeds.
// A name is easy to add here, removing one is a breaking change
export const CONFIGURABLE_TOKENS = [
  'page', 'surface', 'text', 'text-muted', 'border', 'sidebar', 'sidebar-text', 'button', 'button-hover', 'on-button',
];

// text on a fill made of a seed is black or white, StylesGenerator picks the readable one
export const ON_FILL_TOKENS: Record<string, ColorSeed> = {
  'on-primary': 'primary',
  'on-danger': 'danger',
};

export const styles = () => ({
  boxShadow: {
    customLight: "0 1px 1px rgba(24, 24, 27, 0.05)", // controls: inputs, secondary buttons
    headerShadow: "none",
    listTableShadow: "none", // tables and forms are drawn with 1px borders instead of shadows
    darkListTableShadow: "none",
    resourseFormShadow: "none",
    darkResourseFormShadow: "none",
    popover: "0 0 0 1px rgba(24, 24, 27, 0.07), 0 12px 32px -10px rgba(24, 24, 27, 0.22), 0 2px 6px -2px rgba(24, 24, 27, 0.08)", // menus, dropdowns, dialogs, toasts
    darkPopover: "0 0 0 1px rgba(255, 255, 255, 0.07), 0 16px 40px -10px rgba(0, 0, 0, 0.7)",
  },
  fontSize: {
    "headerText-size": "1rem"
  },
  fontFamily: {
    sans: ['"Geist Variable"', "ui-sans-serif", "system-ui", "sans-serif", '"Apple Color Emoji"', '"Segoe UI Emoji"'],
    mono: ['"Geist Mono Variable"', "ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
  },
  borderRadius: {
    "default": ".375rem"
  }
});

