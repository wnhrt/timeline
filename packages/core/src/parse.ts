import { MONTH_NAMES } from './format';
import { B2K, BIG_BANG_YEAR, type Precision, type TimePoint, isValidTimePoint } from './time';

const BY_UNIT: [number, Precision][] = [
  [1, 'jahr'],
  [10, 'jahrzehnt'],
  [100, 'jahrhundert'],
  [1e3, 'jahrtausend'],
  [1e4, 'zehntausend'],
  [1e5, 'hunderttausend'],
  [1e6, 'million'],
  [1e7, 'zehn_millionen'],
  [1e8, 'hundert_millionen'],
  [1e9, 'milliarde'],
];

const NUM = String.raw`\d{1,3}(?:\.\d{3})+|\d+`;
const BC = String.raw`(\s*v\.\s*Chr\.?)?`;
const MONTHS = MONTH_NAMES.map((m) => m.toLowerCase());

const RE_AGO = new RegExp(String.raw`^vor\s+(${NUM})(?:,(\d+))?\s*(Mio\.?|Mrd\.?)?\s*Jahr(?:en)?$`, 'i');
const RE_MILLENNIUM = new RegExp(String.raw`^(\d+)\.\s*Jt\.?${BC}$`, 'i');
const RE_CENTURY = new RegExp(String.raw`^(\d+)\.\s*Jh\.?${BC}$`, 'i');
const RE_DECADE = new RegExp(String.raw`^(\d+)er${BC}$`, 'i');
const RE_DMY = new RegExp(String.raw`^(\d{1,2})\.\s*(\d{1,2})\.\s*(${NUM})${BC}$`, 'i');
const RE_DMONY = new RegExp(String.raw`^(\d{1,2})\.\s*([A-Za-zÄÖÜäöü]+)\s+(${NUM})${BC}$`, 'i');
const RE_MONY = new RegExp(String.raw`^([A-Za-zÄÖÜäöü]+)\s+(${NUM})${BC}$`, 'i');
const RE_YEAR = new RegExp(String.raw`^(${NUM})${BC}$`, 'i');

const num = (s: string): number => Number(s.replace(/\./g, ''));

/** Kalenderjahr (1 = 1 n. Chr.) in astronomisches Jahr; null bei Jahr 0. */
function astro(n: number, bc: boolean): number | null {
  if (n < 1) return null;
  return bc ? 1 - n : n;
}

function monthIndex(name: string): number {
  const i = MONTHS.indexOf(name.toLowerCase());
  return i < 0 ? -1 : i + 1;
}

function parseCore(text: string): TimePoint | null {
  let m: RegExpExecArray | null;

  if ((m = RE_AGO.exec(text))) {
    if (m[2] && !m[3]) return null; // Dezimalkomma nur mit Mio./Mrd.
    const factor = m[3] ? (m[3].toLowerCase().startsWith('mio') ? 1e6 : 1e9) : 1;
    const raw = m[1]!.replace(/\./g, '') + (m[2] ? `.${m[2]}` : '');
    const n = Math.round(Number(raw) * factor);
    if (!Number.isFinite(n) || n < 1) return null;
    let precision: Precision = 'jahr';
    for (const [unit, p] of BY_UNIT) if (n % unit === 0) precision = p;
    return { year: B2K - n, precision };
  }
  if ((m = RE_MILLENNIUM.exec(text))) {
    const n = Number(m[1]);
    if (n < 1) return null;
    const mid = (n - 1) * 1000 + 500;
    return { year: m[2] ? -mid : mid, precision: 'jahrtausend' };
  }
  if ((m = RE_CENTURY.exec(text))) {
    const n = Number(m[1]);
    if (n < 1) return null;
    const mid = (n - 1) * 100 + 50;
    return { year: m[2] ? -mid : mid, precision: 'jahrhundert' };
  }
  if ((m = RE_DECADE.exec(text))) {
    const n = Number(m[1]);
    if (n < 10 || n % 10 !== 0) return null;
    // "Xer v. Chr." = BC-Jahre X..X+9, astronomisch -X-8..1-X, Mitte -X-3.
    return { year: m[2] ? -n - 3 : n + 5, precision: 'jahrzehnt' };
  }
  if ((m = RE_DMY.exec(text))) {
    const year = astro(num(m[3]!), !!m[4]);
    if (year === null) return null;
    return { year, month: Number(m[2]), day: Number(m[1]), precision: 'tag' };
  }
  if ((m = RE_DMONY.exec(text))) {
    const month = monthIndex(m[2]!);
    const year = astro(num(m[3]!), !!m[4]);
    if (month < 0 || year === null) return null;
    return { year, month, day: Number(m[1]), precision: 'tag' };
  }
  if ((m = RE_MONY.exec(text))) {
    const month = monthIndex(m[1]!);
    const year = astro(num(m[2]!), !!m[3]);
    if (month < 0 || year === null) return null;
    return { year, month, precision: 'monat' };
  }
  if ((m = RE_YEAR.exec(text))) {
    const year = astro(num(m[1]!), !!m[2]);
    return year === null ? null : { year, precision: 'jahr' };
  }
  return null;
}

/** Deutsche Eingabe -> TimePoint; null bei Unlesbarem oder Ungültigem. */
export function parseTimeInput(text: string): TimePoint | null {
  let s = text.trim().replace(/\s+/g, ' ');
  let approx = false;
  const pre = /^(?:ca\.?|circa)\s*/i.exec(s);
  if (pre) {
    approx = true;
    s = s.slice(pre[0].length);
  }
  if (!s) return null;
  const tp = parseCore(s);
  if (!tp) return null;
  if (approx) tp.approx = true;
  if (tp.year < BIG_BANG_YEAR || tp.year > 9999) return null;
  return isValidTimePoint(tp) ? tp : null;
}
