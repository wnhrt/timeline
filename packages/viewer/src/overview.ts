import { overviewFraction, overviewTime } from '@zeitlinie/core';
import { MAX_SPAN } from './camera';

/** Übersichtsleiste: Urknall bei x = 0, Gegenwart bei x = width, dazwischen logarithmisch. */
export function overviewX(t: number, width: number, nowYear: number): number {
  return width * overviewFraction(t, nowYear);
}

/** Umkehrung von `overviewX`; x wird auf [0, width] geklemmt. */
export function overviewT(x: number, width: number, nowYear: number): number {
  return overviewTime(width > 0 ? x / width : 0, nowYear);
}

/** Kleinste Spanne nach einem Sprung über die Übersichtsleiste (Jahre). */
export const OVERVIEW_MIN_SPAN = 20;

/**
 * Spanne nach Klick/Ziehen auf der Übersichtsleiste: proportional zum Abstand zur Gegenwart
 * (der logarithmischen Skala der Leiste entsprechend), begrenzt auf [20 Jahre, MAX_SPAN].
 * Bei 1980 etwa 40 Jahre, vor 66 Mio. Jahren etwa 53 Mio., am Urknall die ganze Geschichte.
 */
export function overviewSpan(t: number, nowYear: number): number {
  const d = Math.max(0, nowYear + 1 - t);
  return Math.min(MAX_SPAN, Math.max(OVERVIEW_MIN_SPAN, 0.8 * d));
}
