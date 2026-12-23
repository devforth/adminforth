// the fields of DatePicker and of the date range filter: date, time and the box around both halves of a range.
// focus-within instead of focus, so the same box works on an input and on a wrapper of inputs

export const PICKER_BOX_CLASSES = `
  h-[34px] rounded-default border shadow-customLight transition-colors focus-within:ring-[3px]
  bg-surface border-border-control hover:border-border-control-hover
  focus-within:ring-ring focus-within:border-primary
`;

// the box keeps the focus look while the keyboard is inside its calendar
export const PICKER_BOX_OPEN_CLASSES = `
  ring-[3px] ring-ring border-primary
`;

export const PICKER_TEXT_CLASSES = `
  text-sm leading-5 tabular-nums focus:outline-hidden disabled:cursor-not-allowed
  text-text placeholder-text-faint
`;

export const PICKER_ICON_CLASSES = `
  absolute inset-y-0 inset-s-2.5 my-auto w-4 h-4 pointer-events-none text-text-muted
`;
