import { describe, expect, it } from 'vitest';
import { B2K, BIG_BANG_YEAR, type TimePoint } from '../src/time';
import { formatTimePoint } from '../src/format';
import { parseTimeInput } from '../src/parse';

const cases: [string, TimePoint][] = [
  ['1980', { year: 1980, precision: 'jahr' }],
  ['ca. 1500', { year: 1500, precision: 'jahr', approx: true }],
  ['14.3.1980', { year: 1980, month: 3, day: 14, precision: 'tag' }],
  ['März 1980', { year: 1980, month: 3, precision: 'monat' }],
  ['500 v. Chr.', { year: -499, precision: 'jahr' }],
  ['1980er', { year: 1985, precision: 'jahrzehnt' }],
  ['20. Jh.', { year: 1950, precision: 'jahrhundert' }],
  ['5. Jh. v. Chr.', { year: -450, precision: 'jahrhundert' }],
  ['2. Jt.', { year: 1500, precision: 'jahrtausend' }],
  ['2. Jt. v. Chr.', { year: -1500, precision: 'jahrtausend' }],
  ['vor 66 Mio. Jahren', { year: B2K - 66e6, precision: 'million' }],
  ['vor 13,8 Mrd. Jahren', { year: B2K - 13.8e9, precision: 'hundert_millionen' }],
  ['vor 12.000 Jahren', { year: -10000, precision: 'jahrtausend' }],
];

describe('parseTimeInput', () => {
  for (const [text, tp] of cases) it(text, () => expect(parseTimeInput(text)).toEqual(tp));
  it('ungültig -> null', () => {
    for (const t of ['', '   ', 'abc', '32.13.1980', '29.2.1981', '0. Jh.', '1985er', 'vor 0 Jahren'])
      expect(parseTimeInput(t), t).toBeNull();
  });
  it('weitere Schreibweisen', () => {
    expect(parseTimeInput('14. März 1980')).toEqual({ year: 1980, month: 3, day: 14, precision: 'tag' });
    expect(parseTimeInput('  märz 1980 ')).toEqual({ year: 1980, month: 3, precision: 'monat' });
    expect(parseTimeInput('29.2.1980')).toEqual({ year: 1980, month: 2, day: 29, precision: 'tag' });
    expect(parseTimeInput('10.000 v. Chr.')).toEqual({ year: -9999, precision: 'jahr' });
  });
  it('approx fehlt, wenn nicht gesetzt', () => {
    expect('approx' in parseTimeInput('1980')!).toBe(false);
  });
  it('Rundlauf', () => {
    const extra: TimePoint[] = [
      { year: 1980, month: 3, precision: 'monat' },
      { year: -9999, precision: 'jahr' },
      { year: BIG_BANG_YEAR, precision: 'hundert_millionen' },
      { year: B2K - 1.2e6, precision: 'hunderttausend' },
      { year: 0, precision: 'jahr' },
    ];
    for (const tp of [...cases.map(([, t]) => t), ...extra])
      expect(parseTimeInput(formatTimePoint(tp)), formatTimePoint(tp)).toEqual(tp);
  });
});
