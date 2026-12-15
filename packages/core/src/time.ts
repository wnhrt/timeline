export type Precision =
  | 'tag'
  | 'monat'
  | 'jahr'
  | 'jahrzehnt'
  | 'jahrhundert'
  | 'jahrtausend'
  | 'zehntausend'
  | 'hunderttausend'
  | 'million'
  | 'zehn_millionen'
  | 'hundert_millionen'
  | 'milliarde';

export interface TimePoint {
  year: number;
  month?: number;
  day?: number;
  precision: Precision;
  approx?: boolean;
}

/** Bezugsjahr für „vor X Jahren“ (b2k). */
export const B2K = 2000;
/** Urknall: vor 13,8 Mrd. Jahren. */
export const BIG_BANG_YEAR = 2000 - 13_800_000_000;

const UNITS: Record<Precision, number> = {
  tag: 1,
  monat: 1,
  jahr: 1,
  jahrzehnt: 10,
  jahrhundert: 100,
  jahrtausend: 1e3,
  zehntausend: 1e4,
  hunderttausend: 1e5,
  million: 1e6,
  zehn_millionen: 1e7,
  hundert_millionen: 1e8,
  milliarde: 1e9,
};

const CALENDAR: ReadonlySet<Precision> = new Set<Precision>(['tag', 'monat', 'jahr']);

export function unitOf(p: Precision): number {
  return UNITS[p];
}

/** Proleptisch gregorianisch, astronomische Jahre (Jahr 0 ist Schaltjahr). */
export function isLeap(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function daysInMonth(year: number, month: number): number {
  if (month === 2) return isLeap(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

function dayOfYearIndex(year: number, month: number, day: number): number {
  let n = day - 1;
  for (let m = 1; m < month; m++) n += daysInMonth(year, m);
  return n;
}

export function isValidTimePoint(tp: TimePoint): boolean {
  if (!Number.isInteger(tp.year)) return false;
  if (!Object.hasOwn(UNITS, tp.precision)) return false;
  const { month, day, precision } = tp;
  if (month !== undefined && (!Number.isInteger(month) || month < 1 || month > 12)) return false;
  if (day !== undefined) {
    if (month === undefined) return false;
    if (!Number.isInteger(day) || day < 1 || day > daysInMonth(tp.year, month)) return false;
  }
  if (precision === 'tag' && (month === undefined || day === undefined)) return false;
  if (precision === 'monat' && month === undefined) return false;
  return true;
}

export function axisRange(tp: TimePoint): [number, number] {
  const { year, month, day, precision } = tp;
  if (!CALENDAR.has(precision)) {
    const half = UNITS[precision] / 2;
    return [year - half, year + half];
  }
  if (precision === 'jahr' || month === undefined) return [year, year + 1];
  if (precision === 'monat' || day === undefined) return [year + (month - 1) / 12, year + month / 12];
  const total = isLeap(year) ? 366 : 365;
  const i = dayOfYearIndex(year, month, day);
  return [year + i / total, year + (i + 1) / total];
}

export function axisCenter(tp: TimePoint): number {
  const [a, b] = axisRange(tp);
  return (a + b) / 2;
}

export function entryRange(s: TimePoint, e?: TimePoint): [number, number] {
  return [axisRange(s)[0], axisRange(e ?? s)[1]];
}
