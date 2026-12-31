// new Date(null) is the Unix epoch, so an empty column used to render as "57 years ago"
export function parseRelativeTimeValue(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') {
    return null;
  }
  const date = new Date(value as string | number | Date);
  return Number.isNaN(date.getTime()) ? null : date;
}

export const DAY_MS = 24 * 60 * 60 * 1000;

const toLocalDay = (date: Date): Date => new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));

/** The day of a date column as midnight UTC. A day without a time comes like this already, a time zone must not move it. */
export function toCalendarDay(date: Date): Date {
  return date.getTime() % DAY_MS ? toLocalDay(date) : date;
}

/** Whole days between today and a day from toCalendarDay, negative for the past */
export function daysFromToday(day: Date): number {
  return (day.getTime() - toLocalDay(new Date()).getTime()) / DAY_MS;
}
