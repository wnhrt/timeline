import { describe, expect, it } from 'vitest';
import {
  BIG_BANG_YEAR,
  B2K,
  axisCenter,
  axisRange,
  entryRange,
  isValidTimePoint,
  unitOf,
} from '../src/time';

function close(actual: [number, number], expected: [number, number]) {
  expect(actual[0]).toBeCloseTo(expected[0], 9);
  expect(actual[1]).toBeCloseTo(expected[1], 9);
}

describe('constants', () => {
  it('B2K and Big Bang', () => {
    expect(B2K).toBe(2000);
    expect(BIG_BANG_YEAR).toBe(2000 - 13_800_000_000);
  });
  it('unitOf', () => {
    expect(unitOf('tag')).toBe(1);
    expect(unitOf('monat')).toBe(1);
    expect(unitOf('jahr')).toBe(1);
    expect(unitOf('jahrzehnt')).toBe(10);
    expect(unitOf('jahrhundert')).toBe(100);
    expect(unitOf('jahrtausend')).toBe(1000);
    expect(unitOf('milliarde')).toBe(1e9);
  });
});

describe('axisRange', () => {
  it('jahr', () => close(axisRange({ year: 1980, precision: 'jahr' }), [1980, 1981]));
  it('monat', () =>
    close(axisRange({ year: 1980, month: 3, precision: 'monat' }), [1980 + 2 / 12, 1980 + 3 / 12]));
  it('tag im Schaltjahr', () =>
    close(axisRange({ year: 1980, month: 3, day: 14, precision: 'tag' }), [1980 + 73 / 366, 1980 + 74 / 366]));
  it('tag im Normaljahr', () =>
    close(axisRange({ year: 1981, month: 3, day: 14, precision: 'tag' }), [1981 + 72 / 365, 1981 + 73 / 365]));
  it('jahrzehnt', () => close(axisRange({ year: 1985, precision: 'jahrzehnt' }), [1980, 1990]));
  it('million', () =>
    close(axisRange({ year: 2000 - 66e6, precision: 'million' }), [2000 - 66e6 - 5e5, 2000 - 66e6 + 5e5]));
  it('Jahr 0 ist Schaltjahr', () =>
    close(axisRange({ year: 0, month: 12, day: 31, precision: 'tag' }), [365 / 366, 1]));
});

describe('axisCenter', () => {
  it('Urknall', () =>
    expect(axisCenter({ year: BIG_BANG_YEAR, precision: 'hundert_millionen' })).toBe(BIG_BANG_YEAR));
  it('jahr', () => expect(axisCenter({ year: 1980, precision: 'jahr' })).toBeCloseTo(1980.5, 9));
});

describe('isValidTimePoint', () => {
  it('lehnt Ungültiges ab', () => {
    expect(isValidTimePoint({ year: 1980, month: 13, precision: 'monat' })).toBe(false);
    expect(isValidTimePoint({ year: 1981, month: 2, day: 30, precision: 'tag' })).toBe(false);
    expect(isValidTimePoint({ year: 1981, day: 5, precision: 'jahr' })).toBe(false);
    expect(isValidTimePoint({ year: 1981, month: 3, precision: 'tag' })).toBe(false);
    expect(isValidTimePoint({ year: 1980.5, precision: 'jahr' })).toBe(false);
  });
  it('akzeptiert Gültiges', () => {
    expect(isValidTimePoint({ year: 0, precision: 'jahr' })).toBe(true);
    expect(isValidTimePoint({ year: BIG_BANG_YEAR, precision: 'hundert_millionen' })).toBe(true);
    expect(isValidTimePoint({ year: 1980, month: 2, day: 29, precision: 'tag' })).toBe(true);
    expect(isValidTimePoint({ year: 1900, month: 2, day: 29, precision: 'tag' })).toBe(false);
  });
  it('Schaltjahre bei negativen Jahren', () => {
    const feb29 = (year: number) => isValidTimePoint({ year, month: 2, day: 29, precision: 'tag' });
    expect(feb29(-4)).toBe(true);
    expect(feb29(-400)).toBe(true);
    expect(feb29(-100)).toBe(false);
    expect(feb29(-1)).toBe(false);
  });
  it('lehnt NaN und geerbte Eigenschaftsnamen ab', () => {
    expect(isValidTimePoint({ year: NaN, precision: 'jahr' })).toBe(false);
    expect(isValidTimePoint({ year: 1980, precision: 'toString' as never })).toBe(false);
  });
});

describe('entryRange', () => {
  it('Spanne', () =>
    close(entryRange({ year: -500, precision: 'jahr' }, { year: -400, precision: 'jahr' }), [-500, -399]));
  it('ohne Ende', () => close(entryRange({ year: 1980, precision: 'jahr' }), [1980, 1981]));
});
