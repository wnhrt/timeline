import { describe, expect, it } from 'vitest';
import { B2K, BIG_BANG_YEAR, type TimePoint } from '../src/time';
import { formatTimePoint, formatYearsAgo } from '../src/format';

const cases: [TimePoint, string][] = [
  [{ year: 1980, precision: 'jahr' }, '1980'],
  [{ year: 1980, month: 3, precision: 'monat' }, 'März 1980'],
  [{ year: 1980, month: 3, day: 14, precision: 'tag' }, '14. März 1980'],
  [{ year: 1985, precision: 'jahrzehnt' }, '1980er'],
  [{ year: 1950, precision: 'jahrhundert' }, '20. Jh.'],
  [{ year: 1500, precision: 'jahrtausend' }, '2. Jt.'],
  [{ year: -499, precision: 'jahr' }, '500 v. Chr.'],
  [{ year: 0, precision: 'jahr' }, '1 v. Chr.'],
  [{ year: -450, precision: 'jahrhundert' }, '5. Jh. v. Chr.'],
  [{ year: -9999, precision: 'jahr' }, '10.000 v. Chr.'],
  [{ year: -10000, precision: 'jahrtausend' }, 'vor 12.000 Jahren'],
  [{ year: B2K - 66e6, precision: 'million' }, 'vor 66 Mio. Jahren'],
  [{ year: B2K - 1.2e6, precision: 'hunderttausend' }, 'vor 1,2 Mio. Jahren'],
  [{ year: BIG_BANG_YEAR, precision: 'hundert_millionen' }, 'vor 13,8 Mrd. Jahren'],
  [{ year: 1500, precision: 'jahr', approx: true }, 'ca. 1500'],
];

describe('formatTimePoint', () => {
  for (const [tp, text] of cases) it(text, () => expect(formatTimePoint(tp)).toBe(text));
  it('Tausenderpunkt erst ab 10.000', () => {
    expect(formatTimePoint({ year: 1980, precision: 'jahr' })).toBe('1980');
    expect(formatYearsAgo(9000, 1000)).toBe('vor 9000 Jahren');
    expect(formatYearsAgo(12_000, 1000)).toBe('vor 12.000 Jahren');
  });
  it('Kalendergrenze: -9999 Kalender, -10000 vor X Jahren', () => {
    expect(formatTimePoint({ year: -10000, precision: 'jahr' })).toBe('vor 12.000 Jahren');
  });
  it('Jahrzehnte', () => {
    expect(formatTimePoint({ year: -493, precision: 'jahrzehnt' })).toBe('490er v. Chr.');
    expect(formatTimePoint({ year: 15, precision: 'jahrzehnt' })).toBe('10er');
    expect(formatTimePoint({ year: 5, precision: 'jahrzehnt' })).toBe('ca. 5');
  });
  it('ca. mit vor X Jahren', () => {
    expect(formatTimePoint({ year: B2K - 66e6, precision: 'million', approx: true })).toBe(
      'ca. vor 66 Mio. Jahren',
    );
  });
});

describe('formatYearsAgo', () => {
  it('Mrd. und Mio.', () => {
    expect(formatYearsAgo(1e9, 1e9)).toBe('vor 1 Mrd. Jahren');
    expect(formatYearsAgo(540e6, 1e7)).toBe('vor 540 Mio. Jahren');
  });
});
