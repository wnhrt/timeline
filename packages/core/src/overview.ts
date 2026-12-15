import { BIG_BANG_YEAR } from './time';

/** log10 des Abstands zu `nowYear + 1`; Abstände < 1 werden auf 1 geklemmt. */
function logDistance(t: number, nowYear: number): number {
  return Math.log10(Math.max(1, nowYear + 1 - t));
}

/**
 * Übersichtsleiste als Anteil [0, 1]: Urknall bei 0, Gegenwart (`nowYear + 1`) bei 1, dazwischen
 * logarithmisch im Abstand zur Gegenwart. Werte außerhalb werden geklemmt.
 */
export function overviewFraction(t: number, nowYear: number): number {
  const total = logDistance(BIG_BANG_YEAR, nowYear);
  return Math.min(1, Math.max(0, 1 - logDistance(t, nowYear) / total));
}

/** Umkehrung von `overviewFraction`; f wird auf [0, 1] geklemmt. */
export function overviewTime(f: number, nowYear: number): number {
  const total = logDistance(BIG_BANG_YEAR, nowYear);
  const c = Math.min(1, Math.max(0, f));
  return nowYear + 1 - 10 ** (total * (1 - c));
}

/** Anzahl Abschnitte der Dichte in der Übersichtsdatei. */
export const DENSITY_BINS = 512;

/** Abschnitt der Dichte zu einem Zeitpunkt (gleiche Abbildung wie die Übersichtsleiste). */
export function densityBin(t: number, nowYear: number, bins: number = DENSITY_BINS): number {
  return Math.min(bins - 1, Math.max(0, Math.floor(overviewFraction(t, nowYear) * bins)));
}
