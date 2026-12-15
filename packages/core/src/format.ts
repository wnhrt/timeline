import { B2K, type TimePoint, unitOf } from './time';

export const MONTH_NAMES = [
  'Januar',
  'Februar',
  'März',
  'April',
  'Mai',
  'Juni',
  'Juli',
  'August',
  'September',
  'Oktober',
  'November',
  'Dezember',
] as const;

/** Tausenderpunkt nur ab 10.000. */
function int(n: number): string {
  const s = String(Math.round(n));
  return n >= 10_000 ? s.replace(/\B(?=(\d{3})+(?!\d))/g, '.') : s;
}

function decimal(n: number, decimals: number): string {
  const s = n.toFixed(decimals);
  return (s.includes('.') ? s.replace(/\.?0+$/, '') : s).replace('.', ',');
}

/** „vor 66 Mio. Jahren“; `unit` bestimmt, wie viele Nachkommastellen bei Mio./Mrd. erscheinen. */
export function formatYearsAgo(yearsAgo: number, unit: number): string {
  const scale = yearsAgo >= 1e9 ? 1e9 : yearsAgo >= 1e6 ? 1e6 : 0;
  if (scale === 0) return `vor ${int(yearsAgo)} Jahren`;
  const decimals = Math.max(0, Math.round(Math.log10(scale / Math.max(unit, 1))));
  return `vor ${decimal(yearsAgo / scale, decimals)} ${scale === 1e9 ? 'Mrd.' : 'Mio.'} Jahren`;
}

function calendarYear(year: number): string {
  return year >= 1 ? int(year) : `${int(1 - year)} v. Chr.`;
}

/** Ordnungszahl (Jahrhundert/Jahrtausend) für die astronomische Bereichsmitte. */
function ordinal(year: number, size: number): string {
  return year >= 1
    ? `${Math.floor(year / size) + 1}.`
    : `${Math.floor((1 - year) / size) + 1}.`;
}

function formatCore(tp: TimePoint): string {
  const { year, month, day, precision } = tp;
  const unit = unitOf(precision);
  if (year < -9999 || unit >= 1e4) return formatYearsAgo(B2K - year, unit);
  const bc = year >= 1 ? '' : ' v. Chr.';
  switch (precision) {
    case 'jahrtausend':
      return `${ordinal(year, 1000)} Jt.${bc}`;
    case 'jahrhundert':
      return `${ordinal(year, 100)} Jh.${bc}`;
    case 'jahrzehnt':
      return year >= 1
        ? `${Math.floor(year / 10) * 10}er`
        : `${Math.floor((1 - year) / 10) * 10}er v. Chr.`;
    case 'tag':
      return `${day}. ${MONTH_NAMES[(month ?? 1) - 1]} ${calendarYear(year)}`;
    case 'monat':
      return `${MONTH_NAMES[(month ?? 1) - 1]} ${calendarYear(year)}`;
    default:
      return calendarYear(year);
  }
}

export function formatTimePoint(tp: TimePoint): string {
  return (tp.approx ? 'ca. ' : '') + formatCore(tp);
}
