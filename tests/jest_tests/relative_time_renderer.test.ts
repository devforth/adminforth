import { daysFromToday, parseRelativeTimeValue, toCalendarDay } from '../../adminforth/spa/src/renderers/relativeTimeValue';

describe('RelativeTime renderer date parsing', () => {
  it.each([[null], [undefined], ['']])('treats %p as no date, not the Unix epoch', (value) => {
    expect(parseRelativeTimeValue(value)).toBeNull();
  });

  it('treats an unparsable string as no date', () => {
    expect(parseRelativeTimeValue('not a date')).toBeNull();
  });

  it('keeps a real timestamp', () => {
    expect(parseRelativeTimeValue('2026-09-08T10:00:00Z')?.toISOString()).toBe('2026-09-08T10:00:00.000Z');
  });
});

describe('RelativeTime renderer day of a date column', () => {
  it('keeps a day without a time as it is stored', () => {
    expect(toCalendarDay(new Date('2026-12-13')).toISOString()).toBe('2026-12-13T00:00:00.000Z');
  });

  it('takes the local day of a value with a time', () => {
    expect(toCalendarDay(new Date(2026, 11, 13, 23, 59)).toISOString()).toBe('2026-12-13T00:00:00.000Z');
    expect(toCalendarDay(new Date(2026, 11, 13, 0, 1)).toISOString()).toBe('2026-12-13T00:00:00.000Z');
  });

  it.each([[-430], [-1], [0], [1], [40]])('counts %p whole days from the local today', (days) => {
    const now = new Date();
    expect(daysFromToday(new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + days)))).toBe(days);
  });
});
