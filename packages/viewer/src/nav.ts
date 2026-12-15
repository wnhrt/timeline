import { B2K, axisRange, daysInMonth, entryRange, formatTimePoint, formatYearsAgo, isLeap } from '@zeitlinie/core';
import type { PubEpoch } from '@zeitlinie/core';

/** Sprung zu einer Epoche: Spanne = Epochenbreite × 1,2. */
export const EPOCH_SPAN_FACTOR = 1.2;

export function epochView(ep: PubEpoch): { center: number; span: number } {
  const [a, b] = entryRange(ep.s, ep.e);
  return { center: (a + b) / 2, span: (b - a) * EPOCH_SPAN_FACTOR };
}

/** Mitte des Tages `day.month.year` als Dezimaljahr (wie core `axisRange` für Genauigkeit „tag“). */
export function fractionalYear(year: number, month: number, day: number): number {
  const [a, b] = axisRange({ year, month, day, precision: 'tag' });
  return (a + b) / 2;
}

/**
 * Bildmitte als Text, so genau wie die Spanne es sinnvoll macht: tiefe Zeit „vor X Jahren“
 * (gerundet auf ein Hundertstel der Spanne), sonst Jahr, ab Spanne < 2 Jahre Monat, ab < 2 Monaten Tag.
 */
export function formatCenter(center: number, span: number): string {
  if (center < -9999.5) {
    const unit = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(span / 100, 1))));
    const ago = Math.round((B2K - center) / unit) * unit;
    return formatYearsAgo(ago, unit);
  }
  const year = Math.floor(center);
  const frac = center - year;
  if (span >= 2) return formatTimePoint({ year, precision: 'jahr' });
  if (span >= 2 / 12) {
    const month = Math.min(12, Math.floor(frac * 12) + 1);
    return formatTimePoint({ year, month, precision: 'monat' });
  }
  const total = isLeap(year) ? 366 : 365;
  let i = Math.min(total - 1, Math.floor(frac * total));
  let month = 1;
  while (month < 12 && i >= daysInMonth(year, month)) i -= daysInMonth(year, month++);
  return formatTimePoint({ year, month, day: i + 1, precision: 'tag' });
}
