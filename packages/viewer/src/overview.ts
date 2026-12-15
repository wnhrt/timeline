import { BIG_BANG_YEAR } from '@zeitlinie/core';

/** log10 des Abstands zu `nowYear + 1`; Abstände < 1 werden auf 1 geklemmt. */
function logDistance(t: number, nowYear: number): number {
  return Math.log10(Math.max(1, nowYear + 1 - t));
}

/** Übersichtsleiste: Urknall bei x = 0, Gegenwart bei x = width, dazwischen logarithmisch. */
export function overviewX(t: number, width: number, nowYear: number): number {
  const total = logDistance(BIG_BANG_YEAR, nowYear);
  return Math.min(width, Math.max(0, width * (1 - logDistance(t, nowYear) / total)));
}

/** Umkehrung von `overviewX`; x wird auf [0, width] geklemmt. */
export function overviewT(x: number, width: number, nowYear: number): number {
  const total = logDistance(BIG_BANG_YEAR, nowYear);
  const f = Math.min(1, Math.max(0, x / width));
  return nowYear + 1 - 10 ** (total * (1 - f));
}
