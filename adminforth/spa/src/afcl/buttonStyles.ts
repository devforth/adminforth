import { type ClassNameValue } from 'tailwind-merge';
import { mergeClasses } from './classMerge';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'danger-soft' | 'ghost';

export type ButtonSize = 'md' | 'sm';

export const buttonBaseStyles = `
  flex items-center justify-center
  gap-1.5 border focus-visible:ring-[3px] focus:outline-hidden
  font-medium rounded-default whitespace-nowrap
  text-sm leading-5 px-3.5 py-1.5 text-center transition-colors duration-150
`;

const variantStyles: Record<ButtonVariant, string> = {
  primary: `
    text-on-button bg-button border-button
    focus-visible:ring-ring
  `,

  secondary: `
    text-text bg-surface border-text-contrast/[0.17]
    focus-visible:ring-ring
  `,

  danger: `
    text-white
    bg-danger-fill
    focus-visible:ring-danger-border
    border-transparent
  `,

  // a quieter destructive action which sits next to secondary buttons, e.g. Remove on a card
  'danger-soft': `
    text-danger bg-surface border-danger-border focus-visible:ring-danger/20
    dark:focus-visible:ring-danger/30
  `,

  ghost: `
    bg-transparent border-transparent text-text-muted focus-visible:ring-ring
  `,
};

// kept apart so a disabled button gets no hover feedback
const variantHoverStyles: Record<ButtonVariant, string> = {
  primary: `
    hover:bg-button-hover hover:border-button-hover
  `,
  secondary: `
    hover:bg-surface-hover hover:text-text-contrast
  `,
  danger: `
    hover:bg-danger-fill-hover hover:border-transparent
  `,
  'danger-soft': `
    hover:bg-danger-soft
  `,
  ghost: `
    hover:bg-surface-hover hover:text-text
  `,
};

// public styles of an enabled button, for apps which style their own elements as AFCL buttons
export const buttonVariantStyles = Object.fromEntries(
  Object.entries(variantStyles).map(([variant, styles]) => [variant, `${styles} ${variantHoverStyles[variant as ButtonVariant]}`]),
) as Record<ButtonVariant, string>;

// md is the base size, its height comes from the padding and line height of the label
export const buttonSizeStyles: Record<ButtonSize, string> = {
  md: '',
  sm: 'h-7 py-0 px-2.5 text-xs',
};

// a square button with one icon in the slot
export const buttonIconOnlyStyles: Record<ButtonSize, string> = {
  md: 'h-8.5 w-8.5 shrink-0 p-0 [&>svg]:w-4 [&>svg]:h-4',
  sm: 'w-7 shrink-0 p-0 [&>svg]:w-4 [&>svg]:h-4',
};

export const buttonActiveStyles = 'active brightness-200 hover:brightness-150';

export const buttonDisabledStyles = 'cursor-not-allowed opacity-50';


export function getButtonClasses(
  options: {
    variant?: ButtonVariant;
    size?: ButtonSize;
    iconOnly?: boolean;
    shadow?: boolean;
    active?: boolean;
    disabled?: boolean;
  },
  ...extraClasses: ClassNameValue[]
): string {
  const variant = options.variant ?? 'primary';
  const size = options.size ?? 'md';
  return mergeClasses(
    buttonBaseStyles,
    variantStyles[variant],
    !options.disabled && variantHoverStyles[variant],
    buttonSizeStyles[size],
    options.iconOnly && buttonIconOnlyStyles[size],
    // ghost has no surface to lift
    options.shadow && variant !== 'ghost' && 'af-button-shadow',
    options.active && buttonActiveStyles,
    options.disabled && buttonDisabledStyles,
    ...extraClasses,
  );
}
