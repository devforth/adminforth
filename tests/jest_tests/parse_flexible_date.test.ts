import { jest } from '@jest/globals';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

jest.unstable_mockModule('../../adminforth/spa/src/stores/core', () => ({ useCoreStore: () => ({ config: {} }) }));

const { formatPickerDay, parseFlexibleDate } = await import('../../adminforth/spa/src/utils/dateUtils');
const spaRequire = createRequire(new URL('../../adminforth/spa/package.json', import.meta.url));
const dayjs = spaRequire('dayjs');
const localesDir = path.join(path.dirname(spaRequire.resolve('dayjs/package.json')), 'locale');
const locales = fs.readdirSync(localesDir).filter((file) => file.endsWith('.js')).map((file) => file.slice(0, -3));

afterAll(() => dayjs.locale('en'));

it.each(locales)('reads back the days it shows in %s', (locale) => {
  dayjs.locale(spaRequire(`dayjs/locale/${locale}`));
  for (let month = 1; month <= 12; month++) {
    const day = `2026-${String(month).padStart(2, '0')}-14`;
    expect([day, parseFlexibleDate(formatPickerDay(day))]).toEqual([day, day]);
    expect([day, parseFlexibleDate(dayjs(day).format('D MMMM YYYY'))]).toEqual([day, day]);
  }
});

it.each([
  ['vi', '21 Th10 2026', '2026-10-21'],
  ['vi', '21 tháng 10, 2026', '2026-10-21'],
  ['vi', '1 Th1 2026', '2026-01-01'],
  ['vi', '5 Th2 2026', '2026-02-05'],
  ['th', '20 ต.ค. 2026', '2026-10-20'],
  ['en', '18 Aug 2003', '2003-08-18'],
  ['en', 'Aug 18, 2003', '2003-08-18'],
  ['en', '18Aug2003', '2003-08-18'],
  ['en', '18.08.2003', '2003-08-18'],
  ['en', '2003-08-18', '2003-08-18'],
  ['en', 'Jun 23, 2022 ·', '2022-06-23'],
  ['en', 'Dec 5 - Jan 6 2022', '2022-12-05'],
  ['uk', '14 січ 2026', '2026-01-14'],
  ['uk', '14 Jan 2026', '2026-01-14'],
  ['fi', '14 mar 2026', '2026-11-14'],
])('%s: "%s" is %s', (locale, text, day) => {
  dayjs.locale(spaRequire(`dayjs/locale/${locale}`));
  expect(parseFlexibleDate(text)).toBe(day);
});
